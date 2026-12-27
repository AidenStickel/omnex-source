//! Argus Hands: operating apps on screen (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md, answer 6).
//! The window plans one step at a time (src/lib/argus/hands/loop.ts); this side reads the window in front (UI
//! Automation, hands_uia.rs), finds things in a screenshot with the local vision model when UIA can't, and does one
//! step with SendInput (hands_input.rs).
//!
//! Safety, enforced here as well as in the window:
//! - Hard limits in every mode: never type passwords or payment details, never buy, never send or post, never
//!   delete, never answer a Windows permission (UAC) or "Allow" prompt. Those steps are refused here.
//! - While Argus works, a click-through banner says so, and three things stop it at once: the owner says "stop"
//!   (the window calls `argus_hands_stop`), presses Esc, or flings the mouse into an outer screen corner.
//! - Every step checks the stop flag first; a stopped run does nothing more until the next `argus_hands_begin`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
#[cfg(windows)]
use std::time::Duration;
use std::time::Instant;

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use super::hands_input as input;
use super::hands_uia::{self as uia, Element, Observation};
use crate::error::{AppError, AppResult};

pub const STOP_EVENT: &str = "argus-hands-stopped";
const BANNER: &str = "omnex-argus-hands";
/// The local model for pictures (and the window's planner): the owner's measured best, thinking off.
pub const MODEL_KEY: &str = "argus.handsModel";
pub const DEFAULT_MODEL: &str = "ollama::qwen4:35b-a3b";
pub const VISION_KEY: &str = "argus.handsVision";
pub const CORNER_KEY: &str = "argus.handsCornerStop";
pub const ESC_KEY: &str = "argus.handsEscStop";

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

static WORKING: AtomicBool = AtomicBool::new(false);
static STOPPED: AtomicBool = AtomicBool::new(false);
static REASON: Mutex<String> = Mutex::new(String::new());
/// Argus is pressing keys itself (its own Esc doesn't count as the owner's).
static SELF_KEYS: AtomicBool = AtomicBool::new(false);

// ---------- hard limits ----------

fn words(s: &str) -> String {
    format!(" {} ", s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" "))
}

fn any(hay: &str, list: &[&str]) -> bool {
    list.iter().any(|w| hay.contains(&format!(" {w} ")))
}

pub const BUY: &[&str] = &["buy", "buy now", "purchase", "place order", "place your order", "checkout", "check out", "pay", "pay now", "subscribe", "add to cart", "complete order", "confirm purchase", "add payment", "donate", "upgrade now"];
pub const SEND: &[&str] = &["send", "send message", "post", "tweet", "publish", "reply", "reply all", "forward", "share", "comment", "submit comment", "upload"];
pub const DELETE: &[&str] = &["delete", "remove", "uninstall", "erase", "permanently", "empty recycle bin", "wipe", "format", "discard", "trash", "move to trash", "reset this pc"];
pub const ALLOW: &[&str] = &["allow", "grant", "permit", "run as administrator", "yes allow", "always allow"];
pub const SECRET_FIELD: &[&str] = &["password", "passcode", "passphrase", "pin", "cvv", "cvc", "security code", "card number", "credit card", "debit card", "expiration", "expiry", "iban", "routing number", "account number", "ssn", "social security", "2fa", "one time code", "verification code"];

/// Why Argus must not do this step itself (None = allowed). `op` is "click" / "type" / "set" / "keys".
pub fn never_reason(op: &str, name: &str, kind: &str, password: bool, text: &str, obs_title: &str, obs_exe: &str) -> Option<String> {
    if uia::is_uac(obs_exe, obs_title) {
        return Some("That's a Windows permission prompt. Only you can answer it.".into());
    }
    let n = words(name);
    match op {
        "type" | "set" => {
            if password || any(&n, SECRET_FIELD) {
                return Some("Argus never types passwords or payment details. Please fill that in yourself.".into());
            }
            if let Some(why) = crate::pc::refuse_typing(text, obs_title) {
                return Some(why);
            }
        }
        "click" => {
            if any(&n, BUY) {
                return Some("Argus never buys anything. You'll need to click that yourself.".into());
            }
            if any(&n, SEND) {
                return Some("Argus never sends or posts for you. You'll need to click that yourself.".into());
            }
            if any(&n, DELETE) {
                return Some("Argus never deletes anything. You'll need to do that part yourself.".into());
            }
            if any(&n, ALLOW) && kind != "link" {
                return Some("That's a permission prompt. Only you can allow it.".into());
            }
        }
        "keys" if input::parse_combo(text).map(|c| input::is_delete_combo(&c)).unwrap_or(false) => {
            return Some("Argus never deletes anything. You'll need to do that part yourself.".into());
        }
        _ => {}
    }
    None
}

// ---------- the stop corner ----------

/// A monitor box: x, y, w, h (physical px).
pub type Mon = [i32; 4];

fn inside(mons: &[Mon], x: i32, y: i32) -> bool {
    mons.iter().any(|m| x >= m[0] && y >= m[1] && x < m[0] + m[2] && y < m[1] + m[3])
}

/// Is (x, y) within `margin` px of an outer screen corner: one where the cursor stops because no screen
/// continues past it sideways or up/down? With four screens in a row only the row's four ends count.
pub fn outer_corner(mons: &[Mon], x: i32, y: i32, margin: i32) -> bool {
    for m in mons {
        let (l, t, r, b) = (m[0], m[1], m[0] + m[2] - 1, m[1] + m[3] - 1);
        for (cx, cy, dx, dy) in [(l, t, -1, -1), (r, t, 1, -1), (l, b, -1, 1), (r, b, 1, 1)] {
            let near = (x - cx).abs() <= margin && (y - cy).abs() <= margin && inside(&[*m], x, y);
            if near && !inside(mons, cx + dx * 2, cy) && !inside(mons, cx, cy + dy * 2) {
                return true;
            }
        }
    }
    false
}

/// A fling: the cursor travelled at least `min_px` within the samples (each (ms, x, y), oldest first).
pub fn is_fling(samples: &[(u64, i32, i32)], window_ms: u64, min_px: f64) -> bool {
    let Some(&(t1, x1, y1)) = samples.last() else { return false };
    samples.iter().filter(|(t, ..)| t1.saturating_sub(*t) <= window_ms).any(|&(_, x, y)| (((x1 - x) as f64).powi(2) + ((y1 - y) as f64).powi(2)).sqrt() >= min_px)
}

// ---------- state ----------

fn stop_now(app: &AppHandle, reason: &str) {
    if STOPPED.swap(true, Ordering::SeqCst) {
        return;
    }
    *REASON.lock().unwrap_or_else(|e| e.into_inner()) = reason.to_string();
    WORKING.store(false, Ordering::SeqCst);
    banner(app, None);
    let _ = app.emit(STOP_EVENT, serde_json::json!({ "reason": reason }));
}

fn check() -> AppResult<()> {
    if STOPPED.load(Ordering::SeqCst) {
        return Err(err("Stopped."));
    }
    if !WORKING.load(Ordering::SeqCst) {
        return Err(err("Argus isn't working on screen right now."));
    }
    Ok(())
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    app.state::<crate::storage::Db>().setting_get(key).ok().flatten()
}

fn monitors(app: &AppHandle) -> Vec<Mon> {
    app.available_monitors().map(|ms| ms.iter().map(|m| [m.position().x, m.position().y, m.size().width as i32, m.size().height as i32]).collect()).unwrap_or_default()
}

#[cfg(windows)]
fn watch(app: AppHandle, mons: Vec<Mon>, corner: bool, esc: bool) {
    std::thread::spawn(move || {
        let start = Instant::now();
        let mut samples: Vec<(u64, i32, i32)> = Vec::new();
        while WORKING.load(Ordering::SeqCst) && !STOPPED.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(25));
            if esc && !SELF_KEYS.load(Ordering::SeqCst) && input::os::key_down(0x1B) {
                stop_now(&app, "esc");
                break;
            }
            if !corner {
                continue;
            }
            let Some((x, y)) = input::os::cursor() else { continue };
            let ms = start.elapsed().as_millis() as u64;
            samples.push((ms, x, y));
            samples.retain(|(t, ..)| ms.saturating_sub(*t) <= 400);
            let own = *input::os::LAST_MOVE.lock().unwrap_or_else(|e| e.into_inner()) == Some((x, y));
            if !own && outer_corner(&mons, x, y, 3) && is_fling(&samples, 300, 250.0) {
                stop_now(&app, "corner");
                break;
            }
        }
    });
}

#[cfg(not(windows))]
fn watch(_app: AppHandle, _mons: Vec<Mon>, _corner: bool, _esc: bool) {}

/// The banner text for the page (JSON string), or None to hide it.
fn banner(app: &AppHandle, text: Option<&str>) {
    let Some(text) = text else {
        if let Some(w) = app.get_webview_window(BANNER) {
            let _ = w.hide();
        }
        return;
    };
    let js = serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into());
    let win = match app.get_webview_window(BANNER) {
        Some(w) => {
            let _ = w.eval(format!("window.hands&&window.hands({js})"));
            w
        }
        None => {
            let url = format!("argus-hands-overlay.html?t={}", crate::companion::play::pct(text));
            match WebviewWindowBuilder::new(app, BANNER, WebviewUrl::App(url.into()))
                .title("Argus is working")
                .inner_size(560.0, 54.0)
                .resizable(false)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .visible(false)
                .build()
            {
                Ok(w) => w,
                Err(_) => return,
            }
        }
    };
    let _ = win.set_ignore_cursor_events(true);
    // Top middle of the screen with the window being worked on.
    let (_, _, _, r) = uia::front();
    let (cx, cy) = (r[0] + r[2] / 2, r[1] + r[3] / 2);
    let mons = monitors(app);
    let m = mons.iter().find(|m| cx >= m[0] && cy >= m[1] && cx < m[0] + m[2] && cy < m[1] + m[3]).or(mons.first()).copied().unwrap_or([0, 0, 1920, 1080]);
    let scale = win.scale_factor().unwrap_or(1.0);
    let w = (560.0 * scale) as i32;
    let _ = win.set_position(tauri::PhysicalPosition::new(m[0] + (m[2] - w) / 2, m[1] + (12.0 * scale) as i32));
    let _ = win.show();
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandsState {
    pub working: bool,
    pub stopped: bool,
    pub reason: String,
}

/// Starts a run: the banner shows, the stop flag clears, and Esc / the corner fling are watched. Async: making the
/// banner window from a synchronous command (the main thread) can hang on Windows.
#[tauri::command]
pub async fn argus_hands_begin(app: AppHandle, label: String) -> AppResult<HandsState> {
    STOPPED.store(false, Ordering::SeqCst);
    REASON.lock().unwrap_or_else(|e| e.into_inner()).clear();
    let was = WORKING.swap(true, Ordering::SeqCst);
    let label: String = label.trim().chars().take(70).collect();
    banner(&app, Some(&format!("Argus is working on screen{}", if label.is_empty() { String::new() } else { format!(": {label}") })));
    if !was {
        watch(app.clone(), monitors(&app), setting(&app, CORNER_KEY).as_deref() != Some("0"), setting(&app, ESC_KEY).as_deref() != Some("0"));
    }
    let _ = app.state::<crate::storage::Db>().audit("argus.hands", "begin");
    Ok(argus_hands_state())
}

/// Ends a run (done, or the owner took over): the banner hides.
#[tauri::command]
pub async fn argus_hands_end(app: AppHandle) -> HandsState {
    WORKING.store(false, Ordering::SeqCst);
    banner(&app, None);
    argus_hands_state()
}

/// Stops at once ("stop" said, the Stop button).
#[tauri::command]
pub async fn argus_hands_stop(app: AppHandle, reason: Option<String>) -> HandsState {
    stop_now(&app, reason.as_deref().unwrap_or("voice"));
    argus_hands_state()
}

#[tauri::command]
pub fn argus_hands_state() -> HandsState {
    HandsState { working: WORKING.load(Ordering::SeqCst), stopped: STOPPED.load(Ordering::SeqCst), reason: REASON.lock().unwrap_or_else(|e| e.into_inner()).clone() }
}

/// The window in front: title, program, box and its visible controls (UI Automation).
#[tauri::command]
pub async fn argus_hands_observe() -> AppResult<Observation> {
    tauri::async_runtime::spawn_blocking(uia::observe).await.map_err(|e| err(e.to_string()))?.map_err(err)
}

/// One step. The window has already checked the mode; the hard limits are checked again here.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Act {
    /// "click" | "type" | "set" | "keys" | "scroll" | "settings" | "wait".
    pub op: String,
    pub x: i32,
    pub y: i32,
    pub right: bool,
    pub double: bool,
    /// The target's name and kind (for the hard limits) or the element to fill ("set").
    pub el: Option<Element>,
    pub text: String,
    pub keys: String,
    pub lines: f64,
    pub page: String,
    pub ms: u64,
}

/// Windows Settings pages Argus may open (ids → ms-settings links). Nothing else is opened this way.
pub fn settings_uri(page: &str) -> Option<&'static str> {
    Some(match page {
        "home" => "ms-settings:",
        "bluetooth" => "ms-settings:bluetooth",
        "display" => "ms-settings:display",
        "sound" => "ms-settings:sound",
        "wifi" => "ms-settings:network-wifi",
        "network" => "ms-settings:network",
        "vpn" => "ms-settings:network-vpn",
        "notifications" => "ms-settings:notifications",
        "power" => "ms-settings:powersleep",
        "storage" => "ms-settings:storagesense",
        "defaultapps" => "ms-settings:defaultapps",
        "apps" => "ms-settings:appsfeatures",
        "startup" => "ms-settings:startupapps",
        "mouse" => "ms-settings:mousetouchpad",
        "keyboard" => "ms-settings:typing",
        "printers" => "ms-settings:printers",
        "devices" => "ms-settings:connecteddevices",
        "camera" => "ms-settings:privacy-webcam",
        "microphone" => "ms-settings:privacy-microphone",
        "location" => "ms-settings:privacy-location",
        "privacy" => "ms-settings:privacy",
        "windowsupdate" => "ms-settings:windowsupdate",
        "nightlight" => "ms-settings:nightlight",
        "time" => "ms-settings:dateandtime",
        "language" => "ms-settings:regionlanguage",
        "accounts" => "ms-settings:yourinfo",
        "signin" => "ms-settings:signinoptions",
        "background" => "ms-settings:personalization-background",
        "colors" => "ms-settings:colors",
        "themes" => "ms-settings:themes",
        "lockscreen" => "ms-settings:lockscreen",
        "taskbar" => "ms-settings:taskbar",
        "gamemode" => "ms-settings:gaming-gamemode",
        "gamebar" => "ms-settings:gaming-gamebar",
        "captures" => "ms-settings:gaming-gamedvr",
        "graphics" => "ms-settings:display-advancedgraphics",
        "focus" => "ms-settings:quiethours",
        "clipboard" => "ms-settings:clipboard",
        "multitasking" => "ms-settings:multitasking",
        "about" => "ms-settings:about",
        "troubleshoot" => "ms-settings:troubleshoot",
        "backup" => "ms-settings:backup",
        _ => return None,
    })
}

#[cfg(windows)]
fn do_act(app: &AppHandle, a: &Act) -> Result<String, String> {
    let (_, title, exe, _) = uia::front();
    let el = a.el.clone().unwrap_or_default();
    let refuse = |op: &str, text: &str| never_reason(op, &el.name, &el.kind, el.password, text, &title, &exe);
    match a.op.as_str() {
        "click" => {
            if let Some(why) = refuse("click", "") {
                return Err(why);
            }
            let d = input::os::desk();
            if a.x < d.x || a.y < d.y || a.x >= d.x + d.w || a.y >= d.y + d.h {
                return Err("That spot is off the screens.".into());
            }
            input::os::click(a.x, a.y, a.right, a.double)?;
            Ok("Clicked.".into())
        }
        "type" => {
            if a.text.is_empty() || a.text.chars().count() > 2000 {
                return Err("Nothing to type (or more than 2,000 characters).".into());
            }
            if let Some(why) = refuse("type", &a.text) {
                return Err(why);
            }
            input::os::type_text(&a.text)?;
            Ok("Typed.".into())
        }
        "set" => {
            if let Some(why) = refuse("set", &a.text) {
                return Err(why);
            }
            uia::set_value(&el, &a.text)?;
            Ok("Filled in.".into())
        }
        "keys" => {
            if let Some(why) = refuse("keys", &a.keys) {
                return Err(why);
            }
            let codes = input::parse_combo(&a.keys)?;
            SELF_KEYS.store(true, Ordering::SeqCst);
            let r = input::os::keys(&codes);
            std::thread::sleep(Duration::from_millis(60));
            SELF_KEYS.store(false, Ordering::SeqCst);
            r.map(|_| format!("Pressed {}.", a.keys))
        }
        "scroll" => {
            input::os::scroll(crate::camera::mouse::wheel_units(a.lines))?;
            Ok("Scrolled.".into())
        }
        "settings" => {
            use tauri_plugin_opener::OpenerExt;
            let uri = settings_uri(&a.page).ok_or("That Settings page isn't on Argus's list.")?;
            app.opener().open_url(uri, None::<&str>).map_err(|e| e.to_string())?;
            Ok("Opened Settings.".into())
        }
        "wait" => {
            std::thread::sleep(Duration::from_millis(a.ms.clamp(100, 5000)));
            Ok(String::new())
        }
        _ => Err("Unknown step.".into()),
    }
}

#[cfg(not(windows))]
fn do_act(_app: &AppHandle, _a: &Act) -> Result<String, String> {
    Err("Argus can operate apps on Windows for now.".into())
}

#[tauri::command]
pub async fn argus_hands_act(app: AppHandle, act: Act) -> AppResult<String> {
    check()?;
    let a2 = app.clone();
    let out = tauri::async_runtime::spawn_blocking(move || do_act(&a2, &act)).await.map_err(|e| err(e.to_string()))?;
    let _ = app.state::<crate::storage::Db>().audit("argus.hands", if out.is_ok() { "step ok" } else { "step refused" });
    out.map_err(err)
}

// ---------- finding things in a picture (local vision model) ----------

/// The model's answer → a point 0…1 across the picture: {"x":…, "y":…} (0–1000, or pixels when `img` says
/// they're bigger), a box [x1, y1, x2, y2] (its center), or "(x, y)". None for {"none": true} or nonsense.
pub fn parse_point(answer: &str, img: (u32, u32)) -> Option<(f64, f64)> {
    let a = answer.rsplit("</think>").next().unwrap_or(answer);
    if a.contains("\"none\"") || a.to_lowercase().contains("not found") {
        return None;
    }
    let nums: Vec<f64> = {
        let mut v = Vec::new();
        let mut cur = String::new();
        for c in a.chars().chain(std::iter::once(' ')) {
            if c.is_ascii_digit() || (c == '.' && !cur.is_empty()) {
                cur.push(c);
            } else if !cur.is_empty() {
                if let Ok(n) = cur.parse::<f64>() {
                    v.push(n);
                }
                cur.clear();
            }
        }
        v
    };
    let (x, y) = match nums.len() {
        2 | 3 => (nums[0], nums[1]),
        n if n >= 4 => ((nums[0] + nums[2]) / 2.0, (nums[1] + nums[3]) / 2.0),
        _ => return None,
    };
    let (nx, ny) = if x <= 1.0 && y <= 1.0 && nums.iter().all(|n| *n <= 1.0) {
        (x, y)
    } else if x <= 1000.0 && y <= 1000.0 {
        (x / 1000.0, y / 1000.0)
    } else {
        (x / img.0.max(1) as f64, y / img.1.max(1) as f64)
    };
    (nx.is_finite() && ny.is_finite() && (0.0..=1.0).contains(&nx) && (0.0..=1.0).contains(&ny)).then_some((nx, ny))
}

/// The part of `win` on `mon` (both x, y, w, h), or None.
pub fn clip(win: [i32; 4], mon: [i32; 4]) -> Option<[i32; 4]> {
    let (l, t) = (win[0].max(mon[0]), win[1].max(mon[1]));
    let (r, b) = ((win[0] + win[2]).min(mon[0] + mon[2]), (win[1] + win[3]).min(mon[1] + mon[3]));
    (r - l >= 16 && b - t >= 16).then_some([l, t, r - l, b - t])
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub found: bool,
    pub x: i32,
    pub y: i32,
    pub ms: u64,
    pub model: String,
}

/// A picture of the window in front (in memory only): PNG base64, its size, and the screen box it shows.
type Snap = (String, (u32, u32), [i32; 4]);

fn snap() -> Result<Snap, String> {
    let (_, _, _, r) = uia::front();
    let (cx, cy) = (r[0] + r[2] / 2, r[1] + r[3] / 2);
    let m = xcap::Monitor::from_point(cx, cy).map_err(|e| e.to_string())?;
    let mon = [m.x().unwrap_or(0), m.y().unwrap_or(0), m.width().unwrap_or(0) as i32, m.height().unwrap_or(0) as i32];
    let area = clip(r, mon).ok_or("The window isn't on a screen.")?;
    let img = m.capture_image().map_err(|e| format!("Couldn't take a screenshot: {e}"))?;
    let (iw, ih) = img.dimensions();
    let (x, y, w, h) = crate::companion::screen_look::crop_box([area[0] as f64, area[1] as f64, (area[0] + area[2]) as f64, (area[1] + area[3]) as f64], [mon[0] as f64, mon[1] as f64, (mon[0] + mon[2]) as f64, (mon[1] + mon[3]) as f64], iw, ih).ok_or("The window isn't on a screen.")?;
    let mut pic = image::DynamicImage::ImageRgba8(img).crop_imm(x, y, w, h);
    let (fw, fh) = crate::companion::screen_look::fit(pic.width(), pic.height(), 1280);
    if fw != pic.width() {
        pic = pic.resize_exact(fw, fh, image::imageops::FilterType::Triangle);
    }
    let mut out = std::io::Cursor::new(Vec::new());
    pic.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok((base64::engine::general_purpose::STANDARD.encode(out.into_inner()), (fw, fh), area))
}

const FIND_SYSTEM: &str = "You find things in screenshots of a Windows app. Reply with only JSON, no other words.";

/// Finds `target` ("the Save button") in the window in front with the local vision model; the point is in screen
/// px. The picture is never saved or sent to a cloud AI.
#[tauri::command]
pub async fn argus_hands_find(app: AppHandle, target: String) -> AppResult<Found> {
    check()?;
    if setting(&app, VISION_KEY).as_deref() == Some("0") {
        return Err(err("Finding things in pictures is off (Companion → Hands and games)."));
    }
    let target: String = target.trim().chars().take(120).collect();
    let (b64, size, area) = tauri::async_runtime::spawn_blocking(snap).await.map_err(|e| err(e.to_string()))?.map_err(err)?;
    let key = setting(&app, MODEL_KEY).filter(|k| !k.trim().is_empty()).unwrap_or_else(|| DEFAULT_MODEL.into());
    let (pid, model) = {
        let db = app.state::<crate::storage::Db>();
        crate::senses::pick_model(&db, Some(&key)).or_else(|_| crate::senses::pick_model(&db, None))?
    };
    crate::senses::check_pictures(&app.state::<crate::storage::Db>(), &pid, &model, 1).await?;
    let picture = crate::senses::fit_for_local("image/png", &b64).map_err(err)?;
    let q = format!("Where is \"{target}\" in this picture? Reply {{\"x\": X, \"y\": Y}} for its center, with X and Y from 0 to 1000 (0,0 = top left, 1000,1000 = bottom right). If it isn't there, reply {{\"none\": true}}.");
    let t = Instant::now();
    let answer = crate::gateway::one_shot_images_fast(&app, &pid, &model, FIND_SYSTEM, &q, vec![picture], 80).await?;
    let ms = t.elapsed().as_millis() as u64;
    check()?;
    let model = format!("{pid}::{model}");
    Ok(match parse_point(&answer, size) {
        Some((nx, ny)) => Found { found: true, x: area[0] + (nx * area[2] as f64).round() as i32, y: area[1] + (ny * area[3] as f64).round() as i32, ms, model },
        None => Found { found: false, x: 0, y: 0, ms, model },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROW: [Mon; 4] = [[-1920, 0, 1920, 1080], [0, 0, 1920, 1080], [1920, 0, 1920, 1080], [3840, 0, 1920, 1080]];

    #[test]
    fn hard_limits_in_every_mode() {
        assert!(never_reason("type", "Password", "edit", false, "hunter2", "Sign in", "app.exe").is_some());
        assert!(never_reason("type", "Search", "edit", true, "x", "App", "app.exe").is_some(), "a password box by its flag");
        assert!(never_reason("set", "Card number", "edit", false, "4111", "Shop", "chrome.exe").is_some());
        assert!(never_reason("click", "Place order", "button", false, "", "Shop", "chrome.exe").is_some());
        assert!(never_reason("click", "Buy now", "button", false, "", "Store", "chrome.exe").is_some());
        assert!(never_reason("click", "Send", "button", false, "", "Mail", "outlook.exe").is_some());
        assert!(never_reason("click", "Delete", "menuitem", false, "", "Explorer", "explorer.exe").is_some());
        assert!(never_reason("click", "Allow", "button", false, "", "Camera access", "app.exe").is_some());
        assert!(never_reason("click", "Yes", "button", false, "", "User Account Control", r"C:\Windows\System32\consent.exe").is_some());
        assert!(never_reason("keys", "", "", false, "shift+delete", "Explorer", "explorer.exe").is_some());
        // Everyday steps are fine.
        assert_eq!(never_reason("click", "Bluetooth & devices", "listitem", false, "", "Settings", "SystemSettings.exe"), None);
        assert_eq!(never_reason("type", "File name", "edit", false, "holiday photos", "Rename", "explorer.exe"), None);
        assert_eq!(never_reason("keys", "", "", false, "f2", "Explorer", "explorer.exe"), None);
        assert_eq!(never_reason("click", "Sender", "text", false, "", "Mail", "outlook.exe"), None, "whole words only");
    }

    #[test]
    fn only_the_outer_corners_of_four_screens_in_a_row_stop() {
        assert!(outer_corner(&ROW, -1920, 0, 3), "top left of the left screen");
        assert!(outer_corner(&ROW, 5759, 1079, 3), "bottom right of the right screen");
        assert!(outer_corner(&ROW, 5758, 1, 3));
        assert!(!outer_corner(&ROW, 0, 0, 3), "where two screens meet the cursor passes through");
        assert!(!outer_corner(&ROW, 1919, 1079, 3));
        assert!(!outer_corner(&ROW, 900, 500, 3));
        assert!(outer_corner(&[[0, 0, 1920, 1080]], 0, 1079, 3), "one screen: all four corners");
    }

    #[test]
    fn a_fling_is_fast_and_far() {
        assert!(is_fling(&[(0, 900, 500), (100, 400, 300), (200, -1919, 1)], 300, 250.0));
        assert!(!is_fling(&[(0, -1900, 20), (200, -1910, 10), (400, -1919, 1)], 300, 250.0), "creeping into a corner isn't a fling");
        assert!(!is_fling(&[], 300, 250.0));
    }

    #[test]
    fn the_vision_answer_becomes_a_point() {
        assert_eq!(parse_point("{\"x\": 500, \"y\": 250}", (1280, 720)), Some((0.5, 0.25)));
        assert_eq!(parse_point("[100, 100, 300, 200]", (1280, 720)), Some((0.2, 0.15)), "a box gives its center");
        assert_eq!(parse_point("<think>hmm</think>(0.5, 0.5)", (1280, 720)), Some((0.5, 0.5)));
        assert_eq!(parse_point("{\"x\": 1200, \"y\": 360}", (1280, 720)), Some((0.9375, 0.5)), "pixels when bigger than 1000");
        assert_eq!(parse_point("{\"none\": true}", (1280, 720)), None);
        assert_eq!(parse_point("I can't see it", (1280, 720)), None);
    }

    #[test]
    fn settings_pages_and_the_window_clip() {
        assert_eq!(settings_uri("bluetooth"), Some("ms-settings:bluetooth"));
        assert_eq!(settings_uri("cmd.exe"), None);
        assert_eq!(clip([1800, 100, 400, 300], [1920, 0, 1920, 1080]), Some([1920, 100, 280, 300]));
        assert_eq!(clip([0, 0, 100, 100], [1920, 0, 1920, 1080]), None);
    }
}
