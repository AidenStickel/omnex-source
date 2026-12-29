//! 5.7 (N123 version switcher, N124 downgrade from GitHub). Owner request: pick any Omnex version and
//! relaunch as it, without installing, updating or downgrading; and install an older version from GitHub.
//!
//! Versions come from build folders on this PC (each `…/src-tauri/target/release/omnex.exe`, with the
//! version read from its tauri.conf.json and its database schema counted in its storage.rs), the local
//! dev build, and versions downloaded into the versions cache.
//!
//! Data safety: an older Omnex refuses a database a newer one already upgraded, so a switched version
//! never opens your real data unless it has exactly the same schema. It gets its own test folder:
//! a copy of today's data taken back to its schema (`storage::UNDO`), the newest compatible backup, or a
//! fresh start. 5.7+ builds are pointed at the folder with OMNEX_DATA_DIR; older builds can't be, so a
//! small helper swaps the folders while they run and swaps them back when they close (a marker file lets
//! the next start finish the job if anything interrupts it). Closing the test version brings your normal
//! Omnex back.
use crate::{
    error::{AppError, AppResult},
    storage::{now_ms, Db},
};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{path::PathResolver, AppHandle, Manager, Runtime, State};

pub const DATA_ENV: &str = "OMNEX_DATA_DIR";
pub const TEST_ENV: &str = "OMNEX_TEST_VERSION";
const REPO: &str = "AidenStickel/Omnex";

/// Where Omnex keeps its data: OMNEX_DATA_DIR when a test copy is running, else the normal app data folder.
pub fn data_dir<R: Runtime>(p: &PathResolver<R>) -> tauri::Result<PathBuf> {
    match std::env::var_os(DATA_ENV).filter(|v| !v.is_empty()) {
        Some(d) => { let d = PathBuf::from(d); let _ = std::fs::create_dir_all(&d); Ok(d) }
        None => p.app_data_dir(),
    }
}

/// The real data folder (never the test copy).
fn real_dir<R: Runtime>(p: &PathResolver<R>) -> AppResult<PathBuf> { p.app_data_dir().map_err(|e| AppError::Invalid(e.to_string())) }
/// Test copies live next to the real folder: `<data>.versions/<version>`, downloads in `<data>.versions/_downloads/<version>`.
fn versions_root<R: Runtime>(p: &PathResolver<R>) -> AppResult<PathBuf> {
    let r = real_dir(p)?;
    Ok(r.with_file_name(format!("{}.versions", r.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "omnex".into()))))
}

/// 5.12 (CORE-17): a version string safe to use as a folder name: parses as a version and has only
/// letters, digits, dots and dashes (so never `..`, slashes or a drive).
pub fn safe_version(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 40
        && parse_version(v).is_some()
        && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !v.contains("..")
}

/// `<root>/<version>`, refused unless the version is safe and the folder stays directly inside root.
fn version_dir(root: &Path, version: &str) -> AppResult<PathBuf> {
    if !safe_version(version) {
        return Err(AppError::Invalid(format!("\"{version}\" is not a version number.")));
    }
    let dir = root.join(version);
    if dir.parent() != Some(root) {
        return Err(AppError::Invalid("Bad version folder.".into()));
    }
    Ok(dir)
}

// ---------- versions and schemas (pure, tested) ----------

pub fn parse_version(v: &str) -> Option<(u64, u64, u64)> {
    let mut it = v.trim().trim_start_matches('v').split(['.', '-', '+']).map(|p| p.parse::<u64>().ok());
    Some((it.next()??, it.next()??, it.next().flatten().unwrap_or(0)))
}

/// Database schema each released version writes (from git history), for versions without source here.
pub fn known_schema(v: &str) -> Option<i64> {
    let (a, b, c) = parse_version(v)?;
    match (a, b) {
        (5, 11) => Some(19),
        (5, 9) | (5, 10) => Some(18),
        // 5.8.4 added Notes (schema 17); 5.8.0 to 5.8.3 used 16.
        (5, 8) if c >= 4 => Some(17),
        (5, 8) => Some(16),
        (5, 2) | (5, 3) => Some(12),
        (5, 4) | (5, 5) => Some(13),
        (5, 6) => Some(14),
        (5, 7) => Some(15),
        _ => None,
    }
}

/// Whether a version understands OMNEX_DATA_DIR (5.7 and later).
pub fn supports_data_env(v: &str) -> bool { parse_version(v).is_some_and(|x| x >= (5, 7, 0)) }

/// 5.12 (SRV-02): whether a version refuses the real account in a test copy (`cloud::is_test_copy`, 5.9+).
pub fn guards_test_session(v: &str) -> bool { parse_version(v).is_some_and(|x| x >= (5, 9, 0)) }

/// 5.12 (SRV-35): a version string that is safe as a folder name: starts with a digit, then digits,
/// letters, dots and dashes (betas), no "..", and parseable.
pub fn check_version(v: &str) -> AppResult<()> {
    let ok = v.len() <= 32
        && v.starts_with(|c: char| c.is_ascii_digit())
        && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !v.contains("..")
        && parse_version(v).is_some();
    if ok { Ok(()) } else { Err(AppError::Invalid(format!("\"{v}\" isn't a version number."))) }
}

/// Migrations in a storage.rs source file (the `r#"` blocks in MIGRATIONS).
pub fn count_migrations(src: &str) -> Option<i64> {
    let start = src.find("const MIGRATIONS")?;
    let body = &src[start..];
    let end = body.find("\n];")?;
    Some(body[..end].matches("r#\"").count() as i64)
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VersionEntry {
    pub version: String,
    /// "build" (a release build folder), "dev" (the working copy's latest build), "downloaded".
    pub kind: String,
    pub path: String,
    pub schema: Option<i64>,
    pub built_at: Option<i64>,
    pub current: bool,
    pub has_test_data: bool,
}

#[cfg(windows)]
const EXE: &str = "omnex.exe";
#[cfg(not(windows))]
const EXE: &str = "omnex";

fn mtime(p: &Path) -> Option<i64> {
    std::fs::metadata(p).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_millis() as i64)
}

/// Builds under `root` (up to a few folders down): `<x>/src-tauri/target/{release,debug}/omnex.exe` and
/// downloaded copies `<root>/<version>/omnex.exe`.
fn scan(root: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(root) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if p.is_dir() {
            if depth == 0 || matches!(name.as_str(), "node_modules" | ".git" | "deps" | "build" | "incremental" | "bundle" | "src" | "dist" | "docs") { continue; }
            scan(&p, depth - 1, out);
        } else if name.eq_ignore_ascii_case(EXE) {
            out.push(p);
        }
    }
}

fn describe(exe: &Path, downloads: &Path, current_exe: &Path) -> Option<VersionEntry> {
    // …/src-tauri/target/release/omnex.exe → …/src-tauri
    let tauri_dir = exe.parent()?.parent()?.parent().filter(|d| d.join("tauri.conf.json").is_file());
    let (version, schema, kind) = if let Some(td) = tauri_dir {
        let conf: Value = serde_json::from_str(&std::fs::read_to_string(td.join("tauri.conf.json")).ok()?).ok()?;
        let v = conf.get("version")?.as_str()?.to_string();
        if !safe_version(&v) { return None; } // 5.12 (CORE-17)
        let schema = std::fs::read_to_string(td.join("src").join("storage.rs")).ok().and_then(|s| count_migrations(&s)).or_else(|| known_schema(&v));
        // A build folder named after its version is a release build; the working copy is "dev".
        let named = td.parent().and_then(|p| p.file_name()).is_some_and(|n| n.to_string_lossy() == v);
        (v, schema, if named { "build" } else { "dev" })
    } else if exe.starts_with(downloads) {
        let v = exe.parent()?.file_name()?.to_string_lossy().into_owned();
        if !safe_version(&v) { return None; }
        let schema = known_schema(&v);
        (v, schema, "downloaded")
    } else {
        return None;
    };
    let same_exe = std::fs::canonicalize(exe).ok() == std::fs::canonicalize(current_exe).ok();
    Some(VersionEntry { current: same_exe, version, kind: kind.into(), path: exe.display().to_string(), schema, built_at: mtime(exe), has_test_data: false })
}

/// Folders searched for builds: the ones you added, plus `<drive>:\CodingStuff\omnex-build` and
/// `<drive>:\CodingStuff\Omnex` when they exist.
fn folders(db: &Db) -> Vec<PathBuf> {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut v: Vec<PathBuf> = db.setting_get("versions.folders").ok().flatten().and_then(|t| serde_json::from_str::<Vec<String>>(&t).ok()).unwrap_or_default().into_iter().map(PathBuf::from).collect();
    #[cfg(windows)]
    for d in b'C'..=b'Z' {
        for sub in ["CodingStuff\\omnex-build", "CodingStuff\\Omnex"] {
            let p = PathBuf::from(format!("{}:\\{sub}", d as char));
            if p.is_dir() && !v.contains(&p) { v.push(p); }
        }
    }
    v
}

pub fn semver_desc(a: &str, b: &str) -> std::cmp::Ordering { parse_version(b).cmp(&parse_version(a)) }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionsInfo { pub current: String, pub schema: i64, pub test_version: Option<String>, pub folders: Vec<String>, pub versions: Vec<VersionEntry> }

/// Every Omnex version on this PC that can be launched without installing.
#[tauri::command]
pub async fn versions_list(app: AppHandle) -> AppResult<VersionsInfo> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Db>();
        let current = app.package_info().version.to_string();
        let current_exe = std::env::current_exe().unwrap_or_default();
        let root = versions_root(app.path())?;
        let downloads = root.join("_downloads");
        let mut exes = Vec::new();
        let roots = folders(&db);
        for r in &roots { scan(r, 5, &mut exes); }
        scan(&downloads, 2, &mut exes);
        let mut v: Vec<VersionEntry> = exes.iter().filter_map(|e| describe(e, &downloads, &current_exe)).collect();
        for e in &mut v { e.has_test_data = root.join(&e.version).join("omnex.db").is_file(); }
        v.sort_by(|a, b| semver_desc(&a.version, &b.version).then(b.built_at.cmp(&a.built_at)));
        v.dedup_by(|a, b| a.path == b.path);
        Ok(VersionsInfo { current, schema: crate::storage::schema_latest(), test_version: std::env::var(TEST_ENV).ok(), folders: roots.iter().map(|p| p.display().to_string()).collect(), versions: v })
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

/// Set when this Omnex is a test copy started by the version switcher: (version, its data folder).
#[tauri::command]
pub fn version_test_info() -> Option<(String, String)> {
    let v = std::env::var(TEST_ENV).ok().filter(|v| !v.is_empty())?;
    Some((v, std::env::var(DATA_ENV).unwrap_or_default()))
}

/// Adds a folder to search for builds (picked in a folder dialog).
#[tauri::command]
pub async fn versions_add_folder(app: AppHandle) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let Some(dir) = app.dialog().file().set_title("Folder with Omnex builds").blocking_pick_folder() else { return Ok(None) };
        let dir = dir.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        let db = app.state::<Db>();
        let mut list: Vec<String> = db.setting_get("versions.folders").ok().flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let s = dir.display().to_string();
        if !list.contains(&s) { list.push(s.clone()); }
        db.setting_set("versions.folders", &serde_json::to_string(&list).unwrap_or_default())?;
        Ok(Some(s))
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

// ---------- test data ----------

/// Newest backup whose schema the target can open.
fn compatible_backup(backups: &Path, schema: i64) -> Option<PathBuf> {
    // 5.12 (CORE-07): daily copies only, newest first by their timestamp (reset copies sorted above them by name).
    crate::backup::daily(backups).into_iter().find(|p| rusqlite::Connection::open(p).and_then(|c| c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))).is_ok_and(|v| v <= schema))
}

/// Takes a database copy back to `target` schema with `storage::UNDO`. Err if a step isn't undoable.
/// 5.12 (CORE-16): every step and the user_version change run in one transaction, so a failure part-way
/// leaves the database exactly as it was (never some tables dropped while it still claims the newer schema).
/// Other writers (the running app's loops) wait on the lock instead of interleaving with the steps.
pub fn take_back(path: &Path, target: i64) -> AppResult<()> {
    let mut c = rusqlite::Connection::open(path)?;
    c.busy_timeout(std::time::Duration::from_secs(30))?;
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut v: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    while v > target {
        let sql = crate::storage::UNDO.iter().find(|(s, _)| *s == v).map(|(_, q)| *q).ok_or_else(|| AppError::Invalid(format!("schema {v} can't be undone")))?;
        tx.execute_batch(sql)?;
        v -= 1;
        tx.pragma_update(None, "user_version", v)?;
    }
    tx.commit()?;
    Ok(())
}

/// Prepares `<versions>/<version>` for a test run. mode: "copy" (today's data, made readable for that
/// version), "fresh" (empty), "keep" (reuse the folder from last time). Returns a note for the person.
fn prepare(db: &Db, folder: &Path, backups: &Path, version: &str, schema: Option<i64>, mode: &str) -> AppResult<String> {
    if mode == "fresh" && !guards_test_session(version) {
        return Err(AppError::Invalid(format!(
            "Omnex {version} can't start with empty data: versions before 5.9 would sign in with your real account. Choose a copy of your data instead."
        )));
    }
    let note = fill(db, folder, backups, schema, mode)?;
    let dbfile = folder.join("omnex.db");
    if dbfile.is_file() {
        isolate(&dbfile, version)?;
        if !guards_test_session(version) {
            return Ok(format!("{note} It starts offline, so it can't sync with your real account."));
        }
    } else if !guards_test_session(version) {
        // 5.12 (SRV-02): a build before 5.9 that starts on empty data would sign in with the real
        // account from the OS keyring and sync as a new device. Only a prepared copy can be kept offline.
        return Err(AppError::Invalid(format!(
            "Omnex {version} can't run on empty test data: versions before 5.9 would sign in with your real account. Choose a copy of your data instead."
        )));
    }
    Ok(note)
}

/// 5.12 (SRV-02): cuts a test copy loose from sync. It gets its own device id and forgets the account,
/// sync position and queued changes. Versions before 5.9 can't refuse the real sign-in, so their copy
/// also starts with the offline switch on (it stops sync and AI calls until it's turned off there).
pub fn isolate(dbfile: &Path, version: &str) -> AppResult<()> {
    let c = rusqlite::Connection::open(dbfile)?;
    let has = |t: &str| c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1", [t], |r| r.get::<_, i64>(0)).is_ok_and(|n| n > 0);
    // Old backups may predate sync (no sync tables) or the settings timestamp column.
    let stamped = c.query_row("SELECT COUNT(*) FROM pragma_table_info('settings') WHERE name = 'updated_at'", [], |r| r.get::<_, i64>(0)).is_ok_and(|n| n > 0);
    let set = |k: &str, v: &str| {
        if stamped {
            c.execute("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)", rusqlite::params![k, v, now_ms()])
        } else {
            c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)", rusqlite::params![k, v])
        }
    };
    if has("settings") {
        set("device.id", &uuid::Uuid::new_v4().to_string())?;
        if !guards_test_session(version) {
            set("offline.enabled", "1")?;
        }
    }
    // Last, so changes made above by the copy's own triggers are dropped too.
    for t in ["sync_state", "sync_outbox"] {
        if has(t) {
            c.execute(&format!("DELETE FROM {t}"), [])?;
        }
    }
    Ok(())
}

/// Puts the data for a test run in `folder` (see `prepare`).
fn fill(db: &Db, folder: &Path, backups: &Path, schema: Option<i64>, mode: &str) -> AppResult<String> {
    let dbfile = folder.join("omnex.db");
    if mode == "keep" && dbfile.is_file() { return Ok("Using its test data from last time.".into()); }
    if folder.exists() { std::fs::remove_dir_all(folder)?; }
    std::fs::create_dir_all(folder)?;
    std::fs::write(folder.join("OMNEX-TEST-COPY.txt"), "This folder holds a test copy of Omnex data for the version switcher. Your real data is not here.\n")?;
    if mode == "fresh" { return Ok("Starting with empty data.".into()); }
    let target = schema.unwrap_or(0);
    let now = crate::storage::schema_latest();
    // A consistent snapshot of today's data (works while Omnex is open).
    let snap = dbfile.to_string_lossy().replace('\'', "''");
    db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{snap}'"))?; Ok(()) })?;
    if target >= now || schema.is_none() {
        return Ok("Using a copy of today's data.".into());
    }
    match take_back(&dbfile, target) {
        Ok(()) => Ok("Using a copy of today's data, made readable for this version.".into()),
        Err(_) => {
            let _ = std::fs::remove_file(&dbfile);
            match compatible_backup(backups, target) {
                Some(b) => { std::fs::copy(&b, &dbfile)?; Ok(format!("Using your backup {} (today's data is too new for this version).", b.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())) }
                None => Ok("Starting with empty data (no backup is old enough for this version).".into()),
            }
        }
    }
}

// ---------- launching ----------

/// The helper script: waits for this Omnex to close, starts the chosen version (with its test data),
/// waits for it to close, puts everything back and reopens your normal Omnex.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn helper_script(swap: bool) -> String {
    let swap_in = if swap {
        r#"
$deadline = (Get-Date).AddSeconds(30)
while ($true) { try { Move-Item -LiteralPath $Real -Destination $Parked -ErrorAction Stop; break } catch { if ((Get-Date) -gt $deadline) { exit 1 }; Start-Sleep -Milliseconds 500 } }
try { Move-Item -LiteralPath $Test -Destination $Real -ErrorAction Stop } catch { Move-Item -LiteralPath $Parked -Destination $Real; exit 1 }
"#
    } else { "" };
    let swap_out = if swap {
        r#"
$deadline = (Get-Date).AddSeconds(60)
while ($true) { try { Move-Item -LiteralPath $Real -Destination $Test -ErrorAction Stop; break } catch { if ((Get-Date) -gt $deadline) { break }; Start-Sleep -Milliseconds 500 } }
if (Test-Path -LiteralPath $Parked) { Move-Item -LiteralPath $Parked -Destination $Real }
if (-not (Test-Path -LiteralPath $Real)) { exit 1 }
Remove-Item -LiteralPath $Marker -ErrorAction SilentlyContinue
"#
    } else { "" };
    format!(
        r#"param([int]$OmnexPid, [string]$Exe, [string]$Version, [string]$Test, [string]$Real, [string]$Parked, [string]$Marker, [string]$Return)
try {{ Wait-Process -Id $OmnexPid -Timeout 60 -ErrorAction SilentlyContinue }} catch {{}}
{swap_in}
$env:OMNEX_TEST_VERSION = $Version
{env_line}
$p = Start-Process -FilePath $Exe -PassThru
$p.WaitForExit()
Remove-Item Env:OMNEX_DATA_DIR -ErrorAction SilentlyContinue
Remove-Item Env:OMNEX_TEST_VERSION -ErrorAction SilentlyContinue
{swap_out}
if ($Return) {{ Start-Process -FilePath $Return }}
"#,
        env_line = if swap { "" } else { "$env:OMNEX_DATA_DIR = $Test" },
    )
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SwapMarker { pub real: String, pub parked: String, pub test: String, pub version: String, pub at: i64 }

/// Runs at start (before the database opens): if a folder swap for an old version was interrupted,
/// put the real data back.
pub fn recover_swap<R: Runtime>(p: &PathResolver<R>) {
    if let Ok(root) = versions_root(p) { recover_at(&root); }
}

fn recover_at(root: &Path) {
    let marker = root.join("swap.json");
    let Some(m) = std::fs::read_to_string(&marker).ok().and_then(|t| serde_json::from_str::<SwapMarker>(&t).ok()) else { return };
    let (real, parked, test) = (PathBuf::from(&m.real), PathBuf::from(&m.parked), PathBuf::from(&m.test));
    if parked.is_dir() {
        // The test copy is sitting where the real data belongs: move it back to its own folder first.
        if real.join("OMNEX-TEST-COPY.txt").is_file() && !test.exists() { let _ = std::fs::rename(&real, &test); }
        if !real.exists() { let _ = std::fs::rename(&parked, &real); }
    }
    if real.is_dir() && !parked.exists() { let _ = std::fs::remove_file(&marker); }
}

/// Closes Omnex and relaunches as the chosen version with its own test data. Close it to come back.
#[tauri::command]
pub async fn version_launch(app: AppHandle, path: String, version: String, schema: Option<i64>, mode: String) -> AppResult<String> {
    check_version(&version)?;
    let exe = PathBuf::from(&path);
    if !exe.is_file() { return Err(AppError::Invalid("That build isn't there any more.".into())); }
    if std::env::var_os(DATA_ENV).is_some() { return Err(AppError::Invalid("Switch versions from your normal Omnex, not from a test copy.".into())); }
    let root = versions_root(app.path())?;
    let real = real_dir(app.path())?;
    let backups = real.join("backups");
    let test = version_dir(&root, &version)?; // 5.12 (CORE-17)
    std::fs::create_dir_all(&root)?;
    let a2 = app.clone();
    let v2 = version.clone();
    let note = tauri::async_runtime::spawn_blocking(move || prepare(&a2.state::<Db>(), &test, &backups, &v2, schema, &mode)).await.map_err(|e| AppError::Invalid(e.to_string()))??;
    let test = root.join(&version);
    let swap = !supports_data_env(&version);
    let parked = real.with_file_name(format!("{}.main-while-testing", real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    let marker = root.join("swap.json");
    if swap {
        let m = SwapMarker { real: real.display().to_string(), parked: parked.display().to_string(), test: test.display().to_string(), version: version.clone(), at: now_ms() };
        std::fs::write(&marker, serde_json::to_string(&m).unwrap_or_default())?;
    }
    let ret = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
    launch_helper(&exe, &version, &test, &real, &parked, &marker, &ret, swap)?;
    app.state::<Db>().audit("versions.launch", &format!("{version} ({}) · {note}", if swap { "folder swap" } else { "OMNEX_DATA_DIR" }))?;
    let handle = app.clone();
    std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(400)); handle.exit(0); });
    Ok(note)
}

#[cfg(windows)]
#[allow(clippy::too_many_arguments)]
fn launch_helper(exe: &Path, version: &str, test: &Path, real: &Path, parked: &Path, marker: &Path, ret: &str, swap: bool) -> AppResult<()> {
    use std::os::windows::process::CommandExt;
    let script = std::env::temp_dir().join(format!("omnex-switch-{}.ps1", now_ms()));
    std::fs::write(&script, helper_script(swap))?;
    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"])
        .arg(&script)
        .args(["-OmnexPid", &std::process::id().to_string(), "-Exe"]).arg(exe)
        .args(["-Version", version, "-Test"]).arg(test)
        .arg("-Real").arg(real).arg("-Parked").arg(parked).arg("-Marker").arg(marker)
        .args(["-Return", ret])
        .creation_flags(0x0800_0000 | 0x0000_0200) // no window, own process group
        .spawn()?;
    Ok(())
}

#[cfg(not(windows))]
#[allow(clippy::too_many_arguments)]
fn launch_helper(exe: &Path, version: &str, test: &Path, real: &Path, parked: &Path, marker: &Path, ret: &str, swap: bool) -> AppResult<()> {
    let q = |p: &Path| format!("'{}'", p.display().to_string().replace('\'', "'\\''"));
    let mut s = format!("while kill -0 {} 2>/dev/null; do sleep 0.3; done\n", std::process::id());
    if swap { s += &format!("mv {r} {p} && mv {t} {r}\n", r = q(real), p = q(parked), t = q(test)); }
    s += &format!("OMNEX_TEST_VERSION='{version}' {} {}\n", if swap { String::new() } else { format!("OMNEX_DATA_DIR={}", q(test)) }, q(exe));
    if swap { s += &format!("mv {r} {t} && mv {p} {r} && rm -f {m}\n", r = q(real), p = q(parked), t = q(test), m = q(marker)); }
    if !ret.is_empty() { s += &format!("open -n {} 2>/dev/null || {} &\n", q(Path::new(ret)), q(Path::new(ret))); }
    std::process::Command::new("sh").arg("-c").arg(format!("({s}) >/dev/null 2>&1 &")).spawn()?;
    Ok(())
}

// ---------- GitHub (N124) ----------

fn net(e: reqwest::Error) -> AppError { AppError::Invalid(format!("Couldn't reach GitHub: {e}")) }

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GithubVersion { pub version: String, pub published_at: Option<String>, pub installable: bool, pub portable: Option<String>, pub notes: Option<String> }

/// Releases on GitHub, newest first: which can be installed (signed updater files) and which have a
/// portable copy that runs without installing.
#[tauri::command]
pub async fn versions_github() -> AppResult<Vec<GithubVersion>> {
    let c = reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).user_agent("omnex-versions").build().map_err(net)?;
    let list: Vec<Value> = c.get(format!("https://api.github.com/repos/{REPO}/releases?per_page=60")).send().await.map_err(net)?.error_for_status().map_err(net)?.json().await.map_err(net)?;
    let portable_name = if cfg!(windows) { "_x64-portable.exe" } else if cfg!(target_arch = "aarch64") { "_aarch64_macos-apple-silicon.app.tar.gz" } else { "_x64_macos-intel.app.tar.gz" };
    Ok(list.iter().filter(|r| r.get("draft").and_then(Value::as_bool) != Some(true)).filter_map(|r| {
        let tag = r.get("tag_name")?.as_str()?.to_string();
        let assets: Vec<&Value> = r.get("assets").and_then(Value::as_array).map(|a| a.iter().collect()).unwrap_or_default();
        let name = |a: &&Value| a.get("name").and_then(Value::as_str).unwrap_or("").to_string();
        Some(GithubVersion {
            version: tag.trim_start_matches('v').to_string(),
            published_at: r.get("published_at").and_then(Value::as_str).map(str::to_string),
            installable: assets.iter().any(|a| name(a) == "latest.json"),
            portable: assets.iter().find(|a| name(a).ends_with(portable_name)).and_then(|a| a.get("browser_download_url")).and_then(Value::as_str).map(str::to_string),
            notes: r.get("body").and_then(Value::as_str).map(|b| b.chars().take(400).collect()),
        })
    }).collect())
}

/// 5.12 (SRV-25): the updater's public key (tauri.conf.json → plugins.updater.pubkey, base64).
pub fn updater_pubkey() -> Option<String> {
    let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).ok()?;
    conf["plugins"]["updater"]["pubkey"].as_str().map(String::from)
}

/// Checks `data` against a Tauri updater signature (a `.sig` file: base64 of the minisign signature).
pub fn verify_signature(data: &[u8], sig_b64: &str, pubkey_b64: &str) -> AppResult<()> {
    use base64::Engine;
    let text = |b64: &str| -> AppResult<String> {
        let raw = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("The signature isn't valid base64.".into()))?;
        String::from_utf8(raw).map_err(|_| AppError::Invalid("The signature isn't text.".into()))
    };
    let key = minisign_verify::PublicKey::decode(&text(pubkey_b64)?).map_err(|e| AppError::Invalid(format!("Bad updater key: {e}")))?;
    let sig = minisign_verify::Signature::decode(&text(sig_b64)?).map_err(|e| AppError::Invalid(format!("Bad signature: {e}")))?;
    key.verify(data, &sig, true).map_err(|_| AppError::Invalid("The download doesn't match its signature. It wasn't saved.".into()))
}

/// Releases after 5.11.1 publish a signature for their portable copy; older ones have none.
pub fn portable_signed(version: &str) -> bool {
    parse_version(version).is_some_and(|v| v > (5, 11, 1))
}

/// Downloads a release's portable copy into the versions cache so it shows up in the switcher.
#[tauri::command]
pub async fn version_download(app: AppHandle, version: String, url: String) -> AppResult<String> {
    check_version(&version)?;
    crate::dltrack::track(crate::dltrack::sources::version(&version, &url), download_now(app, version, url)).await
}

async fn download_now(app: AppHandle, version: String, url: String) -> AppResult<String> {
    if !url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) { return Err(AppError::Invalid("Only Omnex's own GitHub releases can be downloaded here.".into())); }
    let dir = version_dir(&versions_root(app.path())?.join("_downloads"), &version)?;
    crate::dltrack::dest(&dir);
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(600)).build().map_err(net)?;
    let bytes = crate::dltrack::body(client.get(&url).send().await.map_err(net)?.error_for_status().map_err(net)?).await.map_err(AppError::Invalid)?;
    // 5.12 (SRV-25): check the download against the updater key before anything is written.
    let sig = client.get(format!("{url}.sig")).send().await.map_err(net)?;
    let signed = if sig.status().is_success() {
        let key = updater_pubkey().ok_or_else(|| AppError::Invalid("This build has no updater key.".into()))?;
        verify_signature(&bytes, &sig.text().await.map_err(net)?, &key)?;
        true
    } else if portable_signed(&version) {
        return Err(AppError::Invalid(format!("Omnex {version}'s download has no signature, so it wasn't saved.")));
    } else {
        false // released before portable copies were signed
    };
    std::fs::create_dir_all(&dir)?;
    if cfg!(windows) {
        std::fs::write(dir.join(EXE), &bytes)?;
    } else {
        let tgz = dir.join("omnex.app.tar.gz");
        std::fs::write(&tgz, &bytes)?;
        let ok = std::process::Command::new("tar").arg("-xzf").arg(&tgz).arg("-C").arg(&dir).status().map(|s| s.success()).unwrap_or(false);
        let _ = std::fs::remove_file(&tgz);
        if !ok { return Err(AppError::Invalid("Couldn't unpack the download.".into())); }
        // Omnex.app/Contents/MacOS/omnex → link as <dir>/omnex so the switcher finds it.
        if let Some(bin) = std::fs::read_dir(&dir).ok().and_then(|rd| rd.flatten().find(|e| e.file_name().to_string_lossy().ends_with(".app"))).map(|e| e.path().join("Contents/MacOS/omnex")) {
            #[cfg(unix)]
            let _ = std::os::unix::fs::symlink(&bin, dir.join(EXE));
            let _ = bin;
        }
    }
    app.state::<Db>().audit("versions.download", &format!("{version} ({})", if signed { "signature checked" } else { "unsigned older release" }))?;
    Ok(dir.join(EXE).display().to_string())
}

/// 5.12 (SRV-03): whether `version` can replace `current`. A newer version always can (it upgrades the
/// data itself). An older one needs a known schema that every undo step between it and today reaches.
pub fn install_allowed(version: &str, current: &str, target: Option<i64>, now: i64) -> AppResult<()> {
    if parse_version(version) > parse_version(current) {
        return Ok(());
    }
    let readable = match target {
        Some(t) if t >= now => true,
        Some(t) => (t + 1..=now).all(|s| crate::storage::UNDO.iter().any(|(u, _)| *u == s)),
        None => false,
    };
    if readable {
        Ok(())
    } else {
        Err(AppError::Invalid(format!("Omnex {version} can't read today's data. Try it with the version switcher instead (it runs on a test copy).")))
    }
}

/// Installs another release over this one with the signed updater (downgrades included). If the
/// database is newer than that version can read, a full backup is saved first and the data is taken
/// back to its schema; if that isn't possible the install is refused (use the switcher's test copy).
#[tauri::command]
pub async fn version_install(app: AppHandle, version: String) -> AppResult<()> {
    use tauri_plugin_updater::UpdaterExt;
    check_version(&version)?;
    let target = known_schema(&version);
    let now = crate::storage::schema_latest();
    let db = app.state::<Db>();
    let current = app.package_info().version.to_string();
    install_allowed(&version, &current, target, now)?;
    {
        // 5.12 (SRV-03): a full backup before every install that changes the version.
        let backups = real_dir(app.path())?.join("backups");
        std::fs::create_dir_all(&backups)?;
        let keep = backups.join(format!("before-{version}-{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S")));
        let k = keep.to_string_lossy().replace('\'', "''");
        db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{k}'"))?; Ok(()) })?;
        db.audit("versions.install", &format!("saved {} before installing {version}", keep.display()))?;
    }
    let url: tauri::Url = format!("https://github.com/{REPO}/releases/download/v{version}/latest.json").parse().map_err(|_| AppError::Invalid("Bad version.".into()))?;
    let want = version.clone();
    let update = app
        .updater_builder()
        .endpoints(vec![url]).map_err(|e| AppError::Invalid(e.to_string()))?
        .version_comparator(move |_cur, rel| rel.version.to_string() == want)
        .build().map_err(|e| AppError::Invalid(e.to_string()))?
        .check().await.map_err(|e| AppError::Invalid(e.to_string()))?
        .ok_or_else(|| AppError::Invalid(format!("Omnex {version} has no installer for this computer on GitHub.")))?;
    let bytes = crate::dltrack::track(crate::dltrack::sources::update(&version), async { update.download(crate::dltrack::chunk, || {}).await.map_err(|e| AppError::Invalid(e.to_string())) }).await?;
    // Only now (signature checked, about to install) take the data back to the older schema.
    if let Some(t) = target.filter(|t| *t < now) {
        let path = db.path().to_path_buf();
        db.with_conn(|c| { c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?; Ok(()) })?;
        take_back(&path, t)?;
        // 5.12 (SRV-24): the dropped tables come back empty after the next upgrade; record the
        // schema so that build pulls every row again (`sync::prepare`).
        db.with_conn(|c| { crate::sync::mark_schema(c, t)?; Ok(()) })?;
    }
    update.install(bytes).map_err(|e| AppError::Invalid(e.to_string()))?;
    app.restart();
}

/// Removes a version's test data folder.
#[tauri::command]
pub fn version_forget_data(app: AppHandle, version: String) -> AppResult<()> {
    check_version(&version)?;
    let dir = version_dir(&versions_root(app.path())?, &version)?;
    if dir.join("OMNEX-TEST-COPY.txt").is_file() || dir.join("omnex.db").is_file() {
        // 5.12 (SRV-11): the test copy's own credential-store entries go with it.
        crate::security::forget_test_entries(&dir.display().to_string());
        std::fs::remove_dir_all(dir)?;
    }
    Ok(())
}

/// Opens the folder with every version's test data.
#[tauri::command]
pub fn versions_open_folder(app: AppHandle, db: State<'_, Db>) -> AppResult<()> {
    let _ = db;
    let dir = versions_root(app.path())?;
    std::fs::create_dir_all(&dir)?;
    tauri_plugin_opener::open_path(dir.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_and_schemas() {
        assert_eq!(parse_version("v5.6.10"), Some((5, 6, 10)));
        assert_eq!(parse_version("5.7"), Some((5, 7, 0)));
        assert!(parse_version("abc").is_none());
        assert_eq!(known_schema("5.6.11"), Some(14));
        assert_eq!(known_schema("5.7.0"), Some(15));
        assert!(supports_data_env("5.7.0") && !supports_data_env("5.6.11"));
        assert_eq!(semver_desc("5.6.9", "5.6.10"), std::cmp::Ordering::Greater, "5.6.10 sorts before 5.6.9");
    }

    #[test]
    fn version_strings_must_be_safe_folder_names() {
        for ok in ["5.11.1", "5.6.10", "5.12.0-beta.1"] {
            assert!(check_version(ok).is_ok(), "{ok}");
        }
        for bad in ["", "..", ".", "../5.1.0", "5.1.0/..", "5.1.0\\x", "abc", "5..1"] {
            assert!(check_version(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn portable_downloads_are_checked_with_the_updater_key() {
        use base64::Engine;
        let key = updater_pubkey().expect("tauri.conf.json has the updater key");
        let decoded = String::from_utf8(base64::engine::general_purpose::STANDARD.decode(&key).unwrap()).unwrap();
        assert!(minisign_verify::PublicKey::decode(&decoded).is_ok(), "the key decodes");
        assert!(verify_signature(b"data", "not base64!", &key).is_err());
        let fake = base64::engine::general_purpose::STANDARD.encode("untrusted comment: x\nRWQ=\ntrusted comment: y\nAA==\n");
        assert!(verify_signature(b"data", &fake, &key).is_err(), "a bad signature is refused");
        assert!(portable_signed("5.12.0") && !portable_signed("5.11.1") && !portable_signed("5.6.10"));
    }

    #[test]
    fn installs_need_a_readable_schema_or_a_newer_version() {
        let now = crate::storage::schema_latest();
        assert!(install_allowed("9.0.0", "5.11.1", None, now).is_ok(), "upgrades always");
        assert!(install_allowed("5.1.0", "5.11.1", known_schema("5.1.0"), now).is_err(), "unknown old schema is refused");
        assert!(install_allowed("4.9.0", "5.11.1", None, now).is_err());
        assert!(install_allowed("5.11.0", "5.11.1", Some(now), now).is_ok(), "same schema");
        assert!(install_allowed("5.10.0", "5.11.1", Some(now - 1), now).is_ok() == crate::storage::UNDO.iter().any(|(u, _)| *u == now), "one undo step");
        assert!(install_allowed("5.2.0", "5.11.1", known_schema("5.2.0"), now).is_err(), "no undo that far back");
    }

    #[test]
    fn test_copies_are_cut_loose_from_sync() {
        let dir = std::env::temp_dir().join(format!("omnex-iso-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::open(&dir).unwrap();
        db.sync_put("user", "real-user").unwrap();
        db.sync_put("last_seq", "42").unwrap();
        db.setting_set("ui.theme", "carbon").unwrap();
        let real_id = db.device_id();
        let copy = dir.join("copy.db");
        let q = copy.to_string_lossy().replace('\'', "''");
        db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{q}'"))?; Ok(()) }).unwrap();
        isolate(&copy, "5.8.4").unwrap();
        let c = rusqlite::Connection::open(&copy).unwrap();
        let get = |k: &str| c.query_row("SELECT value FROM settings WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok();
        assert_ne!(get("device.id").unwrap(), real_id, "a new device id");
        assert_eq!(get("offline.enabled").as_deref(), Some("1"), "pre-5.9 copies start offline");
        let n = |t: &str| c.query_row(&format!("SELECT COUNT(*) FROM {t}"), [], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!((n("sync_state"), n("sync_outbox")), (0, 0), "no account, position or queue");
        drop(c);
        let copy2 = dir.join("copy2.db");
        let q = copy2.to_string_lossy().replace('\'', "''");
        db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{q}'"))?; Ok(()) }).unwrap();
        isolate(&copy2, "5.11.0").unwrap();
        let c = rusqlite::Connection::open(&copy2).unwrap();
        let off: Option<String> = c.query_row("SELECT value FROM settings WHERE key = 'offline.enabled'", [], |r| r.get(0)).ok();
        assert_ne!(off.as_deref(), Some("1"), "5.9+ refuses the real session by itself");
        drop(c);
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn counts_migrations_in_source() {
        let src = "x\nconst MIGRATIONS: &[&str] = &[\n    r#\"\n    CREATE TABLE a(x);\n    \"#,\n    r#\"\n    CREATE TABLE b(y);\n    \"#,\n];\nmore";
        assert_eq!(count_migrations(src), Some(2));
        assert_eq!(count_migrations(include_str!("storage.rs")), Some(crate::storage::schema_latest()));
    }

    #[test]
    fn takes_a_copy_back_one_schema() {
        let dir = std::env::temp_dir().join(format!("omnex-ver-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::open(&dir).unwrap();
        let copy = dir.join("copy.db");
        let q = copy.to_string_lossy().replace('\'', "''");
        db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{q}'"))?; Ok(()) }).unwrap();
        let latest = crate::storage::schema_latest();
        let has = |c: &rusqlite::Connection, name: &str| c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name=?1", [name], |r| r.get::<_, i64>(0)).unwrap();
        // 5.11: the live sync columns and table go first.
        take_back(&copy, latest - 1).unwrap();
        {
            let c = rusqlite::Connection::open(&copy).unwrap();
            let cols: i64 = c.query_row("SELECT COUNT(*) FROM pragma_table_info('messages') WHERE name IN ('origin','external_id')", [], |r| r.get(0)).unwrap();
            assert_eq!(cols, 0, "the 5.11 columns are gone");
            assert_eq!(has(&c, "chat_sync_ignored"), 0, "the 5.11 table is gone");
        }
        let latest = latest - 1;
        // 5.9: the usage account column next.
        take_back(&copy, latest - 1).unwrap();
        {
            let c = rusqlite::Connection::open(&copy).unwrap();
            let cols: i64 = c.query_row("SELECT COUNT(*) FROM pragma_table_info('usage_events') WHERE name = 'account'", [], |r| r.get(0)).unwrap();
            assert_eq!(cols, 0, "the 5.9 column is gone");
            assert_eq!(has(&c, "notes"), 1, "5.8.4 is untouched");
        }
        let latest = latest - 1;
        // 5.8.4: Notes next.
        take_back(&copy, latest).unwrap();
        take_back(&copy, latest - 1).unwrap();
        let c = rusqlite::Connection::open(&copy).unwrap();
        assert_eq!(has(&c, "notes"), 0, "the 5.8.4 Notes tables are gone");
        assert_eq!(has(&c, "message_versions"), 1, "5.8 is untouched");
        drop(c);
        let latest = latest - 1;
        take_back(&copy, latest - 1).unwrap();
        let c = rusqlite::Connection::open(&copy).unwrap();
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, latest - 1);
        assert_eq!(has(&c, "message_versions"), 0, "the 5.8 table is gone");
        assert_eq!(has(&c, "metric_raw"), 1, "everything older stays");
        let cols: i64 = c.query_row("SELECT COUNT(*) FROM pragma_table_info('conversations') WHERE name IN ('temporary','about_off','thinking')", [], |r| r.get(0)).unwrap();
        assert_eq!(cols, 0, "the 5.8 columns are gone");
        drop(c);
        // Opening it with this build's sync triggers still works after the old schema (no stale trigger).
        take_back(&copy, latest - 2).unwrap();
        let c = rusqlite::Connection::open(&copy).unwrap();
        assert_eq!(has(&c, "metric_raw"), 0, "the 5.7 tables are gone too");
        assert!(take_back(&copy, latest - 3).is_err(), "older steps can't be undone; the caller falls back to a backup");
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// CORE-16: a take-back that fails part-way changes nothing.
    #[test]
    fn failed_take_back_leaves_the_database_untouched() {
        let dir = std::env::temp_dir().join(format!("omnex-ver-atomic-{}", crate::storage::new_id()));
        let db = Db::open(&dir).unwrap();
        let copy = dir.join("copy.db");
        let q = copy.to_string_lossy().replace('\'', "''");
        db.with_conn(|c| { c.execute_batch(&format!("VACUUM INTO '{q}'"))?; Ok(()) }).unwrap();
        let latest = crate::storage::schema_latest();
        let lowest = crate::storage::UNDO.iter().map(|(s, _)| *s).min().unwrap();
        assert!(take_back(&copy, lowest - 2).is_err());
        let c = rusqlite::Connection::open(&copy).unwrap();
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, latest, "user_version is unchanged");
        let t: i64 = c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name='chat_sync_ignored'", [], |r| r.get(0)).unwrap();
        assert_eq!(t, 1, "no step was kept");
        drop(c);
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// CORE-17: only plain version numbers become folder names.
    #[test]
    fn version_folder_names_are_checked() {
        assert!(safe_version("5.11.1") && safe_version("5.12.0-beta.1"));
        for bad in ["../com.omnex.app", "..", "5.1/..", "5.1\\x", "C:5.1", "", "abc", "5.11.1 x"] {
            assert!(!safe_version(bad), "{bad}");
        }
        let root = Path::new("/data.versions");
        assert!(version_dir(root, "../com.omnex.app").is_err());
        assert_eq!(version_dir(root, "5.11.1").unwrap(), root.join("5.11.1"));
    }

    #[test]
    fn helper_script_swaps_only_for_old_versions() {
        let old = helper_script(true);
        assert!(old.contains("Move-Item") && !old.contains("$env:OMNEX_DATA_DIR = $Test"));
        let new = helper_script(false);
        assert!(new.contains("$env:OMNEX_DATA_DIR = $Test") && !new.contains("Move-Item"));
        assert!(new.contains("Start-Process -FilePath $Return"));
    }

    /// Writes both helper scripts to $OMNEX_DUMP_DIR for a manual dry run with temp folders.
    #[test]
    #[ignore = "writes files for a manual dry run"]
    fn dump_helper_scripts() {
        let dir = PathBuf::from(std::env::var("OMNEX_DUMP_DIR").expect("set OMNEX_DUMP_DIR"));
        std::fs::write(dir.join("helper-swap.ps1"), helper_script(true)).unwrap();
        std::fs::write(dir.join("helper-env.ps1"), helper_script(false)).unwrap();
    }

    #[test]
    fn recovers_an_interrupted_swap() {
        let base = std::env::temp_dir().join(format!("omnex-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let (real, parked, test, root) = (base.join("com.omnex.app"), base.join("com.omnex.app.main-while-testing"), base.join("com.omnex.app.versions").join("5.6.9"), base.join("com.omnex.app.versions"));
        // Interrupted mid-run: real data parked, the test copy sitting in the real folder's place.
        std::fs::create_dir_all(&parked).unwrap();
        std::fs::write(parked.join("omnex.db"), "real").unwrap();
        std::fs::create_dir_all(&real).unwrap();
        std::fs::write(real.join("OMNEX-TEST-COPY.txt"), "x").unwrap();
        std::fs::create_dir_all(&root).unwrap();
        let m = SwapMarker { real: real.display().to_string(), parked: parked.display().to_string(), test: test.display().to_string(), version: "5.6.9".into(), at: 1 };
        std::fs::write(root.join("swap.json"), serde_json::to_string(&m).unwrap()).unwrap();
        recover_at(&root);
        assert_eq!(std::fs::read_to_string(real.join("omnex.db")).unwrap(), "real", "real data is back");
        assert!(test.join("OMNEX-TEST-COPY.txt").is_file(), "test copy moved to its own folder");
        assert!(!parked.exists() && !root.join("swap.json").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn swap_marker_round_trips() {
        let m = SwapMarker { real: "a".into(), parked: "b".into(), test: "c".into(), version: "5.6.9".into(), at: 1 };
        let t = serde_json::to_string(&m).unwrap();
        assert_eq!(serde_json::from_str::<SwapMarker>(&t).unwrap(), m);
    }
}
