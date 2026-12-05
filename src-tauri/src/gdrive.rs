//! 5.9: Google Drive in Projects. Link Drive files to a project; Omnex reads them into the project's
//! knowledge and keeps them in sync (checks every 30 minutes, or "Sync now").
//!
//! Sign-in uses the owner's own Google Cloud "Desktop app" OAuth client (Settings → Google Drive):
//! the system browser opens Google's page (Google refuses embedded sign-in windows), Omnex receives the
//! code on 127.0.0.1 with PKCE, and keeps only the refresh token, in the OS vault. Scope: read-only
//! Drive access. Offline mode blocks all of it.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

const SCOPE: &str = "https://www.googleapis.com/auth/drive.readonly openid email";
const MAX_FILE: usize = 20 * 1024 * 1024;
const SYNC_EVERY_MS: i64 = 30 * 60_000;

static TOKEN: Mutex<Option<(String, i64)>> = Mutex::new(None);

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

fn vault(name: &str) -> AppResult<keyring::Entry> {
    crate::security::misc_entry(&format!("google:{name}"))
}

fn http() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(60)).build().unwrap_or_default()
}

fn client_id(db: &Db) -> Option<String> {
    db.setting_get("google.clientId").ok().flatten().filter(|s| !s.trim().is_empty())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveStatus {
    pub configured: bool,
    pub signed_in: bool,
    pub email: Option<String>,
}

#[tauri::command]
pub fn gdrive_status(db: State<'_, Db>) -> DriveStatus {
    DriveStatus {
        configured: client_id(&db).is_some() && vault("client_secret").and_then(|e| e.get_password().map_err(|e| err(e.to_string()))).is_ok(),
        signed_in: vault("refresh").and_then(|e| e.get_password().map_err(|e| err(e.to_string()))).is_ok(),
        email: db.setting_get("google.email").ok().flatten(),
    }
}

/// Saves the owner's OAuth client (from Google Cloud Console → Credentials → Desktop app).
#[tauri::command]
pub fn gdrive_config_set(db: State<'_, Db>, client_id: String, client_secret: String) -> AppResult<()> {
    let id = client_id.trim();
    let secret = client_secret.trim();
    if !id.ends_with(".apps.googleusercontent.com") || id.len() > 200 {
        return Err(err("The client ID ends with .apps.googleusercontent.com."));
    }
    if secret.len() < 10 || secret.len() > 200 || secret.contains(char::is_whitespace) {
        return Err(err("Paste the client secret shown next to the client ID."));
    }
    db.setting_set("google.clientId", id)?;
    vault("client_secret")?.set_password(secret).map_err(|_| err("Could not save the client secret."))?;
    Ok(())
}

/// Google sign-in in the system browser; read-only Drive access.
#[tauri::command]
pub async fn gdrive_sign_in(app: AppHandle) -> AppResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let db = app.state::<Db>();
    if crate::gateway::offline(&db) {
        return Err(err("Offline mode is on."));
    }
    let id = client_id(&db).ok_or_else(|| err("Add your Google client ID first (Settings → Google Drive)."))?;
    let secret = vault("client_secret")?.get_password().map_err(|_| err("Add your Google client secret first."))?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|e| err(e.to_string()))?;
    let port = listener.local_addr().map_err(|e| err(e.to_string()))?.port();
    let redirect = format!("http://127.0.0.1:{port}/callback");
    let (verifier, challenge) = crate::cloud::pkce_pair();
    let state = uuid::Uuid::new_v4().simple().to_string();
    let url = reqwest::Url::parse_with_params(
        "https://accounts.google.com/o/oauth2/v2/auth",
        &[
            ("client_id", id.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("code_challenge", challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("access_type", "offline"),
            ("prompt", "consent"),
            ("state", state.as_str()),
        ],
    )
    .map_err(|e| err(e.to_string()))?;
    app.opener().open_url(url.to_string(), None::<&str>).map_err(|e| err(e.to_string()))?;
    let code = tokio::time::timeout(Duration::from_secs(300), async {
        loop {
            let (mut sock, _) = listener.accept().await.map_err(|e| err(e.to_string()))?;
            let mut buf = vec![0u8; 8192];
            let n = sock.read(&mut buf).await.unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            if req.starts_with("GET /favicon") {
                let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await;
                continue;
            }
            let state_ok = req.lines().next().is_some_and(|l| l.contains(&format!("state={state}")));
            let result = crate::cloud::parse_callback(&req).and_then(|c| if state_ok { Ok(c) } else { Err("Sign-in check failed. Try again.".into()) });
            let body = match &result {
                Ok(_) => "<h2>Google Drive is connected to Omnex.</h2><p>You can close this tab.</p>".to_string(),
                Err(e) => format!("<h2>Sign-in did not finish.</h2><p>{}</p>", e.replace('<', "&lt;")),
            };
            let page = format!("<!doctype html><meta charset=utf-8><title>Omnex</title><body style=\"font-family:system-ui;background:#111214;color:#e8e8ea;padding:48px\">{body}</body>");
            let _ = sock.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes()).await;
            return result.map_err(AppError::Invalid);
        }
    })
    .await
    .map_err(|_| err("Google sign-in timed out. Try again."))??;
    let v: Value = http()
        .post("https://oauth2.googleapis.com/token")
        .form(&[("code", code.as_str()), ("client_id", id.as_str()), ("client_secret", secret.as_str()), ("redirect_uri", redirect.as_str()), ("grant_type", "authorization_code"), ("code_verifier", verifier.as_str())])
        .send()
        .await
        .map_err(|e| err(e.to_string()))?
        .json()
        .await
        .map_err(|e| err(e.to_string()))?;
    let refresh = v["refresh_token"].as_str().ok_or_else(|| err(format!("Google didn't return access: {}", v["error_description"].as_str().or(v["error"].as_str()).unwrap_or("unknown error"))))?;
    vault("refresh")?.set_password(refresh).map_err(|_| err("Could not save the Google sign-in."))?;
    if let Some(at) = v["access_token"].as_str() {
        *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = Some((at.to_string(), now_ms() + v["expires_in"].as_i64().unwrap_or(3000) * 1000 - 60_000));
        let me: Value = http().get("https://openidconnect.googleapis.com/v1/userinfo").bearer_auth(at).send().await.map_err(|e| err(e.to_string()))?.json().await.unwrap_or_default();
        if let Some(email) = me["email"].as_str() {
            db.setting_set("google.email", email)?;
            let _ = db.audit("gdrive.sign_in", email);
            return Ok(email.to_string());
        }
    }
    Ok(String::new())
}

#[tauri::command]
pub fn gdrive_sign_out(db: State<'_, Db>) -> AppResult<()> {
    let _ = vault("refresh").and_then(|e| e.delete_credential().map_err(|e| err(e.to_string())));
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = None;
    db.with_conn(|c| {
        c.execute("DELETE FROM settings WHERE key = 'google.email'", [])?;
        Ok(())
    })
}

async fn token(db: &Db) -> AppResult<String> {
    if crate::gateway::offline(db) {
        return Err(err("Offline mode is on."));
    }
    if let Some((t, exp)) = TOKEN.lock().unwrap_or_else(|e| e.into_inner()).clone()
        && exp > now_ms() {
            return Ok(t);
        }
    let id = client_id(db).ok_or_else(|| err("Google Drive isn't set up."))?;
    let secret = vault("client_secret")?.get_password().map_err(|_| err("Google Drive isn't set up."))?;
    let refresh = vault("refresh")?.get_password().map_err(|_| err("Sign in to Google Drive first."))?;
    let v: Value = http()
        .post("https://oauth2.googleapis.com/token")
        .form(&[("client_id", id.as_str()), ("client_secret", secret.as_str()), ("refresh_token", refresh.as_str()), ("grant_type", "refresh_token")])
        .send()
        .await
        .map_err(|e| err(e.to_string()))?
        .json()
        .await
        .map_err(|e| err(e.to_string()))?;
    let at = v["access_token"].as_str().ok_or_else(|| err("Google Drive sign-in expired. Sign in again."))?.to_string();
    *TOKEN.lock().unwrap_or_else(|e| e.into_inner()) = Some((at.clone(), now_ms() + v["expires_in"].as_i64().unwrap_or(3000) * 1000 - 60_000));
    Ok(at)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    #[serde(default)]
    pub modified_time: String,
    #[serde(default)]
    pub size: Option<String>,
}

/// Escapes a value for Drive's search language (single quotes and backslashes).
pub fn q_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('\'', "\\'")
}

/// Your Drive files, newest first, optionally matching a name.
#[tauri::command]
pub async fn gdrive_list(db: State<'_, Db>, query: Option<String>) -> AppResult<Vec<DriveFile>> {
    let at = token(&db).await?;
    let mut q = "trashed = false and mimeType != 'application/vnd.google-apps.folder'".to_string();
    if let Some(t) = query.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        q.push_str(&format!(" and name contains '{}'", q_escape(t)));
    }
    let v: Value = http()
        .get("https://www.googleapis.com/drive/v3/files")
        .bearer_auth(at)
        .query(&[("q", q.as_str()), ("pageSize", "50"), ("orderBy", "modifiedTime desc"), ("fields", "files(id,name,mimeType,modifiedTime,size)")])
        .send()
        .await
        .map_err(|e| err(e.to_string()))?
        .json()
        .await
        .map_err(|e| err(e.to_string()))?;
    if let Some(e) = v["error"]["message"].as_str() {
        return Err(err(format!("Google Drive: {e}")));
    }
    Ok(serde_json::from_value(v["files"].clone()).unwrap_or_default())
}

/// How a Drive file becomes text: Google formats are exported, other files downloaded.
pub fn export_mime(mime: &str) -> Option<&'static str> {
    match mime {
        "application/vnd.google-apps.document" => Some("text/plain"),
        "application/vnd.google-apps.spreadsheet" => Some("text/csv"),
        "application/vnd.google-apps.presentation" => Some("text/plain"),
        _ => None,
    }
}

async fn file_text(at: &str, f: &DriveFile) -> AppResult<String> {
    let base = format!("https://www.googleapis.com/drive/v3/files/{}", f.id);
    let req = match export_mime(&f.mime_type) {
        Some(m) => http().get(format!("{base}/export")).query(&[("mimeType", m)]),
        None => http().get(&base).query(&[("alt", "media")]),
    };
    let resp = req.bearer_auth(at).send().await.map_err(|e| err(e.to_string()))?;
    if !resp.status().is_success() {
        return Err(err(format!("{}: Google Drive said {}", f.name, resp.status())));
    }
    let bytes = resp.bytes().await.map_err(|e| err(e.to_string()))?;
    if bytes.len() > MAX_FILE {
        return Err(err(format!("{} is larger than 20 MB.", f.name)));
    }
    let ext = f.name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if export_mime(&f.mime_type).is_none() && crate::docread::mime_for(&ext).is_some() {
        let tmp = std::env::temp_dir().join(format!("omnex-drive-{}.{ext}", uuid::Uuid::new_v4().simple()));
        std::fs::write(&tmp, &bytes)?;
        let r = crate::docread::read(&tmp, &f.name);
        let _ = std::fs::remove_file(&tmp);
        return Ok(r?.text);
    }
    if f.mime_type.starts_with("image/") || f.mime_type.starts_with("video/") || f.mime_type.starts_with("audio/") || looks_binary(&bytes) {
        return Err(err(format!("{} isn't a text document.", f.name)));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// 5.12 (CORE-26): zip, exe and other binaries are refused instead of stored as garbage text: a NUL byte
/// in the first 8 KB, or mostly invalid UTF-8.
fn looks_binary(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(8192)];
    if head.contains(&0) {
        return true;
    }
    let text = String::from_utf8_lossy(head);
    let bad = text.chars().filter(|c| *c == char::REPLACEMENT_CHARACTER).count();
    bad * 10 > text.chars().count().max(1)
}

/// 5.12 (CORE-26): replaces the project's documents for a Drive file (every copy, so two computers that
/// both refreshed the file don't leave duplicates) with one new document.
fn replace_doc(db: &Db, project_id: &str, f: &DriveFile, text: &str) -> AppResult<String> {
    let source = format!("gdrive:{}", f.id);
    let old: Vec<String> = db.with_conn(|c| {
        let mut st = c.prepare("SELECT id FROM documents WHERE project_id = ?1 AND source_path = ?2")?;
        let rows = st.query_map([project_id, source.as_str()], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        Ok(rows)
    })?;
    let doc = db.document_add(project_id, &format!("{} (Google Drive)", f.name), &source, text)?;
    for id in old {
        let _ = db.document_delete(&id);
    }
    Ok(doc.id)
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub file_id: String,
    pub name: String,
    pub mime_type: String,
    pub modified_time: String,
    pub doc_id: String,
    pub synced_at: i64,
    /// 5.12 (CORE-26): the last sync error for this file, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn links_key(project_id: &str) -> String {
    format!("gdrive.links.{project_id}")
}

fn links(db: &Db, project_id: &str) -> Vec<Link> {
    db.setting_get(&links_key(project_id)).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save_links(db: &Db, project_id: &str, l: &[Link]) -> AppResult<()> {
    db.setting_set(&links_key(project_id), &serde_json::to_string(l).map_err(|e| err(e.to_string()))?)
}

#[tauri::command]
pub fn gdrive_links(db: State<'_, Db>, project_id: String) -> Vec<Link> {
    links(&db, &project_id)
}

/// Adds Drive files to a project's knowledge (and keeps them in sync).
#[tauri::command]
pub async fn gdrive_link(db: State<'_, Db>, project_id: String, files: Vec<DriveFile>) -> AppResult<Vec<Link>> {
    let at = token(&db).await?;
    let mut list = links(&db, &project_id);
    for f in files.into_iter().take(50) {
        if list.iter().any(|l| l.file_id == f.id) {
            continue;
        }
        let text = file_text(&at, &f).await?;
        let doc = db.document_add(&project_id, &format!("{} (Google Drive)", f.name), &format!("gdrive:{}", f.id), &text)?;
        list.push(Link { file_id: f.id, name: f.name, mime_type: f.mime_type, modified_time: f.modified_time, doc_id: doc.id, synced_at: now_ms(), error: None });
        // 5.12 (CORE-11): save after each file, so a document is never left without its link.
        save_links(&db, &project_id, &list)?;
    }
    Ok(list)
}

#[tauri::command]
pub fn gdrive_unlink(db: State<'_, Db>, project_id: String, file_id: String) -> AppResult<()> {
    let mut list = links(&db, &project_id);
    if let Some(l) = list.iter().find(|l| l.file_id == file_id) {
        let _ = db.document_delete(&l.doc_id);
    }
    list.retain(|l| l.file_id != file_id);
    save_links(&db, &project_id, &list)
}

/// Re-reads linked files that changed in Drive. Returns how many were updated.
pub async fn sync_project(db: &Db, project_id: &str) -> AppResult<usize> {
    let mut list = links(db, project_id);
    if list.is_empty() {
        return Ok(0);
    }
    let at = token(db).await?;
    let mut changed = 0;
    // 5.12 (CORE-26): one failing file is recorded on its link; the others still sync.
    for l in list.iter_mut() {
        match sync_one(db, project_id, &at, l).await {
            Ok(true) => changed += 1,
            Ok(false) => {}
            Err(e) => {
                let msg = e.to_string();
                let _ = db.audit("gdrive.sync_failed", &format!("{}: {msg}", l.name));
                l.error = Some(msg);
            }
        }
    }
    save_links(db, project_id, &list)?;
    Ok(changed)
}

/// Refreshes one linked file if it changed. Ok(true) when it was re-read.
async fn sync_one(db: &Db, project_id: &str, at: &str, l: &mut Link) -> AppResult<bool> {
    let meta: Value = http()
        .get(format!("https://www.googleapis.com/drive/v3/files/{}", l.file_id))
        .bearer_auth(at)
        .query(&[("fields", "id,name,mimeType,modifiedTime,trashed")])
        .send()
        .await
        .map_err(|e| err(e.to_string()))?
        .json()
        .await
        .unwrap_or_default();
    let Some(m) = meta["modifiedTime"].as_str() else { return Ok(false) };
    if m == l.modified_time || meta["trashed"].as_bool() == Some(true) {
        l.synced_at = now_ms();
        l.error = None;
        return Ok(false);
    }
    let f = DriveFile { id: l.file_id.clone(), name: meta["name"].as_str().unwrap_or(&l.name).to_string(), mime_type: l.mime_type.clone(), modified_time: m.to_string(), size: None };
    let text = file_text(at, &f).await?;
    let doc_id = replace_doc(db, project_id, &f, &text)?;
    *l = Link { file_id: f.id, name: f.name, mime_type: f.mime_type, modified_time: f.modified_time, doc_id, synced_at: now_ms(), error: None };
    Ok(true)
}

#[tauri::command]
pub async fn gdrive_sync(db: State<'_, Db>, project_id: String) -> AppResult<usize> {
    sync_project(&db, &project_id).await
}

/// Every 30 minutes: sync all projects with Drive links (quietly; errors go to the audit log).
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    let last = db.setting_get("gdrive.lastSync").ok().flatten().and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
    if now_ms() - last < SYNC_EVERY_MS || vault("refresh").and_then(|e| e.get_password().map_err(|e| err(e.to_string()))).is_err() {
        return;
    }
    let _ = db.setting_set("gdrive.lastSync", &now_ms().to_string());
    let projects: Vec<String> = db
        .settings_all()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(k, _)| k.strip_prefix("gdrive.links.").map(str::to_string))
        .collect();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let db = app.state::<Db>();
        for p in projects {
            if let Err(e) = sync_project(&db, &p).await {
                let _ = db.audit("gdrive.sync_failed", &e.to_string());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drive_helpers() {
        use serde_json::json;
        assert_eq!(q_escape("Bob's \\notes"), "Bob\\'s \\\\notes");
        assert_eq!(export_mime("application/vnd.google-apps.spreadsheet"), Some("text/csv"));
        assert_eq!(export_mime("application/pdf"), None);
        assert_eq!(links_key("p1"), "gdrive.links.p1");
        let f: DriveFile = serde_json::from_value(json!({"id":"1","name":"a","mimeType":"text/plain","modifiedTime":"t"})).unwrap();
        assert_eq!(f.size, None);
    }

    /// CORE-26: binaries are refused; ordinary and accented text is kept.
    #[test]
    fn binary_files_are_not_text() {
        assert!(looks_binary(b"PK\x03\x04\0\0rest"));
        assert!(looks_binary(&[0xff, 0xfe, 0xfd, 0xfc, 0xfb, 0xfa, 0xf9, 0xf8, 0xf7, 0xf6, 0x41]));
        assert!(!looks_binary("Résumé — notes, line 2\n".as_bytes()));
        assert!(!looks_binary(b""));
    }

    /// CORE-26: re-reading a Drive file leaves exactly one document for it.
    #[test]
    fn replacing_a_drive_document_leaves_one_copy() {
        let db = Db::open_in_memory().unwrap();
        let f = DriveFile { id: "f1".into(), name: "Plan".into(), mime_type: "text/plain".into(), modified_time: "t".into(), size: None };
        db.document_add("default", "Plan (Google Drive)", "gdrive:f1", "old text").unwrap();
        db.document_add("default", "Plan (Google Drive)", "gdrive:f1", "other device's copy").unwrap();
        replace_doc(&db, "default", &f, "new text").unwrap();
        let n: i64 = db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM documents WHERE source_path = 'gdrive:f1'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(n, 1);
    }
}
