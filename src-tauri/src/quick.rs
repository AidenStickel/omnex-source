//! 5.9: quick entry over any app (Claude's "quick entry"). A global shortcut (Ctrl+Alt+Space by
//! default; Settings → Shortcuts changes it or turns it off) first captures the screen and the window
//! you were using, then opens a small box on top. Pictures are only attached when you tick them, and
//! everything stays on this PC until you send. Sending opens a new chat in Omnex with your question.

use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const LABEL: &str = "omnex-quick";
pub const DEFAULT_KEYS: &str = "Ctrl+Alt+Space";
pub const QUICK_EVENT: &str = "omnex://quick-ask";
pub const CAPTURED_EVENT: &str = "omnex://quick-captured";

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("quick");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Screenshots of the screen and the window in front, taken before the quick box appears.
fn capture(app: &AppHandle) -> Value {
    let Ok(d) = dir(app) else { return json!({}) };
    // Keep only the newest captures.
    if let Ok(rd) = std::fs::read_dir(&d) {
        let mut files: Vec<_> = rd.filter_map(|e| e.ok()).map(|e| e.path()).collect();
        files.sort();
        let n = files.len();
        for f in files.into_iter().take(n.saturating_sub(10)) {
            let _ = std::fs::remove_file(f);
        }
    }
    let ts = crate::storage::now_ms();
    let mut out = json!({});
    let windows = xcap::Window::all().unwrap_or_default();
    let front = windows.iter().find(|w| w.is_focused().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    if let Some(w) = front {
        let title = w.title().unwrap_or_default();
        let app_name = w.app_name().unwrap_or_default();
        // Never capture Omnex itself.
        if !title.starts_with("Omnex") && !app_name.to_lowercase().starts_with("omnex") {
            if let Ok(img) = w.capture_image() {
                let p = d.join(format!("{ts}-window.png"));
                if img.save(&p).is_ok() {
                    out["window"] = json!({ "path": p.display().to_string(), "title": title, "app": app_name });
                }
            }
        }
    }
    let monitor = front.and_then(|w| w.current_monitor().ok()).or_else(|| xcap::Monitor::all().ok().and_then(|m| m.into_iter().find(|m| m.is_primary().unwrap_or(false))));
    if let Some(m) = monitor {
        if let Ok(img) = m.capture_image() {
            let p = d.join(format!("{ts}-screen.png"));
            if img.save(&p).is_ok() {
                out["screen"] = json!({ "path": p.display().to_string() });
            }
        }
    }
    out
}

/// The shortcut was pressed: capture, then show the quick box.
pub fn open(app: &AppHandle) {
    let shots = capture(app);
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit(CAPTURED_EVENT, shots);
        return;
    }
    let url = WebviewUrl::App(format!("index.html?window=quick&shots={}", urlencode(&shots.to_string())).into());
    let built = WebviewWindowBuilder::new(app, LABEL, url)
        .title("Omnex quick entry")
        .inner_size(680.0, 190.0)
        .resizable(false)
        .decorations(false)
        .transparent(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(true)
        .build();
    if let Err(e) = built {
        eprintln!("quick entry: {e}");
    }
}

fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Opens the quick box from the app (tray menu, tests).
#[tauri::command]
pub async fn quick_open(app: AppHandle) {
    open(&app);
}

/// Hides the quick box (Escape, or after sending).
#[tauri::command]
pub fn quick_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
}

/// Sends the question to a new chat in the main window, with the pictures you kept.
#[tauri::command]
pub fn quick_send(app: AppHandle, text: String, pictures: Vec<String>, model_key: Option<String>) -> AppResult<()> {
    let text = text.trim().to_string();
    if text.is_empty() && pictures.is_empty() {
        return Err(err("Type a question first."));
    }
    let root = dir(&app)?.canonicalize()?;
    let db = app.state::<crate::storage::Db>();
    let mut ids = Vec::new();
    for p in pictures.iter().take(2) {
        let path = std::path::Path::new(p).canonicalize().map_err(|_| err("That screenshot is gone."))?;
        if !path.starts_with(&root) {
            return Err(err("Only quick-entry screenshots can be attached here."));
        }
        ids.push(crate::attachments::import_file(&app, &db, &path)?);
    }
    quick_hide(app.clone());
    crate::desktop::show_main(&app);
    app.emit_to("main", QUICK_EVENT, json!({ "text": text, "attachments": ids, "modelKey": model_key }))
        .map_err(|e| err(e.to_string()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn default_keys_parse() {
        use tauri_plugin_global_shortcut::Shortcut;
        assert!(super::DEFAULT_KEYS.parse::<Shortcut>().is_ok());
        assert_eq!(super::urlencode("{\"a\":1}"), "%7B%22a%22%3A1%7D");
    }
}
