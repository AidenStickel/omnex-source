//! Camera / webcam (spec docs/superpowers/specs/2026-12-26-camera.md). The webcam itself runs in the window
//! (getUserMedia, MediaPipe in WebAssembly); this side keeps what the window can't: the recordings folder
//! (default Videos\Omnex, a folder the owner picks, never synced), writing clips, photos, scans and captions
//! into it, the list the Camera page and the Library show, and the small local vision models (downloaded once
//! through the Downloads tracker, checked against their SHA-256).
//!
//! - files.rs: names, kinds and the folder listing (plain rules, tested).
//! - models.rs: the vision models (face detector, hand landmarker, face landmarker for expressions, pose).
//! - handscreen.rs: hands on screen (glowing hands over every monitor that move, resize, minimize and close windows).
//! - handkeys.rs: the hands on update's right-click, wheel, zoom and keys (through handscreen_input's op word).
//! - handsnap.rs: hands on screen's snaps (full screen on a monitor, halves, quarters, normal size).
//! - mouse.rs: the hands-free mouse (moves and clicks the real cursor on Windows, only while armed).
//! - snap.rs, snap_live.rs, snap_uia.rs: snap to buttons (the cursor eased onto the control it is near; Windows).
//! - phone_cam.rs: the phone as a second camera (JPEG pictures over the live link, kept in memory only).
//! - cloud.rs: a cloud vision model looks at a camera picture only when that feature's setting allows it.

pub mod cloud;
pub mod files;
pub mod handkeys;
pub mod handscreen;
pub mod handsnap;
#[cfg(target_os = "macos")]
pub mod mac;
pub mod macmap;
pub mod models;
pub mod mouse;
pub mod phone_cam;
pub mod snap;
pub mod snap_live;
#[cfg(windows)]
pub mod snap_uia;

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// The picked folder (a `device.` key: it belongs to this computer and never syncs).
pub const FOLDER_SETTING: &str = "device.camera.folder";

pub(crate) fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

/// The picked folder, else Videos\Omnex (else the app data folder when Windows has no Videos folder).
pub fn folder(app: &AppHandle) -> AppResult<PathBuf> {
    let picked = app.state::<Db>().setting_get(FOLDER_SETTING)?.filter(|s| !s.trim().is_empty());
    let videos = app.path().video_dir().ok();
    let data = crate::versions::data_dir(app.path()).ok();
    files::folder_or_default(picked.as_deref(), videos.as_deref(), data.as_deref()).ok_or_else(|| err("There's no folder for camera files."))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    pub path: String,
    pub picked: bool,
}

#[tauri::command]
pub fn camera_folder(app: AppHandle) -> AppResult<FolderInfo> {
    let picked = app.state::<Db>().setting_get(FOLDER_SETTING)?.is_some_and(|s| !s.trim().is_empty());
    Ok(FolderInfo { path: folder(&app)?.display().to_string(), picked })
}

/// Picks a new folder (None = cancelled), or `reset` goes back to Videos\Omnex.
#[tauri::command]
pub async fn camera_folder_pick(app: AppHandle, reset: Option<bool>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    if reset == Some(true) {
        app.state::<Db>().setting_set(FOLDER_SETTING, "")?;
        return Ok(Some(folder(&app)?.display().to_string()));
    }
    let a = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || a.dialog().file().set_title("Folder for camera recordings and photos").blocking_pick_folder().and_then(|f| f.into_path().ok()))
        .await
        .map_err(|e| err(e.to_string()))?;
    let Some(p) = picked else { return Ok(None) };
    let s = p.display().to_string();
    app.state::<Db>().setting_set(FOLDER_SETTING, &s)?;
    Ok(Some(s))
}

/// Every camera file in the folder (clips, photos, scans, captions), newest first.
#[tauri::command]
pub async fn camera_files(app: AppHandle) -> AppResult<Vec<files::CamFile>> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || files::list(&dir)).await.map_err(|e| err(e.to_string()))
}

/// Writes into the folder. The body is the raw bytes; headers: `x-name` (URL-encoded file name) and `x-append`
/// ("1" adds to the end: a recording arrives a few seconds at a time). Returns the file's full path.
#[tauri::command]
pub async fn camera_write(app: AppHandle, request: tauri::ipc::Request<'_>) -> AppResult<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err(err("Send the file as bytes.")) };
    let h = request.headers();
    let name = h.get("x-name").and_then(|v| v.to_str().ok()).map(files::url_decode).unwrap_or_default();
    let append = h.get("x-append").and_then(|v| v.to_str().ok()) == Some("1");
    let dir = folder(&app)?;
    let bytes = bytes.clone();
    let path = tauri::async_runtime::spawn_blocking(move || files::write(&dir, &name, &bytes, append)).await.map_err(|e| err(e.to_string()))??;
    Ok(path.display().to_string())
}

/// Opens a camera file (only files inside the folder) or, without a name, the folder itself.
#[tauri::command]
pub fn camera_open(app: AppHandle, name: Option<String>, reveal: Option<bool>) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let dir = folder(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| err(e.to_string()))?;
    let target = match name.as_deref().filter(|n| !n.is_empty()) {
        Some(n) if files::safe_name(n) => dir.join(n),
        Some(_) => return Err(err("That isn't a camera file.")),
        None => dir.clone(),
    };
    if reveal == Some(true) && target != dir {
        return app.opener().reveal_item_in_dir(&target).map_err(|e| err(e.to_string()));
    }
    app.opener().open_path(target.display().to_string(), None::<&str>).map_err(|e| err(e.to_string()))
}

/// Reads a camera file back (a photo or scan for show-and-ask, Notes or a preview). Limited to 40 MB.
#[tauri::command]
pub async fn camera_read(app: AppHandle, name: String) -> AppResult<tauri::ipc::Response> {
    if !files::safe_name(&name) {
        return Err(err("That isn't a camera file."));
    }
    let p: PathBuf = folder(&app)?.join(&name);
    let bytes = tauri::async_runtime::spawn_blocking(move || read_limited(&p, 40 * 1024 * 1024)).await.map_err(|e| err(e.to_string()))??;
    Ok(tauri::ipc::Response::new(bytes))
}

fn read_limited(p: &Path, max: u64) -> AppResult<Vec<u8>> {
    let len = std::fs::metadata(p).map_err(|_| err("That file is gone."))?.len();
    if len > max {
        return Err(err("That file is too big to open here."));
    }
    std::fs::read(p).map_err(|e| err(e.to_string()))
}
