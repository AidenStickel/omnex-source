//! Voice control 3: hearing. Speech to text on this computer, fastest first:
//! 1. NVIDIA Parakeet TDT 0.6B v2 int8 in the official sherpa-onnx offline websocket server (port 8083),
//!    started by Omnex with the owner's words as hotwords (score 1.5: higher made it insert words into
//!    silence).
//! 2. whisper.cpp (the owner's server on 8081, never restarted by Omnex) with the same words as a prompt
//!    and a short audio window (audio_ctx 512, 3.5x faster on short commands), retried with the full window
//!    when the text looks like a loop.
//!
//! Measured on this PC (64 Kokoro clips, 2026-12-24): Parakeet 154 ms median / 88.5% of clean commands exactly
//! right; whisper base.en as the app sent it 494 ms / 78.8%.
//! Warm servers, 108 clips (two voices, clean and noisy, 2026-12-27, docs/superpowers/specs/
//! 2026-12-27-hearing-and-quick-brain.md): Parakeet with hotwords 2.7% / 4.7% word errors (clean / noisy), 209 ms;
//! whisper base.en on the processor 1.8% / 9.1%, 175 ms; whisper small.en q8 on a Vulkan build 2.1% / 5.3%, 175 ms
//! (563 ms on the processor); large-v3-turbo was worse on names (5.3% / 7.4%) and slower. Parakeet plus a small.en
//! second opinion: 0.9% / 2.7% when the right one is kept, 222 ms. Parakeet runs on the processor; whisper.cpp runs
//! wherever its server was built for (the official Windows zip is processor-only; a Vulkan build uses the card).
//! Audio never leaves the computer. sherpa-onnx's servers listen on every network card; Windows Firewall blocks
//! them from other computers unless the owner allows it when Windows asks.

use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tokio_tungstenite::tungstenite::Message;

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const PARAKEET_PORT: u16 = 8083;
pub const LIVE_PORT: u16 = 8084;
/// Per computer (device.* never syncs): where the speech models are, and "whisper" to skip Parakeet.
pub const MODELS_SETTING: &str = "device.voice.asrDir";
pub const ENGINE_SETTING: &str = "device.voice.hearingEngine";
pub const HOTWORD_SCORE: &str = "1.5";
/// The wake phrases get a stronger push than other words. Measured 2026-12-28 with 96 made-up-voice clips and noise
/// (8 dB): stale hints woke 35 of 48, the right ones 43, weight 2.0 46 (no false wake in 48), 2.5 and up 47 but
/// "Hey Paul" woke it too.
pub const WAKE_SCORE: &str = "2.0";
const MAX_HOTWORDS: usize = 300;
const PARAKEET_MARK: &str = "parakeet-tdt-0.6b";
const LIVE_MARK: &str = "nemotron-speech-streaming";
pub const CORE_WORDS: &[&str] = &["Omnex", "RovePlay", "Godot", "Spotify", "VS Code", "Notepad", "Claude", "ChatGPT", "GitHub", "lo-fi", "YouTube", "HUD", "HUD on", "HUD off", "Argus"];

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Heard {
    pub text: String,
    pub engine: String,
    pub ms: u64,
    pub confidence: Option<f64>,
    /// whisper.cpp's text too, when Parakeet wasn't sure (the two-model check; the window picks the one that is a command).
    pub alt: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct HearingStatus {
    pub parakeet: bool,
    pub live: bool,
    pub whisper: bool,
    /// Servers Omnex started (it stops only these).
    pub started: Vec<String>,
    pub problem: Option<String>,
    pub gpu: String,
}

#[derive(Default)]
struct Servers {
    parakeet: Option<Child>,
    live: Option<Child>,
    hotwords: String,
    /// The wake phrases, for the hint file.
    wakes: Vec<String>,
    /// The hint file the running Parakeet was started with.
    loaded: String,
    problem: Option<String>,
    starting: bool,
}

static SERVERS: Mutex<Option<Servers>> = Mutex::new(None);

fn with<R>(f: impl FnOnce(&mut Servers) -> R) -> R {
    let mut g = SERVERS.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(Servers::default))
}

// ---------- pure parts (tested) ----------

/// A 16-bit PCM WAV from the window → (sample rate, samples in -1..1). Stereo is mixed down.
pub fn wav_to_f32(wav: &[u8]) -> Result<(u32, Vec<f32>), String> {
    if wav.len() < 44 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err("The recording is empty or not a WAV file.".into());
    }
    let mut at = 12;
    let (mut rate, mut channels, mut bits) = (16_000u32, 1u16, 16u16);
    while at + 8 <= wav.len() {
        let id = &wav[at..at + 4];
        let len = u32::from_le_bytes([wav[at + 4], wav[at + 5], wav[at + 6], wav[at + 7]]) as usize;
        let body = at + 8;
        if id == b"fmt " && body + 16 <= wav.len() {
            channels = u16::from_le_bytes([wav[body + 2], wav[body + 3]]).max(1);
            rate = u32::from_le_bytes([wav[body + 4], wav[body + 5], wav[body + 6], wav[body + 7]]);
            bits = u16::from_le_bytes([wav[body + 14], wav[body + 15]]);
        } else if id == b"data" {
            if bits != 16 {
                return Err("Only 16-bit recordings are supported.".into());
            }
            let end = (body + len).min(wav.len());
            let frames: Vec<f32> = wav[body..end].as_chunks::<2>().0.iter().map(|b| i16::from_le_bytes(*b) as f32 / 32768.0).collect();
            let ch = channels as usize;
            let mono = if ch == 1 { frames } else { frames.chunks(ch).map(|c| c.iter().sum::<f32>() / ch as f32).collect() };
            return Ok((rate, mono));
        }
        at = body + len + (len & 1);
    }
    Err("The recording has no sound data.".into())
}

/// One utterance for sherpa-onnx's offline websocket server: rate (i32 LE), byte count (i32 LE), float32 samples.
pub fn offline_request(rate: u32, samples: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + samples.len() * 4);
    out.extend_from_slice(&(rate as i32).to_le_bytes());
    out.extend_from_slice(&((samples.len() * 4) as i32).to_le_bytes());
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

/// The server's answer → text and a 0..1 confidence (the mean token probability).
pub fn parse_reply(json: &str) -> (String, Option<f64>) {
    let v: Value = serde_json::from_str(json).unwrap_or_default();
    let text = v["text"].as_str().unwrap_or("").trim().to_string();
    let probs: Vec<f64> = v["ys_log_probs"].as_array().map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default();
    let conf = (!probs.is_empty()).then(|| (probs.iter().sum::<f64>() / probs.len() as f64).exp().clamp(0.0, 1.0));
    (text, conf)
}

/// The owner's words as sherpa-onnx hotwords: one short name per line, no duplicates, at most 300.
pub fn hotword_lines(words: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for w in CORE_WORDS.iter().map(|s| s.to_string()).chain(words.iter().cloned()) {
        let clean: String = w.chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-' || *c == '\'').collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
        let n = clean.split(' ').count();
        if clean.len() < 3 || clean.len() > 30 || n > 3 || crate::voice3::windows::blocked(&clean) {
            continue;
        }
        if seen.insert(clean.to_lowercase()) {
            out.push(clean);
        }
        if out.len() >= MAX_HOTWORDS {
            break;
        }
    }
    out
}

/// Parakeet's hint file: the wake phrases first with their own weight, then the owner's words.
pub fn hint_file(wakes: &[String], words: &[String]) -> String {
    let low = |s: &String| s.to_lowercase();
    let wakes: Vec<String> = hotword_lines(wakes).into_iter().skip_while(|l| CORE_WORDS.contains(&l.as_str())).collect();
    let rest = hotword_lines(words).into_iter().filter(|l| !wakes.iter().any(|w| low(w) == low(l)));
    wakes.iter().map(|w| format!("{w} :{WAKE_SCORE}")).chain(rest).collect::<Vec<_>>().join("\n")
}

/// The Parakeet server an earlier Omnex left running (it closed without stopping it): same port and this computer's own
/// hint file on its command line. Nobody else's server matches.
pub fn is_leftover(cmd: &[String], port: u16, hints: &Path) -> bool {
    cmd.iter().any(|a| *a == format!("--port={port}")) && cmd.iter().any(|a| *a == format!("--hotwords-file={}", hints.display()))
}

/// Stops a leftover Parakeet, so one with today's hints can start. True when there was one.
fn stop_leftover(port: u16, hints: &Path) -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let Ok(mut sys) = System::new() else { return false };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet));
    let mut n = false;
    for p in sys.processes().values() {
        let cmd: Vec<String> = p.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect();
        if is_leftover(&cmd, port, hints) && p.kill() {
            p.wait();
            n = true;
        }
    }
    n
}

/// whisper.cpp's prompt: the names it should expect, kept short (a long prompt slows it and can leak into text).
pub fn whisper_prompt(lines: &[String]) -> String {
    let mut p = String::new();
    for l in lines {
        if p.len() + l.len() + 2 > 220 {
            break;
        }
        if !p.is_empty() {
            p.push_str(", ");
        }
        p.push_str(l);
    }
    p
}

/// whisper sometimes repeats itself with a short audio window: too many words for the time, or a repeated
/// three-word run. Then the full window is used instead.
pub fn looks_looped(text: &str, secs: f32) -> bool {
    let w: Vec<String> = text.split_whitespace().map(|x| x.to_lowercase()).collect();
    if w.len() as f32 > 4.5 * secs.max(0.5) + 2.0 {
        return true;
    }
    let grams: Vec<String> = w.windows(3).map(|g| g.join(" ")).collect();
    grams.iter().enumerate().any(|(i, g)| grams[i + 1..].contains(g))
}

/// Folders that may hold the models, in order: the one in Settings, the natural voice's folders, the usual places.
pub fn model_roots(db: &Db) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    let nat = crate::voice_tts::status(db);
    let picks = [db.setting_get(MODELS_SETTING).ok().flatten(), nat.root, db.setting_get(crate::installs::place::BASE_SETTING).ok().flatten()];
    for r in picks.into_iter().flatten().map(|s| PathBuf::from(s.trim())).chain([PathBuf::from(r"G:\OmnexWork\models"), PathBuf::from(r"G:\OmnexWork\tools")]) {
        if r.is_dir() && !v.contains(&r) {
            v.push(r);
        }
    }
    v
}

/// A model folder whose name has `mark` and that holds encoder/decoder/joiner and tokens (3 levels deep at most).
pub fn find_model(roots: &[PathBuf], mark: &str) -> Option<PathBuf> {
    fn walk(d: &Path, depth: u8, mark: &str) -> Option<PathBuf> {
        let name = d.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        if name.contains(mark) && ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"].iter().all(|f| d.join(f).is_file()) {
            return Some(d.to_path_buf());
        }
        if depth == 0 {
            return None;
        }
        let mut subs: Vec<PathBuf> = std::fs::read_dir(d).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        subs.sort();
        subs.iter().find_map(|s| walk(s, depth - 1, mark))
    }
    roots.iter().find_map(|r| walk(r, 3, mark))
}

/// The sherpa-onnx program folder: next to the natural voice's program, or else found in the usual places
/// (hearing works without the natural voice's models).
pub fn sherpa_bin(db: &Db) -> Option<PathBuf> {
    let beside_voice = crate::voice_tts::status(db).exe.map(PathBuf::from).and_then(|exe| exe.parent().map(Path::to_path_buf));
    beside_voice.filter(|d| d.join(server_exe(false)).is_file()).or_else(|| find_sherpa_bin(&model_roots(db)))
}

/// A folder holding the sherpa-onnx speech server program (4 levels deep at most).
pub fn find_sherpa_bin(roots: &[PathBuf]) -> Option<PathBuf> {
    fn walk(d: &Path, depth: u8) -> Option<PathBuf> {
        if d.join(server_exe(false)).is_file() {
            return Some(d.to_path_buf());
        }
        if depth == 0 {
            return None;
        }
        let mut subs: Vec<PathBuf> = std::fs::read_dir(d).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        subs.sort();
        subs.iter().find_map(|s| walk(s, depth - 1))
    }
    roots.iter().find_map(|r| walk(r, 4))
}

pub fn server_exe(online: bool) -> &'static str {
    match (online, cfg!(windows)) {
        (false, true) => "sherpa-onnx-offline-websocket-server.exe",
        (true, true) => "sherpa-onnx-online-websocket-server.exe",
        (false, false) => "sherpa-onnx-offline-websocket-server",
        (true, false) => "sherpa-onnx-online-websocket-server",
    }
}

pub fn parakeet_args(model: &Path, port: u16, threads: u32, hotwords: Option<&Path>) -> Vec<String> {
    let f = |n: &str| model.join(n).display().to_string();
    let mut a = vec![
        format!("--port={port}"),
        format!("--encoder={}", f("encoder.int8.onnx")),
        format!("--decoder={}", f("decoder.int8.onnx")),
        format!("--joiner={}", f("joiner.int8.onnx")),
        format!("--tokens={}", f("tokens.txt")),
        "--model-type=nemo_transducer".into(),
        format!("--num-threads={threads}"),
        "--max-utterance-length=20".into(),
    ];
    if let Some(h) = hotwords.filter(|_| model.join("bpe.vocab").is_file()) {
        a.extend(["--decoding-method=modified_beam_search".into(), "--max-active-paths=4".into(), format!("--hotwords-file={}", h.display()), format!("--hotwords-score={HOTWORD_SCORE}"), "--modeling-unit=bpe".into(), format!("--bpe-vocab={}", f("bpe.vocab"))]);
    }
    a
}

pub fn live_args(model: &Path, port: u16, threads: u32) -> Vec<String> {
    let f = |n: &str| model.join(n).display().to_string();
    vec![
        format!("--port={port}"),
        format!("--encoder={}", f("encoder.int8.onnx")),
        format!("--decoder={}", f("decoder.int8.onnx")),
        format!("--joiner={}", f("joiner.int8.onnx")),
        format!("--tokens={}", f("tokens.txt")),
        format!("--num-threads={threads}"),
        "--loop-interval-ms=10".into(),
        "--end-tail-padding=0.8".into(),
    ]
}

/// What the owner picked in the model slots (model_slots/adapter.rs): whisper.cpp turns Parakeet off; a sherpa-onnx
/// model this recognizer can't run yet (Moonshine, the keyword spotter) falls back to the default.
pub fn slot_says_whisper(runtime: Option<&str>) -> bool {
    // (Read through `current`, which already gives the backup while the main is failing.)
    runtime == Some("whisper.cpp")
}

fn whisper_only(db: &Db) -> bool {
    db.setting_get(ENGINE_SETTING).ok().flatten().is_some_and(|e| e == "whisper") || slot_says_whisper(crate::model_slots::adapter::current(db, crate::model_slots::Slot::Hearing).map(|u| u.runtime).as_deref())
}

pub(crate) fn live_off(db: &Db) -> bool {
    slot_says_whisper(crate::model_slots::adapter::current(db, crate::model_slots::Slot::LiveWords).map(|u| u.runtime).as_deref())
}

/// Game mode leaves the processor to the game: fewer threads.
fn threads(db: &Db) -> u32 {
    if crate::modes::current(db) == crate::modes::Mode::Game { 2 } else { 4 }
}

// ---------- servers ----------

fn spawn(exe: &Path, args: &[String], log: &Path) -> Result<Child, String> {
    let mut c = std::process::Command::new(exe);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null());
    // sherpa-onnx's servers write log.txt in their working folder: keep it in the voice folder.
    if let Some(dir) = log.parent() {
        c.current_dir(dir);
    }
    match std::fs::File::create(log) {
        Ok(f) => c.stderr(f),
        Err(_) => c.stderr(std::process::Stdio::null()),
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c.spawn().map_err(|e| format!("Couldn't start {}: {e}", exe.display()))
}

fn alive(c: &mut Option<Child>) -> bool {
    match c {
        Some(ch) => match ch.try_wait() {
            Ok(None) => true,
            _ => {
                *c = None;
                false
            }
        },
        None => false,
    }
}

async fn wait_port(port: u16, secs: u64) -> bool {
    let until = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < until {
        if crate::installs::port_open(port).await {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    false
}

/// Starts Parakeet (and the live-words model) when they're found and not running yet. Never touches a server
/// Omnex didn't start.
pub async fn ensure(app: &AppHandle) -> HearingStatus {
    let (bin, roots, threads, words, off) = {
        let db = app.state::<Db>();
        (sherpa_bin(&db), model_roots(&db), threads(&db), with(|s| s.hotwords.clone()), (whisper_only(&db), live_off(&db)))
    };
    let (off, no_live) = off;
    if (off && no_live) || with(|s| s.starting) {
        return status(app).await;
    }
    let Some(bin) = bin else {
        with(|s| s.problem = Some("Get the natural voice program (sherpa-onnx) in Installs → Voice for fast hearing.".into()));
        return status(app).await;
    };
    let dir = crate::voice3::data_dir(app).ok();
    let hot = dir.as_ref().map(|d| d.join("hotwords.txt"));
    if let Some(h) = &hot {
        // Before the window has sent this start's words, the last good file stays.
        if !words.is_empty() || !h.is_file() {
            let _ = std::fs::write(h, with(|s| hint_file(&s.wakes, &words.lines().map(String::from).collect::<Vec<_>>())));
        }
    }
    with(|s| s.starting = true);
    let mut problem = None;
    let jobs: [(u16, bool, &str); 2] = [(PARAKEET_PORT, false, PARAKEET_MARK), (LIVE_PORT, true, LIVE_MARK)];
    for (port, online, mark) in jobs {
        if (online && no_live) || (!online && off) {
            continue;
        }
        let running = with(|s| alive(if online { &mut s.live } else { &mut s.parakeet }));
        if running {
            continue;
        }
        if crate::installs::port_open(port).await {
            // A server from an Omnex that closed badly kept its old words forever: take over from it.
            let Some(h) = hot.clone().filter(|_| !online) else { continue };
            if !tokio::task::spawn_blocking(move || stop_leftover(port, &h)).await.unwrap_or(false) {
                continue;
            }
        }
        let Some(model) = find_model(&roots, mark) else {
            if !online {
                problem = Some("The Parakeet speech model isn't on this computer yet: get it in Installs → Voice. whisper.cpp hears for now.".into());
            }
            continue;
        };
        let args = if online { live_args(&model, port, threads) } else { parakeet_args(&model, port, threads, hot.as_deref()) };
        let log = dir.clone().unwrap_or_else(std::env::temp_dir).join(format!("hearing-{port}.log"));
        match spawn(&bin.join(server_exe(online)), &args, &log) {
            Ok(child) => {
                let loaded = hot.as_ref().and_then(|h| std::fs::read_to_string(h).ok()).unwrap_or_default();
                with(|s| if online { s.live = Some(child) } else { (s.parakeet, s.loaded) = (Some(child), loaded) });
                if !wait_port(port, 15).await && !online {
                    problem = Some("Parakeet didn't start in time; whisper.cpp hears for now.".into());
                }
            }
            Err(e) => problem = Some(e),
        }
    }
    with(|s| {
        s.starting = false;
        s.problem = problem;
    });
    status(app).await
}

/// Stops only the servers Omnex started.
pub fn stop_ours() -> usize {
    with(|s| {
        let mut n = 0;
        for c in [s.parakeet.take(), s.live.take()].into_iter().flatten() {
            let mut c = c;
            if c.kill().is_ok() {
                n += 1;
            }
            let _ = c.wait();
        }
        n
    })
}

pub async fn status(app: &AppHandle) -> HearingStatus {
    let whisper_port = {
        let db = app.state::<Db>();
        crate::speech::local_url(&db).ok().and_then(|u| reqwest::Url::parse(&u).ok()).and_then(|u| u.port_or_known_default())
    };
    let started = with(|s| {
        let mut v = vec![];
        if alive(&mut s.parakeet) {
            v.push(format!("Parakeet on {PARAKEET_PORT}"));
        }
        if alive(&mut s.live) {
            v.push(format!("live words on {LIVE_PORT}"));
        }
        v
    });
    HearingStatus {
        parakeet: crate::installs::port_open(PARAKEET_PORT).await,
        live: crate::installs::port_open(LIVE_PORT).await,
        whisper: match whisper_port {
            Some(p) => crate::installs::port_open(p).await,
            None => false,
        },
        started,
        problem: with(|s| s.problem.clone()),
        gpu: "Parakeet: processor. whisper.cpp: wherever its server was built for (a Vulkan build uses the graphics card).".into(),
    }
}

// ---------- recognizers ----------

pub(crate) async fn parakeet(port: u16, rate: u32, samples: &[f32]) -> Result<(String, Option<f64>), String> {
    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{port}")).await.map_err(|e| e.to_string())?;
    ws.send(Message::Binary(offline_request(rate, samples).into())).await.map_err(|e| e.to_string())?;
    while let Some(m) = ws.next().await {
        if let Message::Text(t) = m.map_err(|e| e.to_string())? {
            let r = parse_reply(t.as_str());
            let _ = ws.send(Message::Text("Done".into())).await;
            let _ = ws.close(None).await;
            return Ok(r);
        }
    }
    Err("The speech server closed without an answer.".into())
}

pub(crate) async fn whisper(db_url: String, wav: Vec<u8>, prompt: String, audio_ctx: Option<u32>) -> Result<String, String> {
    let part = reqwest::multipart::Part::bytes(wav).file_name("speech.wav").mime_str("audio/wav").map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new().part("file", part).text("response_format", "json").text("temperature", "0").text("temperature_inc", "0").text("no_timestamps", "true").text("language", "en");
    if !prompt.is_empty() {
        form = form.text("prompt", prompt);
    }
    if let Some(ac) = audio_ctx {
        form = form.text("audio_ctx", ac.to_string());
    }
    let r = crate::providers::http().post(&db_url).multipart(form).timeout(Duration::from_secs(30)).send().await.map_err(|_| format!("No local speech server answered at {db_url}."))?;
    if !r.status().is_success() {
        return Err(format!("The local speech server answered {}.", r.status()));
    }
    let v: Value = r.json().await.unwrap_or_default();
    Ok(crate::speech::clean_transcript(v["text"].as_str().unwrap_or("")))
}

/// Speech to text: Parakeet when it's running, else whisper.cpp (with the owner's words and the loop guard).
pub async fn transcribe(app: &AppHandle, wav: Vec<u8>) -> AppResult<Heard> {
    let started = Instant::now();
    let (url, words, off) = {
        let db = app.state::<Db>();
        (crate::speech::local_url(&db)?, with(|s| s.hotwords.clone()), whisper_only(&db))
    };
    if !off && crate::installs::port_open(PARAKEET_PORT).await {
        let (rate, samples) = wav_to_f32(&wav).map_err(AppError::Invalid)?;
        // Two models at once (measured: 87.5% Parakeet alone, 93.8% when the right one of the two is picked, 210 ms
        // median): whisper.cpp's text comes back as `alt` when it differs, and the window keeps the one that is a command.
        let second = second_opinion(&url, &wav, &words);
        let first = tokio::time::timeout(Duration::from_secs(5), parakeet(PARAKEET_PORT, rate, &samples));
        let (first, alt) = tokio::join!(first, second);
        match first {
            Ok(Ok((text, conf))) => {
                let text = crate::speech::clean_transcript(&text);
                let alt = alt.filter(|a| differs(a, &text));
                return Ok(Heard { text, engine: "parakeet".into(), ms: started.elapsed().as_millis() as u64, confidence: conf, alt });
            }
            Ok(Err(e)) => eprintln!("[voice3] Parakeet failed, using whisper: {e}"),
            Err(_) => eprintln!("[voice3] Parakeet took too long, using whisper"),
        }
    } else if !off {
        // Start it in the background for next time.
        let a = app.clone();
        tokio::spawn(async move {
            let _ = ensure(&a).await;
        });
    }
    let secs = wav_to_f32(&wav).map(|(r, s)| s.len() as f32 / r.max(1) as f32).unwrap_or(5.0);
    let prompt = whisper_prompt(&hotword_lines(&words.lines().map(String::from).collect::<Vec<_>>()));
    // A short audio window is much faster for a command under 10 s; a loop means it must hear the whole window.
    let mut text = if secs < 9.5 { whisper(url.clone(), wav.clone(), prompt.clone(), Some(512)).await.map_err(AppError::Invalid)? } else { String::new() };
    if secs >= 9.5 || looks_looped(&text, secs) {
        text = whisper(url, wav, prompt, None).await.map_err(AppError::Invalid)?;
    }
    Ok(Heard { text, engine: "whisper".into(), ms: started.elapsed().as_millis() as u64, confidence: None, alt: None })
}

/// Two transcripts differ in words (case and punctuation don't count).
pub fn differs(a: &str, b: &str) -> bool {
    let n = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    !a.trim().is_empty() && n(a) != n(b)
}

async fn second_opinion(url: &str, wav: &[u8], words: &str) -> Option<String> {
    let prompt = whisper_prompt(&hotword_lines(&words.lines().map(String::from).collect::<Vec<_>>()));
    let secs = wav_to_f32(wav).map(|(r, s)| s.len() as f32 / r.max(1) as f32).unwrap_or(5.0);
    if secs >= 9.5 {
        return None;
    }
    let t = tokio::time::timeout(Duration::from_secs(3), whisper(url.to_string(), wav.to_vec(), prompt, Some(512))).await.ok()?.ok()?;
    (!t.is_empty() && !looks_looped(&t, secs)).then_some(t)
}

// ---------- commands ----------

#[tauri::command]
pub async fn hearing_transcribe(app: AppHandle, wav_base64: String, purpose: Option<String>) -> AppResult<Heard> {
    let max = if purpose.as_deref() == Some("wake") { 8 * 16_000 * 2 + 44 } else { 20 * 16_000 * 2 + 44 };
    let wav = crate::voice::decode_wav(&wav_base64, max)?;
    transcribe(&app, wav).await
}

/// "status", "start" (Parakeet and live words, when found) or "stop" (only the servers Omnex started).
#[tauri::command]
pub async fn hearing_control(app: AppHandle, op: String) -> AppResult<HearingStatus> {
    match op.as_str() {
        "start" => Ok(ensure(&app).await),
        "stop" => {
            stop_ours();
            Ok(status(&app).await)
        }
        _ => Ok(status(&app).await),
    }
}

/// "Know my words": the owner's names. Parakeet reads hotwords only at start, so it restarts (about 3 s, whisper
/// hears meanwhile) when the list differs from what it was started with and Omnex started it. `wakes`: the wake phrases.
#[tauri::command]
pub async fn hearing_vocab_set(app: AppHandle, words: Vec<String>, wakes: Option<Vec<String>>) -> AppResult<usize> {
    let lines = hotword_lines(&words);
    let joined = lines.join("\n");
    let hints = hint_file(wakes.as_deref().unwrap_or(&[]), &lines);
    let changed = with(|s| {
        s.hotwords = joined;
        s.wakes = wakes.unwrap_or_default();
        s.loaded != hints
    });
    // Saved at once, so the next start has today's words even when nothing restarts now.
    if let Ok(d) = crate::voice3::data_dir(&app) {
        let _ = std::fs::write(d.join("hotwords.txt"), &hints);
    }
    if changed && with(|s| alive(&mut s.parakeet)) {
        with(|s| {
            if let Some(mut c) = s.parakeet.take() {
                let _ = c.kill();
                let _ = c.wait();
            }
        });
        let a = app.clone();
        tokio::spawn(async move {
            // Another start may still be waiting for its port; ensure() leaves at once then, and nothing would restart.
            for _ in 0..80 {
                if !with(|s| s.starting) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            let _ = ensure(&a).await;
        });
    }
    Ok(lines.len())
}
