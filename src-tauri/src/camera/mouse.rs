//! Camera: the hands-free mouse (spec docs/superpowers/specs/2026-12-26-camera-companion-next.md, part "Camera:
//! hands-free mouse and more than one person"). The window decides where the cursor goes (finger or head, smoothed
//! and calibrated, src/lib/camera/mouse/*); this side moves and clicks the real cursor with SendInput on Windows,
//! across every screen (the virtual desktop), at most about 60 moves a second, and moves the small cursor ring
//! (the companion overlay window "mouse") with it.
//!
//! Snap to buttons (snap.rs, snap_live.rs): the cursor is eased onto the control it is near and a click goes to that
//! control's center; Windows only, a no-op elsewhere.
//!
//! Safety: nothing moves or clicks until the window arms it (`mouse_arm`), and disarming lets go of any button it
//! still holds (a drag never stays stuck). macOS and Linux answer "not supported on this OS yet".

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppResult;

use super::err;

/// A rectangle in physical pixels (the virtual desktop or one screen).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

pub const NOT_SUPPORTED: &str = "The hands-free mouse works on Windows and Mac for now. It isn't supported on this OS yet.";

/// The smallest rectangle around every screen (the virtual desktop). None without screens.
pub fn union(screens: &[Rect]) -> Option<Rect> {
    let first = screens.iter().find(|r| r.w > 0 && r.h > 0)?;
    let (mut x0, mut y0, mut x1, mut y1) = (first.x, first.y, first.x + first.w, first.y + first.h);
    for r in screens.iter().filter(|r| r.w > 0 && r.h > 0) {
        x0 = x0.min(r.x);
        y0 = y0.min(r.y);
        x1 = x1.max(r.x + r.w);
        y1 = y1.max(r.y + r.h);
    }
    Some(Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
}

/// 0..1 across the virtual desktop → a pixel on it (clamped inside; NaN counts as the middle).
pub fn to_pixel(d: Rect, nx: f64, ny: f64) -> (i32, i32) {
    let c = |v: f64| if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.5 };
    let px = d.x + (c(nx) * (d.w - 1).max(0) as f64).round() as i32;
    let py = d.y + (c(ny) * (d.h - 1).max(0) as f64).round() as i32;
    (px, py)
}

/// A pixel on the virtual desktop → SendInput's absolute 0..65535 (MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK).
pub fn to_absolute(d: Rect, px: i32, py: i32) -> (i32, i32) {
    let one = |p: i32, o: i32, size: i32| -> i32 {
        if size <= 1 {
            return 0;
        }
        let off = (p - o).clamp(0, size - 1) as i64;
        ((off * 65535 + (size as i64 - 1) / 2) / (size as i64 - 1)) as i32
    };
    (one(px, d.x, d.w), one(py, d.y, d.h))
}

/// Scroll: lines (positive = up / right) → wheel units (120 a notch), at most 10 notches at once.
pub fn wheel_units(lines: f64) -> i32 {
    if !lines.is_finite() {
        return 0;
    }
    (lines.clamp(-10.0, 10.0) * 120.0).round() as i32
}

/// About 60 moves a second: a move closer than `min` to the last one is skipped (the next camera frame follows).
pub struct Limiter {
    last: Option<Instant>,
    min: Duration,
}

impl Limiter {
    pub const fn new(min: Duration) -> Self {
        Limiter { last: None, min }
    }
    pub fn allow(&mut self, now: Instant) -> bool {
        match self.last {
            Some(t) if now.saturating_duration_since(t) < self.min => false,
            _ => {
                self.last = Some(now);
                true
            }
        }
    }
}

struct State {
    armed: bool,
    left_down: bool,
    right_down: bool,
}

static STATE: Mutex<State> = Mutex::new(State { armed: false, left_down: false, right_down: false });
static LIMIT: Mutex<Limiter> = Mutex::new(Limiter::new(Duration::from_millis(16)));

fn st() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Mouse mode is on (the hands on update's extra steps check it: handkeys.rs).
pub(super) fn is_armed() -> bool {
    st().armed
}

const RING: &str = "omnex-companion-mouse";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MouseInfo {
    pub supported: bool,
    pub message: String,
    pub desk: Option<Rect>,
    pub screens: Vec<Rect>,
    /// Each screen's work area (the taskbar left out), in the same order.
    pub work: Vec<Rect>,
}

fn screens(app: &AppHandle) -> Vec<Rect> {
    app.available_monitors()
        .map(|ms| ms.iter().map(|m| Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 }).collect())
        .unwrap_or_default()
}

pub(crate) fn desk(app: &AppHandle) -> Option<Rect> {
    platform::virtual_desk().or_else(|| union(&screens(app)))
}

/// Whether this computer can move the cursor, and its screens (physical pixels).
#[tauri::command]
pub fn mouse_info(app: AppHandle) -> MouseInfo {
    let ok = platform::SUPPORTED;
    let work = app.available_monitors().map(|ms| ms.iter().map(|m| Rect { x: m.work_area().position.x, y: m.work_area().position.y, w: m.work_area().size.width as i32, h: m.work_area().size.height as i32 }).collect()).unwrap_or_default();
    MouseInfo { supported: ok, message: if ok { String::new() } else { NOT_SUPPORTED.into() }, desk: desk(&app), screens: screens(&app), work }
}

/// Arms (mouse mode on) or disarms (off: any held button is let go and the ring hides).
#[tauri::command]
pub fn mouse_arm(app: AppHandle, on: bool) -> AppResult<bool> {
    if !platform::SUPPORTED {
        return Err(err(NOT_SUPPORTED));
    }
    if on {
        platform::ready()?;
    }
    super::snap_live::armed(on, screens(&app), desk(&app));
    let (left, right) = {
        let mut s = st();
        s.armed = on;
        let held = (s.left_down, s.right_down);
        if !on {
            s.left_down = false;
            s.right_down = false;
        }
        held
    };
    if !on {
        if left {
            platform::button(false, false);
        }
        if right {
            platform::button(true, false);
        }
        if let Some(w) = app.get_webview_window(RING) {
            let _ = w.eval("window.ov&&window.ov({lock:false})");
            let _ = w.hide();
        }
    }
    Ok(on)
}

fn armed() -> AppResult<()> {
    if !platform::SUPPORTED {
        return Err(err(NOT_SUPPORTED));
    }
    if st().armed {
        Ok(())
    } else {
        Err(err("Mouse mode is off."))
    }
}

/// Moves the cursor to (x, y), 0..1 across every screen. False = skipped by the 60-a-second limit.
#[tauri::command]
pub fn mouse_move(app: AppHandle, x: f64, y: f64) -> AppResult<bool> {
    armed()?;
    if !LIMIT.lock().unwrap_or_else(|e| e.into_inner()).allow(Instant::now()) {
        return Ok(false);
    }
    let d = desk(&app).ok_or_else(|| err("No screen found."))?;
    let (px, py) = to_pixel(d, x, y);
    let held = {
        let s = st();
        s.left_down || s.right_down
    };
    let ((px, py), same, lock) = super::snap_live::step(px, py, held);
    if same && lock.is_none() {
        return Ok(true);
    }
    let (ax, ay) = to_absolute(d, px, py);
    platform::move_abs(ax, ay);
    if let Some(w) = app.get_webview_window(RING).filter(|w| w.is_visible().unwrap_or(false)) {
        if let Some(on) = lock {
            let _ = w.eval(format!("window.ov&&window.ov({{lock:{on}}})"));
        }
        let size = w.outer_size().map(|s| (s.width as i32, s.height as i32)).unwrap_or((96, 96));
        let _ = w.set_position(tauri::PhysicalPosition::new(px - size.0 / 2, py - size.1 / 2));
    }
    Ok(true)
}

/// A button: "left" or "right"; "down", "up", "click" or "double".
#[tauri::command]
pub fn mouse_button(button: String, op: String) -> AppResult<()> {
    armed()?;
    let right = match button.as_str() {
        "left" => false,
        "right" => true,
        _ => return Err(err("Unknown mouse button.")),
    };
    let set = |down: bool| {
        let mut s = st();
        if right {
            s.right_down = down;
        } else {
            s.left_down = down;
        }
    };
    // Snapped: the click lands on the control's center (a text box: where the cursor is, inside it).
    if matches!(op.as_str(), "down" | "click" | "double")
        && let (Some(p), Some(d)) = (super::snap_live::click_point(), super::snap_live::desk().or_else(platform::virtual_desk))
    {
        let (ax, ay) = to_absolute(d, p.0, p.1);
        platform::move_abs(ax, ay);
        if op == "down" {
            super::snap_live::pressed(p);
        }
    }
    super::snap_live::clicked();
    match op.as_str() {
        "down" => {
            set(true);
            platform::button(right, true);
        }
        "up" => {
            set(false);
            platform::button(right, false);
        }
        "click" | "double" => {
            let n = if op == "double" { 2 } else { 1 };
            for _ in 0..n {
                platform::button(right, true);
                platform::button(right, false);
            }
            set(false);
        }
        _ => return Err(err("Unknown mouse action.")),
    }
    Ok(())
}

/// Snap to buttons: new settings (from the window's `camera.mouse.snap*` keys), or None to just ask how it runs.
#[tauri::command]
pub fn mouse_snap(cfg: Option<super::snap::SnapCfg>) -> super::snap_live::SnapInfo {
    super::snap_live::configure(cfg)
}

/// Scrolls `lines` (positive = up, or right with `horizontal`).
#[tauri::command]
pub fn mouse_scroll(lines: f64, horizontal: Option<bool>) -> AppResult<()> {
    armed()?;
    let u = wheel_units(lines);
    if u != 0 {
        platform::wheel(u, horizontal == Some(true));
    }
    Ok(())
}

/// Shows (with its look: mode and state) or hides the cursor ring.
#[tauri::command]
pub fn mouse_ring(app: AppHandle, show: bool, state: Option<serde_json::Value>) -> AppResult<()> {
    if !show {
        if let Some(w) = app.get_webview_window(RING) {
            let _ = w.hide();
        }
        return Ok(());
    }
    let s = state.map(|v| v.to_string());
    let w = crate::companion::play::overlay(&app, "mouse", 112.0, 112.0, s.as_deref())?;
    w.show().map_err(|e| err(e.to_string()))?;
    let _ = w.set_ignore_cursor_events(true);
    Ok(())
}

#[cfg(windows)]
mod platform {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use super::Rect;
    use crate::error::AppResult;

    pub const SUPPORTED: bool = true;

    pub fn ready() -> AppResult<()> {
        Ok(())
    }

    pub fn virtual_desk() -> Option<Rect> {
        let r = unsafe { Rect { x: GetSystemMetrics(SM_XVIRTUALSCREEN), y: GetSystemMetrics(SM_YVIRTUALSCREEN), w: GetSystemMetrics(SM_CXVIRTUALSCREEN), h: GetSystemMetrics(SM_CYVIRTUALSCREEN) } };
        (r.w > 0 && r.h > 0).then_some(r)
    }

    fn send(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: i32) {
        let input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
        unsafe {
            SendInput(1, &input, std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn move_abs(ax: i32, ay: i32) {
        send(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, ax, ay, 0);
    }

    pub fn button(right: bool, down: bool) {
        let f = match (right, down) {
            (false, true) => MOUSEEVENTF_LEFTDOWN,
            (false, false) => MOUSEEVENTF_LEFTUP,
            (true, true) => MOUSEEVENTF_RIGHTDOWN,
            (true, false) => MOUSEEVENTF_RIGHTUP,
        };
        send(f, 0, 0, 0);
    }

    pub fn wheel(units: i32, horizontal: bool) {
        send(if horizontal { MOUSEEVENTF_HWHEEL } else { MOUSEEVENTF_WHEEL }, 0, 0, units);
    }
}

#[cfg(target_os = "macos")]
use super::mac::ms as platform;

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::Rect;
    use crate::error::AppResult;

    pub const SUPPORTED: bool = false;

    pub fn ready() -> AppResult<()> {
        Ok(())
    }

    pub fn virtual_desk() -> Option<Rect> {
        None
    }
    pub fn move_abs(_ax: i32, _ay: i32) {}
    pub fn button(_right: bool, _down: bool) {}
    pub fn wheel(_units: i32, _horizontal: bool) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    const ONE: Rect = Rect { x: 0, y: 0, w: 1920, h: 1080 };

    #[test]
    fn screens_join_into_one_virtual_desktop() {
        // A second screen on the left and a third above: negative coordinates are normal on Windows.
        let s = [ONE, Rect { x: -1280, y: 100, w: 1280, h: 1024 }, Rect { x: 0, y: -1440, w: 2560, h: 1440 }];
        assert_eq!(union(&s), Some(Rect { x: -1280, y: -1440, w: 3840, h: 2564 }));
        assert_eq!(union(&[ONE]), Some(ONE));
        assert_eq!(union(&[]), None);
        assert_eq!(union(&[Rect { x: 5, y: 5, w: 0, h: 0 }]), None, "empty screens don't count");
    }

    #[test]
    fn normalized_points_reach_every_pixel_and_no_further() {
        assert_eq!(to_pixel(ONE, 0.0, 0.0), (0, 0));
        assert_eq!(to_pixel(ONE, 1.0, 1.0), (1919, 1079));
        assert_eq!(to_pixel(ONE, 0.5, 0.5), (960, 540));
        assert_eq!(to_pixel(ONE, -3.0, 9.0), (0, 1079), "clamped inside");
        assert_eq!(to_pixel(ONE, f64::NAN, f64::INFINITY), (960, 540), "nonsense goes to the middle");
        let two = Rect { x: -1920, y: 0, w: 3840, h: 1080 };
        assert_eq!(to_pixel(two, 0.0, 0.0), (-1920, 0), "the left screen is reachable");
        assert_eq!(to_pixel(two, 1.0, 0.0), (1919, 0));
    }

    #[test]
    fn absolute_coordinates_span_0_to_65535() {
        assert_eq!(to_absolute(ONE, 0, 0), (0, 0));
        assert_eq!(to_absolute(ONE, 1919, 1079), (65535, 65535));
        let (ax, ay) = to_absolute(ONE, 960, 540);
        assert!((ax - 32785).abs() <= 1 && (ay - 32798).abs() <= 1, "{ax} {ay}");
        let two = Rect { x: -1920, y: 0, w: 3840, h: 1080 };
        assert_eq!(to_absolute(two, -1920, 0).0, 0);
        assert_eq!(to_absolute(two, 1919, 0).0, 65535);
        assert_eq!(to_absolute(two, 5000, -9), (65535, 0), "clamped");
        assert_eq!(to_absolute(Rect { x: 0, y: 0, w: 1, h: 1 }, 0, 0), (0, 0), "no divide by zero");
        // Round trip: every pixel maps back to itself (within one) through the normalized point.
        for px in [0, 1, 517, 1918, 1919] {
            let (ax, _) = to_absolute(ONE, px, 0);
            let back = (ax as f64 / 65535.0 * 1919.0).round() as i32;
            assert!((back - px).abs() <= 1, "{px} → {ax} → {back}");
        }
    }

    #[test]
    fn wheel_and_rate_limit() {
        assert_eq!(wheel_units(1.0), 120);
        assert_eq!(wheel_units(-0.5), -60);
        assert_eq!(wheel_units(99.0), 1200, "at most 10 notches");
        assert_eq!(wheel_units(f64::NAN), 0);
        let mut l = Limiter::new(Duration::from_millis(16));
        let t = Instant::now();
        assert!(l.allow(t));
        assert!(!l.allow(t + Duration::from_millis(5)));
        assert!(l.allow(t + Duration::from_millis(17)));
        assert!(!l.allow(t + Duration::from_millis(20)));
    }

    #[test]
    fn nothing_moves_until_armed() {
        // Disarmed by default: every action is refused (on Windows "off", elsewhere "not supported").
        assert!(armed().is_err());
        assert!(mouse_button("left".into(), "click".into()).is_err());
        assert!(mouse_scroll(1.0, None).is_err());
        if !platform::SUPPORTED {
            assert!(armed().unwrap_err().to_string().contains("isn't supported"));
        }
    }
}
