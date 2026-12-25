//! OpenAI-compatible Chat Completions API (OpenAI, LM Studio, OpenRouter,
//! Gemini, Mistral, DeepSeek): GET {base}/models, POST {base}/chat/completions
//! with `stream: true` (SSE, terminated by `data: [DONE]`).

use std::sync::atomic::AtomicBool;

use serde_json::{json, Value};

use super::*;

fn auth(rb: reqwest::RequestBuilder, key: Option<&str>) -> reqwest::RequestBuilder {
    match key {
        Some(k) if !k.is_empty() => rb.bearer_auth(k),
        _ => rb,
    }
}

pub async fn list_models(base: &str, key: Option<&str>, default_ctx: u64) -> Result<Vec<ModelInfo>, ProviderError> {
    let url = format!("{}/models", base.trim_end_matches('/'));
    let resp = auth(http().get(url), key).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    let v: Value = resp.json().await.map_err(network_error)?;
    let mut out: Vec<ModelInfo> = v
        .get("data")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|m| m.get("id").and_then(Value::as_str).map(|id| (m, id)))
                .map(|(m, id)| {
                    let id = id.trim_start_matches("models/"); // Gemini prefixes ids
                    ModelInfo { id: id.into(), label: id.into(), context_tokens: Some(reported_context(m).unwrap_or(default_ctx)), cloud: false }
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

/// 5.13: the context window a server reports for a model, under the names in use: vLLM's `max_model_len`,
/// OpenRouter's `context_length`, Strata's `max_context_length` and llama.cpp's `meta.n_ctx`.
/// llama.cpp's `meta.n_ctx_train` is the most the model was trained for, not what is loaded, so it is ignored.
pub fn reported_context(m: &Value) -> Option<u64> {
    ["/max_model_len", "/context_length", "/max_context_length", "/meta/n_ctx"]
        .iter()
        .find_map(|p| m.pointer(p).and_then(Value::as_u64))
        .filter(|n| *n >= 512)
}

pub fn body(provider_id: &str, req: &ChatRequest) -> Value {
    let mut messages = Vec::new();
    if let Some(s) = &req.system {
        messages.push(json!({"role": "system", "content": s}));
    }
    for m in &req.messages {
        let role = if m.role == Role::User { "user" } else { "assistant" };
        if m.images.is_empty() {
            messages.push(json!({"role": role, "content": m.text}));
        } else {
            let mut parts = vec![json!({"type": "text", "text": m.text})];
            for i in &m.images {
                parts.push(json!({"type": "image_url", "image_url": {"url": format!("data:{};base64,{}", i.media_type, i.base64)}}));
            }
            messages.push(json!({"role": role, "content": parts}));
        }
    }
    let mut b = json!({
        "model": req.model,
        "messages": messages,
        "stream": true,
    });
    // OpenAI reports usage on streams only when asked; other servers may reject unknown fields.
    if provider_id == "openai" || provider_id == "openrouter" {
        b["stream_options"] = json!({"include_usage": true});
        // 5.8 (N55): reasoning effort, only for OpenAI reasoning models (others reject the field).
        let reasoning = req.model.starts_with('o') || req.model.starts_with("gpt-5");
        if provider_id == "openai" && reasoning && !req.thinking.is_empty() {
            b["reasoning_effort"] = json!(if req.thinking == "off" { "minimal" } else { req.thinking.as_str() });
        }
        if req.max_tokens > 0 {
            b["max_completion_tokens"] = json!(req.max_tokens);
        }
    } else if matches!(provider_id, "groq" | "xai" | "gemini" | "deepseek") {
        // 5.9: these report usage on streams when asked (5.12, CHAT-14: Gemini and DeepSeek too;
        // Mistral sends usage in its last chunk without being asked).
        b["stream_options"] = json!({"include_usage": true});
        if req.max_tokens > 0 {
            b["max_tokens"] = json!(req.max_tokens);
        }
    } else if super::is_local_compat(provider_id) {
        // 4.7.0: Speed control for local servers (LM Studio; 5.9: llama.cpp, Jan, GPT4All, others).
        super::tuning::apply_openai_local(&mut b, req.max_tokens);
        // 5.13: real token counts and the chat's Thinking control for llama.cpp and Strata servers.
        if matches!(provider_id, "llamacpp" | "local-openai") {
            b["stream_options"] = json!({"include_usage": true});
            match req.thinking.as_str() {
                // 5.15 (N191): no level picked in the chat: Improve's live setting (thinking off when it proved better).
                "" if crate::improve::settings::chat_thinking_off(provider_id) => b["chat_template_kwargs"] = json!({"enable_thinking": false}),
                "" => {}
                "off" => b["chat_template_kwargs"] = json!({"enable_thinking": false}),
                level => b["reasoning_effort"] = json!(level),
            }
        } else if provider_id == "lmstudio" && req.thinking == "off" {
            // LM Studio's control for thinking models: without it they can spend every token thinking.
            b["reasoning_effort"] = json!("none");
        }
    } else if req.max_tokens > 0 {
        b["max_tokens"] = json!(req.max_tokens);
    }
    b
}

#[derive(Default)]
pub struct StreamState {
    pub finish: Option<Finish>,
    pub usage: Usage,
}

/// Applies one SSE line. Returns true on `[DONE]`.
pub fn apply_line(line: &str, st: &mut StreamState, on_delta: &mut (dyn FnMut(&str) + Send)) -> Result<bool, ProviderError> {
    let Some(data) = lines::sse_data(line) else { return Ok(false) };
    if data.trim() == "[DONE]" {
        return Ok(true);
    }
    let v: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return Ok(false), // keep-alive comments and partial vendor lines
    };
    if let Some(msg) = v.pointer("/error/message").and_then(Value::as_str) {
        return Err(ProviderError::Invalid(msg.to_string()));
    }
    if let Some(choice) = v.pointer("/choices/0") {
        // 5.13: local servers stream thinking as `reasoning_content` (some as `reasoning`).
        if let Some(t) = ["/delta/reasoning_content", "/delta/reasoning"].iter().find_map(|p| choice.pointer(p).and_then(Value::as_str))
            && !t.is_empty()
        {
            on_delta(&super::reasoning(t));
        }
        if let Some(t) = choice.pointer("/delta/content").and_then(Value::as_str)
            && !t.is_empty()
        {
            on_delta(t);
        }
        match choice.get("finish_reason").and_then(Value::as_str) {
            Some("length") => st.finish = Some(Finish::Length),
            Some("content_filter") => st.finish = Some(Finish::Refusal),
            Some(_) => st.finish = Some(Finish::Complete),
            None => {}
        }
    }
    if let Some(u) = v.get("usage").filter(|u| !u.is_null()) {
        st.usage.input_tokens = u.get("prompt_tokens").and_then(Value::as_u64).or(st.usage.input_tokens);
        st.usage.output_tokens = u.get("completion_tokens").and_then(Value::as_u64).or(st.usage.output_tokens);
    }
    Ok(false)
}

pub async fn stream_chat(
    provider_id: &str,
    base: &str,
    key: Option<&str>,
    req: &ChatRequest,
    cancel: &AtomicBool,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, ProviderError> {
    let url = format!("{}/chat/completions", base.trim_end_matches('/'));
    let resp = auth(http().post(url), key).json(&body(provider_id, req)).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(error_from_response(resp).await);
    }
    crate::notify::observe_rate_headers(provider_id, resp.headers());
    let mut st = StreamState::default();
    let finished = read_lines(resp, cancel, |line| apply_line(line, &mut st, on_delta)).await?;
    if !finished {
        return Ok(Outcome { finish: Finish::Cancelled, usage: st.usage });
    }
    Ok(Outcome { finish: st.finish.unwrap_or(Finish::Complete), usage: st.usage })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sse_stream_with_usage() {
        let mut text = String::new();
        let mut sink = |d: &str| text.push_str(d);
        let mut st = StreamState::default();
        for l in [
            r#"data: {"choices":[{"delta":{"role":"assistant","content":""}}]}"#,
            r#"data: {"choices":[{"delta":{"content":"Hi"}}]}"#,
            "",
            r#"data: {"choices":[{"delta":{"content":" there"},"finish_reason":"stop"}]}"#,
            r#"data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":2}}"#,
        ] {
            assert!(!apply_line(l, &mut st, &mut sink).unwrap());
        }
        assert!(apply_line("data: [DONE]", &mut st, &mut sink).unwrap());
        assert_eq!(text, "Hi there");
        assert_eq!(st.finish, Some(Finish::Complete));
        assert_eq!(st.usage.input_tokens, Some(9));
        assert_eq!(st.usage.output_tokens, Some(2));
    }

    #[test]
    fn context_comes_from_the_server() {
        assert_eq!(reported_context(&json!({"id":"m","max_model_len":131072})), Some(131_072));
        assert_eq!(reported_context(&json!({"id":"m","meta":{"n_ctx":65536,"n_ctx_train":262144}})), Some(65_536));
        assert_eq!(reported_context(&json!({"id":"m","meta":{"n_ctx_train":262144}})), None, "the trained size isn't what is loaded");
        assert_eq!(reported_context(&json!({"id":"m","context_length":0})), None);
    }

    #[test]
    fn local_thinking_is_shown_apart_from_the_answer() {
        let mut got = Vec::new();
        let mut st = StreamState::default();
        for l in [
            r#"data: {"choices":[{"delta":{"reasoning_content":"Let me check."}}]}"#,
            r#"data: {"choices":[{"delta":{"content":"Four."},"finish_reason":"stop"}]}"#,
        ] {
            apply_line(l, &mut st, &mut |d: &str| got.push(d.to_string())).unwrap();
        }
        assert_eq!(split_reasoning(&got[0]), (true, "Let me check."));
        assert_eq!(split_reasoning(&got[1]), (false, "Four."));
    }

    #[test]
    fn local_requests_carry_the_thinking_control() {
        let mut req = ChatRequest { model: "m".into(), system: None, messages: vec![], max_tokens: 0, session: None, thinking: "off".into() };
        assert_eq!(body("llamacpp", &req)["chat_template_kwargs"]["enable_thinking"], false);
        // LM Studio (Qwen 3.5 and other thinking models) turns thinking off with reasoning_effort "none".
        assert_eq!(body("lmstudio", &req)["reasoning_effort"], "none");
        req.thinking = "low".into();
        assert_eq!(body("llamacpp", &req)["reasoning_effort"], "low");
        assert!(body("lmstudio", &req).get("reasoning_effort").is_none(), "LM Studio otherwise keeps the plain request");
        req.thinking = String::new();
        assert!(body("llamacpp", &req).get("reasoning_effort").is_none());
    }

    /// End-to-end over a real socket: a fake OpenAI-compatible server streams SSE.
    #[tokio::test(flavor = "current_thread")]
    async fn streams_from_local_http_server() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 8192];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = concat!(
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\" world\"},\"finish_reason\":\"length\"}]}\n\n",
                "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":2}}\n\n",
                "data: [DONE]\n\n"
            );
            let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}");
            sock.write_all(resp.as_bytes()).await.unwrap();
            sock.shutdown().await.unwrap();
        });
        let req = ChatRequest {
            model: "local-model".into(),
            system: None,
            messages: vec![ChatMessage { role: Role::User, text: "hi".into(), images: vec![] }],
            max_tokens: 0, session: None, thinking: String::new()
        };
        let cancel = AtomicBool::new(false);
        let mut text = String::new();
        let mut sink = |d: &str| text.push_str(d);
        let out = stream_chat("lmstudio", &format!("http://{addr}/v1"), None, &req, &cancel, &mut sink).await.unwrap();
        assert_eq!(text, "Hello world");
        assert_eq!(out.finish, Finish::Length);
        assert_eq!(out.usage.output_tokens, Some(2));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn http_errors_are_classified() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 8192];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"{"error":{"message":"slow down"}}"#;
            let resp = format!("HTTP/1.1 429 Too Many Requests\r\nRetry-After: 7\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            sock.write_all(resp.as_bytes()).await.unwrap();
        });
        let req = ChatRequest { model: "m".into(), system: None, messages: vec![ChatMessage { role: Role::User, text: "hi".into(), images: vec![] }], max_tokens: 0 , session: None, thinking: String::new() };
        let cancel = AtomicBool::new(false);
        let mut sink = |_: &str| {};
        match stream_chat("openai", &format!("http://{addr}/v1"), Some("sk-test"), &req, &cancel, &mut sink).await {
            Err(ProviderError::RateLimited { retry_after_secs, message }) => {
                assert_eq!(retry_after_secs, Some(7));
                assert!(message.contains("slow down"));
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn body_includes_images_and_system() {
        let req = ChatRequest {
            model: "gpt-x".into(),
            system: Some("sys".into()),
            messages: vec![ChatMessage { role: Role::User, text: "look".into(), images: vec![ImagePart { media_type: "image/png".into(), base64: "AAA".into() }] }],
            max_tokens: 100,
            session: None,
            thinking: String::new(),
        };
        let b = body("lmstudio", &req);
        assert_eq!(b["messages"][0]["role"], "system");
        assert_eq!(b["messages"][1]["content"][1]["image_url"]["url"], "data:image/png;base64,AAA");
        assert_eq!(b["max_tokens"], 100);
        assert!(b.get("stream_options").is_none());
        assert!(body("openai", &req).get("stream_options").is_some());
        // 5.12 (CHAT-14): Gemini and DeepSeek report stream usage too, so their prices apply.
        assert!(body("gemini", &req).get("stream_options").is_some() && body("deepseek", &req).get("stream_options").is_some());
    }
}
