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

/// N182: the Omnex tool name for an ACP tool kind (agentclientprotocol.com, ToolKind), so an ACP
/// agent's step and permission request look like Claude Code's on the desktop and the phone.
pub fn acp_tool(kind: &str, title: &str) -> String {
    match kind {
        "execute" => "Bash",
        "edit" => "Edit",
        "delete" => "Delete",
        "move" => "Move",
        "read" => "Read",
        "search" => "Search",
        "fetch" => "WebFetch",
        "think" => "Think",
        _ => return title.split_whitespace().next().filter(|w| !w.is_empty()).unwrap_or("Tool").chars().take(40).collect(),
    }
    .to_string()
}

/// N182: one readable line for an ACP tool call: its raw input when it has a command or path, then its
/// first location, then its title.
pub fn acp_summary(tool_call: &Value) -> (String, String) {
    let s = |k: &str| tool_call.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let title = s("title");
    let tool = acp_tool(&s("kind"), &title);
    let raw = tool_call.get("rawInput").cloned().unwrap_or(Value::Null);
    let from_raw = summary(&tool, &raw);
    if from_raw != tool {
        return (tool, from_raw);
    }
    if let Some(p) = tool_call.get("locations").and_then(Value::as_array).and_then(|l| l.first()).and_then(|l| l.get("path")).and_then(Value::as_str) {
        return (tool.clone(), format!("{tool}: {}", p.chars().take(300).collect::<String>()));
    }
    let what: String = title.chars().take(300).collect();
    let line = if what.is_empty() || what == tool { tool.clone() } else { format!("{tool}: {what}") };
    (tool, line)
}

/// N182: the option an ACP agent offered that matches Allow or Deny (a one-time choice first, so an
/// Allow on one card never allows the tool for good).
pub fn acp_option(options: &[Value], allow: bool) -> Option<String> {
    let want: &[&str] = if allow { &["allow_once", "allow_always"] } else { &["reject_once", "reject_always"] };
    want.iter().find_map(|k| options.iter().find(|o| o.get("kind").and_then(Value::as_str) == Some(k))).and_then(|o| o.get("optionId").and_then(Value::as_str)).map(str::to_string)
}

/// N182: the `session/request_permission` result for Allow or Deny. With no matching option the turn
/// is cancelled (the protocol has no other way to say no).
pub fn acp_outcome(options: &[Value], allow: bool) -> Value {
    match acp_option(options, allow) {
        Some(id) => json!({"outcome": {"outcome": "selected", "optionId": id}}),
        None => json!({"outcome": {"outcome": "cancelled"}}),
    }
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

// ---------------------------------------------------------------- N205: write requests from other programs

/// N205: an outside program (Claude Code, Pi…) asked to change something in Omnex through the Omnex tool
/// server (mcp_server.rs). Nothing changes until you press Allow in the Inbox.
pub const TOOL_REQUESTS_CHANGED: &str = "omnex://tool-requests";
/// How long a request waits for your answer.
pub const TOOL_REQUEST_TTL_MS: i64 = 30 * 60_000;
/// At most this many requests wait at once (the oldest are dropped first).
const TOOL_REQUEST_MAX: usize = 200;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToolRequest {
    pub id: String,
    /// The program's id and name (mcp_server::Client).
    pub client_id: String,
    pub client: String,
    /// "add_note" or "append_note".
    pub action: String,
    /// One readable line for the card.
    pub summary: String,
    /// What to do when allowed (the tool's arguments).
    pub detail: Value,
    pub at: i64,
    /// "pending", "allowed", "denied", "expired" or "failed".
    pub state: String,
    /// After Allow: what was made (a note id), or why it failed.
    pub result: Option<String>,
}

/// The waiting and answered requests. One store for the app (`TOOL_REQUESTS`); tests make their own.
#[derive(Default)]
pub struct ToolRequests(Mutex<Vec<ToolRequest>>);

pub static TOOL_REQUESTS: LazyLock<ToolRequests> = LazyLock::new(ToolRequests::default);

impl ToolRequests {
    fn expire(list: &mut Vec<ToolRequest>, now: i64) {
        for r in list.iter_mut() {
            if r.state == "pending" && now - r.at > TOOL_REQUEST_TTL_MS {
                r.state = "expired".into();
            }
        }
        // Answered requests are kept for a day so the program can read the answer.
        list.retain(|r| r.state == "pending" || now - r.at < 24 * 3_600_000);
        while list.len() > TOOL_REQUEST_MAX {
            list.remove(0);
        }
    }

    pub fn add(&self, client_id: &str, client: &str, action: &str, summary: &str, detail: Value, now: i64) -> ToolRequest {
        let r = ToolRequest {
            id: uuid::Uuid::new_v4().to_string(),
            client_id: client_id.into(),
            client: client.into(),
            action: action.into(),
            summary: summary.chars().take(300).collect(),
            detail,
            at: now,
            state: "pending".into(),
            result: None,
        };
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        g.push(r.clone());
        Self::expire(&mut g, now);
        r
    }

    pub fn get(&self, id: &str, now: i64) -> Option<ToolRequest> {
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        Self::expire(&mut g, now);
        g.iter().find(|r| r.id == id).cloned()
    }

    /// Requests waiting for you, oldest first.
    pub fn pending(&self, now: i64) -> Vec<ToolRequest> {
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        Self::expire(&mut g, now);
        g.iter().filter(|r| r.state == "pending").cloned().collect()
    }

    /// Takes a pending request for an answer: returns it once, then never again.
    pub fn take(&self, id: &str, now: i64) -> AppResult<ToolRequest> {
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        Self::expire(&mut g, now);
        let r = g.iter_mut().find(|r| r.id == id).ok_or_else(|| AppError::Invalid("That request is gone (over a day old).".into()))?;
        if r.state != "pending" {
            return Err(AppError::Invalid(format!("That request was already {}.", r.state)));
        }
        r.state = "deciding".into();
        Ok(r.clone())
    }

    pub fn finish(&self, id: &str, state: &str, result: Option<String>) {
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(r) = g.iter_mut().find(|r| r.id == id) {
            r.state = state.into();
            r.result = result;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_requests_wait_for_one_answer_and_expire() {
        let s = ToolRequests::default();
        let r = s.add("c1", "Pi", "add_note", "Add a note: Paint", json!({"title": "Paint"}), 1_000);
        assert_eq!(r.state, "pending");
        assert_eq!(s.pending(2_000).len(), 1);
        let t = s.take(&r.id, 2_000).unwrap();
        assert_eq!(t.action, "add_note");
        assert!(s.take(&r.id, 2_000).is_err(), "answered once");
        assert!(s.pending(2_000).is_empty());
        s.finish(&r.id, "allowed", Some("n1".into()));
        let got = s.get(&r.id, 3_000).unwrap();
        assert_eq!((got.state.as_str(), got.result.as_deref()), ("allowed", Some("n1")));
        // Unanswered for 30 minutes: expired, and can't be allowed any more.
        let late = s.add("c1", "Pi", "add_note", "x", json!({}), 10_000);
        assert_eq!(s.get(&late.id, 10_000 + TOOL_REQUEST_TTL_MS + 1).unwrap().state, "expired");
        assert!(s.take(&late.id, 10_000 + TOOL_REQUEST_TTL_MS + 2).is_err());
        // A day later the answered ones are gone.
        assert!(s.get(&r.id, 1_000 + 25 * 3_600_000).is_none());
    }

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
    fn acp_requests_look_like_claude_code_cards() {
        let edit = json!({"toolCallId": "c1", "title": "Write hello.txt", "kind": "edit", "locations": [{"path": "/w/hello.txt"}], "rawInput": {"path": "/w/hello.txt", "content": "hi"}});
        assert_eq!(acp_summary(&edit), ("Edit".to_string(), "Edit: /w/hello.txt".to_string()));
        let cmd = json!({"toolCallId": "c2", "title": "npm test", "kind": "execute", "rawInput": {"command": "npm test"}});
        assert_eq!(acp_summary(&cmd).1, "Bash: npm test");
        // No raw input: the first location, then the title.
        assert_eq!(acp_summary(&json!({"kind": "read", "title": "Read a", "locations": [{"path": "src/a.rs", "line": 3}]})).1, "Read: src/a.rs");
        assert_eq!(acp_summary(&json!({"kind": "fetch", "title": "Open docs"})).1, "WebFetch: Open docs");
        assert_eq!(acp_summary(&json!({"title": "custom_tool run"})).0, "custom_tool");
        assert_eq!(acp_summary(&json!({})).1, "Tool");
    }

    #[test]
    fn acp_answers_pick_one_time_options_first() {
        let opts = vec![
            json!({"optionId": "always", "name": "Always allow", "kind": "allow_always"}),
            json!({"optionId": "once", "name": "Allow", "kind": "allow_once"}),
            json!({"optionId": "no", "name": "Reject", "kind": "reject_once"}),
        ];
        assert_eq!(acp_option(&opts, true).as_deref(), Some("once"));
        assert_eq!(acp_outcome(&opts, true), json!({"outcome": {"outcome": "selected", "optionId": "once"}}));
        assert_eq!(acp_outcome(&opts, false)["outcome"]["optionId"], "no");
        // Only "always" offered: Allow uses it; a missing reject option cancels the turn.
        let only = vec![json!({"optionId": "a", "kind": "allow_always"})];
        assert_eq!(acp_option(&only, true).as_deref(), Some("a"));
        assert_eq!(acp_outcome(&only, false), json!({"outcome": {"outcome": "cancelled"}}));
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
