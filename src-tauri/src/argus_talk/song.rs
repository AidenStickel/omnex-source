//! A local song for Argus to play (owner, 2026-12-27: "wake up, daddy's home" says "Welcome home, sir" and plays a
//! song). The window plays the bytes itself, so no player window opens. Only audio files, only up to 40 MB; the path
//! comes from the owner's own setting on this computer, picked with argus_song_pick (audio files only).

use std::path::Path;

use base64::Engine;

use crate::error::{AppError, AppResult};

const MAX_BYTES: u64 = 40 * 1024 * 1024;
const AUDIO: &[&str] = &["mp3", "wav", "ogg", "m4a", "flac", "aac", "opus"];

/// The MIME type for an allowed audio file, or an error in plain words.
pub fn audio_mime(path: &Path) -> AppResult<&'static str> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if !AUDIO.contains(&ext.as_str()) {
        return Err(AppError::Invalid("That isn't an audio file (MP3, WAV, OGG, M4A, FLAC, AAC or Opus).".into()));
    }
    Ok(match ext.as_str() {
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "m4a" | "aac" => "audio/mp4",
        _ => "audio/flac",
    })
}

/// The song as base64 plus its MIME type.
#[tauri::command]
pub fn argus_song(path: String) -> AppResult<(String, String)> {
    let p = Path::new(path.trim());
    let mime = audio_mime(p)?;
    let meta = std::fs::metadata(p).map_err(|_| AppError::Invalid(format!("I can't find the song at {}.", p.display())))?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err(AppError::Invalid("The song must be an audio file of 40 MB or less.".into()));
    }
    let bytes = std::fs::read(p).map_err(|e| AppError::Invalid(format!("I couldn't read the song: {e}")))?;
    Ok((base64::engine::general_purpose::STANDARD.encode(bytes), mime.to_string()))
}

/// The settings card's "Choose song…": a native file dialog for audio files only. None when cancelled.
#[tauri::command]
pub async fn argus_song_pick(app: tauri::AppHandle) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let picked = app.dialog().file().set_title("Choose the welcome song").add_filter("Audio", AUDIO).blocking_pick_file();
        Ok(picked.and_then(|p| p.into_path().ok()).map(|p| p.display().to_string()))
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_audio_files_are_read() {
        assert_eq!(audio_mime(Path::new("C:/music/song.MP3")).unwrap(), "audio/mpeg");
        assert!(audio_mime(Path::new("C:/Windows/notepad.exe")).is_err());
        assert!(argus_song("C:/nope/missing.mp3".into()).is_err());
        let dir = std::env::temp_dir().join(format!("argus-song-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("hi.wav");
        std::fs::write(&f, b"RIFF0000WAVE").unwrap();
        let (b64, mime) = argus_song(f.display().to_string()).unwrap();
        assert_eq!(mime, "audio/wav");
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(b64).unwrap(), b"RIFF0000WAVE");
        std::fs::remove_dir_all(&dir).ok();
    }
}
