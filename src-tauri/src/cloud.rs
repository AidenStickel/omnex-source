//! Accounts and cloud sync (release 4.6), the network half.
//!
//! Supabase (hosted or self-hosted) provides sign-in (email + password, Google
//! via PKCE in the system browser), a `omnex_rows` table holding the latest
//! state of every synced row, private file storage for attachments and
//! snapshots, and `omnex_vault`, which holds only an encrypted secrets bundle.
//! See docs/cloud/supabase-schema.sql and docs/cloud/SETUP.md.
//!
//! Nothing here runs unless the user signs in. The offline switch stops sync.

use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::{STANDARD as B64, URL_SAFE_NO_PAD as B64URL};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::error::{AppError, AppResult};
use crate::security;
use crate::storage::{Db, now_ms};
use crate::sync::{Incoming, Outgoing, e2e};

/// Loopback port for Google sign-in. Add http://127.0.0.1:53682/callback to
/// the Supabase redirect allow-list.
pub const CALLBACK_PORT: u16 = 53682;
const BUCKET: &str = "omnex-files";
const MAX_FILE: u64 = 50 * 1024 * 1024;
const PULL_PAGE: usize = 500;
const PULL_OVERLAP: i64 = 200;
pub const SYNC_CHANGED: &str = "omnex://sync-changed";

#[derive(Clone, Serialize, Deserialize)]
struct Session {
    access_token: String,
    refresh_token: String,
    expires_at: i64,
    user_id: String,
    email: String,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// off | idle | syncing | error | offline
    pub state: String,
    pub last_sync_at: i64,
    pub pending: i64,
    pub last_error: Option<String>,
    pub needs_passphrase: bool,
    pub has_vault: bool,
    pub vault_unlocked: bool,
    /// 4.7.0: a live connection to the server is open (instant sync).
    pub live: bool,
    /// 5.12: a warning that doesn't stop sync (clock off, files waiting to retry).
    pub notice: Option<String>,
}

/// Last time the encrypted vault was checked (ms); checked every 30 s.
static VAULT_CHECKED: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

#[derive(Default)]
pub struct Cloud {
    session: Mutex<Option<Session>>,
    status: Mutex<SyncStatus>,
    wake: tokio::sync::Notify,
    busy: tokio::sync::Mutex<()>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub configured: bool,
    pub url: String,
    pub signed_in: bool,
    pub email: Option<String>,
    pub offline_chosen: bool,
    /// Signed in with an account stored only on this PC (no server).
    pub local_account: bool,
    pub sync: SyncStatus,
}

struct Config {
    url: String,
    anon: String,
}

/// Built-in sync server (the owner's self-hosted Supabase, 4.6.1). A server
/// chosen in Server → Sync server overrides it. The anon key is public by
/// design; row-level security protects the data.
/// 4.6.2: the owner's server over Tailscale (reachable only from their tailnet).
const BUILT_IN_URL: &str = "https://desktop-o4rslts.tail8b74d9.ts.net";
const BUILT_IN_ANON: &str = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk1ODQxNDg5LCJleHAiOjE5NTM1MjE0ODl9.EkaTBDrD9rfiNiRYzy-AujStk7ugDVIoKxwmaurDPlI";

fn config(db: &Db) -> Option<Config> {
    let get = |k: &str| db.setting_get(k).ok().flatten().filter(|v| !v.trim().is_empty());
    let built_in = |env: Option<&'static str>, fallback: &'static str| env.unwrap_or(fallback).to_string();
    let url = get("cloud.url").unwrap_or_else(|| built_in(option_env!("OMNEX_SUPABASE_URL"), BUILT_IN_URL));
    let anon = get("cloud.anonKey").unwrap_or_else(|| built_in(option_env!("OMNEX_SUPABASE_ANON_KEY"), BUILT_IN_ANON));
    Some(Config { url: url.trim_end_matches('/').to_string(), anon })
}

/// 5.8.4: the sync server address in use (for the watchdog).
pub fn server_url(db: &Db) -> String {
    config(db).map(|c| c.url).unwrap_or_default()
}

/// 5.12 (SRV-22): the sync server address when this computer is signed in to it (a cloud session),
/// else None. Tracking and the Overview probe the server only then.
pub fn signed_in_url(app: &AppHandle) -> Option<String> {
    app.state::<Cloud>().current()?;
    config(&app.state::<Db>()).map(|c| c.url)
}

fn check_url(url: &str) -> AppResult<()> {
    let u = reqwest::Url::parse(url).map_err(|_| AppError::Invalid("That is not a valid server address.".into()))?;
    let local = matches!(u.host_str(), Some("localhost") | Some("127.0.0.1"));
    if u.scheme() == "https" || (u.scheme() == "http" && local) {
        Ok(())
    } else {
        Err(AppError::Invalid("The server address must start with https:// (http:// only for localhost).".into()))
    }
}

fn http() -> &'static reqwest::Client {
    crate::providers::http()
}

fn err_text(v: &Value, status: reqwest::StatusCode) -> String {
    for k in ["error_description", "msg", "message", "error"] {
        if let Some(s) = v.get(k).and_then(Value::as_str) {
            return s.to_string();
        }
    }
    format!("The cloud server answered {status}.")
}

async fn read_json(resp: reqwest::Response) -> AppResult<Value> {
    let status = resp.status();
    let text = resp.text().await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status.is_success() { Ok(v) } else { Err(AppError::Invalid(err_text(&v, status))) }
}

/// The server could not be reached at all (as opposed to answering with an error).
fn unreachable(e: &reqwest::Error) -> bool {
    e.is_connect() || e.is_timeout() || e.is_request()
}

// ---------- local accounts (4.6.1): sign-in that works without a server ----------
//
// Stored in this PC's settings (auth.* never syncs): a salted Argon2id hash,
// never the password. Data stays on this PC; "Sign in to cloud" later.

const LOCAL_CURRENT: &str = "auth.local.current";

/// Setting keys allow only [A-Za-z0-9._-], so accounts are keyed by a hash of the email.
fn local_key(email: &str) -> String {
    let h = Sha256::digest(email.as_bytes());
    let hex: String = h.iter().take(16).map(|b| format!("{b:02x}")).collect();
    format!("auth.local.account.{hex}")
}

fn local_hash(password: &str, salt: &str) -> AppResult<String> {
    Ok(B64.encode(e2e::derive(password, salt)?))
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn local_create(db: &Db, email: &str, password: &str) -> AppResult<()> {
    if db.setting_get(&local_key(email))?.is_some() {
        return Err(AppError::Invalid("An account with that email already exists on this PC. Sign in instead.".into()));
    }
    let salt = e2e::new_salt();
    db.setting_set(&local_key(email), &format!("{salt}${}", local_hash(password, &salt)?))?;
    db.setting_set(LOCAL_CURRENT, email)?;
    db.audit("auth.local_sign_up", email)
}

pub fn local_verify(db: &Db, email: &str, password: &str) -> AppResult<bool> {
    let Some(stored) = db.setting_get(&local_key(email))? else { return Ok(false) };
    let Some((salt, hash)) = stored.split_once('$') else { return Ok(false) };
    Ok(ct_eq(local_hash(password, salt)?.as_bytes(), hash.as_bytes()))
}

fn local_sign_in(db: &Db, email: &str, password: &str, why: &str) -> AppResult<()> {
    if local_verify(db, email, password)? {
        db.setting_set(LOCAL_CURRENT, email)?;
        db.setting_set("auth.offline", "0")?;
        db.audit("auth.local_sign_in", email)
    } else {
        Err(AppError::Invalid(why.into()))
    }
}

fn local_current(db: &Db) -> Option<String> {
    db.setting_get(LOCAL_CURRENT).ok().flatten().filter(|v| !v.is_empty())
}

fn net(e: reqwest::Error) -> AppError {
    AppError::Invalid(format!("Could not reach the cloud server: {e}"))
}

fn session_from(v: &Value) -> AppResult<Session> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(String::from);
    let user = v.get("user").cloned().unwrap_or(Value::Null);
    Ok(Session {
        access_token: s("access_token").ok_or_else(|| AppError::Invalid("Sign-in did not return a session.".into()))?,
        refresh_token: s("refresh_token").unwrap_or_default(),
        expires_at: now_ms() + v.get("expires_in").and_then(Value::as_i64).unwrap_or(3600) * 1000,
        user_id: user.get("id").and_then(Value::as_str).unwrap_or_default().to_string(),
        email: user.get("email").and_then(Value::as_str).unwrap_or_default().to_string(),
    })
}

// ---------- session persistence (refresh token lives in the OS credential store) ----------

/// 5.9: a test copy of Omnex (OMNEX_DATA_DIR, used by the version switcher and by testing) never uses
/// the real account. The sign-in lives in the OS credential store, not the data folder, so without this
/// a test copy would sign in as you and sync its test data to your real devices.
pub fn is_test_copy() -> bool {
    std::env::var_os(crate::versions::DATA_ENV).is_some_and(|v| !v.is_empty()) && std::env::var_os("OMNEX_TEST_SYNC").is_none()
}

fn save_session(s: Option<&Session>) {
    if is_test_copy() {
        return;
    }
    let Ok(e) = security::misc_entry("auth:session") else { return };
    match s {
        Some(s) => {
            let _ = e.set_password(&serde_json::to_string(s).unwrap_or_default());
        }
        None => {
            let _ = e.delete_credential();
        }
    }
}

fn load_session() -> Option<Session> {
    if is_test_copy() {
        return None;
    }
    let e = security::misc_entry("auth:session").ok()?;
    serde_json::from_str(&e.get_password().ok()?).ok()
}

impl Cloud {
    fn current(&self) -> Option<Session> {
        self.session.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn set(&self, s: Option<Session>) {
        save_session(s.as_ref());
        *self.session.lock().unwrap_or_else(|e| e.into_inner()) = s;
    }
    fn status(&self) -> SyncStatus {
        self.status.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn update(&self, f: impl FnOnce(&mut SyncStatus)) {
        f(&mut self.status.lock().unwrap_or_else(|e| e.into_inner()));
    }
}

/// A valid access token, refreshing it when it is about to expire.
/// 5.4 live link: (server URL, anon key, signed-in user id) used to check that
/// a phone's sign-in token belongs to the same Omnex account as this computer.
pub(crate) fn link_identity(app: &AppHandle) -> Option<(String, String, String)> {
    let cfg = config(&app.state::<Db>())?;
    let s = app.state::<Cloud>().current()?;
    Some((cfg.url, cfg.anon, s.user_id))
}

/// 5.10 (N150): a fresh sign-in token, for calling the server PC's link like the phone does.
pub(crate) async fn access_token(app: &AppHandle) -> AppResult<String> {
    access(app).await.map(|(_, s)| s.access_token)
}

async fn access(app: &AppHandle) -> AppResult<(Config, Session)> {
    let db = app.state::<Db>();
    let cfg = config(&db).ok_or_else(|| AppError::Invalid("Cloud sync is not set up.".into()))?;
    let cloud = app.state::<Cloud>();
    let s = cloud.current().ok_or_else(|| AppError::Invalid("Not signed in.".into()))?;
    if s.expires_at - now_ms() > 60_000 {
        return Ok((cfg, s));
    }
    let resp = http()
        .post(format!("{}/auth/v1/token?grant_type=refresh_token", cfg.url))
        .header("apikey", &cfg.anon)
        .json(&json!({ "refresh_token": s.refresh_token }))
        .send()
        .await
        .map_err(net)?;
    let status = resp.status();
    match read_json(resp).await {
        Ok(v) => {
            let fresh = session_from(&v)?;
            cloud.set(Some(fresh.clone()));
            Ok((cfg, fresh))
        }
        Err(e) => {
            if status.as_u16() == 400 || status.as_u16() == 401 {
                cloud.set(None); // refresh token revoked or expired: sign in again
            }
            Err(e)
        }
    }
}

fn authed(req: reqwest::RequestBuilder, cfg: &Config, s: &Session) -> reqwest::RequestBuilder {
    req.header("apikey", &cfg.anon).bearer_auth(&s.access_token)
}

/// Finishes any sign-in: refuses an account other than the one this
/// computer's data already belongs to, then stores the session.
async fn finish_sign_in(app: &AppHandle, s: Session) -> AppResult<()> {
    // 5.12 (SRV-02): a test copy never syncs its test data with the real account.
    if is_test_copy() {
        return Err(AppError::Invalid("This is a test copy of Omnex, so it doesn't sign in to sync. Sign in from your normal Omnex.".into()));
    }
    let db = app.state::<Db>();
    if let Some(owner) = db.sync_get("user")
        && owner != s.user_id
    {
        return Err(AppError::Invalid(
            "This computer's Omnex data already belongs to another account. Sign in with that account to keep the data separate.".into(),
        ));
    }
    if db.sync_get("user").is_none() {
        db.sync_put("user", &s.user_id)?;
        db.sync_put("last_seq", "0")?;
        db.sync_enqueue_all()?;
    }
    db.setting_set("auth.offline", "0")?;
    db.setting_set(LOCAL_CURRENT, "")?;
    db.audit("auth.sign_in", &s.email)?;
    app.state::<Cloud>().set(Some(s));
    app.state::<Cloud>().wake.notify_one();
    Ok(())
}

// ---------- commands: account ----------

#[tauri::command]
pub fn auth_status(app: AppHandle) -> AuthStatus {
    let db = app.state::<Db>();
    let cloud = app.state::<Cloud>();
    let cfg = config(&db);
    let s = cloud.current();
    let local = if s.is_none() { local_current(&db) } else { None };
    let mut sync = cloud.status();
    sync.pending = db.sync_pending();
    AuthStatus {
        configured: cfg.is_some(),
        url: cfg.map(|c| c.url).unwrap_or_default(),
        signed_in: s.is_some() || local.is_some(),
        local_account: local.is_some(),
        email: s.map(|s| s.email).or(local),
        offline_chosen: db.setting_get("auth.offline").ok().flatten().as_deref() == Some("1"),
        sync,
    }
}

/// Points Omnex at a Supabase project (hosted or self-hosted). The public
/// ("anon") key is not a secret; row-level security protects the data.
#[tauri::command]
pub async fn auth_configure(app: AppHandle, url: String, anon_key: String) -> AppResult<()> {
    let url = url.trim().trim_end_matches('/').to_string();
    check_url(&url)?;
    // Blank key: use the built-in one (same server family as the built-in address).
    let key = if anon_key.trim().is_empty() { BUILT_IN_ANON.to_string() } else { anon_key.trim().to_string() };
    let key = key.as_str();
    if key.len() < 20 || key.chars().any(char::is_whitespace) {
        return Err(AppError::Invalid("That does not look like a Supabase public key.".into()));
    }
    // 4.6.2: test the address and key before saving them.
    match http().get(format!("{url}/auth/v1/health")).header("apikey", key).send().await {
        Ok(r) if r.status().is_success() => {}
        Ok(r) if r.status().as_u16() == 401 || r.status().as_u16() == 403 => {
            return Err(AppError::Invalid(format!(
                "The server rejected that public key ({}). Copy the whole key again ({} characters entered).",
                r.status(),
                key.len()
            )));
        }
        Ok(r) => return Err(AppError::Invalid(format!("That server answered {}. Check the address.", r.status()))),
        Err(e) if unreachable(&e) => {
            return Err(AppError::Invalid("Can't reach that server. Check the address, and that Tailscale (or your network) is connected.".into()));
        }
        Err(e) => return Err(net(e)),
    }
    let db = app.state::<Db>();
    // 5.12 (SRV-17): a different server is a fresh start for sync: forget the old server's account and
    // position, so the first sign-in there is accepted and uploads everything on this computer.
    let moving = config(&db).is_some_and(|c| c.url != url);
    if moving {
        if app.state::<Cloud>().current().is_some() {
            return Err(AppError::Invalid("Sign out first, then change the server. Your data stays on this computer and is uploaded to the new server when you sign in there.".into()));
        }
        db.sync_forget_server()?;
        db.audit("sync.change_server", &url)?;
    }
    db.setting_set("cloud.url", &url)?;
    db.setting_set("cloud.anonKey", key)?;
    Ok(())
}

fn check_email(email: &str) -> AppResult<String> {
    let e = email.trim().to_lowercase();
    if e.len() < 5 || !e.contains('@') || e.contains(char::is_whitespace) {
        return Err(AppError::Invalid("Enter a valid email address.".into()));
    }
    Ok(e)
}

#[tauri::command]
pub async fn auth_sign_up(app: AppHandle, email: String, password: String) -> AppResult<String> {
    let email = check_email(&email)?;
    if password.chars().count() < 8 {
        return Err(AppError::Invalid("Use a password of at least 8 characters.".into()));
    }
    let db = app.state::<Db>();
    let Some(cfg) = config(&db) else {
        local_create(&db, &email, &password)?;
        remember_account(&db, &email, "local", None)?;
        return Ok("local".into());
    };
    let resp = match http().post(format!("{}/auth/v1/signup", cfg.url)).header("apikey", &cfg.anon).json(&json!({ "email": email, "password": password })).send().await {
        Ok(r) => r,
        // No server reachable: keep the account on this PC.
        Err(e) if unreachable(&e) => {
            local_create(&db, &email, &password)?;
            remember_account(&db, &email, "local", None)?;
            return Ok("local".into());
        }
        Err(e) => return Err(net(e)),
    };
    let v = read_json(resp).await?;
    if v.get("access_token").is_some() {
        finish_sign_in(&app, session_from(&v)?).await?;
        remember_account(&db, &email, "cloud", None)?;
        Ok("signed_in".into())
    } else {
        Ok("confirm_email".into())
    }
}

/// 4.7.0: sign in, then remember the account on this computer's sign-in
/// screen. With `remember`, the password is kept in the OS credential store
/// (Windows Credential Manager / macOS Keychain) for one-click sign-in.
#[tauri::command]
pub async fn auth_sign_in(app: AppHandle, email: String, password: String, remember: Option<bool>) -> AppResult<()> {
    let email = check_email(&email)?;
    let kind = sign_in_inner(&app, &email, &password).await?;
    remember_account(&app.state::<Db>(), &email, kind, remember.unwrap_or(false).then_some(password.as_str()))
}

/// One-click sign-in with a password saved by "Remember password".
#[tauri::command]
pub async fn auth_sign_in_saved(app: AppHandle, email: String) -> AppResult<()> {
    let email = check_email(&email)?;
    let pw = saved_password(&email).ok_or_else(|| AppError::Invalid("No saved password for this account. Type it once and tick \"Remember password\".".into()))?;
    let kind = sign_in_inner(&app, &email, &pw).await?;
    remember_account(&app.state::<Db>(), &email, kind, None)
}

/// Returns "cloud" or "local".
async fn sign_in_inner(app: &AppHandle, email: &str, password: &str) -> AppResult<&'static str> {
    let db = app.state::<Db>();
    let Some(cfg) = config(&db) else {
        local_sign_in(&db, email, password, "Wrong email or password.")?;
        return Ok("local");
    };
    let resp = match http()
        .post(format!("{}/auth/v1/token?grant_type=password", cfg.url))
        .header("apikey", &cfg.anon)
        .json(&json!({ "email": email, "password": password }))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) if unreachable(&e) => {
            local_sign_in(&db, email, password, "The sync server can't be reached, and there is no account with that email and password on this PC.")?;
            return Ok("local");
        }
        Err(e) => return Err(net(e)),
    };
    match read_json(resp).await {
        Ok(v) => finish_sign_in(app, session_from(&v)?).await.map(|_| "cloud"),
        // 4.6.2: never fall back silently when the server is reachable and says no.
        Err(e) => {
            if local_verify(&db, email, password)? {
                Err(AppError::Invalid(format!(
                    "The sync server rejected this email or password ({e}). It matches the account stored only on this computer, so your cloud account probably uses a different password. Use your cloud password, or choose \"Use offline on this PC\"."
                )))
            } else {
                Err(e)
            }
        }
    }
}

// ---------- saved accounts and profile (4.7.0) ----------

const ACCOUNTS: &str = "auth.accounts";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccount {
    pub email: String,
    #[serde(default)]
    pub name: String,
    /// "cloud" or "local".
    pub kind: String,
    pub last_used: i64,
    #[serde(default)]
    pub has_password: bool,
}

fn pw_entry(email: &str) -> AppResult<keyring::Entry> {
    let h = Sha256::digest(email.as_bytes());
    let hex: String = h.iter().take(12).map(|b| format!("{b:02x}")).collect();
    security::misc_entry(&format!("auth:pw:{hex}"))
}

fn saved_password(email: &str) -> Option<String> {
    pw_entry(email).ok()?.get_password().ok()
}

pub fn accounts_load(db: &Db) -> Vec<SavedAccount> {
    db.setting_get(ACCOUNTS).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn accounts_save(db: &Db, list: &[SavedAccount]) -> AppResult<()> {
    db.setting_set(ACCOUNTS, &serde_json::to_string(list).unwrap_or_else(|_| "[]".into()))
}

/// Adds or refreshes an account on this computer's sign-in screen.
pub fn remember_account(db: &Db, email: &str, kind: &str, password: Option<&str>) -> AppResult<()> {
    if let Some(pw) = password
        && let Ok(e) = pw_entry(email)
    {
        let _ = e.set_password(pw);
    }
    let name = db.setting_get("profile.name").ok().flatten().unwrap_or_default();
    let mut list = accounts_load(db);
    list.retain(|a| a.email != email);
    list.insert(0, SavedAccount { email: email.to_string(), name, kind: kind.to_string(), last_used: now_ms(), has_password: false });
    list.truncate(8);
    accounts_save(db, &list)
}

#[tauri::command]
pub fn auth_accounts(db: tauri::State<'_, Db>) -> Vec<SavedAccount> {
    accounts_load(&db)
        .into_iter()
        .map(|mut a| {
            a.has_password = saved_password(&a.email).is_some();
            a
        })
        .collect()
}

/// Removes an account from this computer's sign-in screen (and its saved password).
#[tauri::command]
pub fn auth_forget_account(db: tauri::State<'_, Db>, email: String) -> AppResult<()> {
    if let Ok(e) = pw_entry(&email) {
        let _ = e.delete_credential();
    }
    let mut list = accounts_load(&db);
    list.retain(|a| a.email != email);
    accounts_save(&db, &list)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub email: Option<String>,
    pub name: String,
    pub avatar: Option<String>,
    pub kind: String,
}

#[tauri::command]
pub fn auth_profile(app: AppHandle) -> Profile {
    let db = app.state::<Db>();
    let st = auth_status(app.clone());
    Profile {
        email: st.email,
        name: db.setting_get("profile.name").ok().flatten().unwrap_or_default(),
        avatar: db.setting_get("profile.avatar").ok().flatten().filter(|a| !a.is_empty()),
        kind: if st.local_account { "local".into() } else if st.signed_in { "cloud".into() } else { "none".into() },
    }
}

/// Name and picture sync to your other computers like any setting. The
/// picture must be a small image data URL (the app resizes it first).
#[tauri::command]
pub async fn auth_profile_set(app: AppHandle, name: String, avatar: Option<String>) -> AppResult<()> {
    let name: String = name.trim().chars().take(60).collect();
    if let Some(a) = &avatar
        && !a.is_empty()
        && (!a.starts_with("data:image/") || a.len() > 200_000)
    {
        return Err(AppError::Invalid("Use a JPG or PNG picture; it is resized automatically.".into()));
    }
    let db = app.state::<Db>();
    db.setting_set("profile.name", &name)?;
    if let Some(a) = avatar {
        db.setting_set("profile.avatar", &a)?;
    }
    if let Some(email) = auth_status(app.clone()).email {
        let mut list = accounts_load(&db);
        if let Some(acc) = list.iter_mut().find(|a| a.email == email) {
            acc.name = name.clone();
        }
        accounts_save(&db, &list)?;
    }
    // Cloud accounts also keep the display name on the server.
    if let Ok((cfg, s)) = access(&app).await {
        let _ = authed(http().put(format!("{}/auth/v1/user", cfg.url)), &cfg, &s).json(&json!({ "data": { "name": name } })).send().await;
    }
    Ok(())
}

/// Changes the password of the signed-in account after checking the current one.
#[tauri::command]
pub async fn auth_change_password(app: AppHandle, current: String, new_password: String) -> AppResult<()> {
    if new_password.chars().count() < 8 {
        return Err(AppError::Invalid("Use a new password of at least 8 characters.".into()));
    }
    let db = app.state::<Db>();
    let st = auth_status(app.clone());
    let email = st.email.clone().ok_or_else(|| AppError::Invalid("Sign in first.".into()))?;
    if st.local_account {
        if !local_verify(&db, &email, &current)? {
            return Err(AppError::Invalid("Your current password is not correct.".into()));
        }
        let salt = e2e::new_salt();
        db.setting_set(&local_key(&email), &format!("{salt}${}", local_hash(&new_password, &salt)?))?;
    } else {
        let cfg = config(&db).ok_or_else(|| AppError::Invalid("Cloud sync is not set up.".into()))?;
        // Re-check the current password (fresh session).
        let v = read_json(
            http()
                .post(format!("{}/auth/v1/token?grant_type=password", cfg.url))
                .header("apikey", &cfg.anon)
                .json(&json!({ "email": email, "password": current }))
                .send()
                .await
                .map_err(net)?,
        )
        .await
        .map_err(|_| AppError::Invalid("Your current password is not correct.".into()))?;
        let s = session_from(&v)?;
        read_json(authed(http().put(format!("{}/auth/v1/user", cfg.url)), &cfg, &s).json(&json!({ "password": new_password })).send().await.map_err(net)?).await?;
        app.state::<Cloud>().set(Some(s));
    }
    if saved_password(&email).is_some()
        && let Ok(e) = pw_entry(&email)
    {
        let _ = e.set_password(&new_password);
    }
    db.audit("auth.change_password", &email)
}

// ---------- 4.7.0 account and server tools ----------

/// F4: turns the local account into a cloud account with the same email and
/// password, then uploads this computer's data.
#[tauri::command]
pub async fn auth_upgrade_local(app: AppHandle, password: String) -> AppResult<String> {
    let db = app.state::<Db>();
    let email = local_current(&db).ok_or_else(|| AppError::Invalid("You're not signed in with a local account.".into()))?;
    if !local_verify(&db, &email, &password)? {
        return Err(AppError::Invalid("That isn't the password for this local account.".into()));
    }
    let cfg = config(&db).ok_or_else(|| AppError::Invalid("Cloud sync is not set up.".into()))?;
    let resp = match http().post(format!("{}/auth/v1/signup", cfg.url)).header("apikey", &cfg.anon).json(&json!({ "email": email, "password": password })).send().await {
        Ok(r) => r,
        Err(e) if unreachable(&e) => return Err(AppError::Invalid("The sync server can't be reached yet. Check Tailscale or your connection.".into())),
        Err(e) => return Err(net(e)),
    };
    let v = match read_json(resp).await {
        Ok(v) => v,
        // Already registered: sign in with the same password instead.
        Err(_) => {
            sign_in_inner(&app, &email, &password).await?;
            remember_account(&db, &email, "cloud", None)?;
            return Ok("signed_in".into());
        }
    };
    if v.get("access_token").is_none() {
        return Ok("confirm_email".into());
    }
    finish_sign_in(&app, session_from(&v)?).await?;
    remember_account(&db, &email, "cloud", None)?;
    Ok("signed_in".into())
}

/// Crockford base32 (no I, L, O, U), grouped by 4 for printing.
const B32: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

fn to_code(bytes: &[u8]) -> String {
    let mut out = String::new();
    let (mut acc, mut bits) = (0u32, 0u32);
    for b in bytes {
        acc = (acc << 8) | *b as u32;
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(B32[((acc >> bits) & 31) as usize] as char);
        }
    }
    if bits > 0 {
        out.push(B32[((acc << (5 - bits)) & 31) as usize] as char);
    }
    out.as_bytes().chunks(4).map(|c| String::from_utf8_lossy(c).to_string()).collect::<Vec<_>>().join("-")
}

fn from_code(code: &str) -> Option<Vec<u8>> {
    let (mut acc, mut bits) = (0u32, 0u32);
    let mut out = Vec::new();
    for ch in code.chars().filter(|c| c.is_ascii_alphanumeric()) {
        let ch = match ch.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        };
        let v = B32.iter().position(|a| *a as char == ch)? as u32;
        acc = (acc << 5) | v;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}

/// F7: a printable recovery key that unlocks the vault if the sync passphrase
/// is forgotten. It is the vault key itself, so keep it safe.
#[tauri::command]
pub fn vault_recovery_key() -> AppResult<String> {
    let key = vault_key().ok_or_else(|| AppError::Invalid("Unlock your keys with your sync passphrase first.".into()))?;
    Ok(to_code(&key))
}

#[tauri::command]
pub async fn vault_unlock_recovery(app: AppHandle, code: String) -> AppResult<usize> {
    let bytes = from_code(&code).filter(|b| b.len() >= 32).ok_or_else(|| AppError::Invalid("That recovery key isn't complete.".into()))?;
    let key: [u8; 32] = bytes[..32].try_into().map_err(|_| AppError::Invalid("Bad recovery key.".into()))?;
    let (cfg, s) = access(&app).await?;
    let row = vault_get(&cfg, &s).await?.ok_or_else(|| AppError::Invalid("This account has no encrypted keys yet.".into()))?;
    let plain = e2e::open(&key, &row.nonce, &row.ciphertext).map_err(|_| AppError::Invalid("That recovery key doesn't match this account.".into()))?;
    let db = app.state::<Db>();
    let (n, _) = import_bundle(&db, &plain)?;
    db.sync_put("vault_salt", &row.salt)?;
    db.sync_put("vault_seen", &row.updated_at.to_string())?;
    set_vault_key(Some(&key));
    app.state::<Cloud>().update(|st| {
        st.has_vault = true;
        st.vault_unlocked = true;
        st.needs_passphrase = false;
    });
    db.audit("sync.vault_recovery", &format!("{n} keys restored"))?;
    Ok(n)
}

/// F3: switch this computer to a different account. The current data is kept
/// as a backup file and Omnex restarts with an empty database.
#[tauri::command]
pub async fn auth_start_fresh(app: AppHandle, confirm: String, remove_keys: Option<bool>) -> AppResult<()> {
    if confirm.trim() != "START FRESH" {
        return Err(AppError::Invalid("Type START FRESH to confirm.".into()));
    }
    let dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    std::fs::write(dir.join(crate::storage::RESET_MARKER), b"1")?;
    app.state::<Db>().audit("auth.start_fresh", if remove_keys != Some(false) { "keys removed" } else { "keys kept" })?;
    save_session(None);
    set_vault_key(None);
    // 5.12 (SRV-38): unless asked to keep them, the old account's API keys go too, so the next
    // account's first vault upload doesn't carry them to its devices.
    if remove_keys != Some(false) {
        for p in security::CREDENTIAL_PROVIDERS {
            let _ = security::delete_synced(p);
        }
    }
    app.restart();
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheck {
    pub name: String,
    pub ok: bool,
    pub status: u16,
    pub ms: u64,
}

/// F15: checks the sync server's sign-in, data and file services.
#[tauri::command]
pub async fn server_health(app: AppHandle) -> AppResult<Vec<HealthCheck>> {
    let cfg = config(&app.state::<Db>()).ok_or_else(|| AppError::Invalid("Cloud sync is not set up.".into()))?;
    let mut out = Vec::new();
    for (name, path) in [("Sign-in", "/auth/v1/health"), ("Data", "/rest/v1/omnex_vault?select=updated_at&limit=0"), ("Files", "/storage/v1/version"), ("Live sync", "/realtime/v1/api/ping")] {
        let t = std::time::Instant::now();
        let r = http().get(format!("{}{path}", cfg.url)).header("apikey", &cfg.anon).timeout(Duration::from_secs(8)).send().await;
        let ms = t.elapsed().as_millis() as u64;
        let (ok, status) = match r {
            Ok(r) => (r.status().is_success() || r.status().as_u16() == 404 && name == "Live sync", r.status().as_u16()),
            Err(_) => (false, 0),
        };
        out.push(HealthCheck { name: name.into(), ok, status, ms });
    }
    Ok(out)
}

#[tauri::command]
pub async fn auth_reset_password(app: AppHandle, email: String) -> AppResult<()> {
    let email = check_email(&email)?;
    let cfg = config(&app.state::<Db>()).ok_or_else(|| AppError::Invalid("Password reset needs the sync server.".into()))?;
    let resp = match http().post(format!("{}/auth/v1/recover", cfg.url)).header("apikey", &cfg.anon).json(&json!({ "email": email })).send().await {
        Ok(r) => r,
        Err(e) if unreachable(&e) => {
            return Err(AppError::Invalid("Password reset needs the sync server, which can't be reached. Accounts stored only on this PC can't be reset by email.".into()));
        }
        Err(e) => return Err(net(e)),
    };
    read_json(resp).await?;
    Ok(())
}

/// PKCE verifier and its S256 challenge.
pub fn pkce_pair() -> (String, String) {
    use chacha20poly1305::aead::OsRng;
    use chacha20poly1305::aead::rand_core::RngCore;
    let mut b = [0u8; 32];
    OsRng.fill_bytes(&mut b);
    let verifier = B64URL.encode(b);
    (verifier.clone(), pkce_challenge(&verifier))
}

pub fn pkce_challenge(verifier: &str) -> String {
    B64URL.encode(Sha256::digest(verifier.as_bytes()))
}

/// Pulls `code` (or an error message) out of the browser's request line.
pub fn parse_callback(request: &str) -> Result<String, String> {
    let line = request.lines().next().unwrap_or("");
    let path = line.split_whitespace().nth(1).unwrap_or("");
    let url = reqwest::Url::parse(&format!("http://127.0.0.1{path}")).map_err(|_| "Bad sign-in response.".to_string())?;
    if url.path() != "/callback" {
        return Err("Unexpected sign-in response.".into());
    }
    let mut code = None;
    let mut error = None;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "error_description" => error = Some(v.into_owned()),
            "error" if error.is_none() => error = Some(v.into_owned()),
            _ => {}
        }
    }
    code.ok_or_else(|| error.unwrap_or_else(|| "Sign-in was cancelled.".into()))
}

/// Google sign-in: opens the system browser and waits (up to 3 minutes) for
/// the redirect on 127.0.0.1. Omnex never sees the Google password.
#[tauri::command]
pub async fn auth_google(app: AppHandle) -> AppResult<()> {
    let cfg = config(&app.state::<Db>()).ok_or_else(|| AppError::Invalid("Cloud sync is not set up.".into()))?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", CALLBACK_PORT))
        .await
        .map_err(|_| AppError::Invalid(format!("Port {CALLBACK_PORT} is busy. Close other sign-in windows and try again.")))?;
    let (verifier, challenge) = pkce_pair();
    let redirect = format!("http://127.0.0.1:{CALLBACK_PORT}/callback");
    let url = reqwest::Url::parse_with_params(
        &format!("{}/auth/v1/authorize", cfg.url),
        &[("provider", "google"), ("redirect_to", redirect.as_str()), ("code_challenge", challenge.as_str()), ("code_challenge_method", "s256")],
    )
    .map_err(|e| AppError::Invalid(e.to_string()))?;
    app.opener().open_url(url.to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))?;

    let code = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut sock, _) = listener.accept().await.map_err(|e| AppError::Invalid(e.to_string()))?;
            let mut buf = vec![0u8; 8192];
            let n = sock.read(&mut buf).await.unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            if req.starts_with("GET /favicon") {
                let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await;
                continue;
            }
            let result = parse_callback(&req);
            let body = match &result {
                Ok(_) => "<h2>Signed in to Omnex.</h2><p>You can close this tab and go back to Omnex.</p>".to_string(),
                Err(e) => format!("<h2>Sign-in did not finish.</h2><p>{}</p>", e.replace('<', "&lt;")),
            };
            let page = format!(
                "<!doctype html><meta charset=utf-8><title>Omnex</title><body style=\"font-family:system-ui;background:#0f0d17;color:#ece9f6;padding:48px\">{body}</body>"
            );
            let _ = sock
                .write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes())
                .await;
            return result.map_err(AppError::Invalid);
        }
    })
    .await
    .map_err(|_| AppError::Invalid("Google sign-in timed out. Try again.".into()))??;

    let v = read_json(
        http()
            .post(format!("{}/auth/v1/token?grant_type=pkce", cfg.url))
            .header("apikey", &cfg.anon)
            .json(&json!({ "auth_code": code, "code_verifier": verifier }))
            .send()
            .await
            .map_err(net)?,
    )
    .await?;
    finish_sign_in(&app, session_from(&v)?).await
}

/// Signs out on this computer. Local data stays; it belongs to this account.
#[tauri::command]
pub async fn auth_sign_out(app: AppHandle) -> AppResult<()> {
    if let Ok((cfg, s)) = access(&app).await {
        let _ = authed(http().post(format!("{}/auth/v1/logout", cfg.url)), &cfg, &s).send().await;
    }
    app.state::<Cloud>().set(None);
    app.state::<Cloud>().update(|st| *st = SyncStatus { state: "off".into(), ..Default::default() });
    app.state::<Db>().setting_set(LOCAL_CURRENT, "")?;
    app.state::<Db>().audit("auth.sign_out", "")?;
    Ok(())
}

#[tauri::command]
pub fn auth_use_offline(app: AppHandle, on: bool) -> AppResult<()> {
    app.state::<Db>().setting_set("auth.offline", if on { "1" } else { "0" })
}

// ---------- commands: sync + vault ----------

#[tauri::command]
pub fn sync_now(app: AppHandle) {
    app.state::<Cloud>().wake.notify_one();
}

/// 5.12 (SRV-04): pulls every row again and re-uploads everything on this computer (dated by each
/// row's own time, so newer server rows still win). Use it after a server backup is restored.
#[tauri::command]
pub fn sync_resync(app: AppHandle) -> AppResult<usize> {
    let db = app.state::<Db>();
    let n = db.sync_resync()?;
    db.audit("sync.resync", &format!("{n} rows queued"))?;
    app.state::<Cloud>().wake.notify_one();
    Ok(n)
}

fn vault_key() -> Option<[u8; 32]> {
    let e = security::misc_entry("sync:vaultkey").ok()?;
    let v = B64.decode(e.get_password().ok()?).ok()?;
    v.try_into().ok()
}

fn set_vault_key(k: Option<&[u8; 32]>) {
    if let Ok(e) = security::misc_entry("sync:vaultkey") {
        match k {
            Some(k) => {
                let _ = e.set_password(&B64.encode(k));
            }
            None => {
                let _ = e.delete_credential();
            }
        }
    }
}

#[derive(Deserialize)]
struct VaultRow {
    salt: String,
    nonce: String,
    ciphertext: String,
    updated_at: i64,
}

async fn vault_get(cfg: &Config, s: &Session) -> AppResult<Option<VaultRow>> {
    let v = read_json(
        authed(http().get(format!("{}/rest/v1/omnex_vault?select=salt,nonce,ciphertext,updated_at", cfg.url)), cfg, s).send().await.map_err(net)?,
    )
    .await?;
    Ok(serde_json::from_value::<Vec<VaultRow>>(v).unwrap_or_default().into_iter().next())
}

// Vault bundle v2 (4.7.0): {"v":2,"items":{provider:{"s":secret,"t":ms}|{"d":true,"t":ms}}}.
// Per key, the newest change wins, so a deletion on one computer reaches the
// others (key deletion sync). Change times live in sync_state "vault_meta".

type VaultMeta = std::collections::BTreeMap<String, (i64, bool)>;

fn vault_meta(db: &Db) -> VaultMeta {
    let mut m: VaultMeta = db.sync_get("vault_meta").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    for (p, t, d) in security::CHANGES.lock().unwrap_or_else(|e| e.into_inner()).drain(..) {
        m.insert(p, (t, d));
    }
    m
}

fn save_vault_meta(db: &Db, m: &VaultMeta) -> AppResult<()> {
    db.sync_put("vault_meta", &serde_json::to_string(m).unwrap_or_default())
}

fn secrets_bundle(db: &Db) -> AppResult<Vec<u8>> {
    let meta = vault_meta(db);
    let mut items = serde_json::Map::new();
    for p in security::CREDENTIAL_PROVIDERS {
        let t = meta.get(*p).map(|x| x.0).unwrap_or(0);
        if let Some(sec) = security::read(p)? {
            items.insert((*p).to_string(), json!({ "s": sec, "t": t }));
        } else if meta.get(*p).is_some_and(|x| x.1) {
            items.insert((*p).to_string(), json!({ "d": true, "t": t }));
        }
    }
    save_vault_meta(db, &meta)?;
    Ok(json!({ "v": 2, "items": items }).to_string().into_bytes())
}

/// Applies a bundle from the cloud. Returns how many keys changed here, and
/// whether this computer has newer changes that should be uploaded.
fn import_bundle(db: &Db, plain: &[u8]) -> AppResult<(usize, bool)> {
    let v: Value = serde_json::from_slice(plain).map_err(|_| AppError::Invalid("Bad secrets bundle.".into()))?;
    let mut meta = vault_meta(db);
    let mut changed = 0;
    let mut local_newer = false;
    if v.get("v").and_then(Value::as_i64) == Some(2) {
        let items = v.get("items").and_then(Value::as_object).cloned().unwrap_or_default();
        for p in security::CREDENTIAL_PROVIDERS {
            let local_t = meta.get(*p).map(|x| x.0).unwrap_or(0);
            match items.get(*p) {
                Some(item) => {
                    let t = item.get("t").and_then(Value::as_i64).unwrap_or(0);
                    if t > local_t || (t == local_t && local_t == 0) {
                        if item.get("d").and_then(Value::as_bool) == Some(true) {
                            security::delete_synced(p)?;
                            meta.insert((*p).to_string(), (t, true));
                        } else if let Some(sec) = item.get("s").and_then(Value::as_str) {
                            if security::read(p)?.as_deref() != Some(sec) {
                                security::store_synced(p, sec)?;
                                changed += 1;
                            }
                            meta.insert((*p).to_string(), (t, false));
                        }
                    } else if t < local_t {
                        local_newer = true;
                    }
                }
                None => {
                    if local_t > 0 || security::read(p)?.is_some() {
                        local_newer = true;
                    }
                }
            }
        }
    } else if let Some(m) = v.as_object() {
        // v1 (4.6.x): a plain provider → secret map.
        for (k, val) in m {
            if let Some(sec) = val.as_str()
                && security::CREDENTIAL_PROVIDERS.contains(&k.as_str())
            {
                security::store_synced(k, sec)?;
                changed += 1;
            }
        }
        local_newer = true; // upgrade the cloud copy to v2
    }
    save_vault_meta(db, &meta)?;
    Ok((changed, local_newer))
}

async fn vault_put(db: &Db, cfg: &Config, s: &Session, salt: &str, key: &[u8; 32]) -> AppResult<i64> {
    let (nonce, ct) = e2e::seal(key, &secrets_bundle(db)?)?;
    let at = now_ms();
    read_json(
        authed(http().post(format!("{}/rest/v1/omnex_vault", cfg.url)), cfg, s)
            .header("Prefer", "resolution=merge-duplicates,return=minimal")
            .json(&json!({ "salt": salt, "nonce": nonce, "ciphertext": ct, "updated_at": at }))
            .send()
            .await
            .map_err(net)?,
    )
    .await?;
    Ok(at)
}

/// First computer: choose the sync passphrase and upload the encrypted bundle.
#[tauri::command]
pub async fn vault_create(app: AppHandle, passphrase: String) -> AppResult<()> {
    let (cfg, s) = access(&app).await?;
    if vault_get(&cfg, &s).await?.is_some() {
        return Err(AppError::Invalid("This account already has a sync passphrase. Enter it to unlock your keys.".into()));
    }
    let salt = e2e::new_salt();
    let key = e2e::derive(&passphrase, &salt)?;
    let at = vault_put(&app.state::<Db>(), &cfg, &s, &salt, &key).await?;
    let db = app.state::<Db>();
    db.sync_put("vault_salt", &salt)?;
    db.sync_put("vault_seen", &at.to_string())?;
    set_vault_key(Some(&key));
    security::VAULT_DIRTY.store(false, Ordering::SeqCst);
    app.state::<Cloud>().update(|st| {
        st.has_vault = true;
        st.vault_unlocked = true;
        st.needs_passphrase = false;
    });
    db.audit("sync.vault_create", "")?;
    Ok(())
}

/// Another computer: enter the passphrase to restore API keys and tokens.
#[tauri::command]
pub async fn vault_unlock(app: AppHandle, passphrase: String) -> AppResult<usize> {
    let (cfg, s) = access(&app).await?;
    let row = vault_get(&cfg, &s).await?.ok_or_else(|| AppError::Invalid("This account has no sync passphrase yet.".into()))?;
    let key = e2e::derive(&passphrase, &row.salt)?;
    let (n, _) = import_bundle(&app.state::<Db>(), &e2e::open(&key, &row.nonce, &row.ciphertext)?)?;
    let db = app.state::<Db>();
    db.sync_put("vault_salt", &row.salt)?;
    db.sync_put("vault_seen", &row.updated_at.to_string())?;
    set_vault_key(Some(&key));
    app.state::<Cloud>().update(|st| {
        st.has_vault = true;
        st.vault_unlocked = true;
        st.needs_passphrase = false;
    });
    db.audit("sync.vault_unlock", &format!("{n} keys restored"))?;
    Ok(n)
}

// ---------- the sync cycle ----------

async fn sync_vault(app: &AppHandle, cfg: &Config, s: &Session) -> AppResult<()> {
    let db = app.state::<Db>();
    let cloud = app.state::<Cloud>();
    let row = vault_get(cfg, s).await?;
    let key = vault_key();
    let local_salt = db.sync_get("vault_salt");
    let unlocked = key.is_some() && row.as_ref().is_some_and(|r| Some(&r.salt) == local_salt.as_ref());
    cloud.update(|st| {
        st.has_vault = row.is_some();
        st.vault_unlocked = unlocked;
        st.needs_passphrase = row.is_some() && !unlocked;
    });
    let (Some(row), Some(key), true) = (row, key, unlocked) else { return Ok(()) };
    let seen: i64 = db.sync_get("vault_seen").and_then(|v| v.parse().ok()).unwrap_or(0);
    if row.updated_at > seen {
        let (_, local_newer) = import_bundle(&db, &e2e::open(&key, &row.nonce, &row.ciphertext)?)?;
        db.sync_put("vault_seen", &row.updated_at.to_string())?;
        if local_newer {
            security::VAULT_DIRTY.store(true, Ordering::SeqCst);
        }
    }
    if security::VAULT_DIRTY.swap(false, Ordering::SeqCst) {
        let at = vault_put(&db, cfg, s, &row.salt, &key).await?;
        db.sync_put("vault_seen", &at.to_string())?;
    }
    Ok(())
}

fn object_path(user: &str, tbl: &str, key: &str) -> String {
    format!("{user}/{tbl}/{key}")
}

fn local_file(db: &Db, tbl: &str, key: &str) -> Option<String> {
    db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row(&format!("SELECT path FROM {tbl} WHERE id = ?1"), [key], |r| r.get::<_, String>(0)).optional()?)
    })
    .ok()
    .flatten()
}

/// Local folder for a synced file table (attachments, snapshots, note files).
fn file_dir(data_dir: &std::path::Path, tbl: &str) -> Option<std::path::PathBuf> {
    Some(data_dir.join(match tbl {
        "attachments" => "attachments",
        "snapshots" => "snapshots",
        "note_files" => "note-files",
        _ => return None,
    }))
}

/// 5.12 (SRV-10): the local path chosen for a pulled file, or None when the key isn't safe in a file name.
fn synced_path(data_dir: &std::path::Path, tbl: &str, key: &str, name: Option<&str>) -> Option<std::path::PathBuf> {
    if !crate::sync::safe_key(key) {
        return None;
    }
    let dir = file_dir(data_dir, tbl)?;
    Some(match tbl {
        "attachments" => dir.join(format!("synced-{key}")),
        "snapshots" => dir.join(format!("{key}.omnex.json")),
        // 5.8.4: files attached to notes keep their name so they open in the right app.
        _ => dir.join(format!("{key}-{}", crate::notes::safe_name(name.unwrap_or("file")))),
    })
}

/// 5.12 (SRV-10): a download may only write directly inside its table's folder.
fn inside_file_dir(data_dir: &std::path::Path, tbl: &str, path: &std::path::Path) -> bool {
    let Some(dir) = file_dir(data_dir, tbl) else { return false };
    // file_name() is None for a last component of "..".
    path.parent() == Some(dir.as_path()) && path.file_name().is_some()
}

/// Fetches one synced file. Ok(true) when done (written, already there, or nothing to fetch).
async fn download_file(db: &Db, data_dir: &std::path::Path, cfg: &Config, s: &Session, tbl: &str, key: &str) -> AppResult<bool> {
    let Some(path) = local_file(db, tbl, key).filter(|p| !p.is_empty()) else { return Ok(true) };
    let path = std::path::PathBuf::from(path);
    if !crate::sync::safe_key(key) || !inside_file_dir(data_dir, tbl, &path) {
        return Ok(true); // never written outside the data folder
    }
    if path.exists() {
        return Ok(true);
    }
    let url = format!("{}/storage/v1/object/authenticated/{BUCKET}/{}", cfg.url, object_path(&s.user_id, tbl, key));
    let resp = authed(http().get(url), cfg, s).send().await.map_err(net)?;
    if !resp.status().is_success() {
        return Ok(false);
    }
    let bytes = resp.bytes().await.map_err(net)?;
    std::fs::write(&path, &bytes)?;
    Ok(true)
}

/// Uploads one synced file. Ok(true) when done (uploaded, too big to sync, or gone).
async fn upload_file(db: &Db, cfg: &Config, s: &Session, tbl: &str, key: &str) -> AppResult<bool> {
    let Some(path) = local_file(db, tbl, key) else { return Ok(true) };
    let Ok(meta) = std::fs::metadata(&path) else { return Ok(true) };
    if meta.len() > MAX_FILE {
        return Ok(true);
    }
    let bytes = std::fs::read(&path)?;
    let obj = format!("{}/storage/v1/object/{BUCKET}/{}", cfg.url, object_path(&s.user_id, tbl, key));
    let resp = authed(http().post(obj), cfg, s).header("x-upsert", "true").header("Content-Type", "application/octet-stream").body(bytes).send().await.map_err(net)?;
    if !resp.status().is_success() {
        eprintln!("sync: upload {tbl}/{key} failed ({})", resp.status());
    }
    Ok(resp.status().is_success())
}

/// 5.12 (SRV-09): how far this computer's clock is from the server's (ms, from the Date header).
static CLOCK_SKEW_MS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

fn note_skew(resp: &reqwest::Response) {
    if let Some(d) = resp.headers().get(reqwest::header::DATE).and_then(|v| v.to_str().ok()).and_then(|t| chrono::DateTime::parse_from_rfc2822(t).ok()) {
        CLOCK_SKEW_MS.store(now_ms() - d.timestamp_millis(), Ordering::SeqCst);
    }
}

/// Rows pulled and the tables they touched.
type Pulled = (usize, std::collections::BTreeSet<String>);

async fn pull(app: &AppHandle, cfg: &Config, s: &Session) -> AppResult<Pulled> {
    let db = app.state::<Db>();
    let data_dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    for t in ["attachments", "snapshots", "note_files"] {
        if let Some(d) = file_dir(&data_dir, t) {
            let _ = std::fs::create_dir_all(d);
        }
    }
    let fix = |tbl: &str, key: &str, m: &mut serde_json::Map<String, Value>| {
        if file_dir(&data_dir, tbl).is_none() {
            return;
        }
        // An unsafe key gets no local path (and no download), never the sender's path.
        let p = synced_path(&data_dir, tbl, key, m.get("name").and_then(Value::as_str)).map(|p| p.display().to_string()).unwrap_or_default();
        m.insert("path".into(), Value::String(p));
    };
    let mut total = 0;
    let mut tables = std::collections::BTreeSet::new();
    loop {
        let last: i64 = db.sync_get("last_seq").and_then(|v| v.parse().ok()).unwrap_or(0);
        let from = (last - PULL_OVERLAP).max(0);
        let resp = authed(
            http().get(format!(
                "{}/rest/v1/omnex_rows?select=tbl,key,data,deleted,ts,device,seq&seq=gt.{}&order=seq.asc&limit={PULL_PAGE}",
                cfg.url, from
            )),
            cfg,
            s,
        )
        .send()
        .await
        .map_err(net)?;
        note_skew(&resp);
        let v = read_json(resp).await?;
        let rows: Vec<Incoming> = serde_json::from_value(v).map_err(|e| AppError::Invalid(format!("Unexpected sync data: {e}")))?;
        let fresh: Vec<Incoming> = rows.iter().filter(|r| r.seq > last).cloned().collect();
        if fresh.is_empty() {
            break;
        }
        let rep = db.sync_apply(&rows, &fix)?;
        total += rep.applied;
        tables.extend(rep.tables);
        if let Some(ts) = fresh.iter().map(|r| r.ts).max() {
            db.sync_seen_ts(ts)?;
        }
        // 5.12 (SRV-06): a file that isn't on the server yet (still uploading) is retried later.
        for (tbl, key) in rep.files {
            match download_file(&db, &data_dir, cfg, s, &tbl, &key).await {
                Ok(true) => db.sync_retry_done(crate::sync::FILES_DOWN, &tbl, &key)?,
                _ => db.sync_retry_failed(crate::sync::FILES_DOWN, &tbl, &key, now_ms())?,
            }
        }
        let max = fresh.iter().map(|r| r.seq).max().unwrap_or(last);
        db.sync_put("last_seq", &max.to_string())?;
        if rows.len() < PULL_PAGE {
            break;
        }
    }
    Ok((total, tables))
}

fn has_file(tbl: &str) -> bool {
    tbl == "attachments" || tbl == "snapshots" || tbl == "note_files"
}

async fn push(app: &AppHandle, cfg: &Config, s: &Session) -> AppResult<usize> {
    let db = app.state::<Db>();
    let mut total = 0;
    for _ in 0..200 {
        let rows: Vec<Outgoing> = db.sync_outgoing(300, 2 * 1024 * 1024)?;
        if rows.is_empty() {
            break;
        }
        // 5.12 (SRV-06/07): files go up before their rows, so another device that pulls the row at
        // once finds the file. A file the server refuses no longer blocks the batch: its row is
        // pushed and acked, and the file is retried on later cycles.
        // Any per-file problem (refused, timed out, file locked) goes to the retry list; if the server
        // is unreachable altogether, the row push below fails and the batch waits as before.
        for r in rows.iter().filter(|r| has_file(&r.tbl) && !r.deleted) {
            match upload_file(&db, cfg, s, &r.tbl, &r.key).await {
                Ok(true) => db.sync_retry_done(crate::sync::FILES_UP, &r.tbl, &r.key)?,
                Ok(false) | Err(_) => db.sync_retry_failed(crate::sync::FILES_UP, &r.tbl, &r.key, now_ms())?,
            }
        }
        read_json(authed(http().post(format!("{}/rest/v1/rpc/omnex_push", cfg.url)), cfg, s).json(&json!({ "rows": rows })).send().await.map_err(net)?).await?;
        for r in rows.iter().filter(|r| has_file(&r.tbl) && r.deleted) {
            let obj = format!("{}/storage/v1/object/{BUCKET}/{}", cfg.url, object_path(&s.user_id, &r.tbl, &r.key));
            let _ = authed(http().delete(obj), cfg, s).send().await;
            db.sync_retry_done(crate::sync::FILES_UP, &r.tbl, &r.key)?;
        }
        db.sync_ack(&rows)?;
        total += rows.len();
    }
    Ok(total)
}

/// 5.12 (SRV-06/07): retries file uploads and downloads that failed earlier, when due.
async fn retry_files(app: &AppHandle, cfg: &Config, s: &Session) -> AppResult<()> {
    let db = app.state::<Db>();
    let data_dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    let now = now_ms();
    for (tbl, key) in db.sync_retry_due(crate::sync::FILES_UP, now) {
        match upload_file(&db, cfg, s, &tbl, &key).await {
            Ok(true) => db.sync_retry_done(crate::sync::FILES_UP, &tbl, &key)?,
            _ => db.sync_retry_failed(crate::sync::FILES_UP, &tbl, &key, now)?,
        }
    }
    for (tbl, key) in db.sync_retry_due(crate::sync::FILES_DOWN, now) {
        match download_file(&db, &data_dir, cfg, s, &tbl, &key).await {
            Ok(true) => db.sync_retry_done(crate::sync::FILES_DOWN, &tbl, &key)?,
            _ => db.sync_retry_failed(crate::sync::FILES_DOWN, &tbl, &key, now)?,
        }
    }
    Ok(())
}

/// A warning that doesn't stop sync: a wrong clock or files still waiting.
fn sync_notice(skew_ms: i64, files_waiting: usize) -> Option<String> {
    if skew_ms.abs() > 60_000 {
        let mins = (skew_ms.abs() + 30_000) / 60_000;
        let dir = if skew_ms > 0 { "ahead of" } else { "behind" };
        return Some(format!("This computer's clock is about {mins} min {dir} the sync server's. Set the clock automatically so edits are ordered correctly."));
    }
    (files_waiting > 0).then(|| format!("{files_waiting} file(s) are waiting to sync; Omnex keeps retrying."))
}

async fn cycle(app: &AppHandle) -> AppResult<(Pulled, usize)> {
    let (cfg, s) = access(app).await?;
    let now = now_ms();
    if now - VAULT_CHECKED.load(Ordering::SeqCst) > 30_000 || security::VAULT_DIRTY.load(Ordering::SeqCst) {
        sync_vault(app, &cfg, &s).await?;
        VAULT_CHECKED.store(now, Ordering::SeqCst);
    }
    let pulled = pull(app, &cfg, &s).await?;
    // 5.2: turn prompts queued on the phone into tasks before pushing, so the
    // phone sees "accepted" (or the reason it was rejected) in the same pass.
    if let Err(e) = crate::mobile::accept_all(app) {
        eprintln!("mobile: {e}");
    }
    let pushed = push(app, &cfg, &s).await?;
    if let Err(e) = retry_files(app, &cfg, &s).await {
        eprintln!("sync: file retry: {e}");
    }
    Ok((pulled, pushed))
}

/// 5.12 (SRV-18): which UI events a pull needs (conversations, settings, notes), by the tables it touched.
fn change_events(tables: &std::collections::BTreeSet<String>) -> (bool, bool, bool) {
    const NOT_CHATS: &[&str] = &["settings", "notes", "note_files", "crash_reports", "usage_events", "audit_events"];
    let chats = tables.iter().any(|t| !NOT_CHATS.contains(&t.as_str()));
    let settings = tables.contains("settings");
    let notes = tables.contains("notes") || tables.contains("note_files");
    (chats, settings, notes)
}

/// One sync pass with status bookkeeping and UI events. Returns false when the cycle failed.
async fn run_once(app: &AppHandle) -> bool {
    let cloud = app.state::<Cloud>();
    let Ok(_guard) = cloud.busy.try_lock() else { return true };
    let db = app.state::<Db>();
    if cloud.current().is_none() {
        cloud.update(|st| st.state = "off".into());
        return true;
    }
    if crate::gateway::offline(&db) {
        cloud.update(|st| st.state = "offline".into());
        let _ = app.emit(SYNC_CHANGED, ());
        return true;
    }
    let before = cloud.status();
    let res = cycle(app).await;
    let notice = sync_notice(CLOCK_SKEW_MS.load(Ordering::SeqCst), db.sync_retry_count());
    cloud.update(|st| {
        match &res {
            Ok(_) => {
                st.state = "idle".into();
                st.last_sync_at = now_ms();
                st.last_error = None;
            }
            Err(e) => {
                st.state = "error".into();
                st.last_error = Some(e.to_string());
            }
        }
        st.notice = notice;
    });
    if let Ok(((_, tables), _)) = &res {
        let (chats, settings, notes) = change_events(tables);
        if chats {
            let _ = app.emit("omnex://conversations-changed", json!({}));
        }
        if settings {
            let _ = app.emit("omnex://settings-changed", ());
        }
        if notes {
            let _ = app.emit(crate::notes::CHANGED, ());
        }
    }
    // Only tell the UI when something happened or the state changed (cycles run every few seconds).
    let after = cloud.status();
    let moved = matches!(&res, Ok(((a, _), b)) if a + b > 0);
    if moved || before.state != after.state || before.last_error != after.last_error || before.notice != after.notice {
        let _ = app.emit(SYNC_CHANGED, ());
    }
    res.is_ok()
}

/// 5.12 (SRV-08): wait after failed cycles: 5 s, 10 s, 20 s … up to 5 minutes.
fn backoff_ms(fails: u32) -> i64 {
    if fails == 0 { 0 } else { (5_000i64 << (fails - 1).min(6)).min(300_000) }
}

// ---------- live sync (4.7.0) ----------
//
// A websocket to the server's Realtime service subscribed to changes on
// omnex_rows (row-level security limits it to this account). Any change wakes
// the sync loop at once; local edits are pushed within a second. If the live
// connection drops, sync falls back to every 5 seconds.

fn realtime_url(base: &str, anon: &str) -> String {
    let ws = if let Some(rest) = base.strip_prefix("https://") { format!("wss://{rest}") } else { base.replacen("http://", "ws://", 1) };
    format!("{ws}/realtime/v1/websocket?apikey={anon}&vsn=1.0.0")
}

fn join_message(token: &str) -> String {
    json!({
        "topic": "realtime:omnex-sync",
        "event": "phx_join",
        "payload": {
            "config": {
                "broadcast": { "self": false },
                "presence": { "key": "" },
                "postgres_changes": [{ "event": "*", "schema": "public", "table": "omnex_rows" }]
            },
            "access_token": token
        },
        "ref": "1",
        "join_ref": "1"
    })
    .to_string()
}

async fn live_session(app: &AppHandle) -> AppResult<()> {
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::Message;
    let (cfg, s) = access(app).await?;
    let (mut ws, _) = tokio_tungstenite::connect_async(realtime_url(&cfg.url, &cfg.anon))
        .await
        .map_err(|e| AppError::Invalid(format!("Live sync: {e}")))?;
    ws.send(Message::Text(join_message(&s.access_token).into())).await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let cloud = app.state::<Cloud>();
    cloud.update(|st| st.live = true);
    let _ = app.emit(SYNC_CHANGED, ());
    let started = now_ms();
    let mut beat = tokio::time::interval(Duration::from_secs(25));
    let mut n: u64 = 1;
    loop {
        tokio::select! {
            _ = beat.tick() => {
                n += 1;
                let hb = json!({ "topic": "phoenix", "event": "heartbeat", "payload": {}, "ref": n.to_string() }).to_string();
                if ws.send(Message::Text(hb.into())).await.is_err() { break; }
                // Reconnect before the access token (1 h) expires; stop when signed out or offline.
                if now_ms() - started > 50 * 60_000 || cloud.current().is_none() || crate::gateway::offline(&app.state::<Db>()) { break; }
            }
            msg = ws.next() => {
                match msg {
                    Some(Ok(Message::Text(t))) => {
                        if t.contains("\"postgres_changes\"") { cloud.wake.notify_one(); }
                        if t.contains("\"phx_error\"") || t.contains("\"status\":\"error\"") { break; }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
    cloud.update(|st| st.live = false);
    let _ = app.emit(SYNC_CHANGED, ());
    Ok(())
}

fn start_live(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(4)).await;
        loop {
            let ready = app.state::<Cloud>().current().is_some() && !crate::gateway::offline(&app.state::<Db>());
            if ready {
                let _ = live_session(&app).await;
            }
            tokio::time::sleep(Duration::from_secs(if ready { 5 } else { 10 })).await;
        }
    });
}

/// Loads the saved session and syncs every 30 seconds (or when woken).
pub fn start(app: AppHandle) {
    let cloud = app.state::<Cloud>();
    // "Keep me signed in" unchecked: the session ends when Omnex closes.
    if app.state::<Db>().setting_get("auth.keep").ok().flatten().as_deref() == Some("0") {
        save_session(None);
        let _ = app.state::<Db>().setting_set(LOCAL_CURRENT, "");
    } else if let Some(s) = load_session() {
        *cloud.session.lock().unwrap_or_else(|e| e.into_inner()) = Some(s);
    }
    start_live(app.clone());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        let mut last = 0i64;
        let mut fails = 0u32;
        loop {
            // 4.7.0: check every second; sync at once on a live change or a local
            // edit, otherwise every 5 s (30 s while the live connection is up).
            let cloud = app.state::<Cloud>();
            let woke = tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(1)) => false,
                _ = cloud.wake.notified() => true,
            };
            let pending = app.state::<Db>().sync_pending() > 0;
            let every = if cloud.status().live { 30_000 } else { 5_000 };
            // 5.12 (SRV-08): after failures, local edits and the timer wait out the backoff; a live
            // change or Sync now still tries at once.
            let waited = now_ms() - last >= backoff_ms(fails);
            if woke || (waited && (pending || now_ms() - last >= every)) {
                fails = if run_once(&app).await { 0 } else { fails.saturating_add(1) };
                last = now_ms();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_example() {
        // RFC 7636 appendix B.
        assert_eq!(pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let (v, c) = pkce_pair();
        assert_eq!(v.len(), 43);
        assert_eq!(pkce_challenge(&v), c);
    }

    #[test]
    fn pulled_files_stay_inside_the_data_folder() {
        let data = std::path::Path::new("C:\\omnex-data");
        let p = synced_path(data, "attachments", "0b7a-11ef", None).unwrap();
        assert!(inside_file_dir(data, "attachments", &p));
        assert!(synced_path(data, "attachments", "../../../Startup/x.cmd", None).is_none());
        assert!(synced_path(data, "note_files", "..", Some("a.txt")).is_none());
        let n = synced_path(data, "note_files", "k1", Some("..\\..\\evil.cmd")).unwrap();
        assert!(inside_file_dir(data, "note_files", &n), "names are made safe too: {}", n.display());
        assert!(!inside_file_dir(data, "attachments", std::path::Path::new("C:\\Windows\\x")));
        assert!(!inside_file_dir(data, "attachments", &data.join("snapshots").join("x")));
    }

    #[test]
    fn failed_cycles_back_off_up_to_five_minutes() {
        assert_eq!(backoff_ms(0), 0);
        assert_eq!(backoff_ms(1), 5_000);
        assert_eq!(backoff_ms(2), 10_000);
        assert_eq!(backoff_ms(7), 300_000);
        assert_eq!(backoff_ms(100), 300_000);
    }

    #[test]
    fn only_touched_tables_reload_the_ui() {
        let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<std::collections::BTreeSet<_>>();
        assert_eq!(change_events(&set(&["settings"])), (false, true, false), "a status snapshot reloads settings only");
        assert_eq!(change_events(&set(&["messages"])), (true, false, false));
        assert_eq!(change_events(&set(&["notes"])), (false, false, true));
        assert_eq!(change_events(&set(&[])), (false, false, false));
    }

    #[test]
    fn sync_notices() {
        assert!(sync_notice(0, 0).is_none());
        assert!(sync_notice(-180_000, 0).unwrap().contains("3 min behind"));
        assert!(sync_notice(0, 2).unwrap().contains("2 file"));
    }

    #[test]
    fn callback_parsing() {
        assert_eq!(parse_callback("GET /callback?code=abc123 HTTP/1.1\r\nHost: x").unwrap(), "abc123");
        assert_eq!(parse_callback("GET /callback?error=access_denied&error_description=User+said+no HTTP/1.1").unwrap_err(), "User said no");
        assert!(parse_callback("GET /other?code=x HTTP/1.1").is_err());
    }

    #[test]
    fn server_urls_must_be_https_or_localhost() {
        assert!(check_url("https://abc.supabase.co").is_ok());
        assert!(check_url("http://localhost:54321").is_ok());
        assert!(check_url("http://example.com").is_err());
        assert!(check_url("ftp://x").is_err());
    }

    #[test]
    fn local_accounts_store_only_a_hash() {
        let db = Db::open_in_memory().unwrap();
        local_create(&db, "me@example.com", "correct-horse").unwrap();
        let stored = db.setting_get(&local_key("me@example.com")).unwrap().unwrap();
        assert!(!stored.contains("correct-horse") && stored.contains('$'));
        assert!(local_verify(&db, "me@example.com", "correct-horse").unwrap());
        assert!(!local_verify(&db, "me@example.com", "wrong-horse!").unwrap());
        assert!(!local_verify(&db, "other@example.com", "correct-horse").unwrap());
        assert!(local_create(&db, "me@example.com", "another-pass").is_err(), "no duplicate accounts");
        assert_eq!(local_current(&db).as_deref(), Some("me@example.com"));
        assert!(crate::sync::is_local_setting(&local_key("me@example.com")), "never synced");
    }

    #[test]
    fn saved_accounts_list_is_most_recent_first() {
        let db = Db::open_in_memory().unwrap();
        db.setting_set("profile.name", "Aiden").unwrap();
        remember_account(&db, "a@example.com", "cloud", None).unwrap();
        remember_account(&db, "b@example.com", "local", None).unwrap();
        remember_account(&db, "a@example.com", "cloud", None).unwrap();
        let l = accounts_load(&db);
        assert_eq!(l.iter().map(|a| a.email.as_str()).collect::<Vec<_>>(), vec!["a@example.com", "b@example.com"]);
        assert_eq!(l[0].name, "Aiden");
        assert!(crate::sync::is_local_setting(ACCOUNTS), "account list never syncs");
    }

    #[test]
    fn realtime_urls_and_join() {
        assert_eq!(realtime_url("https://x.ts.net", "k"), "wss://x.ts.net/realtime/v1/websocket?apikey=k&vsn=1.0.0");
        assert_eq!(realtime_url("http://localhost:8000", "k"), "ws://localhost:8000/realtime/v1/websocket?apikey=k&vsn=1.0.0");
        let j: Value = serde_json::from_str(&join_message("tok")).unwrap();
        assert_eq!(j["payload"]["config"]["postgres_changes"][0]["table"], "omnex_rows");
        assert_eq!(j["payload"]["access_token"], "tok");
    }

    #[test]
    fn recovery_code_roundtrip() {
        let key: Vec<u8> = (0u8..32).map(|i| i.wrapping_mul(37).wrapping_add(11)).collect();
        let code = to_code(&key);
        assert!(code.contains('-'));
        assert_eq!(&from_code(&code).unwrap()[..32], &key[..]);
        assert_eq!(&from_code(&code.to_lowercase()).unwrap()[..32], &key[..], "case-insensitive");
    }

    #[test]
    fn session_parsing() {
        let v = json!({"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"u1","email":"e@x.com"}});
        let s = session_from(&v).unwrap();
        assert_eq!((s.user_id.as_str(), s.email.as_str(), s.refresh_token.as_str()), ("u1", "e@x.com", "r"));
        assert!(session_from(&json!({"user":{}})).is_err());
    }
}
