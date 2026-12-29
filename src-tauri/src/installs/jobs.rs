//! Installs page (Launcher look): small helpers the downloads queue and the item cards need.
//!
//! - Pause and Cancel stop a verified download that is in progress (Omnex's own downloads only, never a
//!   winget install). The partial file stays, so installing again picks up where it stopped; the SHA-256
//!   check still runs over the whole file.
//! - Show folder reveals the folder detection found for a catalog item (paths come only from detection).
//! - Running services' memory: the process listening on each local port (Windows `netstat -ano`, read
//!   only) and its memory from sysinfo.

use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use tauri::AppHandle;
use tokio::sync::Notify;

use super::InstallStatus;
use crate::error::{AppError, AppResult};

/// The error a stopped install returns; the page treats it as paused or cancelled, not failed.
pub(crate) const STOPPED: &str = "Stopped. The part already downloaded is kept, so installing again picks up where it stopped.";

// ---------- pause / cancel ----------

fn stops() -> &'static Mutex<HashMap<String, Arc<Notify>>> {
    static S: OnceLock<Mutex<HashMap<String, Arc<Notify>>>> = OnceLock::new();
    S.get_or_init(Default::default)
}

/// Only Omnex's own verified downloads can be stopped part-way.
pub(crate) fn can_stop(id: &str) -> bool {
    super::downloads::item(id).is_some() || crate::voice_tts::bundle(id).is_some()
}

/// Runs an install that `installs_stop` can stop. Dropping the download keeps its `.part` file.
pub(crate) async fn stoppable<T>(id: &str, fut: impl Future<Output = AppResult<T>>) -> AppResult<T> {
    let n = Arc::new(Notify::new());
    stops().lock().unwrap_or_else(|e| e.into_inner()).insert(id.to_string(), n.clone());
    let r = tokio::select! {
        r = fut => r,
        _ = n.notified() => Err(AppError::Invalid(STOPPED.into())),
    };
    let mut m = stops().lock().unwrap_or_else(|e| e.into_inner());
    if m.get(id).is_some_and(|x| Arc::ptr_eq(x, &n)) {
        m.remove(id);
    }
    r
}

/// Asks a running download to stop. False when nothing is downloading for that id.
pub(crate) fn stop(id: &str) -> bool {
    match stops().lock().unwrap_or_else(|e| e.into_inner()).get(id) {
        Some(n) => {
            n.notify_one();
            true
        }
        None => false,
    }
}

/// Pause or Cancel on the downloads queue.
#[tauri::command]
pub fn installs_stop(id: String) -> bool {
    can_stop(&id) && stop(&id)
}

// ---------- Show folder ----------

fn detected() -> &'static Mutex<HashMap<String, String>> {
    static D: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    D.get_or_init(Default::default)
}

/// Keeps the paths the last detection found (installs_status).
pub(crate) fn remember_paths(all: &[InstallStatus]) {
    let mut m = detected().lock().unwrap_or_else(|e| e.into_inner());
    m.clear();
    for s in all {
        if let (Some(true), Some(p)) = (s.installed, s.path.as_ref()) {
            m.insert(s.id.clone(), p.clone());
        }
    }
}

/// The folder to show: the detected path itself when it's a folder, else the folder it's in.
pub(crate) fn folder_of(path: &str, is_dir: &dyn Fn(&std::path::Path) -> bool) -> Option<PathBuf> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return None;
    }
    if is_dir(&p) {
        Some(p)
    } else {
        p.parent().map(|x| x.to_path_buf()).filter(|x| !x.as_os_str().is_empty())
    }
}

/// Opens the item's folder in Explorer or Finder. Only paths detection found.
#[tauri::command]
pub fn installs_reveal(app: AppHandle, id: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = detected().lock().unwrap_or_else(|e| e.into_inner()).get(&id).cloned();
    let path = path.ok_or_else(|| AppError::Invalid("Omnex doesn't know where this is installed. Press Check again.".into()))?;
    let dir = folder_of(&path, &|p| p.is_dir()).filter(|d| d.exists()).ok_or_else(|| AppError::Invalid("That folder isn't there any more. Press Check again.".into()))?;
    app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

// ---------- running services' memory ----------

/// Listening TCP ports and their process ids from `netstat -ano -p TCP` output.
pub(crate) fn listening_pids(netstat: &str) -> HashMap<u16, u32> {
    let mut m = HashMap::new();
    for line in netstat.lines() {
        let f: Vec<&str> = line.split_whitespace().collect();
        if f.len() < 5 || !f[0].eq_ignore_ascii_case("TCP") || !f[3].eq_ignore_ascii_case("LISTENING") {
            continue;
        }
        let (Some(port), Ok(pid)) = (f[1].rsplit(':').next().and_then(|p| p.parse::<u16>().ok()), f[4].parse::<u32>()) else { continue };
        if pid != 0 {
            m.entry(port).or_insert(pid);
        }
    }
    m
}

/// Memory (bytes) of the process listening on each of these local ports, where Windows can tell.
#[tauri::command]
pub async fn services_memory(ports: Vec<u16>) -> HashMap<u16, u64> {
    if !cfg!(windows) || ports.is_empty() {
        return HashMap::new();
    }
    let netstat = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| r"C:\Windows".into()).join("System32").join("NETSTAT.EXE");
    let args: Vec<String> = ["-ano", "-p", "TCP"].iter().map(|s| s.to_string()).collect();
    let Ok(Ok(out)) = tokio::time::timeout(std::time::Duration::from_secs(8), crate::server::cmd::command(&netstat, &args).output()).await else {
        return HashMap::new();
    };
    let pids = listening_pids(&String::from_utf8_lossy(&out.stdout));
    let wanted: Vec<(u16, u32)> = ports.iter().filter_map(|p| pids.get(p).map(|pid| (*p, *pid))).collect();
    tauri::async_runtime::spawn_blocking(move || {
        use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
        let list: Vec<Pid> = wanted.iter().map(|(_, pid)| Pid::from_u32(*pid)).collect();
        let Ok(mut sys) = System::new() else { return HashMap::new() };
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&list), true, ProcessRefreshKind::nothing().with_memory());
        wanted.into_iter().filter_map(|(port, pid)| sys.process(Pid::from_u32(pid)).map(|p| (port, p.memory()))).collect()
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    use std::path::Path;
    use std::time::Duration;

    fn block<F: Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap().block_on(f)
    }

    #[test]
    fn a_running_download_stops_when_asked_and_keeps_nothing_registered() {
        block(async {
            let id = "test-stop-a";
            let job = stoppable(id, async {
                tokio::time::sleep(Duration::from_secs(30)).await;
                Ok::<_, AppError>("finished")
            });
            let asker = async {
                tokio::time::sleep(Duration::from_millis(20)).await;
                assert!(stop(id), "it is downloading, so it can be stopped");
            };
            let (r, _) = tokio::join!(job, asker);
            assert_eq!(r.unwrap_err().to_string(), STOPPED);
            assert!(!stop(id), "nothing left to stop");
        });
    }

    #[test]
    fn a_download_that_finishes_returns_its_result_and_unknown_ids_cant_be_stopped() {
        block(async {
            assert_eq!(stoppable("test-stop-b", async { Ok::<_, AppError>(7) }).await.unwrap(), 7);
            assert!(!stop("test-stop-b"));
            assert!(!stop("never-started"));
        });
    }

    #[test]
    fn only_omnex_verified_downloads_can_be_stopped_part_way() {
        assert!(!can_stop("git"), "winget installs aren't stopped part-way");
        assert!(!can_stop("not-in-the-catalog"));
        assert!(can_stop("voice-kokoro"));
    }

    #[test]
    #[cfg(windows)] // Windows paths (CI runs Linux too)
    fn show_folder_uses_the_folder_or_the_folder_a_program_is_in() {
        let dirs = |p: &Path| p == Path::new(r"G:\Tools\whisper.cpp");
        assert_eq!(folder_of(r"G:\Tools\whisper.cpp", &dirs), Some(PathBuf::from(r"G:\Tools\whisper.cpp")));
        assert_eq!(folder_of(r"G:\Tools\Git\cmd\git.exe", &dirs), Some(PathBuf::from(r"G:\Tools\Git\cmd")));
        assert_eq!(folder_of("  ", &dirs), None);
        assert_eq!(folder_of("git.exe", &dirs), None);
    }

    #[test]
    fn detection_paths_are_remembered_only_for_installed_items() {
        let s = |id: &str, installed: Option<bool>, path: Option<&str>| InstallStatus { id: id.into(), installed, path: path.map(Into::into), applies: true, ..Default::default() };
        remember_paths(&[s("a", Some(true), Some(r"G:\A")), s("b", Some(false), Some(r"G:\B")), s("c", Some(true), None)]);
        let m = detected().lock().unwrap().clone();
        assert_eq!(m.get("a").map(String::as_str), Some(r"G:\A"));
        assert!(!m.contains_key("b") && !m.contains_key("c"));
    }

    #[test]
    fn netstat_lines_give_each_listening_port_its_process() {
        let out = "\r\nActive Connections\r\n\r\n  Proto  Local Address          Foreign Address        State           PID\r\n  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1196\r\n  TCP    127.0.0.1:8091         0.0.0.0:0              LISTENING       4242\r\n  TCP    [::]:8090              [::]:0                 LISTENING       5150\r\n  TCP    127.0.0.1:8091         127.0.0.1:50000        ESTABLISHED     4242\r\n  TCP    127.0.0.1:50000        127.0.0.1:8091         ESTABLISHED     77\r\n  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       0\r\n  UDP    0.0.0.0:5353           *:*                                    900\r\n";
        let m = listening_pids(out);
        assert_eq!(m.get(&8091), Some(&4242));
        assert_eq!(m.get(&8090), Some(&5150));
        assert_eq!(m.get(&135), Some(&1196));
        assert!(!m.contains_key(&50000), "only listening sockets");
        assert!(!m.contains_key(&445), "pid 0 is the system");
        assert!(!m.contains_key(&5353), "TCP only");
    }
}
