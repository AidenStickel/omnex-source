//! Voice library: the backend half (the merging, filters and voice commands are in src/lib/voice/library.ts).
//! - Reads the voice lab's library file (library.json) from the path saved on this computer
//!   (device.voice.libraryPath; default G:\OmnexWork\voicelab\voices\characters\library.json on Windows).
//! - Serves preview files safely: only audio files inside the library file's folder, never `..` or links out.
//! - Asks the local speech servers (Orpheus, Chatterbox) for their voices with metadata (GET /v1/voices) and
//!   fetches their preview clips. Servers must be on this computer; nothing leaves the PC.

use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// Per computer (device.* never syncs).
pub const LIBRARY_PATH_KEY: &str = "device.voice.libraryPath";
#[cfg(windows)]
pub const DEFAULT_LIBRARY: &str = r"G:\OmnexWork\voicelab\voices\characters\library.json";
#[cfg(not(windows))]
pub const DEFAULT_LIBRARY: &str = "";
const MAX_LIBRARY: u64 = 4 * 1024 * 1024;
const MAX_PREVIEW: u64 = 20 * 1024 * 1024;
const MAX_VOICE_LIST: usize = 2 * 1024 * 1024;
const MAX_STREAM: usize = 60 * 1024 * 1024;
const MAX_SAY: usize = 2_500;

/// The library file: the saved setting, or the default. A folder means its library.json.
pub fn library_file(setting: Option<&str>) -> PathBuf {
    let s = setting.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(DEFAULT_LIBRARY);
    let p = PathBuf::from(s.trim_matches('"'));
    let is_json = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("json"));
    if is_json || s.is_empty() { p } else { p.join("library.json") }
}

fn audio_mime(p: &Path) -> Option<&'static str> {
    match p.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "wav" => Some("audio/wav"),
        "mp3" => Some("audio/mpeg"),
        "ogg" | "opus" => Some("audio/ogg"),
        "flac" => Some("audio/flac"),
        _ => None,
    }
}

/// A preview file named in the library, only if it is an audio file inside the library's folder.
/// Relative names are read from that folder; `..`, other drives and links that lead out are refused.
pub fn safe_preview(library: &Path, preview: &str) -> Result<PathBuf, String> {
    let preview = preview.trim();
    if preview.is_empty() || preview.contains('\0') {
        return Err("This voice has no preview file.".into());
    }
    let dir = library.parent().ok_or("The voice library folder wasn't found.")?;
    let root = dir.canonicalize().map_err(|_| "The voice library folder wasn't found.".to_string())?;
    let p = Path::new(preview);
    let candidate = if p.is_absolute() { p.to_path_buf() } else { dir.join(p) };
    let full = candidate.canonicalize().map_err(|_| "The preview file wasn't found.".to_string())?;
    if !full.starts_with(&root) {
        return Err("Preview files must be inside the voice library folder.".into());
    }
    if audio_mime(&full).is_none() {
        return Err("Preview files must be WAV, MP3, OGG or FLAC.".into());
    }
    if !full.is_file() {
        return Err("The preview file wasn't found.".into());
    }
    Ok(full)
}

/// A speech server's preview address: a path on the same server ("/v1/voices/char:x/preview"), or a full
/// address on that same server. Anything else is refused.
pub fn server_preview_url(base: &str, path: &str) -> Result<String, String> {
    let path = path.trim();
    let rel = if let Some(rest) = path.strip_prefix(base) {
        rest
    } else if path.contains("://") {
        return Err("Previews must come from the same speech server.".into());
    } else {
        path
    };
    if !rel.starts_with('/') || rel.starts_with("//") || rel.contains("..") || rel.contains('\\') || rel.contains('@') || rel.chars().any(char::is_whitespace) {
        return Err("That preview address isn't allowed.".into());
    }
    Ok(format!("{base}{rel}"))
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn saved_path(app: &AppHandle) -> PathBuf {
    let db = app.state::<Db>();
    library_file(db.setting_get(LIBRARY_PATH_KEY).ok().flatten().as_deref())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryRead {
    pub path: String,
    pub found: bool,
    /// The file as JSON; the window checks every entry (library.ts parseLibrary).
    pub raw: Option<Value>,
    pub error: Option<String>,
}

/// Reads the library file. A missing file isn't an error: the library then shows Kokoro and server voices.
pub fn read_library(path: &Path) -> LibraryRead {
    let shown = path.display().to_string();
    let none = |error: Option<String>| LibraryRead { path: shown.clone(), found: false, raw: None, error };
    if path.as_os_str().is_empty() {
        return none(None);
    }
    let Ok(meta) = std::fs::metadata(path) else { return none(None) };
    if !meta.is_file() {
        return none(Some("That path is a folder without a library.json.".into()));
    }
    if meta.len() > MAX_LIBRARY {
        return none(Some("The library file is too big (over 4 MB).".into()));
    }
    match std::fs::read_to_string(path).map_err(|e| e.to_string()).and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())) {
        Ok(v) => LibraryRead { path: shown, found: true, raw: Some(v), error: None },
        Err(e) => none(Some(format!("The library file couldn't be read: {e}"))),
    }
}

#[tauri::command]
pub async fn voice_library_read(app: AppHandle) -> AppResult<LibraryRead> {
    let path = saved_path(&app);
    tauri::async_runtime::spawn_blocking(move || read_library(&path)).await.map_err(|e| AppError::Invalid(e.to_string()))
}

/// A preview file from the library folder, as a data URL to play.
#[tauri::command]
pub async fn voice_library_preview(app: AppHandle, preview: String) -> AppResult<String> {
    let lib = saved_path(&app);
    let file = safe_preview(&lib, &preview).map_err(AppError::Invalid)?;
    let mime = audio_mime(&file).unwrap_or("audio/wav");
    if std::fs::metadata(&file)?.len() > MAX_PREVIEW {
        return Err(AppError::Invalid("The preview file is too big.".into()));
    }
    Ok(data_url(mime, &std::fs::read(&file)?))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerVoices {
    pub ready: bool,
    /// The server's answer to GET /v1/voices (any shape; library.ts parseServerVoices reads it).
    pub raw: Option<Value>,
}

/// Whether the speech server answers, and its voice list with whatever details it gives.
#[tauri::command]
pub async fn voice_server_voices(url: String) -> AppResult<ServerVoices> {
    let base = crate::voice::server_base(&url).map_err(AppError::Invalid)?;
    let port = reqwest::Url::parse(&base).ok().and_then(|u| u.port_or_known_default()).unwrap_or(80);
    if !crate::installs::port_open(port).await {
        return Ok(ServerVoices { ready: false, raw: None });
    }
    for path in ["/v1/voices", "/v1/audio/voices", "/voices"] {
        if let Ok(r) = crate::providers::http().get(format!("{base}{path}")).timeout(Duration::from_secs(4)).send().await
            && r.status().is_success()
            && let Ok(bytes) = r.bytes().await
            && bytes.len() <= MAX_VOICE_LIST
            && let Ok(v) = serde_json::from_slice::<Value>(&bytes)
        {
            return Ok(ServerVoices { ready: true, raw: Some(v) });
        }
    }
    Ok(ServerVoices { ready: true, raw: None })
}

/// A preview clip from the speech server, as a data URL to play.
#[tauri::command]
pub async fn voice_server_preview(url: String, path: String) -> AppResult<String> {
    let base = crate::voice::server_base(&url).map_err(AppError::Invalid)?;
    let full = server_preview_url(&base, &path).map_err(AppError::Invalid)?;
    let r = crate::providers::http().get(&full).timeout(Duration::from_secs(30)).send().await.map_err(|_| AppError::Invalid(format!("The speech server at {base} didn't answer.")))?;
    if !r.status().is_success() {
        return Err(AppError::Invalid(format!("The speech server answered {} for the preview.", r.status())));
    }
    let mime = r.headers().get("content-type").and_then(|h| h.to_str().ok()).filter(|m| m.starts_with("audio/")).map(str::to_string).ok_or_else(|| AppError::Invalid("The preview isn't audio.".into()))?;
    let bytes = r.bytes().await.map_err(|e| AppError::Invalid(format!("The preview didn't arrive: {e}")))?;
    if bytes.len() as u64 > MAX_PREVIEW || bytes.len() < 44 {
        return Err(AppError::Invalid("The preview is empty or too big.".into()));
    }
    Ok(data_url(&mime, &bytes))
}

/// The request for a streamed reply (OpenAI speech API plus "stream": true).
pub fn stream_body(voice: &str, text: &str, speed: f64) -> Value {
    let text: String = text.trim().chars().take(MAX_SAY).collect();
    json!({ "model": "tts-1", "input": text, "voice": voice.trim(), "response_format": "wav", "speed": speed.clamp(0.5, 2.0), "stream": true })
}

#[derive(Serialize, Clone)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SpeechEvent {
    /// The answer's format, and the gated API's quality check (x-gate, x-attempts) when it sends them.
    Start { mime: String, gate: Option<String>, attempts: Option<String> },
    Chunk { b64: String },
}

/// One reply from a local speech server, streamed to the window as it arrives, so playback starts at once
/// (the gated clone API on 8095 starts in about half a second). Nothing is saved; nothing leaves the PC.
#[tauri::command]
pub async fn voice_speak_stream(url: String, voice: String, text: String, speed: f64, on_event: Channel<SpeechEvent>, tone: Option<String>) -> AppResult<()> {
    let base = crate::voice::server_base(&url).map_err(AppError::Invalid)?;
    if text.trim().is_empty() {
        return Err(AppError::Invalid("Nothing to say.".into()));
    }
    // Justin's voice on demand: load the model first when it was unloaded for being idle (clone_voice).
    let clone = crate::clone_voice::is_clone_target(&base, &voice);
    let _use = clone.then(|| crate::clone_voice::Use::begin(true));
    if clone {
        crate::clone_voice::get_ready(&base, &voice, &text, tone.as_deref(), false).await.map_err(AppError::Invalid)?;
    }
    let mut r = crate::providers::http()
        .post(format!("{base}/v1/audio/speech"))
        .json(&{
            let mut b = stream_body(&voice, &text, speed);
            crate::voice::with_tone(&mut b, tone.as_deref());
            b
        })
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|_| AppError::Invalid(format!("The speech server at {base} didn't answer.")))?;
    let status = r.status();
    if !status.is_success() {
        let msg = r.text().await.unwrap_or_default();
        return Err(AppError::Invalid(format!("The speech server answered {status}: {}", msg.chars().take(160).collect::<String>())));
    }
    let header = |k: &str| r.headers().get(k).and_then(|h| h.to_str().ok()).map(|s| s.chars().take(80).collect::<String>());
    let mime = header("content-type").filter(|m| m.starts_with("audio/")).unwrap_or_else(|| "audio/wav".into());
    let (gate, attempts) = (header("x-gate"), header("x-attempts"));
    on_event.send(SpeechEvent::Start { mime, gate, attempts }).map_err(|e| AppError::Invalid(e.to_string()))?;
    let mut total = 0usize;
    while let Some(chunk) = r.chunk().await.map_err(|e| AppError::Invalid(format!("The speech server's audio stopped: {e}")))? {
        total += chunk.len();
        if total > MAX_STREAM {
            return Err(AppError::Invalid("The speech server sent too much audio.".into()));
        }
        // The window stopped listening (speech was cut off): stop reading.
        if on_event.send(SpeechEvent::Chunk { b64: base64::engine::general_purpose::STANDARD.encode(&chunk) }).is_err() {
            break;
        }
    }
    if total == 0 {
        return Err(AppError::Invalid("The speech server sent no audio.".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vlib-{name}-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn library_path_comes_from_the_setting_or_the_default() {
        assert_eq!(library_file(Some(r"D:\voices\library.json")), PathBuf::from(r"D:\voices\library.json"));
        assert_eq!(library_file(Some("  \"/x/My.JSON\" ")), PathBuf::from("/x/My.JSON"));
        assert_eq!(library_file(Some("/x/characters")), PathBuf::from("/x/characters").join("library.json"), "a folder means its library.json");
        assert_eq!(library_file(None), PathBuf::from(DEFAULT_LIBRARY));
        assert_eq!(library_file(Some("   ")), PathBuf::from(DEFAULT_LIBRARY));
        assert!(LIBRARY_PATH_KEY.starts_with("device."), "remembered per computer");
    }

    #[test]
    fn previews_are_served_only_from_inside_the_library_folder() {
        let root = temp("prev");
        let lib_dir = root.join("characters");
        std::fs::create_dir_all(lib_dir.join("previews")).unwrap();
        let lib = lib_dir.join("library.json");
        std::fs::write(&lib, "[]").unwrap();
        std::fs::write(lib_dir.join("previews").join("noir.wav"), b"RIFF0000WAVE").unwrap();
        std::fs::write(lib_dir.join("notes.txt"), b"hi").unwrap();
        std::fs::write(root.join("secret.wav"), b"RIFF0000WAVE").unwrap();

        let ok = safe_preview(&lib, "previews/noir.wav").unwrap();
        assert!(ok.ends_with("noir.wav"));
        // An absolute path inside the folder is fine too.
        assert!(safe_preview(&lib, &lib_dir.join("previews").join("noir.wav").display().to_string()).is_ok());

        for bad in ["../secret.wav", "previews/../../secret.wav", "..\\secret.wav", "notes.txt", "previews/missing.wav", "", "previews/noir.wav\0"] {
            assert!(safe_preview(&lib, bad).is_err(), "{bad:?} must be refused");
        }
        assert!(safe_preview(&lib, &root.join("secret.wav").display().to_string()).is_err(), "absolute path outside");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_missing_or_broken_library_file_is_not_an_error() {
        let root = temp("read");
        let missing = read_library(&root.join("nope.json"));
        assert!(!missing.found && missing.error.is_none());
        let bad = root.join("bad.json");
        std::fs::write(&bad, "{ not json").unwrap();
        let r = read_library(&bad);
        assert!(!r.found && r.error.is_some());
        let good = root.join("library.json");
        std::fs::write(&good, "\u{feff}{\"voices\":[{\"id\":\"noir\"}]}").unwrap();
        let r = read_library(&good);
        assert!(r.found);
        assert_eq!(r.raw.unwrap()["voices"][0]["id"], "noir");
        assert!(!read_library(&root).found, "a folder isn't a file");
        assert!(!read_library(Path::new("")).found);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn streamed_replies_ask_for_a_stream_and_clamp_speed_and_length() {
        let b = stream_body(" clone:omnex-justin ", &"a".repeat(MAX_SAY + 50), 9.0);
        assert_eq!(b["stream"], true);
        assert_eq!(b["voice"], "clone:omnex-justin");
        assert_eq!(b["speed"], 2.0);
        assert_eq!(b["response_format"], "wav");
        assert_eq!(b["input"].as_str().unwrap().chars().count(), MAX_SAY);
        let e = serde_json::to_value(SpeechEvent::Start { mime: "audio/wav".into(), gate: Some("pass".into()), attempts: Some("1".into()) }).unwrap();
        assert_eq!(e["kind"], "start");
        assert_eq!(e["gate"], "pass");
        assert_eq!(serde_json::to_value(SpeechEvent::Chunk { b64: "AA==".into() }).unwrap()["kind"], "chunk");
    }

    #[test]
    fn server_previews_stay_on_the_same_server() {
        let base = "http://127.0.0.1:8091";
        assert_eq!(server_preview_url(base, "/v1/voices/char:noir/preview").unwrap(), "http://127.0.0.1:8091/v1/voices/char:noir/preview");
        assert_eq!(server_preview_url(base, "http://127.0.0.1:8091/previews/noir.wav").unwrap(), "http://127.0.0.1:8091/previews/noir.wav");
        for bad in ["https://evil.example/x.wav", "//evil.example/x.wav", "/../etc/passwd", "previews/x.wav", "/a b.wav", "@evil/x", "http://127.0.0.1:8092/x.wav", "http://127.0.0.1:8091@evil.example/x"] {
            assert!(server_preview_url(base, bad).is_err(), "{bad}");
        }
    }
}
