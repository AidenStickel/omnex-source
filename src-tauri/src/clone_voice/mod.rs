//! Justin's voice on demand (owner, 2026-12-29: "offload justin"). The voice-copy model (Orpheus 3B in llama.cpp's
//! llama-server on :8094) holds about 2.6 GB of the 8 GB graphics card. With the Auto reply voice it only says set
//! lines, so it no longer stays loaded:
//! - Idle unload: after `device.voice.cloneIdleMins` minutes (default 5, 0 = never) with no clone-voice request,
//!   the model is stopped, but only when Omnex started it (Installs' Start, Ready on open, or Voice mode's script).
//! - Load on demand: a line that needs the model starts it with the lab's own script and waits until it answers.
//!   `device.voice.cloneNotReady` "fast" (default) waits up to 6 s, then the fast voice says that line; "wait"
//!   waits for the load. A line with no fast voice ready always waits, so speech never goes silent.
//! - Set-line cache: rendered lines are kept on disk (voice/clone-cache, 200 MB, oldest out) and play at once with
//!   the model unloaded. Known set lines are made ahead while the model is loaded and the PC is idle.
//!
//! The clone API (:8095, the processor) stays up; its own reply cache also answers without the model.
//! Settings UI: src/components/voice/CloneIdleRow.tsx. Tests: plan.rs, cache.rs, tests/ui/cloneIdle*.test.mjs.

pub mod cache;
pub mod plan;

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

static APP: OnceLock<AppHandle> = OnceLock::new();
/// Last clone-voice request of any kind (ms since 1970): the idle clock.
static LAST_USE: AtomicU64 = AtomicU64::new(0);
/// Last line someone heard (not made ahead): making lines ahead waits for a quiet moment.
static LAST_LIVE: AtomicU64 = AtomicU64::new(0);
static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);
static LOADING: AtomicBool = AtomicBool::new(false);
static UNLOADS: AtomicU32 = AtomicU32::new(0);
/// The model Voice mode's script started (it runs detached, so Omnex keeps its id and name).
static ADOPTED: Mutex<Vec<crate::ready::plan::Proc>> = Mutex::new(Vec::new());
/// Set lines waiting to be made ahead.
static QUEUE: Mutex<VecDeque<Job>> = Mutex::new(VecDeque::new());
const QUEUE_MAX: usize = 600;

#[derive(Debug, Clone, PartialEq)]
struct Job {
    base: String,
    voice: String,
    speed: f64,
    text: String,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn setting(key: &str) -> Option<String> {
    APP.get().and_then(|a| a.state::<Db>().setting_get(key).ok().flatten())
}

fn disk() -> Option<cache::Cache> {
    let app = APP.get()?;
    crate::versions::data_dir(app.path()).ok().map(|d| cache::Cache::new(d.join("voice").join("clone-cache")))
}

fn game_mode() -> bool {
    APP.get().is_some_and(|a| crate::modes::current(&a.state::<Db>()) == crate::modes::Mode::Game)
}

/// One clone-voice request in progress: the model is never unloaded under it, and the idle clock restarts when it
/// ends. `live`: a line someone hears (not one made ahead).
pub struct Use {
    live: bool,
}

impl Use {
    pub fn begin(live: bool) -> Use {
        IN_FLIGHT.fetch_add(1, Ordering::SeqCst);
        touch(live);
        Use { live }
    }
}

impl Drop for Use {
    fn drop(&mut self) {
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
        touch(self.live);
    }
}

fn touch(live: bool) {
    let t = now_ms();
    LAST_USE.store(t, Ordering::SeqCst);
    if live {
        LAST_LIVE.store(t, Ordering::SeqCst);
    }
}

pub use plan::is_clone_target;

/// A cached line as a data URL to play (no model needed).
pub fn cached(voice: &str, tone: Option<&str>, speed: f64, text: &str) -> Option<String> {
    if !plan::cacheable(text) {
        return None;
    }
    let wav = disk()?.get(&plan::cache_key(voice, tone, speed, text))?;
    Some(format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(&wav)))
}

/// Keeps a line that played well (a set line, WAV audio).
pub fn keep(voice: &str, tone: Option<&str>, speed: f64, text: &str, wav: &[u8]) {
    if plan::cacheable(text)
        && let Some(c) = disk()
    {
        let _ = c.put(&plan::cache_key(voice, tone, speed, text), wav);
    }
}

/// The model answers: its port is open and llama-server's /health says the model is loaded (503 while loading).
async fn model_ready() -> bool {
    if !crate::installs::port_open(plan::MODEL_PORT).await {
        return false;
    }
    let url = format!("http://127.0.0.1:{}/health", plan::MODEL_PORT);
    crate::providers::http().get(url).timeout(Duration::from_millis(1500)).send().await.is_ok_and(|r| r.status().is_success())
}

/// Starts loading the model once (the lab's own script, kept as Omnex's), in the background: a line that stops
/// waiting doesn't stop the load, so the next line is quick.
fn kick_load() {
    if !crate::engine::this_copy().is_empty() || LOADING.swap(true, Ordering::SeqCst) {
        return; // a test copy never starts the owner's programs; or a load is already going
    }
    tauri::async_runtime::spawn(async {
        let started = if crate::installs::port_open(plan::MODEL_PORT).await { Ok(()) } else { crate::installs::voicelab::start_key("clone-model").await.map(|_| ()) };
        if started.is_ok() {
            for _ in 0..(plan::LOAD_WAIT_MS * 3 / 2 / 500) {
                if model_ready().await {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
        }
        if let (Some(app), Err(e)) = (APP.get(), &started) {
            let _ = app.state::<Db>().audit("voice.clone_load", &format!("failed: {e}"));
        }
        touch(false);
        LOADING.store(false, Ordering::SeqCst);
    });
}

/// Loads the model if it's down and waits up to `wait_ms` for it. Err when it isn't ready in time (it keeps loading).
async fn ensure_ready(wait_ms: u64) -> Result<(), String> {
    if model_ready().await {
        return Ok(());
    }
    kick_load();
    let until = now_ms() + wait_ms;
    while now_ms() < until {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if model_ready().await {
            return Ok(());
        }
        if !LOADING.load(Ordering::SeqCst) && !crate::installs::port_open(plan::MODEL_PORT).await {
            return Err("Justin's voice couldn't start (see Installs → voice lab).".into());
        }
    }
    Err("Justin's voice is still loading.".into())
}

/// Before a clone line goes to the server: the model must be ready, unless the API is off (the request fails as
/// before) or the server's own reply cache has the line. `can_fall_back`: the fast voice may say it instead.
pub async fn get_ready(base: &str, voice: &str, text: &str, tone: Option<&str>, can_fall_back: bool) -> Result<(), String> {
    if !crate::installs::port_open(plan::API_PORT).await || model_ready().await || crate::voice::in_reply_cache(base, voice, text, tone).await {
        return Ok(());
    }
    if game_mode() && can_fall_back {
        return Err(format!("{} Justin's voice stays unloaded in Game mode", crate::voice::QUICK_VOICE));
    }
    let wait = plan::wait_ms(plan::not_ready(setting(plan::NOT_READY_KEY).as_deref()), can_fall_back);
    ensure_ready(wait).await.map_err(|e| if can_fall_back { format!("{} {e}", crate::voice::QUICK_VOICE) } else { e })
}

/// Voice mode's script started the model: keep the id of the llama-server on its port as Omnex's.
pub async fn adopt_started_model() {
    let Some(pid) = crate::ready::port_owners().await.into_iter().find(|(p, _)| *p == plan::MODEL_PORT).map(|(_, pid)| pid) else { return };
    if let Some(p) = crate::ready::procs_now().into_iter().find(|(id, n)| *id == pid && n == "llama-server") {
        ADOPTED.lock().unwrap_or_else(|e| e.into_inner()).push(p);
    }
}

/// Ids of the model's processes Omnex started through Ready on open or Voice mode, still running under the same name.
fn started_elsewhere() -> Vec<u32> {
    let adopted = ADOPTED.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let ready: Vec<_> = crate::ready::BOARD.started().into_iter().filter(|s| s.key == "orpheus-model").collect();
    if adopted.is_empty() && ready.is_empty() {
        return vec![];
    }
    let procs = crate::ready::procs_now();
    let name_of = |pid: u32| procs.iter().find(|(p, _)| *p == pid).map(|(_, n)| n.clone());
    let mut v = crate::ready::plan::ours_to_stop(&ready, &["orpheus-model"], &name_of);
    v.extend(adopted.iter().filter(|(pid, n)| name_of(*pid).as_deref() == Some(n.as_str())).map(|(pid, _)| *pid));
    v.sort_unstable();
    v.dedup();
    v
}

fn model_ours() -> bool {
    crate::installs::voicelab::is_ours("clone-model") || !started_elsewhere().is_empty()
}

/// Stops the model when Omnex started it (and the Orpheus model on 8090 when Omnex started it and the older speech
/// API on 8091, its only other user, is off). Returns false when nothing of Omnex's was running.
async fn unload() -> bool {
    let mut stopped = crate::installs::voicelab::stop_started("clone-model");
    for pid in started_elsewhere() {
        crate::ready::close::end_process(pid, true, true);
        stopped = true;
    }
    crate::ready::BOARD.forget(&["orpheus-model"]);
    ADOPTED.lock().unwrap_or_else(|e| e.into_inner()).clear();
    if crate::installs::voicelab::is_ours("orpheus-model") && !crate::installs::port_open(8091).await {
        stopped |= crate::installs::voicelab::stop_started("orpheus-model");
    }
    if stopped {
        UNLOADS.fetch_add(1, Ordering::SeqCst);
    }
    stopped
}

async fn check_idle() {
    let mins = plan::idle_mins(setting(plan::IDLE_KEY).as_deref());
    let busy = IN_FLIGHT.load(Ordering::SeqCst) > 0 || LOADING.load(Ordering::SeqCst);
    let (now, last) = (now_ms(), LAST_USE.load(Ordering::SeqCst));
    let quick = plan::Idle { now_ms: now, last_use_ms: last, idle_mins: mins, up: true, busy };
    if !plan::should_unload(quick) {
        return; // decided without touching the network or the process list
    }
    if !plan::should_unload(plan::Idle { up: model_ready().await || crate::installs::port_open(plan::MODEL_PORT).await, ..quick }) {
        return;
    }
    if unload().await
        && let Some(app) = APP.get()
    {
        let _ = app.state::<Db>().audit("voice.clone_unload", &format!("idle {mins} min"));
    }
    // Not Omnex's (left running) or just stopped: look again after another idle stretch, not every 30 seconds.
    touch(false);
}

/// Makes one queued set line while the model is loaded, nobody has heard a line for 30 s and the PC is idle.
async fn prerender_step() -> bool {
    if QUEUE.lock().unwrap_or_else(|e| e.into_inner()).is_empty() || IN_FLIGHT.load(Ordering::SeqCst) > 0 || LOADING.load(Ordering::SeqCst) {
        return false;
    }
    if now_ms().saturating_sub(LAST_LIVE.load(Ordering::SeqCst)) < 30_000 || crate::voice3::extras::idle_secs() < 60 || game_mode() || !model_ready().await {
        return false;
    }
    let Some(c) = disk() else { return false };
    let job = loop {
        let Some(j) = QUEUE.lock().unwrap_or_else(|e| e.into_inner()).pop_front() else { return false };
        if !c.has(&plan::cache_key(&j.voice, None, j.speed, &j.text)) {
            break j;
        }
    };
    let _use = Use::begin(false);
    let body = json!({ "model": "tts-1", "input": job.text, "voice": job.voice, "response_format": "wav", "speed": job.speed.clamp(0.5, 2.0) });
    let Ok(r) = crate::providers::http().post(format!("{}/v1/audio/speech", job.base)).json(&body).timeout(Duration::from_secs(60)).send().await else { return false };
    let failed = r.headers().get("x-gate").and_then(|h| h.to_str().ok()).and_then(crate::voice::gate_failed).is_some();
    if r.status().is_success()
        && !failed
        && let Ok(b) = r.bytes().await
    {
        let _ = c.put(&plan::cache_key(&job.voice, None, job.speed, &job.text), &b);
    }
    true
}

/// Queues set lines to make ahead (already cached ones are skipped). Returns how many were queued.
fn queue_lines(base: &str, voice: &str, speed: f64, lines: &[String]) -> usize {
    let Some(c) = disk() else { return 0 };
    let mut q = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    let mut n = 0;
    for t in lines.iter().map(|t| t.trim()).filter(|t| plan::cacheable(t)) {
        let job = Job { base: base.into(), voice: voice.trim().into(), speed, text: t.into() };
        if q.len() < QUEUE_MAX && !q.contains(&job) && !c.has(&plan::cache_key(voice, None, speed, t)) {
            q.push_back(job);
            n += 1;
        }
    }
    n
}

/// Called once from setup: the idle check (every 30 s) and making lines ahead (every few seconds while queued).
pub fn start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    touch(true); // a model Ready on open just started gets the full idle stretch first
    if !cfg!(windows) || !crate::engine::this_copy().is_empty() {
        return; // only Windows starts the lab's servers; a test copy never stops the owner's programs
    }
    tauri::async_runtime::spawn(async {
        let mut last_idle = 0u64;
        loop {
            let queued = !QUEUE.lock().unwrap_or_else(|e| e.into_inner()).is_empty();
            tokio::time::sleep(Duration::from_secs(if queued { 3 } else { 30 })).await;
            if crate::ready::close::quitting() {
                continue;
            }
            if now_ms().saturating_sub(last_idle) >= 30_000 {
                last_idle = now_ms();
                check_idle().await;
            }
            prerender_step().await;
        }
    });
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub loaded: bool,
    pub loading: bool,
    /// Omnex started the model, so it may unload it.
    pub ours: bool,
    pub lines: usize,
    pub bytes: u64,
    pub idle_mins: u32,
    pub not_ready: String,
    /// Seconds since the last clone-voice request.
    pub idle_secs: u64,
    pub queued: usize,
    pub unloads: u32,
    pub line: String,
}

async fn status() -> Status {
    let (lines, bytes) = disk().map(|c| c.stats()).unwrap_or((0, 0));
    let loaded = model_ready().await;
    let loading = LOADING.load(Ordering::SeqCst);
    Status {
        loaded,
        loading,
        ours: model_ours(),
        lines,
        bytes,
        idle_mins: plan::idle_mins(setting(plan::IDLE_KEY).as_deref()),
        not_ready: plan::not_ready(setting(plan::NOT_READY_KEY).as_deref()).id().into(),
        idle_secs: now_ms().saturating_sub(LAST_USE.load(Ordering::SeqCst)) / 1000,
        queued: QUEUE.lock().unwrap_or_else(|e| e.into_inner()).len(),
        unloads: UNLOADS.load(Ordering::SeqCst),
        line: plan::status_line(loaded, loading, lines),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Req {
    pub url: Option<String>,
    pub voice: Option<String>,
    pub speed: Option<f64>,
    pub lines: Option<Vec<String>>,
}

/// Justin's voice: "status", "prerender" (queue set lines), "load" (start it now) or "unload" (stop it now, only
/// when Omnex started it).
#[tauri::command]
pub async fn clone_voice(app: AppHandle, op: String, req: Option<Req>) -> AppResult<Status> {
    match op.as_str() {
        "status" => {}
        "prerender" => {
            let r = req.unwrap_or_default();
            let base = crate::voice::server_base(r.url.as_deref().unwrap_or("")).map_err(AppError::Invalid)?;
            let voice = r.voice.unwrap_or_default();
            if !plan::is_clone_target(&base, &voice) {
                return Err(AppError::Invalid("Only the cloned voice on the voice lab's clone API (port 8095) is made ahead.".into()));
            }
            queue_lines(&base, &voice, r.speed.unwrap_or(1.0), &r.lines.unwrap_or_default());
        }
        "load" => kick_load(),
        "unload" => {
            if !model_ours() {
                return Err(AppError::Invalid("Omnex didn't start Justin's voice, so it leaves it running.".into()));
            }
            if unload().await {
                let _ = app.state::<Db>().audit("voice.clone_unload", "by hand");
            }
            touch(false);
        }
        _ => return Err(AppError::Invalid("Unknown request.".into())),
    }
    Ok(status().await)
}
