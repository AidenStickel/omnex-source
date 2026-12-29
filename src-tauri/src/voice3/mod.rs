//! Voice control 3: the backend half.
//! - `hearing`: speech to text on this computer. NVIDIA Parakeet TDT 0.6B v2 (int8) in the official
//!   sherpa-onnx websocket server first (measured on this PC: 154 ms median for a short command, 88.5% of
//!   clean commands exactly right against 78.8% for whisper base.en at 494 ms), whisper.cpp as the fallback,
//!   with the owner's words (app names, facts, learned commands) as hotwords / a vocabulary prompt.
//! - `stream`: live partial words from the streaming Nemotron model (sherpa-onnx online server).
//! - `context`: what is happening on the PC (media playing or paused, the app in front, what's open) for the
//!   meaning ladder.
//! - `embed`: phrase vectors from the embedding model in LM Studio, for meaning-match.
//! - `windows`: closing apps gracefully (several windows, unsaved work), what's open, PC status, the latest
//!   download, finding a file, snapping windows, what's playing, playing music. Never kills a program.
//! - A small per-device store (voice3/<kind>.json in the Omnex data folder, never synced) for what voice
//!   control learns: corrections, phrasings, the mistake log, facts, favorites, timers.

pub mod context;
pub mod embed;
pub mod extras;
pub mod hearing;
pub mod stream;
pub mod windows;

#[cfg(test)]
mod tests;

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

/// What may be kept, and how big each file may get.
/// "meanings": the meaning-match index (int8 vectors); "brainmodel": the owner's own small model;
/// "quiz": practice wordings kept by "train yourself"; "drafts": new abilities waiting for the owner's OK.
pub const KINDS: &[&str] = &["brain", "scorecard", "voicetest", "meanings", "brainmodel", "quiz", "drafts"];
pub const MAX_STORE: usize = 4 * 1024 * 1024;

pub fn data_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("voice3");
    std::fs::create_dir_all(&d).map_err(|e| AppError::Invalid(format!("Couldn't make the voice folder: {e}")))?;
    Ok(d)
}

/// Kinds kept per person (calibration profiles, "it's Sam"): "<kind>@<profile id>"; the owner keeps the plain kind.
pub const PROFILE_KINDS: &[&str] = &["brain", "scorecard", "voicetest"];

fn profile_id_ok(p: &str) -> bool {
    !p.is_empty() && p.len() <= 24 && p.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// The file for a kind, refusing anything not on the list (no paths from the window).
pub fn store_path(dir: &std::path::Path, kind: &str) -> Result<PathBuf, String> {
    let ok = match kind.split_once('@') {
        None => KINDS.contains(&kind),
        Some((base, who)) => PROFILE_KINDS.contains(&base) && profile_id_ok(who),
    };
    if !ok {
        return Err("Unknown voice store.".into());
    }
    Ok(dir.join(format!("{kind}.json")))
}

pub fn store_write(dir: &std::path::Path, kind: &str, json: &str) -> Result<(), String> {
    if json.len() > MAX_STORE {
        return Err("The voice memory is too big to save.".into());
    }
    serde_json::from_str::<serde_json::Value>(json).map_err(|_| "The voice memory isn't valid JSON.".to_string())?;
    let p = store_path(dir, kind)?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

pub fn store_read(dir: &std::path::Path, kind: &str) -> Result<String, String> {
    let p = store_path(dir, kind)?;
    Ok(std::fs::read_to_string(p).unwrap_or_default())
}

/// Reads a kind (no `json`) or saves it (with `json`, returns "").
#[tauri::command]
pub async fn voice3_store(app: AppHandle, kind: String, json: Option<String>) -> AppResult<String> {
    let dir = data_dir(&app)?;
    match json {
        Some(j) => store_write(&dir, &kind, &j).map(|_| String::new()),
        None => store_read(&dir, &kind),
    }
    .map_err(AppError::Invalid)
}

/// Start Menu app names (for "Did you mean open Notepad?") plus Windows' built-in programs.
#[tauri::command]
pub async fn voice3_app_names() -> AppResult<Vec<String>> {
    Ok(tokio::task::spawn_blocking(windows::app_names).await.unwrap_or_default())
}

// ---------- "Record my voice" (Phase 2): the owner's own clips for measuring and tuning hearing ----------

/// Per computer: where the owner's recordings go (default G:\OmnexWork\voice-data\owner when G: exists).
pub const VOICE_DATA_SETTING: &str = "device.voice.dataDir";

#[derive(serde::Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceData {
    pub dir: String,
    pub clips: usize,
    pub seconds: f64,
}

fn voice_data_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let db = app.state::<crate::storage::Db>();
    let picked = db.setting_get(VOICE_DATA_SETTING).ok().flatten().filter(|s| !s.trim().is_empty()).map(PathBuf::from);
    let g = PathBuf::from(r"G:\OmnexWork");
    let d = picked.unwrap_or_else(|| if g.is_dir() { g.join("voice-data").join("owner") } else { data_dir(app).map(|d| d.join("voice-data")).unwrap_or_default() });
    std::fs::create_dir_all(d.join("clips")).map_err(|e| AppError::Invalid(format!("Couldn't make the recordings folder: {e}")))?;
    Ok(d)
}

/// A clip's file name from the window: letters, digits and dashes only.
pub fn clip_name(name: &str) -> Option<String> {
    let n: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(60).collect();
    (!n.is_empty()).then_some(n)
}

/// Saves one clip and keeps manifest.json in the voice test's format ([{file, text, voice, noisy}]).
pub fn save_clip(dir: &std::path::Path, name: &str, wav: &[u8], text: &str) -> Result<VoiceData, String> {
    let n = clip_name(name).ok_or("Bad clip name.")?;
    let file = dir.join("clips").join(format!("{n}.wav"));
    std::fs::write(&file, wav).map_err(|e| e.to_string())?;
    let mpath = dir.join("manifest.json");
    let mut list: Vec<serde_json::Value> = std::fs::read_to_string(&mpath).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    list.retain(|v| v["file"].as_str() != Some(&file.display().to_string()));
    list.push(serde_json::json!({ "file": file.display().to_string(), "text": text.trim(), "voice": "owner", "noisy": false }));
    std::fs::write(&mpath, serde_json::to_string_pretty(&list).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(data_status(dir))
}

pub fn data_status(dir: &std::path::Path) -> VoiceData {
    let list: Vec<serde_json::Value> = std::fs::read_to_string(dir.join("manifest.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let seconds = list.iter().filter_map(|v| std::fs::metadata(v["file"].as_str()?).ok()).map(|m| m.len().saturating_sub(44) as f64 / 32_000.0).sum();
    VoiceData { dir: dir.display().to_string(), clips: list.len(), seconds }
}

/// The recordings so far; with a clip (name, WAV, text) it is saved first.
#[tauri::command]
pub async fn voice3_data(app: AppHandle, name: Option<String>, wav_base64: Option<String>, text: Option<String>) -> AppResult<VoiceData> {
    let dir = voice_data_dir(&app)?;
    match (name, wav_base64) {
        (Some(n), Some(w)) => {
            let wav = crate::voice::decode_wav(&w, 20 * 16_000 * 2 + 44)?;
            save_clip(&dir, &n, &wav, &text.unwrap_or_default()).map_err(AppError::Invalid)
        }
        _ => Ok(data_status(&dir)),
    }
}
