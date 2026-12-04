//! 5.8.4 (N129): pick up where you left off.
//! - Session resume: the window saves what is open (page, chats, note) every few
//!   seconds; a clean quit marks the session closed. If Omnex didn't close cleanly
//!   (a crash, a restart or an update), the next start offers a card listing what
//!   was open and the tasks that were interrupted, with Restore all.
//! - Since your last visit: what finished, failed, arrived or changed on other
//!   devices since you last looked at Omnex on this computer.
//!
//! All keys are device.* settings, so none of this syncs.

use std::sync::Mutex;

use rusqlite::params;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::storage::{Db, now_ms};

const SNAPSHOT: &str = "device.session.snapshot";
const CLEAN: &str = "device.session.clean";
const LAST_VISIT: &str = "device.lastVisitAt";
/// Older snapshots aren't worth offering.
const MAX_AGE_MS: i64 = 3 * 24 * 3_600_000;

/// What the previous run left behind, read once at start.
static PREVIOUS: Mutex<Option<(bool, Option<Value>)>> = Mutex::new(None);

/// Called at start before anything saves: remembers how the last run ended and marks this one open.
pub fn on_start(db: &Db) {
    let clean = db.setting_get(CLEAN).ok().flatten().map(|v| v != "0").unwrap_or(true);
    let snap = db.setting_get(SNAPSHOT).ok().flatten().and_then(|s| serde_json::from_str::<Value>(&s).ok());
    *PREVIOUS.lock().unwrap_or_else(|e| e.into_inner()) = Some((clean, snap));
    let _ = db.setting_set(CLEAN, "0");
}

/// Called when Omnex quits normally (Exit button, tray Quit, closing the app).
pub fn on_exit(app: &AppHandle) {
    let _ = app.state::<Db>().setting_set(CLEAN, "1");
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Interrupted {
    pub id: String,
    pub title: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeInfo {
    /// True when there's something worth offering.
    pub offer: bool,
    pub snapshot: Option<Value>,
    pub interrupted: Vec<Interrupted>,
}

/// Whether the saved snapshot is worth a card (pure, for tests).
pub fn worth_offering(clean: bool, snap: Option<&Value>, interrupted: usize, now: i64) -> bool {
    if clean && interrupted == 0 {
        return false;
    }
    let Some(s) = snap else { return interrupted > 0 };
    let fresh = now - s["at"].as_i64().unwrap_or(0) < MAX_AGE_MS;
    let has = s["conversations"].as_array().is_some_and(|a| !a.is_empty()) || s["noteId"].is_string() || s["page"].as_str().is_some_and(|p| p != "overview" && p != "chat");
    interrupted > 0 || (fresh && has)
}

impl Db {
    /// Tasks a restart cut off (automation_recover marks them unknown_submission).
    pub fn interrupted_tasks(&self) -> AppResult<Vec<Interrupted>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, title, state FROM tasks WHERE state = 'unknown_submission' AND updated_at > ?1 ORDER BY updated_at DESC LIMIT 20")?;
            let rows = st
                .query_map([now_ms() - MAX_AGE_MS], |r| Ok(Interrupted { id: r.get(0)?, title: r.get(1)?, state: r.get(2)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Everything that happened since `since` (pure SQL; see `since_last_visit`).
    pub fn changes_since(&self, since: i64, me: &str) -> AppResult<Vec<Value>> {
        self.with_conn(|c| {
            let mut out = Vec::new();
            let count = |sql: &str| -> rusqlite::Result<i64> { c.query_row(sql, params![since], |r| r.get(0)) };
            let done = count("SELECT COUNT(*) FROM tasks WHERE state = 'completed' AND COALESCE(completed_at, updated_at) > ?1")?;
            if done > 0 {
                out.push(json!({ "kind": "tasks_done", "count": done, "title": format!("{done} task{} finished", if done == 1 { "" } else { "s" }), "page": "automation" }));
            }
            let failed = count("SELECT COUNT(*) FROM tasks WHERE state IN ('failed','blocked','unknown_submission') AND updated_at > ?1")?;
            if failed > 0 {
                out.push(json!({ "kind": "tasks_failed", "count": failed, "title": format!("{failed} task{} need{} you", if failed == 1 { "" } else { "s" }, if failed == 1 { "s" } else { "" }), "page": "automation" }));
            }
            let notes: i64 = c.query_row("SELECT COUNT(*) FROM notes WHERE updated_at > ?1 AND device != ?2", params![since, me], |r| r.get(0))?;
            if notes > 0 {
                out.push(json!({ "kind": "notes", "count": notes, "title": format!("{notes} note{} changed on another device", if notes == 1 { "" } else { "s" }), "page": "notes" }));
            }
            let chats = count("SELECT COUNT(DISTINCT conversation_id) FROM messages WHERE created_at > ?1 AND role = 'assistant'")?;
            if chats > 0 {
                out.push(json!({ "kind": "chats", "count": chats, "title": format!("New answers in {chats} chat{}", if chats == 1 { "" } else { "s" }), "page": "chat" }));
            }
            let mut st = c.prepare("SELECT kind, title FROM notifications WHERE created_at > ?1 ORDER BY created_at DESC LIMIT 50")?;
            let notices: Vec<(String, String)> = st.query_map(params![since], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
            let back = notices.iter().filter(|(k, _)| k == "usage_back").count();
            if back > 0 {
                out.push(json!({ "kind": "usage_back", "count": back, "title": format!("{back} usage limit{} reset", if back == 1 { "" } else { "s" }), "page": "usage" }));
            }
            let other: Vec<&(String, String)> = notices.iter().filter(|(k, _)| k != "usage_back").collect();
            if !other.is_empty() {
                out.push(json!({ "kind": "notices", "count": other.len(), "title": format!("{} new notification{}", other.len(), if other.len() == 1 { "" } else { "s" }), "detail": other.iter().take(3).map(|(_, t)| t.as_str()).collect::<Vec<_>>().join(" · "), "page": "inbox" }));
            }
            Ok(out)
        })
    }
}

#[tauri::command]
pub fn session_save(db: tauri::State<'_, Db>, snapshot: Value) -> AppResult<()> {
    let mut s = snapshot;
    s["at"] = json!(now_ms());
    let text = s.to_string();
    if text.len() > 20_000 {
        return Ok(());
    }
    db.setting_set(SNAPSHOT, &text)
}

#[tauri::command]
pub fn session_resume_info(db: tauri::State<'_, Db>) -> AppResult<ResumeInfo> {
    let (clean, snap) = PREVIOUS.lock().unwrap_or_else(|e| e.into_inner()).clone().unwrap_or((true, None));
    let interrupted = db.interrupted_tasks()?;
    Ok(ResumeInfo { offer: worth_offering(clean, snap.as_ref(), interrupted.len(), now_ms()), snapshot: snap, interrupted })
}

/// The card was used or dismissed: don't offer it again this run.
#[tauri::command]
pub fn session_resume_dismiss() {
    *PREVIOUS.lock().unwrap_or_else(|e| e.into_inner()) = Some((true, None));
}

#[tauri::command]
pub fn since_last_visit(app: AppHandle) -> AppResult<Value> {
    let db = app.state::<Db>();
    let since = db.setting_get(LAST_VISIT)?.and_then(|v| v.parse::<i64>().ok());
    let Some(since) = since else {
        // First run on this computer: start counting from now.
        db.setting_set(LAST_VISIT, &now_ms().to_string())?;
        return Ok(json!({ "since": null, "items": [] }));
    };
    let items = db.changes_since(since, &crate::mobile::device_name())?;
    Ok(json!({ "since": since, "items": items }))
}

/// You've seen it: the next summary counts from now.
#[tauri::command]
pub fn since_last_visit_seen(db: tauri::State<'_, Db>) -> AppResult<()> {
    db.setting_set(LAST_VISIT, &now_ms().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_only_after_an_unclean_end_with_something_open() {
        let now = 10 * MAX_AGE_MS;
        let snap = json!({ "at": now - 1000, "page": "chat", "conversations": [{ "id": "c1", "title": "x" }] });
        assert!(worth_offering(false, Some(&snap), 0, now));
        assert!(!worth_offering(true, Some(&snap), 0, now), "a clean quit doesn't nag");
        assert!(worth_offering(true, None, 2, now), "interrupted tasks always show");
        let old = json!({ "at": 0, "page": "chat", "conversations": [{ "id": "c1" }] });
        assert!(!worth_offering(false, Some(&old), 0, now), "stale snapshots are skipped");
        let empty = json!({ "at": now, "page": "overview", "conversations": [] });
        assert!(!worth_offering(false, Some(&empty), 0, now));
    }

    #[test]
    fn changes_since_counts_other_devices_notes() {
        let db = Db::open_in_memory().unwrap();
        let since = now_ms() - 1000;
        db.note_save(&crate::notes::NoteInput { id: None, title: "a".into(), body: "".into(), items: vec![], pinned: false }, "Phone").unwrap();
        db.note_save(&crate::notes::NoteInput { id: None, title: "b".into(), body: "".into(), items: vec![], pinned: false }, "PC").unwrap();
        let items = db.changes_since(since, "PC").unwrap();
        let notes = items.iter().find(|i| i["kind"] == "notes").unwrap();
        assert_eq!(notes["count"], 1);
        assert!(db.changes_since(now_ms() + 1000, "PC").unwrap().is_empty());
    }
}
