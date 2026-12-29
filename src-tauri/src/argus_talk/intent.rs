//! "Understand any wording" (spec docs/superpowers/specs/2026-12-27-understanding.md): one non-streamed Ollama
//! /api/chat call for voice control's intent step (src/lib/voice/intent/layer.ts builds the same body in
//! `ollamaBody`). Thinking is off, the temperature is 0, and the answer may be held to a JSON schema (`format`, the
//! intent ids it may pick) or offered tools (function calling). The model's answer is only data: the app checks the
//! pick against its command lists before anything runs. The audit entry names the model, never what was said.

use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::model_ok;
use crate::error::{AppError, AppResult};
use crate::storage::Db;

const MAX_TEXT: usize = 2000;
const MAX_SYSTEM: usize = 16000;
/// A schema or tool list bigger than this is a mistake (the app shows the model about 24 commands).
const MAX_JSON: usize = 64 * 1024;

fn bad(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

/// The answer: the text (JSON for `format`) and any tool calls.
#[derive(Serialize, Debug, PartialEq)]
pub struct IntentReply {
    pub content: String,
    pub tool_calls: Vec<Value>,
}

/// Ollama's /api/chat body for one intent request: not streamed, thinking off, temperature 0, the fast context (8192), and
/// kept loaded for good (Fast Brain step 1: the voice models never go cold).
pub fn intent_body(model: &str, system: &str, text: &str, format: Option<&Value>, tools: Option<&Value>, max_tokens: u32) -> Value {
    let mut b = json!({
        "model": model,
        "messages": [{ "role": "system", "content": system }, { "role": "user", "content": text }],
        "stream": false,
        "think": false,
        "keep_alive": -1,
        "options": { "temperature": 0, "num_predict": max_tokens.clamp(8, 256), "num_ctx": super::FAST_CTX }
    });
    if let Some(f) = format {
        b["format"] = f.clone();
    }
    if let Some(t) = tools {
        b["tools"] = t.clone();
    }
    b
}

/// Checks what the app sent before anything goes to Ollama.
pub fn check(model: &str, system: &str, text: &str, format: Option<&Value>, tools: Option<&Value>) -> AppResult<()> {
    if !model_ok(model) {
        return Err(bad("That isn't an Ollama model name."));
    }
    let t = text.trim();
    if t.is_empty() || t.chars().count() > MAX_TEXT || system.chars().count() > MAX_SYSTEM {
        return Err(bad("That request is too long to understand."));
    }
    if format.is_some_and(|f| !f.is_object() || f.to_string().len() > MAX_JSON) {
        return Err(bad("The answer format must be a small JSON schema."));
    }
    if tools.is_some_and(|tl| !tl.is_array() || tl.to_string().len() > MAX_JSON) {
        return Err(bad("The tools must be a small list."));
    }
    Ok(())
}

/// The reply part of Ollama's answer.
pub fn reply_of(v: &Value) -> AppResult<IntentReply> {
    if let Some(e) = v.get("error").and_then(Value::as_str) {
        return Err(bad(&format!("Ollama: {e}")));
    }
    let content = v.pointer("/message/content").and_then(Value::as_str).unwrap_or("").to_string();
    let tool_calls = v.pointer("/message/tool_calls").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(IntentReply { content, tool_calls })
}

/// One intent request to the local Ollama (8 s at most; the app gives up sooner and goes on as before).
#[tauri::command]
pub async fn argus_intent(app: AppHandle, model: String, system: String, text: String, format: Option<Value>, tools: Option<Value>, max_tokens: Option<u32>) -> AppResult<IntentReply> {
    check(&model, &system, &text, format.as_ref(), tools.as_ref())?;
    let base = {
        let db = app.state::<Db>();
        let _ = db.audit("argus.intent", &model);
        crate::local_center::base(&db, "ollama")?
    };
    let body = intent_body(&model, &system, text.trim(), format.as_ref(), tools.as_ref(), max_tokens.unwrap_or(80));
    let r = crate::providers::http().post(format!("{base}/api/chat")).json(&body).timeout(Duration::from_secs(8)).send().await.map_err(|e| bad(&format!("Ollama isn't answering: {e}")))?;
    if !r.status().is_success() {
        return Err(bad(&format!("Ollama answered {}.", r.status())));
    }
    let v: Value = r.json().await.map_err(|_| bad("Ollama sent something odd."))?;
    reply_of(&v)
}

/// Fast Brain step 1 (2026-12-28): voice control's "understand this" step on a local Ollama model goes straight to
/// Ollama with its own small context (FAST_CTX), so the 32k context set for the Code page never slows or reloads it.
/// The answer is the model's text (the app parses the plan).
pub async fn ask_once(app: &AppHandle, model: &str, system: &str, text: &str, max_tokens: u32) -> AppResult<String> {
    if !model_ok(model) {
        return Err(bad("That isn't an Ollama model name."));
    }
    let base = {
        let db = app.state::<Db>();
        crate::local_center::base(&db, "ollama")?
    };
    let body = intent_body(model, system, text, None, None, max_tokens);
    let r = crate::providers::http().post(format!("{base}/api/chat")).json(&body).timeout(Duration::from_secs(8)).send().await.map_err(|e| bad(&format!("Ollama isn't answering: {e}")))?;
    if !r.status().is_success() {
        return Err(bad(&format!("Ollama answered {}.", r.status())));
    }
    let v: Value = r.json().await.map_err(|_| bad("Ollama sent something odd."))?;
    Ok(reply_of(&v)?.content)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_is_quiet_and_deterministic() {
        let f = json!({ "type": "object" });
        let b = intent_body("qwen3:1.7b", "sys", "make it brighter", Some(&f), None, 9999);
        assert_eq!(b["stream"], false);
        assert_eq!(b["think"], false);
        assert_eq!(b["options"]["temperature"], 0);
        assert_eq!(b["options"]["num_predict"], 256);
        assert_eq!(b["format"]["type"], "object");
        assert_eq!(b["keep_alive"], -1);
        assert_eq!(b["options"]["num_ctx"], 8192);
        assert!(b.get("tools").is_none());
        assert_eq!(b["messages"][1]["content"], "make it brighter");
        let t = json!([{ "type": "function" }]);
        let b = intent_body("qwen3:1.7b", "sys", "hi", None, Some(&t), 80);
        assert!(b.get("format").is_none());
        assert_eq!(b["tools"][0]["type"], "function");
    }

    #[test]
    fn checks_refuse_bad_requests() {
        assert!(check("qwen3:1.7b", "sys", "lights on", None, None).is_ok());
        assert!(check("bad model!", "sys", "lights on", None, None).is_err());
        assert!(check("qwen3:1.7b", "sys", "   ", None, None).is_err());
        assert!(check("qwen3:1.7b", &"x".repeat(MAX_SYSTEM + 1), "hi", None, None).is_err());
        assert!(check("qwen3:1.7b", "sys", "hi", Some(&json!("not an object")), None).is_err());
        assert!(check("qwen3:1.7b", "sys", "hi", None, Some(&json!({ "not": "a list" }))).is_err());
    }

    #[test]
    fn replies_parse() {
        let v = json!({ "message": { "content": "{\"intent\":\"lights_on\"}", "tool_calls": [{ "function": { "name": "lights_on", "arguments": {} } }] }, "done": true });
        let r = reply_of(&v).unwrap();
        assert_eq!(r.content, "{\"intent\":\"lights_on\"}");
        assert_eq!(r.tool_calls.len(), 1);
        assert!(reply_of(&json!({ "error": "model not found" })).is_err());
        assert_eq!(reply_of(&json!({})).unwrap(), IntentReply { content: String::new(), tool_calls: vec![] });
    }
}
