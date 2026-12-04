//! 5.9: results of the code runner (charts, tables, printed output and the files the AI made:
//! Word, Excel, PowerPoint, PDF and more), kept per answer in `<data>/outputs/<message id>/`
//! so they show again when the chat is reopened.

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

const MAX_FILE: usize = 50 * 1024 * 1024;
const MAX_TOTAL: usize = 200 * 1024 * 1024;

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

pub fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("outputs");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Message ids are uuids; anything else could escape the folder.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A safe file name: no folders, no reserved characters, never empty or hidden.
pub fn safe_name(name: &str) -> String {
    // Plain split (not Path::file_name): same on Windows and macOS, and "a:b" is not a drive.
    let base = name.rsplit(['/', '\\']).next().unwrap_or("file");
    let s: String = base.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).take(120).collect();
    let s = s.trim().trim_start_matches('.').to_string();
    if s.is_empty() { "file".into() } else { s }
}

#[derive(Deserialize)]
pub struct InFile {
    pub name: String,
    pub mime: String,
    pub base64: String,
}

#[derive(Deserialize)]
pub struct RunIn {
    pub code: String,
    pub stdout: String,
    pub tables: Value,
    pub error: Option<String>,
    pub ms: i64,
    pub charts: Vec<String>,
    pub files: Vec<InFile>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OutFile {
    pub name: String,
    pub mime: String,
    pub path: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RunOut {
    pub code: String,
    pub stdout: String,
    pub tables: Value,
    pub error: Option<String>,
    pub ms: i64,
    pub charts: Vec<String>,
    pub files: Vec<OutFile>,
    pub at: i64,
}

/// Picks "name (2).ext" when a name is taken.
fn unique(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join(name);
    if !p.exists() {
        return p;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) => (s.to_string(), format!(".{e}")),
        None => (name.to_string(), String::new()),
    };
    (2..1000).map(|i| dir.join(format!("{stem} ({i}){ext}"))).find(|p| !p.exists()).unwrap_or(p)
}

/// Stores one run's results for an answer (replacing an earlier run of the same answer).
#[tauri::command]
pub fn run_store(app: AppHandle, message_id: String, run: RunIn) -> AppResult<RunOut> {
    if !valid_id(&message_id) {
        return Err(err("Unknown answer."));
    }
    let d = dir(&app)?.join(&message_id);
    if d.exists() {
        std::fs::remove_dir_all(&d)?;
    }
    std::fs::create_dir_all(&d)?;
    let b64 = base64::engine::general_purpose::STANDARD;
    let mut total = 0usize;
    let mut charts = Vec::new();
    for (i, c) in run.charts.iter().take(12).enumerate() {
        let bytes = b64.decode(c).map_err(|_| err("A chart could not be saved."))?;
        total += bytes.len();
        let p = d.join(format!("chart-{}.png", i + 1));
        std::fs::write(&p, bytes)?;
        charts.push(p.display().to_string());
    }
    let mut files = Vec::new();
    for f in run.files.iter().take(20) {
        let bytes = b64.decode(&f.base64).map_err(|_| err("A file could not be saved."))?;
        if bytes.len() > MAX_FILE {
            return Err(err(format!("{} is larger than 50 MB.", f.name)));
        }
        total += bytes.len();
        if total > MAX_TOTAL {
            return Err(err("This run made more than 200 MB of files."));
        }
        let p = unique(&d, &safe_name(&f.name));
        std::fs::write(&p, &bytes)?;
        files.push(OutFile { name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), mime: f.mime.chars().take(120).collect(), path: p.display().to_string(), size: bytes.len() as u64 });
    }
    let out = RunOut {
        code: run.code.chars().take(200_000).collect(),
        stdout: run.stdout.chars().take(200_000).collect(),
        tables: run.tables,
        error: run.error,
        ms: run.ms,
        charts,
        files,
        at: crate::storage::now_ms(),
    };
    std::fs::write(d.join("result.json"), serde_json::to_vec(&out).map_err(|e| err(e.to_string()))?)?;
    Ok(out)
}

/// An answer's stored results, if it has any.
#[tauri::command]
pub fn run_load(app: AppHandle, message_id: String) -> AppResult<Option<RunOut>> {
    if !valid_id(&message_id) {
        return Ok(None);
    }
    let p = dir(&app)?.join(&message_id).join("result.json");
    Ok(std::fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()))
}

/// A path inside the outputs folder, or an error.
fn inside(app: &AppHandle, path: &str) -> AppResult<PathBuf> {
    let root = dir(app)?.canonicalize()?;
    let p = Path::new(path).canonicalize().map_err(|_| err("That file is gone."))?;
    if !p.starts_with(&root) || !p.is_file() {
        return Err(err("That file isn't one Omnex made."));
    }
    Ok(p)
}

/// Opens an output with its usual app (Word, Excel...).
#[tauri::command]
pub fn output_open(app: AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = inside(&app, &path)?;
    app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| err(e.to_string()))
}

/// Saves a copy of an output where you choose.
#[tauri::command]
pub async fn output_save_as(app: AppHandle, path: String) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let src = inside(&app, &path)?;
        let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into());
        let Some(dest) = app.dialog().file().set_title("Save file").set_file_name(&name).blocking_save_file() else { return Ok(None) };
        let dest = dest.into_path().map_err(|e| err(e.to_string()))?;
        std::fs::copy(&src, &dest)?;
        Ok(Some(dest.display().to_string()))
    })
    .await
    .map_err(|e| err(e.to_string()))?
}

/// Bytes of an output (base64), e.g. to attach it to the next message.
#[tauri::command]
pub fn output_attach(app: AppHandle, path: String) -> AppResult<crate::attachments::AttachmentInfo> {
    let p = inside(&app, &path)?;
    let db = app.state::<crate::storage::Db>();
    crate::attachments::import_file(&app, &db, &p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_ids_are_safe() {
        assert_eq!(safe_name("../../evil.docx"), "evil.docx");
        assert_eq!(safe_name("a:b*c?.xlsx"), "a_b_c_.xlsx");
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name(""), "file");
        assert!(valid_id("0f9a-11"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
    }

    #[test]
    fn unique_names() {
        let d = std::env::temp_dir().join(format!("omnex-out-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("report.docx"), b"x").unwrap();
        assert_eq!(unique(&d, "report.docx").file_name().unwrap().to_string_lossy(), "report (2).docx");
        assert_eq!(unique(&d, "new.pdf").file_name().unwrap().to_string_lossy(), "new.pdf");
        let _ = std::fs::remove_dir_all(&d);
    }
}
