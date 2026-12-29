//! Provider adapters (release 4.1). Each adapter implements list_models,
//! health (via list_models) and stream_chat, and normalizes output into
//! text deltas + a final `Outcome` (handbook step 4.03).

pub mod tuning;
pub mod anthropic;
pub mod cli;
pub mod lines;
pub mod ollama;
pub mod openai;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;

use serde::Serialize;

/// How Omnex talks to a provider.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Api {
    /// Test builds only: the offline stand-in AI the unit tests use. The shipped app has no Mock AI.
    #[cfg(test)]
    Mock,
    Ollama,
    OpenAiCompat,
    Anthropic,
    /// Official Claude Code CLI with the user's subscription (4.4.1).
    CliClaude,
    /// Official OpenAI Codex CLI with the user's ChatGPT plan (4.4.1).
    CliCodex,
    /// 5.9: Google's Gemini CLI with the user's Google account.
    CliGemini,
}

/// Where data goes. Cloud requests are subject to the offline switch,
/// privacy firewall and spending limits.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Test builds only (see `Api::Mock`).
    #[cfg(test)]
    Mock,
    Local,
    Cloud,
}

pub struct ProviderDef {
    pub id: &'static str,
    pub label: &'static str,
    pub api: Api,
    pub kind: Kind,
    pub default_endpoint: &'static str,
    pub needs_key: bool,
    pub default_context: u64,
}

pub const PROVIDERS: &[ProviderDef] = &[
    // Test builds only: a stand-in AI for unit tests. Release builds have no Mock AI at all (removed 2026-12-28).
    #[cfg(test)]
    ProviderDef { id: "mock", label: "Test AI", api: Api::Mock, kind: Kind::Mock, default_endpoint: "", needs_key: false, default_context: 32_000 },
    ProviderDef { id: "ollama", label: "Ollama", api: Api::Ollama, kind: Kind::Local, default_endpoint: "http://localhost:11434", needs_key: false, default_context: 8_192 },
    ProviderDef { id: "lmstudio", label: "LM Studio", api: Api::OpenAiCompat, kind: Kind::Local, default_endpoint: "http://localhost:1234/v1", needs_key: false, default_context: 8_192 },
    ProviderDef { id: "claude-cli", label: "Claude (your subscription)", api: Api::CliClaude, kind: Kind::Cloud, default_endpoint: "", needs_key: false, default_context: 200_000 },
    ProviderDef { id: "codex-cli", label: "ChatGPT (your subscription)", api: Api::CliCodex, kind: Kind::Cloud, default_endpoint: "", needs_key: false, default_context: 128_000 },
    ProviderDef { id: "gemini-cli", label: "Gemini (your Google account)", api: Api::CliGemini, kind: Kind::Cloud, default_endpoint: "", needs_key: false, default_context: 1_000_000 },
    ProviderDef { id: "anthropic", label: "Claude (Anthropic API)", api: Api::Anthropic, kind: Kind::Cloud, default_endpoint: "https://api.anthropic.com", needs_key: true, default_context: 200_000 },
    ProviderDef { id: "openai", label: "ChatGPT (OpenAI API)", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://api.openai.com/v1", needs_key: true, default_context: 128_000 },
    ProviderDef { id: "gemini", label: "Gemini", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://generativelanguage.googleapis.com/v1beta/openai", needs_key: true, default_context: 128_000 },
    ProviderDef { id: "openrouter", label: "OpenRouter", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://openrouter.ai/api/v1", needs_key: true, default_context: 128_000 },
    ProviderDef { id: "mistral", label: "Mistral", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://api.mistral.ai/v1", needs_key: true, default_context: 32_000 },
    ProviderDef { id: "deepseek", label: "DeepSeek", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://api.deepseek.com/v1", needs_key: true, default_context: 64_000 },
    // 5.9: more cloud APIs and local servers (all OpenAI-compatible).
    ProviderDef { id: "groq", label: "Groq", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://api.groq.com/openai/v1", needs_key: true, default_context: 128_000 },
    ProviderDef { id: "xai", label: "Grok (xAI API)", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "https://api.x.ai/v1", needs_key: true, default_context: 256_000 },
    ProviderDef { id: "llamacpp", label: "llama.cpp server", api: Api::OpenAiCompat, kind: Kind::Local, default_endpoint: "http://localhost:8080/v1", needs_key: false, default_context: 8_192 },
    ProviderDef { id: "jan", label: "Jan", api: Api::OpenAiCompat, kind: Kind::Local, default_endpoint: "http://localhost:1337/v1", needs_key: false, default_context: 8_192 },
    ProviderDef { id: "gpt4all", label: "GPT4All", api: Api::OpenAiCompat, kind: Kind::Local, default_endpoint: "http://localhost:4891/v1", needs_key: false, default_context: 4_096 },
    ProviderDef { id: "local-openai", label: "Other local server (OpenAI-compatible)", api: Api::OpenAiCompat, kind: Kind::Local, default_endpoint: "http://localhost:8000/v1", needs_key: false, default_context: 8_192 },
    // 4.10: OmniRoute gateway (github.com/diegosouzapw/OmniRoute) running on this PC.
    // Cloud kind: it forwards prompts to internet providers, so the firewall and offline switch apply.
    ProviderDef { id: "omniroute", label: "OmniRoute (AI gateway)", api: Api::OpenAiCompat, kind: Kind::Cloud, default_endpoint: "http://localhost:20128/v1", needs_key: false, default_context: 128_000 },
];

/// 5.9: local servers that speak the OpenAI API (LM Studio, llama.cpp, Jan, GPT4All, vLLM...).
pub fn is_local_compat(id: &str) -> bool {
    PROVIDERS.iter().any(|p| p.id == id && p.kind == Kind::Local && p.api == Api::OpenAiCompat)
}

/// Subscription-bridge providers use the user's plan limits, not per-request billing.
pub fn is_subscription(d: &ProviderDef) -> bool {
    matches!(d.api, Api::CliClaude | Api::CliCodex | Api::CliGemini)
}

/// 5.5: providers switched off for now (owner's request, 2026-11-29). A disabled
/// provider is unknown everywhere: not listed, not routable, no chats, no
/// server controls. Remove it from this list to bring it back.
pub const DISABLED: &[&str] = &["omniroute"];

pub fn enabled(id: &str) -> bool {
    !DISABLED.contains(&id)
}

/// Enabled providers.
pub fn active() -> impl Iterator<Item = &'static ProviderDef> {
    PROVIDERS.iter().filter(|p| enabled(p.id))
}

pub fn def(id: &str) -> Option<&'static ProviderDef> {
    active().find(|p| p.id == id)
}

/// Smart pick's model key (src/lib/smartPickKey.ts). The window picks the model per message.
pub const SMART_PICK_PROVIDER: &str = "smart";

/// A call that reaches Rust still naming Smart pick (a text tool in a chat not sent yet, other one-shot helpers)
/// runs on the user's local model from Argus → Mind: the "Local model" for hard work, else the "Quick model".
/// Any other provider and model pass through unchanged.
pub fn resolve_smart(provider_id: &str, model: &str, setting: impl Fn(&str) -> Option<String>, hard: bool) -> (String, String) {
    if provider_id != SMART_PICK_PROVIDER {
        return (provider_id.to_string(), model.to_string());
    }
    let (key, default) = if hard { ("argus.mind.localModel", "ollama::qwen4:35b-a3b") } else { ("argus.mind.quickModel", "ollama::qwen3:4b") };
    let saved = setting(key).unwrap_or_default();
    let usable = |k: &str| {
        k.split_once("::")
            .filter(|(p, m)| !p.trim().is_empty() && !m.trim().is_empty() && *p != SMART_PICK_PROVIDER && !is_removed(p))
            .map(|(p, m)| (p.trim().to_string(), m.trim().to_string()))
    };
    usable(&saved).or_else(|| usable(default)).expect("default model key")
}

/// Provider ids that older versions saved and this one no longer has (the Mock AI, removed 2026-12-28).
/// Saved chats, defaults and settings that name one fall back to Smart pick or the local model settings.
pub const REMOVED: &[&str] = &["mock"];

/// True for a "provider::model" key or provider id that names a removed provider.
pub fn is_removed(key_or_id: &str) -> bool {
    let id = key_or_id.split_once("::").map_or(key_or_id, |(p, _)| p).trim();
    REMOVED.contains(&id)
}

/// Why `def(id)` found nothing: a removed provider gets a clear message instead of "Unknown provider."
pub fn unknown_message(id: &str) -> String {
    if is_removed(id) {
        "The Mock AI was removed. Pick a local model (Smart pick chooses one for you).".into()
    } else {
        "Unknown provider.".into()
    }
}

/// True when `endpoint` points at this computer.
pub fn is_loopback(endpoint: &str) -> bool {
    reqwest::Url::parse(endpoint)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.trim_matches(['[', ']']).to_ascii_lowercase()))
        .map(|h| h == "localhost" || h == "127.0.0.1" || h == "::1" || h.ends_with(".localhost"))
        .unwrap_or(false)
}

/// A "local" provider configured with a remote endpoint, or a local server
/// offering a cloud-hosted model (Ollama `:cloud` / `-cloud` names), is cloud.
pub fn effective_kind(d: &ProviderDef, endpoint: &str, model: &str) -> Kind {
    match d.kind {
        Kind::Local if !is_loopback(endpoint) => Kind::Cloud,
        Kind::Local if is_cloud_model_name(model) => Kind::Cloud,
        k => k,
    }
}

pub fn is_cloud_model_name(model: &str) -> bool {
    let m = model.to_ascii_lowercase();
    m.ends_with(":cloud") || m.ends_with("-cloud") || m.contains(":cloud-") || m.contains("-cloud:")
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
    pub context_tokens: Option<u64>,
    /// Set when a local server offers a cloud-hosted model.
    pub cloud: bool,
}

#[derive(Clone, Debug)]
pub struct ImagePart {
    pub media_type: String,
    pub base64: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    User,
    Assistant,
}

#[derive(Clone, Debug)]
pub struct ChatMessage {
    pub role: Role,
    pub text: String,
    pub images: Vec<ImagePart>,
}

#[derive(Clone, Debug)]
pub struct ChatRequest {
    pub model: String,
    pub system: Option<String>,
    pub messages: Vec<ChatMessage>,
    pub max_tokens: u32,
    /// Subscription bridge: Claude Code session to create or resume (4.5, N13).
    pub session: Option<CliSession>,
    /// 5.8 (N55): "", "off", "low", "medium" or "high" ("" = the model's default).
    pub thinking: String,
}

/// 5.8.4: reasoning text travels through the same delta callback as the answer, marked with
/// this first character, so every adapter keeps its simple `on_delta(&str)` signature.
pub const REASONING_MARK: char = '';

/// Marks a piece of reasoning for `on_delta`.
pub fn reasoning(text: &str) -> String {
    format!("{REASONING_MARK}{text}")
}

/// Splits a delta into (is_reasoning, text).
pub fn split_reasoning(delta: &str) -> (bool, &str) {
    match delta.strip_prefix(REASONING_MARK) {
        Some(t) => (true, t),
        None => (false, delta),
    }
}

/// 5.8 (N55): thinking budget in tokens for a level (Claude Code and the Anthropic API).
pub fn thinking_budget(level: &str) -> Option<u32> {
    match level {
        "low" => Some(4_000),
        "medium" => Some(12_000),
        "high" => Some(32_000),
        _ => None,
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct CliSession {
    pub id: String,
    /// true = continue an existing session (send only the new message).
    pub resume: bool,
}

#[derive(Clone, Copy, Default, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Finish {
    /// Model finished its answer.
    Complete,
    /// Output hit the length limit (partial answer).
    Length,
    /// Model declined (Claude `refusal`).
    Refusal,
    /// User or system cancelled.
    Cancelled,
}

#[derive(Clone, Debug)]
pub struct Outcome {
    pub finish: Finish,
    pub usage: Usage,
}

#[derive(Debug, Clone)]
pub enum ProviderError {
    /// Missing or rejected credentials.
    Auth(String),
    /// HTTP 429 or quota. `retry_after_secs` from the provider when given.
    RateLimited { message: String, retry_after_secs: Option<u64> },
    /// Network failures and 5xx: safe to retry later.
    Transient(String),
    /// The request itself is wrong (400/404): do not retry.
    Invalid(String),
}

impl ProviderError {
    pub fn message(&self) -> String {
        match self {
            ProviderError::Auth(m) => format!("Authentication failed: {m}"),
            ProviderError::RateLimited { message, retry_after_secs } => match retry_after_secs {
                Some(s) => format!("Rate limited (retry in {s}s): {message}"),
                None => format!("Rate limited: {message}"),
            },
            ProviderError::Transient(m) => format!("Temporary provider error: {m}"),
            ProviderError::Invalid(m) => format!("Request rejected: {m}"),
        }
    }
    #[allow(dead_code)] // used by the automation worker (4.4)
    pub fn is_retryable(&self) -> bool {
        matches!(self, ProviderError::RateLimited { .. } | ProviderError::Transient(_))
    }
}

pub fn http() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .user_agent(concat!("Omnex/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("HTTP client")
    })
}

/// Maps a non-success HTTP response to a classified error.
pub async fn error_from_response(resp: reqwest::Response) -> ProviderError {
    let status = resp.status();
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<f64>().ok())
        .map(|s| s.ceil() as u64);
    let body = resp.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .or_else(|| v.get("error"))
                .or_else(|| v.get("message"))
                .and_then(|m| m.as_str().map(str::to_string))
        })
        .unwrap_or_else(|| body.chars().take(300).collect());
    let msg = crate::security::redact(&format!("HTTP {}: {}", status.as_u16(), detail));
    match status.as_u16() {
        401 | 403 => ProviderError::Auth(msg),
        429 => ProviderError::RateLimited { message: msg, retry_after_secs: retry_after },
        408 | 409 | 425 | 500..=599 => ProviderError::Transient(msg),
        _ => ProviderError::Invalid(msg),
    }
}

pub fn network_error(e: reqwest::Error) -> ProviderError {
    ProviderError::Transient(crate::security::redact(&e.to_string()))
}

/// How long a reply may stay silent: cloud AIs, and servers on this computer.
const IDLE_LIMIT: Duration = Duration::from_secs(180);
const LOCAL_IDLE_LIMIT: Duration = Duration::from_secs(900);

/// Streams a response body line by line, honoring cancel and an idle timeout.
/// `on_line` returns Ok(true) to stop early (terminal event seen).
pub async fn read_lines(
    resp: reqwest::Response,
    cancel: &AtomicBool,
    mut on_line: impl FnMut(&str) -> Result<bool, ProviderError>,
) -> Result<bool, ProviderError> {
    use futures_util::StreamExt;
    // 5.13: a model on this computer can read a long prompt for minutes before its first word.
    let idle_limit = if is_loopback(resp.url().as_str()) { LOCAL_IDLE_LIMIT } else { IDLE_LIMIT };
    let mut stream = resp.bytes_stream();
    let mut buf = lines::LineBuffer::default();
    let mut idle = Duration::ZERO;
    const TICK: Duration = Duration::from_millis(200);
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Ok(false);
        }
        match tokio::time::timeout(TICK, stream.next()).await {
            Err(_) => {
                idle += TICK;
                if idle >= idle_limit {
                    return Err(ProviderError::Transient(format!("No data from the AI for {} minutes.", idle_limit.as_secs() / 60)));
                }
            }
            Ok(None) => {
                if let Some(rest) = buf.finish() {
                    on_line(&rest)?;
                }
                return Ok(true);
            }
            Ok(Some(Err(e))) => return Err(network_error(e)),
            Ok(Some(Ok(bytes))) => {
                idle = Duration::ZERO;
                for line in buf.push(&bytes) {
                    if on_line(&line)? {
                        return Ok(true);
                    }
                }
            }
        }
    }
}

pub async fn list_models(d: &ProviderDef, endpoint: &str, key: Option<&str>) -> Result<Vec<ModelInfo>, ProviderError> {
    match d.api {
        #[cfg(test)]
        Api::Mock => Ok(mock_models()),
        Api::Ollama => ollama::list_models(endpoint).await,
        Api::OpenAiCompat => openai::list_models(endpoint, key, d.default_context).await,
        Api::Anthropic => anthropic::list_models(endpoint, key.unwrap_or_default()).await,
        Api::CliClaude | Api::CliCodex | Api::CliGemini => Ok(cli::models(cli::Tool::of(d.api).expect("cli tool"))),
    }
}

pub async fn stream_chat(
    d: &ProviderDef,
    endpoint: &str,
    key: Option<&str>,
    req: &ChatRequest,
    cancel: &AtomicBool,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, ProviderError> {
    match d.api {
        #[cfg(test)]
        Api::Mock => Err(ProviderError::Invalid("the test AI does not answer".into())),
        Api::Ollama => ollama::stream_chat(endpoint, req, cancel, on_delta).await,
        Api::OpenAiCompat => openai::stream_chat(d.id, endpoint, key, req, cancel, on_delta).await,
        Api::Anthropic => anthropic::stream_chat(endpoint, key.unwrap_or_default(), req, cancel, on_delta).await,
        Api::CliClaude | Api::CliCodex | Api::CliGemini => cli::stream_chat(cli::Tool::of(d.api).expect("cli tool"), endpoint, req, cancel, on_delta).await,
    }
}

/// Test builds only: the models of the test AI.
#[cfg(test)]
pub fn mock_models() -> Vec<ModelInfo> {
    let m = |id: &str, label: &str| ModelInfo { id: id.into(), label: label.into(), context_tokens: Some(32_000), cloud: false };
    vec![
        m("mock-claude-style", "Mock · Claude-style"),
        m("mock-chatgpt-style", "Mock · ChatGPT-style"),
        m("mock-slow", "Mock · Slow stream"),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removed_mock_ai_is_named_in_the_error() {
        assert!(is_removed("mock"));
        assert!(is_removed("mock::mock-claude-style"));
        assert!(!is_removed("ollama::qwen3:4b"));
        assert!(!is_removed("smart::local"));
        assert!(unknown_message("mock").contains("Mock AI was removed"));
        assert_eq!(unknown_message("nope"), "Unknown provider.");
        // The test AI keeps its own label: nothing calls it "Mock AI" in a list.
        assert!(PROVIDERS.iter().all(|p| !p.label.contains("Mock")));
    }

    #[test]
    fn smart_pick_resolves_to_the_local_mind_models() {
        let none = |_: &str| None;
        assert_eq!(resolve_smart("smart", "local", none, false), ("ollama".into(), "qwen3:4b".into()));
        assert_eq!(resolve_smart("smart", "local", none, true), ("ollama".into(), "qwen4:35b-a3b".into()));
        let saved = |k: &str| match k {
            "argus.mind.quickModel" => Some("lmstudio::qwen3-1.7b".to_string()),
            "argus.mind.localModel" => Some("mock::mock-slow".to_string()),
            _ => None,
        };
        assert_eq!(resolve_smart("smart", "local", saved, false), ("lmstudio".into(), "qwen3-1.7b".into()));
        // A saved Mock AI (removed) is never used: the default local model answers instead.
        assert_eq!(resolve_smart("smart", "local", saved, true), ("ollama".into(), "qwen4:35b-a3b".into()));
        // Real models pass through untouched.
        assert_eq!(resolve_smart("ollama", "llama3.2", saved, true), ("ollama".into(), "llama3.2".into()));
    }

    #[test]
    fn loopback_detection() {
        assert!(is_loopback("http://localhost:11434"));
        assert!(is_loopback("http://127.0.0.1:1234/v1"));
        assert!(is_loopback("http://[::1]:1234"));
        assert!(!is_loopback("http://192.168.1.5:11434"));
        assert!(!is_loopback("https://api.openai.com/v1"));
    }

    #[test]
    fn local_server_cloud_models_are_cloud() {
        let o = def("ollama").unwrap();
        assert_eq!(effective_kind(o, "http://localhost:11434", "llama3.2"), Kind::Local);
        assert_eq!(effective_kind(o, "http://localhost:11434", "gpt-oss:120b-cloud"), Kind::Cloud);
        assert_eq!(effective_kind(o, "http://10.0.0.2:11434", "llama3.2"), Kind::Cloud);
    }
}
