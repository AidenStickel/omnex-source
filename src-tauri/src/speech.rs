//! 5.6 push-to-talk on the computer: speech to text, local first.
//! - Local: a whisper.cpp server on this computer (default
//!   http://127.0.0.1:8081/inference, loopback only). Audio never leaves it.
//! - Cloud (opt-in): OpenAI transcription with your key; blocked offline.
//!   Omnex never reads anything aloud (owner's choice).

use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const LOCAL_URL: &str = "speech.localUrl";
pub const ENGINE: &str = "speech.engine";
const DEFAULT_LOCAL: &str = "http://127.0.0.1:8081/inference";
const MAX_AUDIO: usize = 20 * 1024 * 1024;

pub(crate) fn local_url(db: &Db) -> AppResult<String> {
    let u = db.setting_get(LOCAL_URL)?.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_LOCAL.into());
    if !crate::providers::is_loopback(&u) {
        return Err(AppError::Invalid("The local speech server must be on this computer (localhost).".into()));
    }
    Ok(u)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechStatus {
    pub engine: String,
    pub local_ready: bool,
    pub cloud_ready: bool,
    pub local_url: String,
}

#[tauri::command]
pub async fn speech_status(app: AppHandle) -> AppResult<SpeechStatus> {
    let db = app.state::<Db>();
    let url = local_url(&db).unwrap_or_else(|_| DEFAULT_LOCAL.into());
    let port = reqwest::Url::parse(&url).ok().and_then(|u| u.port_or_known_default()).unwrap_or(8081);
    Ok(SpeechStatus {
        engine: db.setting_get(ENGINE)?.filter(|e| e == "cloud").unwrap_or_else(|| "local".into()),
        local_ready: crate::installs::port_open(port).await,
        cloud_ready: crate::providers::def("openai").and_then(|d| crate::gateway::key_for(&db, d).ok().flatten()).is_some(),
        local_url: url,
    })
}

/// Turns a WAV recording (base64) into text with the chosen engine.
#[tauri::command]
pub async fn speech_transcribe(app: AppHandle, wav_base64: String, engine: Option<String>) -> AppResult<String> {
    let db = app.state::<Db>();
    let wav = base64::engine::general_purpose::STANDARD.decode(wav_base64.trim()).map_err(|_| AppError::Invalid("The recording was damaged.".into()))?;
    if wav.len() < 44 || wav.len() > MAX_AUDIO || &wav[..4] != b"RIFF" {
        return Err(AppError::Invalid("The recording is empty or too long (20 MB limit).".into()));
    }
    let engine = engine.or_else(|| db.setting_get(ENGINE).ok().flatten()).unwrap_or_else(|| "local".into());
    let part = || reqwest::multipart::Part::bytes(wav.clone()).file_name("speech.wav").mime_str("audio/wav").expect("mime");
    let text = if engine == "cloud" {
        if crate::gateway::offline(&db) {
            return Err(AppError::Invalid("Cloud speech is off while offline mode is on. Use Local.".into()));
        }
        let def = crate::providers::def("openai").ok_or_else(|| AppError::Invalid("OpenAI isn't available.".into()))?;
        let key = crate::gateway::key_for(&db, def)?.ok_or_else(|| AppError::Invalid("Add an OpenAI API key in AI & Setup → Connections for cloud speech.".into()))?;
        let form = reqwest::multipart::Form::new().part("file", part()).text("model", "whisper-1");
        let r = crate::providers::http()
            .post("https://api.openai.com/v1/audio/transcriptions")
            .bearer_auth(key)
            .multipart(form)
            .timeout(Duration::from_secs(120))
            .send()
            .await
            .map_err(|e| AppError::Invalid(format!("Couldn't reach OpenAI: {e}")))?;
        let status = r.status();
        let v: Value = r.json().await.unwrap_or_default();
        if !status.is_success() {
            return Err(AppError::Invalid(v["error"]["message"].as_str().map(String::from).unwrap_or_else(|| format!("OpenAI answered {status}."))));
        }
        v["text"].as_str().unwrap_or("").to_string()
    } else {
        transcribe_local(&db, wav, 180).await?
    };
    let _ = db.audit("speech.transcribe", &engine);
    Ok(text.trim().to_string())
}

/// A WAV recording to text with the whisper.cpp server on this computer (never the cloud).
/// Also used by voice control's wake phrase check (voice.rs).
pub(crate) async fn transcribe_local(db: &Db, wav: Vec<u8>, timeout_secs: u64) -> AppResult<String> {
    let url = local_url(db)?;
    let part = reqwest::multipart::Part::bytes(wav).file_name("speech.wav").mime_str("audio/wav").expect("mime");
    // Speed: no timestamps, no temperature retries, and a fixed language (device.voice.language, default English;
    // "auto" lets whisper detect it). The server ignores options it doesn't know.
    let lang = db.setting_get("device.voice.language").ok().flatten().filter(|l| !l.trim().is_empty()).unwrap_or_else(|| "en".into());
    let mut form = reqwest::multipart::Form::new().part("file", part).text("response_format", "json").text("temperature", "0").text("temperature_inc", "0").text("no_timestamps", "true");
    if lang != "auto" {
        form = form.text("language", lang);
    }
    let r = crate::providers::http()
        .post(&url)
        .multipart(form)
        .timeout(Duration::from_secs(timeout_secs))
        .send()
        .await
        .map_err(|_| AppError::Invalid(format!("Speech to text isn't running on this PC (nothing answered at {url}). Open Installs → New PC setup to install whisper.cpp and its base.en model, then press Start speech server.")))?;
    if !r.status().is_success() {
        return Err(AppError::Invalid(format!("The local speech server answered {}.", r.status())));
    }
    let v: Value = r.json().await.unwrap_or_default();
    Ok(clean_transcript(v["text"].as_str().unwrap_or("")))
}

/// N207: whisper writes noise and silence as tags ("[BLANK_AUDIO]", "(wind blowing)", "*coughs*", "[Music]").
/// They are dropped, so a noisy recording with no words counts as nothing heard.
pub fn clean_transcript(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut close: Option<char> = None;
    for c in text.chars() {
        match close {
            Some(end) if c == end => close = None,
            Some(_) => {}
            None => match c {
                '[' => close = Some(']'),
                '(' => close = Some(')'),
                '*' => close = Some('*'),
                '♪' => {}
                _ => out.push(c),
            },
        }
    }
    let joined = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if joined.chars().any(char::is_alphanumeric) { joined } else { String::new() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noise_tags_are_dropped_and_noise_alone_is_nothing() {
        assert_eq!(clean_transcript(" [BLANK_AUDIO] "), "");
        assert_eq!(clean_transcript("(wind blowing) [Music] ♪ *coughs* ..."), "");
        assert_eq!(clean_transcript("[noise] What's the weather (static) today?"), "What's the weather today?");
        assert_eq!(clean_transcript(" Hello there. "), "Hello there.");
    }

    #[test]
    fn local_speech_server_must_be_on_this_computer() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(local_url(&db).unwrap(), DEFAULT_LOCAL);
        db.setting_set(LOCAL_URL, "http://10.0.0.5:8081/inference").unwrap();
        assert!(local_url(&db).is_err());
    }
}
