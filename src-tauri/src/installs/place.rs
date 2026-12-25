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
    let folder = join_folder(&base, pkg.map(|p| p.folder).or(voice.map(|b| b.folder)).unwrap_or(id));
    if let Some(msg) = space_problem((env.free)(&folder), pkg.map(|p| p.size_mb).or(voice.map(|b| b.size_mb))) {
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
    Ok(PlaceInfo {
        omnex_installs: voice.is_some() || (pkg.is_some() && (windows || via_server(&id))),
        winget_id: pkg.map(|p| p.winget.to_string()),
        folder_name: pkg.map(|p| p.folder.to_string()).or(voice.map(|b| b.folder.to_string())),
        size_mb: pkg.map(|p| p.size_mb).or(voice.map(|b| b.size_mb)),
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
        return crate::voice_tts::install_bundle(&app, b, &ok, &on_progress).await.map(|p| p.display().to_string());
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
            let _ = on_progress.send(p);
        }
    };
    let folder = install_with(&id, &base, &env, |args| async move { crate::server::cmd::stream(crate::server::cmd::command(&winget, &args), LONG, send).await }).await?;
    let _ = db.audit("installs.install", &format!("{id} → {}", folder.display()));
    let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: format!("{name} is installed. Checking where it went…") });
    Ok(folder.display().to_string())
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

    #[tokio::test]
    async fn already_installed_counts_and_failures_explain() {
        let seen: Seen = Arc::default();
        assert!(install_with("gh", r"N:\Apps", &env(&plenty), fake(seen.clone(), (false, vec!["Found an existing package already installed.".into()]))).await.is_ok());
        let err = install_with("gh", r"N:\Apps", &env(&plenty), fake(seen, (false, vec!["Installer failed with exit code: 1603".into()]))).await.unwrap_err();
        assert!(err.to_string().contains("1603"), "{err}");
    }
}
