//! Small typed commands exposed to React. No arbitrary shell or filesystem
//! access is exposed (handbook step 3.02). Chat and provider commands live in
//! gateway.rs; attachments in attachments.rs.

use std::collections::BTreeMap;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::diagnostics::{self, Check};
use crate::error::{AppError, AppResult};
use crate::gateway::Streams;
use crate::providers;
use crate::scheduler::{self, SchedulerStatus};
use crate::security::{self, CredentialStatus};
use crate::storage::{AuditEvent, Conversation, Db, DbInfo, Message};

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
        data_dir: crate::versions::data_dir(app.path()).map(|p| p.display().to_string()).unwrap_or_default(),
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
    // Security-relevant switches have dedicated commands that also act on them.
    if key == "offline.enabled" {
        return Err(AppError::Invalid("Use the offline switch.".into()));
    }
    db.setting_set(&key, &value)
}

// ---------- conversations ----------

fn check_model(provider_id: &str, model: &str) -> AppResult<()> {
    if providers::def(provider_id).is_none() {
        return Err(AppError::Invalid("Unknown provider.".into()));
    }
    if model.trim().is_empty() || model.len() > 200 {
        return Err(AppError::Invalid("Invalid model.".into()));
    }
    Ok(())
}

#[tauri::command]
pub fn conversation_list(db: State<'_, Db>) -> AppResult<Vec<Conversation>> {
    db.conversations()
}

#[tauri::command]
pub fn conversation_create(db: State<'_, Db>, provider_id: String, model: String, project_id: Option<String>, temporary: Option<bool>) -> AppResult<Conversation> {
    check_model(&provider_id, &model)?;
    db.conversation_create_opts(project_id.as_deref().unwrap_or("default"), &provider_id, &model, temporary.unwrap_or(false))
}

/// 5.8 (N56): earlier answers in a chat (kept when you retry or edit).
#[tauri::command]
pub fn message_versions(db: State<'_, Db>, conversation_id: String) -> AppResult<Vec<crate::storage::MessageVersion>> {
    db.message_versions(&conversation_id)
}

/// 5.8 (N56): edit one of your messages; the app then asks for a new answer.
#[tauri::command]
pub fn message_edit(db: State<'_, Db>, conversation_id: String, message_id: String, content: String, confirmed_removed: Option<i64>) -> AppResult<()> {
    db.message_edit(&conversation_id, &message_id, &content, confirmed_removed)
}

/// 5.8 (N56): make an earlier answer the current one.
#[tauri::command]
pub fn version_restore(db: State<'_, Db>, conversation_id: String, version_id: String) -> AppResult<()> {
    db.version_restore(&conversation_id, &version_id)
}

/// 5.8: per-chat options (About you off, thinking level). Temporary is chosen when the chat is created.
#[tauri::command]
pub fn conversation_options(db: State<'_, Db>, id: String, about_off: Option<bool>, thinking: Option<String>) -> AppResult<()> {
    db.conversation_options(&id, None, about_off, thinking.as_deref())
}

/// 5.8 (N57): removes temporary chats except the one still open.
#[tauri::command]
pub fn temporary_purge(db: State<'_, Db>, keep: Option<String>) -> AppResult<usize> {
    db.purge_temporary(keep.as_deref())
}

#[tauri::command]
pub fn conversation_rename(db: State<'_, Db>, id: String, title: String) -> AppResult<()> {
    db.conversation_rename(&id, &title)
}

#[tauri::command]
pub fn conversation_set_model(db: State<'_, Db>, id: String, provider_id: String, model: String) -> AppResult<()> {
    check_model(&provider_id, &model)?;
    db.conversation_set_model(&id, &provider_id, &model)
}

#[tauri::command]
pub fn conversation_delete(db: State<'_, Db>, id: String) -> AppResult<i64> {
    let (n, paths) = db.conversation_delete(&id)?;
    crate::attachments::remove_files(&paths);
    Ok(n)
}

#[tauri::command]
pub fn conversation_delete_all(db: State<'_, Db>) -> AppResult<i64> {
    let (n, paths) = db.conversations_delete_all()?;
    crate::attachments::remove_files(&paths);
    Ok(n)
}

#[tauri::command]
pub fn conversation_messages(db: State<'_, Db>, id: String) -> AppResult<Vec<Message>> {
    db.messages(&id)
}

// ---------- credentials ----------

#[tauri::command]
pub fn credential_status(provider_id: String) -> AppResult<CredentialStatus> {
    security::status(&provider_id)
}

#[tauri::command]
pub fn credential_store(app: AppHandle, provider_id: String, secret: String) -> AppResult<CredentialStatus> {
    let db = app.state::<Db>();
    security::store(&provider_id, &secret)?;
    db.provider_set_credential_ref(&provider_id, Some(&security::credential_ref(&provider_id)))?;
    db.audit("credential.store", &provider_id)?;
    app.state::<crate::gateway::ModelCache>().0.lock().unwrap_or_else(|e| e.into_inner()).remove(provider_id.as_str());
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
/// 5.12 (CORE-06): async, because building a webview window in a synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn window_open(app: AppHandle) -> AppResult<String> {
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
    let dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(|e| AppError::Invalid(e.to_string()))
}
