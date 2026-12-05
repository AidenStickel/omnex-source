//! 5.5: keeps the private sync server up by opening Docker Desktop when Omnex
//! starts (the server runs in Docker; without it every sync request gets
//! "502 Bad Gateway" from Tailscale Serve). On by default on computers with
//! Docker Desktop installed; device-local setting `device.dockerAutoStart`.
//! 5.11: everything else about Docker lives on the Server page (server/docker.rs).

use std::path::PathBuf;

use serde::Serialize;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const SETTING: &str = "device.dockerAutoStart";

/// Docker Desktop's app, if installed.
pub fn desktop_app() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(windows) {
        ["ProgramFiles", "ProgramW6432", "LOCALAPPDATA"]
            .iter()
            .filter_map(|v| std::env::var_os(v).map(PathBuf::from))
            .flat_map(|d| [d.join("Docker/Docker/Docker Desktop.exe"), d.join("Programs/Docker/Docker/Docker Desktop.exe")])
            .collect()
    } else if cfg!(target_os = "macos") {
        vec![PathBuf::from("/Applications/Docker.app")]
    } else {
        vec![]
    };
    candidates.into_iter().find(|p| p.exists())
}

/// True when Docker Desktop (or its engine backend) is running.
pub fn desktop_running() -> bool {
    let Ok(mut sys) = System::new() else { return false };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().any(|p| {
        let n = p.name().to_string_lossy().to_ascii_lowercase();
        n == "docker desktop.exe" || n == "docker desktop" || n == "com.docker.backend.exe" || n == "com.docker.backend"
    })
}

/// Starts Docker's engine; since 5.11 in the background (`docker desktop start`, no Docker Desktop
/// window). Returns false when it was already running.
pub fn start_desktop() -> AppResult<bool> {
    if desktop_running() {
        return Ok(false);
    }
    crate::server::docker::start_engine_blocking()
}

/// Opens the Docker Desktop app itself: the fallback when its command-line plugin is missing.
pub fn open_desktop_app() -> AppResult<bool> {
    let app = desktop_app().ok_or_else(|| AppError::Invalid("Docker Desktop isn't installed. Install it in Server → Docker.".into()))?;
    let res = if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg("-g").arg("-a").arg(&app).spawn()
    } else {
        std::process::Command::new(&app).spawn()
    };
    res.map_err(|e| AppError::Invalid(format!("Couldn't open Docker Desktop: {e}")))?;
    Ok(true)
}

pub fn enabled(db: &Db) -> bool {
    db.setting_get(SETTING).ok().flatten().as_deref() != Some("0")
}

/// 5.12 (SRV-20): set once this computer has been seen running the Omnex server stack.
pub const HOSTS_SETTING: &str = "device.hostsServer";

/// The host part of a URL without a trailing dot, lowercased (pure, tested).
pub fn url_host(url: &str) -> Option<String> {
    reqwest::Url::parse(url).ok()?.host_str().map(|h| h.trim_end_matches('.').to_ascii_lowercase())
}

/// 5.12 (SRV-20): whether this computer runs the Omnex sync server, not just Docker: it was seen
/// running the stack, the server kit is here, or the sync address is this computer's Tailscale name.
pub async fn hosts_server(app: &AppHandle) -> bool {
    let db = app.state::<Db>();
    if db.setting_get(HOSTS_SETTING).ok().flatten().as_deref() == Some("1") || crate::server::backups::selfhost_dir(&db).await.is_some() {
        return true;
    }
    let Some(server) = url_host(&crate::cloud::server_url(&db)) else { return false };
    let ts = crate::server::tailscale::status().await;
    ts.me.is_some_and(|m| m.dns_name.trim_end_matches('.').eq_ignore_ascii_case(&server))
}

/// Called once at startup, off the main thread.
pub fn autostart(app: &AppHandle) {
    // 5.11: the Server page's tracking (CPU, memory, disk, uptime, incidents) starts with it.
    crate::server::start(app.clone());
    let db = app.state::<Db>();
    if !enabled(&db) || desktop_app().is_none() {
        return;
    }
    // 5.12 (SRV-20): on by default only on the server computer; "1" means the person turned it on.
    let chosen = db.setting_get(SETTING).ok().flatten().as_deref() == Some("1");
    if !chosen && !tauri::async_runtime::block_on(hosts_server(app)) {
        return;
    }
    if let Ok(true) = start_desktop() {
        let _ = db.audit("docker.autostart", "opened Docker Desktop");
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerAppStatus {
    installed: bool,
    running: bool,
    auto_start: bool,
}

#[tauri::command]
pub fn docker_app_status(db: tauri::State<'_, Db>) -> DockerAppStatus {
    DockerAppStatus { installed: desktop_app().is_some(), running: desktop_running(), auto_start: enabled(&db) }
}

#[tauri::command]
pub fn docker_app_set_autostart(db: tauri::State<'_, Db>, enabled: bool) -> AppResult<DockerAppStatus> {
    db.setting_set(SETTING, if enabled { "1" } else { "0" })?;
    Ok(docker_app_status(db))
}

#[tauri::command]
pub fn docker_app_start(db: tauri::State<'_, Db>) -> AppResult<DockerAppStatus> {
    start_desktop()?;
    let _ = db.audit("docker.start", "opened Docker Desktop from Omnex");
    Ok(DockerAppStatus { installed: true, running: true, auto_start: enabled(&db) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_start_is_on_by_default_and_local() {
        let db = Db::open_in_memory().unwrap();
        assert!(enabled(&db));
        db.setting_set(SETTING, "0").unwrap();
        assert!(!enabled(&db));
        assert!(crate::sync::is_local_setting(SETTING), "each computer decides for itself");
        assert!(crate::sync::is_local_setting(HOSTS_SETTING));
    }

    #[test]
    fn compares_server_hosts() {
        assert_eq!(url_host("https://Desktop-X.tail8b74d9.ts.net/").as_deref(), Some("desktop-x.tail8b74d9.ts.net"));
        assert_eq!(url_host("not a url"), None);
    }

    #[test]
    #[ignore = "probes this machine"]
    fn probe_docker_desktop() {
        println!("app={:?} running={}", desktop_app(), desktop_running());
    }
}
