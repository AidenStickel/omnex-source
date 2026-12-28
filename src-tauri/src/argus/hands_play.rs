//! Argus Hands: games by voice (answer 12). The game list (hands_games.rs, cached 10 minutes), launching one by
//! its id, "start my last game", "is a game in front?", and in-game keys: Xbox Game Bar's "record that"
//! (Win+Alt+G), recording on/off (Win+Alt+R) and screenshot (Win+Alt+PrtScn), Discord's mute and deafen keys (the
//! owner sets them; Discord's defaults are Ctrl+Shift+M and Ctrl+Shift+D), and "what's my FPS" (PresentMon when
//! it's installed; otherwise Argus says it can't and gives the graphics card's load instead).

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::hands_games::{self as games, Game, Launch};
use crate::error::{AppError, AppResult};

pub const LAST_KEY: &str = "argus.lastGame";
pub const MUTE_KEY: &str = "argus.discordMute";
pub const DEAFEN_KEY: &str = "argus.discordDeafen";
pub const FPS_TOOL_KEY: &str = "argus.fpsTool";

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

static CACHE: Mutex<Option<(Instant, Vec<Game>)>> = Mutex::new(None);

pub(crate) fn list(refresh: bool) -> Vec<Game> {
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, g)) = c.as_ref()
        && !refresh
        && at.elapsed() < Duration::from_secs(600)
    {
        return g.clone();
    }
    let g = games::scan_all();
    *c = Some((Instant::now(), g.clone()));
    g
}

/// Every installed game (Steam, Epic, Riot, EA app, GOG Galaxy).
#[tauri::command]
pub async fn argus_games_list(refresh: Option<bool>) -> AppResult<Vec<Game>> {
    tauri::async_runtime::spawn_blocking(move || list(refresh.unwrap_or(false))).await.map_err(|e| err(e.to_string()))
}

/// "Start my last game": the one Argus launched last, else Steam's most recently played.
pub fn last_of<'a>(games: &'a [Game], saved: Option<&str>) -> Option<&'a Game> {
    saved.and_then(|id| games.iter().find(|g| g.id == id)).or_else(|| games.iter().filter(|g| g.last_played.is_some()).max_by_key(|g| g.last_played))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Launched {
    pub id: String,
    pub name: String,
}

fn start(app: &AppHandle, g: &Game) -> Result<(), String> {
    match &g.launch {
        Launch::Url(u) => {
            use tauri_plugin_opener::OpenerExt;
            app.opener().open_url(u, None::<&str>).map_err(|e| e.to_string())
        }
        Launch::Exe { path, args, cwd } => {
            let mut c = std::process::Command::new(path);
            c.args(args);
            if let Some(d) = cwd.as_ref().filter(|d| std::path::Path::new(d).is_dir()) {
                c.current_dir(d);
            }
            c.spawn().map(|_| ()).map_err(|e| format!("Couldn't start {}: {e}", g.name))
        }
        Launch::None => Err(format!("{} can only be started from its own launcher.", g.name)),
    }
}

/// Launches a game from the list by id ("" = the last game).
#[tauri::command]
pub async fn argus_games_launch(app: AppHandle, id: String) -> AppResult<Launched> {
    let all = tauri::async_runtime::spawn_blocking(|| list(false)).await.map_err(|e| err(e.to_string()))?;
    let db = app.state::<crate::storage::Db>();
    let saved = db.setting_get(LAST_KEY).ok().flatten();
    let g = if id.trim().is_empty() { last_of(&all, saved.as_deref()) } else { all.iter().find(|g| g.id == id.trim()) };
    let g = g.ok_or_else(|| err(if id.trim().is_empty() { "I don't know your last game yet." } else { "That game isn't in your library." }))?.clone();
    start(&app, &g).map_err(err)?;
    let _ = db.setting_set(LAST_KEY, &g.id);
    let _ = db.audit("argus.games", &format!("launch {}", g.store));
    Ok(Launched { id: g.id, name: g.name })
}

/// The game in front, if the program in front lives in a game's folder.
#[tauri::command]
pub async fn argus_game_front() -> AppResult<Option<Launched>> {
    let (_, _, exe, _) = super::hands_uia::front();
    if exe.is_empty() {
        return Ok(None);
    }
    let all = tauri::async_runtime::spawn_blocking(|| list(false)).await.map_err(|e| err(e.to_string()))?;
    Ok(games::game_for_exe(&all, &exe).map(|g| Launched { id: g.id.clone(), name: g.name.clone() }))
}

/// The keys for an in-game action. Discord's come from the settings (its defaults otherwise).
pub fn hotkey_for(what: &str, mute: Option<&str>, deafen: Option<&str>) -> Option<String> {
    let pick = |v: Option<&str>, d: &str| v.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(d).to_string();
    Some(match what {
        "clip" => "win+alt+g".into(),
        "record" => "win+alt+r".into(),
        "screenshot" => "win+alt+printscreen".into(),
        "mute" => pick(mute, "ctrl+shift+m"),
        "deafen" => pick(deafen, "ctrl+shift+d"),
        _ => return None,
    })
}

/// Presses an in-game key: "clip", "record", "screenshot", "mute", "deafen". Works over fullscreen games.
#[tauri::command]
pub fn argus_game_hotkey(app: AppHandle, what: String) -> AppResult<String> {
    let db = app.state::<crate::storage::Db>();
    let keys = hotkey_for(&what, db.setting_get(MUTE_KEY).ok().flatten().as_deref(), db.setting_get(DEAFEN_KEY).ok().flatten().as_deref()).ok_or_else(|| err("Unknown game action."))?;
    let codes = super::hands_input::parse_combo(&keys).map_err(err)?;
    press(&codes).map_err(err)?;
    Ok(keys)
}

#[cfg(windows)]
fn press(codes: &[super::hands_input::Vk]) -> Result<(), String> {
    super::hands_input::os::keys(codes)
}

#[cfg(not(windows))]
fn press(_codes: &[super::hands_input::Vk]) -> Result<(), String> {
    Err("Game keys work on Windows for now.".into())
}

/// PresentMon CSV → average frames a second (MsBetweenPresents or msBetweenPresents, the newer FrameTime).
pub fn fps_from_csv(csv: &str) -> Option<f64> {
    let mut lines = csv.lines().filter(|l| !l.trim().is_empty());
    let head: Vec<String> = lines.next()?.split(',').map(|h| h.trim().to_lowercase()).collect();
    let col = head.iter().position(|h| h == "msbetweenpresents" || h == "frametime" || h == "msbetweendisplaychange")?;
    let ms: Vec<f64> = lines.filter_map(|l| l.split(',').nth(col)?.trim().parse::<f64>().ok()).filter(|v| *v > 0.0 && *v < 1000.0).collect();
    if ms.len() < 5 {
        return None;
    }
    Some((1000.0 / (ms.iter().sum::<f64>() / ms.len() as f64) * 10.0).round() / 10.0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fps {
    pub fps: Option<f64>,
    pub gpu_load: Option<f64>,
    pub note: String,
}

fn present_mon(tool: &str, exe_name: &str) -> Option<f64> {
    let mut c = std::process::Command::new(tool);
    c.args(["--process_name", exe_name, "--output_stdout", "--timed", "2", "--terminate_after_timed", "--stop_existing_session", "--no_console_stats"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let out = c.output().ok()?;
    fps_from_csv(&String::from_utf8_lossy(&out.stdout))
}

/// "What's my FPS?": PresentMon (Argus → Hands and games → FPS tool, or on PATH) for 2 seconds on the program in
/// front; without it, an honest "can't" and the graphics card's load.
#[tauri::command]
pub async fn argus_game_fps(app: AppHandle) -> AppResult<Fps> {
    let tool = app.state::<crate::storage::Db>().setting_get(FPS_TOOL_KEY).ok().flatten().filter(|t| !t.trim().is_empty()).unwrap_or_else(|| "PresentMon".into());
    let (_, _, exe, _) = super::hands_uia::front();
    let name = std::path::Path::new(&exe).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let gpu = tauri::async_runtime::spawn_blocking(crate::gpu::read).await.map_err(|e| err(e.to_string()))?;
    let gpu_load = gpu.main().and_then(|g| g.load);
    let fps = if name.is_empty() { None } else { tauri::async_runtime::spawn_blocking(move || present_mon(&tool, &name)).await.ok().flatten() };
    let note = match (fps, gpu_load) {
        (Some(f), _) => format!("About {f:.0} frames a second."),
        (None, Some(l)) => format!("I can't read frames a second on this PC (install PresentMon for that). Your graphics card is at {l:.0}% load."),
        (None, None) => "I can't read frames a second on this PC (install PresentMon for that).".into(),
    };
    Ok(Fps { fps, gpu_load, note })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn g(id: &str, last: Option<i64>) -> Game {
        Game { id: id.into(), name: id.into(), store: "steam".into(), last_played: last, dir: None, launch: Launch::None }
    }

    #[test]
    fn the_last_game_is_the_one_launched_last_else_steams_newest() {
        let all = vec![g("steam:1", Some(100)), g("steam:2", Some(300)), g("epic:x", None)];
        assert_eq!(last_of(&all, Some("epic:x")).map(|g| g.id.as_str()), Some("epic:x"));
        assert_eq!(last_of(&all, Some("gone:1")).map(|g| g.id.as_str()), Some("steam:2"));
        assert_eq!(last_of(&all, None).map(|g| g.id.as_str()), Some("steam:2"));
        assert!(last_of(&[g("epic:x", None)], None).is_none());
    }

    #[test]
    fn in_game_keys() {
        assert_eq!(hotkey_for("clip", None, None).as_deref(), Some("win+alt+g"));
        assert_eq!(hotkey_for("screenshot", None, None).as_deref(), Some("win+alt+printscreen"));
        assert_eq!(hotkey_for("mute", None, None).as_deref(), Some("ctrl+shift+m"), "Discord's default");
        assert_eq!(hotkey_for("mute", Some("ctrl+alt+m"), None).as_deref(), Some("ctrl+alt+m"), "the owner's own key");
        assert_eq!(hotkey_for("deafen", None, Some(" ")).as_deref(), Some("ctrl+shift+d"));
        assert_eq!(hotkey_for("format", None, None), None);
        for w in ["clip", "record", "screenshot", "mute", "deafen"] {
            assert!(super::super::hands_input::parse_combo(&hotkey_for(w, None, None).unwrap()).is_ok(), "{w} parses");
        }
    }

    #[test]
    fn presentmon_csv_gives_average_fps() {
        let csv = "Application,ProcessID,MsBetweenPresents\nvalorant.exe,1,6.94\nvalorant.exe,1,6.94\nvalorant.exe,1,6.95\nvalorant.exe,1,6.93\nvalorant.exe,1,6.94\n";
        assert_eq!(fps_from_csv(csv), Some(144.1));
        assert_eq!(fps_from_csv("Application,FrameTime\nx,16.6\nx,16.7\nx,16.6\nx,16.7\nx,16.65\n"), Some(60.1));
        assert_eq!(fps_from_csv("Application,MsBetweenPresents\nx,16\n"), None, "too few frames");
        assert_eq!(fps_from_csv("no csv here"), None);
    }
}
