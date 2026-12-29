//! Argus Guardian and away (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md, owner's answers 7a, 7b, 12, 17).
//! The Rust side only looks and keeps local files; the window's rules (src/lib/argus/guardian/) decide what's
//! worth saying, when, and how (the proactivity setting, quiet mode, away briefings).
//! - `guardian_health`: one snapshot (guardian_sense.rs).
//! - `guardian_startup_check` / `guardian_startup_trust`: startup items against a baseline (guardian_sec.rs).
//! - `guardian_new_programs`: programs not signed starting for the first time.
//! - `guardian_signins`: failed Windows sign-ins (needs Omnex run as administrator; "denied" otherwise).
//! - `guardian_close`: closes one program, only with `confirmed` (the owner's OK in the window or by voice, or the
//!   owner's allow-to-close list), never Windows' own parts, the home AI or Omnex. Audited.
//! - `guardian_log*`: the Guardian's own log (guardian/log.json, last 500 events, this PC only).

#[path = "guardian_sense.rs"]
pub(crate) mod sense;
#[path = "guardian_sec.rs"]
pub(crate) mod sec;

use std::collections::HashSet;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("guardian");
    std::fs::create_dir_all(&d).map_err(|e| err(format!("Couldn't make the Guardian folder: {e}")))?;
    Ok(d)
}

fn load<T: for<'de> Deserialize<'de> + Default>(path: &PathBuf) -> Option<T> {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok())
}

fn save<T: Serialize>(path: &PathBuf, v: &T) -> AppResult<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec(v).map_err(|e| err(e.to_string()))?)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

// ---------- health ----------

#[tauri::command]
pub async fn guardian_health() -> AppResult<sense::Health> {
    Ok(sense::read().await)
}

// ---------- startup items ----------

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct StartupReport {
    first: bool,
    total: usize,
    fresh: Vec<sec::StartupItem>,
    pending: Vec<sec::StartupItem>,
    note: Option<String>,
}

const SIGNABLE: &[&str] = &[".exe", ".dll", ".sys", ".msi", ".ps1"];
fn signable(p: &str) -> bool {
    let l = p.to_ascii_lowercase();
    SIGNABLE.iter().any(|e| l.ends_with(e))
}

/// Fills in signatures: from the store when known, else checked now (fresh items only).
fn sign(store: &mut sec::StartupStore, items: &mut [sec::StartupItem], check: impl Fn(&[String]) -> std::collections::HashMap<String, (String, String)>) {
    let need: Vec<String> = items.iter().filter(|i| !store.sigs.contains_key(&i.key) && signable(&i.path)).map(|i| i.path.clone()).collect();
    let got = check(&need);
    for i in items.iter_mut() {
        let s = store.sigs.get(&i.key).cloned().or_else(|| got.get(&i.path.to_ascii_lowercase()).cloned()).unwrap_or_else(|| ("unknown".into(), String::new()));
        store.sigs.insert(i.key.clone(), s.clone());
        (i.sig, i.signer) = s;
    }
}

fn startup_check(path: &PathBuf, current: Vec<sec::StartupItem>, note: Option<String>, check: impl Fn(&[String]) -> std::collections::HashMap<String, (String, String)>) -> AppResult<StartupReport> {
    let had: Option<sec::StartupStore> = load(path);
    let have = had.is_some();
    let mut store = had.unwrap_or_default();
    if current.is_empty() && note.is_some() {
        return Ok(StartupReport { note, ..Default::default() });
    }
    let (first, mut fresh, mut pending) = sec::diff(&mut store, &current, have);
    sign(&mut store, &mut pending, &check);
    for f in fresh.iter_mut() {
        if let Some(p) = pending.iter().find(|p| p.key == f.key) {
            (f.sig, f.signer) = (p.sig.clone(), p.signer.clone());
        }
    }
    save(path, &store)?;
    Ok(StartupReport { first, total: current.len(), fresh, pending, note })
}

#[tauri::command]
pub async fn guardian_startup_check(app: AppHandle) -> AppResult<StartupReport> {
    let path = dir(&app)?.join("startup.json");
    tauri::async_runtime::spawn_blocking(move || {
        let (items, note) = sec::collect();
        startup_check(&path, items, note, sec::signatures)
    })
    .await
    .map_err(|e| err(e.to_string()))?
}

/// "Looks fine": the items join the baseline (all pending ones with `all`).
#[tauri::command]
pub async fn guardian_startup_trust(app: AppHandle, keys: Vec<String>, all: bool) -> AppResult<usize> {
    let path = dir(&app)?.join("startup.json");
    let mut store: sec::StartupStore = load(&path).unwrap_or_default();
    let add: Vec<String> = if all { store.reported.iter().cloned().collect() } else { keys.into_iter().map(|k| k.to_ascii_lowercase()).collect() };
    for k in &add {
        store.baseline.insert(k.clone());
        store.reported.remove(k);
        store.sigs.remove(k);
    }
    save(&path, &store)?;
    let _ = app.state::<Db>().audit("guardian.trust", &format!("{} startup item(s) marked as fine", add.len()));
    Ok(add.len())
}

// ---------- new programs ----------

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NewProgram {
    path: String,
    name: String,
    sig: String,
    signer: String,
}

fn new_programs(path: &PathBuf, exes: Vec<String>, check: impl Fn(&[String]) -> std::collections::HashMap<String, (String, String)>) -> AppResult<Vec<NewProgram>> {
    let had: Option<Vec<String>> = load(path);
    let first = had.is_none();
    let mut seen: HashSet<String> = had.unwrap_or_default().into_iter().collect();
    let fresh = sec::new_paths(&mut seen, &exes, first);
    let mut list: Vec<String> = seen.into_iter().collect();
    if list.len() > 6000 {
        list.sort();
        list.truncate(6000);
    }
    save(path, &list)?;
    let sigs = check(&fresh);
    Ok(fresh
        .into_iter()
        .filter_map(|p| {
            let (sig, signer) = sigs.get(&p.to_ascii_lowercase()).cloned()?;
            (sig == "unsigned").then(|| NewProgram { name: p.rsplit(['\\', '/']).next().unwrap_or(&p).to_string(), path: p, sig, signer })
        })
        .collect())
}

#[tauri::command]
pub async fn guardian_new_programs(app: AppHandle) -> AppResult<Vec<NewProgram>> {
    let path = dir(&app)?.join("seen.json");
    tauri::async_runtime::spawn_blocking(move || {
        let mut exes: Vec<String> = sense::processes().into_iter().map(|p| p.2).filter(|p| !p.is_empty()).collect();
        exes.sort();
        exes.dedup();
        new_programs(&path, exes, sec::signatures)
    })
    .await
    .map_err(|e| err(e.to_string()))?
}

#[tauri::command]
pub async fn guardian_signins(hours: u32) -> AppResult<sec::Signins> {
    tauri::async_runtime::spawn_blocking(move || sec::signins(hours)).await.map_err(|e| err(e.to_string()))
}

// ---------- closing a hog ----------

const PROTECTED: &[&str] = &[
    "system", "idle", "registry", "smss", "csrss", "wininit", "winlogon", "services", "lsass", "lsaiso", "svchost", "dwm", "explorer", "fontdrvhost", "memory compression", "spoolsv", "msmpeng", "securityhealthservice", "ollama",
    "ollama_llama_server", "llama-server", "lm studio", "omnex",
];

fn base_name(name: &str) -> String {
    name.trim().to_ascii_lowercase().trim_end_matches(".exe").to_string()
}

/// Why this program may not be closed, or None.
pub fn refuse_close(pid: u32, name: &str, own: u32) -> Option<&'static str> {
    if !(5..u32::MAX).contains(&pid) || pid == own {
        return Some("That's a part of Windows or Omnex itself; I won't close it.");
    }
    PROTECTED.contains(&base_name(name).as_str()).then_some("That's a part of Windows, the home AI or Omnex; I won't close it.")
}

#[tauri::command]
pub async fn guardian_close(app: AppHandle, pid: u32, name: String, confirmed: bool) -> AppResult<String> {
    if !confirmed {
        return Err(err("Closing a program needs your OK first."));
    }
    if let Some(why) = refuse_close(pid, &name, std::process::id()) {
        return Err(err(why));
    }
    let want = base_name(&name);
    let done = tauri::async_runtime::spawn_blocking(move || {
        let mut sys = sysinfo::System::new().map_err(|e| e.to_string())?;
        let p = sysinfo::Pid::from_u32(pid);
        sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[p]), true);
        let proc_ = sys.process(p).ok_or("It already closed.")?;
        // The same program as on screen (a reused process id is never closed by mistake).
        if base_name(&proc_.name().to_string_lossy()) != want {
            return Err("That program already closed.".to_string());
        }
        if proc_.kill() { Ok(()) } else { Err("Windows didn't let me close it (it may need administrator rights).".into()) }
    })
    .await
    .map_err(|e| err(e.to_string()))?;
    done.map_err(err)?;
    let _ = app.state::<Db>().audit("guardian.close", &format!("Closed {name} (pid {pid})"));
    Ok(format!("Closed {}.", name.trim_end_matches(".exe")))
}

// ---------- the Guardian's log ----------

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: String,
    pub at: i64,
    pub kind: String,
    pub level: String,
    pub text: String,
    pub briefed: bool,
}

pub const LOG_MAX: usize = 500;
const KINDS: &[&str] = &["health", "security", "away", "game"];
const LEVELS: &[&str] = &["info", "warn", "urgent"];

/// Adds one entry (checked), keeping the newest `LOG_MAX`.
pub fn log_push(log: &mut Vec<LogEntry>, kind: &str, level: &str, text: &str, briefed: bool, at: i64) -> Result<LogEntry, String> {
    if !KINDS.contains(&kind) || !LEVELS.contains(&level) {
        return Err("Unknown kind or level.".into());
    }
    let text: String = text.trim().chars().take(400).collect();
    if text.is_empty() {
        return Err("Empty entry.".into());
    }
    let e = LogEntry { id: uuid::Uuid::new_v4().to_string(), at, kind: kind.into(), level: level.into(), text, briefed };
    log.push(e.clone());
    if log.len() > LOG_MAX {
        let cut = log.len() - LOG_MAX;
        log.drain(..cut);
    }
    Ok(e)
}

static LOG_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn log_path(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(dir(app)?.join("log.json"))
}

#[tauri::command]
pub fn guardian_log_add(app: AppHandle, kind: String, level: String, text: String, briefed: bool) -> AppResult<LogEntry> {
    let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let p = log_path(&app)?;
    let mut log: Vec<LogEntry> = load(&p).unwrap_or_default();
    let e = log_push(&mut log, &kind, &level, &text, briefed, now_ms()).map_err(err)?;
    save(&p, &log)?;
    Ok(e)
}

/// Newest first.
#[tauri::command]
pub fn guardian_log(app: AppHandle, limit: Option<usize>) -> AppResult<Vec<LogEntry>> {
    let log: Vec<LogEntry> = load(&log_path(&app)?).unwrap_or_default();
    Ok(log.into_iter().rev().take(limit.unwrap_or(100).min(LOG_MAX)).collect())
}

/// Marks entries as told (spoken or briefed). Empty `ids` = every entry.
#[tauri::command]
pub fn guardian_log_mark(app: AppHandle, ids: Vec<String>) -> AppResult<usize> {
    let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let p = log_path(&app)?;
    let mut log: Vec<LogEntry> = load(&p).unwrap_or_default();
    let want: HashSet<String> = ids.into_iter().collect();
    let mut n = 0;
    for e in log.iter_mut().filter(|e| !e.briefed && (want.is_empty() || want.contains(&e.id))) {
        e.briefed = true;
        n += 1;
    }
    save(&p, &log)?;
    Ok(n)
}

#[tauri::command]
pub fn guardian_log_clear(app: AppHandle) -> AppResult<()> {
    let _g = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    save(&log_path(&app)?, &Vec::<LogEntry>::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-guardian-{}-{name}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d.join("f.json")
    }

    #[test]
    fn startup_baseline_signatures_and_trust_survive_on_disk() {
        let p = tmp("startup");
        let a = sec::item("run", "A", r"C:\a.exe");
        let b = sec::item("run", "B", r"C:\b.exe -x");
        let checks = std::cell::Cell::new(0);
        let check = |paths: &[String]| {
            checks.set(checks.get() + paths.len());
            paths.iter().map(|p| (p.to_ascii_lowercase(), ("unsigned".to_string(), String::new()))).collect::<HashMap<_, _>>()
        };
        let r = startup_check(&p, vec![a.clone()], None, check).unwrap();
        assert!(r.first && r.fresh.is_empty());
        let r = startup_check(&p, vec![a.clone(), b.clone()], None, check).unwrap();
        assert_eq!(r.fresh.len(), 1);
        assert_eq!((r.fresh[0].sig.as_str(), r.fresh[0].path.as_str()), ("unsigned", r"C:\b.exe"));
        let r = startup_check(&p, vec![a.clone(), b.clone()], None, check).unwrap();
        assert!(r.fresh.is_empty());
        assert_eq!(r.pending[0].sig, "unsigned", "remembered");
        assert_eq!(checks.get(), 1, "each file is checked once");
        // Listing failed: nothing changes.
        let r = startup_check(&p, vec![], Some("no".into()), check).unwrap();
        assert_eq!(r.note.as_deref(), Some("no"));
        // Trust: into the baseline.
        let mut st: sec::StartupStore = load(&p).unwrap();
        st.baseline.insert(b.key.clone());
        save(&p, &st).unwrap();
        assert!(startup_check(&p, vec![a, b], None, check).unwrap().pending.is_empty());
    }

    #[test]
    fn new_unsigned_programs_once() {
        let p = tmp("seen");
        let check = |paths: &[String]| paths.iter().map(|p| (p.to_ascii_lowercase(), (if p.contains("good") { "signed" } else { "unsigned" }.to_string(), String::new()))).collect::<HashMap<_, _>>();
        assert!(new_programs(&p, vec![r"C:\old.exe".into()], check).unwrap().is_empty());
        let n = new_programs(&p, vec![r"C:\old.exe".into(), r"C:\Temp\evil.exe".into(), r"C:\good.exe".into()], check).unwrap();
        assert_eq!(n, vec![NewProgram { path: r"C:\Temp\evil.exe".into(), name: "evil.exe".into(), sig: "unsigned".into(), signer: String::new() }]);
        assert!(new_programs(&p, vec![r"C:\Temp\evil.exe".into()], check).unwrap().is_empty());
    }

    #[test]
    fn never_closes_windows_the_home_ai_or_omnex() {
        assert!(refuse_close(4, "System", 100).is_some());
        assert!(refuse_close(100, "omnex.exe", 100).is_some());
        assert!(refuse_close(900, "csrss.exe", 100).is_some());
        assert!(refuse_close(900, "ollama.exe", 100).is_some());
        assert!(refuse_close(900, "Explorer.EXE", 100).is_some());
        assert_eq!(refuse_close(900, "SignalRgb.exe", 100), None);
    }

    #[test]
    fn log_is_checked_and_capped() {
        let mut log = Vec::new();
        assert!(log_push(&mut log, "bogus", "info", "x", false, 1).is_err());
        assert!(log_push(&mut log, "health", "loud", "x", false, 1).is_err());
        assert!(log_push(&mut log, "health", "info", "   ", false, 1).is_err());
        let e = log_push(&mut log, "away", "urgent", &"y".repeat(900), false, 2).unwrap();
        assert_eq!(e.text.len(), 400);
        for i in 0..LOG_MAX + 5 {
            log_push(&mut log, "game", "info", &format!("{i}"), true, i as i64).unwrap();
        }
        assert_eq!(log.len(), LOG_MAX);
        assert_eq!(log.last().unwrap().text, format!("{}", LOG_MAX + 4));
    }
}
