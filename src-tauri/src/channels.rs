//! 5.8.4 (N108): release channels, opt-in crash reports and performance budgets.
//!
//! Channels: Stable follows GitHub's latest release. Beta also looks at the
//! `beta` release (scripts/publish-beta.ps1 copies a build's latest.json there)
//! and installs whichever is newer. Both are signed and verified the same way.
//!
//! Crash reports: off until you turn them on (per device). When on, a crash of
//! the app (Rust panic) or the window (script error) is saved as version, OS,
//! where it happened and a short message with anything quoted removed. No chat,
//! note or file content is ever included. Reports sync to your own devices and
//! are sent to the developer only when you press Email.
//!
//! Performance budgets: start-up time and memory are measured on every start
//! and compared with fixed budgets (Settings → About).

use std::sync::{LazyLock, Mutex, OnceLock};
use std::time::Instant;

use rusqlite::params;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

const REPO: &str = "AidenStickel/Omnex";
pub const CHANNEL: &str = "device.updateChannel";
pub const CRASH_OPT_IN: &str = "device.crashReports";
const PERF: &str = "device.perf";
pub const PROGRESS: &str = "omnex://update-progress";
/// Budgets: window ready within 4 s of launch, under 600 MB of memory.
pub const BUDGET_START_MS: i64 = 4_000;
pub const BUDGET_MEMORY_MB: f64 = 600.0;

static STARTED: OnceLock<Instant> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();
static PENDING: LazyLock<Mutex<Option<tauri_plugin_updater::Update>>> = LazyLock::new(|| Mutex::new(None));

/// Call first thing in main: start-up time is measured from here.
pub fn mark_launch() {
    let _ = STARTED.set(Instant::now());
}

/// Installs the crash hook (it only records anything when crash reports are on).
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let msg = info.payload().downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_else(|| "panic".into());
        let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        record("app", &msg, &at);
        previous(info);
    }));
}

/// Removes anything quoted, paths under the user's folder and long numbers (pure, for tests).
pub fn scrub(text: &str) -> String {
    let mut out = String::new();
    let mut quote: Option<char> = None;
    for ch in text.chars() {
        match quote {
            Some(q) if ch == q => {
                out.push('…');
                out.push(ch);
                quote = None;
            }
            Some(_) => {}
            None if ch == '"' || ch == '\'' || ch == '`' => {
                out.push(ch);
                quote = Some(ch);
            }
            None => out.push(ch),
        }
    }
    let home = std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    let mut s = if home.len() > 3 { out.replace(&home, "~") } else { out };
    s = s.split_whitespace().map(|w| if w.chars().filter(|c| c.is_ascii_digit()).count() >= 9 { "#" } else { w }).collect::<Vec<_>>().join(" ");
    s.chars().take(400).collect()
}

fn record(kind: &str, message: &str, location: &str) {
    let Some(app) = APP.get() else { return };
    let db = app.state::<Db>();
    if db.setting_get(CRASH_OPT_IN).ok().flatten().as_deref() != Some("1") {
        return;
    }
    let _ = db.crash_insert(kind, &scrub(message), &scrub(location), &app.package_info().version.to_string());
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReport {
    pub id: String,
    pub device: String,
    pub version: String,
    pub os: String,
    pub kind: String,
    pub message: String,
    pub location: String,
    pub created_at: i64,
}

impl Db {
    pub fn crash_insert(&self, kind: &str, message: &str, location: &str, version: &str) -> AppResult<()> {
        let device = crate::mobile::device_name();
        let os = format!("{} {}", std::env::consts::OS, std::env::consts::ARCH);
        self.with_conn(|c| {
            // At most 50 kept: drop the oldest.
            c.execute("DELETE FROM crash_reports WHERE id IN (SELECT id FROM crash_reports ORDER BY created_at DESC LIMIT -1 OFFSET 49)", [])?;
            c.execute(
                "INSERT INTO crash_reports (id, device, version, os, kind, message, location, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![new_id(), device, version, os, kind, message, location, now_ms()],
            )?;
            Ok(())
        })
    }

    pub fn crash_list(&self) -> AppResult<Vec<CrashReport>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, device, version, os, kind, message, location, created_at FROM crash_reports ORDER BY created_at DESC LIMIT 50")?;
            let rows = st
                .query_map([], |r| Ok(CrashReport { id: r.get(0)?, device: r.get(1)?, version: r.get(2)?, os: r.get(3)?, kind: r.get(4)?, message: r.get(5)?, location: r.get(6)?, created_at: r.get(7)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }
}

// ---------- channels ----------

fn channel(db: &Db) -> String {
    db.setting_get(CHANNEL).ok().flatten().filter(|c| c == "beta").unwrap_or_else(|| "stable".into())
}

#[tauri::command]
pub fn update_channel_get(db: tauri::State<'_, Db>) -> String {
    channel(&db)
}

#[tauri::command]
pub fn update_channel_set(db: tauri::State<'_, Db>, channel: String) -> AppResult<String> {
    if channel != "beta" && channel != "stable" {
        return Err(AppError::Invalid("Choose Stable or Beta.".into()));
    }
    db.setting_set(CHANNEL, &channel)?;
    db.audit("update.channel", &channel)?;
    Ok(channel)
}

/// Newer of two dotted versions (pure, for tests).
pub fn newer(a: &str, b: &str) -> bool {
    let p = |v: &str| -> Vec<u64> { v.trim_start_matches('v').split(['.', '-']).map(|x| x.parse().unwrap_or(0)).collect() };
    p(a) > p(b)
}

async fn check_one(app: &AppHandle, url: &str) -> Option<tauri_plugin_updater::Update> {
    use tauri_plugin_updater::UpdaterExt;
    let url: tauri::Url = url.parse().ok()?;
    app.updater_builder().endpoints(vec![url]).ok()?.build().ok()?.check().await.ok().flatten()
}

/// Beta channel check: the newest of the beta and stable releases. Returns what the update dialog shows.
#[tauri::command]
pub async fn update_check_channel(app: AppHandle) -> AppResult<Option<Value>> {
    let stable = check_one(&app, &format!("https://github.com/{REPO}/releases/latest/download/latest.json")).await;
    let beta = check_one(&app, &format!("https://github.com/{REPO}/releases/download/beta/latest.json")).await;
    let pick = match (stable, beta) {
        (Some(s), Some(b)) => Some(if newer(&b.version, &s.version) { (b, "beta") } else { (s, "stable") }),
        (Some(s), None) => Some((s, "stable")),
        (None, Some(b)) => Some((b, "beta")),
        (None, None) => None,
    };
    let Some((u, from)) = pick else {
        *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = None;
        return Ok(None);
    };
    let v = json!({ "version": u.version, "currentVersion": u.current_version, "body": u.body, "date": u.date.map(|d| d.to_string()), "channel": from });
    *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(u);
    Ok(Some(v))
}

/// Downloads (progress on omnex://update-progress), verifies the signature, installs and restarts.
#[tauri::command]
pub async fn update_install_channel(app: AppHandle) -> AppResult<()> {
    let u = PENDING.lock().unwrap_or_else(|e| e.into_inner()).take().ok_or_else(|| AppError::Invalid("Check for updates first.".into()))?;
    let (a1, a2) = (app.clone(), app.clone());
    let mut started = false;
    let bytes = u
        .download(
            move |chunk, total| {
                if !started {
                    started = true;
                    let _ = a1.emit(PROGRESS, json!({ "event": "Started", "total": total }));
                }
                let _ = a1.emit(PROGRESS, json!({ "event": "Progress", "chunk": chunk }));
            },
            move || {
                let _ = a2.emit(PROGRESS, json!({ "event": "Finished" }));
            },
        )
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))?;
    u.install(bytes).map_err(|e| AppError::Invalid(e.to_string()))?;
    app.restart();
}

// ---------- crash reports ----------

#[tauri::command]
pub fn crash_reports(db: tauri::State<'_, Db>) -> AppResult<Value> {
    Ok(json!({ "optIn": db.setting_get(CRASH_OPT_IN)?.as_deref() == Some("1"), "reports": db.crash_list()? }))
}

#[tauri::command]
pub fn crash_reports_set(db: tauri::State<'_, Db>, on: bool) -> AppResult<()> {
    db.setting_set(CRASH_OPT_IN, if on { "1" } else { "0" })
}

/// A window error (message and the script position only).
#[tauri::command]
pub fn crash_report_js(message: String, location: String) {
    record("window", &message, &location);
}

#[tauri::command]
pub fn crash_reports_clear(db: tauri::State<'_, Db>) -> AppResult<()> {
    db.with_conn(|c| {
        c.execute("DELETE FROM crash_reports", [])?;
        Ok(())
    })
}

/// The reports as text for an email to the developer (the person presses Send in their mail app).
#[tauri::command]
pub fn crash_reports_email(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let list = app.state::<Db>().crash_list()?;
    if list.is_empty() {
        return Err(AppError::Invalid("No crash reports to send.".into()));
    }
    let body: String = list
        .iter()
        .take(10)
        .map(|r| format!("{} · {} · {} · {} · {}\n{}\n{}\n", chrono::DateTime::from_timestamp_millis(r.created_at).map(|d| d.to_rfc3339()).unwrap_or_default(), r.version, r.os, r.device, r.kind, r.message, r.location))
        .collect::<Vec<_>>()
        .join("\n");
    let link = format!("mailto:{}?subject={}&body={}", crate::desktop::FEEDBACK_TO, urlencode("Omnex crash reports"), urlencode(&body.chars().take(1800).collect::<String>()));
    app.opener().open_url(link, None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

fn urlencode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

// ---------- performance budgets ----------

fn memory_mb() -> f64 {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut sys) = System::new() else { return 0.0 };
    let pid = Pid::from_u32(std::process::id());
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, ProcessRefreshKind::nothing().with_memory());
    sys.process(pid).map(|p| p.memory() as f64 / 1_048_576.0).unwrap_or(0.0)
}

/// The window has drawn its first screen: record start-up time and memory.
#[tauri::command]
pub fn perf_ready(db: tauri::State<'_, Db>) -> AppResult<Value> {
    let start_ms = STARTED.get().map(|s| s.elapsed().as_millis() as i64).unwrap_or(0);
    let mem = memory_mb();
    let mut runs: Vec<Value> = db.setting_get(PERF)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    runs.insert(0, json!({ "at": now_ms(), "startMs": start_ms, "memoryMb": (mem * 10.0).round() / 10.0 }));
    runs.truncate(10);
    db.setting_set(PERF, &Value::Array(runs).to_string())?;
    perf_status(db)
}

#[tauri::command]
pub fn perf_status(db: tauri::State<'_, Db>) -> AppResult<Value> {
    let runs: Vec<Value> = db.setting_get(PERF)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let mem = memory_mb();
    let start = runs.first().and_then(|r| r["startMs"].as_i64()).unwrap_or(0);
    Ok(json!({
        "runs": runs,
        "memoryMb": (mem * 10.0).round() / 10.0,
        "budgetStartMs": BUDGET_START_MS,
        "budgetMemoryMb": BUDGET_MEMORY_MB,
        // Development builds are unoptimized, so only release builds are held to the start-up budget.
        "startOk": start == 0 || start <= BUDGET_START_MS || cfg!(debug_assertions),
        "devBuild": cfg!(debug_assertions),
        "memoryOk": mem <= BUDGET_MEMORY_MB,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrubs_quoted_text_and_long_numbers() {
        let s = scrub(r#"called `Result::unwrap()` on "my secret note" id 123456789012 at x"#);
        assert!(!s.contains("my secret note"));
        assert!(!s.contains("123456789012"));
        assert!(s.contains("called"));
        assert!(scrub(&"a".repeat(1000)).chars().count() <= 400);
    }

    #[test]
    fn compares_versions() {
        assert!(newer("5.8.5", "5.8.4"));
        assert!(newer("5.10.0", "5.9.9"));
        assert!(!newer("5.8.4", "5.8.4"));
        assert!(newer("v6.0.0", "5.9.0"));
    }

    #[test]
    fn crash_reports_are_kept_and_capped() {
        let db = Db::open_in_memory().unwrap();
        for i in 0..55 {
            db.crash_insert("app", &format!("boom {i}"), "x.rs:1", "5.8.4").unwrap();
        }
        assert_eq!(db.crash_list().unwrap().len(), 50);
        assert!(crate::sync::TABLES.iter().any(|(t, _, _)| *t == "crash_reports"));
    }
}
