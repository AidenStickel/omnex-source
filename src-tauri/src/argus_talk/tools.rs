//! Argus JARVIS brain, part 1, Task 2 (plan 2026-12-28-argus-jarvis-brain-part1.md): one turn of the think → act →
//! check loop. The app sends the whole conversation so far (system, owner, Argus's tool calls and the tools' results)
//! and the abilities picked for this request as Ollama `tools`; the answer streams back: the text piece by piece on
//! `on_event` (so Argus can speak the final answer while it's written) and any tool calls at the end. Thinking is off.
//! The model's tool calls are only data: the app checks each one against its ability list and the owner's safety
//! rules before anything runs. The audit entry names the model, never what was said.

use std::time::Duration;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, Manager};

use super::intent::IntentReply;
use super::model_ok;
use crate::error::{AppError, AppResult};
use crate::storage::Db;

const MAX_MESSAGES: usize = 60;
const MAX_CONTENT: usize = 16_000;
const MAX_ALL: usize = 160 * 1024;
const MAX_TOOLS: usize = 96 * 1024;
const ROLES: [&str; 4] = ["system", "user", "assistant", "tool"];

fn bad(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

/// The context for a turn: the fast brain keeps the shared fast context (no reload between talking and acting), the
/// smart brain gets what the conversation needs (8192 to 16384).
pub fn ctx_for(fast: bool, want: Option<u32>) -> u32 {
    if fast {
        super::FAST_CTX
    } else {
        want.unwrap_or(8192).clamp(8192, 16384)
    }
}

/// Ollama's /api/chat body for one brain turn: streamed, thinking off, a low temperature.
pub fn tools_body(model: &str, messages: &[Value], tools: Option<&Value>, max_tokens: u32, fast: bool, want_ctx: Option<u32>) -> Value {
    let mut b = json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "think": false,
        "keep_alive": if fast { json!(-1) } else { json!("30m") },
        "options": { "temperature": 0.2, "num_predict": max_tokens.clamp(16, 1024), "num_ctx": ctx_for(fast, want_ctx) }
    });
    if let Some(t) = tools {
        b["tools"] = t.clone();
    }
    b
}

/// Checks what the app sent before anything goes to Ollama.
pub fn check(model: &str, messages: &[Value], tools: Option<&Value>) -> AppResult<()> {
    if !model_ok(model) {
        return Err(bad("That isn't an Ollama model name."));
    }
    if messages.is_empty() || messages.len() > MAX_MESSAGES {
        return Err(bad("The conversation must have 1 to 60 messages."));
    }
    for m in messages {
        let role = m.get("role").and_then(Value::as_str).unwrap_or("");
        if !ROLES.contains(&role) {
            return Err(bad("Each message needs a role: system, user, assistant or tool."));
        }
        if m.get("content").and_then(Value::as_str).is_some_and(|c| c.chars().count() > MAX_CONTENT) {
            return Err(bad("A message is too long."));
        }
    }
    if Value::Array(messages.to_vec()).to_string().len() > MAX_ALL {
        return Err(bad("The conversation is too long."));
    }
    if tools.is_some_and(|t| !t.is_array() || t.to_string().len() > MAX_TOOLS) {
        return Err(bad("The tools must be a small list."));
    }
    Ok(())
}

/// One streamed line: (new text, tool calls in it, done).
pub type Line = (String, Vec<Value>, bool);

/// One line of the streamed answer. An error comes back as Err.
pub fn turn_line(line: &str) -> Option<Result<Line, String>> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    if let Some(e) = v.get("error").and_then(Value::as_str) {
        return Some(Err(e.to_string()));
    }
    let text = v.pointer("/message/content").and_then(Value::as_str).unwrap_or("").to_string();
    let calls = v.pointer("/message/tool_calls").and_then(Value::as_array).cloned().unwrap_or_default();
    Some(Ok((text, calls, v.get("done").and_then(Value::as_bool).unwrap_or(false))))
}

/// One brain turn on the local Ollama: text streams to `on_event`; the whole text and the tool calls are returned.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn argus_brain_turn(app: AppHandle, model: String, messages: Vec<Value>, tools: Option<Value>, max_tokens: Option<u32>, fast: Option<bool>, ctx: Option<u32>, on_event: Channel<String>) -> AppResult<IntentReply> {
    check(&model, &messages, tools.as_ref())?;
    let base = {
        let db = app.state::<Db>();
        let _ = db.audit("argus.brain", &model);
        crate::local_center::base(&db, "ollama")?
    };
    let body = tools_body(&model, &messages, tools.as_ref(), max_tokens.unwrap_or(400), fast.unwrap_or(true), ctx);
    let r = crate::providers::http().post(format!("{base}/api/chat")).json(&body).timeout(Duration::from_secs(90)).send().await.map_err(|e| bad(&format!("Ollama isn't answering: {e}")))?;
    if !r.status().is_success() {
        return Err(bad(&format!("Ollama answered {}.", r.status())));
    }
    let mut stream = r.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut out = IntentReply { content: String::new(), tool_calls: vec![] };
    while let Some(chunk) = stream.next().await {
        buf.extend_from_slice(&chunk.map_err(|e| bad(&format!("The answer stopped: {e}")))?);
        while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl).collect();
            match turn_line(&String::from_utf8_lossy(&line)) {
                None => continue,
                Some(Err(e)) => return Err(bad(&format!("Ollama: {e}"))),
                Some(Ok((piece, calls, done))) => {
                    if !piece.is_empty() {
                        out.content.push_str(&piece);
                        let _ = on_event.send(piece);
                    }
                    out.tool_calls.extend(calls);
                    if done {
                        return Ok(out);
                    }
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msgs() -> Vec<Value> {
        vec![json!({ "role": "system", "content": "sys" }), json!({ "role": "user", "content": "turn it down" })]
    }

    #[test]
    fn body_streams_with_tools_and_the_right_context() {
        let t = json!([{ "type": "function", "function": { "name": "change_volume" } }]);
        let b = tools_body("qwen3:4b", &msgs(), Some(&t), 5000, true, Some(32768));
        assert_eq!(b["stream"], true);
        assert_eq!(b["think"], false);
        assert_eq!(b["keep_alive"], -1);
        assert_eq!(b["options"]["num_ctx"], super::super::FAST_CTX, "the fast brain never changes its context (no reload)");
        assert_eq!(b["options"]["num_predict"], 1024);
        assert_eq!(b["tools"][0]["function"]["name"], "change_volume");
        assert_eq!(b["messages"][1]["content"], "turn it down");
        let s = tools_body("qwen4:35b-a3b", &msgs(), None, 300, false, Some(99999));
        assert_eq!(s["keep_alive"], "30m");
        assert_eq!(s["options"]["num_ctx"], 16384);
        assert!(s.get("tools").is_none());
        assert_eq!(ctx_for(false, None), 8192);
    }

    #[test]
    fn checks_refuse_bad_requests() {
        assert!(check("qwen3:4b", &msgs(), None).is_ok());
        assert!(check("bad model!", &msgs(), None).is_err());
        assert!(check("qwen3:4b", &[], None).is_err());
        assert!(check("qwen3:4b", &[json!({ "role": "hacker", "content": "x" })], None).is_err());
        assert!(check("qwen3:4b", &[json!({ "role": "user", "content": "x".repeat(MAX_CONTENT + 1) })], None).is_err());
        assert!(check("qwen3:4b", &vec![json!({ "role": "user", "content": "x" }); MAX_MESSAGES + 1], None).is_err());
        assert!(check("qwen3:4b", &msgs(), Some(&json!({ "not": "a list" }))).is_err());
        let tool_msg = json!({ "role": "tool", "content": "Done.", "tool_name": "change_volume" });
        assert!(check("qwen3:4b", &[msgs()[0].clone(), tool_msg], None).is_ok());
    }

    #[test]
    fn streamed_lines_parse() {
        let (t, c, d) = turn_line(r#"{"message":{"role":"assistant","content":"Very"},"done":false}"#).unwrap().unwrap();
        assert_eq!((t.as_str(), c.len(), d), ("Very", 0, false));
        let (_, c, d) = turn_line(r#"{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"open_app","arguments":{"name":"spotify"}}}]},"done":false}"#).unwrap().unwrap();
        assert_eq!(c[0]["function"]["name"], "open_app");
        assert!(!d);
        assert!(turn_line(r#"{"done":true}"#).unwrap().unwrap().2);
        assert!(turn_line(r#"{"error":"model not found"}"#).unwrap().is_err());
        assert!(turn_line("not json").is_none());
    }
}
