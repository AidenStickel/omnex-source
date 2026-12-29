//! 5.11: installing Docker Desktop and Tailscale from Omnex. Windows uses winget (the official
//! packages Docker.DockerDesktop and Tailscale.Tailscale; Windows shows its admin prompt), or, without
//! winget, the official installer downloaded over https and started with an admin prompt. Mac uses
//! Homebrew casks. Progress is read from the installer output and shown as a bar. Docker's license
//! must be accepted in Omnex first.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

use futures_util::StreamExt;
use regex::Regex;
use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Manager, State};

use super::cmd;
use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

const LONG: Duration = Duration::from_secs(45 * 60);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// start, download, verify, install, done
    pub stage: String,
    /// 0–100 when the installer says how far it is.
    pub pct: Option<f64>,
    pub line: String,
}

fn package(id: &str) -> AppResult<(&'static str, &'static str)> {
    match id {
        "docker" => Ok(("Docker.DockerDesktop", "docker")),
        "tailscale" => Ok(("Tailscale.Tailscale", "tailscale")),
        _ => Err(AppError::Invalid("Omnex can install Docker Desktop and Tailscale here.".into())),
    }
}

/// `winget install` for one of the two packages. `--accept-package-agreements` is only passed after
/// the owner accepted the license in Omnex.
pub fn winget_args(id: &str) -> AppResult<Vec<String>> {
    let (pkg, _) = package(id)?;
    Ok(cmd::args(&["install", "--exact", "--id", pkg, "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]))
}

/// The same, into the folder the owner chose on the Installs page (some installers ignore it).
pub fn winget_args_in(id: &str, folder: &Path) -> AppResult<Vec<String>> {
    let mut a = winget_args(id)?;
    a.splice(4..4, ["--location".to_string(), folder.display().to_string()]);
    Ok(a)
}

pub fn brew_args(id: &str) -> AppResult<Vec<String>> {
    let (_, cask) = package(id)?;
    Ok(cmd::args(&["install", "--cask", cask]))
}

/// The official Windows installers (used when winget is missing).
pub fn installer_url(id: &str) -> AppResult<&'static str> {
    match id {
        "docker" => Ok("https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe"),
        "tailscale" => Ok("https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi"),
        _ => Err(AppError::Invalid("Unknown installer.".into())),
    }
}

/// Runs a downloaded installer with an admin prompt and waits for it.
pub fn elevated_args(id: &str, file: &Path) -> AppResult<Vec<String>> {
    let f = file.display().to_string().replace('\'', "''");
    let inner = match id {
        "docker" => format!("Start-Process -FilePath '{f}' -ArgumentList 'install','--quiet','--accept-license' -Verb RunAs -Wait"),
        "tailscale" => format!("Start-Process -FilePath 'msiexec.exe' -ArgumentList '/i','\"{f}\"','/quiet','/norestart' -Verb RunAs -Wait"),
        _ => return Err(AppError::Invalid("Unknown installer.".into())),
    };
    Ok(cmd::args(&["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &inner]))
}

fn unit(u: &str) -> f64 {
    match u {
        "KB" | "kB" => 1e3,
        "MB" => 1e6,
        "GB" => 1e9,
        _ => 1.0,
    }
}

/// Reads one installer output line (winget or Homebrew) into a progress step.
pub fn parse_progress(line: &str) -> Option<Progress> {
    static SIZES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"([\d.]+)\s*(B|KB|kB|MB|GB)\s*/\s*([\d.]+)\s*(B|KB|kB|MB|GB)").expect("size regex"));
    static PCT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\d{1,3}(?:\.\d+)?)\s*%").expect("pct regex"));
    let l = line.trim();
    if l.is_empty() {
        return None;
    }
    let low = l.to_ascii_lowercase();
    let step = |stage: &str, pct: Option<f64>| Some(Progress { stage: stage.into(), pct, line: l.chars().take(200).collect() });
    if low.contains("successfully installed") || low.contains("was successfully installed") {
        return step("done", Some(100.0));
    }
    if let Some(c) = SIZES.captures(l) {
        let done = c[1].parse::<f64>().unwrap_or(0.0) * unit(&c[2]);
        let total = c[3].parse::<f64>().unwrap_or(0.0) * unit(&c[4]);
        if total > 0.0 {
            return step("download", Some((done / total * 100.0).clamp(0.0, 100.0)));
        }
    }
    if low.contains("verified installer hash") {
        return step("verify", None);
    }
    if low.contains("starting package install") || low.contains("installing cask") || low.starts_with("==> installing") {
        return step("install", None);
    }
    if low.contains("downloading") {
        return step("download", None);
    }
    if let Some(c) = PCT.captures(l) {
        return step("download", c[1].parse::<f64>().ok().map(|p| p.clamp(0.0, 100.0)));
    }
    step("info", None)
}

pub(crate) fn winget() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let local = std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Microsoft").join("WindowsApps"));
    crate::installs::find(&["winget.exe"], &[local])
}

fn brew() -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        crate::installs::find(&["brew"], &[Some(PathBuf::from("/opt/homebrew/bin")), Some(PathBuf::from("/usr/local/bin"))])
    } else {
        None
    }
}

/// Omnex can install here (winget or Homebrew, or the Windows installer download).
pub fn installer_available() -> bool {
    cfg!(windows) || brew().is_some()
}

#[tauri::command]
pub fn docker_license_accept(db: State<'_, Db>) -> AppResult<()> {
    db.setting_set(super::docker::LICENSE_SETTING, &now_ms().to_string())?;
    let _ = db.audit("server.docker", "accepted the Docker Subscription Service Agreement in Omnex");
    Ok(())
}

async fn download(url: &str, to: &Path, on: &Channel<Progress>) -> AppResult<()> {
    let resp = reqwest::Client::builder().timeout(LONG).build().map_err(|e| AppError::Invalid(e.to_string()))?.get(url).send().await.map_err(|e| AppError::Invalid(format!("Download failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(AppError::Invalid(format!("Download failed: {}", resp.status())));
    }
    let total = resp.content_length().unwrap_or(0) as f64;
    crate::dltrack::set_total(total as u64);
    let mut got = 0f64;
    let mut last = -1i64;
    let mut file = tokio::fs::File::create(to).await?;
    let mut body = resp.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk.map_err(|e| AppError::Invalid(format!("Download failed: {e}")))?;
        tokio::io::AsyncWriteExt::write_all(&mut file, &chunk).await?;
        crate::dltrack::add(chunk.len() as u64).await?;
        got += chunk.len() as f64;
        let pct = if total > 0.0 { (got / total * 100.0).floor() as i64 } else { -1 };
        if pct != last {
            last = pct;
            let _ = on.send(Progress { stage: "download".into(), pct: (pct >= 0).then_some(pct as f64), line: format!("Downloaded {:.0} MB", got / 1e6) });
        }
    }
    tokio::io::AsyncWriteExt::flush(&mut file).await?;
    Ok(())
}

/// Installs Docker Desktop or Tailscale, streaming progress. Docker needs its license accepted first.
/// `location` is the base folder picked on the Installs page (winget only; checked first).
#[tauri::command]
pub async fn server_install(app: AppHandle, db: State<'_, Db>, id: String, location: Option<String>, on_progress: Channel<Progress>) -> AppResult<()> {
    package(&id)?;
    let spec = crate::dltrack::sources::server(&id, location.as_deref());
    crate::dltrack::track(spec, install_now(app, db, id, location, on_progress)).await
}

async fn install_now(app: AppHandle, db: State<'_, Db>, id: String, location: Option<String>, on_progress: Channel<Progress>) -> AppResult<()> {
    let folder = match location.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
        Some(base) => {
            let root = std::env::var("SystemRoot").ok();
            let ok = crate::installs::place::check_folder(base, cfg!(windows), root.as_deref(), &|p: &Path| p.exists()).map_err(AppError::Invalid)?;
            let pkg = crate::installs::place::package(&id).map(|p| p.folder).unwrap_or("App");
            Some(crate::installs::place::join_folder(&ok, pkg))
        }
        None => None,
    };
    if id == "docker" && db.setting_get(super::docker::LICENSE_SETTING).ok().flatten().is_none_or(|v| v.is_empty()) {
        return Err(AppError::Invalid("Accept Docker's license in Omnex first.".into()));
    }
    let name = if id == "docker" { "Docker Desktop" } else { "Tailscale" };
    let _ = on_progress.send(Progress { stage: "start".into(), pct: Some(0.0), line: format!("Installing {name}. Windows asks for permission once.") });
    let send = |l: &str| {
        if let Some(p) = parse_progress(l) {
            crate::dltrack::percent(p.pct);
            let _ = on_progress.send(p);
        }
    };
    let ok = if let Some(w) = winget() {
        let args = match &folder {
            Some(f) => winget_args_in(&id, f)?,
            None => winget_args(&id)?,
        };
        let (ok, tail) = cmd::stream(cmd::command(&w, &args), LONG, send).await?;
        // winget says "already installed" with a non-zero code when nothing needed doing.
        ok || tail.iter().any(|l| l.to_ascii_lowercase().contains("already installed"))
    } else if let Some(b) = brew() {
        cmd::stream(cmd::command(&b, &brew_args(&id)?), LONG, send).await?.0
    } else if cfg!(windows) {
        let dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("downloads");
        std::fs::create_dir_all(&dir)?;
        let url = installer_url(&id)?;
        let file = dir.join(if id == "docker" { "Docker Desktop Installer.exe" } else { "tailscale-setup.msi" });
        download(url, &file, &on_progress).await?;
        let _ = on_progress.send(Progress { stage: "install".into(), pct: None, line: format!("Running the {name} installer (allow the admin prompt).") });
        let out = cmd::run(Path::new("powershell.exe"), &elevated_args(&id, &file)?, LONG).await?;
        let _ = std::fs::remove_file(&file);
        out.ok
    } else {
        return Err(AppError::Invalid("Install Homebrew (brew.sh) first, or download the app from its website.".into()));
    };
    if !ok {
        return Err(AppError::Invalid(format!("{name} wasn't installed. If Windows asked for permission, choose Yes and try again.")));
    }
    let _ = db.audit("server.install", name);
    let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: if id == "docker" { "Docker Desktop is installed. If Windows asks you to sign out once, do that; then press Start engine.".into() } else { "Tailscale is installed. Now sign in.".into() } });
    super::changed(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_command_lines() {
        assert_eq!(
            winget_args("docker").unwrap(),
            vec!["install", "--exact", "--id", "Docker.DockerDesktop", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]
        );
        assert_eq!(winget_args("tailscale").unwrap()[3], "Tailscale.Tailscale");
        assert!(winget_args("anything-else").is_err());
        let f = Path::new(r"N:\My Apps\Tailscale");
        let a = winget_args_in("tailscale", f).unwrap();
        assert_eq!(&a[..6], &["install", "--exact", "--id", "Tailscale.Tailscale", "--location", &f.display().to_string()]);
        assert!(a.contains(&"--accept-source-agreements".to_string()));
        assert_eq!(brew_args("docker").unwrap(), vec!["install", "--cask", "docker"]);
        assert!(installer_url("docker").unwrap().starts_with("https://desktop.docker.com/"));
        assert!(installer_url("tailscale").unwrap().starts_with("https://pkgs.tailscale.com/"));
        let e = elevated_args("docker", Path::new(r"C:\Users\me\AppData\Roaming\x\Docker Desktop Installer.exe")).unwrap();
        assert!(e.last().unwrap().contains("-Verb RunAs -Wait") && e.last().unwrap().contains("'--accept-license'"));
        let t = elevated_args("tailscale", Path::new(r"C:\it's\tailscale-setup.msi")).unwrap();
        assert!(t.last().unwrap().contains(r"C:\it''s\tailscale-setup.msi"), "quotes in the path are escaped for PowerShell");
    }

    #[test]
    fn reads_winget_and_brew_progress() {
        // Lines as winget prints them (progress redraws with \r; each redraw is a line here).
        let start = parse_progress("Downloading https://desktop.docker.com/win/main/amd64/226753/Docker%20Desktop%20Installer.exe").unwrap();
        assert_eq!((start.stage.as_str(), start.pct), ("download", None));
        let mid = parse_progress("  ██████████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒   250 MB /  500 MB").unwrap();
        assert_eq!((mid.stage.as_str(), mid.pct), ("download", Some(50.0)));
        let kb = parse_progress("  ▒▒▒▒   512 KB / 2.00 MB").unwrap();
        assert!((kb.pct.unwrap() - 25.6).abs() < 1e-9);
        assert_eq!(parse_progress("Successfully verified installer hash").unwrap().stage, "verify");
        assert_eq!(parse_progress("Starting package install...").unwrap().stage, "install");
        let done = parse_progress("Successfully installed").unwrap();
        assert_eq!((done.stage.as_str(), done.pct), ("done", Some(100.0)));
        assert!((parse_progress("##################                     45.2%").unwrap().pct.unwrap() - 45.2).abs() < 1e-9);
        assert_eq!(parse_progress("==> Installing Cask docker").unwrap().stage, "install");
        assert_eq!(parse_progress("🍺  docker was successfully installed!").unwrap().stage, "done");
        assert_eq!(parse_progress("Found Docker Desktop [Docker.DockerDesktop] Version 4.101.0").unwrap().stage, "info");
        assert!(parse_progress("   ").is_none());
    }
}
