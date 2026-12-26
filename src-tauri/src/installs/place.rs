//! Installs page: where an app gets installed. The owner picks a drive or folder in a dialog;
//! Omnex installs apps with a winget id from its own list (never a typed id) into that folder
//! with `winget install --location`, as an argument list with no console window. Apps without a
//! winget id keep opening the maker's page. Folders are checked first (existing drive, no control
//! characters, no system folders) and the drive must have room.

use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::server::install::{parse_progress, Progress};
use crate::storage::Db;

/// Per-computer (device.* never syncs): the folder new installs go under.
pub const BASE_SETTING: &str = "device.installs.base";
const LONG: Duration = Duration::from_secs(45 * 60);

/// An app Omnex can install with winget: catalog id, winget id, its folder name, about how much room it takes.
#[derive(Debug)]
pub(crate) struct Package {
    pub id: &'static str,
    pub winget: &'static str,
    pub folder: &'static str,
    pub size_mb: u32,
}

pub(crate) const PACKAGES: &[Package] = &[
    // Omnex's own helpers (Docker and Tailscale install through the Server page's installer).
    Package { id: "docker", winget: "Docker.DockerDesktop", folder: "Docker", size_mb: 4000 },
    Package { id: "tailscale", winget: "Tailscale.Tailscale", folder: "Tailscale", size_mb: 120 },
    Package { id: "ollama", winget: "Ollama.Ollama", folder: "Ollama", size_mb: 4000 },
    Package { id: "lmstudio", winget: "ElementLabs.LMStudio", folder: "LM Studio", size_mb: 1500 },
    Package { id: "git", winget: "Git.Git", folder: "Git", size_mb: 400 },
    Package { id: "claude-cli", winget: "Anthropic.ClaudeCode", folder: "Claude Code", size_mb: 250 },
    Package { id: "node", winget: "OpenJS.NodeJS.LTS", folder: "nodejs", size_mb: 120 },
    // The owner's game and app tools.
    Package { id: "godot", winget: "GodotEngine.GodotEngine", folder: "Godot", size_mb: 200 },
    Package { id: "roblox-studio", winget: "Roblox.RobloxStudio", folder: "Roblox Studio", size_mb: 1500 },
    Package { id: "android-studio", winget: "Google.AndroidStudio", folder: "Android Studio", size_mb: 3000 },
    Package { id: "jdk", winget: "Oracle.JDK.21", folder: "Java", size_mb: 350 },
    Package { id: "vscode", winget: "Microsoft.VisualStudioCode", folder: "Microsoft VS Code", size_mb: 450 },
    Package { id: "visualstudio", winget: "Microsoft.VisualStudio.Community", folder: "Visual Studio", size_mb: 8000 },
    Package { id: "rust", winget: "Rustlang.Rustup", folder: "Rust", size_mb: 1500 },
    Package { id: "python", winget: "Python.PythonInstallManager", folder: "Python", size_mb: 150 },
    Package { id: "gh", winget: "GitHub.cli", folder: "GitHub CLI", size_mb: 60 },
    Package { id: "copilot-cli", winget: "GitHub.Copilot", folder: "GitHub Copilot CLI", size_mb: 150 },
    Package { id: "audacity", winget: "Audacity.Audacity", folder: "Audacity", size_mb: 150 },
    Package { id: "ffmpeg", winget: "Gyan.FFmpeg", folder: "FFmpeg", size_mb: 500 },
    // Voice tools' helpers: uv runs the voice lab's Python servers, Chatterbox needs Python 3.11.
    Package { id: "uv", winget: "astral-sh.uv", folder: "uv", size_mb: 60 },
    Package { id: "python311", winget: "Python.Python.3.11", folder: "Python311", size_mb: 150 },
];

pub(crate) fn package(id: &str) -> Option<&'static Package> {
    PACKAGES.iter().find(|p| p.id == id)
}

/// Docker and Tailscale keep their Server-page installer (license, admin prompt, fallbacks).
pub(crate) fn via_server(id: &str) -> bool {
    matches!(id, "docker" | "tailscale")
}

/// Checks a folder the owner chose. `windows` picks the path rules; `system_root` is %SystemRoot%;
/// `exists` tells whether a drive or volume is there (injected so tests need no real drives).
pub(crate) fn check_folder(raw: &str, windows: bool, system_root: Option<&str>, exists: &dyn Fn(&Path) -> bool) -> Result<PathBuf, String> {
    let p = raw.trim();
    if p.is_empty() {
        return Err("Choose a folder.".into());
    }
    if p.chars().any(char::is_control) {
        return Err("That folder name has hidden control characters.".into());
    }
    if p.chars().count() > 240 {
        return Err("That folder path is too long.".into());
    }
    if windows {
        let p = p.replace('/', "\\");
        if p.starts_with("\\\\") {
            return Err("Pick a folder on a drive of this computer, not a network path.".into());
        }
        let b = p.as_bytes();
        if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || b[2] != b'\\' {
            return Err("Use a full folder path that starts with a drive, like D:\\Apps.".into());
        }
        if p[2..].chars().any(|c| matches!(c, ':' | '"' | '<' | '>' | '|' | '?' | '*')) {
            return Err("Folder names can't contain : \" < > | ? or *.".into());
        }
        let parts: Vec<&str> = p[3..].split('\\').filter(|s| !s.is_empty()).collect();
        if parts.iter().any(|s| *s == "." || *s == "..") {
            return Err("Use the folder's full path without . or .. parts.".into());
        }
        let drive = format!("{}:\\", b[0].to_ascii_uppercase() as char);
        if !exists(Path::new(&drive)) {
            return Err(format!("Drive {} isn't on this computer.", &drive[..2]));
        }
        if parts.is_empty() {
            return Err("Pick a folder on the drive, not the whole drive.".into());
        }
        let low = format!("{}\\{}", &drive[..2], parts.join("\\")).to_ascii_lowercase();
        let mut blocked: Vec<String> = ["windows", "$recycle.bin", "system volume information", "recovery", "perflogs", "programdata\\microsoft", "program files\\windowsapps", "boot"]
            .iter()
            .map(|s| format!("{}\\{s}", drive[..2].to_ascii_lowercase()))
            .collect();
        if let Some(r) = system_root {
            blocked.push(r.trim_end_matches('\\').to_ascii_lowercase());
        }
        if blocked.iter().any(|x| low == *x || low.starts_with(&format!("{x}\\"))) {
            return Err("That's a Windows system folder. Pick another folder.".into());
        }
        Ok(PathBuf::from(format!("{}{}", drive, parts.join("\\"))))
    } else {
        if !p.starts_with('/') {
            return Err("Use a full folder path, like /Applications.".into());
        }
        let parts: Vec<&str> = p.split('/').filter(|s| !s.is_empty()).collect();
        if parts.iter().any(|s| *s == "." || *s == "..") {
            return Err("Use the folder's full path without . or .. parts.".into());
        }
        if parts.is_empty() {
            return Err("Pick a folder, not the whole disk.".into());
        }
        if matches!(parts[0], "System" | "usr" | "bin" | "sbin" | "etc" | "private" | "dev" | "var") {
            return Err("That's a system folder. Pick another folder.".into());
        }
        if parts[0] == "Volumes" && (parts.len() < 2 || !exists(&Path::new("/Volumes").join(parts[1]))) {
            return Err("That drive isn't connected.".into());
        }
        Ok(PathBuf::from(format!("/{}", parts.join("/"))))
    }
}

/// The app's own folder under the chosen base: "D:\Apps" + "Godot" → "D:\Apps\Godot".
pub(crate) fn join_folder(base: &Path, folder: &str) -> PathBuf {
    if base.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(folder)) { base.to_path_buf() } else { base.join(folder) }
}

/// `winget install` into a folder, as separate arguments (a path with spaces stays one argument).
pub(crate) fn winget_install_args(winget_id: &str, folder: &Path) -> Vec<String> {
    let f = folder.display().to_string();
    ["install", "--id", winget_id, "--exact", "--location", &f, "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]
        .iter()
        .map(|s| s.to_string())
        .collect()
}

/// None when there's room (or the size or free space isn't known), else what to tell the owner.
pub(crate) fn space_problem(free: Option<u64>, need_mb: Option<u32>) -> Option<String> {
    let (free, need) = (free?, u64::from(need_mb?) * 1_000_000);
    (free < need).then(|| format!("Not enough space: it needs about {}, and that drive has {} free.", gb(need), gb(free)))
}

fn gb(bytes: u64) -> String {
    if bytes >= 1_000_000_000 { format!("{:.1} GB", bytes as f64 / 1e9) } else { format!("{} MB", bytes / 1_000_000) }
}

/// What the dialog needs to know about this computer.
pub(crate) struct Env<'a> {
    pub windows: bool,
    pub system_root: Option<String>,
    pub exists: &'a (dyn Fn(&Path) -> bool + Sync),
    /// Free bytes on the drive that holds a path.
    pub free: &'a (dyn Fn(&Path) -> Option<u64> + Sync),
}

/// The folder an install would go to, after the checks (shared by the dialog's live check and the install).
pub(crate) fn plan(id: &str, base: &str, env: &Env) -> AppResult<(PathBuf, Option<&'static Package>)> {
    let base = check_folder(base, env.windows, env.system_root.as_deref(), env.exists).map_err(AppError::Invalid)?;
    let pkg = package(id);
    // Voice control's natural voice files download straight from GitHub (voice_tts.rs), not with winget.
    let voice = crate::voice_tts::bundle(id);
    // Local voice-generation tools: verified downloads from GitHub and Hugging Face (voicegen.rs).
    let dl = super::downloads::item(id);
    let folder = match dl {
        Some(g) => super::downloads::target(&base, g),
        None => join_folder(&base, pkg.map(|p| p.folder).or(voice.map(|b| b.folder)).unwrap_or(id)),
    };
    if let Some(msg) = space_problem((env.free)(&folder), pkg.map(|p| p.size_mb).or(voice.map(|b| b.size_mb)).or(dl.map(|g| g.size_mb))) {
        return Err(AppError::Invalid(msg));
    }
    Ok((folder, pkg))
}

/// Installs one catalog app with winget into the chosen folder. `run` gets winget's argument list
/// and returns (succeeded, last output lines); tests pass a fake runner.
pub(crate) async fn install_with<F, Fut>(id: &str, base: &str, env: &Env<'_>, run: F) -> AppResult<PathBuf>
where
    F: FnOnce(Vec<String>) -> Fut,
    Fut: Future<Output = AppResult<(bool, Vec<String>)>>,
{
    let Some(pkg) = package(id).filter(|_| !via_server(id)) else {
        return Err(AppError::Invalid("Omnex installs only the apps on its own list here. Use the maker's page for this one.".into()));
    };
    let (folder, _) = plan(id, base, env)?;
    let (ok, tail) = run(winget_install_args(pkg.winget, &folder)).await?;
    let low: Vec<String> = tail.iter().map(|l| l.to_ascii_lowercase()).collect();
    if ok || low.iter().any(|l| l.contains("already installed") || l.contains("no newer package")) {
        Ok(folder)
    } else {
        let last = tail.last().map(|l| format!(" winget said: {}", l.trim())).unwrap_or_default();
        Err(AppError::Invalid(format!("It wasn't installed.{last} If Windows asked for permission, choose Yes and try again.")))
    }
}

/// The remembered base folder, or this computer's usual app folder.
pub(crate) fn base_or_default(remembered: Option<String>, program_files: Option<String>, windows: bool) -> String {
    remembered.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| {
        if windows { program_files.unwrap_or_else(|| r"C:\Program Files".into()) } else { "/Applications".into() }
    })
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub mount: String,
    pub name: String,
    pub free: u64,
    pub total: u64,
    pub removable: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlaceInfo {
    /// Omnex runs the install itself (winget, or the Server-page installer for Docker and Tailscale).
    pub omnex_installs: bool,
    pub winget_id: Option<String>,
    pub folder_name: Option<String>,
    pub size_mb: Option<u32>,
    pub base: String,
    pub remembered: bool,
    pub drives: Vec<Drive>,
    /// Omnex downloads the files itself from this site and checks their SHA-256 ("GitHub", "Hugging Face").
    pub download_from: Option<String>,
    /// npm packages Omnex installs into npm's global folder (no folder to choose).
    pub npm: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlaceCheck {
    pub folder: Option<String>,
    pub error: Option<String>,
    pub free: Option<u64>,
}

fn drives() -> Vec<Drive> {
    let Ok(disks) = sysinfo::Disks::new_with_refreshed_list() else { return Vec::new() };
    let mut out: Vec<Drive> = Vec::new();
    for d in disks.iter() {
        let mount = d.mount_point().display().to_string();
        if d.total_space() == 0 || out.iter().any(|x| x.mount == mount) {
            continue;
        }
        out.push(Drive { mount, name: d.name().to_string_lossy().into_owned(), free: d.available_space(), total: d.total_space(), removable: d.is_removable() });
    }
    out.sort_by(|a, b| a.mount.cmp(&b.mount));
    out
}

/// Free space on the drive holding `path` (the longest matching mount point).
fn free_for(path: &Path, list: &[Drive]) -> Option<u64> {
    let p = path.display().to_string().to_ascii_lowercase();
    list.iter().filter(|d| p.starts_with(&d.mount.to_ascii_lowercase())).max_by_key(|d| d.mount.len()).map(|d| d.free)
}

fn real_exists(p: &Path) -> bool {
    p.exists()
}

fn with_env<T>(f: impl FnOnce(&Env, &[Drive]) -> T) -> T {
    let list = drives();
    let free = |p: &Path| free_for(p, &list);
    let env = Env { windows: cfg!(windows), system_root: std::env::var("SystemRoot").ok(), exists: &real_exists, free: &free };
    f(&env, &list)
}

fn remembered(db: &Db) -> Option<String> {
    db.setting_get(BASE_SETTING).ok().flatten().filter(|s| !s.trim().is_empty())
}

#[tauri::command]
pub fn installs_place_info(db: State<'_, Db>, id: String) -> AppResult<PlaceInfo> {
    super::download_url(&id).ok_or_else(|| AppError::Invalid("Unknown install.".into()))?;
    let pkg = package(&id);
    let voice = crate::voice_tts::bundle(&id);
    let saved = remembered(&db);
    let windows = cfg!(windows);
    let dl = super::downloads::item(&id).filter(|g| super::downloads::applies(g, windows));
    let npm = super::npm::package(&id);
    Ok(PlaceInfo {
        omnex_installs: voice.is_some() || dl.is_some() || npm.is_some() || (pkg.is_some() && (windows || via_server(&id))),
        npm: npm.map(|p| p.packages.join(" ")),
        winget_id: pkg.map(|p| p.winget.to_string()),
        folder_name: pkg.map(|p| p.folder.to_string()).or(voice.map(|b| b.folder.to_string())).or(dl.map(|g| g.folder.to_string())),
        size_mb: pkg.map(|p| p.size_mb).or(voice.map(|b| b.size_mb)).or(dl.map(|g| g.size_mb)).or(npm.map(|p| p.size_mb)),
        download_from: dl.map(|g| super::downloads::source_name(g).to_string()).or(voice.map(|_| "GitHub".to_string())),
        remembered: saved.is_some(),
        base: base_or_default(saved, std::env::var("ProgramFiles").ok(), windows),
        drives: drives(),
    })
}

/// Live check while the owner picks: the final folder, or why it can't be used.
#[tauri::command]
pub fn installs_place_check(id: String, base: String) -> PlaceCheck {
    with_env(|env, list| match plan(&id, &base, env) {
        Ok((folder, _)) => PlaceCheck { free: free_for(&folder, list), folder: Some(folder.display().to_string()), error: None },
        Err(e) => {
            let folder = check_folder(&base, env.windows, env.system_root.as_deref(), env.exists).ok();
            PlaceCheck { free: folder.as_deref().and_then(|f| free_for(f, list)), folder: None, error: Some(e.to_string()) }
        }
    })
}

/// Remembers the base folder for future installs on this computer (after the same checks).
#[tauri::command]
pub fn installs_place_save(db: State<'_, Db>, base: String) -> AppResult<()> {
    let ok = with_env(|env, _| check_folder(&base, env.windows, env.system_root.as_deref(), env.exists)).map_err(AppError::Invalid)?;
    db.setting_set(BASE_SETTING, &ok.display().to_string())
}

/// Native folder picker for the base folder.
#[tauri::command]
pub async fn installs_pick_folder(app: AppHandle) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let Some(dir) = app.dialog().file().set_title("Where should Omnex install it?").blocking_pick_folder() else { return Ok(None) };
    Ok(Some(dir.into_path().map_err(|e| AppError::Invalid(e.to_string()))?.display().to_string()))
}

/// Installs a catalog app into the chosen folder with winget, streaming progress.
#[tauri::command]
pub async fn installs_install(app: AppHandle, id: String, base: String, remember: bool, on_progress: Channel<Progress>) -> AppResult<String> {
    crate::dltrack::track(crate::dltrack::sources::installs(&id, &base), install_now(app, id, base, remember, on_progress)).await
}

async fn install_now(app: AppHandle, id: String, base: String, remember: bool, on_progress: Channel<Progress>) -> AppResult<String> {
    if let Some(g) = super::downloads::item(&id) {
        // Local voice tools: official download, size and SHA-256 check, then unpack or place. Same folder checks.
        let list = drives();
        let free = |p: &Path| free_for(p, &list);
        let env = Env { windows: cfg!(windows), system_root: std::env::var("SystemRoot").ok(), exists: &real_exists, free: &free };
        let _ = plan(&id, &base, &env)?;
        let ok = check_folder(&base, env.windows, env.system_root.as_deref(), env.exists).map_err(AppError::Invalid)?;
        if remember {
            app.state::<Db>().setting_set(BASE_SETTING, &ok.display().to_string())?;
        }
        return super::jobs::stoppable(&id, super::downloads::install(&app, g, &ok, &on_progress)).await.map(|p| p.display().to_string());
    }
    if super::npm::package(&id).is_some() {
        // Command-line coding agents: npm's global folder (the chosen folder doesn't apply).
        return super::npm::install(&app, &id, &on_progress).await;
    }
    if let Some(b) = crate::voice_tts::bundle(&id) {
        // Natural voice files: official GitHub download, SHA-256 check, unpack. Same folder checks as apps.
        let list = drives();
        let free = |p: &Path| free_for(p, &list);
        let env = Env { windows: cfg!(windows), system_root: std::env::var("SystemRoot").ok(), exists: &real_exists, free: &free };
        let (_, _) = plan(&id, &base, &env)?;
        let ok = check_folder(&base, env.windows, env.system_root.as_deref(), env.exists).map_err(AppError::Invalid)?;
        if remember {
            app.state::<Db>().setting_set(BASE_SETTING, &ok.display().to_string())?;
        }
        return super::jobs::stoppable(&id, crate::voice_tts::install_bundle(&app, b, &ok, &on_progress)).await.map(|p| p.display().to_string());
    }
    if !cfg!(windows) {
        return Err(AppError::Invalid("On a Mac, install it from the maker's page.".into()));
    }
    let Some(winget) = crate::server::install::winget() else {
        return Err(AppError::Invalid("winget (App Installer) isn't on this computer. Install it from the Microsoft Store, or use the maker's page.".into()));
    };
    let name = package(&id).map(|p| p.folder).unwrap_or("the app");
    let list = drives();
    let free = |p: &Path| free_for(p, &list);
    let env = Env { windows: true, system_root: std::env::var("SystemRoot").ok(), exists: &real_exists, free: &free };
    let db = app.state::<Db>();
    if remember {
        let ok = check_folder(&base, true, env.system_root.as_deref(), env.exists).map_err(AppError::Invalid)?;
        db.setting_set(BASE_SETTING, &ok.display().to_string())?;
    }
    let _ = on_progress.send(Progress { stage: "start".into(), pct: Some(0.0), line: format!("Installing {name} with winget. Windows may ask for permission.") });
    let send = |l: &str| {
        if let Some(p) = parse_progress(l) {
            crate::dltrack::percent(p.pct);
            let _ = on_progress.send(p);
        }
    };
    let folder = install_with(&id, &base, &env, |args| async move { crate::server::cmd::stream(crate::server::cmd::command(&winget, &args), LONG, send).await }).await?;
    crate::dltrack::dest(&folder);
    let _ = db.audit("installs.install", &format!("{id} → {}", folder.display()));
    let _ = super::downloads::remember(&db, &id, super::downloads::Record { how: super::downloads::How::Winget, folder: folder.display().to_string(), files: Vec::new(), at: super::downloads::chrono_now() });
    let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: format!("{name} is installed. Checking where it went…") });
    Ok(folder.display().to_string())
}

// ---------- uninstall and move (only what Omnex installed) ----------

/// `winget uninstall` for one app Omnex installed, as separate arguments.
pub(crate) fn winget_uninstall_args(winget_id: &str) -> Vec<String> {
    ["uninstall", "--id", winget_id, "--exact", "--source", "winget", "--silent", "--accept-source-agreements", "--disable-interactivity"].iter().map(|s| s.to_string()).collect()
}

/// What an uninstall would do.
#[derive(Debug, PartialEq)]
pub(crate) enum Removal {
    /// Delete these files (relative to the folder) that Omnex downloaded and placed.
    Files { folder: PathBuf, files: Vec<String> },
    /// Run winget uninstall for this id.
    Winget(&'static str),
    /// Run `npm uninstall --global` for this listed tool.
    Npm(&'static super::npm::NpmPackage),
}

/// Uninstall is offered only for what Omnex installed (its record), and needs the owner's confirmation.
pub(crate) fn removal_plan(id: &str, record: Option<&super::downloads::Record>, confirmed: bool) -> Result<Removal, String> {
    use super::downloads::How;
    let r = record.ok_or("Omnex didn't install this, so it won't uninstall it. Use Windows Settings → Apps or the app's own uninstaller.")?;
    if !confirmed {
        return Err("Confirm the uninstall first.".into());
    }
    match r.how {
        How::Download if super::downloads::item(id).is_some() => Ok(Removal::Files { folder: PathBuf::from(&r.folder), files: r.files.clone() }),
        How::Winget => package(id).filter(|_| !via_server(id)).map(|p| Removal::Winget(p.winget)).ok_or_else(|| "Omnex only uninstalls apps on its own list.".into()),
        How::Download => Err("Omnex only uninstalls files on its own list.".into()),
        How::Npm => super::npm::package(id).map(Removal::Npm).ok_or_else(|| "Omnex only uninstalls npm tools on its own list.".into()),
    }
}

/// Moving to another drive: only files Omnex downloaded (winget apps are uninstalled and installed again).
pub(crate) fn move_plan(id: &str, record: Option<&super::downloads::Record>, base: &str, env: &Env) -> Result<(PathBuf, PathBuf, Vec<String>), String> {
    use super::downloads::How;
    let r = record.ok_or("Omnex didn't install this, so it won't move it.")?;
    if r.how != How::Download {
        return Err("Apps installed with winget or npm can't be moved. Uninstall it, then install it again on the other drive.".into());
    }
    super::downloads::item(id).ok_or("Omnex only moves files on its own list.")?;
    let (to, _) = plan(id, base, env).map_err(|e| e.to_string())?;
    let from = PathBuf::from(&r.folder);
    if from == to {
        return Err("It's already in that folder.".into());
    }
    Ok((from, to, r.files.clone()))
}

/// Uninstalls something Omnex installed; `run` gets winget's arguments (tests pass a fake).
pub(crate) async fn uninstall_with<F, Fut>(id: &str, record: Option<&super::downloads::Record>, confirmed: bool, run: F) -> AppResult<String>
where
    F: FnOnce(Vec<String>) -> Fut,
    Fut: Future<Output = AppResult<(bool, Vec<String>)>>,
{
    match removal_plan(id, record, confirmed).map_err(AppError::Invalid)? {
        Removal::Files { folder, files } => {
            let n = super::downloads::remove_files(&folder, &files).map_err(AppError::Invalid)?;
            Ok(format!("Removed {n} file{} Omnex placed in {}.", if n == 1 { "" } else { "s" }, folder.display()))
        }
        Removal::Npm(p) => {
            let (ok, tail) = run(super::npm::uninstall_args(p)).await?;
            if ok { Ok("Uninstalled.".into()) } else { Err(AppError::Invalid(format!("It wasn't uninstalled.{}", tail.last().map(|l| format!(" npm said: {}", l.trim())).unwrap_or_default()))) }
        }
        Removal::Winget(w) => {
            let (ok, tail) = run(winget_uninstall_args(w)).await?;
            if ok || tail.iter().any(|l| l.to_ascii_lowercase().contains("no installed package")) {
                Ok("Uninstalled.".into())
            } else {
                Err(AppError::Invalid(format!("It wasn't uninstalled.{}", tail.last().map(|l| format!(" winget said: {}", l.trim())).unwrap_or_default())))
            }
        }
    }
}

/// What Omnex installed on this computer (only these can be moved or uninstalled).
#[tauri::command]
pub fn installs_mine(db: State<'_, Db>) -> std::collections::HashMap<String, super::downloads::Record> {
    super::downloads::load_mine(&db)
}

#[tauri::command]
pub async fn installs_uninstall(app: AppHandle, id: String, confirmed: bool) -> AppResult<String> {
    let db = app.state::<Db>();
    let mine = super::downloads::load_mine(&db);
    let npm = mine.get(&id).is_some_and(|r| r.how == super::downloads::How::Npm);
    let msg = uninstall_with(&id, mine.get(&id), confirmed, |args| async move {
        let program = if npm { super::npm::npm_program() } else { crate::server::install::winget() };
        let Some(program) = program else {
            return Err(AppError::Invalid(if npm { "npm (Node.js) isn't on this computer." } else { "winget (App Installer) isn't on this computer." }.into()));
        };
        crate::server::cmd::stream(crate::server::cmd::command(&program, &args), LONG, |_| {}).await
    })
    .await?;
    super::downloads::forget(&db, &id)?;
    let _ = db.audit("installs.uninstall", &id);
    Ok(msg)
}

#[tauri::command]
pub async fn installs_move(app: AppHandle, id: String, base: String, on_progress: Channel<Progress>) -> AppResult<String> {
    let db = app.state::<Db>();
    let mine = super::downloads::load_mine(&db);
    let (from, to, files) = with_env(|env, _| move_plan(&id, mine.get(&id), &base, env)).map_err(AppError::Invalid)?;
    let (f2, t2, l2) = (from.clone(), to.clone(), files.clone());
    let ch = on_progress.clone();
    tauri::async_runtime::spawn_blocking(move || {
        super::downloads::move_files(&f2, &l2, &t2, &|k, n| {
            let _ = ch.send(Progress { stage: "install".into(), pct: Some(k as f64 / n as f64 * 100.0), line: format!("Copied and checked {k} of {n} files") });
        })
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
    .map_err(AppError::Invalid)?;
    let mut rec = mine.get(&id).cloned().ok_or_else(|| AppError::Invalid("Lost track of the install.".into()))?;
    rec.folder = to.display().to_string();
    super::downloads::remember(&db, &id, rec)?;
    let _ = db.audit("installs.move", &format!("{id}: {} → {}", from.display(), to.display()));
    let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: format!("Moved to {}.", to.display()) });
    Ok(to.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn drives_cn(p: &Path) -> bool {
        let s = p.display().to_string().to_ascii_uppercase();
        s == "C:\\" || s == "N:\\"
    }
    fn plenty(_: &Path) -> Option<u64> {
        Some(500_000_000_000)
    }
    fn tiny(_: &Path) -> Option<u64> {
        Some(50_000_000)
    }
    fn env<'a>(free: &'a (dyn Fn(&Path) -> Option<u64> + Sync)) -> Env<'a> {
        Env { windows: true, system_root: Some(r"C:\Windows".into()), exists: &drives_cn, free }
    }
    fn win(p: &str) -> Result<PathBuf, String> {
        check_folder(p, true, Some(r"C:\Windows"), &drives_cn)
    }

    #[test]
    fn accepts_real_folders_including_spaces() {
        assert_eq!(win(r"N:\My Apps\Game Tools").unwrap(), PathBuf::from(r"N:\My Apps\Game Tools"));
        assert_eq!(win("n:/Apps/").unwrap(), PathBuf::from(r"N:\Apps"));
        assert_eq!(win(r"C:\Program Files").unwrap(), PathBuf::from(r"C:\Program Files"));
    }

    #[test]
    fn refuses_bad_or_system_folders() {
        for bad in ["", "   ", r"Apps\Godot", r"\\server\share\apps", r"Q:\Apps", r"N:\", r"C:\Windows", r"c:\windows\System32\x", r"C:\$Recycle.Bin\a", r"N:\System Volume Information", r"C:\ProgramData\Microsoft\Windows", r"N:\Apps\..\Windows", "N:\\Apps\u{7}", r"N:\Ap|ps", r#"N:\"Apps""#, r"N:\Apps:Stream"] {
            assert!(win(bad).is_err(), "should refuse {bad:?}");
        }
    }

    #[test]
    fn mac_paths_follow_mac_rules() {
        let none = |_: &Path| false;
        assert!(check_folder("/Applications", false, None, &none).is_ok());
        assert!(check_folder("/Users/someone/Apps", false, None, &none).is_ok());
        for bad in ["/", "Applications", "/System/Library", "/usr/local", "/Volumes/Missing/Apps", "/Applications/../usr"] {
            assert!(check_folder(bad, false, None, &none).is_err(), "should refuse {bad:?}");
        }
    }

    #[test]
    #[cfg(windows)] // Windows paths (CI runs Linux too)
    fn the_app_gets_its_own_folder_under_the_base() {
        assert_eq!(join_folder(Path::new(r"N:\Apps"), "Godot"), PathBuf::from(r"N:\Apps").join("Godot"));
        assert_eq!(join_folder(Path::new(r"N:\Apps\godot"), "Godot"), PathBuf::from(r"N:\Apps\godot"), "no Godot\\Godot");
    }

    #[test]
    fn remembered_folder_wins_over_the_default() {
        assert_eq!(base_or_default(Some(r"N:\Apps".into()), Some(r"C:\Program Files".into()), true), r"N:\Apps");
        assert_eq!(base_or_default(Some("  ".into()), Some(r"C:\Program Files".into()), true), r"C:\Program Files");
        assert_eq!(base_or_default(None, None, true), r"C:\Program Files");
        assert_eq!(base_or_default(None, None, false), "/Applications");
    }

    #[test]
    fn warns_when_the_drive_is_too_small() {
        assert!(space_problem(Some(100_000_000), Some(200)).is_some_and(|m| m.contains("200 MB") && m.contains("100 MB")));
        assert!(space_problem(Some(10_000_000_000), Some(200)).is_none());
        assert!(space_problem(None, Some(200)).is_none(), "unknown free space doesn't block");
        assert!(space_problem(Some(1), None).is_none(), "unknown size doesn't block");
    }

    #[test]
    fn every_package_is_in_the_catalog_with_a_unique_id() {
        let mut ids: Vec<&str> = PACKAGES.iter().map(|p| p.id).collect();
        ids.sort_unstable();
        let n = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), n);
        for p in PACKAGES {
            assert!(super::super::download_url(p.id).is_some(), "{} isn't a catalog item", p.id);
            assert!(p.winget.contains('.') && !p.winget.contains(char::is_whitespace), "{}", p.winget);
            assert!(p.size_mb > 0 && !p.folder.is_empty());
        }
        assert_eq!(package("docker").unwrap().winget, "Docker.DockerDesktop");
    }

    type Seen = Arc<Mutex<Option<Vec<String>>>>;
    fn fake(seen: Seen, result: (bool, Vec<String>)) -> impl FnOnce(Vec<String>) -> std::future::Ready<AppResult<(bool, Vec<String>)>> {
        move |args| {
            *seen.lock().unwrap() = Some(args);
            std::future::ready(Ok(result))
        }
    }

    #[tokio::test]
    async fn installs_with_an_intact_argument_list() {
        let seen: Seen = Arc::default();
        let folder = install_with("godot", r"N:\My Apps", &env(&plenty), fake(seen.clone(), (true, vec![]))).await.unwrap();
        let want = PathBuf::from(r"N:\My Apps").join("Godot");
        assert_eq!(folder, want);
        let args = seen.lock().unwrap().clone().unwrap();
        assert_eq!(
            args,
            vec!["install", "--id", "GodotEngine.GodotEngine", "--exact", "--location", &want.display().to_string(), "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]
        );
        assert!(args[5].contains(' '), "the path with a space is one argument");
    }

    #[tokio::test]
    async fn refused_paths_never_reach_winget() {
        for bad in [r"C:\Windows\Apps", r"Q:\Apps", r"N:\"] {
            let seen: Seen = Arc::default();
            assert!(install_with("godot", bad, &env(&plenty), fake(seen.clone(), (true, vec![]))).await.is_err(), "{bad}");
            assert!(seen.lock().unwrap().is_none(), "winget ran for {bad}");
        }
    }

    #[tokio::test]
    async fn not_enough_space_stops_the_install() {
        let seen: Seen = Arc::default();
        let err = install_with("android-studio", r"N:\Apps", &env(&tiny), fake(seen.clone(), (true, vec![]))).await.unwrap_err();
        assert!(err.to_string().contains("Not enough space"), "{err}");
        assert!(seen.lock().unwrap().is_none());
    }

    #[tokio::test]
    async fn only_catalog_ids_install() {
        for id in ["Some.Typed.Id", "flutter", "docker", "tailscale", "../git"] {
            let seen: Seen = Arc::default();
            assert!(install_with(id, r"N:\Apps", &env(&plenty), fake(seen.clone(), (true, vec![]))).await.is_err(), "{id}");
            assert!(seen.lock().unwrap().is_none(), "{id}");
        }
    }

    #[test]
    fn voice_tools_plan_into_their_own_subfolder_and_check_space() {
        let (folder, pkg) = plan("whisper-base-en", r"N:\Tools", &env(&plenty)).unwrap();
        assert!(pkg.is_none(), "not a winget app");
        assert_eq!(folder, PathBuf::from(r"N:\Tools").join("whisper.cpp").join("models"));
        assert!(plan("orpheus-ft", r"N:\Tools", &env(&tiny)).unwrap_err().to_string().contains("Not enough space"), "a 2 GB model needs room");
        assert!(plan("orpheus-ft", r"C:\Windows\Tools", &env(&plenty)).is_err(), "system folders are refused");
    }

    #[tokio::test]
    async fn voice_tools_never_go_through_winget() {
        for id in ["whisper-cpp", "orpheus-ft", "chatterbox", "voicelab"] {
            let seen: Seen = Arc::default();
            assert!(install_with(id, r"N:\Apps", &env(&plenty), fake(seen.clone(), (true, vec![]))).await.is_err(), "{id}");
            assert!(seen.lock().unwrap().is_none(), "{id}");
        }
    }

    fn rec(how: super::super::downloads::How, folder: &str, files: &[&str]) -> super::super::downloads::Record {
        super::super::downloads::Record { how, folder: folder.into(), files: files.iter().map(|s| s.to_string()).collect(), at: 0 }
    }

    #[tokio::test]
    async fn uninstall_only_touches_what_omnex_installed_and_asks_first() {
        use super::super::downloads::How;
        let seen: Seen = Arc::default();
        // Not installed by Omnex: refused, winget never runs.
        let err = uninstall_with("gh", None, true, fake(seen.clone(), (true, vec![]))).await.unwrap_err();
        assert!(err.to_string().contains("didn't install"), "{err}");
        // Installed by Omnex with winget but not confirmed: refused.
        let r = rec(How::Winget, r"N:\Apps\GitHub CLI", &[]);
        assert!(uninstall_with("gh", Some(&r), false, fake(seen.clone(), (true, vec![]))).await.unwrap_err().to_string().contains("Confirm"));
        assert!(seen.lock().unwrap().is_none());
        // Confirmed: winget uninstall with the catalog's id.
        assert!(uninstall_with("gh", Some(&r), true, fake(seen.clone(), (true, vec![]))).await.is_ok());
        assert_eq!(seen.lock().unwrap().clone().unwrap(), winget_uninstall_args("GitHub.cli"));
        assert!(winget_uninstall_args("GitHub.cli").contains(&"--exact".to_string()));
        // Docker and Tailscale stay with the Server page.
        assert!(removal_plan("docker", Some(&rec(How::Winget, "x", &[])), true).is_err());
        // A download record lists files; a typed id outside the list is refused.
        assert!(matches!(removal_plan("orpheus-ft", Some(&rec(How::Download, r"N:\T\orpheus", &["orpheus-3b-0.1-ft-Q4_K_M.gguf"])), true), Ok(Removal::Files { .. })));
        assert!(removal_plan("../../etc", Some(&rec(How::Download, "x", &["a"])), true).is_err());
        // npm tools: only listed ones, with npm's uninstall.
        assert!(matches!(removal_plan("opencode", Some(&rec(How::Npm, "x", &[])), true), Ok(Removal::Npm(p)) if p.id == "opencode"));
        assert!(removal_plan("left-pad", Some(&rec(How::Npm, "x", &[])), true).is_err());
    }

    #[test]
    fn moving_is_only_for_downloads_omnex_placed() {
        use super::super::downloads::How;
        let e = env(&plenty);
        assert!(move_plan("orpheus-ft", None, r"N:\New", &e).unwrap_err().contains("didn't install"));
        assert!(move_plan("gh", Some(&rec(How::Winget, r"N:\Apps\GitHub CLI", &[])), r"N:\New", &e).unwrap_err().contains("winget"));
        let r = rec(How::Download, r"C:\Old\orpheus", &["orpheus-3b-0.1-ft-Q4_K_M.gguf"]);
        let (from, to, files) = move_plan("orpheus-ft", Some(&r), r"N:\New", &e).unwrap();
        assert_eq!(from, PathBuf::from(r"C:\Old\orpheus"));
        assert_eq!(to, PathBuf::from(r"N:\New").join("orpheus"));
        assert_eq!(files.len(), 1);
        assert!(move_plan("orpheus-ft", Some(&r), r"C:\Windows\x", &e).is_err(), "system folders refused");
        assert!(move_plan("orpheus-ft", Some(&r), r"N:\New", &env(&tiny)).unwrap_err().contains("space"));
    }

    #[tokio::test]
    async fn already_installed_counts_and_failures_explain() {
        let seen: Seen = Arc::default();
        assert!(install_with("gh", r"N:\Apps", &env(&plenty), fake(seen.clone(), (false, vec!["Found an existing package already installed.".into()]))).await.is_ok());
        let err = install_with("gh", r"N:\Apps", &env(&plenty), fake(seen, (false, vec!["Installer failed with exit code: 1603".into()]))).await.unwrap_err();
        assert!(err.to_string().contains("1603"), "{err}");
    }
}
