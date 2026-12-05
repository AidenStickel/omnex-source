//! 5.11: the app-wide Refresh button. Asks every part of Omnex that keeps outside data to fetch it again
//! (sync, plan usage, AI status, account health, Claude Code / Codex sessions, installs, the phone link,
//! the browser extension and its Claude/ChatGPT chat sync). The window then reloads every page.

use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::AppResult;

async fn step<F, T>(name: &str, f: F) -> Value
where
    F: std::future::Future<Output = AppResult<T>>,
{
    let t = Instant::now();
    let r = tokio::time::timeout(Duration::from_secs(20), f).await;
    let (ok, err) = match r {
        Ok(Ok(_)) => (true, None),
        Ok(Err(e)) => (false, Some(e.to_string())),
        Err(_) => (false, Some("took too long".to_string())),
    };
    json!({"name": name, "ok": ok, "error": err, "ms": t.elapsed().as_millis() as u64})
}

/// 5.12: the Sync step reports the sync state read after the other steps ran (the pass itself runs in
/// the background), instead of always saying OK.
fn sync_step(st: &crate::cloud::SyncStatus) -> Value {
    let ok = st.state != "error";
    let err = if ok { None } else { Some(st.last_error.clone().unwrap_or_else(|| "sync failed".to_string())) };
    json!({"name": "Sync", "ok": ok, "error": err, "ms": 0, "state": st.state})
}

#[tauri::command]
pub async fn refresh_all(app: AppHandle) -> AppResult<Value> {
    crate::cloud::sync_now(app.clone());
    let a = app.clone();
    let code = step("Code sessions", async move {
        tauri::async_runtime::spawn_blocking(|| crate::code::dispatch(json!({"type": "detect", "force": true}), false)).await.map_err(|e| crate::error::AppError::Invalid(e.to_string()))?
    });
    let accounts = step("Plan usage and accounts", crate::plan_usage::ai_accounts(a.clone(), true));
    let status = step("AI status", async { crate::ai_status::ai_status_public(a.state(), Some(true)).await });
    let health = step("Account health", crate::health::account_health(a.clone()));
    let installs = step("Installs", crate::installs::installs_status(a.clone()));
    let link = step("Phone link", crate::mobile::mobile_link_status(a.clone()));
    let browser = step("Browser extension", async {
        crate::chrome::bridge::event("refresh", json!({}));
        if crate::chrome::bridge::connected() {
            // Claude and ChatGPT chats synced by the extension.
            let _ = crate::chrome::bridge::call("sync.now", json!({}), 15).await;
        }
        Ok::<_, crate::error::AppError>(())
    });
    let (c, ac, st, he, ins, li, br) = tokio::join!(code, accounts, status, health, installs, link, browser);
    let sync = sync_step(&crate::cloud::auth_status(app.clone()).sync);
    let steps = vec![sync, c, ac, st, he, ins, li, br];
    Ok(json!({"steps": steps, "ok": steps.iter().filter(|s| s["ok"] == true).count(), "total": steps.len()}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_step_reports_errors() {
        let mut st = crate::cloud::SyncStatus { state: "idle".into(), ..Default::default() };
        assert_eq!(sync_step(&st)["ok"], true);
        st.state = "error".into();
        st.last_error = Some("server down".into());
        let v = sync_step(&st);
        assert_eq!(v["ok"], false);
        assert_eq!(v["error"], "server down");
    }
}
