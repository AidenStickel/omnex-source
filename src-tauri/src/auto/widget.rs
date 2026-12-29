//! Autonomy widget (owner, 2026-12-28): "a moveable button for omnex that I can move anywhere on my monitors that
//! shows automation on or off with a toggle switch … and information for what it's working on."
//!
//! Its own small window (`index.html?window=autowidget`, src/components/auto/AutoWidget.tsx): transparent, frameless,
//! always on top, off the taskbar and never activated (`focusable(false)`, so clicks on it don't take the keyboard
//! from the program in front). The window is sized tightly to what it draws (the 180 x 40 pill, or the card when
//! expanded), so it never blocks clicks outside its own area. Dragging the pill moves the window with the system's
//! own move (any monitor); the spot is saved per device (`device.auto.widgetPos`, physical pixels) and restored,
//! pulled onto a monitor that still exists. Main Omnex only (not a test copy or Omnex Lab, like `auto::start`).

use std::sync::Mutex;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{blocking, AppError, AppResult};
use crate::storage::Db;

pub const LABEL: &str = "omnex-autowidget";
/// "1" / "0": the widget shows (default on).
pub const WIDGET_KEY: &str = "device.auto.widget";
/// "x,y": the pill's top-left in physical screen pixels.
pub const WIDGET_POS_KEY: &str = "device.auto.widgetPos";
/// The collapsed pill, logical pixels.
pub const PILL: (f64, f64) = (180.0, 40.0);

/// A screen area in physical pixels: left, top, right, bottom.
pub type PRect = [i32; 4];

/// Where the pill sits while collapsed (physical). Expanding may shift the window to keep the card on screen;
/// collapsing puts it back here.
static ANCHOR: Mutex<Option<(i32, i32)>> = Mutex::new(None);

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

fn main_only() -> AppResult<()> {
    if std::env::var_os(crate::versions::DATA_ENV).is_some_and(|v| !v.is_empty()) {
        return Err(AppError::Invalid("The automation widget runs in the main Omnex only.".into()));
    }
    Ok(())
}

/// The switch: on unless set to "0", "false" or "off".
pub fn is_on(v: Option<&str>) -> bool {
    !matches!(v.map(|s| s.trim().to_ascii_lowercase()).as_deref(), Some("0" | "false" | "off"))
}

/// "x,y" (whole or decimal numbers, physical pixels) → the point.
pub fn parse_pos(v: Option<&str>) -> Option<(i32, i32)> {
    let (x, y) = v?.split_once(',')?;
    let f = |s: &str| s.trim().parse::<f64>().ok().filter(|n| n.is_finite() && n.abs() < 1e6).map(|n| n.round() as i32);
    Some((f(x)?, f(y)?))
}

/// Keeps a `size` box at `pos` inside one of `areas`: the one it overlaps most, else the nearest. A box bigger
/// than the area sits at the area's top-left. No areas: unchanged.
pub fn clamp_into(pos: (i32, i32), size: (i32, i32), areas: &[PRect]) -> (i32, i32) {
    let overlap = |a: &PRect| -> i64 {
        let w = (pos.0 + size.0).min(a[2]) - pos.0.max(a[0]);
        let h = (pos.1 + size.1).min(a[3]) - pos.1.max(a[1]);
        if w > 0 && h > 0 { w as i64 * h as i64 } else { 0 }
    };
    let (cx, cy) = (pos.0 as i64 + size.0 as i64 / 2, pos.1 as i64 + size.1 as i64 / 2);
    let dist = |a: &PRect| -> i64 {
        let dx = (a[0] as i64 - cx).max(cx - a[2] as i64).max(0);
        let dy = (a[1] as i64 - cy).max(cy - a[3] as i64).max(0);
        dx * dx + dy * dy
    };
    let best = areas.iter().filter(|a| overlap(a) > 0).max_by_key(|a| overlap(a)).or_else(|| areas.iter().min_by_key(|a| dist(a)));
    let Some(a) = best else { return pos };
    (pos.0.min(a[2] - size.0).max(a[0]), pos.1.min(a[3] - size.1).max(a[1]))
}

/// The work area (no taskbar) of every monitor, physical pixels.
fn areas(app: &AppHandle) -> Vec<PRect> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let w = m.work_area();
            [w.position.x, w.position.y, w.position.x + w.size.width as i32, w.position.y + w.size.height as i32]
        })
        .collect()
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    app.state::<Db>().setting_get(key).ok().flatten()
}

fn set_anchor(p: (i32, i32)) {
    *ANCHOR.lock().unwrap_or_else(|e| e.into_inner()) = Some(p);
}

fn anchor() -> Option<(i32, i32)> {
    *ANCHOR.lock().unwrap_or_else(|e| e.into_inner())
}

/// Opens (or shows) the widget where it was last, else near the top right of the main screen.
pub fn open(app: &AppHandle) -> AppResult<()> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return w.show().map_err(err);
    }
    let win = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?window=autowidget".into()))
        .title("Omnex automation")
        .inner_size(PILL.0, PILL.1)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .map_err(err)?;
    let scale = win.scale_factor().unwrap_or(1.0);
    let size = ((PILL.0 * scale).round() as i32, (PILL.1 * scale).round() as i32);
    let list = areas(app);
    let main = app.primary_monitor().ok().flatten().map(|m| {
        let w = m.work_area();
        (w.position.x + w.size.width as i32, w.position.y)
    });
    let fallback = main.map(|(right, top)| (right - size.0 - 24, top + 24)).unwrap_or((24, 24));
    let pos = clamp_into(parse_pos(setting(app, WIDGET_POS_KEY).as_deref()).unwrap_or(fallback), size, &list);
    let _ = win.set_position(tauri::PhysicalPosition::new(pos.0, pos.1));
    set_anchor(pos);
    win.show().map_err(err)?;
    let _ = win.set_always_on_top(true);
    Ok(())
}

/// At launch (main Omnex only): opens the widget unless its switch is off.
pub fn start(app: &AppHandle) {
    if !is_on(setting(app, WIDGET_KEY).as_deref()) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(3000)).await;
        if let Err(e) = open(&app) {
            eprintln!("auto widget: {e}");
        }
    });
}

/// The widget's one command (handlers.rs is at its size cap). `op`: "glance" (the reading, every ~3 s while it is
/// open), "show" / "hide" (saves the switch: the Autonomy page, voice, the widget's Hide button), "fit" (`w`, `h`)
/// and "drag". Fit and drag work only from the widget's own window.
#[tauri::command]
pub async fn auto_widget(app: AppHandle, window: WebviewWindow, op: String, w: Option<f64>, h: Option<f64>) -> AppResult<Value> {
    match op.as_str() {
        "glance" => {
            let r = super::roots(&app);
            let g = blocking(move || Ok(super::glance::glance(&r))).await?;
            serde_json::to_value(g).map_err(err)
        }
        "show" | "hide" => show(&app, op == "show").map(Value::from),
        "fit" => fit(&app, &window, w.unwrap_or(0.0), h.unwrap_or(0.0)).map(|_| Value::Null),
        "drag" => drag(window).map(|_| Value::Null),
        _ => Err(AppError::Invalid(format!("Unknown widget step: {op}"))),
    }
}

/// Shows or hides the widget and saves the switch; tells open windows (the Autonomy page's switch follows).
fn show(app: &AppHandle, on: bool) -> AppResult<bool> {
    main_only()?;
    app.state::<Db>().setting_set(WIDGET_KEY, if on { "1" } else { "0" })?;
    if on {
        open(app)?;
    } else if let Some(w) = app.get_webview_window(LABEL) {
        w.close().map_err(err)?;
    }
    let _ = app.emit(super::EVENT, ());
    Ok(on)
}

fn own(window: &WebviewWindow) -> AppResult<()> {
    if window.label() == LABEL { Ok(()) } else { Err(AppError::Invalid("Only the automation widget can do that.".into())) }
}

/// Sizes the window to what the widget draws (logical pixels; the pill or the card) and keeps it on its monitor.
/// The pill's spot (the anchor) stays put; collapsing returns there.
fn fit(app: &AppHandle, window: &WebviewWindow, w: f64, h: f64) -> AppResult<()> {
    own(window)?;
    let ok = |v: f64, lo: f64, hi: f64| if v.is_finite() { v.clamp(lo, hi) } else { lo };
    let s = window.scale_factor().unwrap_or(1.0);
    let size = ((ok(w, 120.0, 420.0) * s).round() as i32, (ok(h, 32.0, 560.0) * s).round() as i32);
    let at = anchor().or_else(|| window.outer_position().ok().map(|p| (p.x, p.y))).unwrap_or((0, 0));
    let pos = clamp_into(at, size, &areas(app));
    window.set_size(tauri::PhysicalSize::new(size.0 as u32, size.1 as u32)).map_err(err)?;
    window.set_position(tauri::PhysicalPosition::new(pos.0, pos.1)).map_err(err)
}

/// Starts the system's own window move (the pill was dragged). When the mouse button is let go, the new spot is
/// saved as the anchor and in `device.auto.widgetPos`.
fn drag(window: WebviewWindow) -> AppResult<()> {
    own(&window)?;
    window.start_dragging().map_err(err)?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        let end = std::time::Instant::now() + std::time::Duration::from_secs(120);
        while button_down() && std::time::Instant::now() < end {
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        if let Ok(p) = window.outer_position() {
            set_anchor((p.x, p.y));
            let _ = window.app_handle().state::<Db>().setting_set(WIDGET_POS_KEY, &format!("{},{}", p.x, p.y));
        }
    });
    Ok(())
}

#[cfg(windows)]
fn button_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    // SAFETY: reads the button's state; no pointers.
    (unsafe { GetAsyncKeyState(VK_LBUTTON as i32) } as u16 & 0x8000) != 0
}

#[cfg(not(windows))]
fn button_down() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const FOUR: [PRect; 4] = [[-1920, 0, 0, 1040], [0, 0, 1920, 1040], [1920, 0, 3840, 1040], [3840, 0, 5760, 1040]];

    #[test]
    fn switch_defaults_on() {
        assert!(is_on(None) && is_on(Some("1")) && is_on(Some("")) && is_on(Some("true")));
        assert!(!is_on(Some("0")) && !is_on(Some(" OFF ")) && !is_on(Some("false")));
    }

    #[test]
    fn positions_parse() {
        assert_eq!(parse_pos(Some("-1700,40")), Some((-1700, 40)));
        assert_eq!(parse_pos(Some(" 12.6 , 7 ")), Some((13, 7)));
        for bad in [None, Some(""), Some("1"), Some("a,b"), Some("1,NaN"), Some("1e9,0")] { assert_eq!(parse_pos(bad), None, "{bad:?}"); }
    }

    #[test]
    fn stays_where_it_fits() {
        assert_eq!(clamp_into((-1700, 40), (180, 40), &FOUR), (-1700, 40), "monitor 1 (left of the main one) is fine");
        assert_eq!(clamp_into((5000, 500), (180, 40), &FOUR), (5000, 500));
    }

    #[test]
    fn pulls_back_onto_a_monitor() {
        // Off the right edge of the last monitor.
        assert_eq!(clamp_into((5700, 1030), (180, 40), &FOUR), (5580, 1000));
        // Straddling two monitors: goes to the one it overlaps most.
        assert_eq!(clamp_into((1850, 100), (180, 40), &FOUR), (1920, 100));
        assert_eq!(clamp_into((1780, 100), (180, 40), &FOUR), (1740, 100));
    }

    #[test]
    fn a_gone_monitor_moves_it_to_the_nearest() {
        // Saved on monitor 4, which is unplugged now: the nearest left is the main one.
        let two = [FOUR[0], FOUR[1]];
        assert_eq!(clamp_into((5000, 500), (180, 40), &two), (1740, 500));
        // Saved above every screen.
        assert_eq!(clamp_into((-1000, -900), (180, 40), &two), (-1000, 0));
        assert_eq!(clamp_into((9, 9), (180, 40), &[]), (9, 9), "no monitors: unchanged");
    }

    #[test]
    fn a_card_bigger_than_the_room_left_shifts_up_and_left() {
        // The expanded card (300 x 420) from a pill near the bottom right of the main screen.
        assert_eq!(clamp_into((1700, 1000), (300, 420), &FOUR[1..2]), (1620, 620));
        // Too big for the area: top-left.
        assert_eq!(clamp_into((10, 10), (3000, 2000), &FOUR[1..2]), (0, 0));
    }
}
