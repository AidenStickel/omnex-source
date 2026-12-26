//! Companion (Part 1): the desktop companion's window. Transparent, frameless, always on top, off the taskbar
//! and never taking focus by itself. The window's own code (src/companion/) draws the character, moves the
//! window, and asks here for the cursor, the screen's work area, the window edges it can sit on, whether a
//! full-screen program is in front, the idle time and the program in front. Clicks pass through everywhere
//! except the character (the window toggles `companion_passthrough` from its hit test).

pub mod edges;
pub mod phone;
pub mod play;
pub mod screen_look;
pub mod settings;
pub mod surfaces;

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};
use edges::{Edge, Rect};

pub const LABEL: &str = "omnex-companion";

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    app.state::<crate::storage::Db>().setting_get(key).ok().flatten()
}

/// Opens (or shows) the companion window.
pub fn open(app: &AppHandle) -> AppResult<()> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.show().map_err(err)?;
        return Ok(());
    }
    let (w, h) = settings::window_size(settings::size(setting(app, settings::SIZE_KEY).as_deref()));
    let mut b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?window=companion".into()))
        .title("Omnex companion")
        .inner_size(w, h)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(true);
    // Where it was last (its foot), else bottom right of the main screen.
    let area = app.primary_monitor().ok().flatten().map(|m| {
        let s = m.scale_factor();
        let wa = m.work_area();
        (wa.position.x as f64 / s, wa.position.y as f64 / s, (wa.position.x as f64 + wa.size.width as f64) / s, (wa.position.y as f64 + wa.size.height as f64) / s)
    });
    if let Some(area) = area {
        let (fx, fy) = settings::parse_pos(setting(app, settings::POS_KEY).as_deref()).unwrap_or((area.2 - 220.0, area.3));
        let (x, y) = settings::clamp_window(fx - w / 2.0, fy - h + 8.0, w, h, area);
        b = b.position(x, y);
    }
    b.build().map_err(err)?;
    Ok(())
}

/// At launch: opens the companion when the Companion page switched it on.
pub fn start(app: &AppHandle) {
    if !settings::is_on(setting(app, settings::ON_KEY).as_deref()) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(2500)).await;
        if let Err(e) = open(&app) {
            eprintln!("companion: {e}");
        }
    });
}

/// "Companion on" / off from the page (and "Test it").
#[tauri::command]
pub async fn companion_show(app: AppHandle, on: bool) -> AppResult<()> {
    if on {
        return open(&app);
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        w.close().map_err(err)?;
    }
    Ok(())
}

/// Hides or shows the window without closing it (full-screen programs, "only while voice is on").
#[tauri::command]
pub fn companion_visible(window: WebviewWindow, visible: bool) -> AppResult<()> {
    if visible { window.show() } else { window.hide() }.map_err(err)
}

/// Moves (and sizes) the companion window, logical pixels.
#[tauri::command]
pub fn companion_place(window: WebviewWindow, x: f64, y: f64, w: Option<f64>, h: Option<f64>) -> AppResult<()> {
    if let (Some(w), Some(h)) = (w, h) {
        let cur = window.inner_size().map_err(err)?;
        let s = window.scale_factor().unwrap_or(1.0);
        if ((cur.width as f64 / s) - w).abs() > 0.5 || ((cur.height as f64 / s) - h).abs() > 0.5 {
            window.set_size(tauri::LogicalSize::new(w, h)).map_err(err)?;
        }
    }
    window.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)
}

/// Clicks go through the window (true) or reach it (false: the mouse is on the character or its bubble).
#[tauri::command]
pub fn companion_passthrough(window: WebviewWindow, ignore: bool) -> AppResult<()> {
    window.set_ignore_cursor_events(ignore).map_err(err)
}

/// Lets the window take the keyboard (the type box), or gives focus back.
#[tauri::command]
pub fn companion_focus(window: WebviewWindow, on: bool) -> AppResult<()> {
    if on {
        window.set_focus().map_err(err)?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cursor {
    /// The mouse, logical screen px.
    pub cx: f64,
    pub cy: f64,
    /// The window's top-left, logical screen px.
    pub wx: f64,
    pub wy: f64,
    pub scale: f64,
    /// Work area of the screen the window is on (without the taskbar): left, top, right, bottom.
    pub area: [f64; 4],
}

/// Where the mouse and the window are, and the work area (called ~20 times a second).
#[tauri::command]
pub fn companion_cursor(app: AppHandle, window: WebviewWindow) -> AppResult<Cursor> {
    let s = window.scale_factor().unwrap_or(1.0);
    let c = app.cursor_position().map_err(err)?;
    let p = window.outer_position().map_err(err)?;
    let m = window.current_monitor().ok().flatten().or_else(|| app.primary_monitor().ok().flatten());
    let area = m.map(|m| {
        let wa = m.work_area();
        [wa.position.x as f64 / s, wa.position.y as f64 / s, (wa.position.x as f64 + wa.size.width as f64) / s, (wa.position.y as f64 + wa.size.height as f64) / s]
    });
    Ok(Cursor { cx: c.x / s, cy: c.y / s, wx: p.x as f64 / s, wy: p.y as f64 / s, scale: s, area: area.unwrap_or([0.0, 0.0, 1920.0, 1040.0]) })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sense {
    /// A full-screen program is in front (game, video, slides).
    pub fullscreen: bool,
    pub game: bool,
    pub idle_secs: u64,
    /// The program in front and its title (Omnex itself: "omnex", so screen awareness can say "that's my home!").
    pub front_exe: String,
    pub front_title: String,
}

/// What is going on: full screen, idle time, the program in front (called every ~2 s).
#[tauri::command]
pub async fn companion_sense() -> AppResult<Sense> {
    tauri::async_runtime::spawn_blocking(|| {
        use crate::voice3::windows::Desk;
        let screen = crate::modes::screen_now();
        let front = crate::voice3::windows::desk().foreground();
        let (front_exe, front_title) = front_names(front.as_ref().map(|w| (w.own, w.exe.as_str(), w.title.as_str())));
        // Windows says "busy" for more than real full screen (seen live with a Docker Desktop window in front),
        // so a non-game "busy" counts only when the window in front really covers its whole monitor.
        let full = match screen {
            crate::modes::Screen::Normal => false,
            crate::modes::Screen::Game => true,
            crate::modes::Screen::Full => front_covers_monitor(),
        };
        Sense {
            fullscreen: full,
            game: screen == crate::modes::Screen::Game,
            idle_secs: crate::voice3::extras::idle_secs(),
            front_exe,
            front_title,
        }
    })
    .await
    .map_err(err)
}

/// The program in front as screen awareness sees it: (own window?, exe, title). Omnex's own window reads as "omnex".
pub fn front_names(front: Option<(bool, &str, &str)>) -> (String, String) {
    match front {
        Some((true, _, _)) => ("omnex".into(), "Omnex".into()),
        Some((false, exe, title)) => (exe.to_string(), title.to_string()),
        None => (String::new(), String::new()),
    }
}

/// True when a window rectangle covers the whole monitor rectangle (left, top, right, bottom).
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn covers(win: [i32; 4], mon: [i32; 4]) -> bool {
    win[0] <= mon[0] && win[1] <= mon[1] && win[2] >= mon[2] && win[3] >= mon[3]
}

/// The foreground window covers its whole monitor (taskbar included), like a real full-screen program.
#[cfg(windows)]
fn front_covers_monitor() -> bool {
    #[repr(C)]
    #[derive(Default)]
    struct Rect {
        l: i32,
        t: i32,
        r: i32,
        b: i32,
    }
    #[repr(C)]
    struct MonitorInfo {
        size: u32,
        monitor: Rect,
        work: Rect,
        flags: u32,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        fn MonitorFromWindow(hwnd: isize, flags: u32) -> isize;
        fn GetMonitorInfoW(mon: isize, info: *mut MonitorInfo) -> i32;
    }
    // SAFETY: plain Win32 calls; every pointer is to a local that outlives the call.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd == 0 {
            return false;
        }
        let mut w = Rect::default();
        if GetWindowRect(hwnd, &mut w) == 0 {
            return false;
        }
        let mon = MonitorFromWindow(hwnd, 2); // MONITOR_DEFAULTTONEAREST
        let mut mi = MonitorInfo { size: std::mem::size_of::<MonitorInfo>() as u32, monitor: Rect::default(), work: Rect::default(), flags: 0 };
        if mon == 0 || GetMonitorInfoW(mon, &mut mi) == 0 {
            return false;
        }
        covers([w.l, w.t, w.r, w.b], [mi.monitor.l, mi.monitor.t, mi.monitor.r, mi.monitor.b])
    }
}

#[cfg(not(windows))]
fn front_covers_monitor() -> bool {
    true
}

#[cfg(test)]
mod cover_tests {
    use super::covers;

    #[test]
    fn a_maximized_window_above_the_taskbar_is_not_full_screen() {
        assert!(!covers([-8, -8, 1928, 1048], [0, 0, 1920, 1080]));
    }

    #[test]
    fn omnex_in_front_reads_as_omnex_and_others_as_themselves() {
        use super::front_names;
        assert_eq!(front_names(Some((true, "omnex", "Omnex — Chat"))), ("omnex".to_string(), "Omnex".to_string()));
        assert_eq!(front_names(Some((false, "code", "main.rs"))), ("code".to_string(), "main.rs".to_string()));
        assert_eq!(front_names(None), (String::new(), String::new()));
    }

    #[test]
    fn a_window_over_the_whole_monitor_is_full_screen() {
        assert!(covers([0, 0, 1920, 1080], [0, 0, 1920, 1080]));
        assert!(covers([1920, 0, 3840, 1080], [1920, 0, 3840, 1080]));
    }
}

/// Window top edges the companion can sit on, logical px of the companion window (called every ~1.5 s).
#[tauri::command]
pub async fn companion_edges(window: WebviewWindow) -> AppResult<Vec<Edge>> {
    let scale = window.scale_factor().unwrap_or(1.0);
    let rects = tauri::async_runtime::spawn_blocking(|| {
        xcap::Window::all()
            .unwrap_or_default()
            .into_iter()
            .filter(|w| !w.is_minimized().unwrap_or(true))
            .filter(|w| !w.title().unwrap_or_default().trim().is_empty())
            .filter_map(|w| Some(Rect { x: w.x().ok()? as f64, y: frame_top(&w).unwrap_or(w.y().ok()? as f64), w: w.width().ok()? as f64, h: w.height().ok()? as f64 }))
            .collect::<Vec<_>>()
    })
    .await
    .map_err(err)?;
    Ok(edges::to_logical(&edges::visible_edges(&rects, 60.0 * scale), scale))
}

/// The top of the whole window (title bar included), where xcap gives the inside.
#[cfg(windows)]
fn frame_top(w: &xcap::Window) -> Option<f64> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let id = w.id().ok()? as usize;
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    // SAFETY: `id` is a window handle from EnumWindows; GetWindowRect fails safely if it closed since.
    let ok = unsafe { GetWindowRect(id as _, &mut r) };
    (ok != 0).then_some(r.top as f64)
}

#[cfg(not(windows))]
fn frame_top(_: &xcap::Window) -> Option<f64> {
    None
}
