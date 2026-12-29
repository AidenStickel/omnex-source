//! Installs page: the voice lab on this PC and the running-services list. The voice lab is the owner's
//! folder of voice servers (Orpheus, voice copying, Chatterbox) with a .cmd start script per server.
//! Omnex starts a server only with that server's own script from the lab folder, and stops only the
//! servers it started itself this session. Ports are only checked, never touched.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::{status, InstallStatus};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// Voice lab folders to try: `<drive>:\OmnexWork\voicelab` on each drive (Windows), ~/OmnexWork/voicelab (Mac).
fn lab_candidates() -> Vec<PathBuf> {
    if cfg!(windows) {
        (b'C'..=b'Z').filter(|d| Path::new(&format!("{}:\\", *d as char)).exists()).map(|d| PathBuf::from(format!("{}:\\OmnexWork\\voicelab", d as char))).collect()
    } else {
        super::home().map(|h| vec![h.join("OmnexWork/voicelab")]).unwrap_or_default()
    }
}

/// A folder is the voice lab when it holds at least one of the servers' start scripts.
pub(crate) fn is_lab(dir: &Path) -> bool {
    SERVERS.iter().flat_map(|s| s.scripts.iter()).any(|n| dir.join(n).is_file())
}

pub(crate) fn find_lab(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|d| is_lab(d)).cloned()
}

pub(crate) fn lab_dir() -> Option<PathBuf> {
    find_lab(&lab_candidates())
}

/// One of the owner's voice servers and the scripts that start it (first one found is used).
#[derive(Debug)]
pub(crate) struct Server {
    pub key: &'static str,
    pub name: &'static str,
    pub port: u16,
    pub scripts: &'static [&'static str],
    /// Ports that must answer first.
    pub needs: &'static [u16],
}

pub(crate) const SERVERS: &[Server] = &[
    Server { key: "orpheus-model", name: "Orpheus model (llama-server)", port: 8090, scripts: &["start-orpheus-llama.cmd"], needs: &[] },
    Server { key: "orpheus-api", name: "Orpheus speech API", port: 8091, scripts: &["start-orpheus-server.cmd"], needs: &[8090] },
    Server { key: "chatterbox-api", name: "Chatterbox speech API", port: 8092, scripts: &["start-chatterbox-server.cmd"], needs: &[] },
    // The graphics card script first (as Ready on open does): on the processor it speaks far slower than real time.
    Server { key: "clone-model", name: "Voice-copy model (Orpheus pretrained)", port: 8094, scripts: &["start-orpheus-clone-llama-gpu.cmd", "start-orpheus-clone-llama.cmd"], needs: &[] },
    Server { key: "clone-api", name: "Voice-copy API with quality check", port: 8095, scripts: &["start-orpheus-clone-api.cmd"], needs: &[8094, 8090] },
];

pub(crate) fn server(key: &str) -> Option<&'static Server> {
    SERVERS.iter().find(|s| s.key == key)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    pub key: String,
    pub name: String,
    pub port: u16,
    pub running: bool,
    /// The start script in the lab folder, when there is one.
    pub script: Option<String>,
    pub started_by_omnex: bool,
    pub can_start: bool,
    pub can_stop: bool,
    /// Ports this server needs that aren't answering.
    pub waiting_for: Vec<u16>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LabStatus {
    pub dir: Option<String>,
    pub applies: bool,
    pub servers: Vec<ServerStatus>,
}

/// The first start script of a server that exists in the lab folder.
pub(crate) fn script_for(dir: &Path, s: &Server, exists: &dyn Fn(&Path) -> bool) -> Option<PathBuf> {
    s.scripts.iter().map(|n| dir.join(n)).find(|p| exists(p))
}

/// The lab's servers: which answer, which can be started (script there, port free, Windows) and which
/// can be stopped (Omnex started them and they still run).
pub(crate) fn lab_status(dir: Option<&Path>, open: &[u16], ours: &dyn Fn(&str) -> bool, exists: &dyn Fn(&Path) -> bool, windows: bool) -> LabStatus {
    let servers = SERVERS
        .iter()
        .map(|s| {
            let running = open.contains(&s.port);
            let script = dir.and_then(|d| script_for(d, s, exists));
            let mine = ours(s.key);
            ServerStatus {
                key: s.key.into(),
                name: s.name.into(),
                port: s.port,
                running,
                can_start: windows && script.is_some() && !running && !mine,
                can_stop: mine,
                script: script.map(|p| p.display().to_string()),
                started_by_omnex: mine,
                waiting_for: s.needs.iter().copied().filter(|p| !open.contains(p)).collect(),
            }
        })
        .collect();
    LabStatus { dir: dir.map(|d| d.display().to_string()), applies: windows, servers }
}

/// The Installs row for the voice lab: found when its folder is, running when any server answers.
pub(crate) fn lab_row(dir: Option<&Path>, open: &[u16], windows: bool) -> InstallStatus {
    let mut s = status("voicelab");
    if !windows {
        s.applies = false;
        s.detail = Some("The voice lab's start scripts are Windows scripts.".into());
        return s;
    }
    s.installed = Some(dir.is_some());
    s.path = dir.map(|d| d.display().to_string());
    let up: Vec<String> = SERVERS.iter().filter(|x| open.contains(&x.port)).map(|x| x.port.to_string()).collect();
    s.running = Some(!up.is_empty());
    s.detail = Some(if up.is_empty() { "No voice server is answering (ports 8090, 8091, 8092, 8094, 8095).".into() } else { format!("Answering on port{} {}.", if up.len() == 1 { "" } else { "s" }, up.join(", ")) });
    s
}

pub(crate) async fn open_ports() -> Vec<u16> {
    let checks = SERVERS.iter().map(|s| async move { super::port_open(s.port).await.then_some(s.port) });
    futures_util::future::join_all(checks).await.into_iter().flatten().collect()
}

/// Servers Omnex started this session: key → the `cmd.exe` running its script.
fn started() -> &'static Mutex<HashMap<&'static str, std::process::Child>> {
    static S: OnceLock<Mutex<HashMap<&'static str, std::process::Child>>> = OnceLock::new();
    S.get_or_init(Default::default)
}

pub(crate) fn is_ours(key: &str) -> bool {
    let mut m = started().lock().unwrap_or_else(|e| e.into_inner());
    let alive = m.get_mut(key).is_some_and(|c| matches!(c.try_wait(), Ok(None)));
    if !alive {
        m.remove(key);
    }
    alive
}

/// Checks a start request: a known server, the lab folder found, its own script there, a plain path
/// (no characters cmd treats specially) and its port free. Returns the script to run.
pub(crate) fn start_plan(key: &str, dir: Option<&Path>, open: &[u16], exists: &dyn Fn(&Path) -> bool) -> Result<PathBuf, String> {
    let s = server(key).ok_or("Omnex only starts the voice lab's own servers.")?;
    let dir = dir.ok_or("The voice lab folder isn't on this computer.")?;
    let script = script_for(dir, s, exists).ok_or_else(|| format!("{} has no start script in the voice lab folder.", s.name))?;
    if script.display().to_string().chars().any(|c| matches!(c, '&' | '|' | '^' | '%' | '"' | '<' | '>' | '!') || c.is_control()) {
        return Err("The voice lab folder's path has characters Windows scripts treat specially. Move it to a plain folder name.".into());
    }
    if open.contains(&s.port) {
        return Err(format!("{} is already answering on port {}.", s.name, s.port));
    }
    Ok(script)
}

/// Checks a stop request: only a server Omnex started this session (and that still runs) may be stopped.
pub(crate) fn stop_check(key: &str, ours: &dyn Fn(&str) -> bool) -> Result<&'static Server, String> {
    let s = server(key).ok_or("Unknown voice server.")?;
    if !ours(s.key) {
        return Err(format!("Omnex didn't start {}, so it leaves it running. Stop it where it was started.", s.name));
    }
    Ok(s)
}

/// cmd.exe's arguments to run one script (/d skips AutoRun commands).
pub(crate) fn start_args(script: &Path) -> Vec<String> {
    vec!["/d".into(), "/c".into(), script.display().to_string()]
}

/// taskkill's arguments to stop the script and the server it started (only ever a process Omnex started).
pub(crate) fn stop_args(pid: u32) -> Vec<String> {
    vec!["/PID".into(), pid.to_string(), "/T".into(), "/F".into()]
}

fn system32(exe: &str) -> PathBuf {
    std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| r"C:\Windows".into()).join("System32").join(exe)
}

// ---------- running services ----------

/// A local service the Installs page lists as running or not (the voice lab's servers, whisper.cpp's
/// server and LM Studio's server).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub key: String,
    pub name: String,
    /// The catalog item it belongs to.
    pub item: String,
    pub port: u16,
    pub running: bool,
    pub can_start: bool,
    pub can_stop: bool,
}

/// Every service, in port order. `lmstudio_port` is the port set in Connections (1234 by default).
pub(crate) fn services(lab: &LabStatus, open: &[u16], lmstudio_port: u16) -> Vec<Service> {
    let mut v: Vec<Service> = lab
        .servers
        .iter()
        .map(|s| Service { key: s.key.clone(), name: s.name.clone(), item: "voicelab".into(), port: s.port, running: s.running, can_start: s.can_start, can_stop: s.can_stop })
        .collect();
    // whisper.cpp's server (the voice-copy quality check and push-to-talk) and LM Studio have no lab script.
    v.push(Service { key: "whisper-server".into(), name: "whisper.cpp server (speech to text)".into(), item: "whisper-cpp".into(), port: WHISPER_PORT, running: open.contains(&WHISPER_PORT), can_start: false, can_stop: false });
    v.push(Service { key: "lmstudio".into(), name: "LM Studio server".into(), item: "lmstudio".into(), port: lmstudio_port, running: open.contains(&lmstudio_port), can_start: false, can_stop: false });
    v.sort_by_key(|s| s.port);
    v
}

pub(crate) const WHISPER_PORT: u16 = 8081;

#[tauri::command]
pub async fn running_services(app: AppHandle) -> AppResult<Vec<Service>> {
    let lm = super::runtime_port(&app, "lmstudio", 1234);
    let mut open = open_ports().await;
    for p in [WHISPER_PORT, lm] {
        if super::port_open(p).await {
            open.push(p);
        }
    }
    let lab = lab_status(lab_dir().as_deref(), &open, &is_ours, &|p: &Path| p.is_file(), cfg!(windows));
    Ok(services(&lab, &open, lm))
}

#[tauri::command]
pub async fn voicelab_status() -> AppResult<LabStatus> {
    let dir = lab_dir();
    let open = open_ports().await;
    Ok(lab_status(dir.as_deref(), &open, &is_ours, &|p: &Path| p.is_file(), cfg!(windows)))
}

/// Starts one lab server with its own script (the checks in `start_plan`) and keeps its process as Omnex's.
/// Returns the script that ran. Also used by Justin's voice on demand (clone_voice).
pub(crate) async fn start_key(key: &str) -> Result<PathBuf, String> {
    if !cfg!(windows) {
        return Err("The voice lab's start scripts are Windows scripts.".into());
    }
    let s = server(key).ok_or("Omnex only starts the voice lab's own servers.")?;
    if is_ours(s.key) {
        return Err(format!("{} is already starting.", s.name));
    }
    let dir = lab_dir();
    let script = start_plan(key, dir.as_deref(), &open_ports().await, &|p: &Path| p.is_file())?;
    let mut c = std::process::Command::new(system32("cmd.exe"));
    c.args(start_args(&script)).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(d) = script.parent() {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let child = c.spawn().map_err(|e| format!("Couldn't start {}: {e}", s.name))?;
    started().lock().unwrap_or_else(|e| e.into_inner()).insert(s.key, child);
    Ok(script)
}

#[tauri::command]
pub async fn voicelab_start(app: AppHandle, key: String) -> AppResult<LabStatus> {
    let script = start_key(&key).await.map_err(AppError::Invalid)?;
    let _ = app.state::<Db>().audit("voicelab.start", &format!("{key} ({})", script.display()));
    voicelab_status().await
}

/// The lab's "Voice" GPU mode script: Orpheus voice copy on the graphics card first, then LM Studio's home AI on
/// the processor. Starting only the voice-copy model can land it on the processor (live 2026-12-26: about 11
/// tokens a second, far too slow, while the home AI held the card) or in shared memory, so the script's order
/// matters. Waits for the script (it takes up to about a minute) and returns its last line.
#[tauri::command]
pub async fn voicelab_voice_mode(app: AppHandle) -> AppResult<String> {
    if !cfg!(windows) {
        return Err(AppError::Invalid("Voice mode is a Windows script.".into()));
    }
    let script = lab_dir().map(|d| d.join("start-voice-mode.ps1")).filter(|p| p.is_file()).ok_or_else(|| AppError::Invalid("The voice lab's start-voice-mode.ps1 wasn't found.".into()))?;
    let model_was_up = super::port_open(crate::clone_voice::plan::MODEL_PORT).await;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut c = std::process::Command::new(system32("WindowsPowerShell\\v1.0\\powershell.exe"));
        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&script).stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        c.output()
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
    .map_err(|e| AppError::Invalid(format!("Couldn't run Voice mode: {e}")))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let last = text.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_string();
    let _ = app.state::<Db>().audit("voicelab.voice_mode", &last);
    // The script started the voice-copy model: it is Omnex's, so it may be unloaded when idle.
    if !model_was_up {
        crate::clone_voice::adopt_started_model().await;
    }
    Ok(last)
}

/// Stops a server Omnex started this session (its script and the server it started). False when it wasn't ours.
pub(crate) fn stop_started(key: &str) -> bool {
    let Some(s) = server(key) else { return false };
    if !is_ours(s.key) {
        return false;
    }
    let Some(mut child) = started().lock().unwrap_or_else(|e| e.into_inner()).remove(s.key) else { return false };
    let mut c = std::process::Command::new(system32("taskkill.exe"));
    c.args(stop_args(child.id())).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let _ = c.status();
    let _ = child.kill();
    let _ = child.wait();
    true
}

#[tauri::command]
pub async fn voicelab_stop(app: AppHandle, key: String) -> AppResult<LabStatus> {
    let s = stop_check(&key, &is_ours).map_err(AppError::Invalid)?;
    if !stop_started(s.key) {
        return Err(AppError::Invalid(format!("{} has already stopped.", s.name)));
    }
    let _ = app.state::<Db>().audit("voicelab.stop", s.key);
    voicelab_status().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_voice_lab_row_shows_ports_scripts_and_what_omnex_may_stop() {
        let lab = Path::new(r"G:\OmnexWork\voicelab");
        let have = |p: &Path| {
            let n = p.file_name().unwrap().to_string_lossy().into_owned();
            ["start-orpheus-llama.cmd", "start-orpheus-server.cmd", "start-orpheus-clone-llama-gpu.cmd"].contains(&n.as_str())
        };
        let ours = |k: &str| k == "orpheus-api";
        let st = lab_status(Some(lab), &[8090, 8091], &ours, &have, true);
        let s = |k: &str| st.servers.iter().find(|x| x.key == k).unwrap().clone();
        assert_eq!(st.servers.iter().map(|x| x.port).collect::<Vec<_>>(), vec![8090, 8091, 8092, 8094, 8095]);
        let model = s("orpheus-model");
        assert!(model.running && !model.can_start, "running: no start");
        assert!(!model.can_stop, "Omnex didn't start it: never stopped");
        let api = s("orpheus-api");
        assert!(api.started_by_omnex && api.can_stop);
        let cb = s("chatterbox-api");
        assert!(!cb.running && cb.script.is_none() && !cb.can_start, "no script: no start button");
        let clone = s("clone-model");
        assert!(clone.can_start && clone.script.unwrap().ends_with("start-orpheus-clone-llama-gpu.cmd"), "the GPU script");
        let both = |p: &Path| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("start-orpheus-clone-llama"));
        let st2 = lab_status(Some(lab), &[], &|_| false, &both, true);
        let c2 = st2.servers.iter().find(|x| x.key == "clone-model").unwrap();
        assert!(c2.script.as_deref().unwrap().ends_with("start-orpheus-clone-llama-gpu.cmd"), "the graphics card script wins over the processor one");
        assert_eq!(s("clone-api").waiting_for, vec![8094], "8090 answers, 8094 doesn't");
        let mac = lab_status(Some(lab), &[], &|_| false, &have, false);
        assert!(!mac.applies && mac.servers.iter().all(|x| !x.can_start));
        let row = lab_row(Some(lab), &[8090, 8092], true);
        assert_eq!((row.installed, row.running), (Some(true), Some(true)));
        assert!(row.detail.unwrap().contains("8090, 8092"));
        let none = lab_row(None, &[], true);
        assert_eq!((none.installed, none.running), (Some(false), Some(false)));
    }

    #[test]
    fn starting_needs_the_labs_own_script_and_a_free_port() {
        let lab = Path::new(r"G:\OmnexWork\voicelab");
        let all = |_: &Path| true;
        let script = start_plan("chatterbox-api", Some(lab), &[], &all).unwrap();
        assert_eq!(script, lab.join("start-chatterbox-server.cmd"));
        assert_eq!(start_args(&script), vec!["/d".to_string(), "/c".into(), script.display().to_string()]);
        assert!(start_plan("chatterbox-api", Some(lab), &[8092], &all).unwrap_err().contains("already"));
        assert!(start_plan("chatterbox-api", None, &[], &all).is_err());
        assert!(start_plan("chatterbox-api", Some(lab), &[], &|_| false).unwrap_err().contains("no start script"));
        for bad in ["calc", "../start-orpheus-llama", "start-orpheus-llama.cmd"] {
            assert!(start_plan(bad, Some(lab), &[], &all).is_err(), "{bad}");
        }
        assert!(start_plan("orpheus-model", Some(Path::new(r"G:\a&b\voicelab")), &[], &all).unwrap_err().contains("specially"));
        assert_eq!(stop_args(4242), vec!["/PID", "4242", "/T", "/F"]);
    }

    #[test]
    fn running_services_list_voice_ports_whisper_and_lm_studio() {
        let open = [8081, 8091, 1234];
        let lab = lab_status(Some(Path::new("lab")), &open, &|_| false, &|_| true, true);
        let v = services(&lab, &open, 1234);
        assert_eq!(v.iter().map(|s| s.port).collect::<Vec<_>>(), vec![1234, 8081, 8090, 8091, 8092, 8094, 8095]);
        let by = |p: u16| v.iter().find(|s| s.port == p).unwrap();
        assert!(by(1234).running && !by(1234).can_start && by(1234).item == "lmstudio");
        assert!(by(8081).running && by(8081).item == "whisper-cpp");
        assert!(by(8091).running && !by(8091).can_start);
        assert!(!by(8092).running && by(8092).can_start, "script there, port free");
        let custom = services(&lab, &[5555], 5555);
        assert!(custom.iter().any(|s| s.key == "lmstudio" && s.port == 5555 && s.running), "the port set in Connections");
    }

    #[test]
    fn stopping_refuses_servers_omnex_did_not_start() {
        assert!(!is_ours("orpheus-model"), "nothing is started in tests");
        assert!(stop_check("orpheus-model", &is_ours).unwrap_err().contains("didn't start"));
        assert!(stop_check("orpheus-model", &|_| false).is_err());
        assert_eq!(stop_check("chatterbox-api", &|k| k == "chatterbox-api").unwrap().port, 8092);
        assert!(stop_check("explorer", &|_| true).is_err(), "only the lab's servers");
    }

}
