//! 5.7: ElevenLabs inside Omnex (owner: "a full voice-lab integration … I want to fully use ElevenLabs
//! from my app"). Uses the API key in the system vault (Accounts → ElevenLabs), or ELEVENLABS_API_KEY.
//!
//! - Account: who you are, plan, characters used and limit, voice slots.
//! - Voices: your voices (search, preview, rename, describe, delete, default settings).
//! - Text to speech with any voice and model, with stability / similarity / style / speed.
//! - Voice Design: describe a voice, hear three previews, save the one you like.
//! - Instant voice cloning from your own recordings.
//! - Voice Library: browse community voices and add them to yours.
//! - Speech to speech, sound effects, audio isolation, speech to text (Scribe).
//! - History of everything generated, with playback and download.
//!
//! Every clip Omnex makes is also saved in the Omnex data folder (`voice/`) and can be saved anywhere.
use crate::{
    error::{AppError, AppResult},
    storage::{now_ms, Db},
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

const API: &str = "https://api.elevenlabs.io";

/// 5.12 (CORE-18): every ElevenLabs call goes through key(), so this one check keeps text and audio
/// on the computer while Offline mode is on.
fn offline_guard(db: Option<&Db>) -> AppResult<()> {
    if db.is_some_and(crate::gateway::offline) {
        return Err(AppError::Invalid("Offline mode is on. Turn it off to use ElevenLabs.".into()));
    }
    Ok(())
}

pub(crate) fn key() -> AppResult<String> {
    let app = crate::code::app();
    offline_guard(app.and_then(|a| a.try_state::<Db>()).as_deref())?;
    crate::security::read("elevenlabs")?
        .or_else(|| std::env::var("ELEVENLABS_API_KEY").ok())
        .filter(|k| !k.trim().is_empty())
        .ok_or_else(|| AppError::Invalid("Connect ElevenLabs first: Accounts → ElevenLabs, paste your API key.".into()))
}

pub(crate) fn net(e: reqwest::Error) -> AppError {
    if e.is_timeout() { AppError::Invalid("ElevenLabs took too long to answer. Try again.".into()) } else if e.is_connect() { AppError::Invalid("Couldn't reach ElevenLabs (offline?).".into()) } else { AppError::Invalid(format!("ElevenLabs request failed: {e}")) }
}

pub(crate) fn client(secs: u64) -> AppResult<reqwest::Client> {
    reqwest::Client::builder().timeout(std::time::Duration::from_secs(secs)).user_agent(concat!("omnex/", env!("CARGO_PKG_VERSION"))).build().map_err(net)
}

/// Plain-words error from an ElevenLabs reply.
pub fn explain(status: u16, body: &str) -> String {
    let detail = serde_json::from_str::<Value>(body).ok().and_then(|v| {
        let d = v.get("detail")?;
        d.get("message").and_then(Value::as_str).map(str::to_string).or_else(|| d.as_str().map(str::to_string)).or_else(|| d.as_array().and_then(|a| a.first()).and_then(|x| x.get("msg")).and_then(Value::as_str).map(str::to_string))
    });
    match status {
        401 if detail.as_deref().is_some_and(|d| d.contains("permission")) => {
            let d = detail.unwrap_or_default();
            let perm = d.split("permission ").nth(1).and_then(|r| r.split_whitespace().next()).unwrap_or("this");
            format!("Your ElevenLabs connection doesn't include this yet (it needs “{perm}”). Use Fix connection to update it in one step.")
        }
        401 => "ElevenLabs didn't accept the API key. Check it in Accounts → ElevenLabs.".into(),
        402 => detail.unwrap_or_else(|| "Your ElevenLabs plan doesn't include this, or you're out of credits.".into()),
        429 => "ElevenLabs is busy or you've hit your plan's limit. Try again in a moment.".into(),
        _ => detail.unwrap_or_else(|| format!("ElevenLabs returned an error ({status}).")),
    }
}

async fn check(r: reqwest::Response) -> AppResult<reqwest::Response> {
    if r.status().is_success() { return Ok(r); }
    let s = r.status().as_u16();
    let body = r.text().await.unwrap_or_default();
    if is_missing_permission(s, &body) { remember_missing(&body); }
    Err(AppError::Invalid(explain(s, &body)))
}

async fn get_json(path: &str) -> AppResult<Value> {
    let r = client(30)?.get(format!("{API}{path}")).header("xi-api-key", key()?).send().await.map_err(net)?;
    check(r).await?.json().await.map_err(net)
}

fn voice_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("voice");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

fn slug(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
    t.split('-').filter(|x| !x.is_empty()).take(6).collect::<Vec<_>>().join("-")
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Clip { pub data_url: String, pub path: String, pub bytes: usize }

/// Saves audio in Omnex's voice folder and returns it ready to play.
pub(crate) fn keep(app: &AppHandle, kind: &str, label: &str, bytes: &[u8], mime: &str) -> AppResult<Clip> {
    let ext = if mime.contains("wav") { "wav" } else { "mp3" };
    let path = voice_dir(app)?.join(format!("{}-{kind}-{}.{ext}", chrono::Local::now().format("%Y%m%d-%H%M%S"), slug(label)));
    std::fs::write(&path, bytes)?;
    Ok(Clip { data_url: format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)), path: path.display().to_string(), bytes: bytes.len() })
}

fn record_chars(n: usize) {
    crate::metrics::add(now_ms(), "elevenlabs", "default", "voice.chars", n as f64, "elevenlabs");
}

// ---------- account ----------

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ElStatus {
    pub connected: bool,
    pub source: Option<String>,
    pub tier: Option<String>,
    pub used: f64,
    pub limit: f64,
    pub resets_at: Option<i64>,
    pub voice_slots_used: Option<i64>,
    pub voice_limit: Option<i64>,
    pub can_clone: bool,
    pub can_professional: bool,
    pub name: Option<String>,
    pub error: Option<String>,
    /// 5.7.1: permissions this key lacks (see FEATURES); empty when everything works.
    pub missing: Vec<String>,
}

/// Who you're signed in as, your plan and how much is left.
#[tauri::command]
pub async fn el_status() -> AppResult<ElStatus> {
    let source = if crate::security::read("elevenlabs").ok().flatten().is_some() { Some("vault") } else if std::env::var("ELEVENLABS_API_KEY").is_ok_and(|k| !k.is_empty()) { Some("environment") } else { None };
    if source.is_none() { return Ok(ElStatus::default()); }
    let mut s = ElStatus { connected: true, source: source.map(str::to_string), ..Default::default() };
    match get_json("/v1/user").await {
        Ok(u) => {
            s.name = u.get("first_name").and_then(Value::as_str).map(str::to_string);
            if let Some(sub) = u.get("subscription") {
                s.tier = sub.get("tier").and_then(Value::as_str).map(str::to_string);
                s.used = sub.get("character_count").and_then(Value::as_f64).unwrap_or(0.0);
                s.limit = sub.get("character_limit").and_then(Value::as_f64).unwrap_or(0.0);
                s.resets_at = sub.get("next_character_count_reset_unix").and_then(Value::as_i64).map(|t| t * 1000);
                s.voice_slots_used = sub.get("voice_slots_used").and_then(Value::as_i64);
                s.voice_limit = sub.get("voice_limit").and_then(Value::as_i64);
                s.can_clone = sub.get("can_use_instant_voice_cloning").and_then(Value::as_bool).unwrap_or(false);
                s.can_professional = sub.get("can_use_professional_voice_cloning").and_then(Value::as_bool).unwrap_or(false);
            }
        }
        Err(e) => s.error = Some(e.to_string()),
    }
    if s.error.is_none() { s.missing = missing_now(false).await; }
    Ok(s)
}

// ---------- voices ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Voice { pub voice_id: String, pub name: String, pub category: Option<String>, pub description: Option<String>, pub labels: Vec<(String, String)>, pub preview_url: Option<String> }

pub fn parse_voice(v: &Value) -> Option<Voice> {
    let s = |k: &str| v.get(k).and_then(Value::as_str).filter(|x| !x.is_empty()).map(str::to_string);
    let mut labels: Vec<(String, String)> = v.get("labels").and_then(Value::as_object).map(|o| o.iter().filter_map(|(k, x)| Some((k.clone(), x.as_str()?.to_string()))).collect()).unwrap_or_default();
    labels.sort();
    Some(Voice { voice_id: s("voice_id")?, name: s("name").unwrap_or_else(|| "Unnamed voice".into()), category: s("category"), description: s("description"), labels, preview_url: s("preview_url") })
}

/// Your voices (premade, designed, cloned and added from the library).
#[tauri::command]
pub async fn el_voices() -> AppResult<Vec<Voice>> {
    let v = get_json("/v1/voices").await?;
    let mut list: Vec<Voice> = v.get("voices").and_then(Value::as_array).map(|a| a.iter().filter_map(parse_voice).collect()).unwrap_or_default();
    list.sort_by(|a, b| (a.category.as_deref() == Some("premade")).cmp(&(b.category.as_deref() == Some("premade"))).then(a.name.cmp(&b.name)));
    Ok(list)
}

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSettings { pub stability: f64, pub similarity_boost: f64, pub style: f64, pub use_speaker_boost: bool, pub speed: f64 }
impl Default for VoiceSettings { fn default() -> Self { VoiceSettings { stability: 0.5, similarity_boost: 0.75, style: 0.0, use_speaker_boost: true, speed: 1.0 } } }
impl VoiceSettings {
    fn json(&self) -> Value { json!({ "stability": self.stability, "similarity_boost": self.similarity_boost, "style": self.style, "use_speaker_boost": self.use_speaker_boost, "speed": self.speed }) }
}

/// A voice's saved settings.
#[tauri::command]
pub async fn el_voice_settings(voice_id: String) -> AppResult<VoiceSettings> {
    let v = get_json(&format!("/v1/voices/{voice_id}/settings")).await?;
    let d = VoiceSettings::default();
    let f = |k: &str, def: f64| v.get(k).and_then(Value::as_f64).unwrap_or(def);
    Ok(VoiceSettings { stability: f("stability", d.stability), similarity_boost: f("similarity_boost", d.similarity_boost), style: f("style", d.style), use_speaker_boost: v.get("use_speaker_boost").and_then(Value::as_bool).unwrap_or(true), speed: f("speed", 1.0) })
}

/// Saves a voice's default settings.
#[tauri::command]
pub async fn el_voice_settings_save(voice_id: String, settings: VoiceSettings) -> AppResult<()> {
    let r = client(30)?.post(format!("{API}/v1/voices/{voice_id}/settings/edit")).header("xi-api-key", key()?).json(&settings.json()).send().await.map_err(net)?;
    check(r).await?;
    Ok(())
}

/// Renames a voice or changes its description.
#[tauri::command]
pub async fn el_voice_edit(voice_id: String, name: String, description: Option<String>) -> AppResult<()> {
    let mut form = reqwest::multipart::Form::new().text("name", name);
    if let Some(d) = description { form = form.text("description", d); }
    let r = client(30)?.post(format!("{API}/v1/voices/{voice_id}/edit")).header("xi-api-key", key()?).multipart(form).send().await.map_err(net)?;
    check(r).await?;
    Ok(())
}

/// Deletes one of your voices from ElevenLabs (premade voices can't be deleted).
#[tauri::command]
pub async fn el_voice_delete(db: State<'_, Db>, voice_id: String) -> AppResult<()> {
    let r = client(30)?.delete(format!("{API}/v1/voices/{voice_id}")).header("xi-api-key", key()?).send().await.map_err(net)?;
    check(r).await?;
    db.audit("elevenlabs.voice_delete", &voice_id)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model { pub model_id: String, pub name: String, pub description: Option<String>, pub tts: bool, pub sts: bool, pub languages: usize }

/// Models available to your account.
#[tauri::command]
pub async fn el_models() -> AppResult<Vec<Model>> {
    let v = get_json("/v1/models").await?;
    Ok(v.as_array().map(|a| a.iter().filter_map(|m| Some(Model {
        model_id: m.get("model_id")?.as_str()?.to_string(),
        name: m.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
        description: m.get("description").and_then(Value::as_str).map(str::to_string),
        tts: m.get("can_do_text_to_speech").and_then(Value::as_bool).unwrap_or(false),
        sts: m.get("can_do_voice_conversion").and_then(Value::as_bool).unwrap_or(false),
        languages: m.get("languages").and_then(Value::as_array).map(Vec::len).unwrap_or(0),
    })).collect()).unwrap_or_default())
}

// ---------- text to speech ----------

/// Speaks `text` with a voice and returns the audio (also saved in the voice folder).
#[tauri::command]
pub async fn el_tts(app: AppHandle, db: State<'_, Db>, voice_id: String, model_id: Option<String>, text: String, settings: Option<VoiceSettings>) -> AppResult<Clip> {
    if text.trim().is_empty() { return Err(AppError::Invalid("Type something to say.".into())); }
    // The privacy firewall applies to voice like any other AI request.
    if crate::gateway::firewall_on(&db) && let Some(hit) = crate::firewall::scan(&text).into_iter().next() {
        return Err(AppError::Invalid(format!("The privacy firewall stopped this: it looks like it contains a {}. Remove it, or turn the firewall off in Settings.", hit.label.to_lowercase())));
    }
    let mut body = json!({ "text": text, "model_id": model_id.unwrap_or_else(|| "eleven_multilingual_v2".into()) });
    if let Some(s) = settings { body["voice_settings"] = s.json(); }
    let r = client(120)?.post(format!("{API}/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128")).header("xi-api-key", key()?).json(&body).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    record_chars(text.chars().count());
    keep(&app, "speech", &text, &bytes, "audio/mpeg")
}

// ---------- voice design ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview { pub generated_voice_id: String, pub data_url: String, pub duration: Option<f64> }

/// Voice Design: a description in your words → three voices to listen to.
#[tauri::command]
pub async fn el_design(description: String, text: Option<String>) -> AppResult<Vec<Preview>> {
    if description.trim().chars().count() < 20 { return Err(AppError::Invalid("Describe the voice in a bit more detail (at least 20 characters).".into())); }
    let mut body = json!({ "voice_description": description });
    match text.filter(|t| t.trim().chars().count() >= 100) {
        Some(t) => body["text"] = json!(t),
        None => body["auto_generate_text"] = json!(true),
    }
    let r = client(180)?.post(format!("{API}/v1/text-to-voice/create-previews")).header("xi-api-key", key()?).json(&body).send().await.map_err(net)?;
    let v: Value = check(r).await?.json().await.map_err(net)?;
    Ok(v.get("previews").and_then(Value::as_array).map(|a| a.iter().filter_map(|p| Some(Preview {
        generated_voice_id: p.get("generated_voice_id")?.as_str()?.to_string(),
        data_url: format!("data:{};base64,{}", p.get("media_type").and_then(Value::as_str).unwrap_or("audio/mpeg"), p.get("audio_base_64")?.as_str()?),
        duration: p.get("duration_secs").and_then(Value::as_f64),
    })).collect()).unwrap_or_default())
}

/// Saves a designed voice to your voices.
#[tauri::command]
pub async fn el_design_save(db: State<'_, Db>, name: String, description: String, generated_voice_id: String) -> AppResult<Voice> {
    let r = client(60)?.post(format!("{API}/v1/text-to-voice/create-voice-from-preview")).header("xi-api-key", key()?)
        .json(&json!({ "voice_name": name, "voice_description": description, "generated_voice_id": generated_voice_id })).send().await.map_err(net)?;
    let v: Value = check(r).await?.json().await.map_err(net)?;
    db.audit("elevenlabs.design_save", &name)?;
    parse_voice(&v).ok_or_else(|| AppError::Invalid("ElevenLabs didn't return the new voice.".into()))
}

// ---------- files picked by the person ----------

/// Picks audio files (recordings for cloning, or a clip to convert).
#[tauri::command]
pub async fn el_pick_audio(app: AppHandle, many: bool) -> AppResult<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let d = app.dialog().file().set_title("Choose audio").add_filter("Audio", &["mp3", "wav", "m4a", "ogg", "flac", "webm", "aac"]);
        let picked = if many { d.blocking_pick_files().unwrap_or_default() } else { d.blocking_pick_file().into_iter().collect() };
        Ok(picked.into_iter().filter_map(|p| p.into_path().ok()).map(|p| p.display().to_string()).collect())
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

fn audio_part(path: &str) -> AppResult<reqwest::multipart::Part> {
    let p = PathBuf::from(path);
    let meta = std::fs::metadata(&p).map_err(|_| AppError::Invalid(format!("Can't read {path}.")))?;
    if meta.len() > 50 * 1024 * 1024 { return Err(AppError::Invalid("That file is over 50 MB.".into())); }
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "audio".into());
    let mime = match p.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() { Some("wav") => "audio/wav", Some("m4a") | Some("aac") => "audio/mp4", Some("ogg") => "audio/ogg", Some("flac") => "audio/flac", Some("webm") => "audio/webm", _ => "audio/mpeg" };
    reqwest::multipart::Part::bytes(std::fs::read(&p)?).file_name(name).mime_str(mime).map_err(net)
}

/// Saves a recording made in Omnex (microphone, base64 webm) to the voice folder and returns its path.
#[tauri::command]
pub fn el_save_recording(app: AppHandle, data_base64: String) -> AppResult<String> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(data_base64.trim()).map_err(|_| AppError::Invalid("Bad recording.".into()))?;
    let path = voice_dir(&app)?.join(format!("{}-recording.webm", chrono::Local::now().format("%Y%m%d-%H%M%S")));
    std::fs::write(&path, bytes)?;
    Ok(path.display().to_string())
}

// ---------- instant voice cloning ----------

/// Instant voice clone from your recordings (one to a few minutes of clean speech works best).
#[tauri::command]
pub async fn el_clone(db: State<'_, Db>, name: String, description: Option<String>, files: Vec<String>, remove_noise: bool) -> AppResult<String> {
    if files.is_empty() { return Err(AppError::Invalid("Add at least one recording.".into())); }
    let mut form = reqwest::multipart::Form::new().text("name", name.clone()).text("remove_background_noise", remove_noise.to_string());
    if let Some(d) = description.filter(|d| !d.trim().is_empty()) { form = form.text("description", d); }
    for f in &files { form = form.part("files", audio_part(f)?); }
    let r = client(300)?.post(format!("{API}/v1/voices/add")).header("xi-api-key", key()?).multipart(form).send().await.map_err(net)?;
    let v: Value = check(r).await?.json().await.map_err(net)?;
    db.audit("elevenlabs.clone", &format!("{name} from {} file(s)", files.len()))?;
    Ok(v.get("voice_id").and_then(Value::as_str).unwrap_or("").to_string())
}

// ---------- voice library ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryVoice { pub public_owner_id: String, pub voice_id: String, pub name: String, pub description: Option<String>, pub accent: Option<String>, pub gender: Option<String>, pub age: Option<String>, pub use_case: Option<String>, pub language: Option<String>, pub preview_url: Option<String>, pub added_by: Option<i64> }

/// Community voices in the Voice Library.
#[tauri::command]
pub async fn el_library(search: Option<String>, gender: Option<String>, page: Option<u32>) -> AppResult<(Vec<LibraryVoice>, bool)> {
    let mut url = format!("/v1/shared-voices?page_size=30&page={}", page.unwrap_or(0));
    if let Some(s) = search.filter(|s| !s.trim().is_empty()) { url += &format!("&search={}", urlencoding(&s)); }
    if let Some(g) = gender.filter(|s| !s.is_empty()) { url += &format!("&gender={}", urlencoding(&g)); }
    let v = get_json(&url).await?;
    let s = |x: &Value, k: &str| x.get(k).and_then(Value::as_str).filter(|y| !y.is_empty()).map(str::to_string);
    let list = v.get("voices").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| Some(LibraryVoice {
        public_owner_id: s(x, "public_owner_id")?, voice_id: s(x, "voice_id")?, name: s(x, "name").unwrap_or_default(), description: s(x, "description"),
        accent: s(x, "accent"), gender: s(x, "gender"), age: s(x, "age"), use_case: s(x, "use_case"), language: s(x, "language"), preview_url: s(x, "preview_url"),
        added_by: x.get("cloned_by_count").and_then(Value::as_i64),
    })).collect()).unwrap_or_default();
    Ok((list, v.get("has_more").and_then(Value::as_bool).unwrap_or(false)))
}

fn urlencoding(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Adds a Voice Library voice to your voices.
#[tauri::command]
pub async fn el_library_add(db: State<'_, Db>, public_owner_id: String, voice_id: String, name: String) -> AppResult<String> {
    let r = client(30)?.post(format!("{API}/v1/voices/add/{public_owner_id}/{voice_id}")).header("xi-api-key", key()?).json(&json!({ "new_name": name })).send().await.map_err(net)?;
    let v: Value = check(r).await?.json().await.map_err(net)?;
    db.audit("elevenlabs.library_add", &name)?;
    Ok(v.get("voice_id").and_then(Value::as_str).unwrap_or("").to_string())
}

// ---------- speech to speech, sound effects, isolation, speech to text ----------

/// Changes the voice in a recording to one of your voices.
#[tauri::command]
pub async fn el_sts(app: AppHandle, voice_id: String, file: String, remove_noise: bool) -> AppResult<Clip> {
    let form = reqwest::multipart::Form::new().part("audio", audio_part(&file)?).text("model_id", "eleven_multilingual_sts_v2").text("remove_background_noise", remove_noise.to_string());
    let r = client(300)?.post(format!("{API}/v1/speech-to-speech/{voice_id}?output_format=mp3_44100_128")).header("xi-api-key", key()?).multipart(form).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    keep(&app, "voice-change", "converted", &bytes, "audio/mpeg")
}

/// Sound effects from a description.
#[tauri::command]
pub async fn el_sfx(app: AppHandle, text: String, seconds: Option<f64>, influence: Option<f64>) -> AppResult<Clip> {
    let mut body = json!({ "text": text });
    if let Some(s) = seconds.filter(|s| (0.5..=30.0).contains(s)) { body["duration_seconds"] = json!(s); }
    if let Some(i) = influence { body["prompt_influence"] = json!(i.clamp(0.0, 1.0)); }
    let r = client(180)?.post(format!("{API}/v1/sound-generation")).header("xi-api-key", key()?).json(&body).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    keep(&app, "sound", &text, &bytes, "audio/mpeg")
}

/// Removes background noise and music, keeping the voice.
#[tauri::command]
pub async fn el_isolate(app: AppHandle, file: String) -> AppResult<Clip> {
    let form = reqwest::multipart::Form::new().part("audio", audio_part(&file)?);
    let r = client(300)?.post(format!("{API}/v1/audio-isolation")).header("xi-api-key", key()?).multipart(form).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    keep(&app, "isolated", "voice", &bytes, "audio/mpeg")
}

/// Speech to text with ElevenLabs Scribe.
#[tauri::command]
pub async fn el_transcribe(file: String) -> AppResult<(String, Option<String>)> {
    let form = reqwest::multipart::Form::new().part("file", audio_part(&file)?).text("model_id", "scribe_v1");
    let r = client(300)?.post(format!("{API}/v1/speech-to-text")).header("xi-api-key", key()?).multipart(form).send().await.map_err(net)?;
    let v: Value = check(r).await?.json().await.map_err(net)?;
    Ok((v.get("text").and_then(Value::as_str).unwrap_or("").to_string(), v.get("language_code").and_then(Value::as_str).map(str::to_string)))
}

// ---------- history ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem { pub id: String, pub voice_name: Option<String>, pub text: Option<String>, pub model_id: Option<String>, pub at: i64, pub chars: Option<i64>, pub source: Option<String> }

/// Everything generated on your ElevenLabs account, newest first.
#[tauri::command]
pub async fn el_history(after: Option<String>) -> AppResult<(Vec<HistoryItem>, Option<String>)> {
    let mut url = "/v1/history?page_size=40".to_string();
    if let Some(a) = after { url += &format!("&start_after_history_item_id={}", urlencoding(&a)); }
    let v = get_json(&url).await?;
    let items: Vec<HistoryItem> = v.get("history").and_then(Value::as_array).map(|a| a.iter().filter_map(|h| Some(HistoryItem {
        id: h.get("history_item_id")?.as_str()?.to_string(),
        voice_name: h.get("voice_name").and_then(Value::as_str).map(str::to_string),
        text: h.get("text").and_then(Value::as_str).map(str::to_string),
        model_id: h.get("model_id").and_then(Value::as_str).map(str::to_string),
        at: h.get("date_unix").and_then(Value::as_i64).unwrap_or(0) * 1000,
        chars: match (h.get("character_count_change_from").and_then(Value::as_i64), h.get("character_count_change_to").and_then(Value::as_i64)) { (Some(a), Some(b)) => Some(b - a), _ => None },
        source: h.get("source").and_then(Value::as_str).map(str::to_string),
    })).collect()).unwrap_or_default();
    let next = if v.get("has_more").and_then(Value::as_bool) == Some(true) { v.get("last_history_item_id").and_then(Value::as_str).map(str::to_string) } else { None };
    Ok((items, next))
}

/// Audio of one history item.
#[tauri::command]
pub async fn el_history_audio(id: String) -> AppResult<String> {
    let r = client(120)?.get(format!("{API}/v1/history/{id}/audio")).header("xi-api-key", key()?).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    Ok(format!("data:audio/mpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

/// Only ElevenLabs' own preview files may be fetched (the app's security policy blocks remote audio).
pub fn preview_allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split('/').next().unwrap_or("");
    host == "storage.googleapis.com" && rest.starts_with("storage.googleapis.com/eleven-public-") || host.ends_with(".elevenlabs.io") || host == "elevenlabs.io"
}

/// A voice preview as playable data (cached in memory for the session).
#[tauri::command]
pub async fn el_preview(url: String) -> AppResult<String> {
    use std::sync::{LazyLock, Mutex};
    static CACHE: LazyLock<Mutex<std::collections::HashMap<String, String>>> = LazyLock::new(|| Mutex::new(Default::default()));
    if !preview_allowed(&url) { return Err(AppError::Invalid("Not an ElevenLabs preview.".into())); }
    if let Some(hit) = CACHE.lock().ok().and_then(|c| c.get(&url).cloned()) { return Ok(hit); }
    let r = client(60)?.get(&url).send().await.map_err(net)?;
    let bytes = check(r).await?.bytes().await.map_err(net)?;
    let d = format!("data:audio/mpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes));
    if let Ok(mut c) = CACHE.lock() { if c.len() > 200 { c.clear(); } c.insert(url, d.clone()); }
    Ok(d)
}

/// 5.12 (CORE-29): true when `path` really is inside `dir` after resolving `..` and links
/// (a plain starts_with lets `<voice>/../omnex.db` through).
fn inside(dir: &std::path::Path, path: &std::path::Path) -> bool {
    match (dir.canonicalize(), path.canonicalize()) {
        (Ok(d), Ok(p)) => p.starts_with(d),
        _ => false,
    }
}

/// Saves a clip (a file in the voice folder) somewhere you choose.
#[tauri::command]
pub async fn el_save_as(app: AppHandle, path: String) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let src = PathBuf::from(&path);
        let voice = voice_dir(&app)?;
        if !inside(&voice, &src) || !src.is_file() { return Err(AppError::Invalid("That clip isn't in Omnex's voice folder.".into())); }
        let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "clip.mp3".into());
        let Some(dest) = app.dialog().file().set_title("Save audio").set_file_name(&name).blocking_save_file() else { return Ok(None) };
        let dest = dest.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        std::fs::copy(&src, &dest)?;
        Ok(Some(dest.display().to_string()))
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

/// Opens a fixed page on elevenlabs.io (API keys, Voice Lab, pricing) in the browser.
#[tauri::command]
pub fn el_open_site(app: AppHandle, page: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let url = match page.as_str() { "keys" => "https://elevenlabs.io/app/settings/api-keys", "pricing" => "https://elevenlabs.io/pricing", _ => "https://elevenlabs.io/app/voice-lab" };
    app.opener().open_url(url, None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Opens the folder with every clip Omnex made.
#[tauri::command]
pub fn el_open_folder(app: AppHandle) -> AppResult<()> {
    let d = voice_dir(&app)?;
    tauri_plugin_opener::open_path(d.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}


// ---------- 5.7.1: what the key may do (probed without spending credits) ----------

/// (permission id, what it unlocks in Omnex)
pub const FEATURES: &[(&str, &str)] = &[
    ("voices_read", "Your voices"),
    ("voices_write", "Saving, editing, cloning and adding voices"),
    ("text_to_speech", "Speak and Read aloud"),
    ("voice_generation", "Voice Design"),
    ("speech_to_speech", "Voice changer"),
    ("sound_generation", "Sound effects"),
    ("audio_isolation", "Noise removal"),
    ("speech_to_text", "Speech to text"),
    ("speech_history_read", "History"),
    ("models_read", "Model list"),
];

/// A reply that means "this key lacks a permission" (401 naming a permission).
pub fn is_missing_permission(status: u16, body: &str) -> bool { status == 401 && body.contains("permission") }

/// Each probe is built to fail harmlessly when allowed (unknown voice, empty text, no file), so it never
/// generates audio or uses characters; only a missing permission answers 401.
async fn probe(c: &reqwest::Client, key: &str, perm: &str) -> Option<bool> {
    let fake = "omnex-permission-check";
    let rb = match perm {
        "voices_read" => c.get(format!("{API}/v1/voices")),
        "models_read" => c.get(format!("{API}/v1/models")),
        "speech_history_read" => c.get(format!("{API}/v1/history?page_size=1")),
        "text_to_speech" => c.post(format!("{API}/v1/text-to-speech/{fake}")).json(&json!({ "text": "." })),
        "speech_to_speech" => c.post(format!("{API}/v1/speech-to-speech/{fake}")),
        "sound_generation" => c.post(format!("{API}/v1/sound-generation")).json(&json!({ "text": "" })),
        "audio_isolation" => c.post(format!("{API}/v1/audio-isolation")),
        "speech_to_text" => c.post(format!("{API}/v1/speech-to-text")),
        "voice_generation" => c.post(format!("{API}/v1/text-to-voice/create-previews")).json(&json!({ "voice_description": "x" })),
        _ => return None,
    };
    let r = rb.header("xi-api-key", key).send().await.ok()?;
    let s = r.status().as_u16();
    let body = r.text().await.unwrap_or_default();
    Some(!is_missing_permission(s, &body))
}

/// Permissions this key is missing (empty = everything works). None if the key itself isn't accepted.
async fn missing_for(key: &str) -> AppResult<Option<Vec<String>>> {
    let c = client(15)?;
    let u = c.get(format!("{API}/v1/user")).header("xi-api-key", key).send().await.map_err(net)?;
    if u.status().as_u16() == 401 {
        let body = u.text().await.unwrap_or_default();
        if !body.contains("permission") { return Ok(None); }
    }
    let mut missing = Vec::new();
    for (perm, _) in FEATURES {
        if probe(&c, key, perm).await == Some(false) { missing.push((*perm).to_string()); }
    }
    Ok(Some(missing))
}

type PermCache = Option<(u64, Vec<String>)>;
static PERMS: std::sync::Mutex<PermCache> = std::sync::Mutex::new(None);

fn key_hash(k: &str) -> u64 { use std::hash::{Hash, Hasher}; let mut h = std::collections::hash_map::DefaultHasher::new(); k.hash(&mut h); h.finish() }

/// The permission named in a missing-permission reply ("…missing the permission voices_write to…").
pub fn permission_named(body: &str) -> Option<String> {
    let after = body.split("permission ").nth(1)?;
    let p: String = after.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
    (!p.is_empty()).then_some(p)
}

/// 5.7.1: some permissions (voices_write) can only be seen when an action needs them. Remember it so the
/// app shows that feature as off with Fix connection from then on.
fn remember_missing(body: &str) {
    let (Some(p), Ok(k)) = (permission_named(body), key()) else { return };
    let h = key_hash(&k);
    if let Ok(mut g) = PERMS.lock() {
        match g.as_mut() {
            Some((hh, m)) if *hh == h => { if !m.contains(&p) { m.push(p); } }
            _ => *g = Some((h, vec![p])),
        }
    }
}

/// Missing permissions for the key in use, checked once per key and remembered.
pub async fn missing_now(force: bool) -> Vec<String> {
    let Ok(k) = key() else { return vec![] };
    let h = key_hash(&k);
    if !force && let Some((hh, m)) = PERMS.lock().ok().and_then(|g| g.clone()) && hh == h { return m; }
    let m = missing_for(&k).await.ok().flatten().unwrap_or_default();
    if let Ok(mut g) = PERMS.lock() { *g = Some((h, m.clone())); }
    m
}

// ---------- 5.7.1: Connect without pasting ----------

static WATCHING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// An ElevenLabs API key copied to the clipboard (they start with "sk_").
pub fn looks_like_key(s: &str) -> Option<String> {
    let t = s.trim();
    (t.starts_with("sk_") && t.len() >= 30 && t.len() <= 120 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).then(|| t.to_string())
}

fn read_clipboard() -> Option<String> {
    #[cfg(windows)]
    let out = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"]).creation_flags(0x0800_0000).output().ok()?
    };
    #[cfg(not(windows))]
    let out = std::process::Command::new("pbpaste").output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn clear_clipboard() {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value $null"]).creation_flags(0x0800_0000).status();
    }
    #[cfg(not(windows))]
    {
        use std::io::Write;
        if let Ok(mut c) = std::process::Command::new("pbcopy").stdin(std::process::Stdio::piped()).spawn() { if let Some(s) = c.stdin.as_mut() { let _ = s.write_all(b""); } let _ = c.wait(); }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Connected { ok: bool, name: Option<String>, missing: Vec<String>, error: Option<String> }

/// Starts "Connect ElevenLabs": opens the API key page, then watches the clipboard (only while this runs,
/// up to 10 minutes) for a new ElevenLabs key. When one is copied it's checked, saved in the vault,
/// cleared from the clipboard, and `omnex://elevenlabs-connected` tells the app.
#[tauri::command]
pub fn el_connect_start(app: AppHandle) -> AppResult<()> {
    use tauri::Emitter;
    let _ = el_open_site(app.clone(), "keys".into());
    if WATCHING.swap(true, std::sync::atomic::Ordering::SeqCst) { return Ok(()); }
    let current = key().ok();
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        let mut seen = read_clipboard().and_then(|s| looks_like_key(&s)); // ignore whatever was already copied
        while WATCHING.load(std::sync::atomic::Ordering::SeqCst) && start.elapsed() < std::time::Duration::from_secs(600) {
            std::thread::sleep(std::time::Duration::from_millis(1200));
            let Some(k) = read_clipboard().and_then(|s| looks_like_key(&s)) else { continue };
            if seen.as_deref() == Some(k.as_str()) || current.as_deref() == Some(k.as_str()) { continue; }
            seen = Some(k.clone());
            let checked = tauri::async_runtime::block_on(async {
                let m = missing_for(&k).await?;
                let name = if m.is_some() { get_json_with(&k, "/v1/user").await.ok().and_then(|u| u.get("first_name").and_then(Value::as_str).map(str::to_string)) } else { None };
                Ok::<_, AppError>((m, name))
            });
            match checked {
                Ok((Some(missing), name)) => {
                    if let Err(e) = crate::security::store("elevenlabs", &k) {
                        let _ = app.emit("omnex://elevenlabs-connected", Connected { ok: false, name: None, missing: vec![], error: Some(e.to_string()) });
                        break;
                    }
                    clear_clipboard();
                    if let Ok(mut g) = PERMS.lock() { *g = Some((key_hash(&k), missing.clone())); }
                    let _ = app.state::<Db>().audit("elevenlabs.connect", &format!("key saved from clipboard; missing {}", missing.join(",")));
                    let _ = app.emit("omnex://elevenlabs-connected", Connected { ok: true, name, missing, error: None });
                    break;
                }
                Ok((None, _)) => { let _ = app.emit("omnex://elevenlabs-connected", Connected { ok: false, name: None, missing: vec![], error: Some("ElevenLabs didn't accept that key. Copy it again from the key page.".into()) }); }
                Err(_) => {}
            }
        }
        WATCHING.store(false, std::sync::atomic::Ordering::SeqCst);
    });
    Ok(())
}

/// Stops watching the clipboard.
#[tauri::command]
pub fn el_connect_stop() { WATCHING.store(false, std::sync::atomic::Ordering::SeqCst); }

async fn get_json_with(key: &str, path: &str) -> AppResult<Value> {
    let r = client(20)?.get(format!("{API}{path}")).header("xi-api-key", key).send().await.map_err(net)?;
    check(r).await?.json().await.map_err(net)
}

/// Checks again what the key may do (after you change its permissions on elevenlabs.io).
#[tauri::command]
pub async fn el_permissions_refresh() -> Vec<String> { missing_now(true).await }

#[cfg(test)]
mod tests {
    use super::*;

    /// CORE-18: Offline mode stops every ElevenLabs call.
    #[test]
    fn offline_mode_blocks_elevenlabs() {
        let db = Db::open_in_memory().unwrap();
        assert!(offline_guard(Some(&db)).is_ok());
        db.setting_set("offline.enabled", "1").unwrap();
        assert!(offline_guard(Some(&db)).unwrap_err().to_string().contains("Offline mode"));
        assert!(offline_guard(None).is_ok());
    }

    /// CORE-29: `..` can't walk out of the voice folder.
    #[test]
    fn save_as_stays_in_the_voice_folder() {
        let root = std::env::temp_dir().join(format!("omnex-voice-{}", crate::storage::new_id()));
        let voice = root.join("voice");
        std::fs::create_dir_all(&voice).unwrap();
        std::fs::write(voice.join("clip.mp3"), b"x").unwrap();
        std::fs::write(root.join("omnex.db"), b"x").unwrap();
        assert!(inside(&voice, &voice.join("clip.mp3")));
        assert!(voice.join("../omnex.db").starts_with(&voice), "the old check let this through");
        assert!(!inside(&voice, &voice.join("../omnex.db")));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_voices() {
        let v = json!({"voice_id":"abc","name":"Rachel","category":"premade","labels":{"accent":"american","gender":"female"},"preview_url":"https://x/p.mp3","description":""});
        let p = parse_voice(&v).unwrap();
        assert_eq!(p.labels, vec![("accent".into(), "american".into()), ("gender".into(), "female".into())]);
        assert_eq!(p.description, None);
        assert!(parse_voice(&json!({"name":"no id"})).is_none());
    }

    #[test]
    fn errors_in_plain_words() {
        assert!(explain(401, "").contains("didn't accept"));
        let perm = explain(401, r#"{"detail":{"status":"missing_permissions","message":"The API key you used is missing the permission speech_history_read to execute this operation."}}"#);
        assert!(perm.contains("speech_history_read") && perm.contains("Fix connection"), "{perm}");
        assert!(is_missing_permission(401, &perm.replace("needs", "permission")));
        assert!(!is_missing_permission(404, "permission"));
        assert_eq!(permission_named("The API key you used is missing the permission voices_write to execute this operation.").as_deref(), Some("voices_write"));
        assert_eq!(permission_named("nothing here"), None);
        assert_eq!(looks_like_key("  sk_0123456789abcdef0123456789abcdef0123456789abcdef 
").as_deref(), Some("sk_0123456789abcdef0123456789abcdef0123456789abcdef"));
        assert!(looks_like_key("sk_short").is_none());
        assert!(looks_like_key("hello sk_0123456789abcdef0123456789abcdef0123").is_none());
        assert_eq!(explain(422, r#"{"detail":[{"msg":"text too long"}]}"#), "text too long");
        assert_eq!(explain(400, r#"{"detail":{"status":"x","message":"Voice not found"}}"#), "Voice not found");
        assert!(explain(500, "oops").contains("500"));
    }

    #[test]
    fn previews_only_from_elevenlabs() {
        assert!(preview_allowed("https://storage.googleapis.com/eleven-public-prod/premade/voices/x/p.mp3"));
        assert!(preview_allowed("https://api.elevenlabs.io/v1/x"));
        assert!(!preview_allowed("https://storage.googleapis.com/other-bucket/x.mp3"));
        assert!(!preview_allowed("http://storage.googleapis.com/eleven-public-prod/x"));
        assert!(!preview_allowed("https://evil.com/elevenlabs.io"));
    }

    #[test]
    #[ignore = "calls ElevenLabs with this computer's key (no audio, no credits)"]
    fn permissions_on_this_computer() {
        let k = std::env::var("ELEVENLABS_API_KEY").expect("ELEVENLABS_API_KEY");
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let m = rt.block_on(missing_for(&k)).unwrap();
        println!("key accepted: {} · missing: {:?}", m.is_some(), m);
    }

    #[test]
    fn helpers() {
        assert_eq!(slug("Hello, World! This is Omnex speaking today"), "hello-world-this-is-omnex-speaking");
        assert_eq!(urlencoding("deep voice & calm"), "deep%20voice%20%26%20calm");
        let s = VoiceSettings::default();
        assert_eq!(s.json()["similarity_boost"], 0.75);
    }
}
