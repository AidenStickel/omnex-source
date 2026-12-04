//! 5.8.4 (N110): account health. One view of every Claude / ChatGPT account and
//! API key: signed in or not, when the sign-in expires or was last refreshed,
//! which account did the work this week, how old each key is and when it was
//! last used, privacy firewall catches, and when each of your devices last
//! checked in. Read from local files, the usage history and the audit log only.

use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::storage::{Db, now_ms};

const WEEK: i64 = 7 * 86_400_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountHealth {
    pub provider_id: String,
    pub id: Option<String>,
    pub label: String,
    pub email: Option<String>,
    pub plan: Option<String>,
    pub active: bool,
    pub signed_in: bool,
    /// When the saved sign-in expires (Claude) or was last refreshed (ChatGPT), ms.
    pub expires_at: Option<i64>,
    pub refreshed_at: Option<i64>,
    /// ok | warning | problem
    pub status: String,
    pub note: String,
    /// Tokens this account used in the last 7 days.
    pub tokens_week: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyHealth {
    pub provider_id: String,
    pub saved_at: Option<i64>,
    pub last_used: Option<i64>,
    pub status: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceHealth {
    pub id: String,
    pub name: String,
    pub version: String,
    pub platform: String,
    pub last_seen: i64,
    pub this_device: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthReport {
    pub accounts: Vec<AccountHealth>,
    pub keys: Vec<KeyHealth>,
    pub devices: Vec<DeviceHealth>,
    pub firewall_catches_30d: i64,
    pub at: i64,
}

fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default()
}

/// Claude's saved sign-in expiry (ms) from a profile's .credentials.json.
fn claude_expiry(profile: Option<&Path>) -> Option<i64> {
    let file = profile.map(|p| p.join(".credentials.json")).unwrap_or_else(|| home().join(".claude").join(".credentials.json"));
    let v: Value = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    v.pointer("/claudeAiOauth/expiresAt").and_then(Value::as_i64)
}

/// When Codex last refreshed its sign-in (auth.json last_refresh).
fn codex_refreshed(profile: Option<&Path>) -> Option<i64> {
    let dir = profile.map(Path::to_path_buf).unwrap_or_else(|| std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".codex")));
    let v: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("auth.json")).ok()?).ok()?;
    let s = v.get("last_refresh")?.as_str()?;
    chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis())
}

/// Status and plain note for one account (pure, for tests). Claude refreshes its own sign-in while
/// in use, so an expiry in the past only matters once it's been idle for a long time.
pub fn account_status(signed_in: bool, provider: &str, expires_at: Option<i64>, refreshed_at: Option<i64>, now: i64) -> (String, String) {
    if !signed_in {
        return ("problem".into(), "Not signed in. Use Sign in on the Accounts page.".into());
    }
    if provider == "claude-cli"
        && let Some(e) = expires_at
        && e < now - 30 * 86_400_000
    {
        return ("warning".into(), "The saved sign-in hasn't refreshed in over a month. If requests fail, sign in again.".into());
    }
    if provider == "codex-cli"
        && let Some(r) = refreshed_at
        && now - r > 30 * 86_400_000
    {
        return ("warning".into(), "ChatGPT hasn't refreshed this sign-in in over a month. If Codex asks you to log in, sign in again.".into());
    }
    ("ok".into(), "Signed in.".into())
}

/// Key age note (pure, for tests).
pub fn key_status(saved_at: Option<i64>, last_used: Option<i64>, now: i64) -> (String, String) {
    let days = |t: i64| (now - t) / 86_400_000;
    match (saved_at, last_used) {
        (Some(s), _) if days(s) > 365 => ("warning".into(), format!("Saved {} days ago. Consider replacing it with a fresh key.", days(s))),
        (_, None) => ("ok".into(), "Never used from this computer.".into()),
        (_, Some(u)) if days(u) > 90 => ("warning".into(), format!("Not used for {} days. Remove it if you no longer need it.", days(u))),
        _ => ("ok".into(), "In use.".into()),
    }
}

impl Db {
    fn tokens_week(&self, ai: &str, account: &str) -> f64 {
        self.with_conn(|c| {
            Ok(c.query_row(
                "SELECT COALESCE(SUM(sum),0) FROM metric_hour WHERE metric='tokens.total' AND ai=?1 AND account=?2 AND bucket>=?3",
                params![ai, account, now_ms() - WEEK],
                |r| r.get::<_, f64>(0),
            )?)
        })
        .unwrap_or(0.0)
    }

    pub fn key_health(&self) -> AppResult<Vec<KeyHealth>> {
        let now = now_ms();
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id FROM providers WHERE credential_ref IS NOT NULL AND credential_ref != '' ORDER BY id")?;
            let ids: Vec<String> = st.query_map([], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
            let mut out = Vec::new();
            for id in ids {
                let saved: Option<i64> = c.query_row("SELECT MAX(created_at) FROM audit_events WHERE kind = 'credential.store' AND detail = ?1", [&id], |r| r.get(0))?;
                let used: Option<i64> = c.query_row("SELECT MAX(created_at) FROM usage_events WHERE provider_id = ?1", [&id], |r| r.get(0))?;
                let (status, note) = key_status(saved, used, now);
                out.push(KeyHealth { provider_id: id, saved_at: saved, last_used: used, status, note });
            }
            Ok(out)
        })
    }

    pub fn firewall_catches(&self, since: i64) -> i64 {
        self.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM audit_events WHERE kind = 'privacy.firewall' AND created_at >= ?1", [since], |r| r.get(0))?)).unwrap_or(0)
    }
}

#[tauri::command]
pub async fn account_health(app: AppHandle) -> AppResult<HealthReport> {
    let now = now_ms();
    let db = app.state::<Db>();
    let homes: Vec<(String, PathBuf)> = crate::accounts::cli_profiles(&db)?.into_iter().map(|(a, h)| (a.id, h)).collect();
    let mut accounts = Vec::new();
    for a in crate::plan_usage::ai_accounts(app.clone(), false).await? {
        let home = a.id.as_ref().and_then(|id| homes.iter().find(|(i, _)| i == id).map(|(_, h)| h.clone()));
        let (expires_at, refreshed_at) = if a.provider_id == "claude-cli" { (claude_expiry(home.as_deref()), None) } else { (None, codex_refreshed(home.as_deref())) };
        let (status, note) = account_status(a.signed_in, &a.provider_id, expires_at, refreshed_at, now);
        // Usage history names an account by its profile folder ("default" = this computer's sign-in).
        let acct_key = home.as_ref().and_then(|h| h.file_name()).map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "default".into());
        let tokens_week = db.tokens_week(&a.provider_id, &acct_key);
        accounts.push(AccountHealth { provider_id: a.provider_id, id: a.id, label: a.label, email: a.email, plan: a.plan, active: a.active, signed_in: a.signed_in, expires_at, refreshed_at, status, note, tokens_week });
    }
    let me = db.device_id();
    let mut devices: Vec<DeviceHealth> = crate::fleet::devices(&db)
        .into_iter()
        .map(|(id, v)| DeviceHealth {
            this_device: id == me,
            name: v["name"].as_str().unwrap_or("Device").to_string(),
            version: v["version"].as_str().unwrap_or("").to_string(),
            platform: v["platform"].as_str().unwrap_or("").to_string(),
            last_seen: v["at"].as_i64().unwrap_or(0),
            id,
        })
        .collect();
    devices.sort_by_key(|d| std::cmp::Reverse(d.last_seen));
    Ok(HealthReport { accounts, keys: db.key_health()?, devices, firewall_catches_30d: db.firewall_catches(now - 30 * 86_400_000), at: now })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_status_notes() {
        let now = 100 * 86_400_000;
        assert_eq!(account_status(false, "claude-cli", None, None, now).0, "problem");
        assert_eq!(account_status(true, "claude-cli", Some(now + 3_600_000), None, now).0, "ok");
        assert_eq!(account_status(true, "claude-cli", Some(now - 40 * 86_400_000), None, now).0, "warning");
        assert_eq!(account_status(true, "codex-cli", None, Some(now - 31 * 86_400_000), now).0, "warning");
    }

    #[test]
    fn key_age_and_use() {
        let now = 1_000 * 86_400_000;
        assert_eq!(key_status(Some(now - 400 * 86_400_000), Some(now), now).0, "warning");
        assert_eq!(key_status(Some(now - 10 * 86_400_000), None, now).1, "Never used from this computer.");
        assert_eq!(key_status(None, Some(now - 100 * 86_400_000), now).0, "warning");
        assert_eq!(key_status(None, Some(now - 86_400_000), now).0, "ok");
    }

    #[test]
    fn key_health_reads_the_audit_log() {
        let db = Db::open_in_memory().unwrap();
        db.provider_set_credential_ref("openai", Some("omnex:openai")).unwrap();
        db.audit("credential.store", "openai").unwrap();
        let k = db.key_health().unwrap();
        assert_eq!(k.len(), 1);
        assert!(k[0].saved_at.is_some() && k[0].last_used.is_none());
        db.audit("privacy.firewall", "2 findings").unwrap();
        assert_eq!(db.firewall_catches(0), 1);
    }
}
