//! Ollama native API: GET /api/tags, POST /api/chat (NDJSON stream).
//! https://github.com/ollama/ollama/blob/main/docs/api.md

use std::sync::atomic::AtomicBool;

use serde_json::{json, Value};

use super::*;

pub async fn list_models(endpoint: &str) -> Result<Vec<ModelInfo>, ProviderError> {
    let url = format!("{}/api/tags", endpoint.trim_end_matches('/'));
    let resp = http().get(url).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    let v: Value = resp.json().await.map_err(network_error)?;
    Ok(parse_tags(&v))
}

pub fn parse_tags(v: &Value) -> Vec<ModelInfo> {
    v.get("models")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|m| m.get("name").and_then(Value::as_str))
                .map(|name| ModelInfo {
                    id: name.into(),
                    label: name.into(),
                    context_tokens: None,
                    cloud: is_cloud_model_name(name),
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn body(req: &ChatRequest) -> Value {
    let mut messages = Vec::new();
    if let Some(s) = &req.system {
        messages.push(json!({"role": "system", "content": s}));
    }
    for m in &req.messages {
        let mut msg = json!({
            "role": if m.role == Role::User { "user" } else { "assistant" },
            "content": m.text,
        });
        if !m.images.is_empty() {
            msg["images"] = json!(m.images.iter().map(|i| i.base64.clone()).collect::<Vec<_>>());
        }
        messages.push(msg);
    }
    let mut b = json!({
        "model": req.model,
        "messages": messages,
        "stream": true,
    });
    // 4.7.0: Speed / Computer use control (composer button).
    super::tuning::apply_ollama(&mut b, req.max_tokens);
    b
}

/// Applies one NDJSON line. Returns Some(outcome) on the final line.
pub fn apply_line(line: &str, on_delta: &mut (dyn FnMut(&str) + Send)) -> Result<Option<Outcome>, ProviderError> {
    if line.trim().is_empty() {
        return Ok(None);
    }
    let v: Value = serde_json::from_str(line).map_err(|e| ProviderError::Transient(format!("Bad stream data: {e}")))?;
    if let Some(err) = v.get("error").and_then(Value::as_str) {
        return Err(ProviderError::Invalid(err.to_string()));
    }
    if let Some(t) = v.pointer("/message/content").and_then(Value::as_str)
        && !t.is_empty()
    {
        on_delta(t);
    }
    if v.get("done").and_then(Value::as_bool) == Some(true) {
        // 5.7 (N81): local speed and tokens in the usage history.
        if let (Some(n), Some(d)) = (v.get("eval_count").and_then(Value::as_f64), v.get("eval_duration").and_then(Value::as_f64)) {
            let now = crate::storage::now_ms();
            crate::metrics::add(now, "ollama", "default", "local.tokens", n + v.get("prompt_eval_count").and_then(Value::as_f64).unwrap_or(0.0), "ollama");
            if d > 0.0 { crate::metrics::gauge(now, "ollama", "default", "local.tok_per_s", n / (d / 1e9), "ollama"); }
        }
        let finish = match v.get("done_reason").and_then(Value::as_str) {
            Some("length") => Finish::Length,
            _ => Finish::Complete,
        };
        return Ok(Some(Outcome {
            finish,
            usage: Usage {
                input_tokens: v.get("prompt_eval_count").and_then(Value::as_u64),
                output_tokens: v.get("eval_count").and_then(Value::as_u64),
            },
        }));
    }
    Ok(None)
}

pub async fn stream_chat(
    endpoint: &str,
    req: &ChatRequest,
    cancel: &AtomicBool,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, ProviderError> {
    let url = format!("{}/api/chat", endpoint.trim_end_matches('/'));
    let resp = http().post(url).json(&body(req)).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    let mut outcome = None;
    let finished = read_lines(resp, cancel, |line| {
        if let Some(o) = apply_line(line, on_delta)? {
            outcome = Some(o);
            return Ok(true);
        }
        Ok(false)
    })
    .await?;
    if !finished {
        return Ok(Outcome { finish: Finish::Cancelled, usage: Usage::default() });
    }
    outcome.ok_or_else(|| ProviderError::Transient("Stream ended before completion.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ndjson_stream() {
        let mut text = String::new();
        let mut sink = |d: &str| text.push_str(d);
        assert!(apply_line(r#"{"message":{"role":"assistant","content":"Hel"},"done":false}"#, &mut sink).unwrap().is_none());
        assert!(apply_line(r#"{"message":{"role":"assistant","content":"lo"},"done":false}"#, &mut sink).unwrap().is_none());
        let o = apply_line(r#"{"message":{"content":""},"done":true,"done_reason":"length","prompt_eval_count":12,"eval_count":2}"#, &mut sink)
            .unwrap()
            .unwrap();
        assert!(apply_line(r#"{"error":"model not found"}"#, &mut sink).is_err());
        assert_eq!(text, "Hello");
        assert_eq!(o.finish, Finish::Length);
        assert_eq!(o.usage.input_tokens, Some(12));
    }

    #[test]
    fn tags_mark_cloud_models() {
        let v: Value = serde_json::from_str(r#"{"models":[{"name":"llama3.2:3b"},{"name":"gpt-oss:120b-cloud"}]}"#).unwrap();
        let m = parse_tags(&v);
        assert_eq!(m.len(), 2);
        assert!(!m[0].cloud && m[1].cloud);
    }
}
