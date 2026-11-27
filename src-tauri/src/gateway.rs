//! Provider gateway. Every chat request passes through here so permission,
//! budget and offline checks have one choke point. Release 4.0 ships only the
//! mock adapter (no network); real adapters arrive in 4.1.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// Normalized stream events (handbook step 4.03). Every adapter emits these.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "event", content = "data")]
pub enum ChatEvent {
    Started { stream_id: String, message_id: String },
    Delta { text: String },
    Finished { status: String, error: Option<String> },
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub id: String,
    pub label: String,
    pub kind: String, // "mock" | "local" | "cloud"
    pub available: bool,
    pub note: String,
    pub models: Vec<ModelInfo>,
}

pub fn providers() -> Vec<ProviderInfo> {
    let m = |id: &str, label: &str| ModelInfo { id: id.into(), label: label.into() };
    let planned = |id: &str, label: &str, kind: &str, release: &str| ProviderInfo {
        id: id.into(),
        label: label.into(),
        kind: kind.into(),
        available: false,
        note: format!("Adapter planned for release {release}"),
        models: vec![],
    };
    vec![
        ProviderInfo {
            id: "mock".into(),
            label: "Mock AI (offline test)".into(),
            kind: "mock".into(),
            available: true,
            note: "Fake streaming adapter. Sends nothing over the network.".into(),
            models: vec![
                m("mock-claude-style", "Mock · Claude-style"),
                m("mock-chatgpt-style", "Mock · ChatGPT-style"),
                m("mock-slow", "Mock · Slow stream"),
            ],
        },
        planned("anthropic", "Claude (Anthropic API)", "cloud", "4.1"),
        planned("openai", "ChatGPT (OpenAI API)", "cloud", "4.1"),
        planned("ollama", "Ollama", "local", "4.1"),
        planned("lmstudio", "LM Studio", "local", "4.1"),
    ]
}

pub fn validate_model(provider_id: &str, model: &str) -> AppResult<()> {
    let p = providers()
        .into_iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    if !p.available {
        return Err(AppError::Invalid(format!("{} is not connected yet. {}", p.label, p.note)));
    }
    if !p.models.iter().any(|m| m.id == model) {
        return Err(AppError::Invalid("Unknown model for this provider.".into()));
    }
    Ok(())
}

/// Active streams, keyed by stream ID, holding a cancel flag.
#[derive(Default)]
pub struct Streams(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Streams {
    fn register(&self, id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(id.into(), flag.clone());
        flag
    }
    fn remove(&self, id: &str) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }
    pub fn cancel(&self, id: &str) -> bool {
        match self.0.lock().unwrap_or_else(|e| e.into_inner()).get(id) {
            Some(f) => {
                f.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }
    pub fn active(&self) -> usize {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).len()
    }
}

fn mock_reply(model: &str, prompt: &str) -> String {
    let persona = match model {
        "mock-claude-style" => "Claude-style mock",
        "mock-chatgpt-style" => "ChatGPT-style mock",
        _ => "slow mock",
    };
    let preview: String = prompt.chars().take(160).collect();
    format!(
        "This is the **{persona}** answering from the Omnex test adapter. \
         No data left your computer.\n\nYou wrote: \"{preview}\"\n\n\
         Real providers (Claude, ChatGPT, Ollama, LM Studio) connect in release 4.1. \
         Until then this adapter exercises streaming, stop, regenerate, persistence \
         and error handling. Type /error to simulate a provider failure."
    )
}

/// Streams a mock reply into `channel`, persisting the final message.
/// Runs on the async runtime; returns when the stream ends.
#[allow(clippy::too_many_arguments)]
pub async fn run_mock_stream(
    db: &Db,
    streams: &Streams,
    stream_id: String,
    message_id: String,
    model: String,
    prompt: String,
    force_error: bool,
    channel: Channel<ChatEvent>,
) {
    let cancel = streams.register(&stream_id);
    let _ = channel.send(ChatEvent::Started { stream_id: stream_id.clone(), message_id: message_id.clone() });

    let reply = mock_reply(&model, &prompt);
    let delay = if model == "mock-slow" { 140 } else { 35 };
    let fail_at = if force_error || prompt.trim_start().starts_with("/error") {
        Some(reply.split_inclusive(' ').count() / 3)
    } else {
        None
    };

    let mut sent = String::new();
    let mut outcome: (&str, Option<String>) = ("complete", None);
    for (i, word) in reply.split_inclusive(' ').enumerate() {
        if cancel.load(Ordering::SeqCst) {
            outcome = ("cancelled", None);
            break;
        }
        if fail_at == Some(i) {
            outcome = ("error", Some("Simulated provider error (HTTP 503 from mock adapter).".into()));
            break;
        }
        tokio::time::sleep(Duration::from_millis(delay)).await;
        sent.push_str(word);
        // A closed window drops the channel; treat it as a cancel.
        if channel.send(ChatEvent::Delta { text: word.into() }).is_err() {
            outcome = ("cancelled", None);
            break;
        }
    }

    let _ = db.finish_message(&message_id, &sent, outcome.0, outcome.1.as_deref());
    let _ = db.audit("chat.stream", &format!("{model} {}", outcome.0));
    streams.remove(&stream_id);
    let _ = channel.send(ChatEvent::Finished { status: outcome.0.into(), error: outcome.1 });
}
