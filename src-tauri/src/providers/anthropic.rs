//! Claude via the Anthropic Messages API over raw HTTP (Rust has no official
//! Anthropic SDK). POST /v1/messages with `stream: true` (SSE events:
//! message_start, content_block_delta, message_delta, message_stop, error).
//! 5.8.4: with a thinking level set, newer models use adaptive thinking with
//! summarized reasoning shown above the answer (older models keep a token budget).
//! Thinking blocks are shown and stored as text only, never sent back in later turns.

use std::sync::atomic::AtomicBool;

use serde_json::{json, Value};

use super::*;

pub const API_VERSION: &str = "2023-06-01";
/// Server-side refusal fallback (opt-in): on a policy decline the API re-runs
/// the request on a fallback model it picks by refusal category.
pub const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
#[allow(dead_code)] // referenced by the UI default and tests
pub const DEFAULT_MODEL: &str = "claude-opus-5-5";

/// Models that take adaptive thinking and reject a thinking budget (Claude 4.6 and later).
pub fn uses_adaptive(model: &str) -> bool {
    ["opus-5", "sonnet-5", "haiku-5", "fable-5", "mythos-5", "opus-4-8", "opus-4-7", "opus-4-6", "sonnet-4-6"].iter().any(|m| model.contains(m))
}

fn supports_default_fallback(model: &str) -> bool {
    matches!(model, "claude-opus-5-5" | "claude-opus-5" | "claude-sonnet-5-5" | "claude-fable-5-2" | "claude-fable-5-1")
}

fn headers(rb: reqwest::RequestBuilder, key: &str) -> reqwest::RequestBuilder {
    rb.header("x-api-key", key).header("anthropic-version", API_VERSION)
}

pub async fn list_models(endpoint: &str, key: &str) -> Result<Vec<ModelInfo>, ProviderError> {
    if key.is_empty() {
        return Err(ProviderError::Auth("No Claude API key saved.".into()));
    }
    let url = format!("{}/v1/models?limit=100", endpoint.trim_end_matches('/'));
    let resp = headers(http().get(url), key).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    let v: Value = resp.json().await.map_err(network_error)?;
    Ok(v.get("data")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|m| {
                    let id = m.get("id")?.as_str()?;
                    Some(ModelInfo {
                        id: id.into(),
                        label: m.get("display_name").and_then(Value::as_str).unwrap_or(id).into(),
                        context_tokens: m.get("max_input_tokens").and_then(Value::as_u64),
                        cloud: false,
                    })
                })
                .collect()
        })
        .unwrap_or_default())
}

pub fn body(req: &ChatRequest) -> Value {
    let messages: Vec<Value> = req
        .messages
        .iter()
        .map(|m| {
            let role = if m.role == Role::User { "user" } else { "assistant" };
            if m.images.is_empty() {
                json!({"role": role, "content": m.text})
            } else {
                let mut content: Vec<Value> = m
                    .images
                    .iter()
                    .map(|i| json!({"type": "image", "source": {"type": "base64", "media_type": i.media_type, "data": i.base64}}))
                    .collect();
                content.push(json!({"type": "text", "text": m.text}));
                json!({"role": role, "content": content})
            }
        })
        .collect();
    let mut b = json!({
        "model": req.model,
        "max_tokens": req.max_tokens,
        "stream": true,
        "messages": messages,
    });
    // 5.8.4: adaptive thinking (newer models): the level becomes the effort, reasoning comes back summarized.
    if uses_adaptive(&req.model) {
        match req.thinking.as_str() {
            "low" | "medium" | "high" => {
                b["thinking"] = json!({"type": "adaptive", "display": "summarized"});
                b["output_config"] = json!({"effort": req.thinking});
            }
            "off" => b["output_config"] = json!({"effort": "low"}),
            _ => {}
        }
    }
    // 5.8 (N55): extended thinking at the chosen level on older models (needs max_tokens above the budget).
    else if let Some(budget) = super::thinking_budget(&req.thinking) {
        b["thinking"] = json!({"type": "enabled", "budget_tokens": budget});
        if req.max_tokens <= budget {
            b["max_tokens"] = json!(budget + 4_096);
        }
    }
    if let Some(s) = &req.system {
        b["system"] = json!(s);
    }
    if supports_default_fallback(&req.model) {
        b["fallbacks"] = json!("default");
    }
    b
}

#[derive(Default)]
pub struct StreamState {
    pub stop_reason: Option<String>,
    pub usage: Usage,
    pub done: bool,
}

pub fn apply_line(line: &str, st: &mut StreamState, on_delta: &mut (dyn FnMut(&str) + Send)) -> Result<bool, ProviderError> {
    let Some(data) = lines::sse_data(line) else { return Ok(false) };
    let Ok(v) = serde_json::from_str::<Value>(data) else { return Ok(false) };
    match v.get("type").and_then(Value::as_str) {
        Some("message_start") => {
            st.usage.input_tokens = v.pointer("/message/usage/input_tokens").and_then(Value::as_u64);
        }
        Some("content_block_delta") => {
            match v.pointer("/delta/type").and_then(Value::as_str) {
                Some("text_delta") => {
                    if let Some(t) = v.pointer("/delta/text").and_then(Value::as_str) {
                        on_delta(t);
                    }
                }
                // 5.8.4: thinking is shown folded above the answer (marked, never part of it).
                Some("thinking_delta") => {
                    if let Some(t) = v.pointer("/delta/thinking").and_then(Value::as_str) {
                        on_delta(&super::reasoning(t));
                    }
                }
                _ => {}
            }
        }
        Some("message_delta") => {
            if let Some(r) = v.pointer("/delta/stop_reason").and_then(Value::as_str) {
                st.stop_reason = Some(r.to_string());
            }
            if let Some(o) = v.pointer("/usage/output_tokens").and_then(Value::as_u64) {
                st.usage.output_tokens = Some(o);
            }
            if let Some(i) = v.pointer("/usage/input_tokens").and_then(Value::as_u64) {
                st.usage.input_tokens = Some(i);
            }
        }
        Some("message_stop") => {
            st.done = true;
            return Ok(true);
        }
        Some("error") => {
            let kind = v.pointer("/error/type").and_then(Value::as_str).unwrap_or("error");
            let msg = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("stream error").to_string();
            return Err(match kind {
                "overloaded_error" | "api_error" => ProviderError::Transient(msg),
                "rate_limit_error" => ProviderError::RateLimited { message: msg, retry_after_secs: None },
                "authentication_error" | "permission_error" => ProviderError::Auth(msg),
                _ => ProviderError::Invalid(msg),
            });
        }
        _ => {} // ping, content_block_start/stop, thinking deltas, fallback blocks
    }
    Ok(false)
}

pub fn finish_from(stop_reason: Option<&str>) -> Finish {
    match stop_reason {
        Some("max_tokens") | Some("model_context_window_exceeded") => Finish::Length,
        Some("refusal") => Finish::Refusal,
        _ => Finish::Complete,
    }
}

pub async fn stream_chat(
    endpoint: &str,
    key: &str,
    req: &ChatRequest,
    cancel: &AtomicBool,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, ProviderError> {
    if key.is_empty() {
        return Err(ProviderError::Auth("No Claude API key saved. Add one in Connections.".into()));
    }
    let url = format!("{}/v1/messages", endpoint.trim_end_matches('/'));
    let mut rb = headers(http().post(url), key).json(&body(req));
    if supports_default_fallback(&req.model) {
        rb = rb.header("anthropic-beta", FALLBACK_BETA);
    }
    let resp = rb.send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    crate::notify::observe_rate_headers("anthropic", resp.headers());
    let mut st = StreamState::default();
    let finished = read_lines(resp, cancel, |line| apply_line(line, &mut st, on_delta)).await?;
    if !finished {
        return Ok(Outcome { finish: Finish::Cancelled, usage: st.usage });
    }
    if !st.done && st.stop_reason.is_none() {
        return Err(ProviderError::Transient("Stream ended before message_stop.".into()));
    }
    Ok(Outcome { finish: finish_from(st.stop_reason.as_deref()), usage: st.usage })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newer_models_get_adaptive_thinking() {
        let mk = |model: &str, thinking: &str| ChatRequest {
            model: model.into(), system: None, messages: vec![ChatMessage { role: Role::User, text: "hi".into(), images: vec![] }],
            max_tokens: 8000, session: None, thinking: thinking.into(),
        };
        let b = body(&mk("claude-opus-5-5", "high"));
        assert_eq!(b["thinking"]["type"], "adaptive");
        assert_eq!(b["thinking"]["display"], "summarized");
        assert_eq!(b["output_config"]["effort"], "high");
        assert!(b["thinking"].get("budget_tokens").is_none());
        assert!(body(&mk("claude-sonnet-5-5", "off")).get("thinking").is_none());
        let old = body(&mk("claude-sonnet-4-5", "medium"));
        assert_eq!(old["thinking"]["type"], "enabled");
    }

    #[test]
    fn parses_event_stream() {
        let mut text = String::new();
        let mut thought = String::new();
        let mut sink = |d: &str| match super::super::split_reasoning(d) {
            (true, t) => thought.push_str(t),
            (false, t) => text.push_str(t),
        };
        let mut st = StreamState::default();
        let events = [
            "event: message_start",
            r#"data: {"type":"message_start","message":{"usage":{"input_tokens":25,"output_tokens":1}}}"#,
            r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hidden"}}"#,
            r#"data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello"}}"#,
            r#"data: {"type":"ping"}"#,
            r#"data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"!"}}"#,
            r#"data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":15}}"#,
        ];
        for e in events {
            assert!(!apply_line(e, &mut st, &mut sink).unwrap());
        }
        assert!(apply_line(r#"data: {"type":"message_stop"}"#, &mut st, &mut sink).unwrap());
        drop(sink);
        assert_eq!(text, "Hello!");
        assert_eq!(thought, "hidden", "thinking is kept apart from the answer");
        assert_eq!(st.usage.input_tokens, Some(25));
        assert_eq!(st.usage.output_tokens, Some(15));
        assert_eq!(finish_from(st.stop_reason.as_deref()), Finish::Length);
        assert_eq!(finish_from(Some("refusal")), Finish::Refusal);
    }

    #[test]
    fn stream_errors_are_classified() {
        let mut sink = |_: &str| {};
        let mut st = StreamState::default();
        let e = apply_line(r#"data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#, &mut st, &mut sink).unwrap_err();
        assert!(e.is_retryable());
    }

    #[test]
    fn body_shape() {
        let req = ChatRequest {
            model: DEFAULT_MODEL.into(),
            system: Some("be brief".into()),
            messages: vec![ChatMessage { role: Role::User, text: "hi".into(), images: vec![] }],
            max_tokens: 64000, session: None, thinking: String::new()
        };
        let b = body(&req);
        assert_eq!(b["system"], "be brief");
        assert_eq!(b["fallbacks"], "default");
        assert_eq!(b["messages"][0]["content"], "hi");
        assert!(b.get("temperature").is_none() && b.get("thinking").is_none());
    }
}
