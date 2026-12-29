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
    // Voice control 3: Parakeet (port 8083) hears too.
    let local_hearing = match port {
        Some(p) => crate::installs::port_open(p).await,
        None => false,
    } || crate::installs::port_open(crate::voice3::hearing::PARAKEET_PORT).await;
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
    // Fast Brain step 1: a local Ollama model gets its own 4096 context (argus_talk::intent::ask_once).
    if pid == "ollama" {
        return crate::argus_talk::intent::ask_once(&app, model, &system, &text, 256).await;
    }
    // Thinking off and a short answer: a plan is a few lines of JSON, and local models answer in about a second.
    crate::gateway::one_shot_fast(&app, pid, model, &system, &text, 300).await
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

// ---------- local speech servers (Orpheus, Chatterbox: OpenAI-compatible /v1/audio/speech) ----------

/// The server's base address, only on this computer: "http://127.0.0.1:8091/v1/audio/speech" -> "http://127.0.0.1:8091".
pub fn server_base(url: &str) -> Result<String, String> {
    let u = url.trim().trim_end_matches('/');
    if !crate::providers::is_loopback(u) {
        return Err("The speech server must run on this computer (localhost or 127.0.0.1).".into());
    }
    let parsed = reqwest::Url::parse(u).map_err(|_| "That isn't a server address.")?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Use an http address, like http://127.0.0.1:8091.".into());
    }
    let base = u.split("/v1/").next().unwrap_or(u).trim_end_matches("/v1").to_string();
    Ok(base)
}

/// Voice names from the shapes speech servers use: ["tara", ...], {"voices": [...]}, [{"id"|"name"|"voice_id": ...}].
pub fn parse_voice_list(v: &Value) -> Vec<String> {
    let list = v.as_array().or_else(|| v.get("voices").and_then(Value::as_array)).or_else(|| v.get("data").and_then(Value::as_array));
    let mut out: Vec<String> = list
        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string).or_else(|| ["id", "name", "voice_id", "voice"].iter().find_map(|k| x.get(k).and_then(Value::as_str).map(str::to_string)))).collect())
        .unwrap_or_default();
    out.retain(|s| !s.trim().is_empty() && s.len() <= 80);
    out.dedup();
    out.truncate(200);
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub ready: bool,
    pub voices: Vec<String>,
}

/// Whether the speech server answers, and its voices (empty when it doesn't list them).
#[tauri::command]
pub async fn voice_server_info(url: String) -> AppResult<ServerInfo> {
    let base = server_base(&url).map_err(AppError::Invalid)?;
    let port = reqwest::Url::parse(&base).ok().and_then(|u| u.port_or_known_default()).unwrap_or(80);
    if !crate::installs::port_open(port).await {
        return Ok(ServerInfo { ready: false, voices: vec![] });
    }
    for path in ["/v1/audio/voices", "/v1/voices", "/voices"] {
        if let Ok(r) = crate::providers::http().get(format!("{base}{path}")).timeout(Duration::from_secs(4)).send().await
            && r.status().is_success()
            && let Ok(v) = r.json::<Value>().await
        {
            let voices = parse_voice_list(&v);
            if !voices.is_empty() {
                return Ok(ServerInfo { ready: true, voices });
            }
        }
    }
    Ok(ServerInfo { ready: true, voices: vec![] })
}

/// Starts an error that asks the speaker to say this line with the quick voice (Kokoro) instead.
pub const QUICK_VOICE: &str = "[quick voice]";
/// Lines this short fail the gated clone most ("Okay.", "Opened."): 4 of 8 in the 2026-12-27 log.
pub const SHORT_LINE: usize = 12;

/// Whether the gated clone API kept a failed take, from its `x-gate` header (one entry per try: chunk, ok,
/// reasons). A chunk failed when none of its tries passed, or when it was "kept without checks after early
/// stops". Returns the failed take's reasons. The server cuts the header at 4,000 characters: then only the
/// chunks seen whole are judged.
pub fn gate_failed(header: &str) -> Option<String> {
    let h = header.trim();
    let (entries, cut) = match serde_json::from_str::<Value>(h) {
        Ok(Value::Array(a)) => (a, false),
        Ok(_) => return None,
        Err(_) => {
            // Keep the whole entries before the cut ("...},{" at the top level).
            let mut found = None;
            let mut end = h.len();
            for _ in 0..40 {
                let Some(i) = h[..end].rfind("},") else { break };
                if let Ok(Value::Array(a)) = serde_json::from_str::<Value>(&format!("{}}}]", &h[..i])) {
                    found = Some(a);
                    break;
                }
                end = i;
            }
            (found?, true)
        }
    };
    let chunk = |g: &Value| g.get("chunk").and_then(Value::as_i64).unwrap_or(0);
    let last_chunk = entries.iter().map(chunk).max()?;
    let mut chunks: std::collections::BTreeMap<i64, (bool, String)> = std::collections::BTreeMap::new();
    for g in &entries {
        let c = chunk(g);
        if cut && c == last_chunk {
            continue;
        }
        let reasons: Vec<&str> = g.get("reasons").and_then(Value::as_array).map(|r| r.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        if reasons.iter().any(|r| r.contains("kept without checks")) {
            return Some(reasons.join("; "));
        }
        let e = chunks.entry(c).or_insert((false, String::new()));
        e.0 |= g.get("ok").and_then(Value::as_bool) == Some(true);
        e.1 = reasons.join("; ");
    }
    chunks.into_values().find(|(ok, _)| !ok).map(|(_, why)| if why.is_empty() { "failed the check".into() } else { why })
}

/// A line this short goes to the quick voice unless the reply cache has it (the cache answers only at speed 1).
pub fn short_needs_quick(text: &str, speed: f64, cached: bool) -> bool {
    text.chars().count() <= SHORT_LINE && !(cached && (speed - 1.0).abs() < 0.01)
}

/// Whether the voice lab's reply cache has this line (asked before a short line; false when it can't tell).
pub(crate) async fn in_reply_cache(base: &str, voice: &str, text: &str, tone: Option<&str>) -> bool {
    let mut q = vec![("voice", voice.trim()), ("text", text)];
    if let Some(t) = tone.filter(|t| !t.trim().is_empty()) {
        q.push(("tone", t));
    }
    let Ok(r) = crate::providers::http().get(format!("{base}/v1/cache/lookup")).query(&q).timeout(Duration::from_secs(2)).send().await else { return false };
    r.status().is_success() && r.json::<Value>().await.ok().and_then(|v| v.get("hit").and_then(Value::as_bool)) == Some(true)
}

/// One reply from the local speech server, as a data URL to play. Nothing is saved; nothing leaves the PC.
/// `checked` (the speaker, when the quick voice is ready): a short line the reply cache doesn't have, or a take
/// the server's check failed, comes back as a `QUICK_VOICE` error so that line is said with Kokoro instead of
/// playing a cut-off or babbling take.
#[tauri::command]
pub async fn voice_speak_server(url: String, voice: String, text: String, speed: f64, tone: Option<String>, checked: Option<bool>) -> AppResult<String> {
    let base = server_base(&url).map_err(AppError::Invalid)?;
    let text: String = text.trim().chars().take(MAX_SAY).collect();
    if text.is_empty() {
        return Err(AppError::Invalid("Nothing to say.".into()));
    }
    let checked = checked == Some(true);
    // Justin's voice on demand (clone_voice): a line kept on disk plays without the model; otherwise the model is
    // loaded first when it was unloaded for being idle.
    let clone = crate::clone_voice::is_clone_target(&base, &voice);
    if clone && let Some(url) = crate::clone_voice::cached(&voice, tone.as_deref(), speed, &text) {
        return Ok(url);
    }
    if checked && text.chars().count() <= SHORT_LINE && short_needs_quick(&text, speed, in_reply_cache(&base, &voice, &text, tone.as_deref()).await) {
        return Err(AppError::Invalid(format!("{QUICK_VOICE} a short line the reply cache doesn't have")));
    }
    let _use = clone.then(|| crate::clone_voice::Use::begin(true));
    if clone {
        crate::clone_voice::get_ready(&base, &voice, &text, tone.as_deref(), checked).await.map_err(AppError::Invalid)?;
    }
    let mut body = json!({ "model": "tts-1", "input": text, "voice": voice.trim(), "response_format": "wav", "speed": speed.clamp(0.5, 2.0) });
    with_tone(&mut body, tone.as_deref());
    let r = crate::providers::http()
        .post(format!("{base}/v1/audio/speech"))
        .json(&body)
        .timeout(Duration::from_secs(90))
        .send()
        .await
        .map_err(|_| AppError::Invalid(format!("The speech server at {base} didn't answer. Start it, or pick another voice.")))?;
    let status = r.status();
    let mime = r.headers().get("content-type").and_then(|h| h.to_str().ok()).filter(|m| m.starts_with("audio/")).unwrap_or("audio/wav").to_string();
    if checked
        && status.is_success()
        && let Some(why) = r.headers().get("x-gate").and_then(|h| h.to_str().ok()).and_then(gate_failed)
    {
        return Err(AppError::Invalid(format!("{QUICK_VOICE} the main voice's take failed its check ({})", why.chars().take(160).collect::<String>())));
    }
    if !status.is_success() {
        let msg = r.text().await.unwrap_or_default();
        return Err(AppError::Invalid(format!("The speech server answered {status}: {}", msg.chars().take(160).collect::<String>())));
    }
    let bytes = r.bytes().await.map_err(|e| AppError::Invalid(format!("The speech server's audio didn't arrive: {e}")))?;
    if bytes.len() < 44 {
        return Err(AppError::Invalid("The speech server sent no audio.".into()));
    }
    if clone {
        crate::clone_voice::keep(&voice, tone.as_deref(), speed, &text, &bytes);
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

/// Voice control 3: the voice lab's `tone` (calm, excited, apologetic, neutral, auto, or a short phrase like
/// "calmer"). Anything long or odd is left out, so the server reads the reply itself (auto).
pub fn with_tone(body: &mut Value, tone: Option<&str>) {
    let Some(t) = tone.map(str::trim).filter(|t| !t.is_empty() && t.len() <= 40 && t.chars().all(|c| c.is_alphanumeric() || c == ' ' || c == '-')) else { return };
    body["tone"] = Value::from(t.to_lowercase());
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

    #[test]
    fn a_failed_final_take_is_found_in_the_gate_header() {
        // Passed (first try, or a retry that passed), or a cache hit.
        assert_eq!(gate_failed(r#"[{"chunk":0,"attempt":1,"ok":true,"reasons":[]}]"#), None);
        assert_eq!(gate_failed(r#"[{"chunk":0,"attempt":1,"ok":false,"reasons":["odd pauses"]},{"chunk":0,"attempt":2,"ok":true,"reasons":[]}]"#), None);
        assert_eq!(gate_failed("[]"), None);
        assert_eq!(gate_failed("not json"), None);
        // Every try failed: the kept take is bad.
        let bad = r#"[{"chunk":0,"attempt":1,"ok":false,"reasons":["voice drift (timbre 9.13 dB)"]},{"chunk":0,"attempt":2,"ok":false,"reasons":["transcript match 0 (missing opened)","extra speech (1 words)"]}]"#;
        assert_eq!(gate_failed(bad).as_deref(), Some("transcript match 0 (missing opened); extra speech (1 words)"));
        // Early stops only, then one take kept without checks.
        let early = r#"[{"chunk":0,"attempt":1,"ok":false,"early":true,"reasons":["opening: voice drift (timbre 13.17 dB)"]},{"chunk":0,"attempt":2,"ok":false,"reasons":["kept without checks after early stops"]}]"#;
        assert_eq!(gate_failed(early).as_deref(), Some("kept without checks after early stops"));
        // Two chunks: the second failed.
        let two = r#"[{"chunk":0,"attempt":1,"ok":true,"reasons":[]},{"chunk":1,"attempt":2,"ok":false,"reasons":["cut off mid-sound (-10.6 dB at the end)"]}]"#;
        assert_eq!(gate_failed(two).as_deref(), Some("cut off mid-sound (-10.6 dB at the end)"));
    }

    #[test]
    fn a_cut_header_judges_only_the_chunks_seen_whole() {
        let full = r#"[{"chunk":0,"attempt":1,"ok":false,"reasons":["odd pauses"]},{"chunk":1,"attempt":2,"ok":true,"reasons":[]},{"chunk":1,"attempt":3,"ok":true,"reasons":["(tone) too fl"#;
        assert_eq!(gate_failed(full).as_deref(), Some("odd pauses"), "chunk 0 is whole and failed");
        let last_only = r#"[{"chunk":0,"attempt":1,"ok":false,"reasons":["odd pauses"]},{"chunk":0,"attempt":2,"ok":fa"#;
        assert_eq!(gate_failed(last_only), None, "the last chunk may have passed after the cut");
    }

    #[test]
    fn short_lines_go_to_the_quick_voice_unless_cached() {
        assert!(short_needs_quick("Okay.", 1.0, false));
        assert!(short_needs_quick("Opened.", 1.0, false));
        assert!(!short_needs_quick("Okay.", 1.0, true), "the reply cache answers at once, in the main voice");
        assert!(short_needs_quick("Okay.", 1.2, true), "the cache answers only at normal speed");
        assert!(!short_needs_quick("This line is long enough.", 1.0, false));
        assert_eq!(SHORT_LINE, 12);
        assert!(short_needs_quick("Twelve chars", 1.0, false));
        assert!(!short_needs_quick("Thirteen char", 1.0, false));
    }

    #[test]
    fn tone_is_passed_only_when_it_looks_like_a_tone() {
        let mut b = json!({});
        with_tone(&mut b, Some("Apologetic"));
        assert_eq!(b["tone"], "apologetic");
        let mut b = json!({});
        with_tone(&mut b, Some("say it calmer"));
        assert_eq!(b["tone"], "say it calmer");
        for bad in [None, Some(""), Some("<sigh>"), Some("a very long instruction that goes on and on and on forever")] {
            let mut b = json!({});
            with_tone(&mut b, bad);
            assert!(b.get("tone").is_none(), "{bad:?}");
        }
    }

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
    fn speech_servers_must_be_on_this_computer() {
        assert_eq!(server_base("http://127.0.0.1:8091").unwrap(), "http://127.0.0.1:8091");
        assert_eq!(server_base("http://localhost:8092/v1/audio/speech").unwrap(), "http://localhost:8092");
        assert_eq!(server_base("http://127.0.0.1:8091/v1/").unwrap(), "http://127.0.0.1:8091");
        for bad in ["http://10.0.0.5:8091", "https://api.example.com", "file:///C:/x", ""] {
            assert!(server_base(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn voice_lists_are_read_from_common_shapes() {
        assert_eq!(parse_voice_list(&json!(["tara", "leo"])), vec!["tara", "leo"]);
        assert_eq!(parse_voice_list(&json!({"voices": ["default", "british-female"]})), vec!["default", "british-female"]);
        assert_eq!(parse_voice_list(&json!({"data": [{"id": "zac"}, {"name": "zoe"}, {"voice_id": "mia"}]})), vec!["zac", "zoe", "mia"]);
        assert!(parse_voice_list(&json!({"nothing": 1})).is_empty());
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
