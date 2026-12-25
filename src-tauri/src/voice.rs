//! Voice control ("like a Jarvis"): the backend half. The microphone, the command list and the
//! actions run in the window (src/components/VoiceControl.tsx, src/lib/voice/*); this file does what
//! needs keys or a network:
//! - Wake phrase check: short clips go to the whisper.cpp server on this computer only. There is no
//!   cloud path here on purpose: audio never leaves the PC while Omnex waits for the wake phrase.
//! - Understanding: a request the built-in commands don't know goes to the AI the owner picked (local or
//!   cloud) through the same checks as chat (offline switch, budget, privacy firewall, keys).
//! - Speaking: cloud voices (ElevenLabs or OpenAI). This computer's voices play in the window instead.
//!   Replies are not saved.
//! - Saving a command's recording only when the owner turned that on (off by default).

use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::providers::Kind;
use crate::storage::Db;

/// 8 seconds of 16 kHz mono 16-bit audio, plus the WAV header.
const MAX_WAKE_CLIP: usize = 8 * 16_000 * 2 + 44;
const MAX_CLIP: usize = 20 * 1024 * 1024;
/// The spoken request plus the screen's button labels (built by buildUnderstandUser in commands.ts).
const MAX_REQUEST: usize = 8_000;
const MAX_SYSTEM: usize = 24_000;
const MAX_SAY: usize = 2_500;
pub const SAVE_AUDIO: &str = "device.voice.saveAudio";
/// Voice Studio's "Make this my default voice".
const EL_DEFAULT_VOICE: &str = "voice.defaultVoice";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub offline: bool,
    pub local_hearing: bool,
    pub local_url: String,
    pub openai_key: bool,
    pub elevenlabs_key: bool,
}

fn openai_key(db: &Db) -> Option<String> {
    crate::providers::def("openai").and_then(|d| crate::gateway::key_for(db, d).ok().flatten())
}

fn elevenlabs_connected() -> bool {
    crate::security::read("elevenlabs").ok().flatten().is_some_and(|k| !k.trim().is_empty()) || std::env::var("ELEVENLABS_API_KEY").is_ok_and(|k| !k.trim().is_empty())
}

/// What voice control can use on this computer right now (no key values, only whether they exist).
#[tauri::command]
pub async fn voice_status(app: AppHandle) -> AppResult<VoiceStatus> {
    let db = app.state::<Db>();
    let url = crate::speech::local_url(&db).unwrap_or_default();
    let port = reqwest::Url::parse(&url).ok().and_then(|u| u.port_or_known_default());
    let local_hearing = match port {
        Some(p) => crate::installs::port_open(p).await,
        None => false,
    };
    Ok(VoiceStatus { offline: crate::gateway::offline(&db), local_hearing, local_url: url, openai_key: openai_key(&db).is_some(), elevenlabs_key: elevenlabs_connected() })
}

/// A base64 WAV from the window, checked for size and header.
pub fn decode_wav(b64: &str, max: usize) -> AppResult<Vec<u8>> {
    let wav = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("The recording was damaged.".into()))?;
    if wav.len() < 44 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err(AppError::Invalid("The recording is empty or not a WAV file.".into()));
    }
    if wav.len() > max {
        return Err(AppError::Invalid("The recording is too long.".into()));
    }
    Ok(wav)
}

/// Wake phrase check: a short clip to text, on this computer only. Not written to the audit log
/// (it runs every time someone speaks while Omnex listens for the wake phrase).
#[tauri::command]
pub async fn voice_wake_check(app: AppHandle, wav_base64: String) -> AppResult<String> {
    let wav = decode_wav(&wav_base64, MAX_WAKE_CLIP)?;
    let db = app.state::<Db>();
    crate::speech::transcribe_local(&db, wav, 30).await
}

/// Which understanding AI may run: "local" must really be on this computer, "cloud" is blocked offline.
pub fn check_understand(engine: &str, kind: Kind, offline: bool) -> Result<(), String> {
    match engine {
        "local" if kind == Kind::Cloud => Err("The local AI for voice control must run on this computer. Pick a local model in Settings → General → Voice control.".into()),
        "local" => Ok(()),
        "cloud" if offline => Err("Offline mode is on, so voice control can't use a cloud AI.".into()),
        "cloud" => Ok(()),
        _ => Err("Unknown voice control engine.".into()),
    }
}

/// Splits "providerId::model".
pub fn split_model_key(key: &str) -> Option<(&str, &str)> {
    let (p, m) = key.split_once("::")?;
    (!p.trim().is_empty() && !m.trim().is_empty()).then_some((p.trim(), m.trim()))
}

/// Turns a spoken request into an action plan with the chosen AI. Returns the AI's raw answer; the
/// window checks it against the action list (unknown or malformed actions are rejected there).
#[tauri::command]
pub async fn voice_understand(app: AppHandle, model_key: String, engine: String, system: String, text: String) -> AppResult<String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(AppError::Invalid("Nothing was heard.".into()));
    }
    if text.chars().count() > MAX_REQUEST || system.chars().count() > MAX_SYSTEM {
        return Err(AppError::Invalid("That request is too long for voice control.".into()));
    }
    let (pid, model) = split_model_key(&model_key).ok_or_else(|| AppError::Invalid("Pick an AI for voice control in Settings → General → Voice control.".into()))?;
    {
        let db = app.state::<Db>();
        let d = crate::providers::def(pid).ok_or_else(|| AppError::Invalid("That AI isn't available.".into()))?;
        let kind = crate::providers::effective_kind(d, &crate::gateway::endpoint(&db, d), model);
        check_understand(&engine, kind, crate::gateway::offline(&db)).map_err(AppError::Invalid)?;
        // Which engine and AI, never what was said.
        let _ = db.audit("voice.understand", &format!("{engine} {pid}"));
    }
    let (answer, _) = crate::gateway::one_shot(&app, "", pid, model, &system, &text, false).await?;
    Ok(answer)
}

/// Whether a cloud voice may speak: never offline, and only with its key.
pub fn check_tts(service: &str, offline: bool, has_key: bool) -> Result<(), String> {
    if offline {
        return Err("Offline mode is on, so replies use this computer's voices.".into());
    }
    match (service, has_key) {
        ("elevenlabs", true) | ("openai", true) => Ok(()),
        ("elevenlabs", false) => Err("Connect ElevenLabs first: Accounts → ElevenLabs.".into()),
        ("openai", false) => Err("Add an OpenAI API key in AI & Setup → Connections for OpenAI voices.".into()),
        _ => Err("Unknown voice service.".into()),
    }
}

/// Speaks a reply with a cloud voice and returns it as a data URL to play. Nothing is saved.
#[tauri::command]
pub async fn voice_speak(app: AppHandle, text: String, service: String) -> AppResult<String> {
    let text: String = text.trim().chars().take(MAX_SAY).collect();
    if text.is_empty() {
        return Err(AppError::Invalid("Nothing to say.".into()));
    }
    let (offline, firewall, openai, el_voice) = {
        let db = app.state::<Db>();
        (crate::gateway::offline(&db), crate::gateway::firewall_on(&db), openai_key(&db), db.setting_get(EL_DEFAULT_VOICE).ok().flatten().filter(|v| !v.trim().is_empty()))
    };
    let has_key = if service == "openai" { openai.is_some() } else { elevenlabs_connected() };
    check_tts(&service, offline, has_key).map_err(AppError::Invalid)?;
    // The privacy firewall applies to voice like any other cloud request.
    if firewall && let Some(hit) = crate::firewall::scan(&text).into_iter().next() {
        return Err(AppError::Invalid(format!("The privacy firewall kept this reply on this computer: it looks like it contains a {}.", hit.label.to_lowercase())));
    }
    let bytes = if service == "openai" {
        let key = openai.unwrap_or_default();
        let r = crate::providers::http()
            .post("https://api.openai.com/v1/audio/speech")
            .bearer_auth(key)
            .json(&json!({ "model": "tts-1", "voice": "alloy", "input": text, "response_format": "mp3" }))
            .timeout(Duration::from_secs(60))
            .send()
            .await
            .map_err(|e| AppError::Invalid(format!("Couldn't reach OpenAI: {e}")))?;
        let status = r.status();
        if !status.is_success() {
            let v: Value = r.json().await.unwrap_or_default();
            return Err(AppError::Invalid(v["error"]["message"].as_str().map(String::from).unwrap_or_else(|| format!("OpenAI answered {status}."))));
        }
        r.bytes().await.map_err(|e| AppError::Invalid(format!("OpenAI's audio didn't arrive: {e}")))?
    } else {
        let key = crate::elevenlabs::key()?;
        let voice = match el_voice {
            Some(v) => v,
            None => crate::elevenlabs::el_voices().await?.into_iter().next().map(|v| v.voice_id).ok_or_else(|| AppError::Invalid("No ElevenLabs voice yet. Open Voice Studio.".into()))?,
        };
        let voice: String = voice.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        let r = crate::elevenlabs::client(60)?
            .post(format!("https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128"))
            .header("xi-api-key", key)
            .json(&json!({ "text": text, "model_id": "eleven_flash_v2_5" }))
            .send()
            .await
            .map_err(crate::elevenlabs::net)?;
        let status = r.status().as_u16();
        if !(200..300).contains(&status) {
            let body = r.text().await.unwrap_or_default();
            return Err(AppError::Invalid(crate::elevenlabs::explain(status, &body)));
        }
        crate::metrics::add(crate::storage::now_ms(), "elevenlabs", "default", "voice.chars", text.chars().count() as f64, "elevenlabs");
        r.bytes().await.map_err(crate::elevenlabs::net)?
    };
    Ok(format!("data:audio/mpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

/// Recordings are kept only when the owner turned "Keep recordings" on.
pub fn may_save(setting: Option<&str>) -> bool {
    setting == Some("1")
}

/// Keeps a command's recording in the Omnex data folder (voice/commands) when the owner turned that on.
/// Returns the file's path, or nothing when saving is off.
#[tauri::command]
pub fn voice_save_clip(app: AppHandle, wav_base64: String) -> AppResult<Option<String>> {
    let db = app.state::<Db>();
    if !may_save(db.setting_get(SAVE_AUDIO)?.as_deref()) {
        return Ok(None);
    }
    let wav = decode_wav(&wav_base64, MAX_CLIP)?;
    let dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("voice").join("commands");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{}.wav", chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")));
    std::fs::write(&path, wav)?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(len: usize) -> String {
        let mut b = vec![0u8; len.max(44)];
        b[..4].copy_from_slice(b"RIFF");
        b[8..12].copy_from_slice(b"WAVE");
        base64::engine::general_purpose::STANDARD.encode(b)
    }

    #[test]
    fn wake_clips_must_be_short_wav_files() {
        assert!(decode_wav(&wav(1000), MAX_WAKE_CLIP).is_ok());
        assert!(decode_wav(&wav(MAX_WAKE_CLIP + 1), MAX_WAKE_CLIP).is_err());
        assert!(decode_wav("not base64!!", MAX_WAKE_CLIP).is_err());
        assert!(decode_wav(&base64::engine::general_purpose::STANDARD.encode([0u8; 100]), MAX_WAKE_CLIP).is_err());
        assert!(decode_wav("", MAX_WAKE_CLIP).is_err());
    }

    #[test]
    fn local_understanding_must_stay_on_this_computer() {
        assert!(check_understand("local", Kind::Local, false).is_ok());
        assert!(check_understand("local", Kind::Local, true).is_ok());
        assert!(check_understand("local", Kind::Mock, true).is_ok());
        assert!(check_understand("local", Kind::Cloud, false).is_err(), "a cloud model can't pose as the local engine");
    }

    #[test]
    fn offline_mode_blocks_cloud_understanding() {
        assert!(check_understand("cloud", Kind::Cloud, false).is_ok());
        assert!(check_understand("cloud", Kind::Cloud, true).is_err());
        assert!(check_understand("anything", Kind::Local, false).is_err());
    }

    #[test]
    fn cloud_voices_need_a_key_and_no_offline_mode() {
        assert!(check_tts("elevenlabs", false, true).is_ok());
        assert!(check_tts("openai", false, true).is_ok());
        assert!(check_tts("elevenlabs", true, true).is_err());
        assert!(check_tts("openai", false, false).is_err());
        assert!(check_tts("elevenlabs", false, false).is_err());
        assert!(check_tts("robot", false, true).is_err());
    }

    #[test]
    fn model_keys_split_into_provider_and_model() {
        assert_eq!(split_model_key("ollama::llama3.2:3b"), Some(("ollama", "llama3.2:3b")));
        assert_eq!(split_model_key("openai::gpt-4o-mini"), Some(("openai", "gpt-4o-mini")));
        assert_eq!(split_model_key("ollama::"), None);
        assert_eq!(split_model_key("nothing"), None);
        assert_eq!(split_model_key("::x"), None);
    }

    #[test]
    fn recordings_are_saved_only_when_turned_on() {
        assert!(!may_save(None));
        assert!(!may_save(Some("0")));
        assert!(!may_save(Some("")));
        assert!(may_save(Some("1")));
        let db = Db::open_in_memory().unwrap();
        assert!(!may_save(db.setting_get(SAVE_AUDIO).unwrap().as_deref()), "off by default");
    }
}
