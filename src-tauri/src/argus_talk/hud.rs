//! Argus's full HUD (owner's answer 9, 2026-12-27, spec docs/superpowers/specs/2026-12-27-jarvis-next.md): "Argus,
//! HUD on" lays one transparent, always-on-top, click-through window over every monitor (the owner's four 1920 x
//! 1080 screens in a row, x -1920 to 5760), like the helmet view in the films. The page (`index.html?window=hud`,
//! src/lib/argus/hud/HudWindow.tsx) draws the panels; the main window sends it the data. Clicks pass through except
//! on the HUD's own buttons (the page toggles `companion_passthrough` from its hit test). Esc hides it: while it
//! shows, a small thread watches the Esc key (the window never takes focus, so it can't hear keys itself).

use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const LABEL: &str = "omnex-hud";
/// Sent to every window when Esc (or "HUD off") hides the HUD.
pub const CLOSED_EVENT: &str = "omnex://argus-hud-closed";

static WATCHING: AtomicBool = AtomicBool::new(false);
static EDITING: AtomicBool = AtomicBool::new(false);
/// Sent to the HUD page when edit mode starts or ends ({ on }).
pub const EDIT_EVENT: &str = "omnex://argus-hud-edit";

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

/// One monitor, physical pixels: left, top, right, bottom.
pub type PRect = [i32; 4];

/// The box around every monitor (left, top, width, height), physical pixels. None without monitors.
pub fn union(rects: &[PRect]) -> Option<(i32, i32, u32, u32)> {
    let l = rects.iter().map(|r| r[0]).min()?;
    let t = rects.iter().map(|r| r[1]).min()?;
    let r = rects.iter().map(|r| r[2]).max()?;
    let b = rects.iter().map(|r| r[3]).max()?;
    (r > l && b > t).then(|| (l, t, (r - l) as u32, (b - t) as u32))
}

/// Each monitor inside the window, in the page's CSS pixels (relative to the window's top-left, divided by its scale).
pub fn relative(rects: &[PRect], origin: (i32, i32), scale: f64) -> Vec<[f64; 4]> {
    let s = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    rects
        .iter()
        .map(|r| [(r[0] - origin.0) as f64 / s, (r[1] - origin.1) as f64 / s, (r[2] - origin.0) as f64 / s, (r[3] - origin.1) as f64 / s])
        .collect()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HudScreens {
    /// Each monitor in the page's CSS pixels: left, top, right, bottom.
    pub screens: Vec<[f64; 4]>,
    /// The index of the main monitor (the one holding 0,0).
    pub main: usize,
}

fn monitors(app: &AppHandle) -> Vec<PRect> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            [p.x, p.y, p.x + s.width as i32, p.y + s.height as i32]
        })
        .collect()
}

/// The main monitor: the one holding 0,0 (else the first).
pub fn main_of(rects: &[PRect]) -> usize {
    rects.iter().position(|r| r[0] <= 0 && 0 < r[2] && r[1] <= 0 && 0 < r[3]).unwrap_or(0)
}

fn window(app: &AppHandle) -> AppResult<WebviewWindow> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?window=hud".into()))
        .title("Argus HUD")
        .inner_size(800.0, 600.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(false)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .map_err(err)
}

fn hide(app: &AppHandle) -> bool {
    match app.get_webview_window(LABEL) {
        Some(w) if w.is_visible().unwrap_or(false) => {
            let _ = w.hide();
            true
        }
        _ => false,
    }
}

/// Shows the HUD over every monitor (true) or hides it (false). Returns the monitors in the page's pixels.
#[tauri::command]
pub async fn argus_hud_show(app: AppHandle, on: bool) -> AppResult<HudScreens> {
    let rects = monitors(&app);
    if !on {
        if hide(&app) {
            let _ = app.emit(CLOSED_EVENT, ());
        }
        return Ok(HudScreens { screens: vec![], main: 0 });
    }
    let (x, y, w, h) = union(&rects).ok_or_else(|| err("No monitors found."))?;
    let win = window(&app)?;
    win.set_position(tauri::PhysicalPosition::new(x, y)).map_err(err)?;
    win.set_size(tauri::PhysicalSize::new(w, h)).map_err(err)?;
    let _ = win.set_ignore_cursor_events(true);
    win.show().map_err(err)?;
    // Behind every app window, like a live wallpaper (owner, 2026-12-28); "edit the HUD" brings it forward.
    let _ = if EDITING.load(Ordering::SeqCst) { super::hud_layer::to_front(&win, (x, y), (w, h)) } else { super::hud_layer::to_background(&win, (x, y), (w, h)) };
    watch_esc(app.clone());
    let scale = win.scale_factor().unwrap_or(1.0);
    Ok(HudScreens { screens: relative(&rects, (x, y), scale), main: main_of(&rects) })
}

/// "Edit the HUD" (on): in front and taking clicks so its pieces can be moved, added and removed; "done" (off): back
/// behind the app windows. Returns the layer it went to.
#[tauri::command]
pub async fn argus_hud_edit(app: AppHandle, on: bool) -> AppResult<String> {
    EDITING.store(on, Ordering::SeqCst);
    let _ = app.emit(EDIT_EVENT, serde_json::json!({ "on": on }));
    let Some(win) = app.get_webview_window(LABEL).filter(|w| w.is_visible().unwrap_or(false)) else { return Ok("hidden".into()) };
    let (x, y, w, h) = union(&monitors(&app)).ok_or_else(|| err("No monitors found."))?;
    let layer = if on { super::hud_layer::to_front(&win, (x, y), (w, h))? } else { super::hud_layer::to_background(&win, (x, y), (w, h))? };
    Ok(layer.into())
}

/// The monitors again (the page asks when it loads), in its pixels.
#[tauri::command]
pub fn argus_hud_screens(app: AppHandle, window: WebviewWindow) -> HudScreens {
    let rects = monitors(&app);
    let origin = union(&rects).map(|(x, y, _, _)| (x, y)).unwrap_or((0, 0));
    HudScreens { screens: relative(&rects, origin, window.scale_factor().unwrap_or(1.0)), main: main_of(&rects) }
}

/// While the HUD shows: Esc hides it (pressed anywhere; the window never takes the keyboard).
fn watch_esc(app: AppHandle) {
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let mut was_down = esc_down();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(40));
            let visible = app.get_webview_window(LABEL).map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false);
            if !visible {
                break;
            }
            let down = esc_down();
            if down && !was_down && hide(&app) {
                let _ = app.emit(CLOSED_EVENT, ());
                break;
            }
            was_down = down;
        }
        WATCHING.store(false, Ordering::SeqCst);
    });
}

#[cfg(windows)]
fn esc_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
    // SAFETY: reads the key's state; no pointers.
    (unsafe { GetAsyncKeyState(VK_ESCAPE as i32) } as u16 & 0x8000) != 0
}

#[cfg(not(windows))]
fn esc_down() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const FOUR: [PRect; 4] = [[-1920, 0, 0, 1080], [0, 0, 1920, 1080], [1920, 0, 3840, 1080], [3840, 0, 5760, 1080]];

    #[test]
    fn spans_every_monitor() {
        assert_eq!(union(&FOUR), Some((-1920, 0, 7680, 1080)));
        assert_eq!(union(&[]), None);
        assert_eq!(union(&[[0, 0, 0, 0]]), None);
        // A taller monitor above the row widens the box upward.
        assert_eq!(union(&[[0, 0, 1920, 1080], [200, -1440, 2760, 0]]), Some((0, -1440, 2760, 2520)));
    }

    #[test]
    fn monitors_inside_the_window() {
        let r = relative(&FOUR, (-1920, 0), 1.0);
        assert_eq!(r[0], [0.0, 0.0, 1920.0, 1080.0]);
        assert_eq!(r[3], [5760.0, 0.0, 7680.0, 1080.0]);
        let half = relative(&FOUR[1..2], (0, 0), 2.0);
        assert_eq!(half[0], [0.0, 0.0, 960.0, 540.0]);
        assert_eq!(relative(&FOUR[1..2], (0, 0), 0.0)[0], [0.0, 0.0, 1920.0, 1080.0], "a bad scale counts as 1");
    }

    #[test]
    fn main_monitor_holds_the_origin() {
        assert_eq!(main_of(&FOUR), 1);
        assert_eq!(main_of(&[[100, 100, 200, 200]]), 0);
    }
}
