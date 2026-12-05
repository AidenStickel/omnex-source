//! 5.11: sign-in windows. Tailscale and Docker Hub sign in on their own web pages; Omnex starts the
//! command-line sign-in, reads the sign-in address it prints, opens that page in its own window (no
//! browser, no Tailscale or Docker app), and closes the window when the command reports success.
//! The page is remote content, so it gets no access to Omnex.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::io::AsyncReadExt;

use crate::error::{AppError, AppResult};

// 5.12 (SRV-36): labels outside "omnex-*", so no capability for app windows can ever match these
// remote pages, whatever its `remote` URL list says.
pub const TAILSCALE: &str = "ext-login-tailscale";
pub const DOCKER: &str = "ext-login-docker";
pub const TAILSCALE_ADMIN: &str = "ext-tailscale-admin";
/// Sent when a sign-in started here finishes: `{ label, ok }`.
pub const DONE_EVENT: &str = "omnex://server-login";

/// Only secure pages may open in a sign-in window.
pub fn allowed(url: &str) -> bool {
    tauri::Url::parse(url).map(|u| u.scheme() == "https" && u.host_str().is_some()).unwrap_or(false)
}

/// Opens `url` in the window `label` (or navigates it if it is already open).
pub fn open(app: &AppHandle, label: &str, title: &str, url: &str) -> AppResult<()> {
    if !allowed(url) {
        return Err(AppError::Invalid("Only https sign-in pages open in Omnex.".into()));
    }
    let parsed = tauri::Url::parse(url).map_err(|e| AppError::Invalid(e.to_string()))?;
    if let Some(w) = app.get_webview_window(label) {
        w.navigate(parsed).map_err(|e| AppError::Invalid(e.to_string()))?;
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(app, label, WebviewUrl::External(parsed))
        .title(format!("{title} · Omnex"))
        .inner_size(560.0, 780.0)
        .center()
        // Single sign-on hops between providers (Google, Microsoft, GitHub, Apple), all over https.
        .on_navigation(|u| u.scheme() == "https" || u.scheme() == "about")
        .build()
        .map_err(|e| AppError::Invalid(format!("Couldn't open the sign-in window: {e}")))?;
    Ok(())
}

pub fn close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
}

/// The page to open for a sign-in (and the code to type there, for Docker's device sign-in).
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LoginLink {
    pub url: String,
    pub code: Option<String>,
    /// The command finished before printing an address (already signed in).
    pub done: bool,
}

static PENDING: Mutex<Option<HashMap<String, tokio::sync::oneshot::Sender<()>>>> = Mutex::new(None);

/// Stops a sign-in that is still waiting (the window is closed too).
pub fn cancel(app: &AppHandle, label: &str) {
    if let Some(tx) = PENDING.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).remove(label) {
        let _ = tx.send(());
    }
    close(app, label);
}

fn pipe<R: tokio::io::AsyncRead + Unpin + Send + 'static>(mut r: R, tx: tokio::sync::mpsc::UnboundedSender<String>) {
    tauri::async_runtime::spawn(async move {
        let mut buf = [0u8; 2048];
        loop {
            match r.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let _ = tx.send(super::cmd::strip_ansi(&String::from_utf8_lossy(&buf[..n])));
                }
            }
        }
    });
}

/// Runs a command-line sign-in: waits (up to 40 s) until `find` sees the sign-in address in its
/// output, opens it in the window `label`, then keeps waiting in the background (up to 15 minutes)
/// and closes the window when the command exits. Standard input stays open and empty, so the
/// command never opens the normal browser itself.
pub async fn run_cli_login(app: &AppHandle, label: &str, title: &str, mut c: tokio::process::Command, find: fn(&str) -> Option<LoginLink>) -> AppResult<LoginLink> {
    cancel(app, label);
    c.stdin(Stdio::piped());
    let mut child = c.spawn()?;
    let stdin = child.stdin.take();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    if let Some(o) = child.stdout.take() {
        pipe(o, tx.clone());
    }
    if let Some(e) = child.stderr.take() {
        pipe(e, tx.clone());
    }
    drop(tx);
    let mut text = String::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(40);
    let link = loop {
        match tokio::time::timeout_at(deadline, rx.recv()).await {
            Ok(Some(chunk)) => {
                text.push_str(&chunk);
                if let Some(l) = find(&text) {
                    break l;
                }
            }
            Ok(None) => {
                // Output ended before an address appeared: the command is finishing.
                let ok = tokio::time::timeout(Duration::from_secs(20), child.wait()).await.ok().and_then(|r| r.ok()).is_some_and(|s| s.success());
                if ok {
                    let _ = app.emit(DONE_EVENT, serde_json::json!({ "label": label, "ok": true }));
                    super::changed(app);
                    return Ok(LoginLink { done: true, ..Default::default() });
                }
                let msg: String = text.lines().map(str::trim).filter(|l| !l.is_empty()).take(4).collect::<Vec<_>>().join(" ");
                return Err(AppError::Invalid(if msg.is_empty() { "The sign-in didn't start.".into() } else { msg }));
            }
            Err(_) => return Err(AppError::Invalid("The sign-in page didn't appear within 40 seconds. Try again.".into())),
        }
    };
    open(app, label, title, &link.url)?;
    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    PENDING.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(label.to_string(), stop_tx);
    let app2 = app.clone();
    let label2 = label.to_string();
    tauri::async_runtime::spawn(async move {
        let _keep_open = stdin;
        let wait = async {
            while rx.recv().await.is_some() {}
            child.wait().await.map(|s| s.success()).unwrap_or(false)
        };
        let ok = tokio::select! {
            ok = wait => ok,
            _ = stop_rx => false,
            _ = tokio::time::sleep(Duration::from_secs(15 * 60)) => false,
        };
        PENDING.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).remove(&label2);
        close(&app2, &label2);
        let _ = app2.emit(DONE_EVENT, serde_json::json!({ "label": label2, "ok": ok }));
        super::changed(&app2);
    });
    Ok(link)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_https_pages_open() {
        assert!(allowed("https://login.tailscale.com/a/abc123"));
        assert!(allowed("https://login.docker.com/activate?user_code=ABCD-EFGH"));
        assert!(!allowed("http://login.tailscale.com/a/abc123"));
        assert!(!allowed("file:///C:/secret.txt"));
        assert!(!allowed("not a url"));
    }

    #[test]
    fn sign_in_windows_never_match_an_app_capability() {
        let caps: serde_json::Value = serde_json::from_str(include_str!("../../capabilities/default.json")).unwrap();
        let windows: Vec<&str> = caps["windows"].as_array().unwrap().iter().filter_map(|w| w.as_str()).collect();
        for label in [TAILSCALE, DOCKER, TAILSCALE_ADMIN] {
            for w in &windows {
                let hit = match w.strip_suffix('*') { Some(prefix) => label.starts_with(prefix), None => label == *w };
                assert!(!hit, "{label} matches capability window {w}");
            }
        }
    }
}
