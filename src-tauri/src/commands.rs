//! Small typed commands exposed to React. No arbitrary shell or filesystem
//! access is exposed (handbook step 3.02).

use std::collections::BTreeMap;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::diagnostics::{self, Check};
use crate::error::{AppError, AppResult};
use crate::gateway::{self, ChatEvent, ProviderInfo, Streams};
use crate::scheduler::{self, SchedulerStatus};
use crate::security::{self, CredentialStatus};
use crate::storage::{AuditEvent, Conversation, Db, DbInfo, Message};

const MAX_PROMPT_CHARS: usize = 100_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub identifier: String,
    pub data_dir: String,
    pub debug_build: bool,
    pub db: DbInfo,
    pub active_streams: usize,
}

#[tauri::command]
pub fn app_info(app: AppHandle, db: State<'_, Db>, streams: State<'_, Streams>) -> AppResult<AppInfo> {
    let cfg = app.config();
    Ok(AppInfo {
        name: cfg.product_name.clone().unwrap_or_else(|| "Omnex".into()),
        version: app.package_info().version.to_string(),
        identifier: cfg.identifier.clone(),
        data_dir: app.path().app_data_dir().map(|p| p.display().to_string()).unwrap_or_default(),
        debug_build: cfg!(debug_assertions),
        db: db.info()?,
        active_streams: streams.active(),
    })
}

// ---------- settings ----------

#[tauri::command]
pub fn settings_get_all(db: State<'_, Db>) -> AppResult<BTreeMap<String, String>> {
    Ok(db.settings_all()?.into_iter().collect())
}

#[tauri::command]
pub fn settings_set(db: State<'_, Db>, key: String, value: String) -> AppResult<()> {
    db.setting_set(&key, &value)
}

// ---------- conversations ----------

#[tauri::command]
pub fn conversation_list(db: State<'_, Db>) -> AppResult<Vec<Conversation>> {
    db.conversations()
}

#[tauri::command]
pub fn conversation_create(db: State<'_, Db>, provider_id: String, model: String) -> AppResult<Conversation> {
    gateway::validate_model(&provider_id, &model)?;
    db.conversation_create(&provider_id, &model)
}

#[tauri::command]
pub fn conversation_rename(db: State<'_, Db>, id: String, title: String) -> AppResult<()> {
    db.conversation_rename(&id, &title)
}

#[tauri::command]
pub fn conversation_set_model(db: State<'_, Db>, id: String, provider_id: String, model: String) -> AppResult<()> {
    gateway::validate_model(&provider_id, &model)?;
    db.conversation_set_model(&id, &provider_id, &model)
}

#[tauri::command]
pub fn conversation_delete(db: State<'_, Db>, id: String) -> AppResult<i64> {
    db.conversation_delete(&id)
}

#[tauri::command]
pub fn conversation_delete_all(db: State<'_, Db>) -> AppResult<i64> {
    db.conversations_delete_all()
}

#[tauri::command]
pub fn conversation_messages(db: State<'_, Db>, id: String) -> AppResult<Vec<Message>> {
    db.messages(&id)
}

// ---------- chat ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendResult {
    pub stream_id: String,
    pub user_message: Option<Message>,
    pub assistant_message: Message,
}

async fn start_stream(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    prompt: String,
    new_user_text: Option<String>,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    gateway::validate_model(&provider_id, &model)?;
    let db = app.state::<Db>();
    let (user, assistant) = db.begin_exchange(&conversation_id, new_user_text.as_deref(), &provider_id, &model)?;
    let force_error = db.setting_get("dev.mockError")?.as_deref() == Some("1");
    let stream_id = crate::storage::new_id();

    let (sid, mid, app2) = (stream_id.clone(), assistant.id.clone(), app.clone());
    tauri::async_runtime::spawn(async move {
        let db = app2.state::<Db>();
        let streams = app2.state::<Streams>();
        gateway::run_mock_stream(&db, &streams, sid, mid, model, prompt, force_error, on_event).await;
    });

    Ok(SendResult { stream_id, user_message: user, assistant_message: assistant })
}

#[tauri::command]
pub async fn chat_send(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    content: String,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let content = content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::Invalid("Message is empty.".into()));
    }
    if content.chars().count() > MAX_PROMPT_CHARS {
        return Err(AppError::Invalid("Message is too long.".into()));
    }
    start_stream(app, conversation_id, provider_id, model, content.clone(), Some(content), on_event).await
}

#[tauri::command]
pub async fn chat_regenerate(
    app: AppHandle,
    conversation_id: String,
    provider_id: String,
    model: String,
    on_event: Channel<ChatEvent>,
) -> AppResult<SendResult> {
    let prompt = app.state::<Db>().pop_last_assistant(&conversation_id)?;
    start_stream(app, conversation_id, provider_id, model, prompt, None, on_event).await
}

#[tauri::command]
pub fn chat_cancel(streams: State<'_, Streams>, stream_id: String) -> bool {
    streams.cancel(&stream_id)
}

#[tauri::command]
pub fn provider_list() -> Vec<ProviderInfo> {
    gateway::providers()
}

// ---------- credentials ----------

#[tauri::command]
pub fn credential_status(provider_id: String) -> AppResult<CredentialStatus> {
    security::status(&provider_id)
}

#[tauri::command]
pub fn credential_store(db: State<'_, Db>, provider_id: String, secret: String) -> AppResult<CredentialStatus> {
    security::store(&provider_id, &secret)?;
    db.provider_set_credential_ref(&provider_id, Some(&security::credential_ref(&provider_id)))?;
    db.audit("credential.store", &provider_id)?;
    security::status(&provider_id)
}

#[tauri::command]
pub fn credential_delete(db: State<'_, Db>, provider_id: String) -> AppResult<()> {
    security::delete(&provider_id)?;
    db.provider_set_credential_ref(&provider_id, None)?;
    db.audit("credential.delete", &provider_id)
}

// ---------- diagnostics / developer ----------

#[tauri::command]
pub fn diagnostics_run(db: State<'_, Db>) -> Vec<Check> {
    diagnostics::run(&db)
}

#[tauri::command]
pub fn scheduler_status() -> SchedulerStatus {
    scheduler::status()
}

#[tauri::command]
pub fn audit_recent(db: State<'_, Db>, limit: i64) -> AppResult<Vec<AuditEvent>> {
    db.audit_recent(limit)
}

/// Opens another Omnex workspace window. Built in Rust so every window shares
/// the main window's WebView2 browser arguments (mismatched arguments make
/// WebView2 refuse to create the second window).
#[tauri::command]
pub fn window_open(app: AppHandle) -> AppResult<String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let open = app.webview_windows().len();
    if open >= 6 {
        return Err(AppError::Invalid("Omnex allows up to 6 windows.".into()));
    }
    let label = format!("omnex-{}", &crate::storage::new_id()[..8]);
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html?window=secondary".into()))
        .title(format!("Omnex — Window {}", open + 1))
        .inner_size(1100.0, 760.0)
        .min_inner_size(700.0, 500.0)
        .additional_browser_args(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required",
        )
        .build()
        .map_err(|e| AppError::Invalid(e.to_string()))?;
    Ok(label)
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let dir = app.path().app_data_dir().map_err(|e| AppError::Invalid(e.to_string()))?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(|e| AppError::Invalid(e.to_string()))
}
