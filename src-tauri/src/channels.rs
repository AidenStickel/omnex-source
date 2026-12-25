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

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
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
/// N202: the last page changes (page name and milliseconds, newest first).
const PERF_PAGES: &str = "device.perfPages";
const PAGE_RUNS: usize = 20;
pub const PROGRESS: &str = "omnex://update-progress";
/// Budgets (N202, metrics.rs): window ready within 1.5 s of launch, page changes within 100 ms, under
/// 400 MB of memory when idle. 5.8.4 started at 4 s and 600 MB.
pub const BUDGET_START_MS: i64 = crate::metrics::BUDGET_WINDOW_MS;
pub const BUDGET_PAGE_MS: i64 = crate::metrics::BUDGET_PAGE_MS;
pub const BUDGET_MEMORY_MB: f64 = crate::metrics::BUDGET_IDLE_MEMORY_MB;

static STARTED: OnceLock<Instant> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();
static PENDING: LazyLock<Mutex<Option<tauri_plugin_updater::Update>>> = LazyLock::new(|| Mutex::new(None));

/// Call first thing in main: start-up time is measured from here.
pub fn mark_launch() {
    let _ = STARTED.set(Instant::now());
}

/// 5.12 (SRV-05): the crash opt-in, cached so the panic hook never takes the database lock (a panic
/// inside a database closure still holds it, and re-locking it on the same thread hangs the app).
static OPT_IN: AtomicBool = AtomicBool::new(false);
/// File the panic hook appends to; imported into the database at the next start or when the list opens.
static PENDING_FILE: OnceLock<PathBuf> = OnceLock::new();
const PENDING_NAME: &str = "crash-pending.jsonl";

/// Installs the crash hook (it only records anything when crash reports are on).
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let db = app.state::<Db>();
    OPT_IN.store(db.setting_get(CRASH_OPT_IN).ok().flatten().as_deref() == Some("1"), Ordering::SeqCst);
    if let Ok(dir) = crate::versions::data_dir(app.path()) {
        let file = dir.join(PENDING_NAME);
        import_pending(&db, &file, &app.package_info().version.to_string());
        let _ = PENDING_FILE.set(file);
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if OPT_IN.load(Ordering::SeqCst)
            && let Some(file) = PENDING_FILE.get()
        {
            let msg = info.payload().downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_else(|| "panic".into());
            let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
            queue_report(file, "app", &msg, &at);
        }
        previous(info);
    }));
}

/// Appends one scrubbed report to the pending file (no database, no locks: safe in the panic hook).
fn queue_report(file: &Path, kind: &str, message: &str, location: &str) {
    use std::io::Write;
    let line = json!({ "kind": kind, "message": scrub(message), "location": scrub(location), "at": now_ms() }).to_string();
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) {
        let _ = writeln!(f, "{line}");
    }
}

/// Moves reports the panic hook queued into the database.
fn import_pending(db: &Db, file: &Path, version: &str) {
    let Ok(text) = std::fs::read_to_string(file) else { return };
    let _ = std::fs::remove_file(file);
    for v in text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()) {
        let s = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
        let _ = db.crash_insert(&s("kind"), &s("message"), &s("location"), version);
    }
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
    if !OPT_IN.load(Ordering::SeqCst) {
        return;
    }
    let db = app.state::<Db>();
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

async fn check_one(app: &AppHandle, url: &str) -> Result<Option<tauri_plugin_updater::Update>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let url: tauri::Url = url.parse().map_err(|_| "Bad update address.".to_string())?;
    app.updater_builder().endpoints(vec![url]).map_err(|e| e.to_string())?.build().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())
}

/// 5.12 (SRV-33): a failed stable check is an error, not "you're up to date", unless the beta
/// check found an update anyway. A missing beta release (an error too) just means no beta.
fn settle<T>(stable: Result<Option<T>, String>, beta: Result<Option<T>, String>) -> Result<(Option<T>, Option<T>), String> {
    match (stable, beta) {
        (Err(e), Ok(None) | Err(_)) => Err(e),
        (s, b) => Ok((s.ok().flatten(), b.ok().flatten())),
    }
}

/// Beta channel check: the newest of the beta and stable releases. Returns what the update dialog shows.
#[tauri::command]
pub async fn update_check_channel(app: AppHandle) -> AppResult<Option<Value>> {
    let stable = check_one(&app, &format!("https://github.com/{REPO}/releases/latest/download/latest.json")).await;
    let beta = check_one(&app, &format!("https://github.com/{REPO}/releases/download/beta/latest.json")).await;
    let (stable, beta) = settle(stable, beta).map_err(|e| AppError::Invalid(format!("Couldn't check for updates: {e}")))?;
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
    let spec = crate::dltrack::sources::update(&u.version);
    let download = u
        .download(
            move |chunk, total| {
                crate::dltrack::chunk(chunk, total);
                if !started {
                    started = true;
                    let _ = a1.emit(PROGRESS, json!({ "event": "Started", "total": total }));
                }
                let _ = a1.emit(PROGRESS, json!({ "event": "Progress", "chunk": chunk }));
            },
            move || {
                let _ = a2.emit(PROGRESS, json!({ "event": "Finished" }));
            },
        );
    let bytes = crate::dltrack::track(spec, async { download.await.map_err(|e| AppError::Invalid(e.to_string())) }).await?;
    u.install(bytes).map_err(|e| AppError::Invalid(e.to_string()))?;
    app.restart();
}

// ---------- crash reports ----------

#[tauri::command]
pub fn crash_reports(app: AppHandle, db: tauri::State<'_, Db>) -> AppResult<Value> {
    if let Some(file) = PENDING_FILE.get() {
        import_pending(&db, file, &app.package_info().version.to_string());
    }
    Ok(json!({ "optIn": db.setting_get(CRASH_OPT_IN)?.as_deref() == Some("1"), "reports": db.crash_list()? }))
}

#[tauri::command]
pub fn crash_reports_set(db: tauri::State<'_, Db>, on: bool) -> AppResult<()> {
    db.setting_set(CRASH_OPT_IN, if on { "1" } else { "0" })?;
    OPT_IN.store(on, Ordering::SeqCst);
    Ok(())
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

/// N202: adds one page change (newest first) and keeps the last twenty. Page names only.
fn record_page(mut runs: Vec<Value>, page: &str, ms: i64, at: i64) -> Vec<Value> {
    let page: String = page.chars().take(40).collect();
    runs.insert(0, json!({ "at": at, "page": page, "ms": ms.max(0) }));
    runs.truncate(PAGE_RUNS);
    runs
}

/// (typical, slowest) page change in ms: the median and the maximum of the kept ones, 0 when none.
fn page_stats(runs: &[Value]) -> (i64, i64) {
    let mut ms: Vec<i64> = runs.iter().filter_map(|r| r["ms"].as_i64()).collect();
    if ms.is_empty() { return (0, 0); }
    ms.sort_unstable();
    (ms[ms.len() / 2], ms[ms.len() - 1])
}

/// Development builds are unoptimized, so only release builds are held to the time budgets.
fn page_ok(ms: i64) -> bool {
    ms <= BUDGET_PAGE_MS || cfg!(debug_assertions)
}

/// N202: the window finished drawing a page change (App.tsx measures from the click to the next frame).
#[tauri::command]
pub fn perf_page(db: tauri::State<'_, Db>, page: String, ms: f64) -> AppResult<()> {
    let runs: Vec<Value> = db.setting_get(PERF_PAGES)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let runs = record_page(runs, &page, ms.round() as i64, now_ms());
    db.setting_set(PERF_PAGES, &Value::Array(runs).to_string())
}

#[tauri::command]
pub fn perf_status(db: tauri::State<'_, Db>) -> AppResult<Value> {
    let runs: Vec<Value> = db.setting_get(PERF)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let pages: Vec<Value> = db.setting_get(PERF_PAGES)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let (page_ms, page_slowest_ms) = page_stats(&pages);
    let mem = memory_mb();
    let start = runs.first().and_then(|r| r["startMs"].as_i64()).unwrap_or(0);
    Ok(json!({
        "runs": runs,
        "memoryMb": (mem * 10.0).round() / 10.0,
        "budgetStartMs": BUDGET_START_MS,
        "budgetPageMs": BUDGET_PAGE_MS,
        "budgetMemoryMb": BUDGET_MEMORY_MB,
        // Development builds are unoptimized, so only release builds are held to the start-up budget.
        "startOk": start == 0 || start <= BUDGET_START_MS || cfg!(debug_assertions),
        "pages": pages,
        "pageMs": page_ms,
        "pageSlowestMs": page_slowest_ms,
        "pageOk": page_ok(page_ms),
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
    fn a_failed_check_is_not_up_to_date() {
        let err = || Err::<Option<u8>, String>("offline".into());
        assert!(settle(err(), err()).is_err());
        assert!(settle(err(), Ok(None)).is_err());
        assert_eq!(settle(err(), Ok(Some(2))).unwrap(), (None, Some(2)), "a beta update still shows");
        assert_eq!(settle(Ok(None), err()).unwrap(), (None, None), "no beta release is fine");
        assert_eq!(settle(Ok(Some(1)), Ok(None)).unwrap(), (Some(1), None));
    }

    #[test]
    fn panic_reports_queue_to_a_file_without_the_database() {
        let db = Db::open_in_memory().unwrap();
        let file = std::env::temp_dir().join(format!("omnex-crash-{}.jsonl", std::process::id()));
        let _ = std::fs::remove_file(&file);
        // The hook path holds the database lock, as a panic inside `with_conn` would.
        db.with_conn(|_| {
            queue_report(&file, "app", "index out of bounds \"secret\"", "src/x.rs:1");
            Ok(())
        })
        .unwrap();
        import_pending(&db, &file, "5.12.0");
        let list = db.crash_list().unwrap();
        assert_eq!(list.len(), 1);
        assert!(!list[0].message.contains("secret") && list[0].version == "5.12.0");
        assert!(!file.exists(), "imported once");
    }

    #[test]
    fn page_changes_keep_the_last_twenty_and_compare_the_typical_one() {
        let mut runs = vec![];
        for i in 0..25i64 {
            runs = record_page(runs, "chat", i * 10, i);
        }
        assert_eq!(runs.len(), PAGE_RUNS);
        assert_eq!(runs[0]["ms"], 240, "newest first");
        // The last twenty took 50..=240 ms: typical (median) 150 ms, slowest 240 ms.
        assert_eq!(page_stats(&runs), (150, 240));
        assert_eq!(page_stats(&[]), (0, 0));
        assert!(page_ok(0) && page_ok(BUDGET_PAGE_MS));
        assert_eq!(page_ok(BUDGET_PAGE_MS + 1), cfg!(debug_assertions), "only release builds are held to it");
        // Page names only, short, never anything typed.
        let r = record_page(vec![], &"x".repeat(200), 5, 1);
        assert_eq!(r[0]["page"].as_str().unwrap().len(), 40);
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
