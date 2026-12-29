//! Voice control 3: windows and the PC. Closing asks programs to close like clicking X (WM_CLOSE), never kills
//! them; unsaved work is spotted from the title ("*todo.txt - Notepad", "● main.rs - Visual Studio Code") and the
//! window asks first. Windows 11 Notepad tabs aren't separate windows, so they're counted as windows.
//! Anything with EverBetter in its name or path is never found or opened (owner's limit).
//! The desktop sits behind `Desk`, so the rules are tested with a fake.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};

#[derive(Clone, Debug, PartialEq)]
pub struct WinInfo {
    pub id: isize,
    pub title: String,
    pub exe: String,
    pub pid: u32,
    pub own: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpenWin {
    pub id: isize,
    pub title: String,
    pub exe: String,
    pub unsaved: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CloseResult {
    pub closed: usize,
    /// Titles of windows still open after being asked (they show their own "Save?" question).
    pub asking: Vec<String>,
    pub left: usize,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpenApp {
    pub exe: String,
    pub label: String,
    pub count: usize,
}

/// What the desktop can do. The real one uses Windows APIs; tests use a fake.
pub trait Desk: Send + Sync {
    fn windows(&self) -> Vec<WinInfo>;
    fn foreground(&self) -> Option<WinInfo>;
    fn exists(&self, id: isize) -> bool;
    fn close(&self, id: isize) -> Result<(), String>;
    fn focus(&self, id: isize) -> Result<(), String>;
    /// Keys like ["ctrl", "s"] to the window in front.
    fn keys(&self, combo: &[&str]) -> Result<(), String>;
    fn wait(&self, ms: u64);
}

pub const BLOCKED: &str = "everbetter";
pub fn blocked(s: &str) -> bool {
    s.to_lowercase().replace([' ', '-', '_'], "").contains(BLOCKED)
}

fn squash(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// Spoken names that mean another program file.
fn exe_alias(name: &str) -> &str {
    match name {
        "vscode" | "visualstudiocode" | "code" => "code",
        "chrome" | "googlechrome" => "chrome",
        "edge" | "microsoftedge" => "msedge",
        "fileexplorer" | "explorer" | "files" => "explorer",
        "word" | "microsoftword" => "winword",
        "excel" => "excel",
        "calculator" => "calculatorapp",
        "terminal" | "windowsterminal" => "windowsterminal",
        _ => name,
    }
}

/// Whether a window belongs to the app the owner named ("notepad", "note pad", "VS Code", "chrome").
pub fn belongs(name: &str, w: &WinInfo) -> bool {
    let n = squash(name);
    if n.is_empty() || w.own {
        return false;
    }
    let exe = squash(&w.exe);
    let want = exe_alias(&n);
    let app = w.title.rsplit(" - ").next().map(squash).unwrap_or_default();
    exe == want || exe == n || (n.len() >= 4 && exe.starts_with(&n)) || app == n || (n.len() >= 4 && app.contains(&n))
}

/// Unsaved work, from the title: a leading or trailing "*", or the dots VS Code and others use.
pub fn unsaved(title: &str) -> bool {
    let t = title.trim();
    t.starts_with('*') || t.starts_with('●') || t.starts_with('•') || t.ends_with('*') || t.contains(" * ") || t.contains("● ") || t.contains(" • ")
}

/// The app's windows, front first (the desktop lists them top to bottom).
pub fn windows_of(name: &str, list: &[WinInfo]) -> Vec<OpenWin> {
    list.iter().filter(|w| belongs(name, w)).map(|w| OpenWin { id: w.id, title: w.title.clone(), exe: w.exe.clone(), unsaved: unsaved(&w.title) }).collect()
}

/// Programs that are part of Windows itself, never listed or closed.
const SYSTEM: &[&str] = &["textinputhost", "shellexperiencehost", "searchhost", "startmenuexperiencehost", "lockapp", "systemsettingsbroker", "nvidia overlay", "gamebar"];

pub(crate) fn friendly(w: &WinInfo) -> String {
    let tail = w.title.rsplit(" - ").next().unwrap_or(&w.title).trim();
    if w.exe == "applicationframehost" || w.exe.is_empty() {
        return tail.chars().take(30).collect();
    }
    if tail.len() <= 30 && w.title.contains(" - ") {
        return tail.to_string();
    }
    let e = &w.exe;
    let mut c = e.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// "What apps are open?": one row per program with its window count, Omnex and Windows' own left out.
pub fn open_apps(list: &[WinInfo]) -> Vec<OpenApp> {
    let mut out: Vec<OpenApp> = Vec::new();
    for w in list.iter().filter(|w| !w.own && !SYSTEM.contains(&w.exe.as_str())) {
        let key = if w.exe == "applicationframehost" { squash(&friendly(w)) } else { w.exe.clone() };
        match out.iter_mut().find(|a| a.exe == key) {
            Some(a) => a.count += 1,
            None => out.push(OpenApp { exe: key, label: friendly(w), count: 1 }),
        }
    }
    out
}

/// Closes windows. "close": like clicking X. "save": Ctrl+S first, then close. "discard": close, then answer
/// the program's "Save?" question with Don't save (Alt+N) when it shows one.
pub fn close(desk: &dyn Desk, ids: &[isize], mode: &str) -> Result<CloseResult, String> {
    if !["close", "save", "discard"].contains(&mode) {
        return Err("Unknown close mode.".into());
    }
    let known = desk.windows();
    let mut closed = 0;
    let mut asking = Vec::new();
    for &id in ids {
        let Some(w) = known.iter().find(|w| w.id == id && !w.own) else { continue };
        if mode == "save" {
            desk.focus(id)?;
            desk.wait(150);
            desk.keys(&["ctrl", "s"])?;
            desk.wait(500);
        }
        desk.close(id)?;
        desk.wait(450);
        if mode == "discard" && desk.exists(id) && desk.foreground().is_some_and(|f| f.pid == w.pid && f.id != id) {
            desk.keys(&["alt", "n"])?;
            desk.wait(400);
        }
        if desk.exists(id) {
            asking.push(w.title.clone());
        } else {
            closed += 1;
        }
    }
    Ok(CloseResult { closed, left: asking.len(), asking })
}

/// "What's playing?": Spotify's window title ("Artist - Song"), else a YouTube tab's title.
pub fn now_playing(list: &[WinInfo]) -> Option<String> {
    let idle = ["spotify", "spotify premium", "spotify free"];
    if let Some(w) = list.iter().find(|w| w.exe == "spotify" && !idle.contains(&w.title.to_lowercase().as_str()) && w.title.contains(" - ")) {
        return Some(w.title.clone());
    }
    list.iter().find_map(|w| {
        let t = &w.title;
        t.find(" - YouTube").map(|i| t[..i].trim().trim_start_matches(|c: char| c == '(' || c.is_ascii_digit() || c == ')').trim().to_string()).filter(|s| !s.is_empty())
    })
}

/// The window to snap: by name, else the one in front.
pub fn snap(desk: &dyn Desk, name: &str, side: &str) -> Result<String, String> {
    let key = match side {
        "left" => "left",
        "right" => "right",
        _ => return Err("Say left or right.".into()),
    };
    let w = if name.trim().is_empty() { desk.foreground().filter(|w| !w.own) } else { desk.windows().into_iter().find(|w| belongs(name, w)) };
    let w = w.ok_or_else(|| if name.is_empty() { "There's no window in front.".to_string() } else { format!("No {name} window is open.") })?;
    desk.focus(w.id)?;
    desk.wait(120);
    desk.keys(&["win", key])?;
    Ok(format!("Snapped {} to the {side}.", if name.is_empty() { friendly(&w) } else { name.to_string() }))
}

/// "Close everything except Omnex": every app window is asked to close (they can still ask to save).
pub fn close_others(desk: &dyn Desk) -> String {
    let list: Vec<WinInfo> = desk.windows().into_iter().filter(|w| !w.own && !SYSTEM.contains(&w.exe.as_str())).collect();
    for w in &list {
        let _ = desk.close(w.id);
    }
    desk.wait(600);
    let left = list.iter().filter(|w| desk.exists(w.id)).count();
    if left == 0 { format!("Closed {} windows.", list.len()) } else { format!("Asked {} windows to close; {left} are asking whether to save.", list.len()) }
}

/// The newest file in Downloads that is a document (programs and scripts never open by voice).
pub fn latest_download(dir: &Path) -> Option<PathBuf> {
    let rd = std::fs::read_dir(dir).ok()?;
    rd.flatten()
        .filter_map(|e| {
            let p = e.path();
            let m = e.metadata().ok()?;
            (m.is_file() && crate::pc::openable_document(&p) && !blocked(&p.display().to_string()) && !p.extension().is_some_and(|x| x == "crdownload" || x == "part" || x == "tmp")).then(|| (m.modified().ok(), p))
        })
        .max_by_key(|(t, _)| *t)
        .map(|(_, p)| p)
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

fn usual_folders() -> Vec<PathBuf> {
    let Some(h) = home() else { return vec![] };
    ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"].iter().flat_map(|n| [h.join(n), h.join("OneDrive").join(n)]).filter(|p| p.is_dir()).collect()
}

pub fn app_names() -> Vec<String> {
    let mut v: Vec<String> = crate::actions::start_menu_apps().into_iter().map(|(n, _)| n).filter(|n| !n.to_lowercase().contains("uninstall") && !blocked(n)).collect();
    for b in ["Notepad", "Calculator", "Paint", "File Explorer", "Task Manager", "Control Panel"] {
        if !v.iter().any(|x| x.eq_ignore_ascii_case(b)) {
            v.push(b.to_string());
        }
    }
    v.sort();
    v.dedup();
    v
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskRow {
    pub name: String,
    pub free_gb: f64,
    pub total_gb: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PcStatus {
    pub cpu: f32,
    pub mem_used_gb: f64,
    pub mem_total_gb: f64,
    pub gpu: Option<String>,
    pub disks: Vec<DiskRow>,
    pub temp_c: Option<f32>,
}

const GB: f64 = 1_073_741_824.0;

pub fn gpu_say(g: &crate::gpu::Gpu) -> String {
    let mut parts = Vec::new();
    if let Some(l) = g.load {
        parts.push(format!("{} percent busy", l.round()));
    }
    if let (Some(u), Some(t)) = (g.used_mb, g.total_mb) {
        parts.push(format!("{:.1} of {:.0} gigabytes used", u / 1024.0, t / 1024.0));
    }
    if parts.is_empty() { "running".into() } else { parts.join(", ") }
}

// ---------- commands ----------

pub(crate) fn desk() -> real::RealDesk {
    real::RealDesk
}

#[tauri::command]
pub async fn voice3_windows(name: String) -> AppResult<Vec<OpenWin>> {
    Ok(tokio::task::spawn_blocking(move || windows_of(&name, &desk().windows())).await.unwrap_or_default())
}

#[tauri::command]
pub async fn voice3_close(app: AppHandle, ids: Vec<isize>, mode: String) -> AppResult<CloseResult> {
    let r = tokio::task::spawn_blocking(move || close(&desk(), &ids, &mode)).await.map_err(|e| AppError::Invalid(e.to_string()))?.map_err(AppError::Invalid)?;
    let db = app.state::<crate::storage::Db>();
    let _ = db.audit("voice.close", &format!("{} closed, {} asking", r.closed, r.left));
    Ok(r)
}

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PcArgs {
    pub name: String,
    pub side: String,
    pub query: String,
    pub app_name: String,
}

/// The PC questions and actions in one command: open_apps, now_playing, pc_status, latest_download, find_file,
/// snap, close_others, play. Returns JSON (a list, text, or an object).
#[tauri::command]
pub async fn voice3_pc(app: AppHandle, op: String, args: Option<PcArgs>) -> AppResult<serde_json::Value> {
    let a = args.unwrap_or_default();
    let blocking = |f: Box<dyn FnOnce() -> Result<serde_json::Value, String> + Send>| async move { tokio::task::spawn_blocking(f).await.map_err(|e| AppError::Invalid(e.to_string()))?.map_err(AppError::Invalid) };
    let j = |v: serde_json::Value| -> Result<serde_json::Value, String> { Ok(v) };
    match op.as_str() {
        "open_apps" => blocking(Box::new(move || j(serde_json::json!(open_apps(&desk().windows()))))).await,
        "now_playing" => blocking(Box::new(move || j(serde_json::json!(now_playing(&desk().windows()))))).await,
        "snap" => blocking(Box::new(move || snap(&desk(), &a.name, &a.side).map(serde_json::Value::from))).await,
        "close_others" => blocking(Box::new(move || j(serde_json::Value::from(close_others(&desk()))))).await,
        "pc_status" => blocking(Box::new(move || j(serde_json::json!(pc_status())))).await,
        "find_file" => Ok(serde_json::json!(find_file(a.name).await)),
        "latest_download" => latest(&app).map(serde_json::Value::from),
        "play" => play(&app, &a.query, &a.app_name).await.map(serde_json::Value::from),
        _ => Err(AppError::Invalid("Unknown PC question.".into())),
    }
}

fn latest(app: &AppHandle) -> AppResult<String> {
    let dir = home().map(|h| h.join("Downloads")).filter(|d| d.is_dir()).ok_or_else(|| AppError::Invalid("I couldn't find your Downloads folder.".into()))?;
    let Some(p) = latest_download(&dir) else { return Ok("There's no document in Downloads to open.".into()) };
    app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))?;
    Ok(format!("Opened {}.", p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
}

#[derive(Serialize)]
pub struct Found {
    pub name: String,
    pub folder: String,
}

async fn find_file(name: String) -> Option<Found> {
    if blocked(&name) {
        return None;
    }
    let hit = tokio::task::spawn_blocking(move || crate::pc::find_by_name(&usual_folders(), &name, false)).await.unwrap_or(None);
    hit.filter(|p| !blocked(&p.display().to_string())).map(|p| Found {
        name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        folder: p.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
    })
}

fn pc_status() -> PcStatus {
    let hw = crate::localtools::sample();
    let gpu = crate::gpu::read();
    let disks = sysinfo::Disks::new_with_refreshed_list()
        .map(|d| d.iter().filter(|x| x.total_space() > 0).map(|x| DiskRow { name: x.mount_point().display().to_string(), free_gb: x.available_space() as f64 / GB, total_gb: x.total_space() as f64 / GB }).collect())
        .unwrap_or_default();
    PcStatus { cpu: hw.cpu, mem_used_gb: hw.mem_used as f64 / GB, mem_total_gb: hw.mem_total as f64 / GB, gpu: gpu.main().map(gpu_say), disks, temp_c: hw.cpu_temp_c }
}

/// "Play lo-fi": Spotify's search when Spotify is installed (it opens in the app), else a YouTube search.
async fn play(app: &AppHandle, query: &str, app_name: &str) -> AppResult<String> {
    let q = query.trim();
    if q.is_empty() || blocked(q) {
        return Err(AppError::Invalid("Say what to play.".into()));
    }
    let want_youtube = app_name == "youtube";
    let spotify = !want_youtube && tokio::task::spawn_blocking(|| crate::actions::start_menu_apps().iter().any(|(n, _)| n.eq_ignore_ascii_case("spotify"))).await.unwrap_or(false);
    let enc: String = q.chars().map(|c| if c.is_alphanumeric() { c.to_string() } else { format!("%{:02X}", c as u32 & 0xff) }).collect();
    let url = if spotify { format!("spotify:search:{enc}") } else { format!("https://www.youtube.com/results?search_query={enc}") };
    app.opener().open_url(url, None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))?;
    Ok(if spotify { format!("Searching Spotify for {q}.") } else { format!("Searching YouTube for {q}.") })
}

fn wait_ms(ms: u64) {
    std::thread::sleep(Duration::from_millis(ms));
}

pub(crate) mod real {
    use super::*;

    pub struct RealDesk;

    #[cfg(windows)]
    impl Desk for RealDesk {
        fn windows(&self) -> Vec<WinInfo> {
            win::windows()
        }
        fn foreground(&self) -> Option<WinInfo> {
            win::foreground()
        }
        fn exists(&self, id: isize) -> bool {
            win::exists(id)
        }
        fn close(&self, id: isize) -> Result<(), String> {
            win::post_close(id)
        }
        fn focus(&self, id: isize) -> Result<(), String> {
            win::focus(id)
        }
        fn keys(&self, combo: &[&str]) -> Result<(), String> {
            win::keys(combo)
        }
        fn wait(&self, ms: u64) {
            wait_ms(ms)
        }
    }

    #[cfg(target_os = "macos")]
    impl Desk for RealDesk {
        fn windows(&self) -> Vec<WinInfo> {
            crate::camera::mac::desk_windows()
        }
        fn foreground(&self) -> Option<WinInfo> {
            crate::camera::mac::desk_foreground()
        }
        fn exists(&self, id: isize) -> bool {
            crate::camera::mac::desk_exists(id)
        }
        fn close(&self, id: isize) -> Result<(), String> {
            crate::camera::mac::desk_close(id)
        }
        fn focus(&self, id: isize) -> Result<(), String> {
            crate::camera::mac::desk_focus(id)
        }
        fn keys(&self, combo: &[&str]) -> Result<(), String> {
            crate::camera::mac::desk_keys(combo)
        }
        fn wait(&self, ms: u64) {
            wait_ms(ms)
        }
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    impl Desk for RealDesk {
        fn windows(&self) -> Vec<WinInfo> {
            vec![]
        }
        fn foreground(&self) -> Option<WinInfo> {
            None
        }
        fn exists(&self, _: isize) -> bool {
            false
        }
        fn close(&self, _: isize) -> Result<(), String> {
            Err("Closing windows by voice works on Windows.".into())
        }
        fn focus(&self, _: isize) -> Result<(), String> {
            Err("Windows only.".into())
        }
        fn keys(&self, _: &[&str]) -> Result<(), String> {
            Err("Windows only.".into())
        }
        fn wait(&self, ms: u64) {
            wait_ms(ms)
        }
    }

    #[cfg(windows)]
    mod win {
        use super::super::WinInfo;
        use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM};
        use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
        use windows_sys::Win32::UI::WindowsAndMessaging::*;

        fn exe_of(hwnd: HWND) -> (String, u32) {
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            let mut name = String::new();
            unsafe {
                let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if !h.is_null() {
                    let mut buf = [0u16; 520];
                    let mut len = buf.len() as u32;
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0 {
                        let path = String::from_utf16_lossy(&buf[..len as usize]);
                        name = std::path::Path::new(&path).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
                    }
                    CloseHandle(h);
                }
            }
            (name, pid)
        }

        fn title_of(hwnd: HWND) -> String {
            unsafe {
                let n = GetWindowTextLengthW(hwnd);
                if n <= 0 {
                    return String::new();
                }
                let mut buf = vec![0u16; n as usize + 1];
                let got = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
                String::from_utf16_lossy(&buf[..got.max(0) as usize])
            }
        }

        fn info(hwnd: HWND) -> WinInfo {
            let (exe, pid) = exe_of(hwnd);
            WinInfo { id: hwnd as isize, title: title_of(hwnd), exe, pid, own: pid == std::process::id() }
        }

        unsafe extern "system" fn collect(hwnd: HWND, lp: LPARAM) -> i32 {
            let list = unsafe { &mut *(lp as *mut Vec<HWND>) };
            let visible = unsafe { IsWindowVisible(hwnd) } != 0;
            let owned = !unsafe { GetWindow(hwnd, GW_OWNER) }.is_null();
            let tool = (unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOOLWINDOW) != 0;
            if visible && !owned && !tool && unsafe { GetWindowTextLengthW(hwnd) } > 0 {
                list.push(hwnd);
            }
            1
        }

        pub fn windows() -> Vec<WinInfo> {
            let mut list: Vec<HWND> = Vec::new();
            unsafe { EnumWindows(Some(collect), &mut list as *mut Vec<HWND> as LPARAM) };
            list.into_iter().map(info).filter(|w| !w.title.is_empty() && w.title != "Program Manager").collect()
        }

        pub fn foreground() -> Option<WinInfo> {
            let h = unsafe { GetForegroundWindow() };
            (!h.is_null()).then(|| info(h))
        }

        pub fn exists(id: isize) -> bool {
            let h = id as HWND;
            unsafe { IsWindow(h) != 0 && IsWindowVisible(h) != 0 }
        }

        pub fn post_close(id: isize) -> Result<(), String> {
            let h = id as HWND;
            if unsafe { IsWindow(h) } == 0 {
                return Err("That window is gone.".into());
            }
            // Like clicking X: the program can still ask to save. Never a kill.
            unsafe { PostMessageW(h, WM_CLOSE, 0, 0) };
            Ok(())
        }

        fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
            INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
        }

        fn send(inputs: &[INPUT]) -> bool {
            unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) == inputs.len() as u32 }
        }

        pub fn focus(id: isize) -> Result<(), String> {
            let h = id as HWND;
            if unsafe { IsWindow(h) } == 0 {
                return Err("That window is gone.".into());
            }
            unsafe {
                if IsIconic(h) != 0 {
                    ShowWindow(h, SW_RESTORE);
                }
                // Windows only lets the app with the last input bring a window forward; a tap of Alt counts.
                send(&[key(VK_MENU, false), key(VK_MENU, true)]);
                SetForegroundWindow(h);
            }
            Ok(())
        }

        fn vk(name: &str) -> Option<VIRTUAL_KEY> {
            Some(match name {
                "ctrl" => VK_CONTROL,
                "alt" => VK_MENU,
                "shift" => VK_SHIFT,
                "win" => VK_LWIN,
                "left" => VK_LEFT,
                "right" => VK_RIGHT,
                k if k.len() == 1 && k.as_bytes()[0].is_ascii_alphabetic() => k.as_bytes()[0].to_ascii_uppercase() as VIRTUAL_KEY,
                _ => return None,
            })
        }

        pub fn keys(combo: &[&str]) -> Result<(), String> {
            let codes: Vec<VIRTUAL_KEY> = combo.iter().map(|k| vk(k).ok_or_else(|| format!("Unknown key {k}."))).collect::<Result<_, _>>()?;
            let mut inputs: Vec<INPUT> = codes.iter().map(|&c| key(c, false)).collect();
            inputs.extend(codes.iter().rev().map(|&c| key(c, true)));
            if send(&inputs) { Ok(()) } else { Err("Windows didn't take the keys.".into()) }
        }
    }
}
