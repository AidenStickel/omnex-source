//! 5.8.4 (N131): sync server watchdog. When sync can't reach the server, Omnex
//! looks for the usual causes on the computer that hosts it (Docker stopped,
//! the local server not answering, Tailscale Serve switched off) and offers a
//! one-click repair. On other devices it explains what to check on the host.
//! Deterministic: plain HTTP checks and the Tailscale command line.

use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// The self-host kit's API gateway port (Kong).
const LOCAL_PORT: u16 = 8000;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub id: String,
    pub title: String,
    pub detail: String,
    /// The repair this computer can do (None = explain only).
    pub fix: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchdogReport {
    pub server: String,
    pub reachable: bool,
    /// This computer runs the sync server.
    pub host: bool,
    pub problems: Vec<Problem>,
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// The Tailscale command line, if installed.
pub fn tailscale_bin() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(windows) {
        vec![PathBuf::from(r"C:\Program Files\Tailscale\tailscale.exe"), PathBuf::from(r"C:\Program Files (x86)\Tailscale\tailscale.exe")]
    } else {
        vec![PathBuf::from("/Applications/Tailscale.app/Contents/MacOS/Tailscale"), PathBuf::from("/usr/local/bin/tailscale"), PathBuf::from("/opt/homebrew/bin/tailscale"), PathBuf::from("/usr/bin/tailscale")]
    };
    candidates.into_iter().find(|p| p.exists())
}

/// True when `tailscale serve status` shows something served (pure, for tests).
pub fn serve_is_on(status_text: &str) -> bool {
    let t = status_text.to_ascii_lowercase();
    !t.contains("no serve config") && (t.contains("proxy") || t.contains("https://") || t.contains("|--"))
}

/// Whether the server address is a Tailscale name (served from a computer on the tailnet).
pub fn is_tailnet(url: &str) -> bool {
    reqwest::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.ends_with(".ts.net"))).unwrap_or(false)
}

async fn healthy(url: &str) -> bool {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(6)).build();
    let Ok(client) = client else { return false };
    matches!(client.get(format!("{}/auth/v1/health", url.trim_end_matches('/'))).send().await, Ok(r) if r.status().as_u16() < 500)
}

pub async fn check(app: &AppHandle) -> WatchdogReport {
    let server = crate::cloud::server_url(&app.state::<Db>());
    let reachable = healthy(&server).await;
    let local_ok = healthy(&format!("http://127.0.0.1:{LOCAL_PORT}")).await;
    let docker_installed = crate::docker_app::desktop_app().is_some();
    let docker_running = docker_installed && crate::docker_app::desktop_running();
    // This computer hosts the server when its own gateway answers (or Docker, which runs it, is here).
    let host = local_ok || docker_installed;
    let mut problems = Vec::new();
    if reachable {
        return WatchdogReport { server, reachable, host, problems };
    }
    if host || docker_installed {
        if docker_installed && !docker_running {
            problems.push(Problem { id: "docker".into(), title: "Docker isn't running".into(), detail: "The sync server runs in Docker on this computer. Start Docker Desktop; the server starts with it.".into(), fix: Some("docker".into()) });
        } else if !local_ok && docker_installed {
            problems.push(Problem { id: "local".into(), title: "The sync server isn't answering on this computer".into(), detail: format!("Nothing answers on port {LOCAL_PORT}. Docker may still be starting; wait a minute, or restart the server containers from Docker Desktop."), fix: Some("docker".into()) });
        }
        if local_ok && is_tailnet(&server) {
            let serve = tailscale_bin().and_then(|b| quiet(Command::new(b).args(["serve", "status"])).output().ok()).map(|o| String::from_utf8_lossy(&o.stdout).to_string() + &String::from_utf8_lossy(&o.stderr));
            match serve {
                None => problems.push(Problem { id: "tailscale".into(), title: "Tailscale isn't installed or running".into(), detail: "Other devices reach your server through Tailscale. Open Tailscale and sign in.".into(), fix: None }),
                Some(s) if s.to_ascii_lowercase().contains("unable to connect") || s.to_ascii_lowercase().contains("not running") => {
                    problems.push(Problem { id: "tailscale".into(), title: "Tailscale is disconnected".into(), detail: "Open Tailscale and connect; then try Repair again.".into(), fix: Some("tailscale_up".into()) })
                }
                Some(s) if !serve_is_on(&s) => problems.push(Problem { id: "serve".into(), title: "Tailscale Serve is off".into(), detail: format!("The server runs, but Tailscale isn't sharing it with your other devices. Repair turns sharing back on (tailscale serve --bg {LOCAL_PORT})."), fix: Some("serve".into()) }),
                _ => {}
            }
        }
    } else {
        problems.push(Problem {
            id: "remote".into(),
            title: "Can't reach your sync server".into(),
            detail: if is_tailnet(&server) { "Check that Tailscale is connected on this device and that the computer running the server is on, with Docker and Omnex open. Omnex on that computer can repair it.".into() } else { "Check your internet connection and that the server is running.".into() },
            fix: None,
        });
    }
    if problems.is_empty() {
        problems.push(Problem { id: "unknown".into(), title: "Can't reach your sync server".into(), detail: "The server runs here and Tailscale is sharing it. The address in Server → Sync server may be wrong, or Tailscale is still reconnecting.".into(), fix: None });
    }
    WatchdogReport { server, reachable, host, problems }
}

#[tauri::command]
pub async fn watchdog_check(app: AppHandle) -> AppResult<WatchdogReport> {
    Ok(check(&app).await)
}

/// Runs one repair, then checks again.
#[tauri::command]
pub async fn watchdog_fix(app: AppHandle, fix: String) -> AppResult<WatchdogReport> {
    let db = app.state::<Db>();
    match fix.as_str() {
        "docker" => {
            crate::docker_app::start_desktop()?;
        }
        "serve" | "tailscale_up" => {
            let bin = tailscale_bin().ok_or_else(|| AppError::Invalid("Tailscale isn't installed on this computer.".into()))?;
            let args: Vec<String> = if fix == "serve" { vec!["serve".into(), "--bg".into(), "--yes".into(), LOCAL_PORT.to_string()] } else { vec!["up".into()] };
            let out = tauri::async_runtime::spawn_blocking(move || quiet(Command::new(bin).args(&args)).output())
                .await
                .map_err(|e| AppError::Invalid(e.to_string()))??;
            if !out.status.success() {
                let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(AppError::Invalid(if msg.is_empty() { "Tailscale didn't accept the change. Open Tailscale and check you're signed in.".into() } else { msg }));
            }
        }
        _ => return Err(AppError::Invalid("Unknown repair.".into())),
    }
    let _ = db.audit("sync.repair", &fix);
    tokio::time::sleep(Duration::from_secs(3)).await;
    crate::cloud::sync_now(app.clone());
    Ok(check(&app).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_tailscale_serve_status() {
        assert!(!serve_is_on("No serve config"));
        assert!(serve_is_on("https://desktop.tail.ts.net (tailnet only)\n|-- / proxy http://127.0.0.1:8000"));
        assert!(!serve_is_on(""));
    }

    #[test]
    fn spots_tailnet_addresses() {
        assert!(is_tailnet("https://desktop-o4rslts.tail8b74d9.ts.net"));
        assert!(!is_tailnet("https://example.supabase.co"));
        assert!(!is_tailnet("not a url"));
    }
}
