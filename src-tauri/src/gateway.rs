//! Provider gateway: the one path every chat request takes (handbook §16):
//! validate → offline switch → credentials → budget → privacy firewall →
//! context builder → adapter stream → persistence + usage.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::attachments::{self, Loaded};
use crate::error::{AppError, AppResult};
use crate::firewall::{self, Finding};
use crate::pricing::{self, BudgetStatus};
use crate::providers::{self, ChatMessage, ChatRequest, Finish, ImagePart, Kind, ModelInfo, Outcome, ProviderDef, ProviderError, Role, Usage};
use crate::security;
use crate::storage::{Db, Message};

pub const CONVERSATION_UPDATED: &str = "omnex://conversation-updated";

// ---------- stream events ----------

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageInfo {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
    /// 5.12: the tokens were estimated (the provider reported none for this answer).
    pub estimated: bool,
}

/// Normalized stream events (handbook step 4.03). Every adapter maps to these.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "event", content = "data")]
pub enum ChatEvent {
    Started { stream_id: String, message_id: String },
    Delta { text: String },
    /// 5.8.4: the AI's reasoning while it works (shown folded above the answer).
    Reasoning { text: String },
    Finished { status: String, error: Option<String>, usage: Option<UsageInfo> },
}

pub type Sink = Arc<dyn Fn(ChatEvent) + Send + Sync>;

/// One active stream: conversation ID, cancel flag, and whether it reaches the cloud.
type StreamEntry = (String, Arc<AtomicBool>, bool);

/// Active streams: stream ID → (conversation ID, cancel flag, cloud).
#[derive(Default)]
pub struct Streams(Mutex<HashMap<String, StreamEntry>>);

impl Streams {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, StreamEntry>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// A cloud stream (stopped by the offline switch).
    pub fn register(&self, id: &str, conversation_id: &str) -> Arc<AtomicBool> {
        self.register_kind(id, conversation_id, true)
    }
    /// 5.12 (CHAT-38): local streams keep running when offline mode is turned on.
    pub fn register_kind(&self, id: &str, conversation_id: &str, cloud: bool) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.lock().insert(id.into(), (conversation_id.into(), flag.clone(), cloud));
        flag
    }
    pub fn remove(&self, id: &str) {
        self.lock().remove(id);
    }
    pub fn cancel(&self, id: &str) -> bool {
        match self.lock().get(id) {
            Some((_, f, _)) => {
                f.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }
    #[allow(dead_code)] // kept for callers that must stop everything
    pub fn cancel_all(&self) -> usize {
        let g = self.lock();
        g.values().for_each(|(_, f, _)| f.store(true, Ordering::SeqCst));
        g.len()
    }
    /// Stops only the streams that reach the cloud (offline switch).
    pub fn cancel_cloud(&self) -> usize {
        let g = self.lock();
        g.values().filter(|(_, _, cloud)| *cloud).map(|(_, f, _)| f.store(true, Ordering::SeqCst)).count()
    }
    pub fn active(&self) -> usize {
        self.lock().len()
    }
    #[allow(dead_code)] // idle detection (4.4)
    pub fn active_in(&self, conversation_id: &str) -> bool {
        self.lock().values().any(|(c, _, _)| c == conversation_id)
    }
}

// ---------- provider config + model cache ----------

#[derive(Default)]
pub struct ModelCache(pub Mutex<HashMap<String, (Instant, Vec<ModelInfo>)>>);

/// How long a provider's model list is trusted.
pub const MODEL_CACHE_TTL: Duration = Duration::from_secs(600);

/// 5.12 (CHAT-31): each provider's availability from the last status check (Connections, pickers).
fn last_status() -> &'static Mutex<HashMap<String, bool>> {
    static S: std::sync::OnceLock<Mutex<HashMap<String, bool>>> = std::sync::OnceLock::new();
    S.get_or_init(Default::default)
}

/// Whether the last status check found this provider usable (None: not checked yet).
pub fn last_available(provider_id: &str) -> Option<bool> {
    last_status().lock().unwrap_or_else(|e| e.into_inner()).get(provider_id).copied()
}

pub fn endpoint(db: &Db, d: &ProviderDef) -> String {
    db.provider_endpoint(d.id).ok().flatten().filter(|e| !e.trim().is_empty()).unwrap_or_else(|| d.default_endpoint.to_string())
}

pub fn key_for(db: &Db, d: &ProviderDef) -> AppResult<Option<String>> {
    if let Some(secret) = crate::accounts::secret(d.id)? { return Ok(Some(secret)); }
    if d.id == "lmstudio" && providers::is_loopback(&endpoint(db,d)) { return Ok(crate::security::misc_entry("integration:lmstudio")?.get_password().ok()); }
    // OmniRoute: optional key (its API_KEY_SECRET), used only when saved.
    if d.id == "omniroute" { return security::read(d.id); }
    if !d.needs_key { return Ok(None); }
    security::read(d.id)
}

pub fn offline(db: &Db) -> bool {
    db.setting_get("offline.enabled").ok().flatten().as_deref() == Some("1")
}

pub fn firewall_on(db: &Db) -> bool {
    db.setting_get("privacy.firewall").ok().flatten().as_deref() != Some("0")
}

async fn models_for(app: &AppHandle, d: &'static ProviderDef, refresh: bool) -> Result<Vec<ModelInfo>, ProviderError> {
    let cache = app.state::<ModelCache>();
    if !refresh
        && let Some((at, m)) = cache.0.lock().unwrap_or_else(|e| e.into_inner()).get(d.id)
        && at.elapsed() < MODEL_CACHE_TTL
    {
        return Ok(m.clone());
    }
    let db = app.state::<Db>();
    let ep = endpoint(&db, d);
    let key = key_for(&db,d).map_err(|e| ProviderError::Auth(e.to_string()))?;
    if d.needs_key && key.is_none() {
        return Err(ProviderError::Auth("No API key saved.".into()));
    }
    let models = providers::list_models(d, &ep, key.as_deref()).await?;
    cache.0.lock().unwrap_or_else(|e| e.into_inner()).insert(d.id.into(), (Instant::now(), models.clone()));
    Ok(models)
}

pub fn cached_context(app: &AppHandle, d: &ProviderDef, model: &str) -> u64 {
    app.state::<ModelCache>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(d.id)
        .and_then(|(_, ms)| ms.iter().find(|m| m.id == model).and_then(|m| m.context_tokens))
        .unwrap_or(d.default_context)
}

fn max_output(d: &ProviderDef, model: &str) -> u32 {
    match d.api {
        providers::Api::Anthropic => anthropic_max_output(model),
        // 5.12 (CHAT-08): local servers take the answer length from the Speed preset (tuning.rs).
        _ => 0, // provider default
    }
}

/// 5.12 (CHAT-17): the output cap of a Claude model; unknown ids get a value every current model accepts.
fn anthropic_max_output(model: &str) -> u32 {
    let id = pricing::base_model_id(model);
    if id.starts_with("claude-3-7") {
        return 64_000;
    }
    if id.starts_with("claude-3-5") {
        return 8_192;
    }
    if id.starts_with("claude-3") {
        return 4_096;
    }
    // claude-<family>-<major>[-<minor>]
    let mut parts = id.strip_prefix("claude-").unwrap_or("").split('-');
    let family = parts.next().unwrap_or("");
    let major: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let minor: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    match (family, major, minor) {
        ("opus", 4, m) if m < 5 => 32_000,
        (_, 4, _) | (_, 5.., _) if !family.is_empty() => 64_000,
        _ => 32_000,
    }
}

/// 5.13: answer length for an OpenAI-compatible local server: the Speed preset, at most a quarter of the
/// loaded context, so a small context still has room for the conversation.
fn local_answer_cap(model_ctx: u64, speed: &str) -> u32 {
    providers::tuning::openai_local_answer(speed).min(model_ctx / 4).max(256) as u32
}

/// 5.12 (CHAT-07): the context window the request will really get, and the part kept for the answer.
/// Ollama uses the num_ctx Omnex sends, not the server default. N179: `ollama_ctx` is that number
/// (the chosen context, at most the model's limit; tuning::ollama_ctx_for).
fn plan_window(api: providers::Api, model_ctx: u64, max_tokens: u32, speed: &str, ollama_ctx: u64) -> (u64, u64) {
    if api == providers::Api::Ollama {
        let (_, predict, _) = providers::tuning::speed_params(speed);
        return (ollama_ctx.max(1), predict);
    }
    (model_ctx, (max_tokens as u64).min(model_ctx / 4).max(model_ctx / 8))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub id: String,
    pub label: String,
    pub kind: Kind,
    pub endpoint: String,
    pub default_endpoint: String,
    pub needs_key: bool,
    pub has_key: bool,
    /// Local: server answered. Cloud: key saved. Mock: always.
    pub available: bool,
    pub detail: String,
    pub blocked_by_offline: bool,
}

/// Local AI Detection (71): probes local servers with a short timeout.
#[tauri::command]
pub async fn provider_status_list(app: AppHandle) -> AppResult<Vec<ProviderStatus>> {
    let db = app.state::<Db>();
    let off = offline(&db);
    let mut out = Vec::new();
    for d in providers::active() {
        let ep = endpoint(&db, d);
        let has_key = (d.needs_key || d.id == "omniroute") && key_for(&db,d).map(|s|s.is_some()).unwrap_or(false);
        let cli_tool = providers::cli::Tool::of(d.api);
        let (available, detail) = match (cli_tool, d.kind) {
            (Some(tool), _) => match providers::cli::auth_status(tool, &ep).await {
                providers::cli::Auth::SignedIn(how) => (true, format!("Signed in ({how}) · uses your plan, no API key")),
                providers::cli::Auth::SignedOut => (false, "Installed, not signed in".to_string()),
                providers::cli::Auth::NotInstalled => (false, "Not installed".to_string()),
            },
            (None, Kind::Mock) => (true, "Built-in test adapter. Sends nothing over the network.".to_string()),
            (None, Kind::Cloud) if d.id == "omniroute" => {
                if off { (false, "Unavailable in offline mode: gateway can route to cloud providers".into()) }
                else { match tokio::time::timeout(Duration::from_millis(2500), models_for(&app, d, true)).await {
                    Ok(Ok(m)) => (true, format!("Gateway connected · {} models", m.len())),
                    Ok(Err(e)) => (false, format!("Gateway unavailable ({})", short(&e.message()))),
                    Err(_) => (false, "Gateway connection timed out".into()),
                }}
            }
            (None, Kind::Cloud) => {
                if has_key { (true, "API key saved".into()) } else { (false, "Add an API key to connect".into()) }
            }
            (None, Kind::Local) => match tokio::time::timeout(Duration::from_millis(2500), models_for(&app, d, true)).await {
                Ok(Ok(m)) => (true, format!("Running · {} model{}", m.len(), if m.len() == 1 { "" } else { "s" })),
                Ok(Err(e)) => (false, format!("Not detected at {ep} ({})", short(&e.message()))),
                Err(_) => (false, format!("Not detected at {ep} (timed out)")),
            },
        };
        let kind = if d.kind == Kind::Local && !providers::is_loopback(&ep) { Kind::Cloud } else { d.kind };
        last_status().lock().unwrap_or_else(|e| e.into_inner()).insert(d.id.to_string(), available);
        out.push(ProviderStatus {
            id: d.id.into(),
            label: d.label.into(),
            kind,
            endpoint: ep,
            default_endpoint: d.default_endpoint.into(),
            needs_key: d.needs_key,
            has_key,
            available,
            detail,
            blocked_by_offline: off && kind == Kind::Cloud,
        });
    }
    Ok(out)
}

fn short(s: &str) -> String {
    let s: String = s.chars().take(80).collect();
    s
}

#[tauri::command]
pub async fn provider_models(app: AppHandle, provider_id: String, refresh: bool) -> AppResult<Vec<ModelInfo>> {
    let d = providers::def(&provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    models_for(&app, d, refresh).await.map_err(|e| AppError::Invalid(e.message()))
}

#[tauri::command]
pub fn provider_set_endpoint(app: AppHandle, provider_id: String, endpoint: String) -> AppResult<()> {
    let d = providers::def(&provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    if d.kind == Kind::Mock {
        return Err(AppError::Invalid("The mock adapter has no endpoint.".into()));
    }
    let ep = endpoint.trim().trim_end_matches('/').to_string();
    if providers::is_subscription(d) {
        // For the subscription bridge the "endpoint" is the CLI's path.
        let p = std::path::Path::new(&ep);
        let ext_ok = p.extension().and_then(|e| e.to_str()).is_some_and(|e| ["exe", "cmd", "bat"].contains(&e.to_ascii_lowercase().as_str()));
        if !ep.is_empty() && !(p.is_file() && ext_ok) {
            return Err(AppError::Invalid("Enter the full path to claude.exe / codex.cmd, or leave empty to auto-detect.".into()));
        }
    } else if !ep.is_empty() {
        let url = reqwest::Url::parse(&ep).map_err(|_| AppError::Invalid("Enter a full URL, e.g. http://localhost:11434".into()))?;
        let ok_scheme = url.scheme() == "https" || (url.scheme() == "http" && d.kind == Kind::Local);
        if !ok_scheme {
            return Err(AppError::Invalid("Cloud endpoints must use https.".into()));
        }
    }
    let db = app.state::<Db>();
    db.provider_set_endpoint(d.id, if ep.is_empty() { None } else { Some(&ep) })?;
    app.state::<ModelCache>().0.lock().unwrap_or_else(|e| e.into_inner()).remove(d.id);
    db.audit("provider.endpoint", &format!("{} {}", d.id, if ep.is_empty() { "default" } else { &ep }))
}

mod chat;
mod oneshot;
mod plan;
mod run;
mod usage;

pub use self::chat::*;
pub use self::oneshot::*;
pub use self::plan::*;
pub use self::run::*;
pub use self::usage::*;

#[cfg(test)]
mod tests;
