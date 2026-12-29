//! Ready on open (owner, 2026-12-27: "When I open Omnex I want everything to start up ready to use"). A few seconds
//! after Omnex opens it starts, side by side and each with a time limit: the speech server, Argus's voice (the
//! voice lab's Orpheus model on 8094 and its gated API on 8095), Ollama with the quick and smart models loaded,
//! Docker (the self-host sync server), Tailscale and SignalRGB in low graphics-memory mode. Anything already
//! running is left alone. Programs start here in Rust (argument lists, no console window), never from the page.
//! The page's boot checklist beside Argus reads `ready_status` and the `omnex://ready` event (lib/startup/ready.ts);
//! the companion, voice control and camera parts are switched on there. Closing Omnex: close.rs.
//! Settings: `device.startup.*` / `device.shutdown.*` (this computer only). Spec: 2026-12-27-ready-on-open.md.

pub mod close;
pub mod plan;
pub mod run;

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, OnceLock};
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::AppResult;
use crate::storage::Db;
use plan::{Found, Launch, OpenCfg, Proc};
use run::{Board, Host, Row};

pub const EVENT: &str = "omnex://ready";

static APP: OnceLock<AppHandle> = OnceLock::new();

pub(crate) static BOARD: LazyLock<Board> = LazyLock::new(|| {
    Board::new(Box::new(|rows: &[Row]| {
        if let Some(app) = APP.get() {
            let _ = app.emit(EVENT, Status { running: BOARD.busy(), rows: rows.to_vec() });
        }
    }))
});

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub running: bool,
    pub rows: Vec<Row>,
}

pub(crate) fn setting(app: &AppHandle, key: &str) -> Option<String> {
    app.state::<Db>().setting_get(key).ok().flatten()
}

pub(crate) fn open_cfg(app: &AppHandle) -> OpenCfg {
    OpenCfg::read(&|k| setting(app, k))
}

pub(crate) fn system32() -> PathBuf {
    std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| r"C:\Windows".into()).join("System32")
}

/// The process list: id and lowercase name without ".exe".
pub(crate) fn procs_now() -> Vec<Proc> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut sys) = System::new() else { return vec![] };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().map(|p| (p.pid().as_u32(), plan::proc_name(&p.name().to_string_lossy()))).collect()
}

/// Listening ports and their process ids (Windows `netstat -ano`).
pub(crate) async fn port_owners() -> Vec<(u16, u32)> {
    if !cfg!(windows) {
        return vec![];
    }
    let netstat = system32().join("NETSTAT.EXE");
    let args = vec!["-ano".to_string()];
    let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(6), crate::server::cmd::command(&netstat, &args).output()).await else { return vec![] };
    crate::installs::jobs::listening_pids(&String::from_utf8_lossy(&out.stdout)).into_iter().collect()
}

/// Starts a program detached with no console window (the child handle is dropped; the program keeps running).
pub(crate) fn spawn_detached(program: &Path, args: &[String], env: &[(String, String)], dir: Option<&Path>) -> std::io::Result<u32> {
    let mut c = std::process::Command::new(program);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    for (k, v) in env {
        c.env(k, v);
    }
    if let Some(d) = dir.filter(|d| d.is_dir()) {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c.spawn().map(|child| child.id())
}

/// The real computer.
pub(crate) struct RealHost {
    pub client: reqwest::Client,
    /// Ollama's address (Connections), e.g. http://127.0.0.1:11434.
    pub ollama: String,
}

impl RealHost {
    pub fn new(ollama: String) -> RealHost {
        RealHost { client: reqwest::Client::builder().connect_timeout(Duration::from_secs(3)).build().unwrap_or_default(), ollama: ollama.trim_end_matches('/').to_string() }
    }
    pub(crate) async fn names(&self, path: &str) -> Result<Vec<String>, String> {
        let r = self.client.get(format!("{}{path}", self.ollama)).timeout(Duration::from_secs(8)).send().await.map_err(|_| "Ollama isn't answering.".to_string())?;
        let v: Value = r.json().await.map_err(|_| "Ollama sent something Omnex couldn't read.".to_string())?;
        Ok(v["models"].as_array().map(|a| a.iter().filter_map(|m| m["name"].as_str().map(String::from)).collect()).unwrap_or_default())
    }
    /// Loads a model (keep_alive "15m", refreshed every few minutes while Omnex runs) or unloads it ("0").
    pub async fn keep(&self, model: &str, keep_alive: Value, secs: u64) -> Result<(), String> {
        let body = json!({ "model": model, "keep_alive": keep_alive, "stream": false });
        let r = self.client.post(format!("{}/api/generate", self.ollama)).json(&body).timeout(Duration::from_secs(secs)).send().await.map_err(|e| if e.is_timeout() { format!("{model} took too long to load.") } else { "Ollama isn't answering.".into() })?;
        if r.status().is_success() { Ok(()) } else { Err(format!("Ollama couldn't load {model} ({}).", r.status().as_u16())) }
    }
}

impl Host for RealHost {
    async fn port_open(&self, port: u16) -> bool {
        crate::installs::port_open(port).await
    }
    fn procs(&self) -> Vec<Proc> {
        procs_now()
    }
    async fn port_pid(&self, port: u16) -> Option<u32> {
        port_owners().await.into_iter().find(|(p, _)| *p == port).map(|(_, pid)| pid)
    }
    fn spawn(&self, l: &Launch) -> Result<Option<u32>, String> {
        match l {
            Launch::Docker => {
                std::thread::spawn(|| {
                    let _ = crate::docker_app::start_desktop();
                });
                Ok(None)
            }
            Launch::Run { program, args, env, dir } => spawn_detached(program, args, env, dir.as_deref()).map(Some).map_err(|e| format!("Couldn't start {}: {e}", program.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())),
        }
    }
    async fn sleep(&self, ms: u64) {
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }
    async fn models_available(&self) -> Result<Vec<String>, String> {
        self.names("/api/tags").await
    }
    async fn models_loaded(&self) -> Vec<String> {
        self.names("/api/ps").await.unwrap_or_default()
    }
    async fn warm(&self, model: &str) -> Result<(), String> {
        self.keep(model, json!("15m"), 300).await
    }
}

pub(crate) fn ollama_base(app: &AppHandle) -> String {
    let port = crate::installs::runtime_port(app, "ollama", 11434);
    crate::local_center::base(&app.state::<Db>(), "ollama").unwrap_or_else(|_| format!("http://127.0.0.1:{port}"))
}

/// What's on this computer for the automatic start commands.
async fn found(app: &AppHandle) -> Found {
    let (list, _) = crate::installs::downloads::statuses(&app.state::<Db>()).await;
    let path = |id: &str| list.iter().find(|s| s.id == id && s.installed == Some(true)).and_then(|s| s.path.clone()).map(PathBuf::from);
    let tailscale_ipn = if cfg!(windows) { crate::watchdog::tailscale_bin().map(|b| b.with_file_name("tailscale-ipn.exe")).filter(|p| p.is_file()) } else { None };
    let signalrgb_launcher = if cfg!(windows) { std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("VortxEngine").join("SignalRgbLauncher.exe")).filter(|p| p.is_file()) } else { None };
    Found {
        sys32: system32(),
        lab: crate::installs::voicelab::lab_dir(),
        whisper_cli: path("whisper-cpp"),
        whisper_model: path("whisper-base-en"),
        ollama: crate::local_server::binary("ollama"),
        docker: crate::docker_app::desktop_app().is_some(),
        tailscale_ipn,
        signalrgb_launcher,
    }
}

/// Runs the start plan now (skips what runs). False when a run is already going.
pub(crate) async fn run_now(app: &AppHandle) -> bool {
    let cfg = open_cfg(app);
    let f = found(app).await;
    let port = crate::installs::runtime_port(app, "ollama", 11434);
    let (rows, chains) = run::build(&cfg, port, &|k| plan::launch_for(k, &cfg, &f, &|p: &Path| p.is_file()));
    let host = RealHost::new(ollama_base(app));
    let ran = run::run_all(&host, &BOARD, rows, chains).await;
    if ran {
        let started: Vec<String> = BOARD.started().iter().map(|s| s.key.clone()).collect();
        let _ = app.state::<Db>().audit("ready.open", &format!("started: {}", if started.is_empty() { "nothing new".into() } else { started.join(", ") }));
    }
    ran
}

/// Keeps the models Omnex loaded in memory while it runs: every 4 minutes, a model it loaded that is still loaded
/// gets its 15-minute keep-alive again (a model something else unloaded, e.g. for a game, is not reloaded).
async fn keep_warm(app: AppHandle) {
    loop {
        tokio::time::sleep(Duration::from_secs(240)).await;
        let mine = BOARD.warmed();
        if mine.is_empty() || close::quitting() {
            continue;
        }
        let host = RealHost::new(ollama_base(&app));
        let loaded = host.models_loaded().await;
        for m in mine.iter().filter(|m| loaded.contains(m)) {
            let _ = host.warm(m).await;
        }
    }
}

/// Called once from setup. Not in a test copy of Omnex (version switcher / page check), which has its own data
/// folder: it never starts or stops the owner's programs.
pub fn start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    if !crate::engine::this_copy().is_empty() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        close::after_open(&app).await;
        if open_cfg(&app).on {
            // A moment for the window to draw first.
            tokio::time::sleep(Duration::from_millis(1500)).await;
            run_now(&app).await;
        }
        keep_warm(app).await;
    });
}

pub fn status() -> Status {
    Status { running: BOARD.busy(), rows: BOARD.rows() }
}

#[tauri::command]
pub fn ready_status() -> Status {
    status()
}

/// "Start everything now" (Settings → Startup): runs the plan again in the background.
#[tauri::command]
pub fn ready_run(app: AppHandle) -> Status {
    if !BOARD.busy() {
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            run_now(&a).await;
        });
    }
    status()
}

/// "Stop what Omnex started" (Settings → Startup): only programs Omnex started this session and models it loaded.
#[tauri::command]
pub async fn ready_stop(app: AppHandle) -> AppResult<usize> {
    let host = RealHost::new(ollama_base(&app));
    let n = close::stop_ours(&host, &["speech", "orpheus-model", "orpheus-api", "ollama"]).await;
    let _ = app.state::<Db>().audit("ready.stop", &format!("{n} stopped"));
    Ok(n)
}
