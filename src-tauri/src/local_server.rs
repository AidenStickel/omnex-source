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
    Ollama(Child),
    LmStudio,
}
static SERVERS: LazyLock<Mutex<HashMap<String, Server>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn binary(provider: &str) -> Option<PathBuf> {
    let name = match (provider, cfg!(windows)) {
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
#[tauri::command]
pub fn local_server_status(provider: String) -> AppResult<Value> {
    let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
    if let Some(Server::Ollama(child)) = servers.get_mut(&provider)
        && child.try_wait()?.is_some()
    {
        servers.remove(&provider);
    }
    Ok(json!({"installed":binary(&provider).is_some(),"managed":servers.contains_key(&provider)}))
}
#[tauri::command]
pub async fn local_server_control(app: tauri::AppHandle, provider: String, action: String) -> AppResult<()> {
    let ep = crate::local_center::base(&app.state::<Db>(), &provider)?;
    let url = reqwest::Url::parse(&ep).map_err(|_| err("Invalid endpoint."))?;
    let port = url.port_or_known_default().ok_or_else(|| err("Endpoint needs a port."))?;
    if url.scheme() != "http" || !matches!(url.path(), "" | "/") {
        return Err(err("Server control requires a plain HTTP localhost endpoint without a path."));
    }
    let bin = binary(&provider).ok_or_else(|| err("Runtime CLI not found. Install Ollama or enable the lms CLI in LM Studio first."))?;
    if action == "start" {
        if tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_ok() || tokio::net::TcpStream::connect(("::1", port)).await.is_ok()
        {
            return Err(err("A server already uses this port. Manage it in its own application."));
        }
        if provider == "ollama" {
            let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
            if servers.contains_key(&provider) {
                return Err(err("This server is already managed."));
            }
            let mut c = Command::new(bin);
            c.arg("serve")
                .env("OLLAMA_HOST", format!("127.0.0.1:{port}"))
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                c.creation_flags(0x0800_0000);
            }
            servers.insert(provider.clone(), Server::Ollama(c.spawn()?));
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
        if provider == "ollama" {
            let mut servers = SERVERS.lock().map_err(|_| err("Server controller unavailable."))?;
            match servers.get_mut(&provider) {
                Some(Server::Ollama(child)) => {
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
