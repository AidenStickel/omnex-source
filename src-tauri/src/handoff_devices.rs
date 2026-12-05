//! 5.9 (phone parity): hand a chat between PC and phone, and send files between devices.
//! - PC → phone: "Continue on phone" sends a notice; tapping it on the phone opens that chat (chats sync).
//! - Phone → PC: the phone asks the PC (control "openChat") to bring Omnex forward on that chat.
//! - Files: "Send files to my phone" puts them in a synced note ("📎 From <PC>"), which every device
//!   gets with its files; a notice says they arrived. The phone sends files to the PC with Share → Omnex.

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const OPEN_CHAT_EVENT: &str = "omnex://open-chat";

/// Sends a "continue on your phone" notice for a chat. The notice carries the chat id in its
/// provider field (the phone opens that chat when you tap it).
#[tauri::command]
pub fn handoff_to_phone(app: AppHandle, conversation_id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let c = db.conversation(&conversation_id)?;
    if c.temporary {
        return Err(AppError::Invalid("Temporary chats stay on this device.".into()));
    }
    crate::notify::push_with("handoff", "Continue on your phone", &format!("Tap to open \"{}\".", c.title.chars().take(80).collect::<String>()), Some(&conversation_id), None, false);
    let _ = db.audit("handoff.phone", &conversation_id);
    Ok(())
}

/// The phone asked to continue a chat here: bring Omnex forward on it.
pub fn open_chat_here(app: &AppHandle, conversation_id: &str) -> AppResult<()> {
    app.state::<Db>().conversation(conversation_id)?;
    crate::desktop::show_main(app);
    app.emit_to("main", OPEN_CHAT_EVENT, json!({ "id": conversation_id })).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Picks files and sends them to your other devices as a synced note.
#[tauri::command]
pub async fn send_files_to_phone(app: AppHandle) -> AppResult<usize> {
    let a = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        a.dialog().file().set_title("Send files to your phone").blocking_pick_files()
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?;
    let Some(files) = picked else { return Ok(0) };
    let paths: Vec<String> = files.into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.display().to_string()).take(20).collect();
    if paths.is_empty() {
        return Ok(0);
    }
    let names: Vec<String> = paths.iter().filter_map(|p| std::path::Path::new(p).file_name().map(|n| n.to_string_lossy().into_owned())).collect();
    let note = crate::notes::note_save(
        app.clone(),
        crate::notes::NoteInput { id: None, title: format!("📎 From {}", crate::mobile::device_name()), body: format!("Sent to your devices: {}", names.join(", ")), items: vec![], pinned: true },
    )?;
    let sent = crate::notes::note_attach_paths(app.clone(), note.id.clone(), paths).await?;
    crate::notify::push_with("files", "Files sent to your phone", &format!("{} file(s) are in Notes on your other devices: {}", sent.len(), names.join(", ")), None, None, false);
    Ok(sent.len())
}
