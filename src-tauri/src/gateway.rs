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

// ---------- planning (preflight) ----------

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ContextSummary {
    pub messages_sent: usize,
    pub messages_dropped: usize,
    pub text_attachments: usize,
    pub images: usize,
    pub system_chars: usize,
    pub context_tokens: u64,
    pub memories: usize,
    pub doc_chunks: usize,
    pub summary_used: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preflight {
    pub provider_label: String,
    pub kind: Kind,
    pub model: String,
    pub est_input_tokens: u64,
    pub est_cost_usd: Option<f64>,
    pub price_known: bool,
    pub budget: BudgetStatus,
    pub findings: Vec<Finding>,
    pub blocked: Option<String>,
    pub needs_consent: bool,
    pub context: ContextSummary,
    pub warnings: Vec<String>,
}

pub struct Plan {
    pub def: &'static ProviderDef,
    pub endpoint: String,
    pub kind: Kind,
    pub request: ChatRequest,
    pub preflight: Preflight,
    /// 5.12 (CHAT-19): keys of every sensitive match in the outgoing text (see firewall::approve).
    pub sensitive_keys: Vec<String>,
}

impl Plan {
    /// 5.12 (CHAT-19): the person agreed (Send anyway or Redact) to what this plan sends; later messages
    /// in the chat only ask about new sensitive data.
    pub fn remember_consent(&self, conversation_id: &str, privacy: Privacy) {
        if privacy != Privacy::Check {
            firewall::approve(conversation_id, &self.sensitive_keys);
        }
    }
}

/// New user input not yet stored.
pub struct Pending<'a> {
    pub text: &'a str,
    pub attachment_ids: &'a [String],
}

fn attachment_block(name: &str, text: &str) -> String {
    format!("\n\n<attachment name=\"{}\">\n{}\n</attachment>", name.replace('"', "'"), text)
}

/// Builds the outgoing request from conversation history (+ optional new
/// input) under the model's context budget, newest messages first.
pub fn build_plan(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    pending: Option<Pending<'_>>,
) -> AppResult<Plan> {
    build_plan_skipping(app, conversation_id, provider_id, model, pending, None)
}

/// `build_plan` that leaves out one stored message (Retry plans without the answer it replaces).
pub fn build_plan_skipping(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    pending: Option<Pending<'_>>,
    skip_message: Option<&str>,
) -> AppResult<Plan> {
    let db = app.state::<Db>();
    let d = providers::def(provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    if model.trim().is_empty() {
        return Err(AppError::Invalid("Choose a model first.".into()));
    }
    if d.kind == Kind::Mock && !providers::mock_models().iter().any(|m| m.id == model) {
        return Err(AppError::Invalid("Unknown mock model.".into()));
    }
    let ep = endpoint(&db, d);
    let kind = providers::effective_kind(d, &ep, model);
    let model_ctx = cached_context(app, d, model);
    let speed = providers::tuning::current().speed;
    let max_tokens = if providers::is_local_compat(d.id) { local_answer_cap(model_ctx, &speed) } else { max_output(d, model) };
    let ollama_ctx = if d.api == providers::Api::Ollama { providers::tuning::ollama_ctx_for(model) } else { 0 };
    let (ctx_tokens, reserve) = plan_window(d.api, model_ctx, max_tokens, &speed, ollama_ctx);
    let mut system: Option<String> = crate::context::system_prompt(&db, conversation_id, kind)?;
    // 5.12 (CHAT-40): temporary chats send no memories (context::system_prompt), so none are counted.
    let temporary = !conversation_id.is_empty() && db.conversation_flags(conversation_id)?.0;
    let memories_used = if temporary {
        0
    } else if conversation_id.is_empty() {
        db.memories(None, true)?.iter().filter(|m| crate::context::allowed(m, kind)).count()
    } else {
        let pid = db.project_of_conversation(conversation_id)?.map(|p| p.id);
        db.memories(pid.as_deref(), true)?.iter().filter(|m| crate::context::allowed(m, kind)).count()
    };
    // Knowledge base (65): relevant excerpts for the newest user text.
    let query_text = match &pending {
        Some(p) => p.text.to_string(),
        None => db.messages(conversation_id)?.iter().rev().find(|m| m.role == "user").map(|m| m.content.clone()).unwrap_or_default(),
    };
    let kb = crate::context::knowledge_for(&db, conversation_id, kind, &query_text)?;
    if !kb.is_empty() {
        let block = crate::knowledge::context_block(&kb);
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    // 5.14 (N187): passages from the offline library, when the Library switch is on for this message.
    if let Some(lib) = crate::library::peek(conversation_id).filter(|p| !p.is_empty()) {
        let block = crate::context::library_block(&lib);
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    // 5.9: what the person shared from their phone for this message (phonectx.rs).
    if let Some(block) = crate::phonectx::peek(conversation_id) {
        system = Some(match system {
            Some(s) => format!("{s}

{block}"),
            None => block,
        });
    }
    // 5.9: the code runner guide, when Code & files is on for this chat (runner.rs).
    if crate::runner::on(&db, conversation_id) {
        system = Some(match system {
            Some(s) => format!("{s}

{}", crate::runner::GUIDE),
            None => crate::runner::GUIDE.to_string(),
        });
    }
    // 5.6: web research results for this turn (see research.rs).
    if let Some(web) = crate::research::peek(conversation_id).filter(|w| !w.is_empty()) {
        let mut block = crate::research::context_block(&web);
        if crate::research::is_deep(conversation_id) {
            block.push_str("\n\n");
            block.push_str(crate::research::DEEP_REPORT);
        }
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
    }
    let mut summary = ContextSummary {
        context_tokens: ctx_tokens,
        system_chars: system.as_ref().map_or(0, |s| s.len()),
        memories: memories_used,
        doc_chunks: kb.len(),
        ..Default::default()
    };
    let window = ctx_tokens.saturating_sub(reserve);
    let system_tokens = pricing::estimate_tokens(system.as_deref().unwrap_or(""));
    let mut budget_left = window.saturating_sub(system_tokens);
    // 5.12 (CHAT-23, CHAT-29): set when the message can't be sent as it is (blocks the request).
    let mut too_big: Option<String> = None;
    let claude_images = matches!(d.api, providers::Api::Anthropic | providers::Api::CliClaude);
    // N207: home models get large pictures shrunk too (senses.rs).
    let local_images = kind == Kind::Local;
    let fit = |media_type: String, base64: String, name: &str, too_big: &mut Option<String>| -> Option<ImagePart> {
        if !claude_images && !local_images {
            return Some(ImagePart { media_type, base64 });
        }
        let fitted = if claude_images { attachments::fit_image_for_claude(&media_type, &base64) } else { attachments::fit_image(&media_type, &base64, crate::senses::LOCAL_IMAGE_BYTES, "a home model") };
        match fitted {
            Ok(Some((m, b))) => Some(ImagePart { media_type: m, base64: b }),
            Ok(None) => Some(ImagePart { media_type, base64 }),
            Err(e) => {
                too_big.get_or_insert(format!("{name}: {e}"));
                None
            }
        }
    };

    // Collect candidate turns oldest → newest.
    let history: Vec<Message> = db.messages(conversation_id)?;
    let mut turns: Vec<(Role, String, Vec<String>)> = Vec::new(); // role, text, attachment message id
    let mut turn_msgs: Vec<&Message> = Vec::new(); // the stored message of each turn
    for m in history.iter().filter(|m| Some(m.id.as_str()) != skip_message) {
        let role = match m.role.as_str() {
            "user" => Role::User,
            "assistant" => Role::Assistant,
            _ => continue,
        };
        if role == Role::Assistant && (m.content.trim().is_empty() || m.status == "streaming") {
            continue;
        }
        let atts = if m.attachments.is_empty() { vec![] } else { vec![m.id.clone()] };
        turns.push((role, m.content.clone(), atts));
        turn_msgs.push(m);
    }

    let mut pending_atts = Vec::new();
    let mut new_user: Option<ChatMessage> = None;
    if let Some(p) = &pending {
        for id in p.attachment_ids {
            let row = db.attachment_pending(id)?.ok_or_else(|| AppError::Invalid("Attachment not found or already sent.".into()))?;
            pending_atts.push(row);
        }
        let mut text = p.text.to_string();
        let mut images = Vec::new();
        for a in &pending_atts {
            match attachments::load(&a.path, &a.info.name, &a.info.kind, &a.info.mime)? {
                Loaded::Text { name, text: t } => {
                    text.push_str(&attachment_block(&name, &t));
                    summary.text_attachments += 1;
                }
                Loaded::Image { media_type, base64 } => {
                    if let Some(img) = fit(media_type, base64, &a.info.name, &mut too_big) {
                        images.push(img);
                        summary.images += 1;
                    }
                }
            }
        }
        if text.trim().is_empty() && !images.is_empty() {
            text = "(image attached)".into();
        }
        let cost = pricing::estimate_tokens(&text) + images.len() as u64 * 1_600;
        // 5.12 (CHAT-23): the new message alone must fit, or the provider rejects it after the upload.
        if cost > budget_left {
            too_big.get_or_insert(over_window_message(system_tokens + cost, window));
        }
        budget_left = budget_left.saturating_sub(cost);
        new_user = Some(ChatMessage { role: Role::User, text, images });
    }

    // Newest-first fill. The latest stored user turn keeps its images when there is no pending input.
    let mut picked: Vec<ChatMessage> = Vec::new();
    let latest_user_idx = turns.iter().rposition(|t| t.0 == Role::User);
    for (i, (role, text, att_ids)) in turns.iter().enumerate().rev() {
        let mut full = text.clone();
        let mut images = Vec::new();
        for mid in att_ids {
            for a in db.attachments_for_message(mid)? {
                match attachments::load(&a.path, &a.info.name, &a.info.kind, &a.info.mime) {
                    Ok(Loaded::Text { name, text: t }) => {
                        full.push_str(&attachment_block(&name, &t));
                        summary.text_attachments += 1;
                    }
                    Ok(Loaded::Image { media_type, base64 }) if new_user.is_none() && Some(i) == latest_user_idx => {
                        if let Some(img) = fit(media_type, base64, &a.info.name, &mut too_big) {
                            images.push(img);
                            summary.images += 1;
                        }
                    }
                    Ok(Loaded::Image { .. }) => full.push_str("\n[image attached earlier]"),
                    Err(_) => full.push_str(&format!("\n[attachment {} is missing]", a.info.name)),
                }
            }
        }
        let cost = pricing::estimate_tokens(&full) + images.len() as u64 * 1_600;
        if cost > budget_left && (!picked.is_empty() || new_user.is_some()) {
            summary.messages_dropped = i + 1;
            break;
        }
        if cost > budget_left {
            // Retry: the latest message itself is over the window.
            too_big.get_or_insert(over_window_message(system_tokens + cost, window));
        }
        budget_left = budget_left.saturating_sub(cost);
        picked.push(ChatMessage { role: *role, text: full, images });
    }
    picked.reverse();
    if let Some(u) = new_user {
        picked.push(u);
    }
    while picked.first().is_some_and(|m| m.role == Role::Assistant) {
        picked.remove(0);
        summary.messages_dropped += 1;
    }
    if picked.is_empty() || picked.last().map(|m| m.role) != Some(Role::User) {
        return Err(AppError::Invalid("Nothing to send.".into()));
    }
    summary.messages_sent = picked.len();

    // Context Transfer (63): when older turns don't fit, carry the stored summary.
    // 5.12 (CHAT-25): only when it covers every dropped message; otherwise a zero-token extractive
    // summary of the dropped messages is made for this request.
    let mut summary_note = None;
    if summary.messages_dropped > 0 {
        let dropped_n = summary.messages_dropped;
        let (text, covered, model_name) = match crate::context::summary(&db, conversation_id)? {
            Some((t, c, m)) if c >= dropped_n as i64 => (t, c, m),
            older => {
                let dropped: Vec<Message> = turn_msgs.iter().take(dropped_n).map(|m| (*m).clone()).collect();
                if let Some((_, c, _)) = older {
                    summary_note = Some(format!("The saved summary covers {c} messages but {dropped_n} were dropped, so Omnex summarized the dropped ones itself (no AI). Summarize again to update it."));
                }
                (cap_summary(&crate::context::extractive_summary(&dropped)), dropped.len() as i64, "Omnex extractive (no AI)".to_string())
            }
        };
        let block = format!("Summary of the earlier conversation ({covered} messages, written by {model_name}):\n{text}");
        system = Some(match system {
            Some(s) => format!("{s}\n\n{block}"),
            None => block,
        });
        summary.summary_used = true;
        summary.system_chars = system.as_ref().map_or(0, |s| s.len());
    }

    // ---- estimates and policy ----
    let outgoing: String = system.iter().cloned().chain(picked.iter().map(|m| m.text.clone())).collect::<Vec<_>>().join("\n");
    let est_input = pricing::estimate_tokens(&outgoing) + summary.images as u64 * 1_600;
    let price = pricing::price(&db, d.id, model, kind);
    let est_cost = price.map(|p| pricing::cost(p, est_input, 500));
    let budget = pricing::budget_status(&db)?;
    let mut warnings = Vec::new();
    let mut blocked = None;

    if kind == Kind::Cloud && offline(&db) {
        blocked = Some("Offline mode is on. Cloud models are blocked; use a local model or turn offline mode off.".to_string());
    }
    if blocked.is_none() && kind == Kind::Cloud && crate::context::project_offline_only(&db, conversation_id)? {
        blocked = Some("This project is set to offline only. Use a local model.".to_string());
    }
    if blocked.is_none() {
        blocked = too_big;
    }
    if blocked.is_none() && d.needs_key && !key_for(&db,d).map(|s|s.is_some()).unwrap_or(false) {
        blocked = Some(format!("No API key saved for {}. Add one in Connections.", d.label));
    }
    if providers::is_subscription(d) {
        warnings.push(format!("Runs through {} using your plan's usage limits; no per-request cost.", d.label));
    } else if blocked.is_none() && kind == Kind::Cloud {
        if let Some(limit) = budget.limit_usd {
            if budget.spent_usd >= limit {
                blocked = Some(format!("Monthly budget reached (${:.2} of ${:.2}). Raise it in Settings to continue.", budget.spent_usd, limit));
            } else if let Some(c) = est_cost
                && budget.spent_usd + c > limit
            {
                blocked = Some(format!("This request (~${c:.4}) would exceed the monthly budget (${:.2} left).", limit - budget.spent_usd));
            }
        }
        if price.is_none() {
            warnings.push(format!("No price is set for {model}, so its cost can't be counted toward the budget. Add one in Settings → Spending."));
        }
    }
    if kind == Kind::Cloud && d.kind == Kind::Local {
        warnings.push("This local server is sending the request to a cloud-hosted model.".into());
    }
    if summary.messages_dropped > 0 {
        warnings.push(format!("{} older messages don't fit this model's context and won't be sent.", summary.messages_dropped));
    }
    warnings.extend(summary_note);
    let (findings, sensitive_keys) = if kind == Kind::Cloud && firewall_on(&db) { firewall::scan_unapproved(conversation_id, &outgoing) } else { (vec![], vec![]) };
    if !findings.is_empty() {
        // 5.8.4 (N110): counted in Account health (the matches themselves are never logged).
        let _ = db.audit("privacy.firewall", &format!("{} finding(s)", findings.len()));
    }
    let needs_consent = !findings.is_empty();

    let session = cli_session_plan(&db, d, conversation_id, pending.is_some())?;
    if let Some(s) = &session
        && s.resume
    {
        // The CLI session already holds the history: send only the new message.
        picked.drain(..picked.len().saturating_sub(1));
    }
    let thinking = db.conversation_flags(conversation_id)?.2;
    let request = ChatRequest { model: model.to_string(), system, messages: picked, max_tokens, session, thinking };
    Ok(Plan {
        def: d,
        endpoint: ep,
        kind,
        request,
        preflight: Preflight {
            provider_label: d.label.into(),
            kind,
            model: model.into(),
            est_input_tokens: est_input,
            est_cost_usd: est_cost,
            price_known: price.is_some(),
            budget,
            findings,
            blocked,
            needs_consent,
            context: summary,
            warnings,
        },
        sensitive_keys,
    })
}

// ---------- Claude Code sessions (4.5, N13) ----------

fn chat_turns(db: &Db, conversation_id: &str) -> AppResult<i64> {
    db.with_conn(|c| {
        Ok(c.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND role IN ('user','assistant') AND NOT (role = 'assistant' AND content = '')",
            [conversation_id],
            |r| r.get(0),
        )?)
    })
}

/// Bridge chats are real Claude Code sessions, so they also appear in
/// `claude --resume`. Resume when the session already holds every earlier
/// turn; otherwise start a new session seeded with the transcript.
fn cli_session_plan(db: &Db, d: &ProviderDef, conversation_id: &str, has_pending: bool) -> AppResult<Option<providers::CliSession>> {
    if d.api != providers::Api::CliClaude || conversation_id.is_empty() {
        return Ok(None);
    }
    let (sid, turns): (Option<String>, i64) = db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row("SELECT cli_session_id, cli_session_turns FROM conversations WHERE id = ?1", [conversation_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?
            .unwrap_or((None, 0)))
    })?;
    let count = chat_turns(db, conversation_id)?;
    Ok(Some(match sid {
        Some(id) if has_pending && count > 0 && turns == count => providers::CliSession { id, resume: true },
        _ => providers::CliSession { id: crate::storage::new_id(), resume: false },
    }))
}

fn cli_session_save(db: &Db, conversation_id: &str, session: Option<&str>) {
    let turns = chat_turns(db, conversation_id).unwrap_or(0);
    let _ = db.with_conn(|c| {
        c.execute(
            "UPDATE conversations SET cli_session_id = ?2, cli_session_turns = ?3 WHERE id = ?1",
            rusqlite::params![conversation_id, session, turns],
        )?;
        Ok(())
    });
}

/// Opens this chat's Claude Code session in a terminal (`claude --resume`).
#[tauri::command]
pub fn cli_open_session(app: AppHandle, conversation_id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let sid: Option<String> = db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row("SELECT cli_session_id FROM conversations WHERE id = ?1", [&conversation_id], |r| r.get(0)).optional()?.flatten())
    })?;
    let sid = sid.ok_or_else(|| AppError::Invalid("This chat has no Claude Code session yet. Send a message with \"Claude (your subscription)\" first.".into()))?;
    let d = providers::def("claude-cli").expect("claude-cli");
    providers::cli::open_session(providers::cli::Tool::Claude, &endpoint(&db, d), &sid).map_err(AppError::Invalid)
}

// ---------- running ----------

fn mock_reply(model: &str, prompt: &str, history_len: usize) -> String {
    let persona = match model {
        "mock-claude-style" => "Claude-style mock",
        "mock-chatgpt-style" => "ChatGPT-style mock",
        _ => "slow mock",
    };
    let preview: String = prompt.chars().take(160).collect();
    format!(
        "This is the **{persona}** answering from the Omnex test adapter. No data left your computer.\n\n\
         You wrote: \"{preview}\"\n\nI received {history_len} message(s) of context. \
         Connect Ollama, LM Studio, Claude or ChatGPT in Connections to talk to a real model. \
         Type /error to simulate a provider failure."
    )
}

async fn mock_stream(req: &ChatRequest, force_error: bool, cancel: &AtomicBool, on_delta: &mut (dyn FnMut(&str) + Send)) -> Result<Outcome, ProviderError> {
    let prompt = req.messages.last().map(|m| m.text.as_str()).unwrap_or("");
    let reply = mock_reply(&req.model, prompt, req.messages.len());
    let delay = if req.model == "mock-slow" { 140 } else { 30 };
    let words: Vec<&str> = reply.split_inclusive(' ').collect();
    let fail_at = (force_error || prompt.trim_start().starts_with("/error")).then_some(words.len() / 3);
    for (i, w) in words.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return Ok(Outcome { finish: Finish::Cancelled, usage: Usage::default() });
        }
        if fail_at == Some(i) {
            return Err(ProviderError::Transient("Simulated provider error (HTTP 503 from mock adapter).".into()));
        }
        tokio::time::sleep(Duration::from_millis(delay)).await;
        on_delta(w);
    }
    Ok(Outcome {
        finish: Finish::Complete,
        usage: Usage { input_tokens: Some(pricing::estimate_tokens(prompt)), output_tokens: Some(pricing::estimate_tokens(&reply)) },
    })
}

/// 5.12 (CHAT-23): why a message that can't fit the model's window is blocked.
fn over_window_message(tokens: u64, window: u64) -> String {
    format!(
        "This message and its attachments are about {tokens} tokens, {} over what this model can take (~{window}). Remove some attachments, or pick a model with a larger context.",
        tokens.saturating_sub(window)
    )
}

/// 5.12 (CHAT-25): an on-the-fly summary keeps its newest lines within ~6,000 characters.
fn cap_summary(text: &str) -> String {
    const MAX: usize = 6_000;
    let mut out: Vec<&str> = Vec::new();
    let mut n = 0;
    for line in text.lines().rev() {
        n += line.chars().count() + 1;
        if n > MAX {
            break;
        }
        out.push(line);
    }
    out.reverse();
    out.join("\n")
}

/// 5.12 (CHAT-12): how often a streaming answer is saved.
const PARTIAL_FLUSH: Duration = Duration::from_secs(3);

/// 5.12 (CHAT-13, CHAT-14): fills tokens the provider did not report from the planned input and the
/// streamed text. Only when something was streamed (a request refused before generating costs nothing).
/// Returns the usage and whether any part of it is an estimate.
fn fill_usage(usage: Usage, est_input: u64, streamed: &str) -> (Usage, bool) {
    if streamed.trim().is_empty() || (usage.input_tokens.is_some() && usage.output_tokens.is_some()) {
        return (usage, false);
    }
    let filled = Usage {
        input_tokens: usage.input_tokens.or(Some(est_input)),
        output_tokens: usage.output_tokens.or(Some(pricing::estimate_tokens(streamed))),
    };
    (filled, true)
}

#[allow(dead_code)] // consumed by the automation worker (4.4)
pub struct RunResult {
    pub text: String,
    pub finish: Option<Finish>,
    pub error: Option<ProviderError>,
    pub usage: Usage,
}

/// Streams `plan` into the stored assistant message, persists the result and
/// usage, and reports events to `sink`. Used by chat and automation.
pub async fn run(app: &AppHandle, plan: Plan, conversation_id: String, message_id: String, stream_id: String, sink: Sink) -> RunResult {
    let _account_guard=crate::accounts::request_guard();
    let db = app.state::<Db>();
    let streams = app.state::<Streams>();
    let cancel = streams.register_kind(&stream_id, &conversation_id, plan.kind == Kind::Cloud);
    let started_at = Instant::now();
    sink(ChatEvent::Started { stream_id: stream_id.clone(), message_id: message_id.clone() });
    let _ = app.emit(CONVERSATION_UPDATED, serde_json::json!({ "conversationId": conversation_id }));

    let mut text = String::new();
    let mut thought = String::new();
    let result = {
        let sink2 = sink.clone();
        // 5.12 (CHAT-12): the partial answer is saved every few seconds, so closing or crashing the app
        // mid-reply keeps what arrived (startup marks it "Interrupted").
        let mut last_flush = Instant::now();
        let db2 = &db;
        let mid = message_id.as_str();
        let mut on_delta = |t: &str| {
            let (is_reasoning, t) = providers::split_reasoning(t);
            if is_reasoning {
                thought.push_str(t);
                sink2(ChatEvent::Reasoning { text: t.to_string() });
            } else {
                text.push_str(t);
                sink2(ChatEvent::Delta { text: t.to_string() });
                if last_flush.elapsed() >= PARTIAL_FLUSH {
                    last_flush = Instant::now();
                    let _ = db2.message_set_partial(mid, &text);
                }
            }
        };
        if plan.def.kind == Kind::Mock {
            let force = db.setting_get("dev.mockError").ok().flatten().as_deref() == Some("1");
            mock_stream(&plan.request, force, &cancel, &mut on_delta).await
        } else {
            match key_for(&db,plan.def) {
                Ok(key) => providers::stream_chat(plan.def, &plan.endpoint, key.as_deref(), &plan.request, &cancel, &mut on_delta).await,
                Err(e) => Err(ProviderError::Auth(e.to_string())),
            }
        }
    };

    let (status, err_text, finish, error, usage) = match result {
        Ok(o) => {
            let (status, err) = match o.finish {
                Finish::Complete => ("complete", None),
                Finish::Length => ("complete", Some("Stopped at the output limit; the answer may be incomplete.".to_string())),
                Finish::Refusal => ("error", Some("The model declined this request.".to_string())),
                Finish::Cancelled => ("cancelled", None),
            };
            (status, err, Some(o.finish), None, o.usage)
        }
        Err(e) => ("error", Some(e.message()), None, Some(e), Usage::default()),
    };
    // 5.12 (CHAT-13, CHAT-14): a cloud stream that errors, is stopped, or reports no usage still cost money.
    let (usage, estimated) = if plan.kind == Kind::Cloud && !providers::is_subscription(plan.def) {
        fill_usage(usage, plan.preflight.est_input_tokens, &format!("{thought}{text}"))
    } else {
        (usage, false)
    };
    let _ = db.finish_message(&message_id, &text, status, err_text.as_deref());
    if !thought.trim().is_empty() {
        let _ = db.message_set_reasoning(&message_id, thought.trim());
    }
    if status == "complete" {
        crate::actions::after_reply(app, &conversation_id, &message_id, &text);
    }

    // Keep the Claude Code session link (N13). A failed resume starts fresh next time.
    if let Some(s) = &plan.request.session {
        match (finish, &error) {
            (Some(Finish::Complete) | Some(Finish::Length), None) => cli_session_save(&db, &conversation_id, Some(&s.id)),
            (_, Some(_)) if s.resume => cli_session_save(&db, &conversation_id, None),
            _ => {}
        }
    }
    // Usage limits (N11): remember when the provider says it resets.
    if let Some(e) = &error
        && crate::limits::is_limit(e)
    {
        crate::limits::record(&db, plan.def.id, e);
    }

    // Usage + cost (provider-reported tokens; estimates fill gaps, see fill_usage).
    let price = pricing::price(&db, plan.def.id, &plan.request.model, plan.kind);
    let cost = match (price, usage.input_tokens, usage.output_tokens) {
        (Some(p), i, o) if i.is_some() || o.is_some() => Some(pricing::cost(p, i.unwrap_or(0), o.unwrap_or(0))),
        (Some(p), _, _) if plan.kind != Kind::Cloud => Some(pricing::cost(p, 0, 0)),
        _ => None,
    };
    let sent_anything = finish.is_some() || !text.is_empty() || usage.input_tokens.is_some();
    if sent_anything {
        let kind = match plan.kind {
            _ if providers::is_subscription(plan.def) => "plan",
            Kind::Cloud => "cloud",
            Kind::Local => "local",
            Kind::Mock => "mock",
        };
        let account = crate::accounts::selected_id(plan.def.id);
        let _ = db.record_usage(&message_id, &conversation_id, plan.def.id, &plan.request.model, kind, usage.input_tokens, usage.output_tokens, cost, account.as_deref());
        // 5.9 (N90): soft budgets warn at 80% and 100%.
        if cost.is_some_and(|c| c > 0.0) {
            crate::rotation::after_usage(&db);
        }
    }
    // Model Performance Scoring (59): one run record per answer, keyed by the message id.
    if status != "cancelled" {
        crate::scoring::record_quiet(
            &db,
            &crate::scoring::RunRecord {
                id: message_id.clone(),
                provider_id: plan.def.id.to_string(),
                model: plan.request.model.clone(),
                mode: "chat".into(),
                latency_ms: started_at.elapsed().as_millis() as i64,
                input_tokens: usage.input_tokens,
                output_tokens: usage.output_tokens,
                cost_usd: cost,
                ok: status == "complete",
                error: err_text.clone().filter(|_| status == "error"),
            },
        );
    }
    let _ = db.audit("chat.stream", &format!("{}/{} {status}", plan.def.id, plan.request.model));
    streams.remove(&stream_id);
    sink(ChatEvent::Finished {
        status: status.into(),
        error: err_text,
        usage: Some(UsageInfo { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost, estimated }),
    });
    let _ = app.emit(CONVERSATION_UPDATED, serde_json::json!({ "conversationId": conversation_id }));
    RunResult { text, finish, error, usage }
}

// ---------- chat commands ----------

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Privacy {
    #[default]
    Check,
    Allow,
    Redact,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendResult {
    pub stream_id: String,
    pub before: Vec<Message>,
    pub assistant_message: Message,
    /// 5.14 (N187): the library passages this answer was given (shown under it with Read buttons).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub library: Vec<crate::library::Passage>,
}

const MAX_PROMPT_CHARS: usize = 100_000;

fn clean_input(content: &str, privacy: Privacy) -> AppResult<String> {
    let c = content.trim().to_string();
    if c.chars().count() > MAX_PROMPT_CHARS {
        return Err(AppError::Invalid("Message is too long.".into()));
    }
    Ok(if privacy == Privacy::Redact { firewall::redact(&c) } else { c })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn chat_preflight(
    app: AppHandle,
    conversation_id: Option<String>,
    provider_id: String,
    model: String,
    content: String,
    attachment_ids: Vec<String>,
    privacy: Option<Privacy>,
) -> AppResult<Preflight> {
    let content = clean_input(&content, privacy.unwrap_or_default())?;
    // A brand-new chat has no history yet: plan against an empty conversation.
    let conv = conversation_id.unwrap_or_default();
    attachments::warm_docs(&app.state::<Db>(), &conv, &attachment_ids).await; // N195 (CHAT-24)
    let plan = build_plan(&app, &conv, &provider_id, &model, Some(Pending { text: &content, attachment_ids: &attachment_ids }))?;
    Ok(plan.preflight)
}

/// 5.6: runs a web search for this turn and stashes the sources for build_plan.
/// The query leaves this computer, so the offline switch, offline-only
/// projects and the privacy firewall all apply first.
pub async fn research_for(app: &AppHandle, conversation_id: &str, content: &str, privacy: Privacy) -> AppResult<usize> {
    let db = app.state::<Db>();
    if offline(&db) {
        return Err(AppError::Invalid("Web research is off while offline mode is on.".into()));
    }
    if crate::context::project_offline_only(&db, conversation_id)? {
        return Err(AppError::Invalid("This project is offline-only, so web research is off.".into()));
    }
    if privacy == Privacy::Check && !firewall::scan(content).is_empty() {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data, so it wasn't sent to the web search. Review it before sending.".into()));
    }
    let sources = crate::research::web(content).await?;
    let n = sources.len();
    let _ = db.audit("research.web", &format!("{n} sources"));
    crate::research::stash(conversation_id, sources);
    Ok(n)
}

/// 5.8 (N59): deep research. The AI plans several searches, Omnex runs them and reads the pages, and the
/// answer is a cited report. Same offline, project and privacy rules as web research.
pub async fn deep_research_for(app: &AppHandle, conversation_id: &str, provider_id: &str, model: &str, content: &str, privacy: Privacy) -> AppResult<usize> {
    research_for(app, conversation_id, content, privacy).await?; // checks the rules and gets the first sources
    let first = crate::research::peek(conversation_id).unwrap_or_default();
    let planner = "You plan web research. Reply with ONLY 3 to 5 web search queries that together cover the user's question from different angles (facts, recent news, comparisons, criticism), one per line, no numbering, no other text.";
    let queries = match one_shot(app, conversation_id, provider_id, model, planner, content, privacy == Privacy::Allow).await {
        Ok((reply, _)) => crate::research::plan_queries(&reply, content),
        Err(_) => vec![],
    };
    let batches = futures_util::future::join_all(queries.iter().map(|q| crate::research::web(q))).await;
    let mut all = vec![first];
    all.extend(batches.into_iter().filter_map(Result::ok));
    let merged = crate::research::merge(all, 12);
    let n = merged.len();
    let _ = app.state::<Db>().audit("research.deep", &format!("{} searches, {n} sources", queries.len() + 1));
    crate::research::stash(conversation_id, merged);
    crate::research::mark_deep(conversation_id);
    Ok(n)
}

async fn start(app: AppHandle, conversation_id: String, plan: Plan, pending: Option<(String, Vec<String>)>, on_event: Channel<ChatEvent>) -> AppResult<SendResult> {
    if let Some(reason) = &plan.preflight.blocked {
        return Err(AppError::Invalid(reason.clone()));
    }
    let db = app.state::<Db>();
    let (text, atts) = match &pending {
        Some((t, a)) => (Some(t.as_str()), a.as_slice()),
        None => (None, &[][..]),
    };
    let ex = db.begin_exchange(&conversation_id, text, atts, plan.def.id, &plan.request.model)?;
    let stream_id = crate::storage::new_id();
    let (sid, mid, cid, app2) = (stream_id.clone(), ex.assistant.id.clone(), conversation_id.clone(), app.clone());
    let sink: Sink = Arc::new(move |e| {
        let _ = on_event.send(e);
    });
    tauri::async_runtime::spawn(async move {
        run(&app2, plan, cid, mid, sid, sink).await;
    });
    Ok(SendResult { stream_id, before: ex.before, assistant_message: ex.assistant, library: vec![] })
}

/// 5.4 Omnex Mobile: starts a chat turn for the phone (live link or relay)
/// through the same path as the desktop composer, so the privacy firewall,
/// budget, offline switch, limits and usage records all apply. Returns
/// (stream id, assistant message id); events go to `sink`.
#[allow(clippy::too_many_arguments)]
pub fn begin_chat(app: &AppHandle, conversation_id: &str, provider_id: &str, model: &str, content: &str, privacy: Privacy, attachment_ids: &[String], sink: Sink) -> AppResult<(String, String)> {
    let content = clean_input(content, privacy)?;
    if content.is_empty() && attachment_ids.is_empty() {
        return Err(AppError::Invalid("Message is empty.".into()));
    }
    let plan = build_plan(app, conversation_id, provider_id, model, Some(Pending { text: &content, attachment_ids }));
    crate::research::clear(conversation_id);
    let plan = plan?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data. Choose Redact or Send anyway.".into()));
    }
    if let Some(reason) = &plan.preflight.blocked {
        return Err(AppError::Invalid(reason.clone()));
    }
    plan.remember_consent(conversation_id, privacy);
    let db = app.state::<Db>();
    let ex = db.begin_exchange(conversation_id, Some(&content), attachment_ids, plan.def.id, &plan.request.model)?;
    let stream_id = crate::storage::new_id();
    let (sid, mid, cid, app2) = (stream_id.clone(), ex.assistant.id.clone(), conversation_id.to_string(), app.clone());
    tauri::async_runtime::spawn(async move {
        run(&app2, plan, cid, mid, sid, sink).await;
    });
    Ok((stream_id, ex.assistant.id))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn chat_send(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    content: String,
    attachment_ids: Vec<String>,
    privacy: Option<Privacy>,
    web: Option<bool>,
    deep: Option<bool>,
    research_id: Option<String>,
    library: Option<bool>,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let privacy = privacy.unwrap_or_default();
    let content = clean_input(&content, privacy)?;
    if content.is_empty() && attachment_ids.is_empty() {
        return Err(AppError::Invalid("Message is empty.".into()));
    }
    let (deep, web) = (deep.unwrap_or(false), web.unwrap_or(false));
    if deep || web {
        // 5.12 (CHAT-21): research can take a minute, so it can be stopped (chat_cancel with research_id).
        let streams = app.state::<Streams>();
        let stop_id = research_id.filter(|id| !id.trim().is_empty()).unwrap_or_else(crate::storage::new_id);
        let flag = streams.register(&stop_id, &conversation_id);
        let research = async {
            if deep {
                crate::research::clear(&conversation_id);
                deep_research_for(&app, &conversation_id, &provider_id, &model, &content, privacy).await.map(|_| ())
            } else {
                research_for(&app, &conversation_id, &content, privacy).await.map(|_| ())
            }
        };
        let r = or_stopped(&flag, research).await;
        streams.remove(&stop_id);
        if r.is_err() {
            crate::research::clear(&conversation_id);
        }
        r?;
    }
    // 5.14 (N187): the Library switch. Searched on this PC, so it works offline and in offline-only projects.
    let found = if library.unwrap_or(false) && !content.trim().is_empty() { crate::library::search_for(&app, &content).await } else { vec![] };
    crate::library::stash(&conversation_id, found.clone());
    attachments::warm_docs(&app.state::<Db>(), &conversation_id, &attachment_ids).await; // N195 (CHAT-24)
    // N207: a home model that can't see gets a clear message instead of the picture.
    check_local_pictures(&app, &provider_id, &model, &attachment_ids).await?;
    let plan = build_plan(&app, &conversation_id, &provider_id, &model, Some(Pending { text: &content, attachment_ids: &attachment_ids }));
    crate::research::clear(&conversation_id);
    crate::library::clear(&conversation_id);
    let plan = plan?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This message contains sensitive data. Review it before sending.".into()));
    }
    if plan.preflight.blocked.is_none() {
        plan.remember_consent(&conversation_id, privacy);
    }
    let mut sent = start(app, conversation_id, plan, Some((content, attachment_ids)), on_event).await?;
    sent.library = found;
    Ok(sent)
}

/// 5.12 (CHAT-21): what a stopped research step returns (the composer shows it as a notice).
pub const STOPPED: &str = "STOPPED: Research stopped before the answer started.";

/// Runs the future until it finishes or the flag is set (checked every 200 ms; the future is dropped then,
/// which also drops its open web requests).
async fn or_stopped<T>(flag: &AtomicBool, fut: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    let mut fut = std::pin::pin!(fut);
    loop {
        tokio::select! {
            r = &mut fut => return r,
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if flag.load(Ordering::SeqCst) {
                    return Err(AppError::Invalid(STOPPED.into()));
                }
            }
        }
    }
}

#[tauri::command]
pub async fn chat_regenerate(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    privacy: Option<Privacy>,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let privacy = privacy.unwrap_or_default();
    // 5.12 (CHAT-02): Redact changes only a new message, and Retry has none; it must never turn into
    // "send everything as it is".
    if privacy == Privacy::Redact {
        return Err(AppError::Invalid("Redact works on a new message only. To retry, choose Send anyway or use a local model.".into()));
    }
    // Plan first, without the answer it replaces, so a blocked request or a privacy question
    // (5.12, CHAT-20: Cancel in the privacy dialog) never deletes the old answer.
    let db = app.state::<Db>();
    attachments::warm_docs(&db, &conversation_id, &[]).await; // N195 (CHAT-24)
    let msgs = db.messages(&conversation_id)?;
    let last_answer = msgs.iter().rev().find(|m| m.role != "system").filter(|m| m.role == "assistant").map(|m| m.id.clone());
    let probe = build_plan_skipping(&app, &conversation_id, &provider_id, &model, None, last_answer.as_deref())?;
    if let Some(reason) = probe.preflight.blocked {
        return Err(AppError::Invalid(reason));
    }
    if probe.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This conversation contains sensitive data. Review it before sending.".into()));
    }
    db.pop_last_assistant(&conversation_id)?;
    let plan = build_plan(&app, &conversation_id, &provider_id, &model, None)?;
    if plan.preflight.needs_consent && privacy == Privacy::Check {
        return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: This conversation contains sensitive data. Review it before sending.".into()));
    }
    if plan.preflight.blocked.is_none() {
        plan.remember_consent(&conversation_id, privacy);
    }
    start(app, conversation_id, plan, None, on_event).await
}

#[tauri::command]
pub fn chat_cancel(streams: State<'_, Streams>, stream_id: String) -> bool {
    streams.cancel(&stream_id)
}

// ---------- 5.8 (N62): a writing style from your own sample ----------

/// Describes the writing style of a sample, as instructions an AI can follow.
#[tauri::command]
pub async fn style_from_sample(app: AppHandle, provider_id: String, model: String, sample: String) -> AppResult<String> {
    let sample: String = sample.chars().take(8000).collect();
    if sample.trim().len() < 80 {
        return Err(AppError::Invalid("Paste a longer sample (a few paragraphs you wrote).".into()));
    }
    let system = "You describe writing styles. Reply with ONLY 3 to 6 short imperative sentences an AI can follow to write in this style (tone, sentence length, structure, vocabulary, formatting). No preamble, no quotes from the sample.";
    let (text, _) = one_shot(&app, "", &provider_id, &model, system, &format!("Writing sample:\n{sample}"), false).await?;
    Ok(text.trim().chars().take(2000).collect())
}

// ---------- 5.8 (N53): memory suggestions from a chat ----------

/// Facts from this chat worth remembering across chats, for you to review (nothing is saved here).
#[tauri::command]
pub async fn memory_suggest(app: AppHandle, conversation_id: String, provider_id: String, model: String) -> AppResult<Vec<String>> {
    let db = app.state::<Db>();
    if db.conversation_flags(&conversation_id)?.0 {
        return Err(AppError::Invalid("Temporary chats don't make memories.".into()));
    }
    let msgs = db.messages(&conversation_id)?;
    let mut text = String::new();
    for m in msgs.iter().rev().filter(|m| m.role != "system").take(24).collect::<Vec<_>>().into_iter().rev() {
        let body: String = m.content.chars().take(1500).collect();
        text.push_str(&format!("{}: {}

", if m.role == "user" { "User" } else { "AI" }, body));
    }
    if text.trim().is_empty() {
        return Ok(vec![]);
    }
    let system = "You pick what an assistant should remember about the user across chats. From the conversation, list up to 6 durable facts: the user's preferences, decisions, requirements, projects and context. Skip one-off details and anything sensitive (passwords, keys, health, money details). One short fact per line, no numbering. Reply NONE if nothing is worth remembering.";
    // 5.12 (CHAT-04): the real chat id, so an offline-only project applies.
    let (reply, _) = one_shot(&app, &conversation_id, &provider_id, &model, system, &text, false).await?;
    Ok(reply
        .lines()
        .map(|l| l.trim().trim_start_matches(|c: char| "-*0123456789.) ".contains(c)).trim().to_string())
        .filter(|l| l.len() > 3 && !l.eq_ignore_ascii_case("none"))
        .take(6)
        .collect())
}

// ---------- conversation summaries (64) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryResult {
    pub summary: String,
    pub covered: i64,
    pub model: String,
    pub usage: Option<UsageInfo>,
}

/// One non-streamed request through the same policy checks as chat
/// (offline switch, project offline mode, API key, budget, privacy firewall).
pub async fn one_shot(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: &str,
    user_text: &str,
    allow_sensitive: bool,
) -> AppResult<(String, Usage)> {
    let r = one_shot_detailed(app, conversation_id, provider_id, model, Some(system), user_text, allow_sensitive)
        .await
        .map_err(|e| AppError::Invalid(e.message()))?;
    Ok((r.text, r.usage))
}

/// Why a one-shot request did not produce an answer.
#[derive(Debug, Clone)]
pub enum CallError {
    /// Omnex refused before sending (offline, budget, privacy, unknown model...).
    Policy(String),
    /// The provider failed; the variant tells whether a fallback may help.
    Provider(ProviderError),
}

impl CallError {
    pub fn message(&self) -> String {
        match self {
            CallError::Policy(m) => m.clone(),
            CallError::Provider(e) => e.message(),
        }
    }
}

/// Result of `one_shot_detailed`.
pub struct OneShot {
    pub text: String,
    pub usage: Usage,
    pub cost_usd: Option<f64>,
    pub latency_ms: i64,
}

/// `one_shot` with classified errors, cost and latency (used by Multi-AI, 4.9).
/// Same policy order as chat: offline switch, project offline-only, budget,
/// privacy firewall, API key.
pub async fn one_shot_detailed(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: Option<&str>,
    user_text: &str,
    allow_sensitive: bool,
) -> Result<OneShot, CallError> {
    one_shot_inner(app, conversation_id, provider_id, model, system, user_text, allow_sensitive, vec![], "", None).await
}

/// Voice control: one quick request with thinking off and a short answer (local models answer in about a
/// second this way). Same policy checks as `one_shot`.
pub async fn one_shot_fast(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, max_tokens: u32) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, false, vec![], "off", Some(max_tokens)).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

/// N207: counts the pending pictures and refuses them for a home model that can't see.
async fn check_local_pictures(app: &AppHandle, provider_id: &str, model: &str, attachment_ids: &[String]) -> AppResult<()> {
    if attachment_ids.is_empty() {
        return Ok(());
    }
    let db = app.state::<Db>();
    let pictures = attachment_ids.iter().filter(|id| db.attachment_pending(id).ok().flatten().is_some_and(|a| a.info.kind == "image")).count();
    crate::senses::check_pictures(&db, provider_id, model, pictures).await
}

/// N207: a picture question to a home model with thinking off and a short answer (local eyes).
pub async fn one_shot_images_fast(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, images: Vec<ImagePart>, max_tokens: u32) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, false, images, "off", Some(max_tokens)).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

/// 5.11: a one-shot request with pictures (browser tasks send a screenshot when the AI asks to look).
/// Same policy checks as `one_shot`. 5.12 (BRW-01): `allow_sensitive` is the browser's own consent
/// (Browser → Setup → Private details); otherwise the browser redacts findings before calling.
pub async fn one_shot_images(app: &AppHandle, provider_id: &str, model: &str, system: &str, user_text: &str, images: Vec<ImagePart>, allow_sensitive: bool) -> AppResult<String> {
    let r = one_shot_inner(app, "", provider_id, model, Some(system), user_text, allow_sensitive, images, "", None).await.map_err(|e| AppError::Invalid(e.message()))?;
    Ok(r.text)
}

#[allow(clippy::too_many_arguments)]
async fn one_shot_inner(
    app: &AppHandle,
    conversation_id: &str,
    provider_id: &str,
    model: &str,
    system: Option<&str>,
    user_text: &str,
    allow_sensitive: bool,
    images: Vec<ImagePart>,
    thinking: &str,
    max_tokens: Option<u32>,
) -> Result<OneShot, CallError> {
    let _account_guard=crate::accounts::request_guard();
    let db = app.state::<Db>();
    let pol = |m: &str| CallError::Policy(m.to_string());
    let d = providers::def(provider_id).ok_or_else(|| pol("Unknown provider."))?;
    if model.trim().is_empty() {
        return Err(pol("Choose a model first."));
    }
    if d.kind == Kind::Mock && !providers::mock_models().iter().any(|m| m.id == model) {
        return Err(pol("Unknown mock model."));
    }
    let ep = endpoint(&db, d);
    let kind = providers::effective_kind(d, &ep, model);
    if kind == Kind::Cloud {
        if offline(&db) {
            return Err(pol("Offline mode is on. Use a local model."));
        }
        if crate::context::project_offline_only(&db, conversation_id).map_err(|e| pol(&e.to_string()))? {
            return Err(pol("This project is set to offline only. Use a local model."));
        }
        let b = pricing::budget_status(&db).map_err(|e| pol(&e.to_string()))?;
        let outgoing = format!("{}\n{}", system.unwrap_or(""), user_text);
        if !providers::is_subscription(d)
            && let Some(limit) = b.limit_usd
        {
            if b.spent_usd >= limit {
                return Err(pol("Monthly budget reached."));
            }
            // 5.12 (CHAT-37): the same estimated-cost check as chat (build_plan).
            let est_input = pricing::estimate_tokens(&outgoing) + images.len() as u64 * 1_600;
            if let Some(c) = pricing::price(&db, d.id, model, kind).map(|p| pricing::cost(p, est_input, 500))
                && b.spent_usd + c > limit
            {
                return Err(pol(&format!("This request (~${c:.4}) would exceed the monthly budget (${:.2} left).", limit - b.spent_usd)));
            }
        }
        if firewall_on(&db) && !allow_sensitive && !firewall::scan(&outgoing).is_empty() {
            return Err(pol("PRIVACY_CONSENT_REQUIRED: The conversation contains sensitive data. Use a local model or allow it."));
        }
    }
    if d.needs_key && !key_for(&db,d).map(|s|s.is_some()).unwrap_or(false) {
        return Err(pol(&format!("No API key saved for {}. Add one in Connections.", d.label)));
    }
    let req = ChatRequest {
        model: model.into(),
        system: system.filter(|s| !s.trim().is_empty()).map(str::to_string),
        messages: vec![ChatMessage { role: Role::User, text: user_text.into(), images }],
        max_tokens: max_tokens.unwrap_or_else(|| max_output(d, model).min(4_096).max(if d.api == providers::Api::Anthropic { 4_096 } else { 0 })),
        session: None,
        thinking: thinking.to_string(),
    };
    let cancel = AtomicBool::new(false);
    let mut text = String::new();
    let started = Instant::now();
    let outcome = if d.kind == Kind::Mock {
        let force = db.setting_get("dev.mockError").ok().flatten().as_deref() == Some("1");
        let mut sink = |t: &str| if !providers::split_reasoning(t).0 { text.push_str(t) };
        mock_stream(&req, force, &cancel, &mut sink).await
    } else {
        let key = key_for(&db,d).map_err(|e| CallError::Provider(ProviderError::Auth(e.to_string())))?;
        let mut sink = |t: &str| if !providers::split_reasoning(t).0 { text.push_str(t) };
        providers::stream_chat(d, &ep, key.as_deref(), &req, &cancel, &mut sink).await
    };
    let latency_ms = started.elapsed().as_millis() as i64;
    let outcome = match outcome {
        Ok(o) => o,
        Err(e) => {
            if crate::limits::is_limit(&e) {
                crate::limits::record(&db, d.id, &e);
            }
            return Err(CallError::Provider(e));
        }
    };
    let price = pricing::price(&db, d.id, model, kind);
    let cost = price.map(|p| pricing::cost(p, outcome.usage.input_tokens.unwrap_or(0), outcome.usage.output_tokens.unwrap_or(0)));
    let kind_s = match kind {
        _ if providers::is_subscription(d) => "plan",
        Kind::Cloud => "cloud",
        Kind::Local => "local",
        Kind::Mock => "mock",
    };
    db.with_conn(|c| {
        c.execute(
            "INSERT INTO usage_events (conversation_id, provider_id, model, kind, input_tokens, output_tokens, cost_usd, priced, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![
                conversation_id,
                d.id,
                model,
                kind_s,
                outcome.usage.input_tokens.map(|x| x as i64),
                outcome.usage.output_tokens.map(|x| x as i64),
                cost,
                cost.is_some() as i64,
                crate::storage::now_ms()
            ],
        )?;
        Ok(())
    })
    .map_err(|e| pol(&e.to_string()))?;
    // 5.12 (CHAT-37): soft budgets warn at 80% and 100% for one-shot requests too.
    if cost.is_some_and(|c| c > 0.0) {
        crate::rotation::after_usage(&db);
    }
    if outcome.finish == Finish::Refusal {
        return Err(pol("The model declined this request."));
    }
    Ok(OneShot { text, usage: outcome.usage, cost_usd: cost, latency_ms })
}

/// Automatic Conversation Summaries (64). `provider_id == "extractive"` builds
/// a deterministic, zero-token summary instead of calling a model.
#[tauri::command]
pub async fn conversation_summarize(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    allow_sensitive: Option<bool>,
) -> AppResult<SummaryResult> {
    let db = app.state::<Db>();
    let msgs: Vec<Message> = db.messages(&conversation_id)?.into_iter().filter(|m| m.role != "system" && !m.content.trim().is_empty()).collect();
    if msgs.is_empty() {
        return Err(AppError::Invalid("Nothing to summarize yet.".into()));
    }
    let covered = msgs.len() as i64;
    let (summary, used_model, usage) = if provider_id == "extractive" {
        (crate::context::extractive_summary(&msgs), "Omnex extractive (no AI)".to_string(), None)
    } else {
        // Newest-first transcript capped at ~60k characters.
        let mut transcript = String::new();
        for m in msgs.iter().rev() {
            let line = format!("{}: {}\n\n", if m.role == "user" { "User" } else { "Assistant" }, m.content.trim());
            if transcript.len() + line.len() > 60_000 {
                break;
            }
            transcript.insert_str(0, &line);
        }
        let system = "You write compact handoff summaries of conversations so another AI model can continue the work. \
                      Use 5-12 bullet points: goals, decisions, facts established, open questions, and next steps. \
                      Never invent details. Output only the bullets.";
        let (text, usage) = one_shot(&app, &conversation_id, &provider_id, &model, system, &transcript, allow_sensitive.unwrap_or(false)).await?;
        let price = providers::def(&provider_id).map(|d| pricing::price(&db, d.id, &model, providers::effective_kind(d, &endpoint(&db, d), &model)));
        let cost = price.flatten().map(|p| pricing::cost(p, usage.input_tokens.unwrap_or(0), usage.output_tokens.unwrap_or(0)));
        (text.trim().to_string(), model.clone(), Some(UsageInfo { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost, estimated: false }))
    };
    if summary.is_empty() {
        return Err(AppError::Invalid("The model returned an empty summary.".into()));
    }
    crate::context::set_summary(&db, &conversation_id, &summary, covered, &used_model)?;
    db.audit("conversation.summarize", &format!("{conversation_id} via {used_model}"))?;
    Ok(SummaryResult { summary, covered, model: used_model, usage })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSummary {
    pub summary: String,
    pub covered: i64,
    pub model: String,
}

#[tauri::command]
pub fn conversation_summary(db: State<'_, Db>, conversation_id: String) -> AppResult<Option<StoredSummary>> {
    Ok(crate::context::summary(&db, &conversation_id)?.map(|(summary, covered, model)| StoredSummary { summary, covered, model }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyTokens {
    /// Local date, YYYY-MM-DD.
    pub day: String,
    pub tokens: i64,
}

/// Token totals per local day for the last `days` days (Bento "Tokens · 7 days" tile).
#[tauri::command]
pub fn usage_daily(db: State<'_, Db>, days: i64) -> AppResult<Vec<DailyTokens>> {
    use chrono::{Duration as CDur, Local, TimeZone};
    let days = days.clamp(1, 90);
    let today = Local::now().date_naive();
    let mut out = Vec::new();
    for i in (0..days).rev() {
        let d = today - CDur::days(i);
        let start = Local.from_local_datetime(&d.and_hms_opt(0, 0, 0).expect("midnight")).single().map(|t| t.timestamp_millis()).unwrap_or(0);
        let end = start + 86_400_000;
        let tokens: i64 = db.with_conn(|c| {
            Ok(c.query_row(
                "SELECT COALESCE(SUM(COALESCE(input_tokens,0) + COALESCE(output_tokens,0)), 0) FROM usage_events WHERE created_at >= ?1 AND created_at < ?2",
                [start, end],
                |r| r.get(0),
            )?)
        })?;
        out.push(DailyTokens { day: d.format("%Y-%m-%d").to_string(), tokens });
    }
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummary {
    pub budget: BudgetStatus,
    pub by_model: Vec<crate::storage::UsageRow>,
}

#[tauri::command]
pub fn usage_summary(db: State<'_, Db>) -> AppResult<UsageSummary> {
    let budget = pricing::budget_status(&db)?;
    let by_model = db.usage_by_model(budget.month_start)?;
    Ok(UsageSummary { budget, by_model })
}

/// Emergency Offline Switch (110). Turning it on also stops cloud streams.
#[tauri::command]
pub fn offline_set(app: AppHandle, enabled: bool) -> AppResult<()> {
    let db = app.state::<Db>();
    db.setting_set("offline.enabled", if enabled { "1" } else { "0" })?;
    db.audit("offline.set", if enabled { "on" } else { "off" })?;
    if enabled {
        crate::local_center::cancel_downloads();
        // 5.12 (CHAT-38): only cloud streams; local answers keep running.
        app.state::<Streams>().cancel_cloud();
    }
    let _ = app.emit("omnex://offline-changed", enabled);
    Ok(())
}

// ---------- subscription bridge (4.4.1) ----------

fn cli_tool(provider_id: &str) -> AppResult<(providers::cli::Tool, &'static ProviderDef)> {
    let d = providers::def(provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    let tool = providers::cli::Tool::of(d.api).ok_or_else(|| AppError::Invalid("Not a subscription-bridge provider.".into()))?;
    Ok((tool, d))
}

/// Opens a terminal running the official sign-in (`claude auth login` /
/// `codex login`). The user finishes in their browser; Omnex sees nothing.
#[tauri::command]
pub fn cli_sign_in(app: AppHandle, provider_id: String) -> AppResult<()> {
    let (tool, d) = cli_tool(&provider_id)?;
    let db = app.state::<Db>();
    providers::cli::open_sign_in(tool, &endpoint(&db, d)).map_err(AppError::Invalid)?;
    db.audit("cli.sign_in", d.id)
}

/// Opens a terminal running the official install command (user-initiated).
#[tauri::command]
pub fn cli_install(app: AppHandle, provider_id: String) -> AppResult<String> {
    let (tool, d) = cli_tool(&provider_id)?;
    providers::cli::open_install(tool).map_err(AppError::Invalid)?;
    app.state::<Db>().audit("cli.install", d.id)?;
    Ok(tool.install_command().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_plans_against_the_window_it_is_sent() {
        // 5.12 (CHAT-07): the Speed preset's num_ctx, minus its answer length.
        let ollama = |speed: &str, chosen: u64, limit: u64| providers::tuning::ollama_num_ctx(speed, chosen, Some(limit));
        assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "fast", ollama("fast", 0, 8_192)), (2_048, 512));
        assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "balanced", ollama("balanced", 0, 8_192)), (4_096, 1_024));
        assert_eq!(plan_window(providers::Api::Ollama, 2_000, 0, "quality", ollama("quality", 0, 2_000)), (2_000, 2_048), "never above the model's own window");
        // N179: the chosen context, capped by the model's limit.
        assert_eq!(plan_window(providers::Api::Ollama, 8_192, 0, "balanced", ollama("balanced", 32_768, 131_072)), (32_768, 1_024));
        assert_eq!(plan_window(providers::Api::Anthropic, 200_000, 64_000, "fast", 0), (200_000, 50_000));
    }

    #[test]
    fn local_servers_use_their_real_window() {
        // 5.13: a 128K server keeps 8K for the answer; an 8K server keeps 2K.
        assert_eq!(local_answer_cap(131_072, "balanced"), 8_192);
        assert_eq!(local_answer_cap(8_192, "balanced"), 2_048);
        assert_eq!(local_answer_cap(131_072, "quality"), 16_384);
        assert_eq!(plan_window(providers::Api::OpenAiCompat, 131_072, 8_192, "balanced", 0), (131_072, 16_384));
    }

    #[test]
    fn output_caps_follow_the_model() {
        // 5.12 (CHAT-08): local servers leave the answer length to the Speed preset.
        let ollama = providers::def("ollama").unwrap();
        let lmstudio = providers::def("lmstudio").unwrap();
        assert_eq!((max_output(ollama, "llama3"), max_output(lmstudio, "x")), (0, 0));
        // 5.12 (CHAT-17): Claude caps per model.
        assert_eq!(anthropic_max_output("claude-opus-4-1-20250805"), 32_000);
        assert_eq!(anthropic_max_output("claude-opus-4"), 32_000);
        assert_eq!(anthropic_max_output("claude-opus-4-5"), 64_000);
        assert_eq!(anthropic_max_output("claude-sonnet-4-20250514"), 64_000);
        assert_eq!(anthropic_max_output("claude-opus-5-5"), 64_000);
        assert_eq!(anthropic_max_output("claude-3-5-sonnet-latest"), 8_192);
        assert_eq!(anthropic_max_output("claude-3-opus-20240229"), 4_096);
        assert_eq!(anthropic_max_output("claude-3-7-sonnet-20250219"), 64_000);
        assert_eq!(anthropic_max_output("some-new-name"), 32_000, "unknown ids get a safe cap");
    }

    #[test]
    fn missing_usage_is_estimated_only_when_something_streamed() {
        // 5.12 (CHAT-13, CHAT-14)
        let none = Usage::default();
        let (u, est) = fill_usage(none, 1_000, "twelve chars");
        assert_eq!((u.input_tokens, u.output_tokens, est), (Some(1_000), Some(3), true));
        let (u, est) = fill_usage(none, 1_000, "  ");
        assert_eq!((u.input_tokens, est), (None, false), "refused before generating: nothing to count");
        let reported = Usage { input_tokens: Some(5), output_tokens: Some(7) };
        assert!(!fill_usage(reported, 1_000, "text").1);
        let input_only = Usage { input_tokens: Some(5), output_tokens: None };
        let (u, est) = fill_usage(input_only, 1_000, "abcdefgh");
        assert_eq!((u.input_tokens, u.output_tokens, est), (Some(5), Some(2), true));
    }

    #[test]
    fn offline_switch_stops_only_cloud_streams() {
        // 5.12 (CHAT-38)
        let s = Streams::default();
        let cloud = s.register_kind("a", "c1", true);
        let local = s.register_kind("b", "c2", false);
        assert_eq!(s.cancel_cloud(), 1);
        assert!(cloud.load(Ordering::SeqCst) && !local.load(Ordering::SeqCst));
    }

    #[tokio::test]
    async fn research_can_be_stopped() {
        // 5.12 (CHAT-21)
        let flag = AtomicBool::new(true);
        let r: AppResult<()> = or_stopped(&flag, async {
            tokio::time::sleep(Duration::from_secs(30)).await;
            Ok(())
        })
        .await;
        assert!(r.unwrap_err().to_string().contains("STOPPED"));
        let go = AtomicBool::new(false);
        assert_eq!(or_stopped(&go, async { Ok(7) }).await.unwrap(), 7);
    }

    #[test]
    fn oversize_messages_say_how_much_is_over() {
        // 5.12 (CHAT-23)
        let m = over_window_message(10_000, 6_000);
        assert!(m.contains("10000") && m.contains("4000 over"), "{m}");
        // 5.12 (CHAT-25): an on-the-fly summary keeps its newest lines.
        let long: String = (0..2_000).map(|i| format!("- User asked: line {i}\n")).collect();
        let c = cap_summary(&long);
        assert!(c.len() <= 6_000 && c.ends_with("line 1999"));
    }
}