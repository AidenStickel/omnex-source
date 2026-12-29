//! Companion Part 1d: what the desktop companion needs for play. The open windows (to peek from behind, climb, sit
//! on and nap in a corner of), a small push of a window by a few pixels (Windows only; never Omnex's own windows,
//! never the window you're typing in), the screens' work areas, the "follow the laser" key (a thread moves a red
//! dot window with the mouse while the key is held), small click-through overlay windows (the laser dot, the
//! pixel it throws back, the block tower), saving a photo to Pictures\Omnex, and filing an offline wiki (.zim)
//! dropped on it in the Library. On a Mac the push and the laser do nothing.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

/// A window on screen, logical px of the companion window, front first.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Win {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub focused: bool,
}

/// Omnex's own companion windows never count (the companion, its overlays).
pub fn own_title(title: &str) -> bool {
    title.starts_with("Omnex companion") || title.starts_with("Omnex overlay")
}

/// The open windows it can play with (not minimized, titled, not its own), front first.
#[tauri::command]
pub async fn companion_windows(window: WebviewWindow) -> AppResult<Vec<Win>> {
    let s = window.scale_factor().unwrap_or(1.0);
    tauri::async_runtime::spawn_blocking(move || {
        xcap::Window::all()
            .unwrap_or_default()
            .into_iter()
            .filter(|w| !w.is_minimized().unwrap_or(true))
            .filter(|w| {
                let t = w.title().unwrap_or_default();
                !t.trim().is_empty() && !own_title(&t)
            })
            .filter_map(|w| {
                let (x, y, ww, hh) = frame(&w)?;
                Some(Win { id: w.id().ok()?, x: x / s, y: y / s, w: ww / s, h: hh / s, focused: w.is_focused().unwrap_or(false) })
            })
            .filter(|w| w.w >= 60.0 && w.h >= 40.0)
            .collect()
    })
    .await
    .map_err(err)
}

/// The whole window (title bar included), physical px.
#[cfg(windows)]
fn frame(w: &xcap::Window) -> Option<(f64, f64, f64, f64)> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let id = w.id().ok()? as usize;
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    // SAFETY: `id` is a window handle from EnumWindows; GetWindowRect fails safely if it closed since.
    let ok = unsafe { GetWindowRect(id as _, &mut r) };
    (ok != 0).then(|| (r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64))
}

#[cfg(not(windows))]
fn frame(w: &xcap::Window) -> Option<(f64, f64, f64, f64)> {
    Some((w.x().ok()? as f64, w.y().ok()? as f64, w.width().ok()? as f64, w.height().ok()? as f64))
}

/// A push is at most this many logical px each way.
pub const MAX_NUDGE: f64 = 8.0;

/// The push, clamped, in physical px.
pub fn nudge_px(dx: f64, dy: f64, scale: f64) -> (i32, i32) {
    let c = |v: f64| (v.clamp(-MAX_NUDGE, MAX_NUDGE) * scale.max(0.5)).round() as i32;
    (c(dx), c(dy))
}

/// Playfully pushes a small window a few pixels (the "push small windows" setting). Refuses Omnex's own windows and
/// the window in front while you're typing (input in the last 2 s).
#[tauri::command]
pub fn companion_nudge(window: WebviewWindow, id: u32, dx: f64, dy: f64) -> AppResult<()> {
    let (px, py) = nudge_px(dx, dy, window.scale_factor().unwrap_or(1.0));
    nudge(id, px, py)
}

#[cfg(windows)]
fn nudge(id: u32, px: i32, py: i32) -> AppResult<()> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsWindow, SetWindowPos, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER};
    let hwnd = id as usize as _;
    // SAFETY: plain Win32 calls on a window handle from EnumWindows; each fails safely if the window closed since,
    // and every pointer is to a local that outlives the call.
    unsafe {
        if IsWindow(hwnd) == 0 {
            return Err(err("That window is gone."));
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            return Err(err("It doesn't push Omnex's own windows."));
        }
        if GetForegroundWindow() == hwnd && crate::voice3::extras::idle_secs() < 2 {
            return Err(err("You're typing in that window."));
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd, &mut r) == 0 {
            return Err(err("That window is gone."));
        }
        if SetWindowPos(hwnd, std::ptr::null_mut(), r.left + px, r.top + py, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE) == 0 {
            return Err(err("That window can't be moved."));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn nudge(_id: u32, _px: i32, _py: i32) -> AppResult<()> {
    Ok(())
}

/// Work areas left to right (then top to bottom), so "Screen 1" is the leftmost.
pub fn sort_areas(mut a: Vec<[f64; 4]>) -> Vec<[f64; 4]> {
    a.sort_by(|p, q| p[0].total_cmp(&q[0]).then(p[1].total_cmp(&q[1])));
    a
}

/// Every screen's work area (without the taskbar): left, top, right, bottom, in the companion window's logical px.
#[tauri::command]
pub fn companion_monitors(app: AppHandle, window: WebviewWindow) -> AppResult<Vec<[f64; 4]>> {
    let s = window.scale_factor().unwrap_or(1.0);
    let ms = app.available_monitors().map_err(err)?;
    let areas = ms
        .iter()
        .map(|m| {
            let wa = m.work_area();
            [wa.position.x as f64 / s, wa.position.y as f64 / s, (wa.position.x as f64 + wa.size.width as f64) / s, (wa.position.y as f64 + wa.size.height as f64) / s]
        })
        .collect();
    Ok(sort_areas(areas))
}

// ---------- the laser ----------

/// The Windows virtual-key code for a laser key setting (None = off or unknown).
pub fn laser_vk(key: &str) -> Option<u32> {
    match key {
        "f8" => Some(0x77),
        "f9" => Some(0x78),
        "scroll" => Some(0x91),
        "rctrl" => Some(0xA3),
        "ralt" => Some(0xA5),
        _ => None,
    }
}

static LASER_VK: AtomicU32 = AtomicU32::new(0);
static LASER_RUNNING: AtomicBool = AtomicBool::new(false);
static LASER_HELD: AtomicBool = AtomicBool::new(false);

/// Sets the laser key ("" = off) and says whether it is held now. While held, a thread keeps a red dot window on the
/// mouse (about 120 times a second); it stops with the companion window or when the key setting goes off.
#[tauri::command]
pub fn companion_laser(app: AppHandle, key: String) -> bool {
    let vk = laser_vk(&key).unwrap_or(0);
    LASER_VK.store(vk, Ordering::Relaxed);
    if vk != 0 && cfg!(windows) && !LASER_RUNNING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || laser_loop(app));
    }
    vk != 0 && LASER_HELD.load(Ordering::Relaxed)
}

fn laser_loop(app: AppHandle) {
    let mut shown = false;
    loop {
        let vk = LASER_VK.load(Ordering::Relaxed);
        if vk == 0 || app.get_webview_window(super::LABEL).is_none() {
            break;
        }
        let held = key_down(vk);
        LASER_HELD.store(held, Ordering::Relaxed);
        if held {
            if let Ok(c) = app.cursor_position() {
                let _ = place_physical(&app, "dot", c.x - 9.0, c.y - 9.0, 18.0, Some(r#"{"look":"laser"}"#));
                shown = true;
            }
        } else if shown {
            hide(&app, "dot");
            shown = false;
        }
        std::thread::sleep(std::time::Duration::from_millis(8));
    }
    hide(&app, "dot");
    LASER_HELD.store(false, Ordering::Relaxed);
    LASER_RUNNING.store(false, Ordering::SeqCst);
}

#[cfg(windows)]
fn key_down(vk: u32) -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    // SAFETY: reads the key's state; no pointers.
    (unsafe { GetAsyncKeyState(vk as i32) } as u16 & 0x8000) != 0
}

#[cfg(not(windows))]
fn key_down(_vk: u32) -> bool {
    false
}

// ---------- overlay windows ----------

/// The overlay names it may show.
pub fn overlay_label(name: &str) -> Option<String> {
    matches!(name, "dot" | "blocks" | "mouse").then(|| format!("omnex-companion-{name}"))
}

/// Percent-encodes text for the overlay page's query string.
pub fn pct(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn hide(app: &AppHandle, name: &str) {
    if let Some(w) = overlay_label(name).and_then(|l| app.get_webview_window(&l)) {
        let _ = w.hide();
    }
}

/// The overlay window (made on first use): transparent, click-through, always on top, off the taskbar. The camera's
/// hands-free mouse uses "mouse" for its cursor ring (camera/mouse.rs).
pub(crate) fn overlay(app: &AppHandle, name: &str, w: f64, h: f64, state: Option<&str>) -> AppResult<WebviewWindow> {
    let label = overlay_label(name).ok_or_else(|| err("Unknown overlay."))?;
    if let Some(win) = app.get_webview_window(&label) {
        if let Some(s) = state {
            let _ = win.eval(format!("window.ov&&window.ov({s})"));
        }
        return Ok(win);
    }
    let url = format!("companion-overlay.html?s={}", pct(state.unwrap_or("{}")));
    let win = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title("Omnex overlay")
        .inner_size(w, h)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(err)?;
    let _ = win.set_ignore_cursor_events(true);
    Ok(win)
}

fn place_physical(app: &AppHandle, name: &str, x: f64, y: f64, size: f64, state: Option<&str>) -> AppResult<()> {
    let win = overlay(app, name, size, size, state)?;
    win.set_position(tauri::PhysicalPosition::new(x.round() as i32, y.round() as i32)).map_err(err)?;
    if !win.is_visible().unwrap_or(false) {
        win.show().map_err(err)?;
    }
    Ok(())
}

/// Shows (at x, y, w × h, logical px) or hides a small overlay window: "dot" (the laser dot or the pixel it throws
/// back) or "blocks" (the block tower on the taskbar). `state` is passed to the page (look, block count).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn companion_overlay(app: AppHandle, name: String, show: bool, x: f64, y: f64, w: f64, h: f64, state: Option<serde_json::Value>) -> AppResult<()> {
    if !show {
        hide(&app, &name);
        return Ok(());
    }
    let st = state.map(|v| v.to_string());
    let win = overlay(&app, &name, w, h, st.as_deref())?;
    win.set_size(tauri::LogicalSize::new(w.max(1.0), h.max(1.0))).map_err(err)?;
    win.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
    win.show().map_err(err)?;
    let _ = win.set_ignore_cursor_events(true);
    Ok(())
}

// ---------- photo and Library ----------

/// A safe photo file name: letters, digits, "-", "_", ".", ending in .png or .gif, no leading dot.
pub fn photo_name_ok(name: &str) -> bool {
    name.len() <= 120
        && !name.starts_with('.')
        && !name.contains("..")
        && (name.ends_with(".png") || name.ends_with(".gif"))
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Saves a photo of the companion (base64 PNG or GIF) to Pictures\Omnex and returns where.
#[tauri::command]
pub fn companion_save_photo(app: AppHandle, name: String, data: String) -> AppResult<String> {
    use base64::Engine;
    if !photo_name_ok(&name) {
        return Err(err("That isn't a photo name."));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|_| err("The photo didn't come through."))?;
    if bytes.len() > 20_000_000 {
        return Err(err("The photo is too big."));
    }
    let dir = app.path().picture_dir().map_err(err)?.join("Omnex");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(&name);
    std::fs::write(&path, bytes)?;
    Ok(path.display().to_string())
}

/// The Library's file name for a dropped file: unsupported characters become "_"; only .zim (offline wikis).
pub fn library_name(file: &str) -> Option<String> {
    let clean: String = file.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c } else { '_' }).collect();
    crate::library::safe_file(clean.trim_start_matches('.'))
}

/// Files an offline wiki (.zim) dropped on the companion in the Library folder; returns its name there.
#[tauri::command]
pub fn companion_library_file(app: AppHandle, path: String) -> AppResult<String> {
    let src = std::path::PathBuf::from(&path);
    let file = src.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
    let name = library_name(&file).ok_or_else(|| err("The Library keeps offline wikis (.zim files)."))?;
    if !src.is_file() {
        return Err(err("That file is gone."));
    }
    let dest = crate::library::folder(&app)?.join(&name);
    if dest.exists() {
        return Err(err("It's already in your Library."));
    }
    std::fs::copy(&src, &dest)?;
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn its_own_windows_never_count() {
        assert!(own_title("Omnex companion"));
        assert!(own_title("Omnex overlay"));
        assert!(!own_title("Omnex"));
        assert!(!own_title("main.rs - Visual Studio Code"));
    }

    #[test]
    fn a_push_is_a_few_pixels_at_most() {
        assert_eq!(nudge_px(3.0, 0.0, 1.0), (3, 0));
        assert_eq!(nudge_px(-40.0, 2.0, 1.5), (-12, 3));
        assert_eq!(nudge_px(4.0, -4.0, 2.0), (8, -8));
    }

    #[test]
    fn screens_go_left_to_right() {
        let a = sort_areas(vec![[1920.0, 0.0, 3840.0, 1040.0], [-1920.0, 0.0, 0.0, 1040.0], [0.0, 0.0, 1920.0, 1040.0]]);
        assert_eq!(a[0][0], -1920.0);
        assert_eq!(a[2][0], 1920.0);
    }

    #[test]
    fn laser_keys_map_to_virtual_keys() {
        assert_eq!(laser_vk("f8"), Some(0x77));
        assert_eq!(laser_vk("ralt"), Some(0xA5));
        assert_eq!(laser_vk(""), None);
        assert_eq!(laser_vk("a"), None);
    }

    #[test]
    fn overlays_are_only_the_known_ones() {
        assert_eq!(overlay_label("dot").as_deref(), Some("omnex-companion-dot"));
        assert_eq!(overlay_label("blocks").as_deref(), Some("omnex-companion-blocks"));
        assert_eq!(overlay_label("mouse").as_deref(), Some("omnex-companion-mouse"));
        assert_eq!(overlay_label("../x"), None);
    }

    #[test]
    fn the_overlay_state_is_url_safe() {
        assert_eq!(pct(r#"{"blocks":3}"#), "%7B%22blocks%22%3A3%7D");
        assert_eq!(pct("a-b_c.d~"), "a-b_c.d~");
    }

    #[test]
    fn photo_names_are_safe() {
        assert!(photo_name_ok("CRT-Bot-2026-12-26-15-30-12.png"));
        assert!(photo_name_ok("CRT-Bot-2026-12-26-15-30-12.gif"));
        assert!(!photo_name_ok("../evil.png"));
        assert!(!photo_name_ok("photo.exe"));
        assert!(!photo_name_ok("a b.png"));
        assert!(!photo_name_ok(".png"));
    }

    #[test]
    fn only_offline_wikis_go_in_the_library() {
        assert_eq!(library_name("wikipedia_en_top.zim").as_deref(), Some("wikipedia_en_top.zim"));
        assert_eq!(library_name("My Wiki (2026).zim").as_deref(), Some("My_Wiki__2026_.zim"));
        assert_eq!(library_name("notes.pdf"), None);
        assert_eq!(library_name("..zim"), None);
    }
}
