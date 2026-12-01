//! Device-local connection profiles. Secrets live in the OS vault, CLI logins
//! in separate official CLI configuration homes; neither is cloud-synced.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{LazyLock, RwLock},
};
use tauri::{Emitter, Manager, State};
fn err(s: &str) -> AppError {
    AppError::Invalid(s.into())
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub provider: String,
    pub label: String,
    pub active: bool,
}
#[derive(Clone)]
struct Selected {
    id: String,
    home: PathBuf,
}
static ACTIVE: LazyLock<RwLock<HashMap<String, Selected>>> = LazyLock::new(|| RwLock::new(HashMap::new()));
static REQUESTS: std::sync::Mutex<usize> = std::sync::Mutex::new(0);
pub struct RequestGuard;
pub fn request_guard() -> RequestGuard {
    *REQUESTS.lock().unwrap_or_else(|e| e.into_inner()) += 1;
    RequestGuard
}
impl Drop for RequestGuard {
    fn drop(&mut self) {
        let mut count = REQUESTS.lock().unwrap_or_else(|e| e.into_inner());
        *count = count.saturating_sub(1);
    }
}
fn valid_provider(p: &str) -> bool {
    p == "github" || p == "claude-cli" || p == "codex-cli" || crate::security::CREDENTIAL_PROVIDERS.contains(&p)
}
pub fn selected_id(provider: &str) -> Option<String> {
    ACTIVE.read().ok()?.get(provider).map(|a| a.id.clone())
}
pub fn cli_env(provider: &str) -> Option<(&'static str, String)> {
    let map = ACTIVE.read().ok()?;
    let a = map.get(provider)?;
    Some((
        if provider == "claude-cli" {
            "CLAUDE_CONFIG_DIR"
        } else {
            "CODEX_HOME"
        },
        a.home.to_string_lossy().into_owned(),
    ))
}
pub fn secret(provider: &str) -> AppResult<Option<String>> {
    if matches!(provider, "claude-cli" | "codex-cli") {
        return Ok(None);
    }
    let Some(id) = selected_id(provider) else { return Ok(None) };
    crate::security::misc_entry(&format!("account:{id}"))?
        .get_password()
        .map(Some)
        .map_err(|_| err("The selected account’s credential is missing. Reconnect or select another account."))
}
pub fn load(db: &Db) -> AppResult<()> {
    let root = db.path().parent().unwrap_or(std::path::Path::new(".")).join("connection-accounts");
    let rows = list(db)?;
    let map = rows
        .into_iter()
        .filter(|a| a.active)
        .map(|a| {
            (
                a.provider,
                Selected {
                    home: root.join(&a.id),
                    id: a.id,
                },
            )
        })
        .collect();
    *ACTIVE.write().map_err(|_| err("Account selector unavailable."))? = map;
    Ok(())
}
/// Saved Claude / ChatGPT subscription profiles with the folder each one signs in to.
pub fn cli_profiles(db: &Db) -> AppResult<Vec<(Account, PathBuf)>> {
    let root = db.path().parent().unwrap_or(std::path::Path::new(".")).join("connection-accounts");
    Ok(list(db)?
        .into_iter()
        .filter(|a| a.provider == "claude-cli" || a.provider == "codex-cli")
        .map(|a| {
            let home = root.join(&a.id);
            (a, home)
        })
        .collect())
}
fn list(db: &Db) -> AppResult<Vec<Account>> {
    db.with_conn(|c| {
        let mut s = c.prepare("SELECT id,provider,label,active FROM connection_accounts ORDER BY provider,label")?;
        Ok(s.query_map([], |r| {
            Ok(Account {
                id: r.get(0)?,
                provider: r.get(1)?,
                label: r.get(2)?,
                active: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?)
    })
}
#[tauri::command]
pub fn connection_accounts(db: State<'_, Db>) -> AppResult<Vec<Account>> {
    list(&db)
}
#[tauri::command]
pub fn connection_account_add(db: State<'_, Db>, provider: String, label: String, secret: Option<String>) -> AppResult<String> {
    if !valid_provider(&provider) || label.trim().is_empty() || label.len() > 100 || label.chars().any(char::is_control) {
        return Err(err("Choose a supported connection and a name up to 100 characters."));
    }
    if list(&db)?.len() >= 100 {
        return Err(err("At most 100 saved accounts are supported."));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let cli = provider == "claude-cli" || provider == "codex-cli";
    if cli {
        let dir = db
            .path()
            .parent()
            .ok_or_else(|| err("Account directory unavailable."))?
            .join("connection-accounts")
            .join(&id);
        std::fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))?;
        }
        // File auth is isolated by CODEX_HOME; never fall back to a shared keychain entry.
        if provider == "codex-cli" {
            std::fs::write(dir.join("config.toml"), "cli_auth_credentials_store = \"file\"\n")?;
        }
    } else {
        let s = secret.as_deref().unwrap_or("").trim();
        if s.len() < 8 || s.len() > 4096 || s.chars().any(char::is_whitespace) {
            return Err(err("Enter this account’s API key or GitHub token."));
        }
        crate::security::misc_entry(&format!("account:{id}"))?
            .set_password(s)
            .map_err(|_| err("Could not save account credential."))?;
    }
    let result = db.with_conn(|c| {
        c.execute(
            "INSERT INTO connection_accounts(id,provider,label,active) VALUES(?1,?2,?3,0)",
            rusqlite::params![id, provider, label.trim()],
        )?;
        Ok(())
    });
    if result.is_err() && !cli {
        let _ = crate::security::misc_entry(&format!("account:{id}"))?.delete_credential();
    }
    result?;
    Ok(id)
}
#[tauri::command]
pub fn connection_account_select(app: tauri::AppHandle, provider: String, id: Option<String>) -> AppResult<()> {
    if !valid_provider(&provider) {
        return Err(err("Unsupported connection."));
    }
    let requests = REQUESTS.lock().unwrap_or_else(|e| e.into_inner());
    if *requests > 0 || app.state::<crate::gateway::Streams>().active() > 0 {
        return Err(err("Wait for active AI replies to finish before switching accounts."));
    }
    let db = app.state::<Db>();
    select(&db, &provider, id.as_deref())?;
    load(&db)?;
    app.state::<crate::gateway::ModelCache>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    crate::plan_usage::clear_caches();
    let _ = app.emit("omnex://connection-account-changed", &provider);
    Ok(())
}
/// 5.6.10: rename a saved account ("Work", "Personal"…).
#[tauri::command]
pub fn connection_account_rename(app: tauri::AppHandle, id: String, label: String) -> AppResult<()> {
    let label = label.trim();
    if label.is_empty() || label.len() > 100 || label.chars().any(char::is_control) {
        return Err(err("Use a name up to 100 characters."));
    }
    let db = app.state::<Db>();
    let n = db.with_conn(|c| Ok(c.execute("UPDATE connection_accounts SET label=?2 WHERE id=?1", rusqlite::params![id, label])?))?;
    if n == 0 {
        return Err(err("Account not found."));
    }
    crate::plan_usage::clear_caches();
    let _ = app.emit("omnex://connection-account-changed", "");
    Ok(())
}
fn select(db: &Db, provider: &str, id: Option<&str>) -> AppResult<()> {
    db.with_conn(|c| {
        let tx = c.unchecked_transaction()?;
        if let Some(id) = id {
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM connection_accounts WHERE id=?1 AND provider=?2)",
                rusqlite::params![id, provider],
                |r| r.get(0),
            )?;
            if !exists {
                return Err(err("Account not found for this connection."));
            }
        }
        tx.execute("UPDATE connection_accounts SET active=0 WHERE provider=?1", [provider])?;
        if let Some(id) = id {
            tx.execute("UPDATE connection_accounts SET active=1 WHERE id=?1", [id])?;
        }
        if provider == "claude-cli" {
            tx.execute(
                "UPDATE conversations SET cli_session_id=NULL,cli_session_turns=0 WHERE provider_id='claude-cli'",
                [],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
}
#[tauri::command]
pub fn connection_account_remove(app: tauri::AppHandle, id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let a = list(&db)?
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| err("Account not found."))?;
    if a.active {
        // 5.6.10: removing the active account switches back to this computer's own sign-in first.
        connection_account_select(app.clone(), a.provider.clone(), None)?;
    }
    if a.provider != "claude-cli" && a.provider != "codex-cli" {
        match crate::security::misc_entry(&format!("account:{id}"))?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(_) => return Err(err("Could not delete account credential.")),
        }
    }
    db.with_conn(|c| {
        c.execute("DELETE FROM connection_accounts WHERE id=?1", [&id])?;
        c.execute("DELETE FROM connection_limits WHERE account=?1", [&id])?;
        Ok(())
    })?;
    crate::plan_usage::clear_caches();
    let _ = app.emit("omnex://connection-account-changed", &a.provider);
    Ok(())
    // CLI profile folders remain on disk intentionally, preserving official CLI session history.
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switching_preserves_limits_and_checks_provider() {
        let db = Db::open_in_memory().unwrap();
        db.with_conn(|c| {
            c.execute("INSERT INTO connection_accounts VALUES('one','openai','Personal',0)", [])?;
            Ok(())
        })
        .unwrap();
        db.limit_set("openai", 123, true, "default limit").unwrap();
        select(&db, "openai", Some("one")).unwrap();
        assert!(db.limit_get("openai").unwrap().is_none());
        db.limit_set("openai", 456, false, "other limit").unwrap();
        select(&db, "openai", None).unwrap();
        assert_eq!(db.limit_get("openai").unwrap().unwrap().reset_at, 123);
        select(&db, "openai", Some("one")).unwrap();
        assert_eq!(db.limit_get("openai").unwrap().unwrap().reset_at, 456);
        assert!(select(&db, "github", Some("one")).is_err());
    }
    #[test]
    fn subscription_profiles_do_not_require_api_keys() {
        assert!(secret("claude-cli").unwrap().is_none());
        assert!(secret("codex-cli").unwrap().is_none());
    }
    #[test]
    fn named_limit_state_never_enters_cloud_outbox() {
        let db = Db::open_in_memory().unwrap();
        db.with_conn(|c| {
            c.execute("INSERT INTO connection_accounts VALUES('two','anthropic','Work',1)", [])?;
            Ok(())
        })
        .unwrap();
        db.limit_set("anthropic", crate::storage::now_ms() + 60000, true, "work limit")
            .unwrap();
        db.with_conn(|c| {
            let n: i64 = c.query_row("SELECT COUNT(*) FROM provider_limits WHERE provider_id='anthropic'", [], |r| {
                r.get(0)
            })?;
            assert_eq!(n, 0);
            Ok(())
        })
        .unwrap();
        assert_eq!(db.limits_active().unwrap().len(), 1);
        select(&db, "anthropic", None).unwrap();
        assert!(db.limits_active().unwrap().is_empty());
        select(&db, "anthropic", Some("two")).unwrap();
        db.limit_clear("anthropic").unwrap();
        assert!(db.limits_active().unwrap().is_empty());
    }
}

/// 5.6: another account for the same AI and whether it still has usage.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Alternative {
    pub id: String,
    pub label: String,
    /// When this account is itself out of usage: its reset time.
    pub out_until: Option<i64>,
}

/// Accounts you could switch to when the active one runs out, usable ones first.
pub fn alternatives(db: &Db, provider: &str) -> AppResult<Vec<Alternative>> {
    let now = crate::storage::now_ms();
    let mut v = db.with_conn(|c| {
        let mut st = c.prepare(
            "SELECT a.id, a.label, (SELECT l.reset_at FROM connection_limits l WHERE l.provider = a.provider AND l.account = a.id AND l.reset_at > ?2)
             FROM connection_accounts a WHERE a.provider = ?1 AND a.active = 0",
        )?;
        let rows = st
            .query_map(rusqlite::params![provider, now], |r| Ok(Alternative { id: r.get(0)?, label: r.get(1)?, out_until: r.get(2)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })?;
    v.sort_by_key(|a| (a.out_until.is_some(), a.out_until.unwrap_or(0), a.label.clone()));
    Ok(v)
}

#[tauri::command]
pub fn connection_alternatives(db: State<'_, Db>, provider: String) -> AppResult<Vec<Alternative>> {
    alternatives(&db, &provider)
}

#[cfg(test)]
mod alt_tests {
    use super::*;

    #[test]
    fn alternatives_list_other_accounts_with_usage_first() {
        let db = Db::open_in_memory().unwrap();
        let now = crate::storage::now_ms();
        db.with_conn(|c| {
            c.execute_batch(
                "INSERT INTO connection_accounts VALUES ('a1','claude-cli','Work',1),('a2','claude-cli','Personal',0),('a3','claude-cli','Spare',0),('b1','codex-cli','Other AI',0);",
            )?;
            c.execute("INSERT INTO connection_limits VALUES ('claude-cli','a3',?1,1,'usage',?2)", rusqlite::params![now + 3_600_000, now])?;
            c.execute("INSERT INTO connection_limits VALUES ('claude-cli','a2',?1,1,'usage',?2)", rusqlite::params![now - 1000, now])?;
            Ok(())
        })
        .unwrap();
        let alts = alternatives(&db, "claude-cli").unwrap();
        assert_eq!(alts.iter().map(|a| a.label.as_str()).collect::<Vec<_>>(), ["Personal", "Spare"], "active and other AIs excluded; expired limit = usable");
        assert_eq!(alts[0].out_until, None);
        assert!(alts[1].out_until.is_some());
    }
}

/// 5.6.10: sign a Claude / ChatGPT account out. A saved account loses only its own sign-in files
/// (its folder and chat history stay); `id = None` signs this computer's own Claude Code / Codex out
/// (the Accounts page asks the user to confirm that first).
#[tauri::command]
pub fn cli_sign_out(app: tauri::AppHandle, provider: String, id: Option<String>) -> AppResult<()> {
    if provider != "claude-cli" && provider != "codex-cli" {
        return Err(err("Only Claude and ChatGPT sign-ins can be signed out here."));
    }
    if *REQUESTS.lock().unwrap_or_else(|e| e.into_inner()) > 0 || app.state::<crate::gateway::Streams>().active() > 0 {
        return Err(err("Wait for active AI replies to finish before signing out."));
    }
    let db = app.state::<Db>();
    let home_dir = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default();
    let files: Vec<PathBuf> = match (&id, provider.as_str()) {
        (Some(id), p) => {
            let (_, dir) = cli_profiles(&db)?.into_iter().find(|(a, _)| &a.id == id && a.provider == p).ok_or_else(|| err("Account not found."))?;
            if p == "claude-cli" && cfg!(target_os = "macos") {
                // 5.8.2: a Mac keeps a saved account's sign-in in its own keychain item.
                let _ = std::process::Command::new("security").args(["delete-generic-password", "-s", &crate::plan_usage::claude_keychain_service(Some(&dir))]).output();
            }
            if p == "claude-cli" { vec![dir.join(".credentials.json")] } else { vec![dir.join("auth.json")] }
        }
        (None, "claude-cli") => {
            if cfg!(target_os = "macos") {
                let _ = std::process::Command::new("security").args(["delete-generic-password", "-s", &crate::plan_usage::claude_keychain_service(None)]).output();
            }
            vec![home_dir.join(".claude").join(".credentials.json")]
        }
        (None, _) => vec![home_dir.join(".codex").join("auth.json")],
    };
    for f in files {
        match std::fs::remove_file(&f) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(err("Could not remove the sign-in file. Close Claude Code or Codex and try again.")),
        }
    }
    db.audit("cli.sign_out", &format!("{provider} {}", id.as_deref().unwrap_or("this computer")))?;
    crate::plan_usage::clear_caches();
    let _ = app.emit("omnex://connection-account-changed", &provider);
    Ok(())
}
