//! Close (owner, 2026-12-27: "the opposite for when I close Omnex: everything that needs Omnex closes, to save
//! usage"). The window's X (and the Exit button) fully quit Omnex. When a download, build or song is busy it asks
//! once ("A download is still running. Close anyway?", Close / Keep running). Quitting then: turns the camera off
//! at once, pauses downloads (they resume next open), hides the windows and exits; on exit it unloads every Ollama
//! model and quits Ollama, unloads LM Studio and stops its server, stops the voice servers (speech, Orpheus,
//! Chatterbox: the known server program on each voice port), stops Docker Desktop (its own `docker desktop stop`)
//! and takes Tailscale down (brought back up next open, only when Omnex took it down), and closes another copy of
//! Omnex (a test copy or a development build). SignalRGB keeps running. Each part has its own switch
//! (`device.shutdown.*`). With a part switched off, only what Omnex itself started for it is stopped.

use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use super::plan::{self, Busy, CloseCfg};
use super::{BOARD, RealHost, procs_now, setting, system32};
use crate::storage::Db;

pub const CHECK_EVENT: &str = "omnex://close-check";
pub const CLOSING_EVENT: &str = "omnex://closing";
const PAUSED_KEY: &str = "device.shutdown.pausedDownloads";
const TS_DOWN_KEY: &str = "device.shutdown.tailscaleDowned";

static CLOSING: AtomicBool = AtomicBool::new(false);
static QUITTING: AtomicBool = AtomicBool::new(false);
static REPLY: Mutex<Option<std::sync::mpsc::Sender<Busy>>> = Mutex::new(None);

pub fn quitting() -> bool {
    QUITTING.load(Ordering::SeqCst)
}

pub(crate) fn close_cfg(app: &AppHandle) -> CloseCfg {
    CloseCfg::read(&|k| setting(app, k))
}

/// The main window's X: true when Omnex should quit instead of only closing the window (then the caller
/// prevents the close and calls `begin`).
pub fn wants_quit(app: &AppHandle) -> bool {
    let c = close_cfg(app);
    c.on && c.quit_on_close && !quitting()
}

/// Running or waiting downloads (paused ones aren't busy).
fn downloads_busy() -> u32 {
    use crate::dltrack::model::State;
    crate::dltrack::commands::downloads_list().active.iter().filter(|j| matches!(j.state, State::Running | State::Queued)).count() as u32
}

/// Asks once when something is busy, then quits. Never runs twice at the same time.
pub fn begin(app: AppHandle) {
    if CLOSING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let cfg = close_cfg(&app);
        if cfg.ask_busy {
            // The page adds builds and a playing song (lib/startup/ready.ts); without an answer, downloads only.
            let (tx, rx) = std::sync::mpsc::channel();
            *REPLY.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
            let _ = app.emit(CHECK_EVENT, ());
            let mut busy = rx.recv_timeout(Duration::from_millis(1200)).unwrap_or_default();
            REPLY.lock().unwrap_or_else(|e| e.into_inner()).take();
            busy.downloads = busy.downloads.max(downloads_busy());
            if let Some(q) = plan::busy_question(&busy) {
                use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
                let close = app.dialog().message(q).title("Close Omnex").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("Close".into(), "Keep running".into())).blocking_show();
                if !close {
                    CLOSING.store(false, Ordering::SeqCst);
                    return;
                }
            }
        }
        quit(&app, &cfg);
    });
}

/// Camera off, downloads paused, windows hidden, then exit (the rest runs in `shutdown`).
fn quit(app: &AppHandle, cfg: &CloseCfg) {
    QUITTING.store(true, Ordering::SeqCst);
    if cfg.on && cfg.camera {
        let _ = app.emit(CLOSING_EVENT, json!({ "camera": true }));
    }
    if cfg.on && cfg.jobs {
        pause_downloads(app);
    }
    std::thread::sleep(Duration::from_millis(150));
    for (_, w) in app.webview_windows() {
        let _ = w.hide();
    }
    app.exit(0);
}

/// Pauses downloads that can pause and remembers them, so the next open resumes them.
fn pause_downloads(app: &AppHandle) {
    use crate::dltrack::model::State;
    let ids: Vec<String> = crate::dltrack::commands::downloads_list().active.iter().filter(|j| j.pausable && matches!(j.state, State::Running | State::Queued)).map(|j| j.id.clone()).collect();
    if ids.is_empty() {
        return;
    }
    crate::dltrack::commands::downloads_pause_all(true);
    let _ = app.state::<Db>().setting_set(PAUSED_KEY, &serde_json::to_string(&ids).unwrap_or_default());
}

/// On open: resumes the downloads paused at close and brings Tailscale back up when Omnex took it down.
pub async fn after_open(app: &AppHandle) {
    let db = app.state::<Db>();
    if let Some(raw) = db.setting_get(PAUSED_KEY).ok().flatten().filter(|s| !s.is_empty()) {
        let _ = db.setting_set(PAUSED_KEY, "");
        for id in serde_json::from_str::<Vec<String>>(&raw).unwrap_or_default() {
            let _ = crate::dltrack::commands::downloads_control(id, "resume".into());
        }
    }
    if db.setting_get(TS_DOWN_KEY).ok().flatten().as_deref() == Some("1") {
        let _ = db.setting_set(TS_DOWN_KEY, "");
        if let Some(b) = crate::server::tailscale::bin() {
            let args = crate::server::tailscale::connect_args(true);
            let _ = tokio::time::timeout(Duration::from_secs(20), crate::server::cmd::command(&b, &args).output()).await;
            let _ = db.audit("ready.tailscale_up", "brought Tailscale back up (Omnex took it down at close)");
        }
    }
}

#[tauri::command]
pub fn ready_close(app: AppHandle) {
    begin(app);
}

/// The page's part of "what's busy" (builds, a playing song).
#[tauri::command]
pub fn ready_close_reply(busy: Busy) {
    if let Some(tx) = REPLY.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = tx.send(busy);
    }
}

// ---------- stopping ----------

/// Stops one process (and its children with `tree`); `force` = at once, else a polite close first.
pub(crate) fn end_process(pid: u32, tree: bool, force: bool) {
    let mut args = vec!["/PID".to_string(), pid.to_string()];
    if tree {
        args.push("/T".into());
    }
    if force {
        args.push("/F".into());
    }
    let (program, args) = if cfg!(windows) { (system32().join("taskkill.exe"), args) } else { (Path::new("/bin/kill").to_path_buf(), vec![if force { "-KILL" } else { "-TERM" }.into(), pid.to_string()]) };
    let mut c = std::process::Command::new(program);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let _ = c.status();
}

fn alive_name(pid: u32) -> Option<String> {
    procs_now().into_iter().find(|(p, _)| *p == pid).map(|(_, n)| n)
}

fn pids_named(names: &[&str]) -> Vec<u32> {
    procs_now().into_iter().filter(|(_, n)| names.contains(&n.as_str())).map(|(p, _)| p).collect()
}

/// Runs a program and waits for it at most `secs`. True when it finished with success.
fn run_wait(program: &Path, args: &[String], secs: u64) -> bool {
    let mut c = std::process::Command::new(program);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let Ok(mut child) = c.spawn() else { return false };
    let until = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < until {
        if let Ok(Some(st)) = child.try_wait() {
            return st.success();
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

/// Stops what Omnex started for these items (and unloads the models it loaded when "ollama" is among them).
pub(crate) async fn stop_ours(host: &RealHost, keys: &[&str]) -> usize {
    if keys.contains(&"ollama") {
        for m in BOARD.warmed() {
            let _ = host.keep(&m, json!(0), 3).await;
        }
    }
    let pids = plan::ours_to_stop(&BOARD.started(), keys, &alive_name);
    for pid in &pids {
        end_process(*pid, true, true);
    }
    BOARD.forget(keys);
    pids.len()
}

/// Unloads every model in Ollama's memory, then quits Ollama (its tray app and server).
fn quit_ollama(host: &RealHost) {
    tauri::async_runtime::block_on(async {
        let _ = tokio::time::timeout(Duration::from_secs(3), async {
            let loaded = host.names("/api/ps").await.unwrap_or_default();
            futures_util::future::join_all(loaded.iter().map(|m| host.keep(m, json!(0), 3))).await;
        })
        .await;
    });
    for pid in pids_named(&["ollama app", "ollama"]) {
        end_process(pid, true, true);
    }
}

/// LM Studio (only when it's open, since `lms` can start it): unload its models, stop its server, close the app.
fn quit_lmstudio() {
    let open = pids_named(&["lm studio"]);
    if open.is_empty() {
        return;
    }
    if let Some(lms) = crate::local_server::binary("lmstudio") {
        run_wait(&lms, &["unload".into(), "--all".into()], 4);
        run_wait(&lms, &["server".into(), "stop".into()], 3);
    }
    for pid in open {
        end_process(pid, true, false);
    }
}

fn stop_voice() {
    let owners = tauri::async_runtime::block_on(super::port_owners());
    for pid in plan::voice_targets(&owners, &alive_name, std::process::id()) {
        end_process(pid, true, true);
    }
}

fn stop_docker() {
    if !crate::docker_app::desktop_running() {
        return;
    }
    if let (Some(b), Ok(args)) = (crate::server::docker::bin(), crate::server::docker::engine_args("stop")) {
        let _ = super::spawn_detached(&b, &args, &[], None);
    }
}

/// `tailscale down` when it's up; remembered so the next open brings it back up.
fn tailscale_down(app: &AppHandle) {
    let Some(b) = crate::server::tailscale::bin() else { return };
    let st = tauri::async_runtime::block_on(async { tokio::time::timeout(Duration::from_secs(3), crate::server::tailscale::status()).await.ok() });
    if !st.is_some_and(|s| s.backend_state == "Running") {
        return;
    }
    if run_wait(&b, &crate::server::tailscale::connect_args(false), 4) {
        let _ = app.state::<Db>().setting_set(TS_DOWN_KEY, "1");
    }
}

/// Another copy of Omnex: a polite close first, then at once after 2.5 s.
fn close_other_copies() {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let me = std::process::id();
    let my_name = std::env::current_exe().ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or_else(|| "omnex.exe".into());
    let list: Vec<(u32, String, Vec<String>)> = {
        let Ok(mut sys) = System::new() else { return };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always));
        sys.processes().values().map(|p| (p.pid().as_u32(), p.name().to_string_lossy().into_owned(), p.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect())).collect()
    };
    let others = plan::other_copies(&list, me, &my_name);
    if others.is_empty() {
        return;
    }
    for pid in &others {
        end_process(*pid, false, false);
    }
    std::thread::sleep(Duration::from_millis(2500));
    for pid in others {
        if alive_name(pid).is_some() {
            end_process(pid, true, true);
        }
    }
}

/// Runs when Omnex exits (every way of quitting). The parts run side by side, each with its own time limit.
pub fn shutdown(app: &AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    if !crate::engine::this_copy().is_empty() {
        return; // a test copy never shuts down the owner's programs
    }
    let cfg = close_cfg(app);
    if !cfg.on {
        return;
    }
    let host = RealHost::new(super::ollama_base(app));
    // A part switched off still stops what Omnex itself started for it.
    let mut ours: Vec<&str> = Vec::new();
    if !cfg.voice {
        ours.extend(["speech", "orpheus-model", "orpheus-api"]);
    }
    if !cfg.ollama {
        ours.push("ollama");
    }
    std::thread::scope(|s| {
        let host = &host;
        if !ours.is_empty() {
            s.spawn(|| tauri::async_runtime::block_on(stop_ours(host, &ours)));
        }
        if cfg.ollama {
            s.spawn(|| quit_ollama(host));
        }
        if cfg.lmstudio {
            s.spawn(quit_lmstudio);
        }
        if cfg.voice {
            s.spawn(stop_voice);
        }
        if cfg.docker {
            s.spawn(stop_docker);
        }
        if cfg.tailscale {
            s.spawn(|| tailscale_down(app));
        }
        if cfg.test_copy {
            s.spawn(close_other_copies);
        }
    });
    let parts = [("brains", cfg.ollama), ("LM Studio", cfg.lmstudio), ("voice", cfg.voice), ("Docker", cfg.docker), ("Tailscale", cfg.tailscale), ("test copy", cfg.test_copy)];
    let names: Vec<&str> = parts.iter().filter(|p| p.1).map(|p| p.0).collect();
    let _ = app.state::<Db>().audit("ready.close", &format!("shut down: {}", names.join(", ")));
}
