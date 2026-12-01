//! 5.8 (N101): session replay. A step-by-step timeline of one Claude Code or Codex session (your prompts,
//! the AI's replies, each tool call with what it touched, and tokens), read from the session's own log.
use crate::error::{AppError, AppResult};
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub ts: i64,
    /// "prompt", "reply", "tool" or "tokens".
    pub kind: String,
    pub text: String,
    pub tokens: Option<u64>,
}

fn ts(v: &Value) -> i64 {
    v.get("timestamp").and_then(Value::as_str).and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.timestamp_millis()).unwrap_or(0)
}
fn short(s: &str, n: usize) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > n { format!("{}…", t.chars().take(n).collect::<String>()) } else { t }
}
fn tool_text(name: &str, input: &Value) -> String {
    let what = ["command", "file_path", "path", "pattern", "url", "description", "query"].iter().find_map(|k| input.get(*k).and_then(Value::as_str)).unwrap_or("");
    if what.is_empty() { name.to_string() } else { format!("{name}: {}", short(what, 160)) }
}

/// Timeline steps from one Claude Code log line.
pub fn claude_steps(line: &str) -> Vec<Step> {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return vec![] };
    let t = ts(&v);
    let content = v.pointer("/message/content");
    match v.get("type").and_then(Value::as_str) {
        Some("user") => {
            if v.get("isSidechain").and_then(Value::as_bool) == Some(true) { return vec![]; }
            let text = match content {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Array(a)) => a.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(" "),
                _ => String::new(),
            };
            if text.trim().is_empty() || text.starts_with('<') { vec![] } else { vec![Step { ts: t, kind: "prompt".into(), text: short(&text, 400), tokens: None }] }
        }
        Some("assistant") => {
            let mut out = Vec::new();
            for b in content.and_then(Value::as_array).into_iter().flatten() {
                match b.get("type").and_then(Value::as_str) {
                    Some("text") => if let Some(s) = b.get("text").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) { out.push(Step { ts: t, kind: "reply".into(), text: short(s, 400), tokens: None }) },
                    Some("tool_use") => out.push(Step { ts: t, kind: "tool".into(), text: tool_text(b.get("name").and_then(Value::as_str).unwrap_or("tool"), b.get("input").unwrap_or(&Value::Null)), tokens: None }),
                    _ => {}
                }
            }
            if let Some(o) = v.pointer("/message/usage/output_tokens").and_then(Value::as_u64)
                && let Some(last) = out.last_mut()
            {
                last.tokens = Some(o);
            }
            out
        }
        _ => vec![],
    }
}

/// Timeline steps from one Codex log line.
pub fn codex_steps(line: &str) -> Vec<Step> {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return vec![] };
    let t = ts(&v);
    let p = v.get("payload").unwrap_or(&Value::Null);
    match p.get("type").and_then(Value::as_str) {
        Some("user_message") => p.get("message").and_then(Value::as_str).map(|m| vec![Step { ts: t, kind: "prompt".into(), text: short(m, 400), tokens: None }]).unwrap_or_default(),
        Some("agent_message") => p.get("message").and_then(Value::as_str).map(|m| vec![Step { ts: t, kind: "reply".into(), text: short(m, 400), tokens: None }]).unwrap_or_default(),
        Some("function_call") => {
            let args: Value = p.get("arguments").and_then(Value::as_str).and_then(|a| serde_json::from_str(a).ok()).unwrap_or(Value::Null);
            let cmd = args.get("command").map(|c| match c { Value::Array(a) => a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "), Value::String(s) => s.clone(), _ => String::new() }).unwrap_or_default();
            let name = p.get("name").and_then(Value::as_str).unwrap_or("tool");
            vec![Step { ts: t, kind: "tool".into(), text: if cmd.is_empty() { name.into() } else { format!("{name}: {}", short(&cmd, 160)) }, tokens: None }]
        }
        Some("token_count") => p.pointer("/info/last_token_usage/total_tokens").and_then(Value::as_u64).map(|n| vec![Step { ts: t, kind: "tokens".into(), text: String::new(), tokens: Some(n) }]).unwrap_or_default(),
        _ => vec![],
    }
}

/// The timeline of one session from today (the live tracker knows where its log is).
#[tauri::command]
pub fn session_replay(provider_id: String, session_id: String) -> AppResult<Vec<Step>> {
    let path = crate::live_usage::session_file(&session_id).ok_or_else(|| AppError::Invalid("That session's log isn't open in Omnex (sessions from today only).".into()))?;
    let text = std::fs::read_to_string(&path)?;
    let claude = provider_id == "claude-cli";
    let mut steps: Vec<Step> = text.lines().flat_map(|l| if claude { claude_steps(l) } else { codex_steps(l) }).collect();
    if steps.len() > 600 {
        steps.drain(..steps.len() - 600);
    }
    Ok(steps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_claude_and_codex_lines() {
        let u = r#"{"type":"user","timestamp":"2026-12-01T10:00:00Z","message":{"role":"user","content":"Fix the tests"}}"#;
        assert_eq!(claude_steps(u)[0].kind, "prompt");
        let a = r#"{"type":"assistant","timestamp":"2026-12-01T10:00:05Z","message":{"content":[{"type":"text","text":"On it."},{"type":"tool_use","name":"Bash","input":{"command":"npm test"}}],"usage":{"output_tokens":42}}}"#;
        let s = claude_steps(a);
        assert_eq!((s[0].kind.as_str(), s[1].text.as_str(), s[1].tokens), ("reply", "Bash: npm test", Some(42)));
        let c = r#"{"timestamp":"2026-12-01T10:00:00Z","type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"{\"command\":[\"cargo\",\"test\"]}"}}"#;
        assert_eq!(codex_steps(c)[0].text, "shell: cargo test");
        assert!(claude_steps("not json").is_empty());
    }
}
