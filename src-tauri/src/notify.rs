//! Notification center (4.7.0): one place for update, usage (low / out /
//! reset), task and sync notices. Every notice is stored locally (not
//! synced), shown as an in-app toast via the `omnex://notification` event and
//! as a desktop notification. "Out of usage" also brings Omnex to the front
//! so the popup with the reset countdown is visible.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

pub const EVENT: &str = "omnex://notification";
pub const KINDS: &[&str] = &[
    "update", "usage_low", "usage_out", "usage_reset", "task", "sync", "info",
    // 5.7: agents (hooks / Codex notify), smart alerts and reset reminders.
    "agent_waiting", "agent_done", "pace", "context", "spike", "weekly", "reset",
    // 5.11: Server page incidents (sync server down, container unhealthy, disk full…).
    "server",
    // 5.12: kinds that were pushed but missing here, so they were dropped (USE-01).
    "usage_fast", "scheduled", "report", "heat", "chrome", "chrome_wait", "chrome_watch",
    "handoff", "files", "reimport", "budget",
    // One-press local AI setup: the run finished, or the monthly check found better models (asks first).
    "models",
    // Autonomy: the 24/7 worker's every-change notes (quiet) and approvals / problems (needs you).
    "auto", "auto_needs",
];
/// 5.12: tells open windows (bell, Inbox) to reload after mark-read or clear.
pub const CHANGED_EVENT: &str = "omnex://notifications-changed";

static APP: OnceLock<AppHandle> = OnceLock::new();
/// Last "usage low" notice per provider (ms), to avoid repeating it.
static LOW_SEEN: OnceLock<Mutex<HashMap<String, i64>>> = OnceLock::new();

pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub provider_id: Option<String>,
    pub reset_at: Option<i64>,
    pub created_at: i64,
    pub read: bool,
}

impl Db {
    pub fn notification_insert(&self, kind: &str, title: &str, body: &str, provider: Option<&str>, reset_at: Option<i64>) -> AppResult<Notification> {
        if !KINDS.contains(&kind) {
            return Err(AppError::Invalid("Unknown notification kind.".into()));
        }
        let n = Notification {
            id: uuid::Uuid::new_v4().to_string(),
            kind: kind.into(),
            title: title.chars().take(140).collect(),
            body: body.chars().take(600).collect(),
            provider_id: provider.map(String::from),
            reset_at,
            created_at: now_ms(),
            read: false,
        };
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO notifications (id, kind, title, body, provider_id, reset_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![n.id, n.kind, n.title, n.body, n.provider_id, n.reset_at, n.created_at],
            )?;
            // Keep the newest 500.
            c.execute("DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY created_at DESC LIMIT 500)", [])?;
            Ok(())
        })?;
        Ok(n)
    }

    pub fn notifications(&self, limit: i64) -> AppResult<Vec<Notification>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, kind, title, body, provider_id, reset_at, created_at, read_at IS NOT NULL FROM notifications ORDER BY created_at DESC LIMIT ?1",
            )?;
            let rows = st
                .query_map([limit], |r| {
                    Ok(Notification {
                        id: r.get(0)?,
                        kind: r.get(1)?,
                        title: r.get(2)?,
                        body: r.get(3)?,
                        provider_id: r.get(4)?,
                        reset_at: r.get(5)?,
                        created_at: r.get(6)?,
                        read: r.get(7)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn notifications_unread(&self) -> i64 {
        self.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM notifications WHERE read_at IS NULL", [], |r| r.get(0))?)).unwrap_or(0)
    }
}

fn setting_on(db: &Db, key: &str) -> bool {
    db.setting_get(key).ok().flatten().as_deref() != Some("0")
}

/// Records a notice and shows it in the app and on the desktop.
pub fn push(kind: &str, title: &str, body: &str, provider: Option<&str>, reset_at: Option<i64>) -> Option<Notification> {
    push_with(kind, title, body, provider, reset_at, true)
}

/// 5.7: like `push`; with `desktop` false the notice only goes to the Inbox (quiet hours).
pub fn push_with(kind: &str, title: &str, body: &str, provider: Option<&str>, reset_at: Option<i64>, desktop: bool) -> Option<Notification> {
    let app = APP.get()?;
    let db = app.state::<Db>();
    // 5.12: an unknown kind is logged and stored as "info" instead of being dropped.
    let kind = if KINDS.contains(&kind) { kind } else {
        eprintln!("notify: unknown notification kind {kind:?}; stored as info");
        "info"
    };
    let n = db.notification_insert(kind, title, body, provider, reset_at).ok()?;
    // 5.6: phones get notices through the synced status snapshot (built-in
    // Android notifications in Omnex Mobile).
    // N204: the snapshot is republished now and the phone gets a content-free wake-up (push.rs).
    let _ = app.emit(EVENT, &n);
    crate::mobile::publish_status_soon(app);
    if desktop { crate::desktop::notify(app, title, body); }
    if kind == "usage_out" && setting_on(&db, "usage.popup") {
        // Bring Omnex forward so the "You're out of usage" popup is seen.
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
    Some(n)
}

/// Reads provider rate-limit headers after a successful request and warns
/// once per 30 minutes when fewer than 10% of requests or tokens remain.
pub fn observe_rate_headers(provider_id: &str, headers: &reqwest::header::HeaderMap) {
    let Some(frac) = remaining_fraction(headers) else { return };
    crate::ai_status::remember_headroom(provider_id, frac);
    if frac > 0.10 {
        return;
    }
    let now = now_ms();
    let seen = LOW_SEEN.get_or_init(|| Mutex::new(HashMap::new()));
    {
        let mut m = seen.lock().unwrap_or_else(|e| e.into_inner());
        if m.get(provider_id).is_some_and(|t| now - t < 30 * 60_000) {
            return;
        }
        m.insert(provider_id.to_string(), now);
    }
    let label = crate::providers::def(provider_id).map(|d| d.label).unwrap_or("Provider");
    // 5.6: spend the leftover usage on an autopilot progress report.
    if let Some(app) = APP.get() {
        crate::autopilot::near_limit(app, provider_id);
    }
    push(
        "usage_low",
        "Usage running low",
        &format!("{label}: about {}% of your current rate limit is left.", (frac * 100.0).round() as i64),
        Some(provider_id),
        None,
    );
}

/// Smallest remaining/limit fraction across Anthropic and OpenAI-style headers.
pub fn remaining_fraction(h: &reqwest::header::HeaderMap) -> Option<f64> {
    let num = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).and_then(|s| s.trim().parse::<f64>().ok());
    let pairs = [
        ("anthropic-ratelimit-requests-remaining", "anthropic-ratelimit-requests-limit"),
        ("anthropic-ratelimit-tokens-remaining", "anthropic-ratelimit-tokens-limit"),
        ("anthropic-ratelimit-input-tokens-remaining", "anthropic-ratelimit-input-tokens-limit"),
        ("anthropic-ratelimit-output-tokens-remaining", "anthropic-ratelimit-output-tokens-limit"),
        ("x-ratelimit-remaining-requests", "x-ratelimit-limit-requests"),
        ("x-ratelimit-remaining-tokens", "x-ratelimit-limit-tokens"),
    ];
    pairs
        .iter()
        .filter_map(|(r, l)| match (num(r), num(l)) {
            (Some(r), Some(l)) if l > 0.0 => Some((r / l).clamp(0.0, 1.0)),
            _ => None,
        })
        .reduce(f64::min)
}

// ---------- commands ----------

#[tauri::command]
pub fn notifications_list(db: tauri::State<'_, Db>, limit: Option<i64>) -> AppResult<Vec<Notification>> {
    db.notifications(limit.unwrap_or(200).clamp(1, 500))
}

#[tauri::command]
pub fn notifications_unread(db: tauri::State<'_, Db>) -> i64 {
    db.notifications_unread()
}

/// Marks one notice (or all, when `id` is None) as read.
#[tauri::command]
pub fn notifications_mark_read(app: AppHandle, db: tauri::State<'_, Db>, id: Option<String>) -> AppResult<()> {
    db.with_conn(|c| {
        match id {
            Some(id) => c.execute("UPDATE notifications SET read_at = ?2 WHERE id = ?1", params![id, now_ms()])?,
            None => c.execute("UPDATE notifications SET read_at = ?1 WHERE read_at IS NULL", [now_ms()])?,
        };
        Ok(())
    })?;
    // 5.12 (USE-28): the bell and the Inbox page keep separate lists.
    let _ = app.emit(CHANGED_EVENT, ());
    Ok(())
}

#[tauri::command]
pub fn notifications_clear(app: AppHandle, db: tauri::State<'_, Db>) -> AppResult<()> {
    db.with_conn(|c| {
        c.execute("DELETE FROM notifications", [])?;
        Ok(())
    })?;
    let _ = app.emit(CHANGED_EVENT, ());
    Ok(())
}

/// 5.6: the daily mission-control briefing, as a desktop notification only
/// (not stored, not sent to the phone).
#[tauri::command]
pub fn briefing_notify(app: tauri::AppHandle, title: String, body: String) {
    let title: String = title.chars().take(80).collect();
    let body: String = body.chars().take(400).collect();
    crate::desktop::notify(&app, &title, &body);
}

/// Frontend-originated notices (an update is available, general info).
#[tauri::command]
pub fn notification_add(kind: String, title: String, body: String) -> AppResult<()> {
    if kind != "update" && kind != "info" {
        return Err(AppError::Invalid("Only update and info notices can be added from the app.".into()));
    }
    push(&kind, &title, &body, None, None);
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn new_57_kinds_are_allowed() {
        let db = crate::storage::Db::open_in_memory().unwrap();
        for k in ["agent_waiting", "agent_done", "pace", "context", "spike", "weekly", "reset"] {
            assert!(db.notification_insert(k, "t", "b", None, None).is_ok(), "{k}");
        }
        assert!(db.notification_insert("bogus", "t", "b", None, None).is_err());
    }

    use super::*;
    use reqwest::header::{HeaderMap, HeaderValue};

    /// 5.12 (USE-01): every literal kind passed to `notify::push*` (and to the
    /// helpers that forward their kind to it) must be in KINDS.
    #[test]
    fn every_pushed_kind_is_allowed() {
        fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() { walk(&p, out); } else if p.extension().is_some_and(|x| x == "rs") { out.push(p); }
            }
        }
        let mut files = Vec::new();
        walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut files);
        let callers = ["notify::push(", "notify::push_with(", "notice_and_push(&ctx, ", "alert(db, "];
        let mut checked = 0;
        for f in &files {
            let mut src = std::fs::read_to_string(f).unwrap().replace("\r\n", "\n");
            if f.ends_with("notify.rs") {
                // Calls inside this module have no `notify::` prefix; drop this test from the scan.
                src = src.split("#[cfg(test)]").next().unwrap().replace("    push(\n", "notify::push(\n");
            }
            for c in callers {
                let mut rest = src.as_str();
                while let Some(i) = rest.find(c) {
                    rest = &rest[i + c.len()..];
                    let Some(lit) = rest.trim_start().strip_prefix('"') else { continue };
                    let kind = &lit[..lit.find('"').unwrap()];
                    assert!(KINDS.contains(&kind), "{} pushes unknown notification kind {kind:?}", f.display());
                    checked += 1;
                }
            }
        }
        // Kinds chosen at run time: code::notice and telemetry pick one of these.
        for k in ["agent_waiting", "agent_done"] { assert!(KINDS.contains(&k)); }
        assert!(checked >= 25, "the scan found only {checked} notice calls");
        let db = Db::open_in_memory().unwrap();
        for k in KINDS { assert!(db.notification_insert(k, "t", "b", None, None).is_ok(), "{k}"); }
    }

    #[test]
    fn stores_and_lists_notifications() {
        let db = Db::open_in_memory().unwrap();
        db.notification_insert("usage_out", "Out", "Claude resets at 5 PM", Some("claude-cli"), Some(123)).unwrap();
        db.notification_insert("update", "Update", "4.7.1 is out", None, None).unwrap();
        assert!(db.notification_insert("bogus", "x", "y", None, None).is_err());
        let all = db.notifications(10).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(db.notifications_unread(), 2);
        assert!(all.iter().any(|n| n.reset_at == Some(123)));
    }

    #[test]
    fn rate_header_fraction() {
        let mut h = HeaderMap::new();
        h.insert("anthropic-ratelimit-requests-remaining", HeaderValue::from_static("5"));
        h.insert("anthropic-ratelimit-requests-limit", HeaderValue::from_static("100"));
        h.insert("anthropic-ratelimit-tokens-remaining", HeaderValue::from_static("50000"));
        h.insert("anthropic-ratelimit-tokens-limit", HeaderValue::from_static("100000"));
        assert_eq!(remaining_fraction(&h), Some(0.05));
        let mut o = HeaderMap::new();
        o.insert("x-ratelimit-remaining-requests", HeaderValue::from_static("900"));
        o.insert("x-ratelimit-limit-requests", HeaderValue::from_static("1000"));
        assert_eq!(remaining_fraction(&o), Some(0.9));
        assert_eq!(remaining_fraction(&HeaderMap::new()), None);
    }
}
