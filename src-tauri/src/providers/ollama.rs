//! Ollama native API: GET /api/tags, POST /api/show, POST /api/chat (NDJSON stream).
//! https://github.com/ollama/ollama/blob/main/docs/api.md

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{LazyLock, Mutex};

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

// ---------- N179: the model's own limit (/api/show) ----------

/// What Omnex needs from /api/show: the model's context limit and its memory shape.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ShowInfo {
    pub limit: Option<u64>,
    pub shape: Option<super::tuning::ModelShape>,
}

/// Reads `model_info` from an /api/show answer. Keys are prefixed with the architecture
/// ("llama.context_length"); a per-layer list of KV heads counts its largest entry.
pub fn parse_show(v: &Value) -> ShowInfo {
    let Some(info) = v.get("model_info").and_then(Value::as_object) else { return ShowInfo::default() };
    let arch = info.get("general.architecture").and_then(Value::as_str).unwrap_or("");
    let num = |v: &Value| v.as_u64().or_else(|| v.as_array().and_then(|a| a.iter().filter_map(Value::as_u64).max()));
    let key = |k: &str| info.get(&format!("{arch}.{k}")).and_then(num);
    let limit = key("context_length").or_else(|| info.iter().find(|(k, _)| k.ends_with(".context_length")).and_then(|(_, v)| num(v))).filter(|l| *l > 0);
    let heads = key("attention.head_count").unwrap_or(0);
    let per_head = key("embedding_length").zip((heads > 0).then_some(heads)).map(|(e, h)| e / h);
    let shape = super::tuning::ModelShape {
        layers: key("block_count").unwrap_or(0),
        kv_heads: key("attention.head_count_kv").unwrap_or(heads),
        key_dim: key("attention.key_length").or(per_head).unwrap_or(0),
        value_dim: key("attention.value_length").or(per_head).unwrap_or(0),
    };
    let shape = (shape.layers > 0 && shape.kv_heads > 0 && shape.key_dim > 0).then_some(shape);
    ShowInfo { limit, shape }
}

static SHOWN: LazyLock<Mutex<HashMap<String, ShowInfo>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// The model's limit from the last /api/show, if Omnex has asked.
pub fn cached_limit(model: &str) -> Option<u64> {
    SHOWN.lock().unwrap_or_else(|e| e.into_inner()).get(model).and_then(|s| s.limit)
}

/// Asks Ollama about a model (POST /api/show) and remembers the answer.
pub async fn show(endpoint: &str, model: &str) -> Result<ShowInfo, ProviderError> {
    let url = format!("{}/api/show", endpoint.trim_end_matches('/'));
    let resp = http().post(url).timeout(std::time::Duration::from_secs(5)).json(&json!({ "model": model })).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    let info = parse_show(&resp.json::<Value>().await.map_err(network_error)?);
    SHOWN.lock().unwrap_or_else(|e| e.into_inner()).insert(model.to_string(), info.clone());
    Ok(info)
}

/// The model's limit: remembered, else asked once. None when Ollama doesn't say.
async fn model_limit(endpoint: &str, model: &str) -> Option<u64> {
    if let Some(s) = SHOWN.lock().unwrap_or_else(|e| e.into_inner()).get(model) {
        return s.limit;
    }
    show(endpoint, model).await.ok().and_then(|s| s.limit)
}

/// The /api/chat body. `limit` is the model's own context limit (N179).
pub fn body(req: &ChatRequest, limit: Option<u64>) -> Value {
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
    // 4.7.0: Speed / Computer use control (composer button). N179: the chosen context, up to `limit`.
    super::tuning::apply_ollama(&mut b, req.max_tokens, limit);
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
    let limit = model_limit(endpoint, &req.model).await;
    let resp = http().post(url).json(&body(req, limit)).send().await.map_err(network_error)?;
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

    #[test]
    fn show_reads_the_limit_and_shape() {
        let v = json!({"model_info": {
            "general.architecture": "llama", "llama.context_length": 131072, "llama.block_count": 32,
            "llama.attention.head_count": 32, "llama.attention.head_count_kv": 8, "llama.embedding_length": 4096
        }});
        let s = parse_show(&v);
        assert_eq!(s.limit, Some(131_072));
        assert_eq!(s.shape, Some(super::super::tuning::ModelShape { layers: 32, kv_heads: 8, key_dim: 128, value_dim: 128 }));
        // Per-layer KV heads and explicit key/value lengths.
        let g = parse_show(&json!({"model_info": {"general.architecture": "gemma3", "gemma3.context_length": 32768, "gemma3.block_count": 26,
            "gemma3.attention.head_count": 4, "gemma3.attention.head_count_kv": [1, 1, 2], "gemma3.attention.key_length": 256, "gemma3.attention.value_length": 256}}));
        assert_eq!(g.limit, Some(32_768));
        assert_eq!(g.shape.unwrap().kv_heads, 2);
    }

    #[test]
    fn show_without_a_stated_limit() {
        let s = parse_show(&json!({"model_info": {"general.architecture": "mystery"}}));
        assert_eq!(s, ShowInfo::default());
        assert_eq!(parse_show(&json!({"license": "x"})), ShowInfo::default());
        let req = ChatRequest { model: "m".into(), system: None, messages: vec![], max_tokens: 0, session: None, thinking: String::new() };
        let b = body(&req, None);
        assert!(b["options"]["num_ctx"].as_u64().unwrap() >= 2_048);
    }

    /// Reads one HTTP request (headers and body) from a fake server's socket.
    async fn read_request(socket: &mut tokio::net::TcpStream) -> (String, Value) {
        use tokio::io::AsyncReadExt;
        let mut buf = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let n = socket.read(&mut chunk).await.unwrap();
            buf.extend_from_slice(&chunk[..n]);
            let text = String::from_utf8_lossy(&buf).to_string();
            if let Some(end) = text.find("\r\n\r\n") {
                let len = text[..end].lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
                if buf.len() >= end + 4 + len {
                    let head = text[..end].lines().next().unwrap_or("").to_string();
                    return (head, serde_json::from_slice(&buf[end + 4..end + 4 + len]).unwrap_or(Value::Null));
                }
            }
            if n == 0 {
                panic!("connection closed early");
            }
        }
    }

    async fn reply(socket: &mut tokio::net::TcpStream, body: &str) {
        use tokio::io::AsyncWriteExt;
        let r = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        socket.write_all(r.as_bytes()).await.unwrap();
        socket.shutdown().await.ok();
    }

    /// Fake Ollama: answers /api/show with `limit`, captures the /api/chat body.
    async fn chat_with_fake(model: &str, limit: Option<u64>) -> Value {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let show = match limit {
            Some(l) => json!({"model_info": {"general.architecture": "llama", "llama.context_length": l}}),
            None => json!({"model_info": {"general.architecture": "llama"}}),
        };
        let server = tokio::spawn(async move {
            let mut chat = Value::Null;
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let (head, body) = read_request(&mut socket).await;
                if head.starts_with("POST /api/show") {
                    reply(&mut socket, &show.to_string()).await;
                } else {
                    assert!(head.starts_with("POST /api/chat"), "{head}");
                    chat = body;
                    reply(&mut socket, "{\"message\":{\"content\":\"hi\"},\"done\":false}\n{\"message\":{\"content\":\"\"},\"done\":true,\"done_reason\":\"stop\"}\n").await;
                }
            }
            chat
        });
        let req = ChatRequest { model: model.into(), system: None, messages: vec![], max_tokens: 0, session: None, thinking: String::new() };
        let mut text = String::new();
        let mut sink = |d: &str| text.push_str(d);
        let o = stream_chat(&format!("http://{addr}"), &req, &AtomicBool::new(false), &mut sink).await.unwrap();
        assert_eq!((o.finish, text.as_str()), (Finish::Complete, "hi"));
        server.await.unwrap()
    }

    #[test]
    fn chosen_context_appears_in_the_request() {
        // N179 Done when: the chosen number is the num_ctx Ollama receives.
        let _g = super::super::tuning::TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        super::super::tuning::ollama_ctx_set_for_test(32_768);
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(chosen_context_requests());
        super::super::tuning::ollama_ctx_set_for_test(0);
    }

    async fn chosen_context_requests() {
        let big = chat_with_fake("fake-big:8b", Some(131_072)).await;
        assert_eq!(big["options"]["num_ctx"], 32_768);
        assert_eq!(cached_limit("fake-big:8b"), Some(131_072));
        // Limit smaller than the setting: the model's own limit is sent.
        let small = chat_with_fake("fake-small:1b", Some(8_192)).await;
        assert_eq!(small["options"]["num_ctx"], 8_192);
        // Model without a stated limit: the choice is sent as is.
        let none = chat_with_fake("fake-nolimit:3b", None).await;
        assert_eq!(none["options"]["num_ctx"], 32_768);
    }
}
