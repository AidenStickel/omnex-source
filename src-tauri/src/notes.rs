//! 5.8.4 (N127): Notes on every device. Plain notes with an optional checklist,
//! pins and attached files. Both tables sync through the private server like
//! every other synced table (stored as plain rows there, as the owner chose);
//! attached files travel through the server's file storage like chat
//! attachments. The phone reads and writes the same rows (mobile/lib/notes.dart).

use std::path::{Path, PathBuf};

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

pub const CHANGED: &str = "omnex://notes-changed";
const MAX_BODY: usize = 200_000;
const MAX_ITEMS: usize = 300;
/// Same limit the sync server takes for one file.
const MAX_FILE: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CheckItem {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteFile {
    pub id: String,
    pub note_id: String,
    pub name: String,
    pub mime: String,
    pub size: i64,
    /// False until the file has arrived from another device.
    pub present: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub items: Vec<CheckItem>,
    pub pinned: bool,
    /// Name of the device that last changed it.
    pub device: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub files: Vec<NoteFile>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteInput {
    pub id: Option<String>,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub items: Vec<CheckItem>,
    #[serde(default)]
    pub pinned: bool,
}

/// Parses the stored checklist, tolerating rows written by older or other clients.
pub fn parse_items(raw: &str) -> Vec<CheckItem> {
    serde_json::from_str::<Vec<serde_json::Value>>(raw)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| {
            let text = v.get("text")?.as_str()?.to_string();
            Some(CheckItem {
                id: v.get("id").and_then(|x| x.as_str()).map(String::from).unwrap_or_else(new_id),
                text,
                done: v.get("done").and_then(|x| x.as_bool()).unwrap_or(false),
            })
        })
        .collect()
}

pub fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "json" => "application/json",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

/// File name safe for the notes folder.
pub fn safe_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() || ".-_".contains(c) { c } else { '_' }).take(80).collect();
    if s.is_empty() { "file".into() } else { s }
}

pub fn files_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("note-files");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

impl Db {
    fn note_files_for(&self, c: &rusqlite::Connection, note_id: &str) -> AppResult<Vec<NoteFile>> {
        let mut st = c.prepare("SELECT id, note_id, name, mime, size, path, created_at FROM note_files WHERE note_id = ?1 ORDER BY created_at")?;
        let rows = st
            .query_map([note_id], |r| {
                let path: String = r.get(5)?;
                Ok(NoteFile {
                    id: r.get(0)?,
                    note_id: r.get(1)?,
                    name: r.get(2)?,
                    mime: r.get(3)?,
                    size: r.get(4)?,
                    present: !path.is_empty() && Path::new(&path).exists(),
                    created_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Pinned first, then newest.
    pub fn notes_list(&self) -> AppResult<Vec<Note>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, title, body, items, pinned, device, created_at, updated_at FROM notes ORDER BY pinned DESC, updated_at DESC")?;
            let base = st
                .query_map([], |r| {
                    Ok(Note {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        body: r.get(2)?,
                        items: parse_items(&r.get::<_, String>(3)?),
                        pinned: r.get::<_, i64>(4)? != 0,
                        device: r.get(5)?,
                        created_at: r.get(6)?,
                        updated_at: r.get(7)?,
                        files: vec![],
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let mut out = Vec::with_capacity(base.len());
            for mut n in base {
                n.files = self.note_files_for(c, &n.id)?;
                out.push(n);
            }
            Ok(out)
        })
    }

    pub fn note_get(&self, id: &str) -> AppResult<Note> {
        self.notes_list()?.into_iter().find(|n| n.id == id).ok_or_else(|| AppError::Invalid("Note not found.".into()))
    }

    pub fn note_save(&self, input: &NoteInput, device: &str) -> AppResult<Note> {
        if input.body.len() > MAX_BODY {
            return Err(AppError::Invalid("This note is too long (200 KB limit).".into()));
        }
        let items: Vec<CheckItem> = input
            .items
            .iter()
            .take(MAX_ITEMS)
            .map(|i| CheckItem { id: if i.id.is_empty() { new_id() } else { i.id.clone() }, text: i.text.chars().take(500).collect(), done: i.done })
            .collect();
        let title: String = input.title.trim().chars().take(200).collect();
        let id = input.id.clone().filter(|s| !s.is_empty()).unwrap_or_else(new_id);
        let now = now_ms();
        let items_json = serde_json::to_string(&items).unwrap_or_else(|_| "[]".into());
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO notes (id, title, body, items, pinned, device, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body, items = excluded.items, pinned = excluded.pinned,
                 device = excluded.device, updated_at = excluded.updated_at",
                params![id, title, input.body, items_json, input.pinned as i64, device, now],
            )?;
            Ok(())
        })?;
        self.note_get(&id)
    }

    /// Deletes the note and its files; returns the local file paths to remove.
    pub fn note_delete(&self, id: &str) -> AppResult<Vec<String>> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            let paths: Vec<String> = {
                let mut st = tx.prepare("SELECT path FROM note_files WHERE note_id = ?1")?;
                st.query_map([id], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?
            };
            tx.execute("DELETE FROM note_files WHERE note_id = ?1", [id])?;
            tx.execute("DELETE FROM notes WHERE id = ?1", [id])?;
            tx.commit()?;
            Ok(paths)
        })
    }

    pub fn note_file_insert(&self, note_id: &str, id: &str, name: &str, size: i64, path: &str) -> AppResult<NoteFile> {
        let now = now_ms();
        self.with_conn(|c| {
            let exists: Option<String> = c.query_row("SELECT id FROM notes WHERE id = ?1", [note_id], |r| r.get(0)).optional()?;
            if exists.is_none() {
                return Err(AppError::Invalid("Save the note first.".into()));
            }
            c.execute(
                "INSERT INTO note_files (id, note_id, name, mime, size, path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, note_id, name, mime_for(name), size, path, now],
            )?;
            // Touch the note so other devices re-sort it.
            c.execute("UPDATE notes SET updated_at = ?2 WHERE id = ?1", params![note_id, now])?;
            Ok(())
        })?;
        Ok(NoteFile { id: id.into(), note_id: note_id.into(), name: name.into(), mime: mime_for(name).into(), size, present: true, created_at: now })
    }

    pub fn note_file_path(&self, id: &str) -> AppResult<(String, String)> {
        self.with_conn(|c| Ok(c.query_row("SELECT path, name FROM note_files WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?))?
            .ok_or_else(|| AppError::Invalid("File not found.".into()))
    }

    pub fn note_file_delete(&self, id: &str) -> AppResult<Option<String>> {
        self.with_conn(|c| {
            let p: Option<String> = c.query_row("SELECT path FROM note_files WHERE id = ?1", [id], |r| r.get(0)).optional()?;
            c.execute("DELETE FROM note_files WHERE id = ?1", [id])?;
            Ok(p)
        })
    }
}

pub(crate) fn changed(app: &AppHandle) {
    let _ = app.emit(CHANGED, ());
    crate::cloud::sync_now(app.clone());
}

fn import(app: &AppHandle, note_id: &str, src: &Path) -> AppResult<NoteFile> {
    let meta = std::fs::metadata(src)?;
    if meta.len() > MAX_FILE {
        return Err(AppError::Invalid(format!("{} is larger than 50 MB.", src.display())));
    }
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into());
    let id = new_id();
    let dest = files_dir(app)?.join(format!("{id}-{}", safe_name(&name)));
    std::fs::copy(src, &dest)?;
    app.state::<Db>().note_file_insert(note_id, &id, &name, meta.len() as i64, &dest.display().to_string())
}

#[tauri::command]
pub fn notes_list(db: tauri::State<'_, Db>) -> AppResult<Vec<Note>> {
    db.notes_list()
}

#[tauri::command]
pub fn note_save(app: AppHandle, note: NoteInput) -> AppResult<Note> {
    let n = app.state::<Db>().note_save(&note, &crate::mobile::device_name())?;
    changed(&app);
    Ok(n)
}

#[tauri::command]
pub fn note_delete(app: AppHandle, id: String) -> AppResult<()> {
    for p in app.state::<Db>().note_delete(&id)? {
        let _ = std::fs::remove_file(p);
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn note_attach(app: AppHandle, note_id: String) -> AppResult<Vec<NoteFile>> {
    let Some(files) = app.dialog().file().set_title("Attach files to this note").blocking_pick_files() else { return Ok(vec![]) };
    let mut out = Vec::new();
    for f in files {
        let path = f.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        out.push(import(&app, &note_id, &path)?);
    }
    changed(&app);
    Ok(out)
}

/// Files dropped on a note (paths from the window's drag-and-drop event).
#[tauri::command]
pub async fn note_attach_paths(app: AppHandle, note_id: String, paths: Vec<String>) -> AppResult<Vec<NoteFile>> {
    // 5.12 (CORE-09): up to 20 files of 50 MB are copied off the main thread.
    crate::error::blocking(move || {
        let mut out = Vec::new();
        for p in paths.iter().take(20) {
            let path = PathBuf::from(p);
            if path.is_file() {
                out.push(import(&app, &note_id, &path)?);
            }
        }
        changed(&app);
        Ok(out)
    })
    .await
}

#[tauri::command]
pub fn note_file_remove(app: AppHandle, id: String) -> AppResult<()> {
    if let Some(p) = app.state::<Db>().note_file_delete(&id)? {
        let _ = std::fs::remove_file(p);
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn note_file_open(app: AppHandle, id: String) -> AppResult<()> {
    let (path, _) = app.state::<Db>().note_file_path(&id)?;
    if path.is_empty() || !Path::new(&path).exists() {
        return Err(AppError::Invalid("This file hasn't arrived from the other device yet.".into()));
    }
    app.opener().open_path(path, None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

/// A small picture as a data URL for the note's thumbnail (images up to 8 MB).
#[tauri::command]
pub fn note_file_preview(db: tauri::State<'_, Db>, id: String) -> AppResult<Option<String>> {
    use base64::Engine;
    let (path, name) = db.note_file_path(&id)?;
    let mime = mime_for(&name);
    if !mime.starts_with("image/") || path.is_empty() {
        return Ok(None);
    }
    match std::fs::metadata(&path) {
        Ok(m) if m.len() <= 8 * 1024 * 1024 => {}
        _ => return Ok(None),
    }
    let bytes = std::fs::read(&path)?;
    Ok(Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_save_list_pin_and_delete() {
        let db = Db::open_in_memory().unwrap();
        let a = db.note_save(&NoteInput { id: None, title: "Idea".into(), body: "Ship notes".into(), items: vec![], pinned: false }, "PC").unwrap();
        let b = db
            .note_save(
                &NoteInput { id: None, title: "".into(), body: "".into(), items: vec![CheckItem { id: "".into(), text: "milk".into(), done: false }], pinned: true },
                "PC",
            )
            .unwrap();
        assert!(!b.items[0].id.is_empty());
        let list = db.notes_list().unwrap();
        assert_eq!(list[0].id, b.id, "pinned notes come first");
        assert_eq!(list[1].title, "Idea");
        db.note_file_insert(&a.id, "f1", "pic.png", 10, "").unwrap();
        assert_eq!(db.note_get(&a.id).unwrap().files[0].mime, "image/png");
        assert!(!db.note_get(&a.id).unwrap().files[0].present);
        db.note_delete(&a.id).unwrap();
        assert_eq!(db.notes_list().unwrap().len(), 1);
        assert!(db.note_file_path("f1").is_err(), "files go with the note");
    }

    #[test]
    fn checklist_parsing_is_tolerant() {
        let items = parse_items(r#"[{"text":"a","done":true},{"id":"x","text":"b"},{"bad":1}]"#);
        assert_eq!(items.len(), 2);
        assert!(items[0].done && !items[0].id.is_empty());
        assert_eq!(items[1].id, "x");
        assert!(parse_items("not json").is_empty());
    }

    #[test]
    fn notes_sync_and_files_are_safe() {
        assert!(crate::sync::TABLES.iter().any(|(t, _, _)| *t == "notes"));
        assert!(crate::sync::TABLES.iter().any(|(t, _, _)| *t == "note_files"));
        assert_eq!(safe_name("a b/c.png"), "a_b_c.png");
        assert_eq!(mime_for("X.JPG"), "image/jpeg");
    }
}
