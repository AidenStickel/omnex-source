//! Starts installed runtimes without a shell. Stop is restricted to this session's starts.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{LazyLock, Mutex},
};
use tauri::{Manager, State};
fn err(s: &str) -> AppError {
    AppError::Invalid(s.into())
}
enum Server {
    Process(Child),
    LmStudio,
}
static SERVERS: LazyLock<Mutex<HashMap<String, Server>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// 5.12 (CORE-27): stops the servers this session started (Ollama, OmniRoute) when Omnex quits; dropping a
/// std Child does not kill it. LM Studio's server belongs to LM Studio and is left alone.
pub fn shutdown() -> usize {
    let Ok(mut servers) = SERVERS.lock() else { return 0 };
    let mut stopped = 0;
    for (_, s) in servers.drain() {
        if let Server::Process(mut child) = s {
            if child.kill().is_ok() {
                stopped += 1;
            }
            let _ = child.wait();
        }
    }
    stopped
}
/// Also finds Node.js for the graded benchmark's code sandbox (evals.rs).
pub(crate) fn binary(provider: &str) -> Option<PathBuf> {
    let name = match (provider, cfg!(windows)) {
        ("node", true) => "node.exe",
        ("node", false) => "node",
        ("ollama", true) => "ollama.exe",
        ("ollama", false) => "ollama",
        ("lmstudio", true) => "lms.exe",
        ("lmstudio", false) => "lms",
        _ => return None,
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).filter(|p| p.is_absolute()).collect())
        .unwrap_or_default();
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        dirs.push(Path::new(&home).join(".lmstudio/bin"));
        dirs.push(Path::new(&home).join(".local/bin"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join("Programs/Ollama"));
    }
    if cfg!(target_os = "macos") {
        dirs.extend([PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")]);
    }
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}
// Resolve only an installed package. Never execute npm, shell shims or archive scripts.
pub(crate) fn omniroute_entry() -> Option<PathBuf> {
    let mut roots = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        roots.push(PathBuf::from(appdata).join("npm/node_modules/omniroute"));
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path).filter(|p| p.is_absolute()) {
            roots.push(dir.join("node_modules/omniroute"));
            if let Some(parent) = dir.parent() { roots.push(parent.join("lib/node_modules/omniroute")); }
        }
    }
    roots.into_iter().flat_map(|root| [root.join("dist/server-ws.mjs"), root.join("dist/server.js"), root.join("app/server.js")])
        .find(|path| path.is_file())
}
fn control_endpoint(db: &Db, provider: &str) -> AppResult<String> {
    if provider != "omniroute" { return crate::local_center::base(db, provider); }
    let def = crate::providers::def(provider).ok_or_else(|| err("This provider is switched off in Omnex."))?;
    let ep = crate::gateway::endpoint(db, def);
    let url = reqwest::Url::parse(&ep).map_err(|_| err("Invalid gateway endpoint."))?;
    if !crate::providers::is_loopback(&ep) || !url.username().is_empty() || url.password().is_some()
        || url.query().is_some() || url.fragment().is_some() {
        return Err(err("Server controls require a loopback endpoint without credentials, query or fragment."));
    }
    Ok(ep.trim_end_matches('/').trim_end_matches("/v1").to_string())
}
#[tauri::command]
pub fn local_server_status(provider: String) -> AppResult<Value> {
    let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
    if let Some(Server::Process(child)) = servers.get_mut(&provider)
        && child.try_wait()?.is_some()
    {
        servers.remove(&provider);
    }
    Ok(json!({"installed":if provider == "omniroute" { binary("node").is_some() && omniroute_entry().is_some() } else { binary(&provider).is_some() },"managed":servers.contains_key(&provider)}))
}
#[tauri::command]
pub async fn local_server_control(app: tauri::AppHandle, provider: String, action: String) -> AppResult<()> {
    if !crate::providers::enabled(&provider) {
        return Err(err("This provider is switched off in Omnex."));
    }
    let ep = control_endpoint(&app.state::<Db>(), &provider)?;
    let url = reqwest::Url::parse(&ep).map_err(|_| err("Invalid endpoint."))?;
    let port = url.port_or_known_default().ok_or_else(|| err("Endpoint needs a port."))?;
    if url.scheme() != "http" || !matches!(url.path(), "" | "/") {
        return Err(err("Server control requires a plain HTTP localhost endpoint without a path."));
    }
    let bin = binary(if provider == "omniroute" { "node" } else { &provider }).ok_or_else(|| err("Runtime not found. Install its CLI first; OmniRoute also needs Node.js."))?;
    if action == "start" {
        if tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_ok() || tokio::net::TcpStream::connect(("::1", port)).await.is_ok()
        {
            return Err(err("A server already uses this port. Manage it in its own application."));
        }
        if provider == "ollama" || provider == "omniroute" {
            let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
            if servers.contains_key(&provider) {
                return Err(err("This server is already managed."));
            }
            let mut c = Command::new(bin);
            if provider == "omniroute" {
                let entry = omniroute_entry().ok_or_else(|| err("Install OmniRoute with npm install -g omniroute first."))?;
                // Direct server ownership avoids orphaning the CLI's child process.
                let config = if cfg!(windows) { std::env::var_os("APPDATA").map(|v| PathBuf::from(v).join("omniroute/.env")) }
                    else { std::env::var_os("HOME").map(|v| PathBuf::from(v).join(".omniroute/.env")) };
                if let Some(config) = config.filter(|p| p.is_file()) { c.arg(format!("--env-file={}", config.display())); }
                c.arg(&entry).current_dir(entry.parent().unwrap())
                    .env("HOSTNAME", "127.0.0.1").env("API_HOST", "127.0.0.1")
                    .env("OMNIROUTE_SERVER_HOST", "127.0.0.1").env("OMNIROUTE_HEADLESS", "1")
                    .env("NODE_ENV", "production");
                for key in ["PORT", "API_PORT", "DASHBOARD_PORT", "OMNIROUTE_PORT"] { c.env(key, port.to_string()); }
            } else { c.arg("serve").env("OLLAMA_HOST", format!("127.0.0.1:{port}")); }
            c.stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                c.creation_flags(0x0800_0000);
            }
            servers.insert(provider.clone(), Server::Process(c.spawn()?));
        } else {
            lms(&bin, &["server", "start", "--port", &port.to_string(), "--bind", "127.0.0.1"]).await?;
            SERVERS
                .lock()
                .map_err(|_| err("Server controller unavailable."))?
                .insert(provider.clone(), Server::LmStudio);
        }
        for _ in 0..30 {
            if tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_ok() {
                return Ok(());
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
        Err(err("Server has not become ready yet. Check the runtime and refresh."))
    } else if action == "stop" {
        if provider == "ollama" || provider == "omniroute" {
            let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
            match servers.get_mut(&provider) {
                Some(Server::Process(child)) => {
                    child.kill()?;
                    let _ = child.wait();
                }
                _ => return Err(err("Omnex did not start this server.")),
            }
            servers.remove(&provider);
            Ok(())
        } else {
            if !SERVERS
                .lock()
                .map_err(|_| err("Server controller unavailable."))?
                .contains_key(&provider)
            {
                return Err(err("Omnex did not start this server."));
            }
            lms(&bin, &["server", "stop"]).await?;
            SERVERS.lock().map_err(|_| err("Server controller unavailable."))?.remove(&provider);
            Ok(())
        }
    } else {
        Err(err("Unknown server action."))
    }
}
async fn lms(bin: &Path, args: &[&str]) -> AppResult<()> {
    let mut command = tokio::process::Command::new(bin);
    command
        .args(args)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        command.creation_flags(0x0800_0000);
    }
    let status = tokio::time::timeout(std::time::Duration::from_secs(30), command.status())
        .await
        .map_err(|_| err("LM Studio command timed out."))??;
    if status.success() {
        Ok(())
    } else {
        Err(err("LM Studio command failed. Check that its daemon is running."))
    }
}
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Profile {
    name: String,
    speed: String,
    usage: String,
}
fn profiles(db: &Db) -> AppResult<Vec<Profile>> {
    serde_json::from_str(&db.setting_get("local.profiles")?.unwrap_or_else(|| "[]".into()))
        .map_err(|_| err("Saved profile data is invalid."))
}
#[tauri::command]
pub fn local_profiles(db: State<'_, Db>) -> AppResult<Vec<Profile>> {
    profiles(&db)
}
#[tauri::command]
pub fn local_profile_save(db: State<'_, Db>, name: String) -> AppResult<()> {
    let name = name.trim();
    if name.is_empty() || name.len() > 60 || name.chars().any(char::is_control) {
        return Err(err("Profile names must be 1–60 characters."));
    }
    let mut all = profiles(&db)?;
    all.retain(|p| p.name != name);
    if all.len() >= 30 {
        return Err(err("Remove an old profile first (maximum 30)."));
    }
    let current = crate::providers::tuning::current();
    all.push(Profile {
        name: name.into(),
        speed: current.speed,
        usage: current.usage,
    });
    db.setting_set(
        "local.profiles",
        &serde_json::to_string(&all).map_err(|_| err("Could not save profile."))?,
    )
}
#[tauri::command]
pub fn local_profile_remove(db: State<'_, Db>, name: String) -> AppResult<()> {
    let mut all = profiles(&db)?;
    all.retain(|p| p.name != name);
    db.setting_set(
        "local.profiles",
        &serde_json::to_string(&all).map_err(|_| err("Could not save profiles."))?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gateway_control_does_not_weaken_cloud_boundary() {
        let db = Db::open_in_memory().unwrap();
        // 5.5: OmniRoute is switched off, so it's unknown everywhere; its definition stays cloud-classified.
        assert!(crate::providers::def("omniroute").is_none());
        assert_eq!(crate::providers::PROVIDERS.iter().find(|p| p.id == "omniroute").unwrap().kind, crate::providers::Kind::Cloud);
        // Switched off: no server control at all (and no panic).
        assert!(control_endpoint(&db, "omniroute").is_err());
        assert!(control_endpoint(&db, "openai").is_err());
        assert!(crate::local_center::base(&db, "omniroute").is_err());
    }

    /// CORE-27: servers Omnex started are killed on quit.
    #[test]
    fn shutdown_kills_managed_servers() {
        let mut c = if cfg!(windows) {
            let mut c = Command::new("cmd");
            c.args(["/c", "ping -n 30 127.0.0.1 >NUL"]);
            c
        } else {
            let mut c = Command::new("sleep");
            c.arg("30");
            c
        };
        let child = c.stdin(Stdio::null()).stdout(Stdio::null()).spawn().unwrap();
        SERVERS.lock().unwrap().insert("test-shutdown".into(), Server::Process(child));
        assert!(shutdown() >= 1);
        assert!(SERVERS.lock().unwrap().is_empty());
    }
}
