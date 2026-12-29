//! Voice Studio (local and free): projects → characters → script → takes → export, new voices and effects.
//! The page is src/pages/LocalVoiceStudio.tsx with its logic in src/lib/voice/studio/*.ts.
//!
//! Engines, all on this computer: Orpheus (main; the voice lab's quality-gated clone API on :8095 and the
//! fine-tuned voices on :8091), Kokoro (instant drafts and blends, through voice_tts's sherpa-onnx program)
//! and Chatterbox (copies a voice from a clip, :8092). ElevenLabs stays in the old studio as a clearly
//! labeled paid option; its clips come in through vs_take_import. Effects and export run ffmpeg with
//! argument lists (never a shell). New voices go into the Voice Library's library.json.

pub mod consent;
pub mod effects;
pub mod engines;
pub mod export;
pub mod kokoro;
pub mod projects;
pub mod voices;
pub mod wav;

use std::collections::BTreeMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;
use effects::{Format, Fx};

/// Where projects live on this computer (device.* never syncs).
pub const ROOT_KEY: &str = "device.voiceStudio.root";
/// Shared with the Voice Library.
pub const LIBRARY_KEY: &str = crate::voice_library::LIBRARY_PATH_KEY;
pub const AI_MODEL_KEY: &str = "device.voiceStudio.aiModel";
const MAX_TEXT: usize = 2500;
const MAX_AUDIO: u64 = 80 * 1024 * 1024;

fn bad(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

fn data_dir(app: &AppHandle) -> AppResult<PathBuf> {
    crate::versions::data_dir(app.path()).map_err(|e| bad(e.to_string()))
}

/// G:\OmnexWork\voice-projects when there is a G: drive (the owner keeps work on G:), else Omnex's data folder.
pub fn default_root(data: &Path, g_exists: bool) -> PathBuf {
    if cfg!(windows) && g_exists { PathBuf::from(r"G:\OmnexWork\voice-projects") } else { data.join("voice-projects") }
}

fn root(app: &AppHandle) -> AppResult<PathBuf> {
    let set = app.state::<Db>().setting_get(ROOT_KEY)?.filter(|s| !s.trim().is_empty());
    let r = match set {
        Some(s) => PathBuf::from(s.trim()),
        None => default_root(&data_dir(app)?, Path::new("G:\\").exists()),
    };
    std::fs::create_dir_all(&r).map_err(|e| bad(format!("Can't use the Voice Studio folder {}: {e}", r.display())))?;
    Ok(r)
}

/// The Voice Library file (voice_library.rs decides: the saved path, else the voice lab's default); on a
/// computer with no default (macOS), a library in Omnex's data folder.
pub fn library_file_for(setting: Option<&str>, data: &Path) -> PathBuf {
    let p = crate::voice_library::library_file(setting);
    if p.as_os_str().is_empty() { data.join("voice-library").join("library.json") } else { p }
}

fn library_file(app: &AppHandle) -> AppResult<PathBuf> {
    let s = app.state::<Db>().setting_get(LIBRARY_KEY)?;
    Ok(library_file_for(s.as_deref(), &data_dir(app)?))
}

fn ffmpeg_bin() -> AppResult<PathBuf> {
    effects::find_tool("ffmpeg").ok_or_else(|| bad("ffmpeg isn't installed. Get it in Installs → FFmpeg (or winget install Gyan.FFmpeg), then try again."))
}

async fn run_ffmpeg(args: Vec<String>) -> Result<(), String> {
    let bin = ffmpeg_bin().map_err(|e| e.to_string())?;
    let out = crate::server::cmd::run(&bin, &args, Duration::from_secs(600)).await.map_err(|e| e.to_string())?;
    if out.ok {
        Ok(())
    } else {
        let last = out.stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("no details").trim().chars().take(240).collect::<String>();
        Err(format!("ffmpeg failed: {last}"))
    }
}

fn data_url_of(path: &Path) -> AppResult<String> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > MAX_AUDIO {
        return Err(bad("That audio file is too big to play here."));
    }
    let mime = match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "webm" => "audio/webm",
        _ => "audio/wav",
    };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(std::fs::read(path)?)))
}

// ---------- takes ----------

/// A Kokoro recipe (blend) for designed voices and drafts. Mirrors DesignRecipe in design.ts.
#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Recipe {
    pub mix: BTreeMap<String, f64>,
    pub lang: String,
    pub speed: f64,
    pub pitch_semitones: f64,
    pub roughness: f64,
    pub effects: Vec<String>,
}

fn one() -> f64 {
    1.0
}
fn half() -> f64 {
    0.5
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TakeReq {
    pub project: String,
    pub line_id: String,
    #[serde(default)]
    pub take_no: u32,
    /// "orpheus", "kokoro" or "chatterbox".
    pub engine: String,
    pub voice: String,
    /// Already prepared for the engine (tags only for Orpheus; see delivery.ts prepareText).
    pub text: String,
    #[serde(default)]
    pub recipe: Option<Recipe>,
    #[serde(default = "one")]
    pub speed: f64,
    #[serde(default)]
    pub pitch: f64,
    #[serde(default = "half")]
    pub energy: f64,
    #[serde(default)]
    pub pause_before: f64,
    #[serde(default)]
    pub pause_after: f64,
    /// Character effects and rooms for this character.
    #[serde(default)]
    pub effects: Vec<String>,
}

pub struct Synth {
    pub wav: Vec<u8>,
    pub gate: Option<String>,
    pub attempts: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TakeOut {
    /// Relative to the project folder (stored in project.json).
    pub file: String,
    pub path: String,
    pub metrics: wav::Metrics,
    pub gate: Option<String>,
    pub attempts: Option<String>,
    pub took_seconds: f64,
}

/// The effects a take gets: the line's sliders, the character's effects and, for Kokoro drafts of a designed
/// voice, the recipe's pitch, roughness and effects.
pub fn take_fx(req: &TakeReq) -> Fx {
    let mut fx = Fx::default();
    let kokoro_recipe = req.recipe.as_ref().filter(|_| req.engine == "kokoro");
    if let Some(r) = kokoro_recipe {
        fx.pitch += r.pitch_semitones;
        fx.roughness = r.roughness;
        fx.effects.extend(r.effects.iter().cloned());
    }
    fx.pitch += req.pitch.clamp(-6.0, 6.0);
    for e in &req.effects {
        if !fx.effects.contains(e) {
            fx.effects.push(e.clone());
        }
    }
    fx.speed = if engines::engine_does_speed(&req.engine) { 1.0 } else { req.speed.clamp(0.7, 1.3) };
    fx.gain_db = ((req.energy.clamp(0.0, 1.0) - 0.5) * 8.0 * 10.0).round() / 10.0;
    fx.pause_before = req.pause_before.clamp(0.0, 2.0);
    fx.pause_after = req.pause_after.clamp(0.0, 2.0);
    fx
}

pub fn fx_is_plain(fx: &Fx) -> bool {
    Fx { level_lufs: Fx::default().level_lufs, ..fx.clone() } == Fx::default()
}

/// One take: speak (synth), apply the effects (ffmpeg, skipped when there are none), measure.
pub async fn make_take<S, SF, F, FF>(project_dir: &Path, req: &TakeReq, now: i64, synth: S, ffmpeg: F) -> Result<TakeOut, String>
where
    S: FnOnce() -> SF,
    SF: Future<Output = Result<Synth, String>>,
    F: Fn(Vec<String>) -> FF,
    FF: Future<Output = Result<(), String>>,
{
    let rel = projects::take_rel(&req.line_id, req.take_no.max(1), now, "wav")?;
    let out = project_dir.join(&rel);
    std::fs::create_dir_all(out.parent().ok_or("bad take path")?).map_err(|e| e.to_string())?;
    let t0 = std::time::Instant::now();
    let s = synth().await?;
    wav::decode(&s.wav).map_err(|e| format!("The voice engine sent something that isn't audio: {e}"))?;
    let fx = take_fx(req);
    if fx_is_plain(&fx) {
        std::fs::write(&out, &s.wav).map_err(|e| e.to_string())?;
    } else {
        let raw = out.with_extension("raw.wav");
        std::fs::write(&raw, &s.wav).map_err(|e| e.to_string())?;
        let res = ffmpeg(effects::ffmpeg_args(&raw, &out, &fx, Format::Wav)?).await;
        let _ = std::fs::remove_file(&raw);
        res?;
    }
    let m = wav::measure(&wav::decode(&std::fs::read(&out).map_err(|e| e.to_string())?)?);
    Ok(TakeOut { file: rel, path: out.display().to_string(), metrics: m, gate: s.gate, attempts: s.attempts, took_seconds: t0.elapsed().as_secs_f64() })
}

async fn synth_http(url: &str, body: Value, timeout: u64) -> Result<Synth, String> {
    if !crate::providers::is_loopback(url) {
        return Err("Speech servers must run on this computer.".into());
    }
    // Justin's voice on demand: load the model first when it was unloaded for being idle (clone_voice).
    let voice = body["voice"].as_str().unwrap_or("").to_string();
    let clone = crate::clone_voice::is_clone_target(url, &voice);
    let _use = clone.then(|| crate::clone_voice::Use::begin(true));
    if clone {
        crate::clone_voice::get_ready(url, &voice, body["input"].as_str().unwrap_or(""), None, false).await?;
    }
    let r = crate::providers::http()
        .post(format!("{url}/v1/audio/speech"))
        .json(&body)
        .timeout(Duration::from_secs(timeout))
        .send()
        .await
        .map_err(|_| format!("The speech server at {url} didn't answer. Start it (G:\\OmnexWork\\voicelab\\start-all-voice-servers.cmd), or pick Kokoro for a quick draft."))?;
    let status = r.status();
    let h = |k: &str| r.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let (gate, attempts) = (h("x-gate"), h("x-attempts"));
    if !status.is_success() {
        let msg = r.text().await.unwrap_or_default();
        let msg = serde_json::from_str::<Value>(&msg).ok().and_then(|v| v.pointer("/error/message").and_then(Value::as_str).map(str::to_string)).unwrap_or(msg);
        return Err(format!("The speech server answered {status}: {}", msg.chars().take(200).collect::<String>()));
    }
    let wav = r.bytes().await.map_err(|e| format!("The audio didn't arrive: {e}"))?.to_vec();
    Ok(Synth { wav, gate, attempts })
}

/// Kokoro through voice_tts's program: a plain voice by name, or a blend (copy of voices.bin).
async fn synth_kokoro(db: &Db, work: &Path, voice: &str, recipe: Option<&Recipe>, speed: f64, text: &str) -> Result<Synth, String> {
    let st = crate::voice_tts::status(db);
    let (Some(exe), Some(model)) = (st.exe.clone(), st.models.iter().find(|m| m.kind == "kokoro").cloned()) else {
        return Err("Kokoro isn't set up: get it in Installs → Natural voice.".into());
    };
    let dir = PathBuf::from(&model.dir);
    let names: Vec<&str> = model.voices.iter().map(String::as_str).collect();
    let mix: Vec<(String, f64)> = recipe.map(|r| r.mix.iter().map(|(k, v)| (k.clone(), *v)).collect()).unwrap_or_default();
    let (voices_file, sid, british, speed) = if !mix.is_empty() {
        let path = kokoro::blend_path(work, &mix);
        let sid = if path.exists() {
            (std::fs::metadata(&path).map(|m| m.len() as usize / 4 / kokoro::PER).unwrap_or(1).max(1) - 1) as u32
        } else {
            let (orig, p2, n2, m2) = (dir.join("voices.bin"), path.clone(), names.iter().map(|s| s.to_string()).collect::<Vec<_>>(), mix.clone());
            tauri::async_runtime::spawn_blocking(move || {
                let refs: Vec<&str> = n2.iter().map(String::as_str).collect();
                kokoro::write_blend_file(&orig, &p2, &refs, &m2)
            })
            .await
            .map_err(|e| e.to_string())??
        };
        let r = recipe.expect("mix came from the recipe");
        (path, sid, r.lang == "gb", r.speed * speed)
    } else {
        let sid = names.iter().position(|n| *n == voice).ok_or_else(|| format!("Kokoro has no voice called {voice}."))? as u32;
        (dir.join("voices.bin"), sid, voice.starts_with('b'), speed)
    };
    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    let out = work.join(format!("kokoro-{}-{}.wav", std::process::id(), crate::storage::now_ms()));
    let args = kokoro::kokoro_args(&dir, &voices_file, british, sid, speed, &out, text);
    let exe = PathBuf::from(exe);
    let mut c = crate::server::cmd::command(&exe, &args);
    if let Some(d) = exe.parent() {
        c.current_dir(d);
    }
    let res = tokio::time::timeout(Duration::from_secs(120), c.output()).await.map_err(|_| "Kokoro took too long.".to_string())?.map_err(|e| format!("Kokoro didn't start: {e}"))?;
    let bytes = std::fs::read(&out).ok();
    let _ = std::fs::remove_file(&out);
    match bytes {
        Some(b) if res.status.success() && b.len() > 44 => Ok(Synth { wav: b, gate: None, attempts: None }),
        _ => Err(format!("Kokoro failed: {}", String::from_utf8_lossy(&res.stderr).lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("no details").chars().take(200).collect::<String>())),
    }
}

async fn synth_for(app: &AppHandle, work: &Path, req: &TakeReq) -> Result<Synth, String> {
    let text: String = req.text.trim().chars().take(MAX_TEXT).collect();
    if text.is_empty() {
        return Err("The line has no words.".into());
    }
    match req.engine.as_str() {
        "orpheus" => synth_http(engines::orpheus_url(&req.voice), engines::speech_body("orpheus", &req.voice, &text, req.energy), 600).await,
        "chatterbox" => synth_http(engines::CHATTERBOX_URL, engines::speech_body("chatterbox", &req.voice, &text, req.energy), 900).await,
        "kokoro" => {
            let db = app.state::<Db>();
            synth_kokoro(&db, work, &req.voice, req.recipe.as_ref(), req.speed.clamp(0.7, 1.3), &text).await
        }
        other => Err(format!("Unknown engine {other}. ElevenLabs takes come in through the paid engine option.")),
    }
}

/// Makes one take of a line and saves it in the project (takes/<line>/…).
#[tauri::command]
pub async fn vs_take(app: AppHandle, req: TakeReq) -> AppResult<TakeOut> {
    let r = root(&app)?;
    let pdir = projects::project_dir(&r, &req.project).map_err(bad)?;
    let work = r.join(".work");
    let app2 = app.clone();
    let req2 = req.clone();
    make_take(&pdir, &req, crate::storage::now_ms(), || async move { synth_for(&app2, &work, &req2).await }, run_ffmpeg).await.map_err(bad)
}

/// Brings a clip made elsewhere (ElevenLabs, a recording) in as a take: converted to WAV and measured.
#[tauri::command]
pub async fn vs_take_import(app: AppHandle, project: String, line_id: String, take_no: u32, source: String, effects: Vec<String>) -> AppResult<TakeOut> {
    let r = root(&app)?;
    let pdir = projects::project_dir(&r, &project).map_err(bad)?;
    let src = PathBuf::from(&source);
    if std::fs::metadata(&src).map(|m| m.len()).unwrap_or(u64::MAX) > MAX_AUDIO {
        return Err(bad("That clip is missing or too big."));
    }
    let rel = projects::take_rel(&line_id, take_no.max(1), crate::storage::now_ms(), "wav").map_err(bad)?;
    let out = pdir.join(&rel);
    std::fs::create_dir_all(out.parent().unwrap_or(&pdir))?;
    run_ffmpeg(effects::ffmpeg_args(&src, &out, &Fx { effects, ..Fx::default() }, Format::Wav).map_err(bad)?).await.map_err(bad)?;
    let m = wav::measure(&wav::decode(&std::fs::read(&out)?).map_err(bad)?);
    Ok(TakeOut { file: rel, path: out.display().to_string(), metrics: m, gate: None, attempts: None, took_seconds: 0.0 })
}

// ---------- projects, files, library ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub root: String,
    pub library_file: String,
    pub ffmpeg: Option<String>,
    pub kokoro: bool,
    pub kokoro_voices: Vec<String>,
    pub orpheus: bool,
    pub orpheus_ft: bool,
    pub chatterbox: bool,
    pub local_ai: bool,
    /// GET /v1/voices from the clone API (voices, clone_voices, characters, emotion_tags).
    pub orpheus_voices: Value,
    pub chatterbox_voices: Vec<String>,
    pub ai_model: String,
}

async fn get_json(url: &str) -> Option<Value> {
    let r = crate::providers::http().get(url).timeout(Duration::from_secs(4)).send().await.ok()?;
    if !r.status().is_success() {
        return None;
    }
    r.json().await.ok()
}

/// What the studio can use right now: folders, ffmpeg, Kokoro, the speech servers and the local AI.
#[tauri::command]
pub async fn vs_info(app: AppHandle) -> AppResult<Info> {
    let r = root(&app)?;
    let lib = library_file(&app)?;
    let (kokoro, kokoro_voices, ai_model) = {
        let db = app.state::<Db>();
        let st = crate::voice_tts::status(&db);
        let m = st.models.iter().find(|m| m.kind == "kokoro");
        (st.exe.is_some() && m.is_some(), m.map(|m| m.voices.clone()).unwrap_or_default(), db.setting_get(AI_MODEL_KEY)?.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| engines::LM_MODEL.into()))
    };
    let (orpheus, orpheus_ft, chatterbox, local_ai) = tokio::join!(crate::installs::port_open(8095), crate::installs::port_open(8091), crate::installs::port_open(8092), crate::installs::port_open(1234));
    let orpheus_voices = if orpheus { get_json(&format!("{}/v1/voices", engines::ORPHEUS_CLONE_URL)).await.unwrap_or(Value::Null) } else { Value::Null };
    let chatterbox_voices = if chatterbox { get_json(&format!("{}/v1/voices", engines::CHATTERBOX_URL)).await.map(|v| crate::voice::parse_voice_list(&v)).unwrap_or_default() } else { vec![] };
    Ok(Info {
        root: r.display().to_string(),
        library_file: lib.display().to_string(),
        ffmpeg: effects::find_tool("ffmpeg").map(|p| p.display().to_string()),
        kokoro,
        kokoro_voices,
        orpheus,
        orpheus_ft,
        chatterbox,
        local_ai,
        orpheus_voices,
        chatterbox_voices,
        ai_model,
    })
}

/// Changes where projects are kept (any folder or drive).
#[tauri::command]
pub fn vs_set_root(app: AppHandle, path: String) -> AppResult<String> {
    let p = PathBuf::from(path.trim());
    if !p.is_absolute() {
        return Err(bad("Pick a full folder path."));
    }
    std::fs::create_dir_all(&p)?;
    app.state::<Db>().setting_set(ROOT_KEY, &p.display().to_string())?;
    Ok(p.display().to_string())
}

#[tauri::command]
pub async fn vs_projects(app: AppHandle) -> AppResult<Vec<projects::Summary>> {
    let r = root(&app)?;
    crate::error::blocking(move || Ok(projects::list(&r))).await
}

#[tauri::command]
pub async fn vs_project_load(app: AppHandle, id: String) -> AppResult<Value> {
    let r = root(&app)?;
    crate::error::blocking(move || projects::load(&r, &id).map_err(bad)).await
}

#[tauri::command]
pub async fn vs_project_save(app: AppHandle, project: Value) -> AppResult<()> {
    let r = root(&app)?;
    crate::error::blocking(move || projects::save(&r, &project).map_err(bad)).await
}

/// A free folder name for a new project.
#[tauri::command]
pub async fn vs_project_slug(app: AppHandle, name: String) -> AppResult<String> {
    let r = root(&app)?;
    let taken: Vec<String> = std::fs::read_dir(&r).map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
    Ok(projects::slugify(&name, &taken))
}

/// Moves a project to the studio's .trash folder (it can be moved back by hand).
#[tauri::command]
pub async fn vs_project_trash(app: AppHandle, id: String) -> AppResult<String> {
    let r = root(&app)?;
    crate::error::blocking(move || projects::trash(&r, &id, crate::storage::now_ms()).map(|p| p.display().to_string()).map_err(bad)).await
}

/// Plays a file: inside the studio folder, or a voice preview inside the Voice Library folder.
#[tauri::command]
pub async fn vs_audio(app: AppHandle, path: String) -> AppResult<String> {
    let r = root(&app)?;
    let lib_dir = library_file(&app)?.parent().map(Path::to_path_buf);
    crate::error::blocking(move || {
        let p = PathBuf::from(&path);
        let ok = projects::inside(&r, &p).or_else(|e| lib_dir.as_deref().filter(|d| d.exists()).map(|d| projects::inside(d, &p)).unwrap_or(Err(e)));
        data_url_of(&ok.map_err(bad)?)
    })
    .await
}

/// Hears a take through the mixing options (leveling, cleanup, fades) before exporting.
#[tauri::command]
pub async fn vs_preview_fx(app: AppHandle, path: String, fx: Fx) -> AppResult<String> {
    let r = root(&app)?;
    let src = projects::inside(&r, Path::new(&path)).map_err(bad)?;
    let out = r.join(".work").join(format!("preview-{}.wav", crate::storage::now_ms()));
    std::fs::create_dir_all(out.parent().unwrap_or(&r))?;
    run_ffmpeg(effects::ffmpeg_args(&src, &out, &fx, Format::Wav).map_err(bad)?).await.map_err(bad)?;
    let url = data_url_of(&out);
    let _ = std::fs::remove_file(&out);
    url
}

/// A sound from a speech server (a data URL) through effects: hearing a character with its robot or room.
#[tauri::command]
pub async fn vs_fx_data(app: AppHandle, data_url: String, fx: Fx) -> AppResult<String> {
    let b64 = data_url.split_once(";base64,").map(|(_, b)| b).ok_or_else(|| bad("That isn't a sound."))?;
    if b64.len() > 40 * 1024 * 1024 {
        return Err(bad("That sound is too long to preview."));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| bad("That sound is damaged."))?;
    let work = root(&app)?.join(".work");
    std::fs::create_dir_all(&work)?;
    let stamp = crate::storage::now_ms();
    let (raw, out) = (work.join(format!("say-{stamp}.wav")), work.join(format!("say-{stamp}.fx.wav")));
    std::fs::write(&raw, bytes)?;
    let res = run_ffmpeg(effects::ffmpeg_args(&raw, &out, &fx, Format::Wav).map_err(bad)?).await;
    let _ = std::fs::remove_file(&raw);
    res.map_err(bad)?;
    let url = data_url_of(&out);
    let _ = std::fs::remove_file(&out);
    url
}

/// Live preview of a designed voice: Kokoro speaks with the blend, then pitch, roughness and effects.
#[tauri::command]
pub async fn vs_preview_design(app: AppHandle, recipe: Recipe, text: String) -> AppResult<String> {
    let r = root(&app)?;
    let work = r.join(".work");
    let s = {
        let db = app.state::<Db>();
        synth_kokoro(&db, &work, "", Some(&recipe), 1.0, &text).await.map_err(bad)?
    };
    let raw = work.join(format!("design-{}.wav", crate::storage::now_ms()));
    std::fs::write(&raw, &s.wav)?;
    let fx = Fx { pitch: recipe.pitch_semitones, roughness: recipe.roughness, effects: recipe.effects.clone(), ..Fx::default() };
    let out = raw.with_extension("fx.wav");
    let res = run_ffmpeg(effects::ffmpeg_args(&raw, &out, &fx, Format::Wav).map_err(bad)?).await;
    let _ = std::fs::remove_file(&raw);
    res.map_err(bad)?;
    let url = data_url_of(&out);
    let _ = std::fs::remove_file(&out);
    url
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MakeVoiceReq {
    pub voice: voices::NewVoice,
    /// Designed voices: the Kokoro recipe and the reference text it speaks.
    #[serde(default)]
    pub recipe: Option<Recipe>,
    /// Own voices: the recording (the owner confirmed the right to use it).
    #[serde(default)]
    pub recording: Option<String>,
    #[serde(default)]
    pub consent: bool,
    pub transcript: String,
    /// Own voices: also copy the clip to Chatterbox's voices folder.
    #[serde(default)]
    pub chatterbox: bool,
}

async fn probe_tags(path: &Path) -> Vec<(String, String)> {
    let Some(bin) = effects::find_tool("ffprobe") else { return vec![] };
    let args: Vec<String> = ["-v", "error", "-show_entries", "format_tags", "-of", "json"].iter().map(|s| s.to_string()).chain([path.display().to_string()]).collect();
    let Ok(out) = crate::server::cmd::run(&bin, &args, Duration::from_secs(20)).await else { return vec![] };
    serde_json::from_str::<Value>(&out.stdout).ok().and_then(|v| v.pointer("/format/tags").and_then(Value::as_object).cloned()).map(|m| m.into_iter().map(|(k, v)| (k.to_lowercase(), v.as_str().unwrap_or("").to_string())).collect()).unwrap_or_default()
}

/// Checks a recording before it becomes a voice (consent box, celebrity and character clips refused).
#[tauri::command]
pub async fn vs_check_recording(path: String, consent: bool) -> AppResult<()> {
    let p = PathBuf::from(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tags = probe_tags(&p).await;
    consent::check_recording(&name, &tags, consent).map_err(bad)
}

/// Makes a new voice and saves it in the Voice Library: designed (Kokoro blend → reference clip) or from
/// the owner's recording. Orpheus then speaks it as char:<id>.
#[tauri::command]
pub async fn vs_make_voice(app: AppHandle, req: MakeVoiceReq) -> AppResult<Value> {
    let r = root(&app)?;
    let work = r.join(".work");
    std::fs::create_dir_all(&work)?;
    let lib = library_file(&app)?;
    let stamp = crate::storage::now_ms();
    let reference = work.join(format!("ref-{}-{stamp}.wav", req.voice.id));
    let mut voice = req.voice.clone();
    match (&req.recipe, &req.recording) {
        (Some(recipe), None) => {
            voice.source = "designed".into();
            let s = {
                let db = app.state::<Db>();
                synth_kokoro(&db, &work, "", Some(recipe), 1.0, &req.transcript).await.map_err(bad)?
            };
            let raw = work.join(format!("raw-{stamp}.wav"));
            std::fs::write(&raw, &s.wav)?;
            let fx = Fx { pitch: recipe.pitch_semitones, roughness: recipe.roughness, effects: recipe.effects.clone(), level: true, level_lufs: -18.0, ..Fx::default() };
            let res = run_ffmpeg(effects::reference_args(&raw, &reference, &fx, 15.0).map_err(bad)?).await;
            let _ = std::fs::remove_file(&raw);
            res.map_err(bad)?;
        }
        (None, Some(rec)) => {
            voice.source = "own".into();
            vs_check_recording(rec.clone(), req.consent).await?;
            let fx = Fx { denoise: true, level: true, level_lufs: -18.0, fade_out: 0.05, ..Fx::default() };
            run_ffmpeg(effects::reference_args(Path::new(rec), &reference, &fx, 15.5).map_err(bad)?).await.map_err(bad)?;
            let m = wav::measure(&wav::decode(&std::fs::read(&reference)?).map_err(bad)?);
            if m.seconds >= 15.4 {
                let _ = std::fs::remove_file(&reference);
                return Err(bad("Use a clip of 15 seconds or less, and type exactly what it says. 6 to 12 seconds of clear speech works best."));
            }
            if m.seconds < 3.0 || m.silence_ratio > 0.6 {
                let _ = std::fs::remove_file(&reference);
                return Err(bad("The clip is too short or mostly silence. Record 6 to 12 seconds of clear speech."));
            }
        }
        _ => return Err(bad("Give either a design or a recording.")),
    }
    let (lib2, ref2, transcript, v2) = (lib.clone(), reference.clone(), req.transcript.clone(), voice.clone());
    let now_iso = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    let entry = crate::error::blocking(move || voices::add_voice(&lib2, &v2, &ref2, &transcript, &now_iso).map_err(bad)).await;
    let entry = match entry {
        Ok(e) => e,
        Err(e) => {
            let _ = std::fs::remove_file(&reference);
            return Err(e);
        }
    };
    if voice.source == "own" && req.chatterbox
        && let Some(voices_dir) = lib.parent().and_then(Path::parent)
    {
        let _ = voices::chatterbox_copy(voices_dir, &voice.id, &reference);
    }
    let _ = std::fs::remove_file(&reference);
    Ok(json!({ "entry": entry, "voice": format!("char:{}", voice.id) }))
}

/// The Voice Library file as it is (with design recipes, which the studio uses for mixing).
#[tauri::command]
pub async fn vs_library_voices(app: AppHandle) -> AppResult<Value> {
    let lib = library_file(&app)?;
    crate::error::blocking(move || voices::read_library(&lib).map_err(bad)).await
}

/// Every generated line in every project, searchable (play and reuse them).
#[tauri::command]
pub async fn vs_lines_library(app: AppHandle, query: String) -> AppResult<Vec<projects::LibLine>> {
    let r = root(&app)?;
    crate::error::blocking(move || Ok(projects::library(&r, &query, 500))).await
}

/// Turns a recording into text with the local speech-to-text (whisper.cpp on this PC).
#[tauri::command]
pub async fn vs_transcribe(app: AppHandle, path: String) -> AppResult<String> {
    let r = root(&app)?;
    let out = r.join(".work").join(format!("stt-{}.wav", crate::storage::now_ms()));
    std::fs::create_dir_all(out.parent().unwrap_or(&r))?;
    let args: Vec<String> = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-i"].iter().map(|s| s.to_string()).chain([path, "-t".into(), "30".into(), "-ac".into(), "1".into(), "-ar".into(), "16000".into(), "-c:a".into(), "pcm_s16le".into(), out.display().to_string()]).collect();
    run_ffmpeg(args).await.map_err(bad)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(std::fs::read(&out)?);
    let _ = std::fs::remove_file(&out);
    crate::speech::speech_transcribe(app, b64, Some("local".into())).await
}

/// Asks the local AI (LM Studio) — writes lines and maps voice descriptions. Never a cloud AI.
#[tauri::command]
pub async fn vs_ai(app: AppHandle, system: String, user: String, max_tokens: u32) -> AppResult<String> {
    let model = app.state::<Db>().setting_get(AI_MODEL_KEY)?.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| engines::LM_MODEL.into());
    let body = engines::llm_body(&model, &system.chars().take(8000).collect::<String>(), &user.chars().take(8000).collect::<String>(), max_tokens);
    let r = crate::providers::http()
        .post(format!("{}/v1/chat/completions", engines::LM_URL))
        .json(&body)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|_| bad("The local AI (LM Studio) isn't answering on 127.0.0.1:1234. Start it and load qwen3.5-4b, or write the lines yourself."))?;
    let status = r.status();
    let v: Value = r.json().await.unwrap_or_default();
    if !status.is_success() {
        return Err(bad(format!("The local AI answered {status}: {}", v.pointer("/error/message").and_then(Value::as_str).unwrap_or("").chars().take(200).collect::<String>())));
    }
    engines::llm_text(&v).ok_or_else(|| bad("The local AI sent an empty answer."))
}

#[tauri::command]
pub async fn vs_pick_folder(app: AppHandle, title: String) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        Ok(app.dialog().file().set_title(title).blocking_pick_folder().and_then(|p| p.into_path().ok()).map(|p| p.display().to_string()))
    })
    .await
    .map_err(|e| bad(e.to_string()))?
}

/// kind: "script" (txt, csv, json), "audio" (recordings) or "music".
#[tauri::command]
pub async fn vs_pick_file(app: AppHandle, kind: String) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let d = app.dialog().file();
        let d = match kind.as_str() {
            "script" => d.set_title("Choose a script").add_filter("Scripts", &["txt", "csv", "tsv", "json", "md"]),
            "music" => d.set_title("Choose background music").add_filter("Audio", &["mp3", "wav", "ogg", "m4a", "flac"]),
            _ => d.set_title("Choose a recording").add_filter("Audio", &["wav", "mp3", "m4a", "ogg", "flac", "webm", "aac"]),
        };
        Ok(d.blocking_pick_file().and_then(|p| p.into_path().ok()).map(|p| p.display().to_string()))
    })
    .await
    .map_err(|e| bad(e.to_string()))?
}

/// Reads a script file the owner picked (5 MB at most).
#[tauri::command]
pub async fn vs_read_script(path: String) -> AppResult<(String, String)> {
    crate::error::blocking(move || {
        let p = PathBuf::from(&path);
        if std::fs::metadata(&p)?.len() > 5 * 1024 * 1024 {
            return Err(bad("That script is over 5 MB."));
        }
        let b = std::fs::read(&p)?;
        Ok((p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), String::from_utf8_lossy(&b).into_owned()))
    })
    .await
}

#[tauri::command]
pub fn vs_open_folder(app: AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err(bad("That folder doesn't exist yet."));
    }
    app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| bad(e.to_string()))
}

/// The Code page's Voice panel: is this folder a Godot project, and what is it called?
#[tauri::command]
pub fn vs_godot_check(folder: String) -> AppResult<Value> {
    let p = PathBuf::from(folder.trim());
    let file = p.join("project.godot");
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let name = text.lines().find_map(|l| l.trim().strip_prefix("config/name=")).map(|n| n.trim_matches('"').to_string()).or_else(|| p.file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or_default();
    Ok(json!({ "isGodot": file.is_file(), "name": name }))
}

// ---------- export ----------

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportLine {
    pub id: String,
    #[serde(default)]
    pub key: Option<String>,
    pub character: String,
    pub text: String,
    /// Relative to the project folder.
    pub file: String,
    pub seconds: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportReq {
    pub project: String,
    pub project_name: String,
    /// "default" (G:\…\<project>\exports), "folder" (any folder you pick) or "godot".
    pub target: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub godot_project: Option<String>,
    #[serde(default)]
    pub godot_dir: Option<String>,
    pub format: String,
    /// "none", "srt", "vtt" or "both".
    #[serde(default)]
    pub subtitles: String,
    #[serde(default)]
    pub mix: Fx,
    /// Also one joined file (narration, a dialogue track for a video).
    #[serde(default)]
    pub combined: bool,
    #[serde(default)]
    pub gap: f64,
    #[serde(default)]
    pub music: Option<String>,
    #[serde(default)]
    pub music_db: f64,
    pub lines: Vec<ExportLine>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExportOut {
    pub folder: String,
    pub files: Vec<String>,
    pub manifest: String,
    pub combined: Option<String>,
}

/// A folder the owner picked for export: a full path, not inside the system folders.
pub fn check_export_folder(p: &Path, system_root: Option<&str>) -> Result<(), String> {
    if !p.is_absolute() {
        return Err("Pick a full folder path for the export.".into());
    }
    let low = p.display().to_string().to_lowercase().replace('/', "\\");
    let sys = system_root.unwrap_or(r"c:\windows").to_lowercase();
    if low.starts_with(&sys) || low.starts_with(r"c:\program files") || low == "c:\\" || low.starts_with("/system") || low.starts_with("/usr") || low.starts_with("/bin") {
        return Err("That's a system folder. Pick another folder or drive.".into());
    }
    Ok(())
}

pub fn export_dir(root: &Path, req: &ExportReq, stamp: &str) -> Result<PathBuf, String> {
    match req.target.as_str() {
        "godot" => export::godot_target(Path::new(req.godot_project.as_deref().unwrap_or("").trim()), req.godot_dir.as_deref().unwrap_or("")),
        "folder" => {
            let p = PathBuf::from(req.folder.as_deref().unwrap_or("").trim());
            check_export_folder(&p, std::env::var("SystemRoot").ok().as_deref())?;
            Ok(p)
        }
        _ => Ok(projects::project_dir(root, &req.project)?.join("exports").join(stamp)),
    }
}

/// Writes every line (named consistently), subtitles, a manifest, and the joined file if asked.
pub async fn export_lines<F, FF>(root: &Path, req: &ExportReq, stamp: &str, now_iso: &str, ffmpeg: F) -> Result<ExportOut, String>
where
    F: Fn(Vec<String>) -> FF,
    FF: Future<Output = Result<(), String>>,
{
    let fmt = Format::parse(&req.format).ok_or("Pick WAV, MP3 or OGG.")?;
    if req.lines.is_empty() {
        return Err("No lines with a take to export yet.".into());
    }
    let pdir = projects::project_dir(root, &req.project)?;
    let dir = export_dir(root, req, stamp)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Can't write to {}: {e}", dir.display()))?;
    let godot = req.target == "godot";
    let gproj = PathBuf::from(req.godot_project.as_deref().unwrap_or("").trim());
    let (srt, vtt) = (matches!(req.subtitles.as_str(), "srt" | "both"), matches!(req.subtitles.as_str(), "vtt" | "both"));
    let plain_wav = fmt == Format::Wav && fx_is_plain(&req.mix);
    let mut files = Vec::new();
    let mut lines = Vec::new();
    let mut sources = Vec::new();
    let total = req.lines.len();
    for (i, l) in req.lines.iter().enumerate() {
        let src = projects::inside(root, &pdir.join(&l.file))?;
        let name = export::line_file_name(i + 1, total, &l.character, l.key.as_deref(), &l.text, fmt.ext());
        let dst = dir.join(&name);
        if plain_wav {
            std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        } else {
            ffmpeg(effects::ffmpeg_args(&src, &dst, &req.mix, fmt)?).await?;
        }
        let cue = [export::Cue { start: 0.0, end: l.seconds.max(0.0), text: export::plain_text(&l.text) }];
        let mut sub = None;
        if srt {
            let p = dst.with_extension("srt");
            std::fs::write(&p, export::srt(&cue)).map_err(|e| e.to_string())?;
            sub = Some(p.file_name().unwrap_or_default().to_string_lossy().into_owned());
        }
        if vtt {
            let p = dst.with_extension("vtt");
            std::fs::write(&p, export::vtt(&cue)).map_err(|e| e.to_string())?;
            sub.get_or_insert(p.file_name().unwrap_or_default().to_string_lossy().into_owned());
        }
        lines.push(export::ManifestLine { id: l.id.clone(), key: l.key.clone(), character: l.character.clone(), text: export::plain_text(&l.text), file: name.clone(), res_path: if godot { export::res_path(&gproj, &dst) } else { None }, seconds: l.seconds, subtitles: sub });
        files.push(dst.display().to_string());
        sources.push(src);
    }
    let mut combined = None;
    if req.combined {
        let base = export::safe_part(&req.project_name, 40);
        let base = if base.is_empty() { "voice_lines".to_string() } else { base };
        let joined = dir.join(format!("{base}_full.{}", fmt.ext()));
        let music = req.music.as_deref().map(str::trim).filter(|m| !m.is_empty()).map(PathBuf::from);
        if let Some(m) = music {
            let tmp = dir.join(format!("{base}_voice_only.wav"));
            ffmpeg(effects::concat_args(&sources, req.gap, &tmp, &req.mix, Format::Wav)?).await?;
            let res = ffmpeg(effects::duck_args(&tmp, &m, &joined, req.music_db, fmt)).await;
            let _ = std::fs::remove_file(&tmp);
            res?;
        } else {
            ffmpeg(effects::concat_args(&sources, req.gap, &joined, &req.mix, fmt)?).await?;
        }
        let cues = export::sequence_cues(&req.lines.iter().map(|l| (l.text.clone(), l.seconds)).collect::<Vec<_>>(), req.gap);
        if srt {
            std::fs::write(joined.with_extension("srt"), export::srt(&cues)).map_err(|e| e.to_string())?;
        }
        if vtt {
            std::fs::write(joined.with_extension("vtt"), export::vtt(&cues)).map_err(|e| e.to_string())?;
        }
        combined = Some(joined.display().to_string());
    }
    let m = export::manifest(&req.project_name, fmt.ext(), now_iso, lines);
    let mpath = dir.join(export::MANIFEST_NAME);
    std::fs::write(&mpath, serde_json::to_vec_pretty(&m).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(ExportOut { folder: dir.display().to_string(), files, manifest: mpath.display().to_string(), combined })
}

#[tauri::command]
pub async fn vs_export(app: AppHandle, req: ExportReq) -> AppResult<ExportOut> {
    let r = root(&app)?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let iso = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    export_lines(&r, &req, &stamp, &iso, run_ffmpeg).await.map_err(bad)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vs-mod-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn tone(secs: f64) -> Vec<u8> {
        let s: Vec<f32> = (0..(secs * 24_000.0) as usize).map(|i| 0.3 * (i as f32 * 0.05).sin()).collect();
        wav::encode16(&s, 24_000)
    }

    fn req(engine: &str) -> TakeReq {
        TakeReq { project: "demo".into(), line_id: "l1".into(), take_no: 1, engine: engine.into(), voice: "clone:omnex-justin".into(), text: "Hello there.".into(), recipe: None, speed: 1.0, pitch: 0.0, energy: 0.5, pause_before: 0.0, pause_after: 0.0, effects: vec![] }
    }

    /// Fake ffmpeg: records the arguments and copies the input to the output.
    type FfmpegCall = std::pin::Pin<Box<dyn Future<Output = Result<(), String>>>>;

    fn fake_ffmpeg(log: Arc<Mutex<Vec<Vec<String>>>>) -> impl Fn(Vec<String>) -> FfmpegCall {
        move |args: Vec<String>| {
            log.lock().unwrap().push(args.clone());
            Box::pin(async move {
                let input = args[args.iter().position(|a| a == "-i").unwrap() + 1].clone();
                let out = args.last().unwrap().clone();
                std::fs::copy(&input, &out).map(|_| ()).map_err(|e| e.to_string())
            })
        }
    }

    fn block<T>(f: impl Future<Output = T>) -> T {
        tauri::async_runtime::block_on(f)
    }

    #[test]
    fn a_plain_take_skips_ffmpeg_and_is_measured() {
        let d = tmp("plain");
        let log = Arc::new(Mutex::new(vec![]));
        let out = block(make_take(&d, &req("orpheus"), 7, || async { Ok(Synth { wav: tone(2.0), gate: Some("[{\"attempt\":1,\"ok\":true}]".into()), attempts: Some("1".into()) }) }, fake_ffmpeg(log.clone()))).unwrap();
        assert_eq!(out.file, "takes/l1/l1-t1-7.wav");
        assert!((out.metrics.seconds - 2.0).abs() < 0.01);
        assert_eq!(out.attempts.as_deref(), Some("1"));
        assert!(log.lock().unwrap().is_empty(), "no effects → no ffmpeg");
        assert!(d.join(&out.file).exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn sliders_and_character_effects_go_through_ffmpeg() {
        let d = tmp("fx");
        let log = Arc::new(Mutex::new(vec![]));
        let mut r = req("orpheus");
        r.pitch = 2.0;
        r.speed = 1.2;
        r.effects = vec!["radio".into()];
        let out = block(make_take(&d, &r, 8, || async { Ok(Synth { wav: tone(1.0), gate: None, attempts: None }) }, fake_ffmpeg(log.clone()))).unwrap();
        let calls = log.lock().unwrap();
        assert_eq!(calls.len(), 1);
        let chain = &calls[0][calls[0].iter().position(|a| a == "-af").unwrap() + 1];
        assert!(chain.contains("asetrate=") && chain.contains("highpass=f=300"), "{chain}");
        assert!(!d.join("takes/l1").read_dir().unwrap().flatten().any(|e| e.file_name().to_string_lossy().contains("raw")), "the raw file is cleaned up");
        assert!(d.join(out.file).exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn engine_errors_and_non_audio_are_reported() {
        let d = tmp("err");
        let log = Arc::new(Mutex::new(vec![]));
        let e = block(make_take(&d, &req("orpheus"), 9, || async { Err::<Synth, String>("server down".into()) }, fake_ffmpeg(log.clone()))).unwrap_err();
        assert_eq!(e, "server down");
        let e2 = block(make_take(&d, &req("orpheus"), 9, || async { Ok(Synth { wav: b"{\"error\":1}".to_vec(), gate: None, attempts: None }) }, fake_ffmpeg(log))).unwrap_err();
        assert!(e2.contains("isn't audio"));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn take_effects_follow_the_engine() {
        let mut r = req("kokoro");
        r.speed = 1.2;
        r.energy = 1.0;
        r.recipe = Some(Recipe { pitch_semitones: -2.0, roughness: 0.6, effects: vec!["cave".into()], ..Recipe::default() });
        let fx = take_fx(&r);
        assert_eq!(fx.speed, 1.0, "Kokoro did the speed itself");
        assert_eq!(fx.pitch, -2.0);
        assert_eq!(fx.roughness, 0.6);
        assert_eq!(fx.effects, vec!["cave"]);
        assert_eq!(fx.gain_db, 4.0);
        let o = take_fx(&TakeReq { speed: 1.2, ..req("orpheus") });
        assert_eq!(o.speed, 1.2, "Orpheus ignores speed, so ffmpeg does it");
        assert!(fx_is_plain(&take_fx(&req("orpheus"))));
    }

    #[test]
    fn export_names_copies_subtitles_manifest_and_joined_track() {
        let root = tmp("export");
        let pdir = root.join("demo");
        std::fs::create_dir_all(pdir.join("takes/l1")).unwrap();
        std::fs::write(pdir.join("takes/l1/a.wav"), tone(1.5)).unwrap();
        std::fs::write(pdir.join("takes/l1/b.wav"), tone(1.0)).unwrap();
        let line = |id: &str, f: &str, t: &str, s: f64| ExportLine { id: id.into(), key: None, character: "Guard".into(), text: t.into(), file: f.into(), seconds: s };
        let mut r = ExportReq { project: "demo".into(), project_name: "Kingdom Demo".into(), target: "default".into(), folder: None, godot_project: None, godot_dir: None, format: "wav".into(), subtitles: "both".into(), mix: Fx::default(), combined: true, gap: 0.25, music: None, music_db: -12.0, lines: vec![line("l1", "takes/l1/a.wav", "<sigh> Halt!", 1.5), line("l2", "takes/l1/b.wav", "Who goes there?", 1.0)] };
        let log = Arc::new(Mutex::new(vec![]));
        let out = block(export_lines(&root, &r, "20261224", "2026-12-24T10:00:00", fake_ffmpeg(log.clone()))).unwrap();
        let dir = PathBuf::from(&out.folder);
        assert!(dir.ends_with("demo/exports/20261224") || dir.ends_with("demo\\exports\\20261224"));
        assert!(dir.join("001_guard_halt.wav").exists() && dir.join("002_guard_who_goes_there.wav").exists());
        assert!(std::fs::read_to_string(dir.join("001_guard_halt.srt")).unwrap().contains("00:00:00,000 --> 00:00:01,500\nHalt!"));
        assert!(dir.join("002_guard_who_goes_there.vtt").exists());
        let m: Value = serde_json::from_slice(&std::fs::read(&out.manifest).unwrap()).unwrap();
        assert_eq!(m["lines"][0]["file"], "001_guard_halt.wav");
        assert_eq!(m["lines"][0]["text"], "Halt!");
        assert!(out.combined.as_deref().unwrap().ends_with("kingdom_demo_full.wav"));
        assert!(std::fs::read_to_string(dir.join("kingdom_demo_full.srt")).unwrap().contains("00:00:01,750 --> 00:00:02,750"));
        // Plain WAV lines are copied; only the joined track needed ffmpeg.
        assert_eq!(log.lock().unwrap().len(), 1);

        // Godot: inside the project, with res:// paths; a path out of the project is refused.
        let game = tmp("game");
        std::fs::write(game.join("project.godot"), "").unwrap();
        r.target = "godot".into();
        r.godot_project = Some(game.display().to_string());
        r.godot_dir = Some("res://audio/dialogue".into());
        r.format = "ogg".into();
        r.combined = false;
        let g = block(export_lines(&root, &r, "x", "y", fake_ffmpeg(log.clone()))).unwrap();
        let gm: Value = serde_json::from_slice(&std::fs::read(&g.manifest).unwrap()).unwrap();
        assert_eq!(gm["lines"][1]["resPath"], "res://audio/dialogue/002_guard_who_goes_there.ogg");
        assert!(game.join("audio/dialogue/001_guard_halt.ogg").exists());
        r.godot_dir = Some("res://../../escape".into());
        assert!(block(export_lines(&root, &r, "x", "y", fake_ffmpeg(log.clone()))).is_err());
        // A take outside the studio folder is never read.
        r.godot_dir = Some("res://audio".into());
        r.lines[0].file = "../../../secret.wav".into();
        assert!(block(export_lines(&root, &r, "x", "y", fake_ffmpeg(log))).is_err());
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&game);
    }

    #[test]
    fn export_folders_and_roots() {
        assert!(check_export_folder(Path::new("relative/dir"), None).is_err());
        if cfg!(windows) {
            assert!(check_export_folder(Path::new(r"C:\Windows\System32"), Some(r"C:\Windows")).is_err());
            assert!(check_export_folder(Path::new(r"C:\Program Files\x"), None).is_err());
            assert!(check_export_folder(Path::new(r"E:\Videos\voice"), None).is_ok());
            assert_eq!(default_root(Path::new(r"C:\data"), true), PathBuf::from(r"G:\OmnexWork\voice-projects"));
        } else if cfg!(target_os = "macos") {
            assert!(check_export_folder(Path::new("/usr/share/x"), None).is_err());
            assert!(check_export_folder(Path::new("/Users/me/Movies"), None).is_ok());
        }
        assert_eq!(default_root(Path::new("/data"), false), Path::new("/data").join("voice-projects"));
        assert_eq!(library_file_for(Some("G:/lib"), Path::new("/d")), PathBuf::from("G:/lib").join("library.json"));
        assert_eq!(library_file_for(Some("G:/lib/my.json"), Path::new("/d")), PathBuf::from("G:/lib/my.json"));
    }
}
