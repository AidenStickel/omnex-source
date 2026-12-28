//! N207: local eyes and voice. The home AI hears a spoken question, answers it and says the answer,
//! and reads a picture or a screenshot, all on this computer (works with Wi-Fi off).
//!
//! - Hearing: the whisper.cpp server on this computer (speech.rs). Noise tags are dropped.
//! - Thinking: a home model only (LM Studio, Ollama, llama.cpp…). A cloud model is refused here,
//!   even when offline mode is off.
//! - Speaking: the local speech server (Orpheus clone API) or the natural voice (Kokoro). Never a cloud voice.
//! - Eyes: pictures go only to home models that can see; a model without picture support gets a clear
//!   message instead of a confusing answer. Large pictures are shrunk first.
//! - Memory: a model Omnex had to load for this question is unloaded again afterwards
//!   (`device.senses.freeMemory`, on by default). A model that was already loaded stays loaded.
//! - The microphone is only on while the window says "Listening" (the window records; this file never does).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::providers::{Api, ImagePart, Kind};
use crate::storage::{Db, now_ms};

pub const FREE_SETTING: &str = "device.senses.freeMemory";
const MODEL_SETTING: &str = "device.voice.localModel";
const MAX_CLIP: usize = 20 * 1024 * 1024;
/// Local vision models resize pictures themselves; bigger than this only wastes memory and time.
pub const LOCAL_IMAGE_BYTES: usize = 4_500_000;
const SPOKEN_SYSTEM: &str = "You are Omnex, the owner's home AI, answering out loud. Answer in one to three short spoken sentences. \
No lists, no markdown, no code, no links. If you don't know, say so briefly.";
const LOOK_SYSTEM: &str = "You are Omnex, the owner's home AI. Look at the picture and answer the question about it. Be brief and concrete. \
If the picture doesn't show what is asked, say so.";

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

// ---------- which home model ----------

/// The home model to use: the one asked for, else voice control's local model. Must run on this computer.
pub fn pick_model(db: &Db, key: Option<&str>) -> AppResult<(String, String)> {
    let saved = db.setting_get(MODEL_SETTING)?.unwrap_or_default();
    let key = key.map(str::trim).filter(|k| !k.is_empty()).unwrap_or(saved.trim()).to_string();
    let (pid, model) = crate::voice::split_model_key(&key).ok_or_else(|| err("Pick a home model in Settings → General → Voice control (Local AI)."))?;
    let d = crate::providers::def(pid).ok_or_else(|| err("That AI isn't available."))?;
    if crate::providers::effective_kind(d, &crate::gateway::endpoint(db, d), model) != Kind::Local {
        return Err(err("Local eyes and voice only use a home model on this computer. Pick a local model."));
    }
    Ok((pid.to_string(), model.to_string()))
}

/// The server's root ("http://localhost:1234/v1" → "http://localhost:1234").
pub fn base_of(endpoint: &str) -> String {
    let e = endpoint.trim().trim_end_matches('/');
    e.strip_suffix("/v1").unwrap_or(e).to_string()
}

// ---------- can it see? ----------

/// LM Studio's model list (`/api/v0/models`): type "vlm" can see, "llm" can't.
pub fn vision_from_lmstudio(v: &Value, model: &str) -> Option<bool> {
    let m = v["data"].as_array()?.iter().find(|m| m["id"].as_str() == Some(model))?;
    match m["type"].as_str()? {
        "vlm" => Some(true),
        "llm" => Some(false),
        _ => None,
    }
}

/// Ollama's `/api/show`: "vision" in capabilities, or a vision projector.
pub fn vision_from_ollama(v: &Value) -> Option<bool> {
    if let Some(caps) = v["capabilities"].as_array() {
        return Some(caps.iter().any(|c| c.as_str() == Some("vision")));
    }
    if v.get("projector_info").is_some_and(|p| !p.is_null()) {
        return Some(true);
    }
    v["details"]["families"].as_array().map(|f| f.iter().any(|x| matches!(x.as_str(), Some("clip") | Some("mllama"))))
}

/// llama.cpp server's `/props`: `modalities.vision`.
pub fn vision_from_llamacpp(v: &Value) -> Option<bool> {
    v["modalities"]["vision"].as_bool()
}

/// When each answer was read, and the answer.
type VisionCache = HashMap<String, (i64, Option<bool>)>;
static VISION_CACHE: LazyLock<Mutex<VisionCache>> = LazyLock::new(Mutex::default);

/// Whether a home model can see pictures. None when the server doesn't say (then the picture is sent).
pub async fn vision_support(db: &Db, pid: &str, model: &str) -> Option<bool> {
    let d = crate::providers::def(pid)?;
    let ep = crate::gateway::endpoint(db, d);
    if crate::providers::effective_kind(d, &ep, model) != Kind::Local {
        return None;
    }
    let key = format!("{pid}|{ep}|{model}");
    if let Some((at, v)) = VISION_CACHE.lock().unwrap_or_else(|e| e.into_inner()).get(&key).cloned()
        && now_ms() - at < 10 * 60_000
    {
        return v;
    }
    let base = base_of(&ep);
    let auth = crate::gateway::key_for(db, d).ok().flatten();
    let http = crate::providers::http();
    let get = |url: String| {
        let mut r = http.get(url).timeout(Duration::from_secs(4));
        if let Some(k) = &auth {
            r = r.bearer_auth(k);
        }
        r
    };
    let v = match (pid, d.api) {
        ("lmstudio", _) => match get(format!("{base}/api/v0/models")).send().await {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok().and_then(|v| vision_from_lmstudio(&v, model)),
            _ => None,
        },
        (_, Api::Ollama) => match http.post(format!("{base}/api/show")).json(&json!({ "model": model })).timeout(Duration::from_secs(4)).send().await {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok().and_then(|v| vision_from_ollama(&v)),
            _ => None,
        },
        _ => match get(format!("{base}/props")).send().await {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok().and_then(|v| vision_from_llamacpp(&v)),
            _ => None,
        },
    };
    VISION_CACHE.lock().unwrap_or_else(|e| e.into_inner()).insert(key, (now_ms(), v));
    v
}

/// The message for a home model that can't see.
pub fn no_vision_message(model: &str) -> String {
    format!("{model} can't see pictures. Pick a home model that can (for example a Qwen VL, Gemma 3 or LLaVA model), or send it without the picture.")
}

/// Refuses pictures for a home model that can't see them. Other models (and unknown answers) pass.
pub async fn check_pictures(db: &Db, pid: &str, model: &str, pictures: usize) -> AppResult<()> {
    if pictures > 0 && vision_support(db, pid, model).await == Some(false) {
        return Err(err(no_vision_message(model)));
    }
    Ok(())
}

/// A picture a home model may take: shrunk when large (PNG), refused when it can't be shrunk.
pub fn fit_for_local(media_type: &str, b64: &str) -> Result<ImagePart, String> {
    match crate::attachments::fit_image(media_type, b64, LOCAL_IMAGE_BYTES, "a home model") {
        Ok(Some((m, b))) => Ok(ImagePart { media_type: m, base64: b }),
        Ok(None) => Ok(ImagePart { media_type: media_type.into(), base64: b64.into() }),
        Err(e) => Err(e),
    }
}

// ---------- free the memory again ----------

/// Whether LM Studio has the model loaded (`/api/v0/models` "state").
pub fn loaded_in_lmstudio(v: &Value, model: &str) -> Option<bool> {
    let m = v["data"].as_array()?.iter().find(|m| m["id"].as_str() == Some(model))?;
    Some(m["state"].as_str()? == "loaded")
}

/// Whether Ollama has the model in memory (`/api/ps`).
pub fn loaded_in_ollama(v: &Value, model: &str) -> Option<bool> {
    let list = v["models"].as_array()?;
    Some(list.iter().any(|m| m["name"].as_str() == Some(model) || m["model"].as_str() == Some(model)))
}

/// Whether the model is in memory now. None when the server can't say.
pub async fn is_loaded(db: &Db, pid: &str, model: &str) -> Option<bool> {
    let d = crate::providers::def(pid)?;
    let base = base_of(&crate::gateway::endpoint(db, d));
    let http = crate::providers::http();
    let (url, ollama) = match (pid, d.api) {
        ("lmstudio", _) => (format!("{base}/api/v0/models"), false),
        (_, Api::Ollama) => (format!("{base}/api/ps"), true),
        _ => return None,
    };
    let mut r = http.get(url).timeout(Duration::from_secs(4));
    if let Some(k) = crate::gateway::key_for(db, d).ok().flatten() {
        r = r.bearer_auth(k);
    }
    let v: Value = r.send().await.ok()?.json().await.ok()?;
    if ollama { loaded_in_ollama(&v, model) } else { loaded_in_lmstudio(&v, model) }
}

/// Only a model that was surely not loaded before the question is unloaded (and only with the setting on).
pub fn should_free(setting: Option<&str>, was_loaded: Option<bool>) -> bool {
    setting != Some("0") && was_loaded == Some(false)
}

/// Unloads a model Omnex loaded for one question. Returns whether the server took the request.
pub async fn unload(db: &Db, pid: &str, model: &str) -> bool {
    let Some(d) = crate::providers::def(pid) else { return false };
    let base = base_of(&crate::gateway::endpoint(db, d));
    let http = crate::providers::http();
    let req = match (pid, d.api) {
        ("lmstudio", _) => http.post(format!("{base}/api/v1/models/unload")).json(&json!({ "instance_id": model })),
        (_, Api::Ollama) => http.post(format!("{base}/api/generate")).json(&json!({ "model": model, "keep_alive": 0 })),
        _ => return false,
    };
    let req = match crate::gateway::key_for(db, d).ok().flatten() {
        Some(k) => req.bearer_auth(k),
        None => req,
    };
    req.timeout(Duration::from_secs(10)).send().await.is_ok_and(|r| r.status().is_success())
}

async fn free_after(app: &AppHandle, pid: &str, model: &str, was_loaded: Option<bool>) -> bool {
    let setting = app.state::<Db>().setting_get(FREE_SETTING).ok().flatten();
    if setting.as_deref() == Some("0") {
        return false;
    }
    // The natural voice's warm engine is let go too (it loads again in about a second).
    crate::voice_tts::release_warm();
    if !should_free(setting.as_deref(), was_loaded) {
        return false;
    }
    let db = app.state::<Db>();
    unload(&db, pid, model).await
}

// ---------- the voice ----------

#[derive(Debug, PartialEq)]
pub enum Voice {
    Server { url: String, voice: String },
    Natural { sid: u32, speed: f64 },
}

/// The local voice to answer with: the one voice control speaks with, else whichever is on this computer.
/// Never a cloud voice (this must work with Wi-Fi off).
pub fn pick_voice(speaking: &str, server_url: &str, server_voice: &str, natural_ready: bool, sid: u32, speed: f64) -> Result<Voice, String> {
    let server = (!server_url.trim().is_empty() && crate::voice::server_base(server_url).is_ok())
        .then(|| Voice::Server { url: server_url.trim().to_string(), voice: server_voice.trim().to_string() });
    let natural = natural_ready.then_some(Voice::Natural { sid, speed });
    let pick = match speaking {
        "natural" => natural.or(server),
        _ => server.or(natural),
    };
    pick.ok_or_else(|| "No voice on this computer yet. Start the local speech server (Settings → General → Voice control) or get the natural voice in Installs.".into())
}

/// Text that reads well aloud: no markdown marks, no code, at most about 600 characters.
pub fn spoken_text(answer: &str) -> String {
    let mut out = String::new();
    let mut in_code = false;
    for line in answer.lines() {
        if line.trim_start().starts_with("```") {
            in_code = !in_code;
            continue;
        }
        if in_code {
            continue;
        }
        let l = line.trim().trim_start_matches(['#', '>', '-', '*']).trim();
        if !l.is_empty() {
            out.push_str(l);
            out.push(' ');
        }
    }
    let t: String = out.replace(['*', '`', '_'], "");
    crate::voice_tts::clean_text(&t)
}

async fn speak(app: &AppHandle, text: &str) -> AppResult<String> {
    let (speaking, url, voice, sid, speed, natural) = {
        let db = app.state::<Db>();
        let get = |k: &str| db.setting_get(k).ok().flatten().unwrap_or_default();
        let natural = crate::voice_tts::status(&db).ready;
        let url = get("device.voice.serverUrl");
        let voice = get("device.voice.serverVoice");
        (
            get("device.voice.speaking"),
            if url.is_empty() { "http://127.0.0.1:8095".to_string() } else { url },
            if voice.is_empty() { "clone:omnex-justin".to_string() } else { voice },
            get("device.voice.naturalSid").parse().unwrap_or(3),
            get("device.voice.naturalSpeed").parse().unwrap_or(1.0),
            natural,
        )
    };
    match pick_voice(&speaking, &url, &voice, natural, sid, speed).map_err(AppError::Invalid)? {
        Voice::Server { url, voice } => match crate::voice::voice_speak_server(url, voice, text.to_string(), 1.0, None, None).await {
            Ok(a) => Ok(a),
            // The speech server is off: the natural voice stands in when it is there.
            Err(e) if natural => crate::voice_tts::voice_tts_local(app.clone(), text.to_string(), sid, speed, None).await.map_err(|_| e),
            Err(e) => Err(e),
        },
        Voice::Natural { sid, speed } => crate::voice_tts::voice_tts_local(app.clone(), text.to_string(), sid, speed, None).await,
    }
}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpokenAnswer {
    pub heard: String,
    pub answer: String,
    /// A data URL to play.
    pub audio: String,
    pub model: String,
    pub hear_ms: u64,
    pub think_ms: u64,
    pub speak_ms: u64,
    /// The model was unloaded again afterwards.
    pub freed: bool,
}

/// A spoken question (WAV) → the home model's answer, spoken. Everything stays on this computer.
#[tauri::command]
pub async fn senses_ask(app: AppHandle, wav_base64: String, model_key: Option<String>) -> AppResult<SpokenAnswer> {
    let wav = crate::voice::decode_wav(&wav_base64, MAX_CLIP)?;
    let (pid, model) = pick_model(&app.state::<Db>(), model_key.as_deref())?;
    let t = Instant::now();
    let heard = {
        let db = app.state::<Db>();
        crate::speech::transcribe_local(&db, wav, 120).await?
    };
    let hear_ms = t.elapsed().as_millis() as u64;
    if heard.is_empty() {
        return Err(err("Nothing was heard. Speak a little closer to the microphone and try again."));
    }
    ask_heard(&app, heard, pid, model, hear_ms).await
}

/// The same with typed text (for testing a voice without a microphone).
#[tauri::command]
pub async fn senses_ask_text(app: AppHandle, text: String, model_key: Option<String>) -> AppResult<SpokenAnswer> {
    let text = text.trim().chars().take(2_000).collect::<String>();
    if text.is_empty() {
        return Err(err("Type a question first."));
    }
    let (pid, model) = pick_model(&app.state::<Db>(), model_key.as_deref())?;
    ask_heard(&app, text, pid, model, 0).await
}

async fn ask_heard(app: &AppHandle, heard: String, pid: String, model: String, hear_ms: u64) -> AppResult<SpokenAnswer> {
    let was_loaded = is_loaded(&app.state::<Db>(), &pid, &model).await;
    let t = Instant::now();
    let answer = crate::gateway::one_shot_fast(app, &pid, &model, SPOKEN_SYSTEM, &heard, 400).await;
    let think_ms = t.elapsed().as_millis() as u64;
    let answer = match answer {
        Ok(a) => a,
        Err(e) => {
            free_after(app, &pid, &model, was_loaded).await;
            return Err(e);
        }
    };
    let say = spoken_text(&answer);
    let t = Instant::now();
    let audio = if say.is_empty() { Err(err("The home model gave no answer.")) } else { speak(app, &say).await };
    let speak_ms = t.elapsed().as_millis() as u64;
    let freed = free_after(app, &pid, &model, was_loaded).await;
    let _ = app.state::<Db>().audit("senses.ask", &format!("{pid} {}", if audio.is_ok() { "spoken" } else { "no voice" }));
    Ok(SpokenAnswer { heard, answer: answer.trim().to_string(), audio: audio?, model: format!("{pid}::{model}"), hear_ms, think_ms, speak_ms, freed })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookAnswer {
    pub answer: String,
    pub model: String,
    pub ms: u64,
    pub freed: bool,
}

fn screenshot_png() -> AppResult<Vec<u8>> {
    let m = xcap::Monitor::all().map_err(|e| err(e.to_string()))?.into_iter().find(|m| m.is_primary().unwrap_or(false)).ok_or_else(|| err("No screen found."))?;
    let img = m.capture_image().map_err(|e| err(format!("Couldn't take a screenshot: {e}")))?;
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(img).write_to(&mut out, image::ImageFormat::Png).map_err(|e| err(e.to_string()))?;
    Ok(out.into_inner())
}

/// A question about a picture (PNG/JPEG base64), or about the screen when no picture is given.
#[tauri::command]
pub async fn senses_look(app: AppHandle, question: String, image_base64: Option<String>, media_type: Option<String>, model_key: Option<String>) -> AppResult<LookAnswer> {
    let question = question.trim().chars().take(2_000).collect::<String>();
    let question = if question.is_empty() { "What is on this picture?".to_string() } else { question };
    let model_key = model_key.filter(|k| !k.trim().is_empty()).or_else(|| crate::model_slots::adapter::eyes_key(&app.state::<Db>()));
    let (pid, model) = pick_model(&app.state::<Db>(), model_key.as_deref())?;
    check_pictures(&app.state::<Db>(), &pid, &model, 1).await?;
    let (mime, b64) = match image_base64.filter(|b| !b.trim().is_empty()) {
        Some(b) => (media_type.unwrap_or_else(|| "image/png".into()), b.trim().to_string()),
        None => {
            let png = tauri::async_runtime::spawn_blocking(screenshot_png).await.map_err(|e| err(e.to_string()))??;
            ("image/png".to_string(), base64::engine::general_purpose::STANDARD.encode(png))
        }
    };
    let picture = fit_for_local(&mime, &b64).map_err(AppError::Invalid)?;
    let was_loaded = is_loaded(&app.state::<Db>(), &pid, &model).await;
    let t = Instant::now();
    let answer = crate::gateway::one_shot_images_fast(&app, &pid, &model, LOOK_SYSTEM, &question, vec![picture], 600).await;
    let ms = t.elapsed().as_millis() as u64;
    let freed = free_after(&app, &pid, &model, was_loaded).await;
    let _ = app.state::<Db>().audit("senses.look", &pid);
    Ok(LookAnswer { answer: answer?.trim().to_string(), model: format!("{pid}::{model}"), ms, freed })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SensesStatus {
    pub hearing: bool,
    pub model: Option<String>,
    pub model_error: Option<String>,
    pub vision: Option<bool>,
    pub voice: Option<String>,
    pub free_memory: bool,
}

/// What local eyes and voice can use right now.
#[tauri::command]
pub async fn senses_status(app: AppHandle) -> AppResult<SensesStatus> {
    let hearing = crate::voice::voice_status(app.clone()).await.map(|s| s.local_hearing).unwrap_or(false);
    let db = app.state::<Db>();
    let picked = pick_model(&db, None);
    let vision = match &picked {
        Ok((p, m)) => vision_support(&db, p, m).await,
        Err(_) => None,
    };
    let get = |k: &str| db.setting_get(k).ok().flatten().unwrap_or_default();
    let url = get("device.voice.serverUrl");
    let voice = pick_voice(
        &get("device.voice.speaking"),
        if url.is_empty() { "http://127.0.0.1:8095" } else { &url },
        &get("device.voice.serverVoice"),
        crate::voice_tts::status(&db).ready,
        3,
        1.0,
    )
    .ok()
    .map(|v| match v {
        Voice::Server { .. } => "server".to_string(),
        Voice::Natural { .. } => "natural".to_string(),
    });
    Ok(SensesStatus {
        hearing,
        model: picked.as_ref().ok().map(|(p, m)| format!("{p}::{m}")),
        model_error: picked.err().map(|e| e.to_string()),
        vision,
        voice,
        free_memory: get(FREE_SETTING) != "0",
    })
}

#[tauri::command]
pub fn senses_free_memory_set(app: AppHandle, on: bool) -> AppResult<()> {
    app.state::<Db>().setting_set(FREE_SETTING, if on { "1" } else { "0" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_home_models_answer() {
        let db = Db::open_in_memory().unwrap();
        assert!(pick_model(&db, None).is_err(), "nothing picked");
        assert_eq!(pick_model(&db, Some("lmstudio::qwen3.5-4b")).unwrap(), ("lmstudio".into(), "qwen3.5-4b".into()));
        assert!(pick_model(&db, Some("openai::gpt-5")).is_err(), "cloud is refused");
        db.provider_set_endpoint("lmstudio", Some("http://10.0.0.9:1234/v1")).unwrap();
        assert!(pick_model(&db, Some("lmstudio::qwen3.5-4b")).is_err(), "a local server elsewhere counts as cloud");
        db.setting_set(MODEL_SETTING, "ollama::gemma3:4b").unwrap();
        assert_eq!(pick_model(&db, None).unwrap().0, "ollama");
    }

    #[test]
    fn picture_support_is_read_from_each_server() {
        let lm = json!({ "data": [{ "id": "qwen3.5-4b", "type": "vlm", "state": "loaded" }, { "id": "llama-3", "type": "llm", "state": "not-loaded" }] });
        assert_eq!(vision_from_lmstudio(&lm, "qwen3.5-4b"), Some(true));
        assert_eq!(vision_from_lmstudio(&lm, "llama-3"), Some(false), "a model without picture support");
        assert_eq!(vision_from_lmstudio(&lm, "missing"), None);
        assert_eq!(vision_from_ollama(&json!({ "capabilities": ["completion", "vision"] })), Some(true));
        assert_eq!(vision_from_ollama(&json!({ "capabilities": ["completion"] })), Some(false));
        assert_eq!(vision_from_ollama(&json!({ "details": { "families": ["llama", "clip"] } })), Some(true));
        assert_eq!(vision_from_ollama(&json!({})), None);
        assert_eq!(vision_from_llamacpp(&json!({ "modalities": { "vision": false } })), Some(false));
        assert!(no_vision_message("llama-3").starts_with("llama-3 can't see pictures"));
    }

    #[test]
    fn only_a_model_omnex_loaded_is_unloaded() {
        let lm = json!({ "data": [{ "id": "a", "state": "loaded" }, { "id": "b", "state": "not-loaded" }] });
        assert_eq!(loaded_in_lmstudio(&lm, "a"), Some(true));
        assert_eq!(loaded_in_lmstudio(&lm, "b"), Some(false));
        assert_eq!(loaded_in_ollama(&json!({ "models": [{ "name": "gemma3:4b" }] }), "gemma3:4b"), Some(true));
        assert_eq!(loaded_in_ollama(&json!({ "models": [] }), "gemma3:4b"), Some(false));
        assert!(should_free(None, Some(false)), "on by default");
        assert!(!should_free(None, Some(true)), "the owner had it loaded");
        assert!(!should_free(None, None), "unknown: leave it");
        assert!(!should_free(Some("0"), Some(false)), "switched off");
    }

    #[test]
    fn answers_use_a_voice_on_this_computer() {
        let server = Voice::Server { url: "http://127.0.0.1:8095".into(), voice: "clone:omnex-justin".into() };
        assert_eq!(pick_voice("server", "http://127.0.0.1:8095", "clone:omnex-justin", true, 3, 1.0).unwrap(), server);
        assert_eq!(pick_voice("natural", "http://127.0.0.1:8095", "x", true, 3, 1.0).unwrap(), Voice::Natural { sid: 3, speed: 1.0 });
        assert_eq!(pick_voice("cloud", "http://127.0.0.1:8095", "clone:omnex-justin", false, 3, 1.0).unwrap(), server, "cloud voices are never used here");
        assert_eq!(pick_voice("server", "https://api.example.com", "x", true, 3, 1.0).unwrap(), Voice::Natural { sid: 3, speed: 1.0 }, "a remote server isn't local");
        assert!(pick_voice("server", "", "", false, 3, 1.0).is_err());
    }

    #[test]
    fn answers_are_cleaned_for_speaking() {
        assert_eq!(spoken_text("## Weather\n- **Sunny** today.\n```\ncode\n```\nEnjoy!"), "Weather Sunny today. Enjoy!");
        assert!(spoken_text(&"word ".repeat(400)).chars().count() <= 600);
    }

    #[test]
    fn large_pictures_are_shrunk_or_refused() {
        // A small picture passes as it is.
        let small = base64::engine::general_purpose::STANDARD.encode([0u8; 100]);
        assert_eq!(fit_for_local("image/jpeg", &small).unwrap().base64, small);
        // A big PNG of noise is shrunk under the limit.
        let mut img = image::RgbaImage::new(2600, 2600);
        let mut x: u32 = 1;
        for p in img.pixels_mut() {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            *p = image::Rgba([x as u8, (x >> 8) as u8, (x >> 16) as u8, 255]);
        }
        let mut png = std::io::Cursor::new(Vec::new());
        img.write_to(&mut png, image::ImageFormat::Png).unwrap();
        let png = png.into_inner();
        assert!(png.len() > LOCAL_IMAGE_BYTES);
        let fitted = fit_for_local("image/png", &base64::engine::general_purpose::STANDARD.encode(&png)).unwrap();
        assert!(fitted.base64.len() / 4 * 3 <= LOCAL_IMAGE_BYTES);
        // A big JPEG can't be shrunk here (PNG only): a clear message instead.
        let big = base64::engine::general_purpose::STANDARD.encode(vec![0u8; LOCAL_IMAGE_BYTES + 10]);
        assert!(fit_for_local("image/jpeg", &big).unwrap_err().contains("home model"));
    }

    #[test]
    fn server_roots_drop_the_api_path() {
        assert_eq!(base_of("http://localhost:1234/v1"), "http://localhost:1234");
        assert_eq!(base_of("http://localhost:11434/"), "http://localhost:11434");
    }

    /// Live: LM Studio says qwen3.5-4b can see, and it names the color of a picture (shrunk for a home model).
    /// Runs only with OMNEX_LIVE_SENSES=1.
    #[tokio::test]
    async fn live_home_model_reads_a_picture() {
        if std::env::var("OMNEX_LIVE_SENSES").ok().as_deref() != Some("1") {
            return;
        }
        let http = reqwest::Client::new();
        let models: Value = http.get("http://127.0.0.1:1234/api/v0/models").send().await.unwrap().json().await.unwrap();
        assert_eq!(vision_from_lmstudio(&models, "qwen3.5-4b"), Some(true));
        let img = image::RgbaImage::from_pixel(256, 256, image::Rgba([220, 20, 20, 255]));
        let mut png = std::io::Cursor::new(Vec::new());
        img.write_to(&mut png, image::ImageFormat::Png).unwrap();
        let pic = fit_for_local("image/png", &base64::engine::general_purpose::STANDARD.encode(png.into_inner())).unwrap();
        let v: Value = http
            .post("http://127.0.0.1:1234/v1/chat/completions")
            .json(&json!({ "model": "qwen3.5-4b", "reasoning_effort": "none", "max_tokens": 40, "messages": [
                { "role": "system", "content": LOOK_SYSTEM },
                { "role": "user", "content": [
                    { "type": "text", "text": "What single color fills this picture? One word." },
                    { "type": "image_url", "image_url": { "url": format!("data:{};base64,{}", pic.media_type, pic.base64) } }
                ] }
            ] }))
            .timeout(Duration::from_secs(300))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let answer = v["choices"][0]["message"]["content"].as_str().unwrap_or("").to_lowercase();
        eprintln!("eyes: {answer}");
        assert!(answer.contains("red"), "{answer}");
    }

    /// Live: a spoken question through whisper.cpp, qwen3.5-4b in LM Studio and the Orpheus clone voice.
    /// Runs only with OMNEX_LIVE_SENSES=1 (the servers must be running on this computer).
    #[tokio::test]
    async fn live_spoken_question_gets_a_spoken_answer() {
        if std::env::var("OMNEX_LIVE_SENSES").ok().as_deref() != Some("1") {
            return;
        }
        let http = reqwest::Client::new();
        // 1. Make a spoken question with the local voice.
        let q = http
            .post("http://127.0.0.1:8095/v1/audio/speech")
            .json(&json!({ "model": "tts-1", "input": "What is the capital of France?", "voice": "clone:omnex-justin", "response_format": "wav" }))
            .timeout(Duration::from_secs(300))
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap();
        assert!(q.len() > 44 && &q[..4] == b"RIFF");
        // 2. Hear it.
        let db = Db::open_in_memory().unwrap();
        let heard = crate::speech::transcribe_local(&db, q.to_vec(), 120).await.unwrap();
        assert!(heard.to_lowercase().contains("france"), "{heard}");
        // 3. Think (home model only).
        let v: Value = http
            .post("http://127.0.0.1:1234/v1/chat/completions")
            .json(&json!({ "model": "qwen3.5-4b", "reasoning_effort": "none", "max_tokens": 120, "messages": [{ "role": "system", "content": SPOKEN_SYSTEM }, { "role": "user", "content": heard }] }))
            .timeout(Duration::from_secs(300))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let answer = spoken_text(v["choices"][0]["message"]["content"].as_str().unwrap_or(""));
        assert!(answer.to_lowercase().contains("paris"), "{answer}");
        // 4. Speak it.
        let audio = crate::voice::voice_speak_server("http://127.0.0.1:8095".into(), "clone:omnex-justin".into(), answer.clone(), 1.0, None, None).await.unwrap();
        assert!(audio.starts_with("data:audio/"));
        eprintln!("heard: {heard}\nanswer: {answer}\naudio: {} bytes", audio.len());
    }
}
