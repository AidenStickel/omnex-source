//! Camera: hands on screen (spec docs/superpowers/specs/2026-12-27-jarvis-next.md, "Hands on screen"). The window
//! tracks both hands and decides what they do (src/lib/camera/handscreen/*); this side finds the window under a
//! hand, moves, resizes and minimizes it, clicks or drags with the real mouse (a quick pinch, a browser tab), and
//! keeps the click-through overlay that covers every monitor and draws the glowing hands (public/hand-screen-overlay.html).
//! Closing goes through voice control's close (voice3/windows.rs: like clicking X, unsaved work asked about first).
//!
//! Safety: never Omnex's own windows, the desktop, the taskbar or other shell surfaces, never a borderless
//! full-screen window (a game), never anything with EverBetter in its name (the owner's limit); every action checks
//! the window again; the real mouse only moves while armed, and disarming lets go of a held button. Positions are
//! physical pixels (Omnex is per-monitor DPI aware), across the virtual desktop. Mac: camera/mac.rs (owner, 2026-12-28).
//! Linux: not supported yet.
#![cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]

use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::err;
use super::mouse::{to_absolute, Rect};
use crate::error::AppResult;

const LABEL: &str = "omnex-handscreen";
/// The overlay's title (a hit on it means "look under it").
pub const OVERLAY_TITLE: &str = "Omnex hands overlay";
pub const NOT_SUPPORTED: &str = "Hands on screen works on Windows and Mac for now.";

static ARMED: AtomicBool = AtomicBool::new(false);
static LEFT_DOWN: AtomicBool = AtomicBool::new(false);

/// Hands on screen is on (the hands on update's extra steps check it: handkeys.rs).
pub(super) fn armed() -> bool {
    ARMED.load(Ordering::SeqCst)
}

/// A window under a hand.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WinAt {
    pub id: i64,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub title: String,
    pub unsaved: bool,
    pub browser: bool,
    pub max: bool,
}

/// Shell surfaces that are never grabbed: the desktop, the taskbars, the Start menu and search, Task View, the tray
/// overflow, notifications, menus and tooltips.
pub const SHELL: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow",
    "TopLevelWindowForOverflowXamlIsland",
    "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow",
    "MultitaskingViewFrame",
    "ForegroundStaging",
    "TaskListThumbnailWnd",
    "Shell_InputSwitchTopLevelWindow",
    "LockScreenBackstopFrame",
    "#32768",
    "tooltips_class32",
    "SysShadow",
];

pub fn shell_class(class: &str) -> bool {
    SHELL.contains(&class)
}

/// Browsers (a pinch on their tab strip drags with the real mouse, so a tab can tear off).
pub const BROWSERS: &[&str] = &["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "chromium", "librewolf", "waterfox", "arc", "floorp", "zen", "safari"];

pub fn is_browser(exe: &str) -> bool {
    let e = exe.to_lowercase();
    BROWSERS.iter().any(|b| e == *b || e.starts_with(&format!("{b}_")))
}

/// Whether a hand may touch this window at all.
pub fn may_touch(own: bool, class: &str, title: &str, exe: &str) -> bool {
    !own && !shell_class(class) && !crate::voice3::windows::blocked(title) && !crate::voice3::windows::blocked(exe) && !crate::companion::play::own_title(title) && title != OVERLAY_TITLE
}

/// A window with no title bar exactly covering a screen: a borderless full-screen game or video, left alone.
pub fn fullscreen_like(r: Rect, screens: &[Rect], caption: bool) -> bool {
    !caption && screens.iter().any(|s| r.x <= s.x && r.y <= s.y && r.x + r.w >= s.x + s.w && r.y + r.h >= s.y + s.h)
}

/// A moved window stays reachable: at least `keep` px of it across, and its top (the title bar) on the desk.
pub fn keep_on_desk(r: Rect, desk: Rect, keep: i32) -> Rect {
    let keep = keep.min(r.w).max(1);
    let x = r.x.clamp(desk.x - r.w + keep, desk.x + desk.w - keep);
    let y = r.y.clamp(desk.y, (desk.y + desk.h - keep).max(desk.y));
    Rect { x, y, w: r.w, h: r.h }
}

/// A resized window: at least `min_w` x `min_h`, at most the desk, and entirely on it.
pub fn fit_size(r: Rect, desk: Rect, min_w: i32, min_h: i32) -> Rect {
    let w = r.w.max(min_w).min(desk.w.max(min_w));
    let h = r.h.max(min_h).min(desk.h.max(min_h));
    let x = r.x.min(desk.x + desk.w - w).max(desk.x);
    let y = r.y.min(desk.y + desk.h - h).max(desk.y);
    Rect { x, y, w, h }
}

/// Where a maximized window goes when grabbed: its normal size, the grab point at the same share of its width and
/// `grip` px below its top, kept on the desk.
pub fn restored_at(normal_w: i32, normal_h: i32, max: Rect, grab: (i32, i32), grip: i32, desk: Rect) -> Rect {
    let share = if max.w > 0 { ((grab.0 - max.x) as f64 / max.w as f64).clamp(0.0, 1.0) } else { 0.5 };
    let x = grab.0 - (share * normal_w as f64).round() as i32;
    let y = grab.1 - grip.min(normal_h / 2);
    keep_on_desk(Rect { x, y, w: normal_w, h: normal_h }, desk, 120)
}

pub(super) fn screens(app: &AppHandle) -> Vec<Rect> {
    app.available_monitors()
        .map(|ms| ms.iter().map(|m| Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 }).collect())
        .unwrap_or_default()
}

fn desk(app: &AppHandle) -> AppResult<Rect> {
    super::mouse::desk(app).ok_or_else(|| err("No screen found."))
}

// ---------- the overlay ----------

/// Shows the overlay over every monitor (made on first use) or closes it (it frees its memory while off).
#[tauri::command]
pub async fn handscreen_overlay(app: AppHandle, show: bool) -> AppResult<()> {
    if !show {
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.close();
        }
        return Ok(());
    }
    if !platform::SUPPORTED {
        return Err(err(NOT_SUPPORTED));
    }
    let d = desk(&app)?;
    let w = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None => WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("hand-screen-overlay.html".into()))
            .title(OVERLAY_TITLE)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()
            .map_err(|e| err(e.to_string()))?,
    };
    let _ = w.set_ignore_cursor_events(true);
    w.set_position(tauri::PhysicalPosition::new(d.x, d.y)).map_err(|e| err(e.to_string()))?;
    w.set_size(tauri::PhysicalSize::new(d.w.max(1) as u32, d.h.max(1) as u32)).map_err(|e| err(e.to_string()))?;
    w.show().map_err(|e| err(e.to_string()))?;
    let _ = w.set_ignore_cursor_events(true);
    Ok(())
}

/// One frame for the overlay (the hands, outlines and message).
#[tauri::command]
pub fn handscreen_frame(app: AppHandle, state: serde_json::Value) -> AppResult<()> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.eval(format!("window.hs&&window.hs({state})"));
    }
    Ok(())
}

/// Armed while hands on screen is on; disarming lets go of a held mouse button.
#[tauri::command]
pub fn handscreen_arm(on: bool) -> AppResult<bool> {
    if !platform::SUPPORTED {
        return Err(err(NOT_SUPPORTED));
    }
    if on {
        platform::ready()?;
    }
    ARMED.store(on, Ordering::SeqCst);
    if !on && LEFT_DOWN.swap(false, Ordering::SeqCst) {
        platform::button(false);
    }
    Ok(on)
}

// ---------- windows ----------

/// The window under (x, y), physical px on the virtual desktop; None over Omnex, the desktop, the taskbar or a
/// full-screen game.
#[tauri::command]
pub async fn handscreen_at(app: AppHandle, x: i32, y: i32) -> Option<WinAt> {
    let sc = screens(&app);
    tauri::async_runtime::spawn_blocking(move || platform::window_at(x, y, &sc)).await.ok().flatten()
}

/// A grab starts: a maximized window is restored first, under the hand. Returns the window's rect (None: it may
/// not be touched).
#[tauri::command]
pub async fn handscreen_grab(app: AppHandle, id: i64, x: i32, y: i32) -> AppResult<Option<Rect>> {
    let d = desk(&app)?;
    let sc = screens(&app);
    tauri::async_runtime::spawn_blocking(move || platform::grab(id, x, y, d, &sc)).await.map_err(|e| err(e.to_string()))?
}

/// Moves (and with `size`, resizes) a window. Kept on the desk; at least 320 x 200 when resized.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn handscreen_place(app: AppHandle, id: i64, x: i32, y: i32, w: i32, h: i32, size: bool) -> AppResult<()> {
    let d = desk(&app)?;
    let sc = screens(&app);
    let r = Rect { x, y, w, h };
    let r = if size { fit_size(r, d, 320, 200) } else { keep_on_desk(r, d, 120) };
    tauri::async_runtime::spawn_blocking(move || platform::place(id, r, size, &sc)).await.map_err(|e| err(e.to_string()))?
}

/// Minimizes a window (put back at `back` first, so it comes back where it was before the grab).
#[tauri::command]
pub async fn handscreen_minimize(app: AppHandle, id: i64, back: Option<[i32; 4]>) -> AppResult<()> {
    let d = desk(&app)?;
    let sc = screens(&app);
    let back = back.map(|b| keep_on_desk(Rect { x: b[0], y: b[1], w: b[2], h: b[3] }, d, 120));
    tauri::async_runtime::spawn_blocking(move || platform::minimize(id, back, &sc)).await.map_err(|e| err(e.to_string()))?
}

/// The real mouse at (x, y): "click", "down", "sdown", "move" or "up" (only while armed). A tap ("click") and a drag
/// start that snaps ("sdown") land on the control they are near (snap to buttons, Windows), read off the main thread.
/// Right-clicks, the wheel, zoom and keys go to handkeys.rs (also while mouse mode is on).
#[tauri::command]
pub async fn handscreen_input(app: AppHandle, op: String, x: i32, y: i32) -> AppResult<()> {
    if super::handkeys::owns(&op) {
        return super::handkeys::input(&app, &op, x, y).await;
    }
    if !platform::SUPPORTED {
        return Err(err(NOT_SUPPORTED));
    }
    if !ARMED.load(Ordering::SeqCst) {
        return Err(err("Hands on screen is off."));
    }
    let d = desk(&app)?;
    let (x, y) = if op == "click" || op == "sdown" {
        let sc = screens(&app);
        tauri::async_runtime::spawn_blocking(move || super::snap_live::tap(x, y, &sc, Some(d))).await.unwrap_or((x, y))
    } else {
        (x, y)
    };
    let (ax, ay) = to_absolute(d, x, y);
    match op.as_str() {
        "move" => platform::move_abs(ax, ay),
        "down" | "sdown" => {
            platform::move_abs(ax, ay);
            LEFT_DOWN.store(true, Ordering::SeqCst);
            platform::button(true);
        }
        "up" => {
            platform::move_abs(ax, ay);
            if LEFT_DOWN.swap(false, Ordering::SeqCst) {
                platform::button(false);
            }
        }
        "click" => {
            platform::move_abs(ax, ay);
            platform::button(true);
            platform::button(false);
        }
        _ => return Err(err("Unknown mouse action.")),
    }
    Ok(())
}

#[cfg(windows)]
pub(super) mod platform {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use super::{fullscreen_like, may_touch, restored_at, Rect, WinAt};
    use crate::error::AppResult;

    pub const SUPPORTED: bool = true;

    pub fn ready() -> AppResult<()> {
        Ok(())
    }

    struct Info {
        rect: Rect,
        class: String,
        title: String,
        exe: String,
        own: bool,
        max: bool,
        min: bool,
        caption: bool,
        visible: bool,
        cloaked: bool,
        clickthrough: bool,
    }

    fn wide(buf: &[u16], n: i32) -> String {
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    fn exe_of(pid: u32) -> String {
        // SAFETY: a query-only process handle, closed below; the buffer outlives the call.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return String::new();
            }
            let mut buf = [0u16; 520];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0;
            CloseHandle(h);
            if !ok {
                return String::new();
            }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            std::path::Path::new(&path).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase()
        }
    }

    fn info(h: HWND) -> Option<Info> {
        // SAFETY: plain Win32 reads on a window handle; each fails safely if the window closed, and every pointer is
        // to a local that outlives the call.
        unsafe {
            if IsWindow(h) == 0 {
                return None;
            }
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(h, &mut r) == 0 {
                return None;
            }
            let mut cbuf = [0u16; 256];
            let cn = GetClassNameW(h, cbuf.as_mut_ptr(), cbuf.len() as i32);
            let tn = GetWindowTextLengthW(h);
            let mut tbuf = vec![0u16; tn.max(0) as usize + 1];
            let tg = GetWindowTextW(h, tbuf.as_mut_ptr(), tbuf.len() as i32);
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, &mut pid);
            let style = GetWindowLongW(h, GWL_STYLE) as u32;
            let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
            let mut cloak = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut cloak as *mut u32 as *mut _, 4);
            Some(Info {
                rect: Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top },
                class: wide(&cbuf, cn),
                title: wide(&tbuf, tg),
                exe: exe_of(pid),
                own: pid == std::process::id(),
                max: IsZoomed(h) != 0,
                min: IsIconic(h) != 0,
                caption: style & WS_CAPTION == WS_CAPTION,
                visible: IsWindowVisible(h) != 0,
                cloaked: cloak != 0,
                clickthrough: ex & WS_EX_TRANSPARENT != 0,
            })
        }
    }

    fn usable(i: &Info, screens: &[Rect]) -> bool {
        i.visible && !i.min && !i.cloaked && i.rect.w > 0 && i.rect.h > 0 && may_touch(i.own, &i.class, &i.title, &i.exe) && !fullscreen_like(i.rect, screens, i.caption)
    }

    fn contains(r: Rect, x: i32, y: i32) -> bool {
        x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
    }

    fn at_of(h: HWND, i: Info) -> WinAt {
        WinAt { id: h as i64, x: i.rect.x, y: i.rect.y, w: i.rect.w, h: i.rect.h, unsaved: crate::voice3::windows::unsaved(&i.title), browser: super::is_browser(&i.exe), max: i.max, title: i.title }
    }

    struct Find {
        x: i32,
        y: i32,
        found: HWND,
    }

    unsafe extern "system" fn first_under(h: HWND, lp: LPARAM) -> i32 {
        // SAFETY: lp is the &mut Find passed to EnumWindows below, alive for the whole enumeration.
        let f = unsafe { &mut *(lp as *mut Find) };
        let Some(i) = info(h) else { return 1 };
        if !i.visible || i.min || i.cloaked || i.clickthrough || i.own || !contains(i.rect, f.x, f.y) {
            return 1;
        }
        f.found = h;
        0
    }

    /// The top-level window under a point. Omnex's click-through overlays (these hands, Argus) are looked under;
    /// Omnex's main window itself is never a target.
    pub fn window_at(x: i32, y: i32, screens: &[Rect]) -> Option<WinAt> {
        // SAFETY: WindowFromPoint and GetAncestor take plain values and return a handle (or null).
        let root = unsafe { GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT) };
        let mut h = root;
        let i = if root.is_null() { None } else { info(root) };
        let look_under = match &i {
            None => true,
            Some(i) => i.own && (crate::companion::play::own_title(&i.title) || i.title == super::OVERLAY_TITLE || i.clickthrough),
        };
        if look_under {
            let mut f = Find { x, y, found: std::ptr::null_mut() };
            // SAFETY: the callback only reads windows and writes through the pointer to `f`, which outlives the call.
            unsafe { EnumWindows(Some(first_under), &mut f as *mut Find as LPARAM) };
            h = f.found;
        }
        if h.is_null() {
            return None;
        }
        let i = info(h)?;
        usable(&i, screens).then(|| at_of(h, i))
    }

    fn checked(id: i64, screens: &[Rect]) -> AppResult<(HWND, Info)> {
        let h = id as isize as HWND;
        let i = info(h).ok_or_else(|| super::err("That window is gone."))?;
        if !usable(&i, screens) {
            return Err(super::err("Hands on screen doesn't move that window."));
        }
        Ok((h, i))
    }

    /// A checked window's handle (handsnap.rs snaps it).
    pub fn handle(id: i64, screens: &[Rect]) -> AppResult<HWND> {
        checked(id, screens).map(|(h, _)| h)
    }

    pub fn denied() -> crate::error::AppError {
        // SAFETY: reads this thread's last error code.
        if unsafe { GetLastError() } == 5 {
            super::err("That window runs as administrator, so Windows won't let Omnex move it.")
        } else {
            super::err("That window can't be moved.")
        }
    }

    pub fn grab(id: i64, x: i32, y: i32, desk: Rect, screens: &[Rect]) -> AppResult<Option<Rect>> {
        let Ok((h, i)) = checked(id, screens) else { return Ok(None) };
        if !i.max {
            return Ok(Some(i.rect));
        }
        // SAFETY: plain Win32 calls on a checked window handle; the placement struct is a local.
        unsafe {
            let mut wp: WINDOWPLACEMENT = std::mem::zeroed();
            wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
            let (nw, nh) = if GetWindowPlacement(h, &mut wp) != 0 {
                let n = wp.rcNormalPosition;
                (n.right - n.left, n.bottom - n.top)
            } else {
                (i.rect.w * 2 / 3, i.rect.h * 2 / 3)
            };
            ShowWindow(h, SW_RESTORE);
            let r = restored_at(nw.max(320), nh.max(200), i.rect, (x, y), 18, desk);
            if SetWindowPos(h, std::ptr::null_mut(), r.x, r.y, r.w, r.h, SWP_NOZORDER | SWP_NOACTIVATE) == 0 {
                return Err(denied());
            }
            Ok(Some(r))
        }
    }

    pub fn place(id: i64, r: Rect, size: bool, screens: &[Rect]) -> AppResult<()> {
        let (h, _) = checked(id, screens)?;
        let flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | (if size { 0 } else { SWP_NOSIZE });
        // SAFETY: a plain Win32 call on a checked window handle; asynchronous, so a hung app can't stall Omnex.
        if unsafe { SetWindowPos(h, std::ptr::null_mut(), r.x, r.y, r.w, r.h, flags) } == 0 {
            return Err(denied());
        }
        Ok(())
    }

    pub fn minimize(id: i64, back: Option<Rect>, screens: &[Rect]) -> AppResult<()> {
        let (h, _) = checked(id, screens)?;
        // SAFETY: plain Win32 calls on a checked window handle.
        unsafe {
            if let Some(b) = back {
                SetWindowPos(h, std::ptr::null_mut(), b.x, b.y, 0, 0, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOSIZE);
            }
            ShowWindow(h, SW_MINIMIZE);
        }
        Ok(())
    }

    fn send(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32) {
        let input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
        // SAFETY: one INPUT on the stack, its size passed along.
        unsafe {
            SendInput(1, &input, std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn move_abs(ax: i32, ay: i32) {
        send(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, ax, ay);
    }

    pub fn button(down: bool) {
        send(if down { MOUSEEVENTF_LEFTDOWN } else { MOUSEEVENTF_LEFTUP }, 0, 0);
    }
}

#[cfg(target_os = "macos")]
use super::mac::hs as platform;

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::{Rect, WinAt};
    use crate::error::AppResult;

    pub const SUPPORTED: bool = false;

    pub fn ready() -> AppResult<()> {
        Ok(())
    }

    pub fn window_at(_x: i32, _y: i32, _s: &[Rect]) -> Option<WinAt> {
        None
    }
    pub fn grab(_id: i64, _x: i32, _y: i32, _d: Rect, _s: &[Rect]) -> AppResult<Option<Rect>> {
        Err(super::err(super::NOT_SUPPORTED))
    }
    pub fn place(_id: i64, _r: Rect, _size: bool, _s: &[Rect]) -> AppResult<()> {
        Err(super::err(super::NOT_SUPPORTED))
    }
    pub fn minimize(_id: i64, _b: Option<Rect>, _s: &[Rect]) -> AppResult<()> {
        Err(super::err(super::NOT_SUPPORTED))
    }
    pub fn move_abs(_ax: i32, _ay: i32) {}
    pub fn button(_down: bool) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESK: Rect = Rect { x: -1920, y: 0, w: 7680, h: 1080 };
    fn four() -> Vec<Rect> {
        [-1920, 0, 1920, 3840].iter().map(|&x| Rect { x, y: 0, w: 1920, h: 1080 }).collect()
    }

    #[test]
    fn never_omnex_the_desktop_or_the_taskbar() {
        assert!(may_touch(false, "Notepad", "todo.txt - Notepad", "notepad"));
        assert!(!may_touch(true, "Tauri Window", "Omnex", "omnex"), "Omnex's own windows");
        for c in ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "#32768"] {
            assert!(!may_touch(false, c, "x", "explorer"), "{c}");
        }
        assert!(!may_touch(false, "Chrome_WidgetWin_1", "EverBetter portal - Chrome", "chrome"), "the owner's limit");
        assert!(!may_touch(false, "X", "Omnex companion", "other"), "companion titles");
        assert!(!may_touch(false, "X", OVERLAY_TITLE, "other"));
    }

    #[test]
    fn browsers_are_known() {
        for b in ["chrome", "msedge", "Firefox", "brave", "opera"] {
            assert!(is_browser(b), "{b}");
        }
        assert!(!is_browser("notepad"));
        assert!(!is_browser("code"));
    }

    #[test]
    fn full_screen_games_are_left_alone() {
        let s = four();
        assert!(fullscreen_like(Rect { x: 0, y: 0, w: 1920, h: 1080 }, &s, false));
        assert!(!fullscreen_like(Rect { x: 0, y: 0, w: 1920, h: 1080 }, &s, true), "a captioned window may be big");
        assert!(!fullscreen_like(Rect { x: 100, y: 100, w: 800, h: 600 }, &s, false));
    }

    #[test]
    fn moved_windows_stay_reachable() {
        let r = Rect { x: 0, y: 0, w: 800, h: 600 };
        assert_eq!(keep_on_desk(r, DESK, 120), r);
        // Far off the right edge: at least 120 px stays on the rightmost monitor.
        assert_eq!(keep_on_desk(Rect { x: 9000, ..r }, DESK, 120).x, 5760 - 120);
        // Off the left: 120 px of it on the leftmost monitor.
        assert_eq!(keep_on_desk(Rect { x: -5000, ..r }, DESK, 120).x, -1920 - 800 + 120);
        // The title bar never goes above the desk or below it.
        assert_eq!(keep_on_desk(Rect { y: -300, ..r }, DESK, 120).y, 0);
        assert_eq!(keep_on_desk(Rect { y: 2000, ..r }, DESK, 120).y, 1080 - 120);
        // Across monitors is fine.
        assert_eq!(keep_on_desk(Rect { x: 1500, ..r }, DESK, 120).x, 1500);
    }

    #[test]
    fn resized_windows_fit_and_keep_a_minimum() {
        assert_eq!(fit_size(Rect { x: 10, y: 10, w: 100, h: 50 }, DESK, 320, 200), Rect { x: 10, y: 10, w: 320, h: 200 });
        let big = fit_size(Rect { x: -3000, y: -50, w: 9000, h: 2000 }, DESK, 320, 200);
        assert_eq!(big, DESK, "no bigger than the desk, on it");
        assert_eq!(fit_size(Rect { x: 5600, y: 1000, w: 400, h: 300 }, DESK, 320, 200), Rect { x: 5360, y: 780, w: 400, h: 300 });
    }

    #[test]
    fn a_maximized_window_comes_down_under_the_hand() {
        let max = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        let r = restored_at(1000, 700, max, (960, 10), 18, DESK);
        assert_eq!((r.w, r.h), (1000, 700));
        assert_eq!(r.x, 960 - 500, "the grab point keeps its share of the width");
        assert_eq!(r.y, 0);
        let r = restored_at(1000, 700, max, (1900, 500), 18, DESK);
        assert!(r.x <= 1900 && r.x + r.w >= 1900);
    }

    #[test]
    fn the_real_mouse_waits_for_arming() {
        if platform::SUPPORTED {
            ARMED.store(false, Ordering::SeqCst);
            assert!(handscreen_arm(false).is_ok());
            assert!(!ARMED.load(Ordering::SeqCst));
        } else {
            assert!(handscreen_arm(true).is_err());
        }
    }
}
