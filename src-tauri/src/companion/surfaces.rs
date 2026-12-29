//! Companion: desktop life (owner's answer 6, spec docs/superpowers/specs/2026-12-26-camera-companion-next.md). The
//! windows he can climb and ride (visible top-level windows, front first, without Omnex's own, minimized, cloaked,
//! tool and owned windows, and without full-screen windows), one window's rectangle fast enough to ride it while you
//! drag it (polled every frame while he stands on it), and every screen's work area plus its whole rectangle (for
//! walking between screens: floors from the work area, "next to each other" from the whole rectangle). The filters
//! and the monitor math are pure, so they are tested without a desktop.

use serde::Serialize;
use tauri::{AppHandle, WebviewWindow};

use super::play::Win;
use crate::error::{AppError, AppResult};

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

/// One top-level window as the system reports it (physical px), before filtering.
#[derive(Clone, Debug, PartialEq)]
pub struct RawWin {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub pid: u32,
    pub visible: bool,
    pub minimized: bool,
    /// Hidden by the system (another virtual desktop, a suspended Store app): it shows nowhere.
    pub cloaked: bool,
    /// A tool window or a window owned by another (pop-ups, palettes).
    pub tool: bool,
    pub titled: bool,
}

/// Smallest window he plays with (physical px are scaled first; these are logical).
pub const MIN_W: f64 = 60.0;
pub const MIN_H: f64 = 40.0;

/// A window he may stand on or climb: shown, not his own program, not a pop-up.
pub fn keep(w: &RawWin, own_pid: u32) -> bool {
    w.visible && !w.minimized && !w.cloaked && !w.tool && w.titled && w.pid != own_pid
}

/// The window covers a whole monitor (a full-screen game or video): he stays out of its way.
pub fn fills(w: &RawWin, monitors: &[[f64; 4]]) -> bool {
    monitors.iter().any(|m| w.x <= m[0] && w.y <= m[1] && w.x + w.w >= m[2] && w.y + w.h >= m[3])
}

/// The windows he can use, front first, in the companion window's logical px. `front` = the foreground window's id.
pub fn to_wins(raw: &[RawWin], own_pid: u32, front: u64, monitors: &[[f64; 4]], scale: f64) -> Vec<Win> {
    let s = if scale > 0.0 { scale } else { 1.0 };
    raw.iter()
        .filter(|w| keep(w, own_pid) && !fills(w, monitors))
        .map(|w| Win { id: w.id as u32, x: w.x / s, y: w.y / s, w: w.w / s, h: w.h / s, focused: w.id == front })
        .filter(|w| w.w >= MIN_W && w.h >= MIN_H)
        .collect()
}

/// A rectangle (left, top, right, bottom) in physical px to the companion window's logical px.
pub fn logical(r: [f64; 4], scale: f64) -> [f64; 4] {
    let s = if scale > 0.0 { scale } else { 1.0 };
    [r[0] / s, r[1] / s, r[2] / s, r[3] / s]
}

/// One screen: its work area (without the taskbar, where he walks) and its whole rectangle.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Screen {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub full: [f64; 4],
}

/// Screens left to right (then top to bottom), so "Screen 1" is the leftmost.
pub fn sort_screens(mut v: Vec<Screen>) -> Vec<Screen> {
    v.sort_by(|a, b| a.full[0].total_cmp(&b.full[0]).then(a.full[1].total_cmp(&b.full[1])));
    v
}

/// Every screen, logical px of the companion window.
#[tauri::command]
pub fn companion_screens(app: AppHandle, window: WebviewWindow) -> AppResult<Vec<Screen>> {
    let s = window.scale_factor().unwrap_or(1.0);
    let ms = app.available_monitors().map_err(err)?;
    let list = ms
        .iter()
        .map(|m| {
            let wa = m.work_area();
            let (p, z) = (m.position(), m.size());
            let work = logical([wa.position.x as f64, wa.position.y as f64, wa.position.x as f64 + wa.size.width as f64, wa.position.y as f64 + wa.size.height as f64], s);
            let full = logical([p.x as f64, p.y as f64, p.x as f64 + z.width as f64, p.y as f64 + z.height as f64], s);
            Screen { left: work[0], top: work[1], right: work[2], bottom: work[3], full }
        })
        .collect();
    Ok(sort_screens(list))
}

/// The windows he can climb and ride, front first (polled about 10 times a second while he is on one).
#[tauri::command]
pub async fn companion_desk_wins(app: AppHandle, window: WebviewWindow) -> AppResult<Vec<Win>> {
    let s = window.scale_factor().unwrap_or(1.0);
    let mons: Vec<[f64; 4]> = app
        .available_monitors()
        .map_err(err)?
        .iter()
        .map(|m| {
            let (p, z) = (m.position(), m.size());
            [p.x as f64, p.y as f64, p.x as f64 + z.width as f64, p.y as f64 + z.height as f64]
        })
        .collect();
    tauri::async_runtime::spawn_blocking(move || {
        let (raw, front) = sys::windows();
        to_wins(&raw, std::process::id(), front, &mons, s)
    })
    .await
    .map_err(err)
}

/// One window's rectangle, logical px.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct WinRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The window he stands on, every frame: where it is now, or nothing when it closed, minimized or hid.
#[tauri::command]
pub fn companion_win_rect(window: WebviewWindow, id: u64) -> Option<WinRect> {
    let s = window.scale_factor().unwrap_or(1.0);
    sys::rect(id).map(|r| {
        let l = logical([r.x, r.y, r.x + r.w, r.y + r.h], s);
        WinRect { x: l[0], y: l[1], w: l[2] - l[0], h: l[3] - l[1] }
    })
}

#[cfg(windows)]
mod sys {
    use super::RawWin;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmGetWindowAttribute(hwnd: HWND, attr: u32, pv: *mut core::ffi::c_void, cb: u32) -> i32;
    }
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;

    fn cloaked(h: HWND) -> bool {
        let mut v = 0u32;
        // SAFETY: `v` outlives the call and is the 4 bytes the attribute needs; a closed window just fails.
        let ok = unsafe { DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut v as *mut u32 as _, 4) };
        ok == 0 && v != 0
    }

    /// The visible frame (without the invisible resize borders), else the window rectangle.
    fn frame(h: HWND) -> Option<(f64, f64, f64, f64)> {
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        // SAFETY: `r` outlives both calls and is the RECT each one fills; a closed window just fails.
        let ok = unsafe { DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut RECT as _, std::mem::size_of::<RECT>() as u32) } == 0
            || unsafe { GetWindowRect(h, &mut r) } != 0;
        (ok && r.right > r.left && r.bottom > r.top).then(|| (r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64))
    }

    fn raw(h: HWND) -> Option<RawWin> {
        let (x, y, w, hh) = frame(h)?;
        let mut pid = 0u32;
        // SAFETY: plain Win32 queries on a handle from EnumWindows; each fails safely if the window closed since.
        unsafe {
            GetWindowThreadProcessId(h, &mut pid);
            let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
            Some(RawWin {
                id: h as usize as u64,
                x,
                y,
                w,
                h: hh,
                pid,
                visible: IsWindowVisible(h) != 0,
                minimized: IsIconic(h) != 0,
                cloaked: cloaked(h),
                tool: ex & WS_EX_TOOLWINDOW != 0 || !GetWindow(h, GW_OWNER).is_null(),
                titled: GetWindowTextLengthW(h) > 0,
            })
        }
    }

    unsafe extern "system" fn collect(h: HWND, lp: LPARAM) -> i32 {
        // SAFETY: `lp` is the Vec passed to EnumWindows below, alive for the whole enumeration.
        let list = unsafe { &mut *(lp as *mut Vec<HWND>) };
        list.push(h);
        1
    }

    /// Top-level windows front first (EnumWindows goes in z-order) and the foreground window's id.
    pub fn windows() -> (Vec<RawWin>, u64) {
        let mut hs: Vec<HWND> = Vec::new();
        // SAFETY: the callback only pushes into `hs`, which outlives the call.
        unsafe { EnumWindows(Some(collect), &mut hs as *mut Vec<HWND> as LPARAM) };
        // SAFETY: no arguments; returns null when no window is in front.
        let front = unsafe { GetForegroundWindow() } as usize as u64;
        (hs.into_iter().filter_map(raw).collect(), front)
    }

    pub fn rect(id: u64) -> Option<super::WinRectPhys> {
        let h = id as usize as HWND;
        // SAFETY: IsWindow checks the handle first; the others fail safely on a closed window.
        unsafe {
            if IsWindow(h) == 0 || IsWindowVisible(h) == 0 || IsIconic(h) != 0 || cloaked(h) {
                return None;
            }
        }
        frame(h).map(|(x, y, w, hh)| super::WinRectPhys { x, y, w, h: hh })
    }
}

#[cfg(not(windows))]
mod sys {
    use super::RawWin;

    fn pos(w: &xcap::Window) -> Option<(f64, f64, f64, f64)> {
        Some((w.x().ok()? as f64, w.y().ok()? as f64, w.width().ok()? as f64, w.height().ok()? as f64))
    }

    pub fn windows() -> (Vec<RawWin>, u64) {
        let all = xcap::Window::all().unwrap_or_default();
        let front = all.iter().find(|w| w.is_focused().unwrap_or(false)).and_then(|w| w.id().ok()).unwrap_or(0) as u64;
        let raw = all
            .iter()
            .filter_map(|w| {
                let (x, y, ww, hh) = pos(w)?;
                let title = w.title().unwrap_or_default();
                Some(RawWin { id: w.id().ok()? as u64, x, y, w: ww, h: hh, pid: w.pid().unwrap_or(0), visible: true, minimized: w.is_minimized().unwrap_or(true), cloaked: false, tool: crate::companion::play::own_title(&title), titled: !title.trim().is_empty() })
            })
            .collect();
        (raw, front)
    }

    pub fn rect(id: u64) -> Option<super::WinRectPhys> {
        let w = xcap::Window::all().ok()?.into_iter().find(|w| w.id().ok().map(|i| i as u64) == Some(id))?;
        if w.is_minimized().unwrap_or(true) {
            return None;
        }
        pos(&w).map(|(x, y, ww, hh)| super::WinRectPhys { x, y, w: ww, h: hh })
    }
}

/// A window rectangle in physical px.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WinRectPhys {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// A window's rectangle in physical px (the visible frame on Windows), or nothing when it is gone or minimized.
pub fn phys_rect(id: u64) -> Option<WinRectPhys> {
    sys::rect(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn win(id: u64, x: f64, y: f64, w: f64, h: f64) -> RawWin {
        RawWin { id, x, y, w, h, pid: 100, visible: true, minimized: false, cloaked: false, tool: false, titled: true }
    }

    const MONS: [[f64; 4]; 2] = [[0.0, 0.0, 1920.0, 1080.0], [1920.0, 0.0, 3840.0, 1080.0]];

    #[test]
    fn hidden_minimized_cloaked_tool_untitled_and_own_windows_are_left_out() {
        let ok = win(1, 100.0, 100.0, 800.0, 600.0);
        assert!(keep(&ok, 7));
        assert!(!keep(&RawWin { visible: false, ..ok.clone() }, 7));
        assert!(!keep(&RawWin { minimized: true, ..ok.clone() }, 7));
        assert!(!keep(&RawWin { cloaked: true, ..ok.clone() }, 7), "on another virtual desktop");
        assert!(!keep(&RawWin { tool: true, ..ok.clone() }, 7));
        assert!(!keep(&RawWin { titled: false, ..ok.clone() }, 7));
        assert!(!keep(&ok, 100), "Omnex's own windows never count");
    }

    #[test]
    fn full_screen_windows_are_left_out_but_maximized_ones_stay() {
        let game = win(1, 1920.0, 0.0, 1920.0, 1080.0);
        let maxed = win(2, 0.0, 0.0, 1920.0, 1040.0);
        assert!(fills(&game, &MONS));
        assert!(!fills(&maxed, &MONS));
        let out = to_wins(&[game, maxed], 7, 2, &MONS, 1.0);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].id, 2);
        assert!(out[0].focused);
    }

    #[test]
    fn windows_keep_their_front_first_order_and_scale_to_logical_px() {
        let out = to_wins(&[win(5, 300.0, 150.0, 900.0, 600.0), win(6, 0.0, 0.0, 600.0, 450.0)], 7, 6, &MONS, 1.5);
        assert_eq!(out.iter().map(|w| w.id).collect::<Vec<_>>(), vec![5, 6]);
        assert_eq!((out[0].x, out[0].y, out[0].w, out[0].h), (200.0, 100.0, 600.0, 400.0));
        assert!(!out[0].focused && out[1].focused);
    }

    #[test]
    fn tiny_windows_are_dropped_after_scaling() {
        let out = to_wins(&[win(1, 0.0, 0.0, 80.0, 50.0)], 7, 0, &MONS, 2.0);
        assert!(out.is_empty(), "40 x 25 logical is too small");
    }

    #[test]
    fn monitor_math_scales_and_sorts_left_to_right() {
        assert_eq!(logical([1920.0, 0.0, 3840.0, 1080.0], 1.25), [1536.0, 0.0, 3072.0, 864.0]);
        assert_eq!(logical([0.0, 0.0, 10.0, 10.0], 0.0), [0.0, 0.0, 10.0, 10.0], "a bad scale counts as 1");
        let a = Screen { left: 1920.0, top: 0.0, right: 3840.0, bottom: 1080.0, full: [1920.0, 0.0, 3840.0, 1080.0] };
        let b = Screen { left: -1280.0, top: 200.0, right: 0.0, bottom: 1184.0, full: [-1280.0, 200.0, 0.0, 1224.0] };
        let c = Screen { left: 0.0, top: 0.0, right: 1920.0, bottom: 1040.0, full: [0.0, 0.0, 1920.0, 1080.0] };
        let s = sort_screens(vec![a.clone(), b.clone(), c.clone()]);
        assert_eq!(s, vec![b, c, a]);
    }
}
