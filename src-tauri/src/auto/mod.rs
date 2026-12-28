//! Autonomy (owner, 2026-12-28): Omnex's side of the 24/7 worker. The worker (Claude Code runs) and the
//! deterministic scripts under `scripts\auto\` share files in `device.auto.root` (default
//! `G:\OmnexWork\auto`); this module:
//! - puts every report (`reports\*.json`) in the Omnex Inbox once (polls every 15 s while Omnex runs);
//!   every-change notes are quiet ("auto"), approvals and problems pop up ("auto_needs");
//! - writes the owner's Approve / Decline to `answers\<id>.json`;
//! - makes and removes `STOP` (the Stop button, "Argus, stop all work");
//! - lists the snapshots in `G:\OmnexBackups` and starts the backup, rollback and Omnex Lab scripts detached;
//! - opens the floating "Automation" widget (`widget.rs`, its reading in `glance.rs`).
//!
//! Spec and file contract: docs/superpowers/specs/2026-12-28-autonomy.md.

pub mod files;
pub mod glance;
pub mod paths;
pub mod report;
pub mod widget;

use std::path::PathBuf;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{blocking, AppError, AppResult};
use crate::storage::Db;
use files::Backup;
use paths::Roots;
use report::{Report, Seen};

/// Tells open windows (the Autonomy page, the Home chip, the Inbox card) to reload.
pub const EVENT: &str = "omnex://auto";
const POLL: Duration = Duration::from_secs(15);
const SEEN_FILE: &str = "auto-reports-seen.json";

fn roots(app: &AppHandle) -> Roots {
    let db = app.state::<Db>();
    Roots::from_settings(|k| db.setting_get(k).ok().flatten())
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn changed(app: &AppHandle) {
    let _ = app.emit(EVENT, ());
}

/// Starts the 15-second report check (not in a version-switcher test copy or Omnex Lab, which run on
/// their own data folder: only the main Omnex answers the worker).
pub fn start(app: &AppHandle) {
    if std::env::var_os(crate::versions::DATA_ENV).is_some_and(|v| !v.is_empty()) { return; }
    widget::start(app);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        loop {
            ingest_once(&app);
            std::thread::sleep(POLL);
        }
    });
}

/// One pass: new reports go to the Inbox (oldest first), and the seen list is saved.
pub fn ingest_once(app: &AppHandle) -> usize {
    let r = roots(app);
    let list = files::read_reports(&r.reports());
    if list.is_empty() { return 0; }
    let Ok(dir) = crate::versions::data_dir(app.path()) else { return 0 };
    let seen_path = dir.join(SEEN_FILE);
    let first = !seen_path.exists();
    let mut seen = std::fs::read_to_string(&seen_path).map(|t| Seen::from_json(&t)).unwrap_or_default();
    let (fresh, mark) = report::fresh(list, &seen, first, chrono::Utc::now().timestamp_millis());
    if mark.is_empty() { return 0; }
    for rep in &fresh {
        let (kind, title, body, desktop) = report::notice(rep);
        crate::notify::push_with(kind, &title, &body, None, None, desktop);
    }
    for id in &mark { seen.add(id); }
    let _ = std::fs::write(&seen_path, seen.to_json());
    changed(app);
    fresh.len()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportView {
    #[serde(flatten)]
    pub report: Report,
    /// The owner's answer to an approval ("approve" / "decline"), once given.
    pub answer: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub root: String,
    pub root_found: bool,
    pub backups_dir: String,
    pub stopped: bool,
    pub stop_info: Option<Value>,
    pub status: Option<Value>,
    /// Newest first, at most 40.
    pub reports: Vec<ReportView>,
    /// Approvals with no answer yet, newest first.
    pub approvals: Vec<ReportView>,
    pub backups: Vec<Backup>,
    pub lab: Option<Value>,
    /// Which scripts were found: backup, rollback, lab.
    pub scripts: Value,
}

fn overview(r: &Roots) -> Overview {
    let mut list = files::read_reports(&r.reports());
    list.sort_by_key(|x| std::cmp::Reverse(x.at_ms()));
    let mut ids = std::collections::HashSet::new();
    list.retain(|x| ids.insert(x.id.clone()));
    let answers = r.answers();
    let views: Vec<ReportView> = list.into_iter().map(|report| ReportView { answer: if report.kind == "approval" { files::answer_of(&answers, &report.id) } else { None }, report }).collect();
    let (approvals, rest): (Vec<_>, Vec<_>) = views.into_iter().partition(|v| v.report.kind == "approval" && v.answer.is_none());
    let stop = r.stop_file();
    Overview {
        root: r.root.display().to_string(),
        root_found: r.root.is_dir(),
        backups_dir: r.backups.display().to_string(),
        stopped: stop.exists(),
        stop_info: files::small_json(&stop),
        status: files::small_json(&r.status()),
        reports: rest.into_iter().take(40).collect(),
        approvals,
        backups: files::list_backups(&r.backups),
        lab: files::small_json(&r.lab_running()),
        scripts: json!({
            "backup": r.script("backup-omnex.ps1").is_some(),
            "rollback": r.script("rollback-omnex.ps1").is_some(),
            "lab": r.script("lab-start.ps1").is_some(),
        }),
    }
}

/// Everything the Autonomy page shows.
#[tauri::command]
pub async fn auto_overview(app: AppHandle) -> AppResult<Overview> {
    let r = roots(&app);
    blocking(move || Ok(overview(&r))).await
}

/// The small reading for the Home chip and voice: state, task, usage and whether STOP is there.
#[tauri::command]
pub async fn auto_status(app: AppHandle) -> AppResult<Value> {
    let r = roots(&app);
    blocking(move || {
        let s = files::small_json(&r.status()).unwrap_or_else(|| json!({}));
        Ok(json!({ "stopped": r.stop_file().exists(), "state": s["state"], "task": s["task"], "since": s["since"], "usageWeeklyPct": s["usageWeeklyPct"], "next": s["next"] }))
    })
    .await
}

/// Stop all work: creates STOP. `by` is "button" or "voice".
#[tauri::command]
pub async fn auto_stop(app: AppHandle, by: Option<String>) -> AppResult<bool> {
    let r = roots(&app);
    let by = match by.as_deref() { Some("voice") => "voice", _ => "button" };
    let new = blocking(move || files::stop(&r.root, by, &now_iso()).map_err(AppError::Invalid)).await?;
    let _ = app.state::<Db>().audit("auto.stop", by);
    if new { crate::notify::push_with("auto", "All autonomous work stopped", "The worker and the update pipeline wait until you press Resume or say \"resume work\".", None, None, false); }
    changed(&app);
    Ok(new)
}

/// Resume: deletes STOP.
#[tauri::command]
pub async fn auto_resume(app: AppHandle) -> AppResult<bool> {
    let r = roots(&app);
    let had = blocking(move || files::resume(&r.root).map_err(AppError::Invalid)).await?;
    let _ = app.state::<Db>().audit("auto.resume", "");
    if had { crate::notify::push_with("auto", "Autonomous work resumed", "The worker and the update pipeline may start again.", None, None, false); }
    changed(&app);
    Ok(had)
}

/// The owner's answer to an approval: `answers\<id>.json`.
#[tauri::command]
pub async fn auto_answer(app: AppHandle, id: String, answer: String) -> AppResult<()> {
    let r = roots(&app);
    let (i, a) = (id.clone(), answer.clone());
    blocking(move || files::write_answer(&r.answers(), &i, &a, &now_iso()).map(|_| ()).map_err(AppError::Invalid)).await?;
    let _ = app.state::<Db>().audit("auto.answer", &format!("{id}: {answer}"));
    changed(&app);
    Ok(())
}

/// Starts one of the scripts detached: "backup" (`-Reason manual`), "rollback" (`-Snapshot <folder>`, the
/// window asks first) or "lab". A missing script is an error the window shows.
#[tauri::command]
pub async fn auto_run(app: AppHandle, what: String, snapshot: Option<String>) -> AppResult<u32> {
    let r = roots(&app);
    let w = what.clone();
    let pid = blocking(move || {
        let (name, args): (&str, Vec<String>) = match w.as_str() {
            "backup" => ("backup-omnex.ps1", vec!["-Reason".into(), "manual".into()]),
            "rollback" => {
                let snap = files::snapshot_dir(&r.backups, snapshot.as_deref().unwrap_or_default()).map_err(AppError::Invalid)?;
                ("rollback-omnex.ps1", vec!["-Snapshot".into(), snap.display().to_string()])
            }
            "lab" => ("lab-start.ps1", vec![]),
            _ => return Err(AppError::Invalid("Unknown script.".into())),
        };
        let script = r.script(name).ok_or_else(|| AppError::NotFound(format!("{name} (looked in {})", r.script_dirs.iter().map(|d| d.display().to_string()).collect::<Vec<_>>().join(", "))))?;
        run_script(&script, &args).map_err(AppError::Invalid)
    })
    .await?;
    let _ = app.state::<Db>().audit("auto.run", &what);
    changed(&app);
    Ok(pid)
}

/// The repo folder a script lives in (`<repo>\scripts\auto\x.ps1` → `<repo>`), else the script's folder.
fn work_dir(script: &std::path::Path) -> PathBuf {
    let dir = script.parent().map(PathBuf::from).unwrap_or_default();
    match (dir.file_name(), dir.parent()) {
        (Some(n), Some(p)) if n == "auto" && p.file_name().is_some_and(|x| x == "scripts") => p.parent().map(PathBuf::from).unwrap_or(dir),
        _ => dir,
    }
}

#[cfg(windows)]
fn run_script(script: &std::path::Path, args: &[String]) -> Result<u32, String> {
    let ps = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows")).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut a: Vec<String> = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"].iter().map(|s| s.to_string()).collect();
    a.push(script.display().to_string());
    a.extend(args.iter().cloned());
    crate::ready::spawn_detached(&ps, &a, &[], Some(&work_dir(script))).map_err(|e| format!("Couldn't start {}: {e}", script.display()))
}

#[cfg(not(windows))]
fn run_script(script: &std::path::Path, _args: &[String]) -> Result<u32, String> {
    Err(format!("{} runs on Windows only (work folder {}).", script.display(), work_dir(script).display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_dir_is_the_repo() {
        assert_eq!(work_dir(&PathBuf::from("N:/r/scripts/auto/backup-omnex.ps1")), PathBuf::from("N:/r"));
        assert_eq!(work_dir(&PathBuf::from("G:/a/scripts/lab-start.ps1")), PathBuf::from("G:/a/scripts"));
    }

    #[test]
    fn overview_splits_open_approvals() {
        let root = std::env::temp_dir().join(format!("omnex-auto-ov-{}", uuid::Uuid::new_v4()));
        let rep = root.join("reports");
        std::fs::create_dir_all(&rep).unwrap();
        let w = |n: &str, kind: &str, at: &str| std::fs::write(rep.join(format!("{n}.json")), format!(r#"{{"id":"{n}","at":"{at}","kind":"{kind}","title":"{n}"}}"#)).unwrap();
        w("c1", "change", "2026-12-28T01:00:00Z");
        w("ap1", "approval", "2026-12-28T02:00:00Z");
        w("ap2", "approval", "2026-12-28T03:00:00Z");
        files::write_answer(&root.join("answers"), "ap1", "decline", "t").unwrap();
        files::stop(&root, "button", "t").unwrap();
        let r = Roots::from_settings(|k| (k == paths::ROOT_KEY).then(|| root.display().to_string()));
        let o = overview(&r);
        assert!(o.root_found && o.stopped);
        assert_eq!(o.approvals.iter().map(|v| v.report.id.as_str()).collect::<Vec<_>>(), ["ap2"]);
        assert_eq!(o.reports.iter().map(|v| v.report.id.as_str()).collect::<Vec<_>>(), ["ap1", "c1"], "newest first; answered approvals stay in the list");
        assert_eq!(o.reports[0].answer.as_deref(), Some("decline"));
        let v = serde_json::to_value(&o.reports[0]).unwrap();
        assert_eq!(v["id"], "ap1", "the report's fields sit at the top level");
        std::fs::remove_dir_all(&root).unwrap();
    }
}
