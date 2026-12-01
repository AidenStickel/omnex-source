//! Universal File Attachments (backlog 50). Files are chosen in a native
//! dialog opened by the backend (the frontend never supplies a path), copied
//! into the app-data `attachments` folder, and referenced by ID.

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

pub const MAX_BYTES: u64 = 20 * 1024 * 1024;
pub const MAX_TEXT_CHARS: usize = 200_000;

const TEXT_EXT: &[&str] = &[
    "txt", "md", "markdown", "csv", "tsv", "json", "xml", "yaml", "yml", "toml", "ini", "log", "html", "htm", "css", "js", "jsx",
    "ts", "tsx", "py", "rs", "go", "java", "kt", "c", "h", "cpp", "hpp", "cs", "rb", "php", "swift", "sql", "sh", "ps1", "bat",
];
const IMAGE_EXT: &[(&str, &str)] = &[("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("webp", "image/webp")];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentInfo {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub mime: String,
    pub size_bytes: i64,
}

pub fn classify(name: &str) -> Option<(&'static str, String)> {
    let ext = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
    if let Some((_, mime)) = IMAGE_EXT.iter().find(|(e, _)| *e == ext) {
        return Some(("image", (*mime).to_string()));
    }
    if TEXT_EXT.contains(&ext.as_str()) {
        return Some(("text", "text/plain".to_string()));
    }
    None
}

pub fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("attachments");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Copies a user-chosen file into storage and records it (not yet linked to a message).
pub fn import_file(app: &AppHandle, db: &Db, src: &Path) -> AppResult<AttachmentInfo> {
    let name = src.file_name().and_then(|n| n.to_str()).unwrap_or("file").to_string();
    let (kind, mime) = classify(&name).ok_or_else(|| AppError::Invalid(format!("{name}: unsupported file type. Use text, code or image files.")))?;
    let size = std::fs::metadata(src)?.len();
    if size > MAX_BYTES {
        return Err(AppError::Invalid(format!("{name} is larger than 20 MB.")));
    }
    let id = new_id();
    let safe: String = name.chars().map(|c| if c.is_alphanumeric() || ".-_".contains(c) { c } else { '_' }).collect();
    let dest = dir(app)?.join(format!("{id}-{safe}"));
    std::fs::copy(src, &dest)?;
    db.attachment_insert(&id, &name, kind, &mime, size as i64, &dest.display().to_string())?;
    Ok(AttachmentInfo { id, name, kind: kind.into(), mime, size_bytes: size as i64 })
}

#[tauri::command]
pub async fn attachments_pick(app: AppHandle) -> AppResult<Vec<AttachmentInfo>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Attach files")
        .add_filter("Text, code and images", &[TEXT_EXT, &IMAGE_EXT.iter().map(|(e, _)| *e).collect::<Vec<_>>()].concat())
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(vec![]) };
    let db = app.state::<Db>();
    let mut out = Vec::new();
    for f in files {
        let path = f.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        out.push(import_file(&app, &db, &path)?);
    }
    Ok(out)
}

/// 5.8 (N64): files dropped on the chat (paths from the window's drag-and-drop event).
#[tauri::command]
pub fn attachments_from_paths(app: AppHandle, paths: Vec<String>) -> AppResult<Vec<AttachmentInfo>> {
    let db = app.state::<Db>();
    let mut out = Vec::new();
    for p in paths.iter().take(20) {
        let path = PathBuf::from(p);
        if path.is_file() {
            out.push(import_file(&app, &db, &path)?);
        }
    }
    Ok(out)
}

/// 5.8 (N64): a pasted screenshot or image (base64), saved like any attachment.
#[tauri::command]
pub fn attachment_from_bytes(app: AppHandle, name: String, base64: String) -> AppResult<AttachmentInfo> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64.trim()).map_err(|_| AppError::Invalid("That image couldn't be read.".into()))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::Invalid("That image is too large (20 MB limit).".into()));
    }
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || ".-_".contains(*c)).take(60).collect();
    let tmp = std::env::temp_dir().join(format!("omnex-paste-{}-{}", uuid::Uuid::new_v4().simple(), if safe.is_empty() { "image.png".into() } else { safe }));
    std::fs::write(&tmp, &bytes)?;
    let out = import_file(&app, &app.state::<Db>(), &tmp);
    let _ = std::fs::remove_file(&tmp);
    out
}

/// Removes an attachment that was never sent.
#[tauri::command]
pub fn attachment_discard(db: tauri::State<'_, Db>, id: String) -> AppResult<()> {
    if let Some(path) = db.attachment_discard_pending(&id)? {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

/// Loaded content for building a provider request.
pub enum Loaded {
    Text { name: String, text: String },
    Image { media_type: String, base64: String },
}

pub fn load(path: &str, name: &str, kind: &str, mime: &str) -> AppResult<Loaded> {
    let bytes = std::fs::read(path)?;
    Ok(if kind == "image" {
        Loaded::Image { media_type: mime.to_string(), base64: base64::engine::general_purpose::STANDARD.encode(bytes) }
    } else {
        let mut text = String::from_utf8_lossy(&bytes).into_owned();
        if text.chars().count() > MAX_TEXT_CHARS {
            text = text.chars().take(MAX_TEXT_CHARS).collect::<String>() + "\n[...truncated by Omnex at 200,000 characters]";
        }
        Loaded::Text { name: name.to_string(), text }
    })
}

/// Deletes stored files (after their rows are gone). Missing files are ignored.
pub fn remove_files(paths: &[String]) {
    for p in paths {
        let _ = std::fs::remove_file(p);
    }
}

/// Startup cleanup: attachments picked but never sent within a day.
pub fn cleanup_stale(db: &Db) {
    if let Ok(paths) = db.stale_pending_attachments(now_ms() - 24 * 60 * 60 * 1000) {
        remove_files(&paths);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_types() {
        assert_eq!(classify("notes.MD").unwrap().0, "text");
        assert_eq!(classify("shot.PNG").unwrap(), ("image", "image/png".into()));
        assert!(classify("setup.exe").is_none());
        assert!(classify("noext").is_none());
    }
}
