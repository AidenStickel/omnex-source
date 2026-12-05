//! 5.8.4 (N131): sync server watchdog. When sync can't reach the server, Omnex
//! looks for the usual causes on the computer that hosts it (Docker stopped,
//! the local server not answering, Tailscale Serve switched off) and offers a
//! one-click repair. On other devices it explains what to check on the host.
//! Deterministic: plain HTTP checks and the Tailscale command line.

use std::path::PathBuf;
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

/// The Tailscale command line, if installed.
pub fn tailscale_bin() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(windows) {
        vec![PathBuf::from(r"C:\Program Files\Tailscale\tailscale.exe"), PathBuf::from(r"C:\Program Files (x86)\Tailscale\tailscale.exe")]
    } else {
        vec![PathBuf::from("/Applications/Tailscale.app/Contents/MacOS/Tailscale"), PathBuf::from("/usr/local/bin/tailscale"), PathBuf::from("/opt/homebrew/bin/tailscale"), PathBuf::from("/usr/bin/tailscale")]
    };
    candidates.into_iter().find(|p| p.exists())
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
    // This computer hosts the server when its own gateway answers, or when it is the server PC and
    // Docker (which runs the server) is here. 5.12 (SRV-20): Docker alone doesn't make a host.
    let host = local_ok || (docker_installed && crate::docker_app::hosts_server(app).await);
    let mut problems = Vec::new();
    if reachable {
        return WatchdogReport { server, reachable, host, problems };
    }
    if host {
        if docker_installed && !docker_running {
            problems.push(Problem { id: "docker".into(), title: "Docker isn't running".into(), detail: "The sync server runs in Docker on this computer. Start Docker Desktop; the server starts with it.".into(), fix: Some("docker".into()) });
        } else if !local_ok && docker_installed {
            problems.push(Problem { id: "local".into(), title: "The sync server isn't answering on this computer".into(), detail: format!("Nothing answers on port {LOCAL_PORT}. Docker may still be starting; wait a minute, or restart the server containers from Docker Desktop."), fix: Some("docker".into()) });
        }
        if local_ok && is_tailnet(&server) {
            // 5.12 (SRV-28): read Serve as JSON and look for the sync server's share (port 8000)
            // itself; another share (ntfy on 8443) doesn't count. SRV-29: with a time limit.
            let serve = match tailscale_bin() {
                Some(b) => crate::server::cmd::run(&b, &crate::server::cmd::args(&["serve", "status", "--json"]), Duration::from_secs(15)).await.ok(),
                None => None,
            };
            match serve {
                None => problems.push(Problem { id: "tailscale".into(), title: "Tailscale isn't installed or running".into(), detail: "Other devices reach your server through Tailscale. Open Tailscale and sign in.".into(), fix: None }),
                Some(o) if !o.ok && { let e = format!("{}{}", o.stdout, o.stderr).to_ascii_lowercase(); e.contains("unable to connect") || e.contains("not running") || e.contains("stopped") } => {
                    problems.push(Problem { id: "tailscale".into(), title: "Tailscale is disconnected".into(), detail: "Open Tailscale and connect; then try Repair again.".into(), fix: Some("tailscale_up".into()) })
                }
                Some(o) if !crate::server::tailscale::parse_serve(&o.stdout).sync_shared => problems.push(Problem { id: "serve".into(), title: "Tailscale Serve is off".into(), detail: format!("The server runs, but Tailscale isn't sharing it with your other devices. Repair turns sharing back on (tailscale serve --bg {LOCAL_PORT})."), fix: Some("serve".into()) }),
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
            // 5.12 (SRV-29): a time limit, so a `tailscale up` waiting for an interactive sign-in
            // can't leave the banner on "Repairing…".
            let args: Vec<String> = if fix == "serve" { vec!["serve".into(), "--bg".into(), "--yes".into(), LOCAL_PORT.to_string()] } else { vec!["up".into(), "--timeout".into(), "20s".into()] };
            let out = crate::server::cmd::run(&bin, &args, Duration::from_secs(30)).await?;
            if !out.ok {
                let msg = out.stderr.trim().to_string();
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
    fn only_the_sync_share_counts_as_serve_on() {
        use crate::server::tailscale::parse_serve;
        let sync = r#"{"Web":{"pc.tail.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8000"}}}}}"#;
        assert!(parse_serve(sync).sync_shared);
        // 5.12 (SRV-28): ntfy on 8443 alone is not the sync server.
        let ntfy = r#"{"Web":{"pc.tail.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:2586"}}}}}"#;
        assert!(!parse_serve(ntfy).sync_shared);
        assert!(!parse_serve("").sync_shared);
    }

    #[test]
    fn spots_tailnet_addresses() {
        assert!(is_tailnet("https://desktop-o4rslts.tail8b74d9.ts.net"));
        assert!(!is_tailnet("https://example.supabase.co"));
        assert!(!is_tailnet("not a url"));
    }
}
