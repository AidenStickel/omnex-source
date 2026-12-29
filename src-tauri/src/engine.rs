//! 5.13 (N175): the home engine manager. Omnex starts, stops and watches the home AI
//! (Strata, llama.cpp, Ollama, LM Studio), so the owner never opens a command window.
//!
//! Rules: a program starts from an argument list (never one joined command line) with no
//! console window; llama.cpp and Strata listen on 127.0.0.1 only; Omnex never stops an
//! engine it didn't start; Omnex stops its own engines when it quits. Ollama and LM Studio
//! start and stop through `local_server.rs`, which already follows the same rules.
//! Engine records are saved per computer (`device.engines`), because program paths differ.

use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};

const SETTING: &str = "device.engines";
const LOG_LINES: usize = 200;
const FAIL_LINES: usize = 40;
const READINGS: usize = 60;

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash, Default)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Strata,
    #[default]
    Llamacpp,
    Ollama,
    Lmstudio,
}

impl Kind {
    pub const ALL: [Kind; 4] = [Kind::Strata, Kind::Llamacpp, Kind::Ollama, Kind::Lmstudio];
    fn parse(s: &str) -> AppResult<Kind> {
        Kind::ALL.into_iter().find(|k| k.id() == s).ok_or_else(|| err("Unknown engine."))
    }
    pub fn id(self) -> &'static str {
        match self {
            Kind::Strata => "strata",
            Kind::Llamacpp => "llamacpp",
            Kind::Ollama => "ollama",
            Kind::Lmstudio => "lmstudio",
        }
    }
    pub fn default_port(self) -> u16 {
        match self {
            Kind::Strata | Kind::Llamacpp => 8080,
            Kind::Ollama => 11434,
            Kind::Lmstudio => 1234,
        }
    }
    /// The provider (Connections row) that talks to this engine.
    fn provider(self) -> &'static str {
        match self {
            Kind::Strata | Kind::Llamacpp => "llamacpp",
            Kind::Ollama => "ollama",
            Kind::Lmstudio => "lmstudio",
        }
    }
    /// Engines whose process this module runs. Ollama and LM Studio go through local_server.rs.
    fn runs_here(self) -> bool {
        matches!(self, Kind::Strata | Kind::Llamacpp)
    }
    /// Program file names, without `.exe`. Strata's file name is an assumption: the owner can pick the file.
    fn program_names(self) -> &'static [&'static str] {
        match self {
            Kind::Strata => &["strata-server", "strata"],
            Kind::Llamacpp => &["llama-server"],
            Kind::Ollama => &["ollama"],
            Kind::Lmstudio => &["lms"],
        }
    }
}

/// One home engine on this computer.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Engine {
    pub kind: Kind,
    /// Full path of the program file.
    pub program: String,
    /// Model file (llama.cpp, Strata) or model name.
    pub model: String,
    pub port: u16,
    pub context: u32,
    /// Arguments, one item each. Empty = the defaults. `{model}`, `{port}` and `{context}` fill in.
    pub args: Vec<String>,
    /// "Start with Omnex". Off by default.
    pub autostart: bool,
    /// The copy of Omnex the switch was turned on in: "" for the normal copy, else the test copy's
    /// OMNEX_DATA_DIR. A record copied into a test copy therefore never starts there by itself.
    pub autostart_copy: String,
}

/// Which copy of Omnex is running: "" for the normal copy, else the test copy's data folder.
pub fn this_copy() -> String {
    std::env::var(crate::versions::DATA_ENV).unwrap_or_default()
}

/// Whether an engine starts by itself when this copy of Omnex starts.
pub fn starts_with_omnex(e: &Engine, copy: &str) -> bool {
    e.autostart && e.autostart_copy == copy
}

/// The default arguments: listen on this computer only, on the chosen port, with the model and context.
pub fn default_args(kind: Kind) -> Vec<String> {
    let base = ["--host", "127.0.0.1", "--port", "{port}", "-m", "{model}", "-c", "{context}"];
    match kind {
        // llama.cpp serves /metrics only with --metrics. Strata's flags aren't known, so it gets the base list.
        Kind::Llamacpp => base.iter().chain(&["--metrics"]).map(|s| s.to_string()).collect(),
        Kind::Strata => base.iter().map(|s| s.to_string()).collect(),
        Kind::Ollama | Kind::Lmstudio => Vec::new(),
    }
}

fn loopback_host(h: &str) -> bool {
    matches!(h.trim_matches(['[', ']']), "127.0.0.1" | "localhost" | "::1")
}

/// The argument list Omnex passes to the program: placeholders filled in, then checked so the
/// engine listens on 127.0.0.1 and on the port Omnex watches. Missing flags are added at the end.
pub fn launch_args(e: &Engine) -> AppResult<Vec<String>> {
    let source = if e.args.is_empty() { default_args(e.kind) } else { e.args.clone() };
    let mut out: Vec<String> = source
        .iter()
        .map(|a| a.replace("{model}", &e.model).replace("{port}", &e.port.to_string()).replace("{context}", &e.context.to_string()))
        .collect();
    if out.iter().any(|a| a.is_empty()) {
        return Err(err("An argument is empty. Choose a model file first, or fix the arguments."));
    }
    let (mut host, mut port) = (false, false);
    for (i, a) in out.iter().enumerate() {
        let (flag, value) = match a.split_once('=') {
            Some((f, v)) if f.starts_with("--") => (f, Some(v)),
            _ => (a.as_str(), out.get(i + 1).map(String::as_str)),
        };
        match flag {
            "--host" => {
                host = true;
                if !value.is_some_and(loopback_host) {
                    return Err(err("The engine must listen on 127.0.0.1 only. Fix --host in the arguments."));
                }
            }
            "--port" => {
                port = true;
                if value.and_then(|v| v.parse::<u16>().ok()) != Some(e.port) {
                    return Err(err("--port in the arguments must match the port box."));
                }
            }
            _ => {}
        }
    }
    if !host {
        out.extend(["--host".into(), "127.0.0.1".into()]);
    }
    if !port {
        out.extend(["--port".into(), e.port.to_string()]);
    }
    Ok(out)
}

fn validate(e: &Engine) -> AppResult<()> {
    if e.port == 0 {
        return Err(err("Choose a port from 1 to 65535."));
    }
    if e.context > 4_194_304 {
        return Err(err("Context is too large."));
    }
    if e.program.len() > 1024 || e.model.len() > 2048 || e.program.chars().chain(e.model.chars()).any(char::is_control) {
        return Err(err("The program or model path is not valid."));
    }
    if !e.program.is_empty() && !Path::new(&e.program).is_absolute() {
        return Err(err("Choose the program with its full path."));
    }
    if e.args.len() > 64 || e.args.iter().any(|a| a.len() > 4096 || a.chars().any(char::is_control)) {
        return Err(err("Use at most 64 arguments, one per line."));
    }
    Ok(())
}

// ---------- saved records ----------

pub fn load(db: &Db) -> Vec<Engine> {
    db.setting_get(SETTING).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

/// Saves one engine; one record per kind.
pub fn save(db: &Db, mut e: Engine) -> AppResult<Vec<Engine>> {
    validate(&e)?;
    e.autostart_copy = if e.autostart { this_copy() } else { String::new() };
    let mut all = load(db);
    match all.iter_mut().find(|x| x.kind == e.kind) {
        Some(x) => *x = e,
        None => all.push(e),
    }
    db.setting_set(SETTING, &serde_json::to_string(&all).map_err(|_| err("Could not save the engine."))?)?;
    Ok(all)
}

// ---------- finding engines ----------

/// Program files in `dirs`, in folder order, with their kind.
pub fn find_programs(dirs: &[PathBuf]) -> Vec<(Kind, PathBuf)> {
    let ext = if cfg!(windows) { ".exe" } else { "" };
    let mut out: Vec<(Kind, PathBuf)> = Vec::new();
    for dir in dirs {
        for kind in Kind::ALL {
            for name in kind.program_names() {
                let p = dir.join(format!("{name}{ext}"));
                if p.is_file() && !out.iter().any(|(_, q)| q == &p) {
                    out.push((kind, p));
                }
            }
        }
    }
    out
}

/// PATH plus the usual install folders.
fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).filter(|p| p.is_absolute()).collect())
        .unwrap_or_default();
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        dirs.push(local.join("Microsoft/WinGet/Links"));
        let programs = local.join("Programs");
        // One level down only: Programs\Ollama, Programs\llama.cpp, Programs\Strata and their bin folders.
        if let Ok(read) = std::fs::read_dir(&programs) {
            for entry in read.flatten().take(200) {
                let p = entry.path();
                if p.is_dir() {
                    dirs.push(p.join("bin"));
                    dirs.push(p);
                }
            }
        }
    }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from) {
        for sub in [".lmstudio/bin", ".local/bin", "llama.cpp/build/bin", "llama.cpp", "strata", "Strata"] {
            dirs.push(home.join(sub));
        }
    }
    if cfg!(target_os = "macos") {
        dirs.extend([PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin"), PathBuf::from("/Applications/Ollama.app/Contents/Resources")]);
    }
    dirs
}

/// What answers on a port.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Probe {
    /// Nothing answers.
    None,
    /// A server answers but isn't ready (llama.cpp sends 503 while it loads the model).
    Loading,
    Ready,
}

pub async fn probe(client: &reqwest::Client, port: u16) -> Probe {
    let base = format!("http://127.0.0.1:{port}");
    match client.get(format!("{base}/health")).send().await {
        Err(_) => return Probe::None,
        Ok(r) if r.status().is_success() => return Probe::Ready,
        Ok(r) if r.status().as_u16() == 503 => return Probe::Loading,
        Ok(_) => {}
    }
    // No /health (LM Studio, Ollama): any answer on the model list or Ollama's version page counts.
    for path in ["/v1/models", "/api/version"] {
        if client.get(format!("{base}{path}")).send().await.is_ok_and(|r| r.status().is_success()) {
            return Probe::Ready;
        }
    }
    Probe::Loading
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub kind: Kind,
    pub program: Option<String>,
    pub port: Option<u16>,
    pub running: bool,
    /// Omnex started it (only then can Omnex stop it).
    pub ours: bool,
    pub detail: String,
}

// ---------- readings ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub at: i64,
    pub tokens_per_second: Option<f64>,
    pub memory_bytes: Option<u64>,
}

/// Speed (tokens/s while writing) and process memory from Prometheus text (llama.cpp's /metrics).
pub fn parse_metrics(text: &str) -> (Option<f64>, Option<u64>) {
    let (mut speed, mut memory) = (None, None);
    for line in text.lines().map(str::trim).filter(|l| !l.starts_with('#')) {
        let Some((name, value)) = line.rsplit_once(char::is_whitespace) else { continue };
        let name = name.split('{').next().unwrap_or(name).trim();
        let Ok(value) = value.parse::<f64>() else { continue };
        if !value.is_finite() || value < 0.0 {
            continue;
        }
        if name.ends_with("predicted_tokens_seconds") {
            speed = Some(value);
        } else if name == "process_resident_memory_bytes" {
            memory = Some(value as u64);
        }
    }
    (speed, memory)
}

fn process_memory(pid: u32) -> Option<u64> {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let pid = Pid::from_u32(pid);
    let mut sys = System::new().ok()?;
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, ProcessRefreshKind::nothing().with_memory());
    sys.process(pid).map(|p| p.memory()).filter(|&b| b > 0)
}

async fn reading(client: &reqwest::Client, port: u16, pid: Option<u32>) -> Reading {
    let text = match client.get(format!("http://127.0.0.1:{port}/metrics")).send().await {
        Ok(r) if r.status().is_success() => r.text().await.unwrap_or_default(),
        _ => String::new(),
    };
    let (speed, reported) = parse_metrics(&text);
    Reading { at: chrono::Utc::now().timestamp(), tokens_per_second: speed, memory_bytes: pid.and_then(process_memory).or(reported) }
}

// ---------- processes ----------

pub type Log = Arc<Mutex<VecDeque<String>>>;

fn push_log(log: &Log, line: String) {
    if let Ok(mut l) = log.lock() {
        if l.len() >= LOG_LINES {
            l.pop_front();
        }
        l.push_back(line);
    }
}

fn tail(log: &Log, n: usize) -> Vec<String> {
    log.lock().map(|l| l.iter().skip(l.len().saturating_sub(n)).cloned().collect()).unwrap_or_default()
}

/// A running engine program.
pub trait Proc: Send {
    /// Some(reason) once the program has ended.
    fn exited(&mut self) -> Option<String>;
    fn kill(&mut self);
    fn pid(&self) -> Option<u32>;
}

/// Starts engine programs. Tests use a fake.
pub trait Launcher: Send + Sync {
    fn spawn(&self, program: &Path, args: &[String], log: Log) -> std::io::Result<Box<dyn Proc>>;
}

/// Starts a real program: argument list, no shell, no console window, output kept in the log.
pub struct RealLauncher;

impl Launcher for RealLauncher {
    fn spawn(&self, program: &Path, args: &[String], log: Log) -> std::io::Result<Box<dyn Proc>> {
        use std::io::BufRead;
        use std::process::{Command, Stdio};
        let mut c = Command::new(program);
        c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        if let Some(dir) = program.parent().filter(|d| d.is_dir()) {
            c.current_dir(dir); // llama.cpp builds keep their libraries beside the program
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = c.spawn()?;
        let readers: Vec<Box<dyn std::io::Read + Send>> = [
            child.stdout.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>),
            child.stderr.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>),
        ]
        .into_iter()
        .flatten()
        .collect();
        for stream in readers {
            let log = log.clone();
            std::thread::spawn(move || {
                let mut r = std::io::BufReader::new(stream);
                let mut buf = Vec::new();
                while r.read_until(b'\n', &mut buf).is_ok_and(|n| n > 0) {
                    let line = String::from_utf8_lossy(&buf).trim_end().chars().take(2000).collect::<String>();
                    push_log(&log, line);
                    buf.clear();
                }
            });
        }
        Ok(Box::new(RealProc(child)))
    }
}

struct RealProc(std::process::Child);

impl Proc for RealProc {
    fn exited(&mut self) -> Option<String> {
        match self.0.try_wait() {
            Ok(Some(s)) => Some(s.code().map_or_else(|| "ended".to_string(), |c| format!("exit code {c}"))),
            Ok(None) => None,
            Err(e) => Some(e.to_string()),
        }
    }
    fn kill(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
    fn pid(&self) -> Option<u32> {
        Some(self.0.id())
    }
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    Stopped,
    Starting,
    Loading,
    Ready,
    Failed,
    /// Running, started outside Omnex.
    External,
}

#[derive(Clone, Copy, Debug)]
pub struct Timing {
    pub poll: Duration,
    pub ready_timeout: Duration,
    pub crash_window: Duration,
    pub max_restarts: usize,
}

impl Default for Timing {
    fn default() -> Self {
        Timing { poll: Duration::from_secs(1), ready_timeout: Duration::from_secs(300), crash_window: Duration::from_secs(600), max_restarts: 3 }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub kind: Kind,
    pub stage: Stage,
    pub detail: String,
    pub ours: bool,
    pub port: u16,
    pub model: String,
    pub context: u32,
    /// Automatic restarts in the last 10 minutes.
    pub restarts: usize,
    pub speed: Option<f64>,
    pub memory: Option<u64>,
    pub readings: Vec<Reading>,
    /// The last 40 log lines when the engine failed.
    pub fail_log: Vec<String>,
    pub uptime: Option<u64>,
}

struct State {
    stage: Stage,
    detail: String,
    proc: Option<Box<dyn Proc>>,
    /// Stop was asked for: an exit is then not a crash.
    stop: bool,
    restarts: VecDeque<Instant>,
    readings: VecDeque<Reading>,
    fail_log: Vec<String>,
    started: Instant,
}

/// One start of one engine by Omnex, with its watcher.
struct Run {
    engine: Engine,
    log: Log,
    state: Mutex<State>,
}

impl Run {
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }
    fn active(&self) -> bool {
        matches!(self.lock().stage, Stage::Starting | Stage::Loading | Stage::Ready)
    }
    /// Sets the stage unless a stop came first.
    fn set(&self, stage: Stage, detail: &str) {
        let mut s = self.lock();
        if !s.stop && (s.stage != stage || s.detail != detail) {
            s.stage = stage;
            s.detail = detail.into();
        }
    }
    fn fail(&self, s: &mut State, detail: String) {
        if let Some(mut p) = s.proc.take() {
            p.kill();
        }
        s.stage = Stage::Failed;
        s.detail = detail;
        s.fail_log = tail(&self.log, FAIL_LINES);
    }
}

enum Outcome {
    Stopped,
    Crashed(String),
    TimedOut,
}

fn minutes(d: Duration) -> String {
    let m = d.as_secs() / 60;
    if m >= 1 { format!("{m} minute{}", if m == 1 { "" } else { "s" }) } else { format!("{} seconds", d.as_secs_f32().max(0.1)) }
}

pub struct Manager {
    launcher: Arc<dyn Launcher>,
    timing: Timing,
    client: reqwest::Client,
    runs: Mutex<HashMap<Kind, Arc<Run>>>,
}

impl Manager {
    pub fn new(launcher: Arc<dyn Launcher>, timing: Timing) -> Self {
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .pool_max_idle_per_host(0)
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap_or_default();
        Manager { launcher, timing, client, runs: Mutex::new(HashMap::new()) }
    }

    fn run(&self, kind: Kind) -> Option<Arc<Run>> {
        self.runs.lock().ok()?.get(&kind).cloned()
    }

    /// Omnex started this engine and it is still running.
    pub fn ours(&self, kind: Kind) -> bool {
        self.run(kind).is_some_and(|r| r.active())
    }

    /// Starts a llama.cpp or Strata engine and watches it. Refuses a port another program uses.
    pub async fn start(&self, e: Engine) -> AppResult<()> {
        if !e.kind.runs_here() {
            return Err(err("Ollama and LM Studio start through their own controls."));
        }
        validate(&e)?;
        let program = PathBuf::from(&e.program);
        if e.program.is_empty() {
            return Err(err("Choose the engine program first."));
        }
        if !program.is_file() {
            return Err(err("The engine program wasn't found. Choose it again."));
        }
        let args = launch_args(&e)?;
        if self.ours(e.kind) {
            return Err(err("This engine is already running."));
        }
        if Kind::ALL.iter().any(|&k| self.run(k).is_some_and(|r| r.active() && r.engine.port == e.port)) {
            return Err(err(format!("Another Omnex engine already uses port {}.", e.port)));
        }
        if tokio::time::timeout(Duration::from_secs(1), tokio::net::TcpStream::connect(("127.0.0.1", e.port))).await.is_ok_and(|r| r.is_ok()) {
            return Err(err(format!(
                "Port {} is already in use by another program. Omnex didn't start it, so it leaves it alone. Use that engine as it is, or pick another port.",
                e.port
            )));
        }
        let log: Log = Arc::new(Mutex::new(VecDeque::new()));
        let proc = self.launcher.spawn(&program, &args, log.clone()).map_err(|x| err(format!("The engine program couldn't start: {x}")))?;
        let run = Arc::new(Run {
            engine: e.clone(),
            log,
            state: Mutex::new(State {
                stage: Stage::Starting,
                detail: "Starting the engine".into(),
                proc: Some(proc),
                stop: false,
                restarts: VecDeque::new(),
                readings: VecDeque::new(),
                fail_log: Vec::new(),
                started: Instant::now(),
            }),
        });
        self.runs.lock().map_err(|_| err("Engine manager unavailable."))?.insert(e.kind, run.clone());
        tokio::spawn(supervise(run, self.launcher.clone(), self.client.clone(), self.timing, program, args));
        Ok(())
    }

    /// Stops an engine Omnex started. Never stops one it didn't start.
    pub fn stop(&self, kind: Kind) -> AppResult<()> {
        let run = self.run(kind).filter(|r| r.active()).ok_or_else(|| err("Omnex didn't start this engine, so it won't stop it."))?;
        let mut s = run.lock();
        s.stop = true;
        if let Some(mut p) = s.proc.take() {
            p.kill();
        }
        s.stage = Stage::Stopped;
        s.detail = "Stopped".into();
        drop(s);
        push_log(&run.log, "[Omnex] Stopped.".into());
        Ok(())
    }

    /// Stops the engine if Omnex started it, then starts it with `e`. Restart counts start over.
    pub async fn restart(&self, e: Engine) -> AppResult<()> {
        if self.ours(e.kind) {
            self.stop(e.kind)?;
        }
        self.start(e).await
    }

    pub fn status(&self, kind: Kind) -> Option<Status> {
        let run = self.run(kind)?;
        let mut s = run.lock();
        let window = self.timing.crash_window;
        while s.restarts.front().is_some_and(|t| t.elapsed() > window) {
            s.restarts.pop_front();
        }
        let last = s.readings.back().cloned();
        let active = matches!(s.stage, Stage::Starting | Stage::Loading | Stage::Ready);
        Some(Status {
            kind,
            stage: s.stage,
            detail: s.detail.clone(),
            ours: active,
            port: run.engine.port,
            model: run.engine.model.clone(),
            context: run.engine.context,
            restarts: s.restarts.len(),
            speed: last.as_ref().and_then(|r| r.tokens_per_second),
            memory: last.as_ref().and_then(|r| r.memory_bytes),
            readings: s.readings.iter().cloned().collect(),
            fail_log: s.fail_log.clone(),
            uptime: active.then(|| s.started.elapsed().as_secs()),
        })
    }

    pub fn logs(&self, kind: Kind) -> Vec<String> {
        self.run(kind).map(|r| tail(&r.log, LOG_LINES)).unwrap_or_default()
    }

    /// "Start with Omnex": starts each llama.cpp or Strata engine switched on in this copy, through
    /// the normal start (so a busy port is refused). Returns what happened to each one tried.
    pub async fn autostart(&self, engines: &[Engine], copy: &str) -> Vec<(Kind, Result<(), String>)> {
        let mut out = Vec::new();
        for e in engines.iter().filter(|e| e.kind.runs_here() && starts_with_omnex(e, copy)) {
            if self.ours(e.kind) {
                continue; // already started: once per launch
            }
            out.push((e.kind, self.start(e.clone()).await.map_err(|x| x.to_string())));
        }
        out
    }

    /// Stops every engine Omnex started. Returns how many.
    pub fn shutdown(&self) -> usize {
        let runs: Vec<Arc<Run>> = self.runs.lock().map(|r| r.values().cloned().collect()).unwrap_or_default();
        let mut stopped = 0;
        for run in runs {
            let mut s = run.lock();
            s.stop = true;
            if let Some(mut p) = s.proc.take() {
                p.kill();
                stopped += 1;
            }
            if matches!(s.stage, Stage::Starting | Stage::Loading | Stage::Ready) {
                s.stage = Stage::Stopped;
                s.detail = "Stopped".into();
            }
        }
        stopped
    }
}

/// Watches one start: health every poll, metrics once ready, restarts after a crash (at most
/// `max_restarts` in `crash_window`), gives up after `ready_timeout` without a ready answer.
async fn supervise(run: Arc<Run>, launcher: Arc<dyn Launcher>, client: reqwest::Client, timing: Timing, program: PathBuf, args: Vec<String>) {
    loop {
        match watch(&run, &client, &timing).await {
            Outcome::Stopped => return,
            Outcome::TimedOut => {
                let mut s = run.lock();
                if s.stop {
                    return;
                }
                push_log(&run.log, format!("[Omnex] No ready answer after {}. Stopped the engine.", minutes(timing.ready_timeout)));
                run.fail(&mut s, format!("The engine didn't become ready in {}. Omnex stopped it. Check the model file and the arguments.", minutes(timing.ready_timeout)));
                return;
            }
            Outcome::Crashed(why) => {
                let mut s = run.lock();
                if s.stop {
                    return;
                }
                s.proc = None;
                while s.restarts.front().is_some_and(|t| t.elapsed() > timing.crash_window) {
                    s.restarts.pop_front();
                }
                push_log(&run.log, format!("[Omnex] The engine stopped by itself ({why})."));
                if s.restarts.len() >= timing.max_restarts {
                    let detail = format!(
                        "The engine stopped {} times in {}. Omnex stopped restarting it. Read the last {FAIL_LINES} log lines below.",
                        timing.max_restarts + 1,
                        minutes(timing.crash_window)
                    );
                    run.fail(&mut s, detail);
                    return;
                }
                s.restarts.push_back(Instant::now());
                push_log(&run.log, format!("[Omnex] Restart {} of {}.", s.restarts.len(), timing.max_restarts));
                match launcher.spawn(&program, &args, run.log.clone()) {
                    Ok(p) => {
                        s.proc = Some(p);
                        s.stage = Stage::Starting;
                        s.detail = "Restarting after a crash".into();
                        s.started = Instant::now();
                    }
                    Err(x) => {
                        run.fail(&mut s, format!("The engine program couldn't restart: {x}"));
                        return;
                    }
                }
            }
        }
    }
}

async fn watch(run: &Run, client: &reqwest::Client, timing: &Timing) -> Outcome {
    let started = Instant::now();
    let port = run.engine.port;
    let mut ready = false;
    loop {
        let pid = {
            let mut s = run.lock();
            if s.stop {
                return Outcome::Stopped;
            }
            let Some(p) = s.proc.as_mut() else { return Outcome::Stopped };
            if let Some(why) = p.exited() {
                return Outcome::Crashed(why);
            }
            p.pid()
        };
        match probe(client, port).await {
            Probe::Ready => {
                if !ready {
                    ready = true;
                    run.set(Stage::Ready, "Ready");
                }
                let r = reading(client, port, pid).await;
                let mut s = run.lock();
                if s.readings.len() >= READINGS {
                    s.readings.pop_front();
                }
                s.readings.push_back(r);
            }
            Probe::Loading if !ready => run.set(Stage::Loading, "Loading the model"),
            Probe::None if !ready => run.set(Stage::Starting, "Starting the engine"),
            _ => {}
        }
        if !ready && started.elapsed() >= timing.ready_timeout {
            return Outcome::TimedOut;
        }
        tokio::time::sleep(timing.poll).await;
    }
}

static MANAGER: LazyLock<Manager> = LazyLock::new(|| Manager::new(Arc::new(RealLauncher), Timing::default()));

/// Called when Omnex quits: stops the engines Omnex started (never others).
pub fn shutdown() -> usize {
    MANAGER.shutdown()
}

/// N176: the llama.cpp or Strata engine Omnex started on `port`, if one is running.
pub fn ours_on(port: u16) -> Option<Kind> {
    Kind::ALL.into_iter().find(|&k| k.runs_here() && MANAGER.ours(k) && MANAGER.run(k).is_some_and(|r| r.engine.port == port))
}

/// N176: stops an engine Omnex started (Game mode frees the card). Refuses any other engine.
pub fn stop_ours(kind: Kind) -> AppResult<()> {
    MANAGER.stop(kind)?;
    clear_note(kind);
    Ok(())
}

/// N176: starts a saved engine again after a mode switch stopped it.
pub async fn start_saved(db: &Db, kind: Kind) -> AppResult<()> {
    enabled(kind)?;
    let e = saved(db, kind)?;
    clear_note(kind);
    MANAGER.start(e).await
}

/// N197: engine programs on disk, in the folders the finder searches.
pub fn programs_on_disk() -> Vec<(Kind, PathBuf)> {
    find_programs(&search_dirs())
}

/// N197: an engine's stage, whether Omnex started it and runs it now, and its detail line.
pub fn stage_of(kind: Kind) -> Option<(Stage, bool, String)> {
    MANAGER.status(kind).map(|s| (s.stage, s.ours, s.detail))
}

/// N197: the last `n` lines of an engine's log.
pub fn recent_log(kind: Kind, n: usize) -> Vec<String> {
    let lines = MANAGER.logs(kind);
    lines[lines.len().saturating_sub(n)..].to_vec()
}

/// N176: parses an engine id ("strata", "llamacpp", ...).
pub fn kind_of(id: &str) -> Option<Kind> {
    Kind::parse(id).ok()
}

// ---------- commands ----------

use tauri::{AppHandle, Manager as _, State as TauriState};

fn enabled(kind: Kind) -> AppResult<()> {
    if crate::providers::enabled(kind.provider()) { Ok(()) } else { Err(err("This engine is switched off in Omnex.")) }
}

fn saved(db: &Db, kind: Kind) -> AppResult<Engine> {
    load(db).into_iter().find(|e| e.kind == kind).ok_or_else(|| err("Set up this engine first: choose the program and the model."))
}

/// The port Ollama or LM Studio uses: their Connections endpoint (local_server.rs starts them there).
fn connection_port(db: &Db, kind: Kind) -> u16 {
    crate::local_center::base(db, kind.provider())
        .ok()
        .and_then(|b| reqwest::Url::parse(&b).ok())
        .and_then(|u| u.port_or_known_default())
        .unwrap_or(kind.default_port())
}

fn local_managed(kind: Kind) -> bool {
    crate::local_server::local_server_status(kind.provider().into()).ok().and_then(|v| v["managed"].as_bool()).unwrap_or(false)
}

/// At launch: starts the engines switched to "Start with Omnex" in this copy, a few seconds after
/// Omnex opens. Every start goes through the normal path, so a busy port is left alone. Each result
/// goes to the audit log and shows on the card.
pub fn start_with_omnex(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let copy = this_copy();
        // N176: Game mode keeps the card free, so nothing starts by itself until the owner leaves it.
        if crate::modes::current(&app.state::<Db>()) == crate::modes::Mode::Game {
            let _ = app.state::<Db>().audit("engine.autostart", "Skipped: the graphics card is in Game mode.");
            return;
        }
        let engines: Vec<Engine> = load(&app.state::<Db>()).into_iter().filter(|e| starts_with_omnex(e, &copy) && enabled(e.kind).is_ok()).collect();
        let mut report = MANAGER.autostart(&engines, &copy).await;
        for e in engines.iter().filter(|e| !e.kind.runs_here()) {
            let r = if probe(&MANAGER.client, connection_port(&app.state::<Db>(), e.kind)).await != Probe::None {
                Err("Already running. Omnex didn't start it, so it leaves it alone.".to_string())
            } else {
                crate::local_server::local_server_control(app.clone(), e.kind.provider().into(), "start".into()).await.map_err(|x| x.to_string())
            };
            report.push((e.kind, r));
        }
        for (kind, r) in report {
            let note = match &r {
                Ok(()) => "Started with Omnex.".to_string(),
                Err(x) => format!("Didn't start with Omnex: {x}"),
            };
            let _ = app.state::<Db>().audit("engine.autostart", &format!("{}: {note}", kind.id()));
            if let Ok(mut n) = NOTES.lock() {
                n.insert(kind, note);
            }
        }
    });
}

/// What "Start with Omnex" did at launch, per engine (shown on the card until the next start or stop).
static NOTES: LazyLock<Mutex<HashMap<Kind, String>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn clear_note(kind: Kind) {
    if let Ok(mut n) = NOTES.lock() {
        n.remove(&kind);
    }
}

/// Saved engines. The switch shows on only in the copy of Omnex it was turned on in.
#[tauri::command]
pub fn engine_list(db: TauriState<'_, Db>) -> Vec<Engine> {
    let copy = this_copy();
    load(&db).into_iter().map(|e| Engine { autostart: starts_with_omnex(&e, &copy), ..e }).collect()
}

#[tauri::command]
pub fn engine_save(db: TauriState<'_, Db>, engine: Engine) -> AppResult<Vec<Engine>> {
    save(&db, engine)
}

/// Engines answering on the usual ports first (8080, 1234, 11434), then programs on disk.
#[tauri::command]
pub async fn engine_find() -> AppResult<Vec<Found>> {
    let mut out = Vec::new();
    for kind in [Kind::Llamacpp, Kind::Lmstudio, Kind::Ollama] {
        let port = kind.default_port();
        let p = probe(&MANAGER.client, port).await;
        if p == Probe::None {
            continue;
        }
        let ours = if kind.runs_here() { Kind::ALL.iter().any(|&k| k.runs_here() && MANAGER.ours(k) && MANAGER.run(k).is_some_and(|r| r.engine.port == port)) } else { local_managed(kind) };
        let label = if kind == Kind::Llamacpp { "llama.cpp or Strata" } else if kind == Kind::Lmstudio { "LM Studio" } else { "Ollama" };
        let state = if p == Probe::Ready { "ready" } else { "loading" };
        let owner = if ours { "Omnex started it" } else { "Omnex didn't start it, so it won't stop it" };
        out.push(Found { kind, program: None, port: Some(port), running: true, ours, detail: format!("{label} answers on port {port} ({state}). {owner}.") });
    }
    let programs = crate::error::blocking(|| Ok(find_programs(&search_dirs()))).await?;
    for (kind, path) in programs {
        out.push(Found { kind, program: Some(path.display().to_string()), port: None, running: false, ours: false, detail: format!("Program found: {}", path.display()) });
    }
    Ok(out)
}

/// Lets the owner choose the program or the model file.
#[tauri::command]
pub async fn engine_pick(app: AppHandle, what: String) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let d = app.dialog().file();
        let d = if what == "model" {
            d.set_title("Choose the model file").add_filter("Model", &["gguf", "bin"]).add_filter("All files", &["*"])
        } else if cfg!(windows) {
            d.set_title("Choose the engine program").add_filter("Program", &["exe"])
        } else {
            d.set_title("Choose the engine program")
        };
        d.blocking_pick_file().and_then(|f| f.into_path().ok())
    })
    .await
    .map_err(|e| err(e.to_string()))?;
    Ok(picked.map(|p| p.display().to_string()))
}

#[tauri::command]
pub async fn engine_start(app: AppHandle, kind: String) -> AppResult<()> {
    let kind = Kind::parse(&kind)?;
    enabled(kind)?;
    if !kind.runs_here() {
        return crate::local_server::local_server_control(app, kind.provider().into(), "start".into()).await;
    }
    clear_note(kind);
    let e = saved(&app.state::<Db>(), kind)?;
    MANAGER.start(e).await?;
    let _ = app.state::<Db>().audit("engine.start", kind.id());
    Ok(())
}

#[tauri::command]
pub async fn engine_stop(app: AppHandle, kind: String) -> AppResult<()> {
    let kind = Kind::parse(&kind)?;
    if !kind.runs_here() {
        // local_server.rs refuses a server this session didn't start.
        return crate::local_server::local_server_control(app, kind.provider().into(), "stop".into()).await;
    }
    MANAGER.stop(kind)?;
    clear_note(kind);
    let _ = app.state::<Db>().audit("engine.stop", kind.id());
    Ok(())
}

#[tauri::command]
pub async fn engine_restart(app: AppHandle, kind: String) -> AppResult<()> {
    let kind = Kind::parse(&kind)?;
    enabled(kind)?;
    if !kind.runs_here() {
        if !local_managed(kind) {
            return Err(err("Omnex didn't start this engine, so it won't restart it."));
        }
        crate::local_server::local_server_control(app.clone(), kind.provider().into(), "stop".into()).await?;
        return crate::local_server::local_server_control(app, kind.provider().into(), "start".into()).await;
    }
    let e = saved(&app.state::<Db>(), kind)?;
    MANAGER.restart(e).await
}

/// Status of every saved engine. One Omnex didn't start but that answers on its port shows as "external".
#[tauri::command]
pub async fn engine_status(app: AppHandle) -> AppResult<Vec<Status>> {
    let engines = load(&app.state::<Db>());
    let mut out = Vec::new();
    for e in engines {
        if let Some(s) = MANAGER.status(e.kind).filter(|s| s.ours) {
            out.push(s);
            continue;
        }
        let port = if e.kind.runs_here() { e.port } else { connection_port(&app.state::<Db>(), e.kind) };
        let ours = !e.kind.runs_here() && local_managed(e.kind);
        let previous = MANAGER.status(e.kind);
        let (stage, detail) = match probe(&MANAGER.client, port).await {
            Probe::None => match &previous {
                Some(p) => (p.stage, p.detail.clone()),
                None => (Stage::Stopped, "Stopped".to_string()),
            },
            p if ours => (if p == Probe::Ready { Stage::Ready } else { Stage::Loading }, "Started by Omnex".to_string()),
            _ => (Stage::External, "Running. Omnex didn't start it, so it won't stop it.".to_string()),
        };
        let note = NOTES.lock().ok().and_then(|n| n.get(&e.kind).cloned());
        let detail = match note {
            Some(n) => format!("{n} {detail}"),
            None => detail,
        };
        out.push(Status {
            kind: e.kind,
            stage,
            detail,
            ours,
            port,
            model: e.model,
            context: e.context,
            restarts: previous.as_ref().map_or(0, |p| p.restarts),
            speed: None,
            memory: None,
            readings: Vec::new(),
            fail_log: previous.map(|p| p.fail_log).unwrap_or_default(),
            uptime: None,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn engine_logs(kind: String) -> AppResult<Vec<String>> {
    let kind = Kind::parse(&kind)?;
    if !kind.runs_here() {
        return Ok(vec!["Ollama and LM Studio keep their own logs. Open them from their apps.".into()]);
    }
    Ok(MANAGER.logs(kind))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, http::StatusCode, routing::get};
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    const METRICS: &str = "# HELP llamacpp:predicted_tokens_seconds Average generation throughput in tokens/s.\n# TYPE llamacpp:predicted_tokens_seconds gauge\nllamacpp:predicted_tokens_seconds 42.5\nllamacpp:prompt_tokens_seconds 310.25\nprocess_resident_memory_bytes 5.24288e+06\n";

    fn quick() -> Timing {
        Timing { poll: Duration::from_millis(40), ready_timeout: Duration::from_secs(10), crash_window: Duration::from_secs(600), max_restarts: 3 }
    }

    fn free_port() -> u16 {
        std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
    }

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex engine {name} {}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// A program file in a folder with spaces in its name.
    fn program_file() -> PathBuf {
        let p = temp("program").join(if cfg!(windows) { "llama server.exe" } else { "llama server" });
        std::fs::write(&p, b"fake").unwrap();
        p
    }

    fn engine(port: u16) -> Engine {
        Engine { kind: Kind::Llamacpp, program: program_file().display().to_string(), model: "/models/my model.gguf".into(), port, context: 4096, args: vec![], ..Default::default() }
    }

    #[derive(Clone, Copy)]
    enum Behave {
        /// Nothing listens for `down` ms, then 503 for `load` ms, then ready.
        Slow { down: u64, load: u64 },
        /// Ready at once, then the program ends after `after` ms.
        Crash { after: u64 },
        /// Always 503.
        NeverReady,
    }

    /// Each start the fake saw: program path and argument list.
    type Seen = Arc<Mutex<Vec<(PathBuf, Vec<String>)>>>;

    struct Fake {
        behave: Behave,
        spawns: Arc<AtomicUsize>,
        killed: Arc<AtomicBool>,
        seen: Seen,
    }

    impl Fake {
        fn new(behave: Behave) -> Arc<Fake> {
            Arc::new(Fake { behave, spawns: Default::default(), killed: Default::default(), seen: Default::default() })
        }
    }

    struct FakeProc {
        task: tokio::task::JoinHandle<()>,
        ends: Option<Instant>,
        killed: Arc<AtomicBool>,
        dead: bool,
    }

    impl Proc for FakeProc {
        fn exited(&mut self) -> Option<String> {
            if self.dead {
                return Some("killed".into());
            }
            if self.ends.is_some_and(|t| Instant::now() >= t) {
                self.task.abort();
                self.dead = true;
                return Some("exit code 1".into());
            }
            None
        }
        fn kill(&mut self) {
            self.task.abort();
            self.dead = true;
            self.killed.store(true, Ordering::SeqCst);
        }
        fn pid(&self) -> Option<u32> {
            None
        }
    }

    fn port_of(args: &[String]) -> u16 {
        args.iter().position(|a| a == "--port").and_then(|i| args.get(i + 1)).and_then(|p| p.parse().ok()).expect("--port in the arguments")
    }

    impl Launcher for Fake {
        fn spawn(&self, program: &Path, args: &[String], log: Log) -> std::io::Result<Box<dyn Proc>> {
            let n = self.spawns.fetch_add(1, Ordering::SeqCst) + 1;
            self.seen.lock().unwrap().push((program.to_path_buf(), args.to_vec()));
            for i in 0..50 {
                push_log(&log, format!("run {n} line {i}"));
            }
            let port = port_of(args);
            let born = Instant::now();
            let behave = self.behave;
            let task = tokio::spawn(async move {
                if let Behave::Slow { down, .. } = behave {
                    tokio::time::sleep(Duration::from_millis(down)).await;
                }
                let health = move || async move {
                    match behave {
                        Behave::Slow { down, load } if born.elapsed() < Duration::from_millis(down + load) => StatusCode::SERVICE_UNAVAILABLE,
                        Behave::NeverReady => StatusCode::SERVICE_UNAVAILABLE,
                        _ => StatusCode::OK,
                    }
                };
                let app = Router::new().route("/health", get(health)).route("/metrics", get(|| async { METRICS }));
                for _ in 0..100 {
                    if let Ok(l) = tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
                        let _ = axum::serve(l, app).await;
                        return;
                    }
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            });
            let ends = match behave {
                Behave::Crash { after } => Some(born + Duration::from_millis(after)),
                _ => None,
            };
            Ok(Box::new(FakeProc { task, ends, killed: self.killed.clone(), dead: false }))
        }
    }

    /// Waits until `f` holds, checking every 20 ms, for up to `secs`.
    async fn until(secs: u64, mut f: impl FnMut() -> bool) -> bool {
        let end = Instant::now() + Duration::from_secs(secs);
        while Instant::now() < end {
            if f() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        f()
    }

    async fn answers(port: u16) -> bool {
        let c = reqwest::Client::builder().no_proxy().pool_max_idle_per_host(0).timeout(Duration::from_secs(2)).build().unwrap();
        c.get(format!("http://127.0.0.1:{port}/health")).send().await.is_ok()
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_slow_engine_goes_from_starting_to_loading_to_ready() {
        // Loading lasts 1.5 s so a busy CPU (other builds, a single-thread test runtime) can't skip
        // past it between two 40 ms polls; the assertions below are unchanged.
        let fake = Fake::new(Behave::Slow { down: 250, load: 1500 });
        let m = Manager::new(fake.clone(), quick());
        let port = free_port();
        m.start(engine(port)).await.unwrap();
        let mut seen = Vec::new();
        let ready = until(10, || {
            let s = m.status(Kind::Llamacpp).unwrap();
            if seen.last() != Some(&s.stage) {
                seen.push(s.stage);
            }
            s.stage == Stage::Ready
        })
        .await;
        assert!(ready, "stages seen: {seen:?}");
        assert_eq!(seen.first(), Some(&Stage::Starting));
        assert!(seen.contains(&Stage::Loading), "stages seen: {seen:?}");
        // Speed and memory come from /metrics once it is ready.
        assert!(until(5, || m.status(Kind::Llamacpp).unwrap().speed.is_some()).await);
        let s = m.status(Kind::Llamacpp).unwrap();
        assert_eq!(s.speed, Some(42.5));
        assert_eq!(s.memory, Some(5_242_880));
        assert!(s.ours);
        assert!(s.readings.len() <= READINGS);
        assert_eq!(m.logs(Kind::Llamacpp).len(), 50);
        m.shutdown();
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_crashing_engine_restarts_three_times_then_shows_the_last_40_lines() {
        let fake = Fake::new(Behave::Crash { after: 120 });
        let m = Manager::new(fake.clone(), quick());
        m.start(engine(free_port())).await.unwrap();
        assert!(until(15, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Failed).await, "never gave up");
        // The first start plus 3 restarts, then no more.
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 4);
        let s = m.status(Kind::Llamacpp).unwrap();
        assert!(s.detail.contains("10 minutes"), "{}", s.detail);
        assert_eq!(s.fail_log.len(), FAIL_LINES);
        assert_eq!(s.fail_log.last().unwrap(), &m.logs(Kind::Llamacpp).last().unwrap().clone());
        assert!(s.fail_log.iter().any(|l| l.starts_with("run 4 line")));
        assert!(m.logs(Kind::Llamacpp).len() <= LOG_LINES);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn crashes_spread_beyond_the_window_keep_restarting() {
        let fake = Fake::new(Behave::Crash { after: 150 });
        let m = Manager::new(fake.clone(), Timing { crash_window: Duration::from_millis(100), ..quick() });
        m.start(engine(free_port())).await.unwrap();
        assert!(until(10, || fake.spawns.load(Ordering::SeqCst) >= 6).await);
        assert_ne!(m.status(Kind::Llamacpp).unwrap().stage, Stage::Failed);
        m.shutdown();
    }

    #[tokio::test(flavor = "current_thread")]
    async fn an_engine_that_never_gets_ready_times_out_and_is_stopped() {
        let fake = Fake::new(Behave::NeverReady);
        let m = Manager::new(fake.clone(), Timing { ready_timeout: Duration::from_millis(500), ..quick() });
        m.start(engine(free_port())).await.unwrap();
        assert!(until(10, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Failed).await);
        let s = m.status(Kind::Llamacpp).unwrap();
        assert!(s.detail.contains("didn't become ready"), "{}", s.detail);
        assert!(fake.killed.load(Ordering::SeqCst), "the program is stopped");
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 1, "a timeout is not restarted");
        assert!(!s.fail_log.is_empty());
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_port_in_use_is_refused_and_the_other_engine_is_never_stopped() {
        // Someone else's engine already serves the port.
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move { axum::serve(l, Router::new().route("/health", get(|| async { "ok" }))).await.unwrap() });
        let fake = Fake::new(Behave::Slow { down: 0, load: 0 });
        let m = Manager::new(fake.clone(), quick());
        let e = m.start(engine(port)).await.unwrap_err().to_string();
        assert!(e.contains("already in use"), "{e}");
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 0);
        assert!(m.stop(Kind::Llamacpp).unwrap_err().to_string().contains("didn't start"));
        assert!(m.restart(engine(port)).await.is_err());
        assert_eq!(m.shutdown(), 0);
        assert!(answers(port).await, "the other engine still runs");
        assert_eq!(probe(&m.client, port).await, Probe::Ready);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_program_path_with_spaces_and_the_arguments_arrive_intact() {
        let fake = Fake::new(Behave::Slow { down: 0, load: 0 });
        let m = Manager::new(fake.clone(), quick());
        let port = free_port();
        let mut e = engine(port);
        m.start(e.clone()).await.unwrap();
        m.stop(Kind::Llamacpp).unwrap();
        let p = port.to_string();
        {
            let seen = fake.seen.lock().unwrap();
            assert_eq!(seen[0].0, PathBuf::from(&e.program), "path with spaces passed as one program path");
            assert_eq!(seen[0].1, ["--host", "127.0.0.1", "--port", &p, "-m", "/models/my model.gguf", "-c", "4096", "--metrics"]);
        }
        // Edited arguments: each item stays one argument, even with spaces or quotes.
        e.kind = Kind::Strata;
        e.args = vec!["--model".into(), "{model}".into(), "--alias".into(), "my \"home\" model".into(), "--ctx-size={context}".into()];
        m.start(e.clone()).await.unwrap();
        m.stop(Kind::Strata).unwrap();
        let seen = fake.seen.lock().unwrap();
        assert_eq!(seen[1].1, ["--model", "/models/my model.gguf", "--alias", "my \"home\" model", "--ctx-size=4096", "--host", "127.0.0.1", "--port", &p]);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn stop_is_at_once_and_is_not_a_crash() {
        let fake = Fake::new(Behave::Slow { down: 0, load: 0 });
        let m = Manager::new(fake.clone(), quick());
        let port = free_port();
        m.start(engine(port)).await.unwrap();
        assert!(until(5, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Ready).await);
        assert!(m.start(engine(port)).await.unwrap_err().to_string().contains("already running"));
        m.stop(Kind::Llamacpp).unwrap();
        assert_eq!(m.status(Kind::Llamacpp).unwrap().stage, Stage::Stopped);
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(m.status(Kind::Llamacpp).unwrap().stage, Stage::Stopped);
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 1);
        assert!(!answers(port).await);
        // Restart starts it again; shutdown stops Omnex's own engines.
        m.restart(engine(port)).await.unwrap();
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 2);
        assert_eq!(m.shutdown(), 1);
    }

    #[test]
    fn start_with_omnex_is_off_by_default() {
        assert!(!Engine::default().autostart);
        let old: Engine = serde_json::from_str(r#"{"kind":"llamacpp","program":"/x","model":"m","port":8080,"context":4096,"args":[]}"#).unwrap();
        assert!(!old.autostart && !starts_with_omnex(&old, ""));
        // Switched on in the normal copy: never starts by itself in a test copy that copied the data.
        let on = Engine { autostart: true, ..old.clone() };
        assert!(starts_with_omnex(&on, ""));
        assert!(!starts_with_omnex(&on, "C:/test copy"));
        // Saving records which copy switched it on.
        let db = Db::open_in_memory().unwrap();
        let e = Engine { program: program_file().display().to_string(), autostart: true, ..old };
        assert_eq!(save(&db, e.clone()).unwrap()[0].autostart_copy, this_copy());
        assert_eq!(save(&db, Engine { autostart: false, autostart_copy: "x".into(), ..e }).unwrap()[0].autostart_copy, "");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn start_with_omnex_starts_each_switched_on_engine_once() {
        let fake = Fake::new(Behave::Slow { down: 0, load: 0 });
        let m = Manager::new(fake.clone(), quick());
        let on = Engine { autostart: true, ..engine(free_port()) };
        let off = Engine { kind: Kind::Strata, ..engine(free_port()) };
        let copied = Engine { autostart_copy: "elsewhere".into(), ..on.clone() };
        let report = m.autostart(&[on.clone(), off, Engine { kind: Kind::Ollama, ..copied }], "").await;
        assert_eq!(report.len(), 1);
        assert_eq!(report[0], (Kind::Llamacpp, Ok(())));
        assert!(until(5, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Ready).await);
        assert!(m.status(Kind::Strata).is_none(), "switched off: not started");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 1);
        m.shutdown();
    }

    #[tokio::test(flavor = "current_thread")]
    async fn start_with_omnex_leaves_a_busy_port_alone_and_says_so() {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move { axum::serve(l, Router::new().route("/health", get(|| async { "ok" }))).await.unwrap() });
        let fake = Fake::new(Behave::Slow { down: 0, load: 0 });
        let m = Manager::new(fake.clone(), quick());
        let report = m.autostart(&[Engine { autostart: true, ..engine(port) }], "").await;
        assert_eq!(report.len(), 1);
        assert!(report[0].1.as_ref().unwrap_err().contains("already in use"), "{report:?}");
        assert_eq!(fake.spawns.load(Ordering::SeqCst), 0);
        assert!(answers(port).await);
    }

    #[test]
    fn the_engine_listens_on_this_computer_and_the_watched_port() {
        let mut e = Engine { kind: Kind::Llamacpp, program: String::new(), model: "m.gguf".into(), port: 8080, context: 8192, args: vec![], ..Default::default() };
        assert_eq!(launch_args(&e).unwrap(), ["--host", "127.0.0.1", "--port", "8080", "-m", "m.gguf", "-c", "8192", "--metrics"]);
        for bad in [vec!["--host", "0.0.0.0"], vec!["--host=192.168.1.5"], vec!["--port", "9999"], vec!["--port=1"], vec!["--host"]] {
            e.args = bad.iter().map(|s| s.to_string()).collect();
            assert!(launch_args(&e).is_err(), "{bad:?} must be refused");
        }
        e.args = vec!["--host".into(), "localhost".into(), "--port={port}".into()];
        assert_eq!(launch_args(&e).unwrap(), ["--host", "localhost", "--port=8080"]);
        // An empty model can't become an empty argument.
        e.args.clear();
        e.model.clear();
        assert!(launch_args(&e).unwrap_err().to_string().contains("model"));
        assert_eq!(default_args(Kind::Ollama), Vec::<String>::new());
        assert!(!default_args(Kind::Strata).contains(&"--metrics".to_string()));
    }

    #[test]
    fn metrics_give_speed_and_memory() {
        assert_eq!(parse_metrics(METRICS), (Some(42.5), Some(5_242_880)));
        assert_eq!(parse_metrics("strata:predicted_tokens_seconds{slot=\"0\"} 17\n"), (Some(17.0), None));
        assert_eq!(parse_metrics("garbage\n# only comments\n"), (None, None));
    }

    #[test]
    fn programs_are_found_in_folders_with_spaces() {
        let d = temp("find");
        let ext = if cfg!(windows) { ".exe" } else { "" };
        std::fs::write(d.join(format!("llama-server{ext}")), b"x").unwrap();
        std::fs::write(d.join(format!("lms{ext}")), b"x").unwrap();
        std::fs::create_dir(d.join(format!("ollama{ext}"))).unwrap(); // a folder is not a program
        let found = find_programs(&[d.clone(), d.join("missing")]);
        assert_eq!(found, [(Kind::Llamacpp, d.join(format!("llama-server{ext}"))), (Kind::Lmstudio, d.join(format!("lms{ext}")))]);
        assert!(find_programs(&[d.clone(), d]).len() == 2, "no duplicates");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn probe_tells_ready_loading_and_nothing() {
        let c = reqwest::Client::builder().no_proxy().build().unwrap();
        assert_eq!(probe(&c, free_port()).await, Probe::None);
        for (code, want) in [(StatusCode::OK, Probe::Ready), (StatusCode::SERVICE_UNAVAILABLE, Probe::Loading)] {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = l.local_addr().unwrap().port();
            tokio::spawn(async move { axum::serve(l, Router::new().route("/health", get(move || async move { code }))).await.unwrap() });
            assert_eq!(probe(&c, port).await, want);
        }
        // LM Studio has no /health: /v1/models answers.
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move { axum::serve(l, Router::new().route("/v1/models", get(|| async { "{\"data\":[]}" }))).await.unwrap() });
        assert_eq!(probe(&c, port).await, Probe::Ready);
    }

    #[test]
    fn records_are_saved_per_computer_one_per_kind() {
        assert!(SETTING.starts_with("device."), "device.* settings never sync");
        let db = Db::open_in_memory().unwrap();
        let program = program_file().display().to_string();
        let e = Engine { kind: Kind::Llamacpp, program: program.clone(), model: "a.gguf".into(), port: 8080, context: 4096, args: vec![], ..Default::default() };
        save(&db, e.clone()).unwrap();
        let all = save(&db, Engine { model: "b.gguf".into(), ..e.clone() }).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(load(&db)[0].model, "b.gguf");
        save(&db, Engine { kind: Kind::Strata, ..e.clone() }).unwrap();
        assert_eq!(load(&db).len(), 2);
        for bad in [
            Engine { program: "relative/llama-server".into(), ..e.clone() },
            Engine { port: 0, ..e.clone() },
            Engine { args: vec!["a\nb".into()], ..e.clone() },
            Engine { args: vec!["x".into(); 65], ..e.clone() },
        ] {
            assert!(save(&db, bad).is_err());
        }
        assert_eq!(load(&db).len(), 2);
    }

    fn node() -> Option<PathBuf> {
        let name = if cfg!(windows) { "node.exe" } else { "node" };
        std::env::var_os("PATH").and_then(|v| std::env::split_paths(&v).map(|d| d.join(name)).find(|p| p.is_file()))
    }

    /// A real program: Node.js plays a slow engine from a script in a folder with spaces.
    #[tokio::test(flavor = "current_thread")]
    async fn a_real_program_starts_logs_and_stops() {
        let Some(node) = node() else {
            eprintln!("node not found; skipping the real-process test");
            return;
        };
        let script = temp("real").join("fake engine.js");
        std::fs::write(
            &script,
            r#"const a = process.argv.slice(1); console.log("ARGS " + JSON.stringify(a));
const port = Number(a[a.indexOf("--port") + 1]); const host = a[a.indexOf("--host") + 1]; const born = Date.now();
require("http").createServer((q, r) => { if (q.url === "/metrics") { r.end("llamacpp:predicted_tokens_seconds 12\n"); return; }
  r.statusCode = Date.now() - born < 400 ? 503 : 200; r.end("{}"); }).listen(port, host, () => console.error("listening on " + host + ":" + port));"#,
        )
        .unwrap();
        let m = Manager::new(Arc::new(RealLauncher), quick());
        let port = free_port();
        let e = Engine { kind: Kind::Llamacpp, program: node.display().to_string(), model: String::new(), port, context: 0, args: vec![script.display().to_string(), "--note".into(), "two words".into()], ..Default::default() };
        m.start(e.clone()).await.unwrap();
        assert!(until(15, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Ready).await, "logs: {:?}", m.logs(Kind::Llamacpp));
        assert!(until(5, || m.status(Kind::Llamacpp).unwrap().speed == Some(12.0)).await);
        assert!(m.status(Kind::Llamacpp).unwrap().memory.is_some_and(|b| b > 0), "process memory from the OS");
        let logs = m.logs(Kind::Llamacpp);
        let args = logs.iter().find(|l| l.starts_with("ARGS ")).expect("the script printed its arguments");
        let got: Vec<String> = serde_json::from_str(&args[5..]).unwrap();
        assert_eq!(got, [script.display().to_string(), "--note".into(), "two words".into(), "--host".into(), "127.0.0.1".into(), "--port".into(), port.to_string()]);
        assert!(logs.iter().any(|l| l.contains("listening on 127.0.0.1")));
        m.stop(Kind::Llamacpp).unwrap();
        assert!(until(5, || std::net::TcpStream::connect(("127.0.0.1", port)).is_err()).await, "the program is gone");
        // Quitting Omnex stops the engines it started.
        m.start(e).await.unwrap();
        assert!(until(15, || m.status(Kind::Llamacpp).unwrap().stage == Stage::Ready).await);
        assert_eq!(m.shutdown(), 1);
        assert!(until(5, || std::net::TcpStream::connect(("127.0.0.1", port)).is_err()).await);
    }
}
