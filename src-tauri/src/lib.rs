mod attachments;
mod commands;
mod context;
mod diagnostics;
mod error;
mod firewall;
mod gateway;
mod pricing;
mod providers;
mod scheduler;
mod security;
mod storage;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let db = storage::Db::open(&dir)?;
            let recovered = db.recover_interrupted()?;
            attachments::cleanup_stale(&db);
            db.audit("app.start", &format!("v{} (recovered {recovered} interrupted streams)", app.package_info().version))?;
            app.manage(db);
            app.manage(gateway::Streams::default());
            app.manage(gateway::ModelCache::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::settings_get_all,
            commands::settings_set,
            commands::conversation_list,
            commands::conversation_create,
            commands::conversation_rename,
            commands::conversation_set_model,
            commands::conversation_delete,
            commands::conversation_delete_all,
            commands::conversation_messages,
            commands::credential_status,
            commands::credential_store,
            commands::credential_delete,
            commands::diagnostics_run,
            commands::scheduler_status,
            commands::audit_recent,
            commands::open_data_dir,
            commands::window_open,
            gateway::provider_status_list,
            gateway::provider_models,
            gateway::provider_set_endpoint,
            gateway::chat_preflight,
            gateway::chat_send,
            gateway::chat_regenerate,
            gateway::chat_cancel,
            gateway::usage_summary,
            gateway::offline_set,
            attachments::attachments_pick,
            attachments::attachment_discard,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Omnex");
}
