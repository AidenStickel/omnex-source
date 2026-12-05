//! 5.8 (N100): approve or deny Claude Code permission prompts from Omnex.
//! Claude Code's PermissionRequest hook (added to settings.json when you connect Claude Code) posts here.
//! When "Approve from Omnex" is off (the default) Omnex answers at once with no decision, so the normal
//! prompt shows in the terminal without delay. When it's on, the request waits (up to WAIT_SECS) for
//! Allow or Deny in Omnex's Inbox; with no answer Claude Code falls back to its own prompt.
use crate::{error::{AppError, AppResult}, storage::{now_ms, Db}};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{LazyLock, Mutex}};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

/// How long a request waits for you (the hook's curl gives up a little later).
pub const WAIT_SECS: u64 = 110;
/// Per-computer setting (device.* never syncs).
pub const SETTING: &str = "device.remoteApproval";
pub const CHANGED: &str = "omnex://agent-permissions";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PendingPermission {
    pub id: String,
    pub session_id: String,
    pub tool: String,
    /// What the tool wants to do, e.g. the command or the file path.
    pub summary: String,
    pub project: Option<String>,
    pub account: String,
    pub at: i64,
}

type Waiting = HashMap<String, (PendingPermission, Option<oneshot::Sender<bool>>)>;
static PENDING: LazyLock<Mutex<Waiting>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// One readable line for the request.
pub fn summary(tool: &str, input: &Value) -> String {
    let s = |k: &str| input.get(k).and_then(Value::as_str).map(str::to_string);
    let what = s("command").or_else(|| s("file_path")).or_else(|| s("path")).or_else(|| s("url")).or_else(|| s("pattern")).or_else(|| s("description")).unwrap_or_default();
    let what: String = what.chars().take(300).collect();
    if what.is_empty() { tool.to_string() } else { format!("{tool}: {what}") }
}

/// The JSON Claude Code reads from the hook (see code.claude.com/docs/en/hooks, PermissionRequest).
pub fn decision_json(allow: bool) -> Value {
    if allow {
        json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": {"behavior": "allow"}}})
    } else {
        json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": {"behavior": "deny", "message": "Denied from Omnex."}}})
    }
}

/// Handles one PermissionRequest. Returns the hook's stdout: a decision, or "" for "ask in the terminal".
pub async fn request(app: &AppHandle, ev: &Value, account: &str) -> String {
    let on = app.state::<Db>().setting_get(SETTING).ok().flatten().as_deref() == Some("1");
    if !on {
        return String::new();
    }
    let tool = ev.get("tool_name").and_then(Value::as_str).unwrap_or("a tool").to_string();
    let p = PendingPermission {
        id: uuid::Uuid::new_v4().to_string(),
        session_id: ev.get("session_id").and_then(Value::as_str).unwrap_or("").to_string(),
        summary: summary(&tool, ev.get("tool_input").unwrap_or(&Value::Null)),
        tool,
        project: ev.get("cwd").and_then(Value::as_str).and_then(|c| c.replace('\\', "/").rsplit('/').find(|s| !s.is_empty()).map(str::to_string)),
        account: account.to_string(),
        at: now_ms(),
    };
    let (tx, rx) = oneshot::channel();
    if let Ok(mut g) = PENDING.lock() {
        g.insert(p.id.clone(), (p.clone(), Some(tx)));
    }
    let _ = app.emit(CHANGED, ());
    crate::mobile::publish_status_soon(app);
    // 5.12 (USE-09): honors the "An agent is waiting" switch and quiet hours.
    crate::insights::agent_notice(&app.state::<crate::storage::Db>(), "agent_waiting", &format!("Claude Code wants to use {}", p.tool), &format!("{} · Allow or Deny in Omnex's Inbox.", p.summary), Some("claude-cli"));
    let out = tokio::time::timeout(std::time::Duration::from_secs(WAIT_SECS), rx).await;
    if let Ok(mut g) = PENDING.lock() {
        g.remove(&p.id);
    }
    let _ = app.emit(CHANGED, ());
    crate::mobile::publish_status_soon(app);
    match out {
        Ok(Ok(allow)) => decision_json(allow).to_string(),
        _ => String::new(), // no answer: Claude Code asks in the terminal
    }
}

/// Permission requests waiting for you, oldest first.
#[tauri::command]
pub fn agent_permissions() -> Vec<PendingPermission> {
    let mut v: Vec<PendingPermission> = PENDING.lock().map(|g| g.values().map(|(p, _)| p.clone()).collect()).unwrap_or_default();
    v.sort_by_key(|p| p.at);
    v
}

/// Allow or deny one waiting request.
#[tauri::command]
pub fn agent_permission_decide(id: String, allow: bool) -> AppResult<()> {
    let tx = PENDING.lock().ok().and_then(|mut g| g.get_mut(&id).and_then(|(_, tx)| tx.take()));
    let tx = tx.ok_or_else(|| AppError::Invalid("That request already ended (answered in the terminal or timed out).".into()))?;
    tx.send(allow).map_err(|_| AppError::Invalid("Claude Code stopped waiting for this answer.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarizes_and_answers_in_claude_code_format() {
        assert_eq!(summary("Bash", &json!({"command": "npm test"})), "Bash: npm test");
        assert_eq!(summary("Edit", &json!({"file_path": "src/a.ts"})), "Edit: src/a.ts");
        assert_eq!(summary("Task", &json!({})), "Task");
        assert_eq!(decision_json(true)["hookSpecificOutput"]["decision"]["behavior"], "allow");
        let d = decision_json(false);
        assert_eq!(d["hookSpecificOutput"]["hookEventName"], "PermissionRequest");
        assert_eq!(d["hookSpecificOutput"]["decision"]["behavior"], "deny");
    }

    #[test]
    fn deciding_wakes_the_waiting_request_once() {
        let (tx, rx) = oneshot::channel();
        let p = PendingPermission { id: "t1".into(), session_id: "s".into(), tool: "Bash".into(), summary: "Bash: ls".into(), project: None, account: "default".into(), at: 1 };
        PENDING.lock().unwrap().insert("t1".into(), (p, Some(tx)));
        assert_eq!(agent_permissions().iter().filter(|p| p.id == "t1").count(), 1);
        agent_permission_decide("t1".into(), true).unwrap();
        assert!(rx.blocking_recv().unwrap());
        assert!(agent_permission_decide("t1".into(), false).is_err(), "only answered once");
        PENDING.lock().unwrap().remove("t1");
    }
}
