//! Argus Control (2026-12-27, owner's answers 5, 11, 7c, 12): the PC side of SignalRGB lights, the desktop
//! wallpaper and the game watcher. The window decides what to do (src/lib/argus/control/); these commands only
//! reach this computer.
//!
//! - SignalRGB: its local HTTP API (`127.0.0.1:16038/api/v1/lighting`, turned on in SignalRGB → Settings) for
//!   brightness, on/off, effects and the current effect; its application URL
//!   (`SignalRgbLauncher.exe --url=effect/apply/<name>?<params>&-silentlaunch-`) when the API is off. The host is
//!   always 127.0.0.1; only the SignalRGB paths below can be called.
//! - Games: install folders of Steam, Epic, Riot, EA and GOG (plus the owner's own folders); a running program
//!   inside one of them, other than a launcher or helper, is a game. The folders are found again every 10 minutes.
//! - Home Assistant lives in `argus_control_ha.rs`.

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

// ---------- SignalRGB ----------

pub const RGB_PORT: u16 = 16038;

/// The method, path and body for one SignalRGB API operation, or an error for anything else.
pub fn rgb_request(op: &str, id: Option<&str>, value: Option<i64>) -> Result<(&'static str, String, Option<Value>), String> {
    let base = "/api/v1/lighting";
    Ok(match op {
        "state" => ("GET", base.into(), None),
        "effects" => ("GET", format!("{base}/effects"), None),
        "brightness" => ("PATCH", format!("{base}/global_brightness"), Some(json!({ "global_brightness": value.unwrap_or(100).clamp(0, 100) }))),
        "enabled" => ("PATCH", format!("{base}/enabled"), Some(json!({ "enabled": value.unwrap_or(1) != 0 }))),
        "apply" => {
            let id = id.map(str::trim).filter(|s| !s.is_empty() && s.len() <= 200 && !s.chars().any(char::is_control)).ok_or("Which effect?")?;
            ("POST", format!("{base}/effects/{}/apply", encode(id)), None)
        }
        "next" | "previous" => ("POST", format!("{base}/{op}"), None),
        "shuffle" => ("POST", format!("{base}/shuffle"), None),
        _ => return Err("Unknown SignalRGB operation.".into()),
    })
}

/// Percent-encodes everything except unreserved characters (RFC 3986).
pub fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// An application URL Omnex may hand to SignalRGB's launcher: `effect/apply/<name>?<key>=<value>&…`.
pub fn rgb_url_ok(url: &str) -> bool {
    url.len() <= 600
        && url.starts_with("effect/apply/")
        && url.len() > "effect/apply/".len()
        && url.chars().all(|c| c.is_ascii_alphanumeric() || "%-._~?&=/".contains(c))
        && !url.contains("..")
}

fn rgb_client() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_millis(2500)).build().unwrap_or_default()
}

/// One SignalRGB API call (state, effects, brightness, enabled, apply, next, previous, shuffle).
#[tauri::command]
pub async fn argus_rgb(op: String, id: Option<String>, value: Option<i64>, port: Option<u16>) -> AppResult<Value> {
    let (method, path, body) = rgb_request(&op, id.as_deref(), value).map_err(err)?;
    let port = port.filter(|p| *p >= 1024).unwrap_or(RGB_PORT);
    let url = format!("http://127.0.0.1:{port}{path}");
    let c = rgb_client();
    let mut r = match method {
        "GET" => c.get(&url),
        "PATCH" => c.patch(&url),
        _ => c.post(&url),
    };
    if let Some(b) = body {
        r = r.json(&b);
    }
    let res = r.send().await.map_err(|_| err("SignalRGB's local API isn't answering. Open SignalRGB and turn on its API in Settings, or Omnex uses its effect links."))?;
    let status = res.status();
    let v: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let detail = v["errors"][0]["detail"].as_str().unwrap_or("SignalRGB said no.");
        return Err(err(if status.as_u16() == 403 || status.as_u16() == 402 { "SignalRGB's API needs SignalRGB Pro for that." } else { detail }));
    }
    Ok(v)
}

fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
}

fn rgb_launcher() -> Option<PathBuf> {
    local_app_data().map(|d| d.join("VortxEngine").join("SignalRgbLauncher.exe")).filter(|p| p.is_file())
}

/// Applies an effect through SignalRGB's application URL (works without the API or Pro).
#[tauri::command]
pub fn argus_rgb_url(url: String) -> AppResult<()> {
    if !rgb_url_ok(&url) {
        return Err(err("That SignalRGB link isn't allowed."));
    }
    let exe = rgb_launcher().ok_or_else(|| err("SignalRGB isn't installed on this computer."))?;
    let mut c = std::process::Command::new(exe);
    c.arg(format!("--url={url}")).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c.spawn().map_err(|_| err("SignalRGB's launcher didn't start."))?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RgbInfo {
    pub installed: bool,
    /// Effect names found on disk (SignalRGB's built-in effects and the owner's own).
    pub effects: Vec<String>,
}

/// Effect names (file names without `.html`) in a folder and its subfolders, two levels deep.
pub fn effect_names(dir: &Path, depth: u8, out: &mut Vec<String>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() && depth > 0 {
            effect_names(&p, depth - 1, out);
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("html"))
            && let Some(stem) = p.file_stem().and_then(|s| s.to_str())
            && !out.iter().any(|n| n.eq_ignore_ascii_case(stem))
        {
            out.push(stem.to_string());
        }
    }
}

/// Whether SignalRGB is installed, and its effects on disk.
#[tauri::command]
pub fn argus_rgb_info() -> RgbInfo {
    let mut effects = Vec::new();
    if let Some(root) = local_app_data().map(|d| d.join("VortxEngine"))
        && let Ok(rd) = std::fs::read_dir(&root)
    {
        let mut apps: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("app-"))).collect();
        apps.sort();
        if let Some(app) = apps.last() {
            effect_names(&app.join("Signal-x64").join("Effects"), 2, &mut effects);
        }
    }
    if let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
        effect_names(&home.join("Documents").join("WhirlwindFX").join("Effects"), 2, &mut effects);
    }
    effects.sort_by_key(|s| s.to_lowercase());
    RgbInfo { installed: rgb_launcher().is_some(), effects }
}

// ---------- wallpaper ----------

/// A picture file that may become the wallpaper.
pub fn wallpaper_ok(path: &Path) -> bool {
    path.is_absolute() && path.extension().and_then(|x| x.to_str()).is_some_and(|x| ["jpg", "jpeg", "png", "bmp"].contains(&x.to_ascii_lowercase().as_str()))
}

/// Sets the desktop wallpaper (a protocol step).
#[tauri::command]
pub fn argus_wallpaper_set(path: String) -> AppResult<()> {
    let p = PathBuf::from(path.trim());
    if !wallpaper_ok(&p) || !p.is_file() {
        return Err(err("Pick a JPG, PNG or BMP picture for the wallpaper."));
    }
    set_wallpaper(&p)
}

#[cfg(windows)]
fn set_wallpaper(p: &Path) -> AppResult<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER};
    let mut wide: Vec<u16> = p.as_os_str().encode_wide().collect();
    wide.push(0);
    // SAFETY: `wide` is a NUL-terminated UTF-16 path that outlives the call.
    let ok = unsafe { SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, wide.as_mut_ptr().cast(), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE) };
    if ok == 0 { Err(err("Windows didn't change the wallpaper.")) } else { Ok(()) }
}

#[cfg(not(windows))]
fn set_wallpaper(_p: &Path) -> AppResult<()> {
    Err(err("Changing the wallpaper works on Windows only."))
}

// ---------- games ----------

/// Library paths in Steam's `libraryfolders.vdf` (`"path"  "D:\\SteamLibrary"`).
pub fn steam_libraries(vdf: &str) -> Vec<String> {
    vdf.lines()
        .filter_map(|l| {
            let t = l.trim();
            let rest = t.strip_prefix("\"path\"")?.trim();
            Some(rest.trim_matches('"').replace("\\\\", "\\"))
        })
        .filter(|p| !p.is_empty())
        .collect()
}

/// `InstallLocation` in one of Epic's `.item` manifests.
pub fn epic_location(item: &str) -> Option<String> {
    serde_json::from_str::<Value>(item).ok()?["InstallLocation"].as_str().map(str::to_string).filter(|s| !s.is_empty())
}

/// Launchers, crash reporters, installers and anti-cheat helpers: not the game itself.
pub fn is_helper(exe: &str) -> bool {
    let n = exe.to_ascii_lowercase();
    const EXACT: &[&str] = &[
        "steam.exe", "steamwebhelper.exe", "steamservice.exe", "steamerrorreporter.exe", "epicgameslauncher.exe", "epicwebhelper.exe",
        "riotclientservices.exe", "riotclientux.exe", "riotclientuxrender.exe", "leagueclient.exe", "leagueclientux.exe", "leagueclientuxrender.exe",
        "eadesktop.exe", "eabackgroundservice.exe", "ealocalhostsvc.exe", "galaxyclient.exe", "galaxyclient helper.exe", "galaxycommunication.exe",
    ];
    const PARTS: &[&str] = &["crash", "redist", "setup", "install", "helper", "anticheat", "battleye", "report", "updater", "prereq", "dxsetup", "launcher"];
    EXACT.contains(&n.as_str()) || PARTS.iter().any(|p| n.contains(p))
}

/// The game a program belongs to: the first folder under the install folder it runs from.
pub fn game_of(exe: &Path, roots: &[PathBuf]) -> Option<String> {
    // The file name, split by hand so a Windows path reads the same on every system.
    let full = exe.to_string_lossy();
    let name = full.rsplit(['\\', '/']).next().filter(|s| !s.is_empty())?;
    if is_helper(name) {
        return None;
    }
    // Compared folder by folder, ignoring case (Windows paths), so no byte offsets are needed.
    let parts = |p: &Path| -> Vec<String> { p.to_string_lossy().split(['\\', '/']).filter(|s| !s.is_empty()).map(str::to_lowercase).collect() };
    let exe_parts = parts(exe);
    let exe_orig: Vec<String> = exe.to_string_lossy().split(['\\', '/']).filter(|s| !s.is_empty()).map(str::to_string).collect();
    for r in roots {
        let rp = parts(r);
        if rp.is_empty() || exe_parts.len() <= rp.len() + 1 || exe_parts[..rp.len()] != rp[..] {
            continue;
        }
        let first = exe_orig.get(rp.len()).map(String::as_str).unwrap_or("");
        // A program directly in the root, or a launcher's own folder, isn't a game.
        if first.is_empty() || first.eq_ignore_ascii_case(name) || first.eq_ignore_ascii_case("riot client") {
            continue;
        }
        return Some(first.to_string());
    }
    None
}

/// Install folders of Steam, Epic, Riot, EA and GOG on this computer, plus `extra`.
pub fn game_roots(extra: &[String]) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut add = |p: PathBuf| {
        if p.is_dir() && !out.iter().any(|q| q == &p) {
            out.push(p);
        }
    };
    let drives: Vec<PathBuf> = if cfg!(windows) { (b'C'..=b'Z').map(|d| PathBuf::from(format!("{}:\\", d as char))).filter(|p| p.exists()).collect() } else { Vec::new() };
    let pf86 = std::env::var_os("ProgramFiles(x86)").map(PathBuf::from).unwrap_or_else(|| r"C:\Program Files (x86)".into());
    let pf = std::env::var_os("ProgramFiles").map(PathBuf::from).unwrap_or_else(|| r"C:\Program Files".into());
    // Steam: its libraries, then the usual library names on every drive.
    let mut steam = vec![pf86.join("Steam"), pf.join("Steam")];
    for d in &drives {
        steam.push(d.join("Steam"));
        steam.push(d.join("SteamLibrary"));
    }
    for s in steam.clone() {
        if let Ok(v) = std::fs::read_to_string(s.join("steamapps").join("libraryfolders.vdf")) {
            steam.extend(steam_libraries(&v).into_iter().map(PathBuf::from));
        }
    }
    for s in steam {
        add(s.join("steamapps").join("common"));
    }
    // Epic: every manifest's install folder counts as a root holding that one game (its parent folder).
    let manifests = std::env::var_os("ProgramData").map(PathBuf::from).unwrap_or_else(|| r"C:\ProgramData".into()).join(r"Epic\EpicGamesLauncher\Data\Manifests");
    if let Ok(rd) = std::fs::read_dir(manifests) {
        for e in rd.flatten() {
            if let Ok(t) = std::fs::read_to_string(e.path())
                && let Some(loc) = epic_location(&t)
                && let Some(parent) = Path::new(&loc).parent()
            {
                add(parent.to_path_buf());
            }
        }
    }
    for d in &drives {
        add(d.join("Riot Games"));
        add(d.join("EA Games"));
        add(d.join("GOG Games"));
        add(d.join("Epic Games"));
    }
    add(pf.join("EA Games"));
    add(pf86.join("GOG Galaxy").join("Games"));
    add(pf.join("Epic Games"));
    for x in extra {
        let p = PathBuf::from(x.trim());
        if p.is_absolute() {
            add(p);
        }
    }
    out
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GameSeen {
    pub name: String,
    pub exe: String,
    pub pid: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameScan {
    pub roots: Vec<String>,
    pub running: Option<GameSeen>,
}

/// When the folders were found, for which extra folders, and the folders.
type RootsCache = Option<(Instant, String, Vec<PathBuf>)>;
static ROOTS: LazyLock<Mutex<RootsCache>> = LazyLock::new(|| Mutex::new(None));

fn roots_cached(extra: &[String]) -> Vec<PathBuf> {
    let key = extra.join("|");
    let mut g = ROOTS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, k, r)) = g.as_ref()
        && at.elapsed() < Duration::from_secs(600)
        && *k == key
    {
        return r.clone();
    }
    let r = game_roots(extra);
    *g = Some((Instant::now(), key, r.clone()));
    r
}

/// The game running now (if any) and the folders Omnex watches. `ignore` = program names the owner excluded.
#[tauri::command]
pub async fn argus_game_scan(extra: Option<Vec<String>>, ignore: Option<Vec<String>>) -> AppResult<GameScan> {
    let extra = extra.unwrap_or_default();
    let ignore: Vec<String> = ignore.unwrap_or_default().into_iter().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect();
    crate::error::blocking(move || {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
        let roots = roots_cached(&extra);
        let mut running = None;
        if !roots.is_empty()
            && let Ok(mut sys) = System::new()
        {
            sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
            running = sys.processes().iter().find_map(|(pid, p)| {
                let exe = p.exe()?;
                let file = exe.file_name()?.to_string_lossy().to_lowercase();
                if ignore.iter().any(|i| file == *i || file.trim_end_matches(".exe") == i.trim_end_matches(".exe")) {
                    return None;
                }
                game_of(exe, &roots).map(|name| GameSeen { name, exe: exe.to_string_lossy().into_owned(), pid: pid.as_u32() })
            });
        }
        Ok(GameScan { roots: roots.iter().map(|p| p.to_string_lossy().into_owned()).collect(), running })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgb_requests_only_reach_signalrgb_paths() {
        assert_eq!(rgb_request("state", None, None).unwrap().1, "/api/v1/lighting");
        let (m, p, b) = rgb_request("brightness", None, Some(250)).unwrap();
        assert_eq!((m, p.as_str()), ("PATCH", "/api/v1/lighting/global_brightness"));
        assert_eq!(b.unwrap()["global_brightness"], 100, "clamped to 100");
        assert_eq!(rgb_request("enabled", None, Some(0)).unwrap().2.unwrap()["enabled"], false);
        assert_eq!(rgb_request("apply", Some("Neon Shift.html"), None).unwrap().1, "/api/v1/lighting/effects/Neon%20Shift.html/apply");
        assert_eq!(rgb_request("apply", Some("../../x"), None).unwrap().1, "/api/v1/lighting/effects/..%2F..%2Fx/apply", "slashes are encoded");
        assert!(rgb_request("apply", None, None).is_err());
        assert!(rgb_request("delete", None, None).is_err());
        assert_eq!(rgb_request("next", None, None).unwrap().0, "POST");
    }

    #[test]
    fn effect_links_are_checked() {
        assert!(rgb_url_ok("effect/apply/Solid%20Color?color=%23ff0000&breathe=false&-silentlaunch-"));
        assert!(rgb_url_ok("effect/apply/Rainbow?-silentlaunch-"));
        assert!(!rgb_url_ok("effect/apply/"));
        assert!(!rgb_url_ok("view/dashboard"));
        assert!(!rgb_url_ok("effect/apply/x\" --evil"));
        assert!(!rgb_url_ok("effect/apply/../../x"));
        assert!(!rgb_url_ok("effect/apply/a b"));
    }

    #[test]
    fn steam_and_epic_folders_are_read() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\SteamLibrary\"\n\t}\n}";
        assert_eq!(steam_libraries(vdf), vec![r"C:\Program Files (x86)\Steam".to_string(), r"D:\SteamLibrary".to_string()]);
        assert_eq!(epic_location(r#"{"DisplayName":"Fortnite","InstallLocation":"C:\\Program Files\\Epic Games\\Fortnite"}"#).as_deref(), Some(r"C:\Program Files\Epic Games\Fortnite"));
        assert_eq!(epic_location("not json"), None);
    }

    #[test]
    fn a_game_is_a_program_inside_an_install_folder_but_not_a_launcher() {
        let roots = vec![PathBuf::from(r"D:\SteamLibrary\steamapps\common"), PathBuf::from(r"C:\Riot Games")];
        assert_eq!(game_of(Path::new(r"D:\SteamLibrary\steamapps\common\Cyberpunk 2077\bin\x64\Cyberpunk2077.exe"), &roots).as_deref(), Some("Cyberpunk 2077"));
        assert_eq!(game_of(Path::new(r"d:\steamlibrary\steamapps\common\Hades\Hades.exe"), &roots).as_deref(), Some("Hades"), "any case");
        assert_eq!(game_of(Path::new(r"C:\Riot Games\VALORANT\live\VALORANT.exe"), &roots).as_deref(), Some("VALORANT"));
        assert_eq!(game_of(Path::new(r"C:\Riot Games\Riot Client\RiotClientServices.exe"), &roots), None, "the Riot client");
        assert_eq!(game_of(Path::new(r"C:\Riot Games\League of Legends\LeagueClient.exe"), &roots), None, "League's lobby");
        assert_eq!(game_of(Path::new(r"D:\SteamLibrary\steamapps\common\Hades\UnityCrashHandler64.exe"), &roots), None);
        assert_eq!(game_of(Path::new(r"C:\Windows\notepad.exe"), &roots), None);
        assert!(is_helper("EpicGamesLauncher.exe") && is_helper("EasyAntiCheat_Setup.exe") && !is_helper("eldenring.exe"));
    }

    #[test]
    fn only_pictures_become_the_wallpaper() {
        let abs = if cfg!(windows) { r"C:\Pics\space.JPG" } else { "/pics/space.JPG" };
        assert!(wallpaper_ok(Path::new(abs)));
        assert!(!wallpaper_ok(Path::new("space.jpg")), "relative");
        assert!(!wallpaper_ok(Path::new(if cfg!(windows) { r"C:\x\run.exe" } else { "/x/run.exe" })));
    }

    #[test]
    fn effect_names_come_from_html_files() {
        let d = std::env::temp_dir().join(format!("omnex-rgb-{}", std::process::id()));
        std::fs::create_dir_all(d.join("Static")).unwrap();
        std::fs::write(d.join("Static").join("Solid Color.html"), "x").unwrap();
        std::fs::write(d.join("Static").join("Solid Color.png"), "x").unwrap();
        std::fs::write(d.join("Rainbow.html"), "x").unwrap();
        let mut out = Vec::new();
        effect_names(&d, 2, &mut out);
        out.sort();
        assert_eq!(out, vec!["Rainbow".to_string(), "Solid Color".to_string()]);
        let _ = std::fs::remove_dir_all(d);
    }
}
