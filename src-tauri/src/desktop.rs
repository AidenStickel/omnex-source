//! Desktop controls (4.5): System Tray Controller (24), Windows
//! Notifications (26) and Global Keyboard Shortcuts (30), plus the tray /
//! shortcut path to Emergency Stop (25).

use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

use crate::storage::Db;

/// N176: the "Graphics card" submenu and its Code, Images and Game items.
type GpuMenu = (Submenu<Wry>, Vec<(crate::modes::Mode, CheckMenuItem<Wry>)>);

#[derive(Default)]
pub struct TrayState {
    automation: Mutex<Option<CheckMenuItem<Wry>>>,
    offline: Mutex<Option<CheckMenuItem<Wry>>>,
    /// 5.8.4 (N131): usage and reset countdown line at the top of the tray menu.
    usage: Mutex<Option<MenuItem<Wry>>>,
    /// N176: the graphics card mode submenu and its three choices.
    gpu: Mutex<Option<GpuMenu>>,
    /// Registered global shortcuts → action name.
    shortcuts: Mutex<Vec<(Shortcut, &'static str)>>,
}

/// Global shortcut actions and their settings keys. Off until the user picks keys.
pub const SHORTCUT_ACTIONS: &[(&str, &str)] = &[("open", "shortcut.open"), ("automation", "shortcut.automation"), ("stop", "shortcut.stop"), ("quick", "shortcut.quick")];

/// Shows a Windows toast unless the user turned notifications off.
pub fn notify(app: &AppHandle, title: &str, body: &str) {
    let db = app.state::<Db>();
    if db.setting_get("notifications.enabled").ok().flatten().as_deref() == Some("0") {
        return;
    }
    let _ = app.notification().builder().title(title).body(body).show();
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn toggle_automation(app: &AppHandle) -> bool {
    let db = app.state::<Db>();
    let on = !crate::automation::enabled(&db);
    let _ = crate::automation::automation_set(app.clone(), Some(on), None);
    sync_tray(app);
    notify(app, "Omnex automation", if on { "Automation resumed." } else { "Automation paused." });
    on
}

fn emergency_stop(app: &AppHandle) {
    let _ = crate::automation::automation_emergency_stop(app.clone());
    sync_tray(app);
    notify(app, "Emergency stop", "All automation stopped. Running requests were cancelled.");
}

/// Keeps tray check marks in step with settings changed elsewhere.
pub fn sync_tray(app: &AppHandle) {
    let db = app.state::<Db>();
    let st = app.state::<TrayState>();
    if let Some(i) = st.automation.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
        let _ = i.set_checked(crate::automation::enabled(&db));
    }
    if let Some(i) = st.offline.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
        let _ = i.set_checked(crate::gateway::offline(&db));
    }
    let mode = crate::modes::current(&db);
    if let Some((menu, items)) = st.gpu.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
        let _ = menu.set_text(gpu_menu_text(mode));
        for (m, i) in items {
            let _ = i.set_checked(*m == mode);
        }
    }
    if let Some(t) = app.tray_by_id("omnex") {
        let _ = t.set_tooltip(Some(crate::modes::title(mode)));
    }
}

/// N176: the tray line that shows who has the graphics card.
fn gpu_menu_text(mode: crate::modes::Mode) -> String {
    format!("Graphics card: {}", mode.label())
}

/// N176: a mode picked in the tray menu. Runs off the menu thread; a failure shows as a notification.
fn pick_gpu_mode(app: &AppHandle, mode: crate::modes::Mode) {
    sync_tray(app); // the clicked item ticks itself; show the real mode until the switch is done
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::modes::run_switch(&a, mode, false).await {
            notify(&a, "Graphics card", &format!("Didn't switch to {}: {e}", mode.label()));
        }
    });
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let db = app.state::<Db>();
    let open = MenuItem::with_id(app, "open", "Open Omnex", true, None::<&str>)?;
    let usage = MenuItem::with_id(app, "usage", "Usage: checking…", false, None::<&str>)?;
    let auto = CheckMenuItem::with_id(app, "automation", "Automation on", true, crate::automation::enabled(&db), None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "■ Emergency stop", true, None::<&str>)?;
    let offline = CheckMenuItem::with_id(app, "offline", "Offline mode (block cloud)", true, crate::gateway::offline(&db), None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick entry…", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Omnex", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    // N176: Code, Images or Game: who gets the graphics card.
    let mode = crate::modes::current(&db);
    let mut gpu_items = Vec::new();
    for m in crate::modes::Mode::ALL {
        gpu_items.push((m, CheckMenuItem::with_id(app, format!("gpu_{}", m.id()), m.label(), true, m == mode, None::<&str>)?));
    }
    let gpu_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = gpu_items.iter().map(|(_, i)| i as &dyn tauri::menu::IsMenuItem<Wry>).collect();
    let gpu = Submenu::with_id_and_items(app, "gpu", gpu_menu_text(mode), true, &gpu_refs)?;
    let menu = Menu::with_items(app, &[&usage, &open, &quick, &sep, &gpu, &auto, &stop, &offline, &sep2, &quit])?;
    {
        let st = app.state::<TrayState>();
        *st.automation.lock().unwrap_or_else(|p| p.into_inner()) = Some(auto.clone());
        *st.offline.lock().unwrap_or_else(|p| p.into_inner()) = Some(offline.clone());
        *st.usage.lock().unwrap_or_else(|p| p.into_inner()) = Some(usage.clone());
        *st.gpu.lock().unwrap_or_else(|p| p.into_inner()) = Some((gpu.clone(), gpu_items.clone()));
    }
    let mut builder = TrayIconBuilder::with_id("omnex")
        .tooltip(crate::modes::title(mode))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quick" => {
                let a = app.clone();
                tauri::async_runtime::spawn(async move { crate::quick::open(&a) });
            }
            "automation" => {
                toggle_automation(app);
            }
            "stop" => emergency_stop(app),
            "offline" => {
                let on = !crate::gateway::offline(&app.state::<Db>());
                let _ = crate::gateway::offline_set(app.clone(), on);
                sync_tray(app);
            }
            "quit" => app.exit(0),
            id => {
                if let Some(m) = id.strip_prefix("gpu_").and_then(crate::modes::Mode::parse) {
                    pick_gpu_mode(app, m);
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            // 5.9 (N96): left-click opens the tray popover (Open Omnex is inside it).
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, position, .. } = event {
                let app = tray.app_handle().clone();
                tauri::async_runtime::spawn(async move { toggle_popover(&app, Some((position.x, position.y))) });
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;

    apply_shortcuts(app);
    Ok(())
}

/// (Re)registers the user's chosen global shortcuts (30). Returns problems.
pub fn apply_shortcuts(app: &AppHandle) -> Vec<String> {
    let db = app.state::<Db>();
    let st = app.state::<TrayState>();
    let gs = app.global_shortcut();
    let mut current = st.shortcuts.lock().unwrap_or_else(|p| p.into_inner());
    for (sc, _) in current.drain(..) {
        let _ = gs.unregister(sc);
    }
    let mut problems = Vec::new();
    for (action, key) in SHORTCUT_ACTIONS {
        // 5.9: quick entry is on by default (Ctrl+Alt+Space); an empty setting turns it off.
        let stored = db.setting_get(key).ok().flatten();
        let stored = if *action == "quick" && stored.is_none() { Some(crate::quick::DEFAULT_KEYS.to_string()) } else { stored };
        let Some(text) = stored.filter(|s| !s.trim().is_empty()) else { continue };
        match text.parse::<Shortcut>() {
            Ok(sc) => match gs.register(sc) {
                Ok(()) => current.push((sc, action)),
                Err(e) => problems.push(format!("{text}: {e} (another app may use it)")),
            },
            Err(e) => problems.push(format!("{text}: {e}")),
        }
    }
    if !problems.is_empty() {
        let _ = db.audit("shortcut.unavailable", &problems.join("; "));
    }
    problems
}

/// Saves global shortcuts (empty string = off) and applies them.
#[tauri::command]
pub fn shortcuts_set(app: AppHandle, open: String, automation: String, stop: String, quick: Option<String>) -> crate::error::AppResult<Vec<String>> {
    let db = app.state::<Db>();
    let mut all = vec![("shortcut.open", open), ("shortcut.automation", automation), ("shortcut.stop", stop)];
    if let Some(q) = quick {
        all.push(("shortcut.quick", q));
    }
    for (key, val) in all {
        let v = val.trim().to_string();
        if !v.is_empty() {
            v.parse::<Shortcut>().map_err(|e| crate::error::AppError::Invalid(format!("\"{v}\" is not a valid shortcut: {e}")))?;
        }
        db.setting_set(key, &v)?;
    }
    Ok(apply_shortcuts(&app))
}

/// Global shortcut handler (registered with the plugin in lib.rs).
pub fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, state: ShortcutState) {
    if state != ShortcutState::Pressed {
        return;
    }
    let action = app
        .state::<TrayState>()
        .shortcuts
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .iter()
        .find(|(sc, _)| sc.id() == shortcut.id())
        .map(|(_, a)| *a);
    match action {
        Some("open") => show_main(app),
        // 5.9: capture first, then the quick box (off the main thread: building a window here can deadlock).
        Some("quick") => {
            let a = app.clone();
            tauri::async_runtime::spawn(async move { crate::quick::open(&a) });
        }
        Some("automation") => {
            toggle_automation(app);
            let _ = app.emit(crate::automation::CHANGED, ());
        }
        Some("stop") => {
            emergency_stop(app);
            let _ = app.emit(crate::automation::CHANGED, ());
        }
        // A voice command's own shortcut (Settings → Voice control).
        _ => {
            crate::voice_scan::custom::on_shortcut(app, shortcut);
        }
    }
}

// ---------- Mac app location (4.6.2) ----------

/// macOS runs a downloaded, unsigned app from a random read-only copy
/// ("App Translocation") or from the mounted .dmg; updates can't install there.
pub fn location_problem(exe_path: &str) -> Option<&'static str> {
    if exe_path.contains("/AppTranslocation/") || exe_path.starts_with("/Volumes/") {
        Some("Omnex is running from a temporary read-only copy, so updates can't install. Quit Omnex, drag it into Applications, run this in Terminal: xattr -dr com.apple.quarantine /Applications/Omnex.app, then open it from Applications.")
    } else {
        None
    }
}

#[tauri::command]
pub fn app_location_warning() -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    location_problem(&exe.display().to_string()).map(String::from)
}

/// The `.app` bundle that contains `exe` (…/Omnex.app/Contents/MacOS/omnex).
pub fn bundle_of(exe: &std::path::Path) -> Option<std::path::PathBuf> {
    exe.ancestors().find(|p| p.extension().and_then(|e| e.to_str()) == Some("app")).map(|p| p.to_path_buf())
}

/// 4.7.0: fixes App Translocation without Terminal. Copies the running app
/// into /Applications (or ~/Applications if that isn't writable), clears the
/// download quarantine flag on the copy, opens it and quits this one.
#[tauri::command]
pub fn move_to_applications(app: AppHandle) -> crate::error::AppResult<String> {
    use crate::error::AppError;
    if !cfg!(target_os = "macos") {
        return Err(AppError::Invalid("This is only needed on a Mac.".into()));
    }
    let exe = std::env::current_exe()?;
    let src = bundle_of(&exe).ok_or_else(|| AppError::Invalid("Could not find the Omnex app bundle.".into()))?;
    let name = src.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "Omnex.app".into());
    let system = std::path::PathBuf::from("/Applications");
    let dir = if std::fs::metadata(&system).map(|m| !m.permissions().readonly()).unwrap_or(false) && is_writable(&system) {
        system
    } else {
        let home = std::env::var_os("HOME").ok_or_else(|| AppError::Invalid("No home folder.".into()))?;
        let d = std::path::Path::new(&home).join("Applications");
        std::fs::create_dir_all(&d)?;
        d
    };
    let dest = dir.join(&name);
    if dest == src {
        return Err(AppError::Invalid("Omnex is already in Applications.".into()));
    }
    let run = |cmd: &str, args: &[&std::ffi::OsStr]| -> crate::error::AppResult<()> {
        let st = std::process::Command::new(cmd).args(args).status()?;
        if st.success() { Ok(()) } else { Err(AppError::Invalid(format!("{cmd} failed ({st})."))) }
    };
    if dest.exists() {
        // Replace an older Omnex copy only; never touch other apps.
        if dest.file_name() != Some(std::ffi::OsStr::new("Omnex.app")) {
            return Err(AppError::Invalid(format!("{} already exists.", dest.display())));
        }
        std::fs::remove_dir_all(&dest)?;
    }
    run("/usr/bin/ditto", &[src.as_os_str(), dest.as_os_str()])?;
    run("/usr/bin/xattr", &["-dr".as_ref(), "com.apple.quarantine".as_ref(), dest.as_os_str()])?;
    run("/usr/bin/open", &["-n".as_ref(), dest.as_os_str()])?;
    let shown = dest.display().to_string();
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(800));
        handle.exit(0);
    });
    Ok(shown)
}

fn is_writable(dir: &std::path::Path) -> bool {
    let probe = dir.join(format!(".omnex-write-test-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

/// 4.7.0 (rollback): opens the GitHub releases page, where every earlier
/// signed installer stays available. Fixed URL only.
#[tauri::command]
pub fn open_releases_page(app: AppHandle) -> crate::error::AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url("https://github.com/AidenStickel/Omnex/releases", None::<&str>)
        .map_err(|e| crate::error::AppError::Invalid(e.to_string()))
}

/// 5.8.5: pay what you want. Ko-fi (main), PayPal, and GitHub Sponsors once approved.
/// Fixed URLs only: the window can pick a service and an amount, never an address.
pub const KOFI_URL: &str = "https://ko-fi.com/omnex";
pub const PAYPAL_URL: &str = "https://paypal.me/AidenStickel935";
/// Set when the owner's GitHub Sponsors profile is approved.
pub const SPONSORS_URL: Option<&str> = None;

/// The page to open for a service and an optional whole-dollar amount (pure, for tests).
pub fn support_url(target: &str, amount: Option<u32>) -> Option<String> {
    let amount = amount.filter(|a| (1..=1000).contains(a));
    match target {
        "kofi" | "" => Some(KOFI_URL.to_string()),
        // paypal.me takes the amount in the path, e.g. /5USD.
        "paypal" => Some(match amount { Some(a) => format!("{PAYPAL_URL}/{a}USD"), None => PAYPAL_URL.to_string() }),
        "sponsors" => SPONSORS_URL.map(str::to_string),
        _ => None,
    }
}

#[tauri::command]
pub fn open_support_page(app: AppHandle, target: Option<String>, amount: Option<u32>) -> crate::error::AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let url = support_url(target.as_deref().unwrap_or("kofi"), amount).ok_or_else(|| crate::error::AppError::Invalid("That support option isn't available yet.".into()))?;
    let _ = app.state::<Db>().audit("support.open", target.as_deref().unwrap_or("kofi"));
    app.opener().open_url(url, None::<&str>).map_err(|e| crate::error::AppError::Invalid(e.to_string()))
}

/// Which services are available (GitHub Sponsors appears once its link is set).
#[tauri::command]
pub fn support_options() -> serde_json::Value {
    serde_json::json!({ "kofi": true, "paypal": true, "sponsors": SPONSORS_URL.is_some() })
}

/// 5.6.7: "Report a bug / Send feedback" goes to the owner by e-mail. The address is fixed here;
/// the form fills in a new message in the user's own e-mail app, and they press Send there.
pub const FEEDBACK_TO: &str = "aidenstickelbusiness5@gmail.com";
const FEEDBACK_MAX: usize = 1_600;

/// Percent-encodes for a mailto: link (spaces as %20, line breaks as %0D%0A).
pub(crate) fn mail_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.replace("\r\n", "\n").replace('\n', "\r\n").bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub(crate) fn valid_email(e: &str) -> bool {
    let e = e.trim();
    let Some((user, host)) = e.split_once('@') else { return false };
    !user.is_empty() && host.contains('.') && !host.starts_with('.') && !host.ends_with('.') && e.len() <= 254 && !e.chars().any(|c| c.is_whitespace() || "<>(),;:\"[]\\".contains(c))
}

/// The mailto: link for a report (validated; the message is capped so the link stays openable).
pub(crate) fn feedback_link(email: &str, first_name: &str, kind: &str, message: &str, app_info: Option<&str>) -> Result<String, String> {
    let name = first_name.trim();
    let msg = message.trim();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("Enter your first name.".into());
    }
    if !valid_email(email) {
        return Err("Enter a valid email address so the reply can reach you.".into());
    }
    if msg.chars().count() < 10 {
        return Err("Write a little more (at least 10 characters).".into());
    }
    let label = match kind {
        "bug" => "Bug report",
        "idea" => "Idea",
        _ => "Feedback",
    };
    let body_msg: String = msg.chars().take(FEEDBACK_MAX).collect();
    let mut body = format!("{label} from {name} ({})\n\n{body_msg}", email.trim());
    if msg.chars().count() > FEEDBACK_MAX {
        body.push_str("\n\n[Message shortened to fit the email link]");
    }
    if let Some(info) = app_info.filter(|i| !i.trim().is_empty()) {
        body.push_str(&format!("\n\n---\n{}", info.chars().take(300).collect::<String>()));
    }
    let subject = format!("[Omnex {label}] {name}");
    Ok(format!("mailto:{FEEDBACK_TO}?subject={}&body={}", mail_encode(&subject), mail_encode(&body)))
}

#[tauri::command]
pub fn feedback_send(app: AppHandle, email: String, first_name: String, kind: String, message: String, app_info: Option<String>) -> crate::error::AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let link = feedback_link(&email, &first_name, &kind, &message, app_info.as_deref()).map_err(crate::error::AppError::Invalid)?;
    app.opener()
        .open_url(&link, None::<&str>)
        .map_err(|_| crate::error::AppError::Invalid(format!("Couldn't open your email app. You can write to {FEEDBACK_TO} directly.")))
}

/// 4.7.2: Exit button. Quits Omnex completely (the user chose no warning).
#[tauri::command]
pub fn app_quit(app: AppHandle) {
    app.exit(0);
}

// ---------- Full screen (4.6) ----------

/// Setting key; full screen is on unless the user turned it off.
pub const FULLSCREEN_KEY: &str = "ui.fullscreen";

pub fn fullscreen_wanted(db: &Db) -> bool {
    db.setting_get(FULLSCREEN_KEY).ok().flatten().as_deref() != Some("0")
}

/// Applies the saved full-screen choice to the main window at launch.
pub fn apply_fullscreen(app: &AppHandle) {
    let on = fullscreen_wanted(&app.state::<Db>());
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_fullscreen(on);
    }
}

/// Sets full screen for the calling window. `remember` saves it as the launch default.
#[tauri::command]
pub fn window_fullscreen(app: AppHandle, window: tauri::WebviewWindow, on: Option<bool>, remember: bool) -> crate::error::AppResult<bool> {
    let next = on.unwrap_or_else(|| !window.is_fullscreen().unwrap_or(false));
    window.set_fullscreen(next).map_err(|e| crate::error::AppError::Invalid(e.to_string()))?;
    if remember {
        app.state::<Db>().setting_set(FULLSCREEN_KEY, if next { "1" } else { "0" })?;
    }
    Ok(next)
}

/// 5.8.4 (N131): shows each AI's fullest limit and its reset countdown in the tray tooltip and menu.
pub fn set_usage_line(app: &AppHandle, lines: &[String]) {
    let text = if lines.is_empty() { "Usage: no live numbers yet".to_string() } else { lines.join("  ·  ") };
    if let Some(item) = app.state::<TrayState>().usage.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
        let _ = item.set_text(&text);
    }
    if let Some(tray) = app.tray_by_id("omnex") {
        let tip = if lines.is_empty() { "Omnex".to_string() } else { format!("Omnex\n{}", lines.join("\n")) };
        let _ = tray.set_tooltip(Some(tip));
    }
}

// ---------- 5.9: tray popover (N96) and mini mode ----------

const POPOVER: &str = "omnex-popover";

/// Left-click on the tray icon: a small panel with live meters, agents, the Inbox and Pause.
pub fn toggle_popover(app: &AppHandle, at: Option<(f64, f64)>) {
    if let Some(w) = app.get_webview_window(POPOVER) {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            let _ = w.show();
            let _ = w.set_focus();
        }
        return;
    }
    let (w, h) = (360.0, 520.0);
    let mut b = tauri::WebviewWindowBuilder::new(app, POPOVER, tauri::WebviewUrl::App("index.html?window=popover".into()))
        .title("Omnex")
        .inner_size(w, h)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true);
    if let Some((x, y)) = at {
        // Just above (or below, for a top taskbar) the tray icon, kept on screen.
        let scale = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0);
        let (lx, ly) = (x / scale, y / scale);
        let px = (lx - w + 24.0).max(8.0);
        let py = if ly > h + 40.0 { ly - h - 12.0 } else { ly + 24.0 };
        b = b.position(px, py);
    } else {
        b = b.center();
    }
    if let Err(e) = b.build() {
        eprintln!("tray popover: {e}");
    }
}

/// Brings the main window forward (tray popover, wallboard).
#[tauri::command]
pub fn app_show_main(app: AppHandle, page: Option<String>) {
    show_main(&app);
    if let Some(p) = page {
        let _ = app.emit_to("main", "omnex://navigate", p);
    }
    popover_hide(app);
}

#[tauri::command]
pub fn popover_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(POPOVER) {
        let _ = w.hide();
    }
}

/// The main window's size, place and maximized state before mini mode.
type WindowPlace = (tauri::PhysicalSize<u32>, tauri::PhysicalPosition<i32>, bool);
static MINI_PREV: std::sync::Mutex<Option<WindowPlace>> = std::sync::Mutex::new(None);

/// Mini mode: the main window becomes a small always-on-top chat; off restores its size and place.
#[tauri::command]
pub async fn mini_mode(app: AppHandle, on: bool) -> crate::error::AppResult<()> {
    let w = app.get_webview_window("main").ok_or_else(|| crate::error::AppError::Invalid("Main window not found.".into()))?;
    let e = |x: tauri::Error| crate::error::AppError::Invalid(x.to_string());
    if on {
        let prev = (w.inner_size().map_err(e)?, w.outer_position().map_err(e)?, w.is_maximized().unwrap_or(false));
        *MINI_PREV.lock().unwrap_or_else(|p| p.into_inner()) = Some(prev);
        if prev.2 {
            w.unmaximize().map_err(e)?;
        }
        w.set_size(tauri::LogicalSize::new(440.0, 700.0)).map_err(e)?;
        w.set_always_on_top(true).map_err(e)?;
    } else {
        w.set_always_on_top(false).map_err(e)?;
        if let Some((size, pos, max)) = MINI_PREV.lock().unwrap_or_else(|p| p.into_inner()).take() {
            w.set_size(size).map_err(e)?;
            w.set_position(pos).map_err(e)?;
            if max {
                w.maximize().map_err(e)?;
            }
        }
    }
    let _ = app.emit("omnex://mini-mode", on);
    Ok(())
}

#[cfg(test)]
mod tests {

    #[test]
    fn support_links_are_fixed() {
        assert_eq!(super::support_url("kofi", Some(5)).unwrap(), "https://ko-fi.com/omnex");
        assert_eq!(super::support_url("paypal", Some(5)).unwrap(), "https://paypal.me/AidenStickel935/5USD");
        assert_eq!(super::support_url("paypal", Some(0)).unwrap(), "https://paypal.me/AidenStickel935");
        assert!(super::support_url("https://evil.example", None).is_none());
        assert_eq!(super::support_url("sponsors", None).is_some(), super::SPONSORS_URL.is_some());
    }
    #[test]
    fn feedback_mail_links() {
        use super::*;
        assert!(valid_email("a.b@example.com") && !valid_email("nope") && !valid_email("a@b") && !valid_email("a b@x.com"));
        assert!(feedback_link("bad", "Sam", "bug", "It crashes when I click", None).is_err());
        assert!(feedback_link("sam@x.com", "", "bug", "It crashes when I click", None).is_err());
        assert!(feedback_link("sam@x.com", "Sam", "bug", "short", None).is_err());
        let l = feedback_link("sam@x.com", "Sam", "bug", "It crashes when I click Send\nevery time", Some("Omnex 5.6.7 · Windows")).unwrap();
        assert!(l.starts_with(&format!("mailto:{FEEDBACK_TO}?subject=%5BOmnex%20Bug%20report%5D%20Sam&body=")));
        assert!(l.contains("%0D%0A") && !l.contains(' ') && l.contains("Omnex%205.6.7"));
        let long = feedback_link("sam@x.com", "Sam", "idea", &"x".repeat(5000), None).unwrap();
        assert!(long.len() < 2_200 && long.contains("shortened"));
        assert_eq!(mail_encode("a b&c=d?"), "a%20b%26c%3Dd%3F");
    }

    #[test]
    fn detects_mac_translocation_and_dmg() {
        assert!(super::location_problem("/private/var/folders/q6/x/T/AppTranslocation/CF5/d/Omnex.app/Contents/MacOS/omnex").is_some());
        assert!(super::location_problem("/Volumes/Omnex/Omnex.app/Contents/MacOS/omnex").is_some());
        assert!(super::location_problem("/Applications/Omnex.app/Contents/MacOS/omnex").is_none());
        let b = super::bundle_of(std::path::Path::new("/private/var/T/AppTranslocation/X/d/Omnex.app/Contents/MacOS/omnex")).unwrap();
        assert!(b.ends_with("Omnex.app"));
    }
}

