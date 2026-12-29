//! N176: three modes for the graphics card: Code, Images and Game. One button decides who gets it.
//!
//! - Code: ComfyUI frees its memory (`POST /free`), then the home AI loads its text model (`POST /v1/load`).
//! - Images: the home AI unloads its model (`POST /v1/unload`), then Omnex checks that ComfyUI is running.
//! - Game: both unload, and the automation queue and Improve pause. Leaving Game turns back on only
//!   what Game paused.
//!
//! Rules: work in progress is never cut off. Strata answers 409 while it is still writing, and
//! ComfyUI's queue shows a picture in progress; Omnex waits and tries again. If the work goes on too
//! long, the switch stops, the old mode stays, and whatever this switch paused is turned back on.
//! A home AI without `/v1/unload` is stopped only when Omnex started it (N175's engine manager), and
//! started again in Code mode. Engines Omnex didn't start are left alone. Each switch ends within 60
//! seconds. The mode is saved per computer (`device.gpu_mode`), because it is about this computer's card.

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use futures_util::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::comfy::{self, Activity};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const MODE_SETTING: &str = "device.gpu_mode";
/// "Switch to Game mode by itself when a full-screen game starts". Off by default.
pub const AUTO_SETTING: &str = "device.gpu_mode.autoGame";
const HELD_SETTING: &str = "device.gpu_mode.held";
/// Sent to the window after every switch, with the report.
pub const CHANGED: &str = "gpu-mode-changed";
/// Sent when a full-screen game starts and Omnex offers Game mode.
pub const OFFER: &str = "gpu-mode-offer";

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Code,
    Images,
    Game,
}

impl Mode {
    pub const ALL: [Mode; 3] = [Mode::Code, Mode::Images, Mode::Game];
    pub fn id(self) -> &'static str {
        match self {
            Mode::Code => "code",
            Mode::Images => "images",
            Mode::Game => "game",
        }
    }
    pub fn parse(s: &str) -> Option<Mode> {
        Mode::ALL.into_iter().find(|m| m.id() == s.trim())
    }
    pub fn label(self) -> &'static str {
        match self {
            Mode::Code => "Code",
            Mode::Images => "Images",
            Mode::Game => "Game",
        }
    }
}

/// The saved mode. Code when nothing is saved.
pub fn current(db: &Db) -> Mode {
    db.setting_get(MODE_SETTING).ok().flatten().and_then(|s| Mode::parse(&s)).unwrap_or_default()
}

/// The window title for a mode.
pub fn title(mode: Mode) -> String {
    format!("Omnex · {} mode", mode.label())
}

pub fn auto_game(db: &Db) -> bool {
    db.setting_get(AUTO_SETTING).ok().flatten().as_deref() == Some("1")
}

/// What a switch paused or stopped, so leaving the mode turns back on only that.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Held {
    /// Game paused the automation queue.
    pub queues: bool,
    /// Game paused Improve.
    pub improve: bool,
    /// A switch stopped this engine (Omnex's own, without `/v1/unload`). Code starts it again.
    pub engine: Option<String>,
    /// Game came on by itself: the mode to go back to when the game closes.
    pub back_to: Option<Mode>,
}

pub fn held(db: &Db) -> Held {
    db.setting_get(HELD_SETTING).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save_held(db: &Db, h: &Held) -> AppResult<()> {
    db.setting_set(HELD_SETTING, &serde_json::to_string(h).unwrap_or_default())
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Tone {
    Ok,
    Warn,
    Muted,
}

/// One line of what a switch did.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Step {
    pub text: String,
    pub tone: Tone,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub from: Mode,
    pub mode: Mode,
    pub steps: Vec<Step>,
    /// How long the switch took.
    pub ms: u64,
    /// Free and total memory on the main graphics card after a switch to Game (N177's reader).
    pub free_mb: Option<f64>,
    pub total_mb: Option<f64>,
}

/// Everything a switch does outside the two web addresses. Tests use a fake.
pub trait Side: Send + Sync {
    fn queues_on(&self) -> bool;
    fn set_queues(&self, on: bool) -> AppResult<()>;
    fn improve_on(&self) -> bool;
    fn set_improve(&self, on: bool) -> AppResult<()>;
    /// The engine Omnex started on the home AI's port, if any. Only that one may be stopped.
    fn engine_ours(&self) -> Option<String>;
    fn stop_engine(&self, kind: &str) -> AppResult<()>;
    fn start_engine(&self, kind: String) -> BoxFuture<'_, AppResult<()>>;
    /// (used MB, total MB) of the main graphics card.
    fn card(&self) -> Option<(f64, f64)>;
}

#[derive(Clone, Copy, Debug)]
pub struct Timing {
    /// The whole switch ends by then.
    pub limit: Duration,
    /// How long Omnex waits for busy work (a 409 answer, a picture in progress).
    pub wait: Duration,
    /// Time between tries while something is busy.
    pub retry: Duration,
    /// One request.
    pub request: Duration,
    /// Time for the card to give memory back before the reading in Game mode.
    pub settle: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Timing { limit: Duration::from_secs(55), wait: Duration::from_secs(20), retry: Duration::from_secs(2), request: Duration::from_secs(10), settle: Duration::from_secs(1) }
    }
}

/// Where the two programs answer, and the rest of Omnex.
pub struct Switch<'a> {
    /// The home AI: address without `/v1`, and its key. None = no home AI on this computer.
    pub text: Option<(String, Option<String>)>,
    pub comfy: String,
    pub side: &'a dyn Side,
    pub timing: Timing,
}

enum Text {
    Done,
    /// Nothing answers.
    Off,
    /// It answered, but has no such feature (404 and the like).
    NoFeature,
    /// No answer in time.
    Slow,
}

fn secs(d: Duration) -> u64 {
    d.as_secs_f64().round() as u64
}

struct Run<'a, 'b> {
    s: &'a Switch<'b>,
    client: reqwest::Client,
    deadline: Instant,
    steps: Vec<Step>,
    /// What this switch paused (turned back on if the switch fails).
    paused: (bool, bool),
}

impl Run<'_, '_> {
    fn say(&mut self, tone: Tone, text: impl Into<String>) {
        self.steps.push(Step { text: text.into(), tone });
    }

    /// `d`, cut to the time left before the deadline.
    fn cap(&self, d: Duration) -> Duration {
        d.min(self.deadline.saturating_duration_since(Instant::now())).max(Duration::from_millis(1))
    }

    /// Waits one retry when there is time before `until` and the deadline. False = no time left.
    async fn again(&self, until: Instant) -> bool {
        let next = Instant::now() + self.s.timing.retry;
        if next > until || next > self.deadline {
            return false;
        }
        tokio::time::sleep(self.s.timing.retry).await;
        true
    }

    /// Waits while ComfyUI makes a picture. Ok(true) = ComfyUI runs and is idle; Ok(false) = it's closed.
    async fn comfy_idle(&self) -> AppResult<bool> {
        let start = Instant::now();
        let until = start + self.s.timing.wait;
        loop {
            match comfy::activity(&self.client, &self.s.comfy, self.cap(self.s.timing.request)).await {
                Activity::Off => return Ok(false),
                Activity::Idle => return Ok(true),
                Activity::Busy if self.again(until).await => {}
                Activity::Busy => {
                    return Err(err(format!("ComfyUI is still making a picture. Omnex waited {} seconds. Try again when it finishes.", secs(start.elapsed()))));
                }
            }
        }
    }

    async fn comfy_free(&mut self) {
        match comfy::free(&self.client, &self.s.comfy, self.cap(self.s.timing.request)).await {
            Ok(()) => self.say(Tone::Ok, "ComfyUI freed its memory."),
            Err(e) => self.say(Tone::Warn, e.to_string()),
        }
    }

    /// Posts to the home AI. A 409 (still writing) waits and tries again.
    async fn text(&self, path: &str, limit: Duration) -> AppResult<Text> {
        let Some((base, key)) = self.s.text.clone() else { return Ok(Text::Off) };
        let start = Instant::now();
        let until = start + self.s.timing.wait;
        loop {
            let mut r = self.client.post(format!("{base}{path}")).json(&json!({})).timeout(self.cap(limit));
            if let Some(k) = &key {
                r = r.bearer_auth(k);
            }
            match r.send().await {
                // Nothing listens (Windows takes about 2 seconds to say so on this computer).
                Err(e) if e.is_connect() => return Ok(Text::Off),
                Err(e) if e.is_timeout() => return Ok(Text::Slow),
                Err(_) => return Ok(Text::Off),
                Ok(r) if r.status().is_success() => return Ok(Text::Done),
                Ok(r) if r.status().as_u16() == 409 => {
                    if !self.again(until).await {
                        return Err(err(format!("The home AI is still writing an answer. Omnex waited {} seconds. Try again when it finishes.", secs(start.elapsed()))));
                    }
                }
                Ok(_) => return Ok(Text::NoFeature),
            }
        }
    }

    fn text_off_line(&self, held: &Held) -> &'static str {
        if self.s.text.is_none() {
            "No home AI is set up on this computer."
        } else if held.engine.is_some() {
            "The home AI is stopped."
        } else {
            "The home AI isn't running."
        }
    }

    /// Frees the card from the home AI: unload, or stop it when Omnex started it and it can't unload.
    async fn unload_text(&mut self, held: &mut Held) -> AppResult<()> {
        if held.engine.is_some() {
            self.say(Tone::Muted, "The home AI is stopped.");
            return Ok(());
        }
        match self.text("/v1/unload", self.s.timing.request).await? {
            Text::Done => self.say(Tone::Ok, "The home AI unloaded its model."),
            Text::Off => {
                let line = self.text_off_line(held);
                self.say(Tone::Muted, line);
            }
            Text::Slow => return Err(err("The home AI didn't answer in time. Try again in a moment.")),
            Text::NoFeature => match self.s.side.engine_ours() {
                Some(kind) => {
                    self.s.side.stop_engine(&kind)?;
                    held.engine = Some(kind);
                    self.say(Tone::Ok, "Stopped the home AI Omnex started. It starts again in Code mode.");
                }
                None => self.say(Tone::Warn, "The home AI can't unload its model. Omnex didn't start it, so it left it running."),
            },
        }
        Ok(())
    }

    /// Waits until the home AI answers ready on /health, while time is left.
    async fn wait_ready(&self) -> bool {
        let Some((base, _)) = self.s.text.clone() else { return false };
        loop {
            let ok = self.client.get(format!("{base}/health")).timeout(self.cap(self.s.timing.request)).send().await.is_ok_and(|r| r.status().is_success());
            if ok {
                return true;
            }
            if !self.again(self.deadline).await {
                return false;
            }
        }
    }

    /// Gives the card to the home AI: loads its model, or starts it again when a switch stopped it.
    async fn load_text(&mut self, held: &mut Held) {
        if let Some(kind) = held.engine.clone() {
            match self.s.side.start_engine(kind).await {
                Ok(()) => {
                    held.engine = None;
                    if self.wait_ready().await {
                        self.say(Tone::Ok, "Started the home AI again.");
                    } else {
                        self.say(Tone::Warn, "Started the home AI again. It is still loading its model.");
                    }
                }
                Err(e) => self.say(Tone::Warn, format!("Couldn't start the home AI again: {e}")),
            }
            return;
        }
        let limit = self.deadline.saturating_duration_since(Instant::now());
        match self.text("/v1/load", limit).await {
            Ok(Text::Done) => self.say(Tone::Ok, "The home AI loaded its model."),
            Ok(Text::Off) if self.s.text.is_none() => self.say(Tone::Muted, "No home AI is set up on this computer."),
            Ok(Text::Off) => self.say(Tone::Warn, "The home AI isn't running. Start it on AI & Setup."),
            Ok(Text::Slow) => self.say(Tone::Warn, "The home AI is still loading its model."),
            Ok(Text::NoFeature) => self.say(Tone::Muted, "The home AI keeps its model loaded by itself."),
            Err(e) => self.say(Tone::Warn, e.to_string()),
        }
    }

    fn pause_work(&mut self, held: &mut Held) -> AppResult<()> {
        if self.s.side.queues_on() {
            self.s.side.set_queues(false)?;
            held.queues = true;
            self.paused.0 = true;
            self.say(Tone::Ok, "Paused the automation queue.");
        } else {
            self.say(Tone::Muted, "The automation queue was already paused.");
        }
        if self.s.side.improve_on() {
            self.s.side.set_improve(false)?;
            held.improve = true;
            self.paused.1 = true;
            self.say(Tone::Ok, "Paused Improve.");
        } else {
            self.say(Tone::Muted, "Improve wasn't running.");
        }
        Ok(())
    }

    fn resume_work(&mut self, held: &mut Held) {
        if std::mem::take(&mut held.queues) {
            match self.s.side.set_queues(true) {
                Ok(()) => self.say(Tone::Ok, "Turned the automation queue back on."),
                Err(e) => self.say(Tone::Warn, format!("Couldn't turn the automation queue back on: {e}")),
            }
        }
        if std::mem::take(&mut held.improve) {
            match self.s.side.set_improve(true) {
                Ok(()) => self.say(Tone::Ok, "Started Improve again."),
                Err(e) => self.say(Tone::Warn, format!("Couldn't start Improve again: {e}")),
            }
        }
    }

    async fn apply(&mut self, from: Mode, to: Mode, held: &mut Held) -> AppResult<()> {
        let leaving_game = from == Mode::Game && to != Mode::Game;
        match to {
            Mode::Game => {
                if from != Mode::Game {
                    self.pause_work(held)?;
                }
                // Busy work is checked before anything unloads, so a failed switch changes nothing.
                let comfy_on = self.comfy_idle().await?;
                self.unload_text(held).await?;
                if comfy_on {
                    self.comfy_free().await;
                } else {
                    self.say(Tone::Muted, "ComfyUI isn't running.");
                }
            }
            Mode::Images => {
                self.unload_text(held).await?;
                if leaving_game {
                    self.resume_work(held);
                }
                match comfy::activity(&self.client, &self.s.comfy, self.cap(self.s.timing.request)).await {
                    Activity::Off => self.say(Tone::Warn, "ComfyUI isn't running. Open ComfyUI to make pictures."),
                    _ => self.say(Tone::Ok, "ComfyUI is ready."),
                }
            }
            Mode::Code => {
                if self.comfy_idle().await? {
                    self.comfy_free().await;
                } else {
                    self.say(Tone::Muted, "ComfyUI isn't running.");
                }
                self.load_text(held).await;
                if leaving_game {
                    self.resume_work(held);
                }
            }
        }
        Ok(())
    }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).pool_max_idle_per_host(0).build().unwrap_or_default()
}

/// Switches the card to `to`. `auto` = Omnex switched by itself (a full-screen game started or closed).
/// On failure the old mode stays, and whatever this switch paused is turned back on.
pub async fn switch(db: &Db, s: &Switch<'_>, to: Mode, auto: bool) -> AppResult<Report> {
    let started = Instant::now();
    let from = current(db);
    let mut held = held(db);
    let mut run = Run { s, client: client(), deadline: started + s.timing.limit, steps: Vec::new(), paused: (false, false) };
    if let Err(e) = run.apply(from, to, &mut held).await {
        if run.paused.0 && s.side.set_queues(true).is_ok() {
            held.queues = false;
        }
        if run.paused.1 && s.side.set_improve(true).is_ok() {
            held.improve = false;
        }
        save_held(db, &held)?;
        return Err(e);
    }
    held.back_to = match to {
        Mode::Game if auto && from != Mode::Game => Some(from),
        Mode::Game if auto => held.back_to,
        _ => None,
    };
    save_held(db, &held)?;
    db.setting_set(MODE_SETTING, to.id())?;
    let (mut free_mb, mut total_mb) = (None, None);
    if to == Mode::Game {
        tokio::time::sleep(s.timing.settle).await;
        if let Some((used, total)) = s.side.card() {
            free_mb = Some((total - used).max(0.0));
            total_mb = Some(total);
        }
    }
    Ok(Report { from, mode: to, steps: run.steps, ms: started.elapsed().as_millis() as u64, free_mb, total_mb })
}

// ---------- full-screen games ----------

/// What fills the screen.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Screen {
    Normal,
    /// Some full-screen program (a borderless game, a video, a slide show).
    #[serde(rename = "fullscreen")]
    Full,
    /// A full-screen Direct3D game.
    Game,
}

/// Windows' "user notification state": 3 = a full-screen Direct3D program, 2 = another full-screen program.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn screen_of(state: i32) -> Screen {
    match state {
        3 => Screen::Game,
        2 => Screen::Full,
        _ => Screen::Normal,
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Watch {
    Nothing,
    /// Tell the owner Game mode is one click away.
    Offer,
    /// Switch to Game by itself (only when the owner turned that on).
    Switch,
    /// The game closed: go back to the mode before Game came on by itself.
    Return(Mode),
}

/// Readings in a row before Omnex acts: a loading screen or a quick Alt+Tab doesn't count.
const GAME_TICKS: u32 = 2;
const NORMAL_TICKS: u32 = 3;

/// Watches the screen every few seconds and decides what to do.
#[derive(Default, Debug)]
pub struct Watcher {
    game_ticks: u32,
    normal_ticks: u32,
    offered: bool,
}

impl Watcher {
    pub fn tick(&mut self, screen: Screen, mode: Mode, auto: bool, back_to: Option<Mode>) -> Watch {
        if screen == Screen::Normal {
            self.game_ticks = 0;
            self.normal_ticks = self.normal_ticks.saturating_add(1);
            if self.normal_ticks < NORMAL_TICKS {
                return Watch::Nothing;
            }
            self.offered = false;
            return match back_to {
                Some(m) if mode == Mode::Game => Watch::Return(m),
                _ => Watch::Nothing,
            };
        }
        self.normal_ticks = 0;
        self.game_ticks = self.game_ticks.saturating_add(1);
        if mode == Mode::Game || self.game_ticks < GAME_TICKS {
            return Watch::Nothing;
        }
        if auto && screen == Screen::Game {
            return Watch::Switch;
        }
        if self.offered {
            return Watch::Nothing;
        }
        self.offered = true;
        Watch::Offer
    }
}

#[cfg(windows)]
pub(crate) fn screen_now() -> Screen {
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHQueryUserNotificationState(state: *mut i32) -> i32;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    }
    let mut state = 0i32;
    // SAFETY: plain Win32 calls; each pointer is to a local that outlives the call.
    if unsafe { SHQueryUserNotificationState(&mut state) } != 0 {
        return Screen::Normal;
    }
    let screen = screen_of(state);
    if screen != Screen::Normal {
        // Omnex's own full-screen window (the wallboard) isn't a game.
        let mut pid = 0u32;
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd != 0 {
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            if pid == std::process::id() {
                return Screen::Normal;
            }
        }
    }
    screen
}

#[cfg(not(windows))]
pub(crate) fn screen_now() -> Screen {
    Screen::Normal
}

// ---------- the app ----------

use tauri::{AppHandle, Emitter, Manager};

/// The real Omnex: the automation switch, Improve, N175's engine manager and N177's card reader.
struct RealSide {
    app: AppHandle,
    port: Option<u16>,
}

impl Side for RealSide {
    fn queues_on(&self) -> bool {
        crate::automation::enabled(&self.app.state::<Db>())
    }
    fn set_queues(&self, on: bool) -> AppResult<()> {
        crate::automation::automation_set(self.app.clone(), Some(on), None)
    }
    fn improve_on(&self) -> bool {
        let db = self.app.state::<Db>();
        db.improve_init().is_ok() && db.improve_running().unwrap_or(false)
    }
    fn set_improve(&self, on: bool) -> AppResult<()> {
        if on { crate::improve::improve_start(self.app.clone()) } else { crate::improve::improve_stop(self.app.state::<Db>()) }
    }
    fn engine_ours(&self) -> Option<String> {
        crate::engine::ours_on(self.port?).map(|k| k.id().to_string())
    }
    fn stop_engine(&self, kind: &str) -> AppResult<()> {
        crate::engine::stop_ours(crate::engine::kind_of(kind).ok_or_else(|| err("Unknown engine."))?)
    }
    fn start_engine(&self, kind: String) -> BoxFuture<'_, AppResult<()>> {
        Box::pin(async move {
            let k = crate::engine::kind_of(&kind).ok_or_else(|| err("Unknown engine."))?;
            crate::engine::start_saved(&self.app.state::<Db>(), k).await
        })
    }
    fn card(&self) -> Option<(f64, f64)> {
        let r = crate::gpu::read();
        let g = r.main()?;
        Some((g.used_mb?, g.total_mb?))
    }
}

static LOCK: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));
static LAST: LazyLock<Mutex<Option<Report>>> = LazyLock::new(|| Mutex::new(None));
static SCREEN: AtomicU8 = AtomicU8::new(0);

fn screen_seen() -> Screen {
    match SCREEN.load(Ordering::Relaxed) {
        2 => Screen::Game,
        1 => Screen::Full,
        _ => Screen::Normal,
    }
}

/// Shows the mode in the window title and the tray.
pub fn show(app: &AppHandle) {
    let mode = current(&app.state::<Db>());
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title(&title(mode));
    }
    crate::desktop::sync_tray(app);
}

/// Runs one switch for the app: one at a time, then title, tray, window and audit log.
pub async fn run_switch(app: &AppHandle, to: Mode, auto: bool) -> AppResult<Report> {
    let _one = LOCK.try_lock().map_err(|_| err("A mode switch is already running. Wait a moment."))?;
    let db = app.state::<Db>();
    let text = comfy::text_engine(&db);
    let port = text.as_ref().and_then(|(b, _)| reqwest::Url::parse(b).ok()).and_then(|u| u.port_or_known_default());
    let side = RealSide { app: app.clone(), port };
    let s = Switch { text, comfy: comfy::url(&db).unwrap_or_else(|_| "http://127.0.0.1:8188".into()), side: &side, timing: Timing::default() };
    let r = switch(&db, &s, to, auto).await;
    match &r {
        Ok(rep) => {
            let _ = db.audit("gpu.mode", &format!("{} to {} in {:.1} s{}", rep.from.id(), rep.mode.id(), rep.ms as f64 / 1000.0, if auto { " (by itself)" } else { "" }));
            if let Ok(mut l) = LAST.lock() {
                *l = Some(rep.clone());
            }
            let _ = app.emit(CHANGED, rep);
        }
        Err(e) => {
            let _ = db.audit("gpu.mode", &format!("Didn't switch to {}: {e}", to.id()));
        }
    }
    show(app);
    r
}

/// At launch: the mode in the title and tray, then the full-screen game watcher (Windows).
pub fn setup(app: &AppHandle) {
    show(app);
    if !cfg!(windows) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut w = Watcher::default();
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            let screen = screen_now();
            SCREEN.store(match screen { Screen::Normal => 0, Screen::Full => 1, Screen::Game => 2 }, Ordering::Relaxed);
            let (mode, auto, back_to) = {
                let db = app.state::<Db>();
                (current(&db), auto_game(&db), held(&db).back_to)
            };
            match w.tick(screen, mode, auto, back_to) {
                Watch::Nothing => {}
                Watch::Offer => {
                    let _ = app.emit(OFFER, ());
                    crate::desktop::notify(&app, "A game is running", "Free the graphics card: choose Game in the Omnex tray menu.");
                }
                Watch::Switch => {
                    if run_switch(&app, Mode::Game, true).await.is_ok() {
                        crate::desktop::notify(&app, "Game mode on", "Omnex freed the graphics card for your game.");
                    }
                }
                Watch::Return(m) => {
                    if run_switch(&app, m, true).await.is_ok() {
                        crate::desktop::notify(&app, &format!("{} mode on", m.label()), "The game closed, so Omnex gave the graphics card back.");
                    }
                }
            }
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuModeState {
    pub mode: Mode,
    pub auto_game: bool,
    pub screen: Screen,
    pub back_to: Option<Mode>,
    pub free_mb: Option<f64>,
    pub total_mb: Option<f64>,
    pub last: Option<Report>,
}

#[tauri::command]
pub async fn gpu_mode_get(app: AppHandle) -> AppResult<GpuModeState> {
    let card = crate::error::blocking(|| {
        let r = crate::gpu::read();
        Ok(r.main().and_then(|g| Some((g.used_mb?, g.total_mb?))))
    })
    .await?;
    let db = app.state::<Db>();
    Ok(GpuModeState {
        mode: current(&db),
        auto_game: auto_game(&db),
        screen: screen_seen(),
        back_to: held(&db).back_to,
        free_mb: card.map(|(u, t)| (t - u).max(0.0)),
        total_mb: card.map(|(_, t)| t),
        last: LAST.lock().ok().and_then(|l| l.clone()),
    })
}

#[tauri::command]
pub async fn gpu_mode_set(app: AppHandle, mode: String) -> AppResult<Report> {
    let to = Mode::parse(&mode).ok_or_else(|| err("Unknown mode. Choose Code, Images or Game."))?;
    run_switch(&app, to, false).await
}

#[tauri::command]
pub fn gpu_mode_auto_set(app: AppHandle, on: bool) -> AppResult<()> {
    let db = app.state::<Db>();
    db.setting_set(AUTO_SETTING, if on { "1" } else { "0" })?;
    db.audit("gpu.mode.auto", if on { "on" } else { "off" })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, extract::State, http::StatusCode, http::Uri};
    use serde_json::Value;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, AtomicU32};

    const ALWAYS: u32 = u32::MAX;

    /// One fake for both programs: Strata's /v1/unload, /v1/load and /health, ComfyUI's /queue and /free.
    #[derive(Clone, Default)]
    struct Fake {
        log: Arc<Mutex<Vec<String>>>,
        /// 409 answers left on /v1/unload and /v1/load (ALWAYS = never finishes).
        text_busy: Arc<AtomicU32>,
        /// The home AI has no /v1/unload or /v1/load (plain llama.cpp).
        no_unload: bool,
        /// Busy answers left on ComfyUI's /queue.
        comfy_busy: Arc<AtomicU32>,
    }

    fn still_busy(a: &AtomicU32) -> bool {
        let v = a.load(Ordering::SeqCst);
        if v != 0 && v != ALWAYS {
            a.store(v - 1, Ordering::SeqCst);
        }
        v != 0
    }

    async fn hit(State(f): State<Fake>, uri: Uri) -> (StatusCode, Json<Value>) {
        let p = uri.path().to_string();
        f.log.lock().unwrap().push(p.clone());
        match p.as_str() {
            "/v1/unload" | "/v1/load" if f.no_unload => (StatusCode::NOT_FOUND, Json(json!({}))),
            "/v1/unload" | "/v1/load" if still_busy(&f.text_busy) => (StatusCode::CONFLICT, Json(json!({"error": "still writing"}))),
            "/queue" if still_busy(&f.comfy_busy) => (StatusCode::OK, Json(json!({"queue_running": [[1, "job"]], "queue_pending": []}))),
            "/queue" => (StatusCode::OK, Json(json!({"queue_running": [], "queue_pending": []}))),
            _ => (StatusCode::OK, Json(json!({}))),
        }
    }

    async fn serve(f: Fake) -> String {
        let app = Router::new().fallback(hit).with_state(f);
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        base
    }

    /// An address where nothing answers: the program is missing.
    async fn missing() -> String {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        drop(l);
        base
    }

    #[derive(Default)]
    struct FakeSide {
        queues: AtomicBool,
        improve: AtomicBool,
        ours: Mutex<Option<String>>,
        calls: Mutex<Vec<String>>,
    }

    impl FakeSide {
        fn working() -> Self {
            let s = FakeSide::default();
            s.queues.store(true, Ordering::SeqCst);
            s.improve.store(true, Ordering::SeqCst);
            s
        }
        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
        fn on(&self) -> (bool, bool) {
            (self.queues.load(Ordering::SeqCst), self.improve.load(Ordering::SeqCst))
        }
    }

    impl Side for FakeSide {
        fn queues_on(&self) -> bool {
            self.queues.load(Ordering::SeqCst)
        }
        fn set_queues(&self, on: bool) -> AppResult<()> {
            self.queues.store(on, Ordering::SeqCst);
            self.calls.lock().unwrap().push(format!("queues {}", if on { "on" } else { "off" }));
            Ok(())
        }
        fn improve_on(&self) -> bool {
            self.improve.load(Ordering::SeqCst)
        }
        fn set_improve(&self, on: bool) -> AppResult<()> {
            self.improve.store(on, Ordering::SeqCst);
            self.calls.lock().unwrap().push(format!("improve {}", if on { "on" } else { "off" }));
            Ok(())
        }
        fn engine_ours(&self) -> Option<String> {
            self.ours.lock().unwrap().clone()
        }
        fn stop_engine(&self, kind: &str) -> AppResult<()> {
            *self.ours.lock().unwrap() = None;
            self.calls.lock().unwrap().push(format!("stop {kind}"));
            Ok(())
        }
        fn start_engine(&self, kind: String) -> BoxFuture<'_, AppResult<()>> {
            Box::pin(async move {
                self.calls.lock().unwrap().push(format!("start {kind}"));
                *self.ours.lock().unwrap() = Some(kind);
                Ok(())
            })
        }
        fn card(&self) -> Option<(f64, f64)> {
            Some((500.0, 8192.0))
        }
    }

    fn quick() -> Timing {
        // A closed port takes about 2 seconds to refuse on Windows, so one request may take 3.
        Timing { limit: Duration::from_secs(10), wait: Duration::from_millis(600), retry: Duration::from_millis(50), request: Duration::from_secs(3), settle: Duration::ZERO }
    }

    async fn go(db: &Db, text: Option<&str>, comfy: &str, side: &FakeSide, to: Mode, auto: bool) -> AppResult<Report> {
        let s = Switch { text: text.map(|t| (t.to_string(), None)), comfy: comfy.to_string(), side, timing: quick() };
        switch(db, &s, to, auto).await
    }

    fn take(f: &Fake) -> Vec<String> {
        std::mem::take(&mut *f.log.lock().unwrap())
    }

    fn says(r: &Report, tone: Tone, part: &str) -> bool {
        r.steps.iter().any(|s| s.tone == tone && s.text.contains(part))
    }

    #[test]
    fn modes_titles_and_settings() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(current(&db), Mode::Code, "Code until the owner picks another mode");
        for m in Mode::ALL {
            assert_eq!(Mode::parse(m.id()), Some(m));
        }
        assert_eq!(Mode::parse("turbo"), None);
        assert_eq!(title(Mode::Game), "Omnex · Game mode");
        assert_eq!(title(Mode::Code), "Omnex · Code mode");
        assert!(!auto_game(&db), "switching by itself is off until the owner turns it on");
        for key in [MODE_SETTING, AUTO_SETTING, HELD_SETTING] {
            assert!(key.starts_with("device."), "the card belongs to one computer, so the mode never syncs");
        }
    }

    #[tokio::test(flavor = "current_thread")]
    async fn every_switch_between_the_three_modes() {
        let f = Fake::default();
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        // Covers all six changes and each mode picked again.
        let path = [Mode::Code, Mode::Images, Mode::Game, Mode::Code, Mode::Game, Mode::Images, Mode::Code, Mode::Images, Mode::Images, Mode::Game, Mode::Game, Mode::Code];
        for to in path {
            let from = current(&db);
            let r = go(&db, Some(&b), &b, &side, to, false).await.unwrap_or_else(|e| panic!("{from:?} to {to:?}: {e}"));
            assert_eq!((r.from, r.mode, current(&db)), (from, to, to));
            assert!(r.ms < 60_000);
            let want: &[&str] = match to {
                Mode::Code => &["/queue", "/free", "/v1/load"],
                Mode::Images => &["/v1/unload", "/queue"],
                Mode::Game => &["/queue", "/v1/unload", "/free"],
            };
            assert_eq!(take(&f), want, "{from:?} to {to:?}");
            assert_eq!(side.on(), if to == Mode::Game { (false, false) } else { (true, true) }, "{from:?} to {to:?}: work pauses only in Game");
            if to == Mode::Game {
                assert_eq!((r.free_mb, r.total_mb), (Some(7692.0), Some(8192.0)), "Game shows the free memory from the card reader");
            } else {
                assert_eq!(r.free_mb, None);
            }
        }
        // Game was entered three times from another mode; each time the queue and Improve paused once and came back once.
        let calls = side.calls();
        assert_eq!(calls.iter().filter(|c| *c == "queues off").count(), 3);
        assert_eq!(calls.iter().filter(|c| *c == "queues on").count(), 3);
        assert_eq!(calls.iter().filter(|c| *c == "improve on").count(), 3);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_missing_home_ai_never_blocks_a_switch() {
        let f = Fake::default();
        let comfy = serve(f.clone()).await;
        let gone = missing().await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        let r = go(&db, Some(&gone), &comfy, &side, Mode::Images, false).await.unwrap();
        assert!(says(&r, Tone::Muted, "isn't running") && says(&r, Tone::Ok, "ComfyUI is ready"));
        let r = go(&db, Some(&gone), &comfy, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Ok, "ComfyUI freed") && r.free_mb.is_some());
        let r = go(&db, Some(&gone), &comfy, &side, Mode::Code, false).await.unwrap();
        assert!(says(&r, Tone::Warn, "Start it on AI & Setup"), "{:?}", r.steps);
        assert_eq!(current(&db), Mode::Code);
        // No home AI set up at all.
        let r = go(&db, None, &comfy, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Muted, "No home AI is set up"));
        assert_eq!(take(&f), ["/queue", "/queue", "/free", "/queue", "/free", "/queue", "/free"]);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_missing_comfyui_never_blocks_a_switch() {
        let f = Fake::default();
        let text = serve(f.clone()).await;
        let gone = missing().await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        let r = go(&db, Some(&text), &gone, &side, Mode::Images, false).await.unwrap();
        assert!(says(&r, Tone::Warn, "Open ComfyUI"), "Images says ComfyUI must be opened");
        let r = go(&db, Some(&text), &gone, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Muted, "ComfyUI isn't running") && says(&r, Tone::Ok, "unloaded"));
        let r = go(&db, Some(&text), &gone, &side, Mode::Code, false).await.unwrap();
        assert!(says(&r, Tone::Ok, "loaded its model"));
        assert_eq!(take(&f), ["/v1/unload", "/v1/unload", "/v1/load"]);
        assert_eq!(side.on(), (true, true));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_busy_home_ai_is_waited_for_then_unloads() {
        let f = Fake { text_busy: Arc::new(AtomicU32::new(3)), ..Fake::default() };
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        let r = go(&db, Some(&b), &b, &side, Mode::Images, false).await.unwrap();
        assert_eq!(r.mode, Mode::Images);
        assert_eq!(take(&f), ["/v1/unload", "/v1/unload", "/v1/unload", "/v1/unload", "/queue"], "three 409 answers, then it worked");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_home_ai_that_keeps_writing_keeps_the_old_mode() {
        let f = Fake { text_busy: Arc::new(AtomicU32::new(ALWAYS)), ..Fake::default() };
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        let started = Instant::now();
        let e = go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap_err().to_string();
        assert!(e.contains("still writing"), "{e}");
        assert!(started.elapsed() < Duration::from_secs(3), "it waits {:?}, then gives up", quick().wait);
        assert_eq!(current(&db), Mode::Code, "the old mode stays");
        assert_eq!(side.on(), (true, true), "what the switch paused is back on");
        assert_eq!(held(&db), Held::default());
        assert!(!take(&f).contains(&"/free".to_string()), "nothing was unloaded");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_busy_comfyui_is_waited_for_then_frees() {
        let f = Fake { comfy_busy: Arc::new(AtomicU32::new(2)), ..Fake::default() };
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        db.setting_set(MODE_SETTING, "images").unwrap();
        let side = FakeSide::working();
        let r = go(&db, Some(&b), &b, &side, Mode::Code, false).await.unwrap();
        assert_eq!(r.mode, Mode::Code);
        assert_eq!(take(&f), ["/queue", "/queue", "/queue", "/free", "/v1/load"]);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_picture_in_progress_is_never_cut_off() {
        let f = Fake { comfy_busy: Arc::new(AtomicU32::new(ALWAYS)), ..Fake::default() };
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        db.setting_set(MODE_SETTING, "images").unwrap();
        let side = FakeSide::working();
        let e = go(&db, Some(&b), &b, &side, Mode::Code, false).await.unwrap_err().to_string();
        assert!(e.contains("still making a picture"), "{e}");
        assert_eq!(current(&db), Mode::Images);
        let e = go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap_err().to_string();
        assert!(e.contains("still making a picture"), "{e}");
        assert_eq!(current(&db), Mode::Images);
        assert_eq!(side.on(), (true, true), "Game's pauses were undone");
        let log = take(&f);
        assert!(log.iter().all(|p| p == "/queue"), "only looked, never freed or unloaded: {log:?}");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn omnex_stops_only_the_engine_it_started() {
        let f = Fake { no_unload: true, ..Fake::default() };
        let b = serve(f.clone()).await;
        let db = Db::open_in_memory().unwrap();
        // The owner's own engine (LM Studio, a llama.cpp they started): left alone.
        let side = FakeSide::working();
        let r = go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Warn, "Omnex didn't start it, so it left it running"));
        assert!(!side.calls().iter().any(|c| c.starts_with("stop")));
        assert_eq!(held(&db).engine, None);
        // An engine Omnex started: stopped for Game, started again for Code.
        db.setting_set(MODE_SETTING, "code").unwrap();
        let side = FakeSide::working();
        *side.ours.lock().unwrap() = Some("llamacpp".into());
        go(&db, Some(&b), &b, &side, Mode::Images, false).await.unwrap();
        assert_eq!(held(&db).engine.as_deref(), Some("llamacpp"));
        let r = go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Muted, "The home AI is stopped"));
        take(&f);
        let r = go(&db, Some(&b), &b, &side, Mode::Code, false).await.unwrap();
        assert!(says(&r, Tone::Ok, "Started the home AI again"), "{:?}", r.steps);
        assert_eq!(side.calls().iter().filter(|c| c.starts_with("stop") || c.starts_with("start")).cloned().collect::<Vec<_>>(), ["stop llamacpp", "start llamacpp"]);
        assert_eq!(held(&db).engine, None);
        assert_eq!(take(&f), ["/queue", "/free", "/health"], "started, then waited for it to be ready");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn leaving_game_turns_on_only_what_game_paused() {
        let b = serve(Fake::default()).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::default();
        side.improve.store(true, Ordering::SeqCst); // the owner had paused the queue before the game
        let r = go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap();
        assert!(says(&r, Tone::Muted, "already paused"));
        assert_eq!(held(&db), Held { improve: true, ..Held::default() });
        go(&db, Some(&b), &b, &side, Mode::Code, false).await.unwrap();
        assert_eq!(side.on(), (false, true));
        assert_eq!(side.calls(), ["improve off", "improve on"]);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn game_by_itself_remembers_the_mode_to_go_back_to() {
        let b = serve(Fake::default()).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        db.setting_set(MODE_SETTING, "images").unwrap();
        go(&db, Some(&b), &b, &side, Mode::Game, true).await.unwrap();
        assert_eq!(held(&db).back_to, Some(Mode::Images));
        go(&db, Some(&b), &b, &side, Mode::Images, true).await.unwrap();
        assert_eq!(held(&db).back_to, None);
        go(&db, Some(&b), &b, &side, Mode::Game, false).await.unwrap();
        assert_eq!(held(&db).back_to, None, "a Game mode the owner chose stays until the owner leaves it");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn every_switch_ends_within_its_time_limit() {
        let d = Timing::default();
        assert!(d.limit < Duration::from_secs(60), "the owner's target: under 60 seconds");
        assert!(d.wait < d.limit && d.request < d.limit);
        let f = Fake { text_busy: Arc::new(AtomicU32::new(ALWAYS)), ..Fake::default() };
        let b = serve(f).await;
        let db = Db::open_in_memory().unwrap();
        let side = FakeSide::working();
        let s = Switch { text: Some((b.clone(), None)), comfy: b, side: &side, timing: Timing { limit: Duration::from_millis(300), wait: Duration::from_secs(30), ..quick() } };
        let started = Instant::now();
        assert!(switch(&db, &s, Mode::Images, false).await.is_err());
        assert!(started.elapsed() < Duration::from_secs(1), "the limit wins over a long wait: {:?}", started.elapsed());
    }

    #[test]
    fn screen_states_from_windows() {
        assert_eq!(screen_of(3), Screen::Game);
        assert_eq!(screen_of(2), Screen::Full);
        assert_eq!(serde_json::to_value(Screen::Full).unwrap(), json!("fullscreen"), "the window reads \"fullscreen\"");
        for s in [0, 1, 4, 5, 6, 7] {
            assert_eq!(screen_of(s), Screen::Normal);
        }
    }

    #[test]
    fn a_game_is_offered_once_and_game_mode_comes_on_by_itself_only_when_allowed() {
        let mut w = Watcher::default();
        assert_eq!(w.tick(Screen::Game, Mode::Code, false, None), Watch::Nothing, "one reading isn't enough");
        assert_eq!(w.tick(Screen::Game, Mode::Code, false, None), Watch::Offer);
        assert_eq!(w.tick(Screen::Game, Mode::Code, false, None), Watch::Nothing, "offered once per game");
        for _ in 0..3 {
            w.tick(Screen::Normal, Mode::Code, false, None);
        }
        w.tick(Screen::Full, Mode::Code, true, None);
        assert_eq!(w.tick(Screen::Full, Mode::Code, true, None), Watch::Offer, "a borderless game or a video is only offered");

        let mut w = Watcher::default();
        w.tick(Screen::Game, Mode::Images, true, None);
        assert_eq!(w.tick(Screen::Game, Mode::Images, true, None), Watch::Switch, "the owner turned it on");
        assert_eq!(w.tick(Screen::Game, Mode::Game, true, Some(Mode::Images)), Watch::Nothing);
        assert_eq!(w.tick(Screen::Normal, Mode::Game, true, Some(Mode::Images)), Watch::Nothing, "a quick Alt+Tab doesn't end Game");
        w.tick(Screen::Normal, Mode::Game, true, Some(Mode::Images));
        assert_eq!(w.tick(Screen::Normal, Mode::Game, true, Some(Mode::Images)), Watch::Return(Mode::Images));
        assert_eq!(w.tick(Screen::Normal, Mode::Game, true, None), Watch::Nothing, "a Game mode the owner chose stays");
    }
}
