//! Desktop controls (4.5): System Tray Controller (24), Windows
//! Notifications (26) and Global Keyboard Shortcuts (30), plus the tray /
//! shortcut path to Emergency Stop (25).

use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

use crate::storage::Db;

#[derive(Default)]
pub struct TrayState {
    automation: Mutex<Option<CheckMenuItem<Wry>>>,
    offline: Mutex<Option<CheckMenuItem<Wry>>>,
    /// Registered global shortcuts → action name.
    shortcuts: Mutex<Vec<(Shortcut, &'static str)>>,
}

/// Global shortcut actions and their settings keys. Off until the user picks keys.
pub const SHORTCUT_ACTIONS: &[(&str, &str)] = &[("open", "shortcut.open"), ("automation", "shortcut.automation"), ("stop", "shortcut.stop")];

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
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let db = app.state::<Db>();
    let open = MenuItem::with_id(app, "open", "Open Omnex", true, None::<&str>)?;
    let auto = CheckMenuItem::with_id(app, "automation", "Automation on", true, crate::automation::enabled(&db), None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "■ Emergency stop", true, None::<&str>)?;
    let offline = CheckMenuItem::with_id(app, "offline", "Offline mode (block cloud)", true, crate::gateway::offline(&db), None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Omnex", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &sep, &auto, &stop, &offline, &sep2, &quit])?;
    {
        let st = app.state::<TrayState>();
        *st.automation.lock().unwrap_or_else(|p| p.into_inner()) = Some(auto.clone());
        *st.offline.lock().unwrap_or_else(|p| p.into_inner()) = Some(offline.clone());
    }
    let mut builder = TrayIconBuilder::with_id("omnex")
        .tooltip("Omnex")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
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
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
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
        let Some(text) = db.setting_get(key).ok().flatten().filter(|s| !s.trim().is_empty()) else { continue };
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
pub fn shortcuts_set(app: AppHandle, open: String, automation: String, stop: String) -> crate::error::AppResult<Vec<String>> {
    let db = app.state::<Db>();
    for (key, val) in [("shortcut.open", open), ("shortcut.automation", automation), ("shortcut.stop", stop)] {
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
        Some("automation") => {
            toggle_automation(app);
            let _ = app.emit(crate::automation::CHANGED, ());
        }
        Some("stop") => {
            emergency_stop(app);
            let _ = app.emit(crate::automation::CHANGED, ());
        }
        _ => {}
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

#[cfg(test)]
mod tests {
    #[test]
    fn detects_mac_translocation_and_dmg() {
        assert!(super::location_problem("/private/var/folders/q6/x/T/AppTranslocation/CF5/d/Omnex.app/Contents/MacOS/omnex").is_some());
        assert!(super::location_problem("/Volumes/Omnex/Omnex.app/Contents/MacOS/omnex").is_some());
        assert!(super::location_problem("/Applications/Omnex.app/Contents/MacOS/omnex").is_none());
    }
}
