//! 5.11: backups of the sync server (selfhost/backup.sh: a database dump plus the stored files,
//! newest 14 kept in selfhost/backups). Omnex finds the selfhost folder from the running compose
//! project, lists the backups, runs one now, turns the nightly schedule on or off (the kit's
//! schedule-backup-windows.ps1 or cron on a Mac) and can copy each backup to a second folder.
//! The env-* copies of the server's keys are never opened or listed.

use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, State};

use super::cmd;
use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// The selfhost folder, when the owner picked it (this computer only).
pub const DIR_SETTING: &str = "device.selfhostDir";
/// A second folder every backup is copied to (another drive, a synced folder).
pub const COPY_SETTING: &str = "device.backupCopyTo";
pub const TASK_NAME: &str = "Omnex sync server backup";

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupItem {
    /// "20261204-023000"
    pub stamp: String,
    /// When the database dump was written (ms).
    pub at: i64,
    pub db_bytes: u64,
    pub files_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub on: bool,
    pub next_run: Option<String>,
    pub last_run: Option<String>,
    pub last_result: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupsInfo {
    pub dir: Option<String>,
    pub items: Vec<BackupItem>,
    pub last_at: Option<i64>,
    pub total_bytes: u64,
    pub schedule: Schedule,
    pub copy_to: Option<String>,
    /// Git Bash (Windows) or bash (Mac) is there to run backup.sh.
    pub can_run: bool,
    /// The last lines of backups/backup.log (the scheduled runs write there).
    pub log: Vec<String>,
}

// ---------------------------------------------------------------- pure helpers (tested)

/// "omnex-db-20261204-023000.sql.gz" → "20261204-023000".
pub fn parse_stamp(name: &str) -> Option<String> {
    let rest = name.strip_prefix("omnex-db-").or_else(|| name.strip_prefix("omnex-files-"))?;
    let stamp = rest.strip_suffix(".sql.gz").or_else(|| rest.strip_suffix(".tar.gz"))?;
    let ok = stamp.len() == 15 && stamp.as_bytes()[8] == b'-' && stamp.chars().enumerate().all(|(i, c)| if i == 8 { c == '-' } else { c.is_ascii_digit() });
    ok.then(|| stamp.to_string())
}

/// The selfhost folder from a compose project's files (the folder holding docker-compose.omnex.yml).
pub fn selfhost_from_files(files: &[String]) -> Option<PathBuf> {
    // String-based on purpose: Path splits only on '/' on macOS, where the Rust tests also run.
    let f = files.iter().find(|f| f.replace('\\', "/").ends_with("/docker-compose.omnex.yml"))?;
    let cut = f.rfind(['/', '\\'])?;
    Some(PathBuf::from(&f[..cut]))
}

/// "N:\CodingStuff\Omnex\selfhost" → "/n/CodingStuff/Omnex/selfhost" (Git Bash paths).
pub fn to_posix(p: &str) -> String {
    let s = p.replace('\\', "/");
    let b = s.as_bytes();
    if b.len() >= 2 && b[1] == b':' && b[0].is_ascii_alphabetic() {
        format!("/{}{}", (b[0] as char).to_ascii_lowercase(), &s[2..])
    } else {
        s
    }
}

fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// The bash script line that runs one backup (Windows: Docker's folder added to PATH, like the
/// scheduled task does; the optional copy folder goes in OMNEX_BACKUP_COPY_TO).
pub fn backup_script(dir: &str, copy_to: Option<&str>) -> String {
    let mut s = String::new();
    if cfg!(windows) {
        s.push_str("export PATH=\"/c/Program Files/Docker/Docker/resources/bin:$PATH\"; ");
    }
    if let Some(c) = copy_to.filter(|c| !c.trim().is_empty()) {
        s.push_str(&format!("export OMNEX_BACKUP_COPY_TO={}; ", sh_quote(&to_posix(c))));
    }
    s.push_str(&format!("bash {}", sh_quote(&format!("{}/backup.sh", to_posix(dir)))));
    s
}

/// The PowerShell call that turns the nightly task on (with the copy folder) or off.
pub fn schedule_args(dir: &Path, on: bool, copy_to: Option<&str>) -> Vec<String> {
    let mut v = cmd::args(&["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]);
    v.push(dir.join("schedule-backup-windows.ps1").display().to_string());
    if !on {
        v.push("-Remove".into());
    } else if let Some(c) = copy_to.filter(|c| !c.trim().is_empty()) {
        v.push("-CopyTo".into());
        v.push(c.to_string());
    }
    v
}

/// `schtasks /Query /TN … /V /FO LIST`: "Next Run Time:", "Last Run Time:", "Last Result:".
pub fn parse_schtasks(text: &str) -> Schedule {
    let field = |k: &str| {
        text.lines().find_map(|l| l.trim().strip_prefix(k).map(|v| v.trim_start_matches(':').trim().to_string())).filter(|v| !v.is_empty() && v != "N/A")
    };
    let on = text.contains(TASK_NAME);
    Schedule {
        on,
        next_run: field("Next Run Time"),
        last_run: field("Last Run Time").filter(|v| !v.starts_with("11/30/1999")),
        last_result: field("Last Result").map(|r| if r == "0" { "OK".into() } else { format!("code {r}") }),
    }
}

/// The newest-first list of backups in a folder listing (name, bytes, modified ms).
pub fn group(files: &[(String, u64, i64)]) -> Vec<BackupItem> {
    let mut items: Vec<BackupItem> = Vec::new();
    for (name, bytes, at) in files.iter().filter(|f| f.0.starts_with("omnex-db-")) {
        if let Some(stamp) = parse_stamp(name) {
            items.push(BackupItem { stamp, at: *at, db_bytes: *bytes, files_bytes: None });
        }
    }
    for (name, bytes, _) in files.iter().filter(|f| f.0.starts_with("omnex-files-")) {
        if let Some(stamp) = parse_stamp(name)
            && let Some(i) = items.iter_mut().find(|i| i.stamp == stamp)
        {
            i.files_bytes = Some(*bytes);
        }
    }
    items.sort_by(|a, b| b.stamp.cmp(&a.stamp));
    items
}

// ---------------------------------------------------------------- this computer

fn git_bash() -> Option<PathBuf> {
    if cfg!(windows) {
        ["ProgramFiles", "ProgramW6432"]
            .iter()
            .filter_map(std::env::var_os)
            .map(|p| PathBuf::from(p).join("Git").join("bin").join("bash.exe"))
            .find(|p| p.exists())
    } else {
        Some(PathBuf::from("/bin/bash")).filter(|p| p.exists())
    }
}

fn usable(dir: &Path) -> bool {
    dir.join("backup.sh").is_file()
}

/// The selfhost folder: the one picked in Omnex, else the running compose project's, else the
/// server kit's usual places.
pub async fn selfhost_dir(db: &Db) -> Option<PathBuf> {
    if let Some(d) = db.setting_get(DIR_SETTING).ok().flatten().map(PathBuf::from).filter(|d| usable(d)) {
        return Some(d);
    }
    if super::docker::bin().is_some()
        && let Ok(list) = super::docker::compose_projects().await
        && let Some(d) = list.iter().filter(|p| p.omnex).find_map(|p| selfhost_from_files(&p.config_files)).filter(|d| usable(d))
    {
        return Some(d);
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from);
    [Some(PathBuf::from(r"C:\OmnexServer\selfhost")), home.map(|h| h.join("OmnexServer").join("selfhost"))].into_iter().flatten().find(|d| usable(d))
}

fn list_dir(dir: &Path) -> Vec<(String, u64, i64)> {
    let Ok(rd) = std::fs::read_dir(dir.join("backups")) else { return Vec::new() };
    rd.flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            // Only the dumps and file archives; never the env-* key copies.
            if !(name.starts_with("omnex-db-") || name.starts_with("omnex-files-")) {
                return None;
            }
            let m = e.metadata().ok()?;
            let at = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
            Some((name, m.len(), at))
        })
        .collect()
}

fn log_tail(dir: &Path) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(dir.join("backups").join("backup.log")) else { return Vec::new() };
    let lines: Vec<String> = text.lines().map(|l| cmd::strip_ansi(l).trim().to_string()).filter(|l| !l.is_empty()).collect();
    lines[lines.len().saturating_sub(12)..].to_vec()
}

async fn schedule() -> Schedule {
    if cfg!(windows) {
        let o = cmd::run(Path::new("schtasks.exe"), &cmd::args(&["/Query", "/TN", TASK_NAME, "/V", "/FO", "LIST"]), Duration::from_secs(8)).await;
        match o {
            Ok(o) if o.ok => parse_schtasks(&o.stdout),
            _ => Schedule::default(),
        }
    } else {
        let o = cmd::run(Path::new("crontab"), &cmd::args(&["-l"]), Duration::from_secs(5)).await;
        Schedule { on: o.map(|o| o.stdout.lines().any(|l| !l.trim_start().starts_with('#') && l.contains("backup.sh"))).unwrap_or(false), ..Default::default() }
    }
}

pub async fn info(db: &Db) -> BackupsInfo {
    let copy_to = db.setting_get(COPY_SETTING).ok().flatten().filter(|v| !v.is_empty());
    let Some(dir) = selfhost_dir(db).await else {
        return BackupsInfo { copy_to, can_run: git_bash().is_some(), schedule: schedule().await, ..Default::default() };
    };
    let items = group(&list_dir(&dir));
    BackupsInfo {
        last_at: items.first().map(|i| i.at),
        total_bytes: items.iter().map(|i| i.db_bytes + i.files_bytes.unwrap_or(0)).sum(),
        items,
        schedule: schedule().await,
        copy_to,
        can_run: git_bash().is_some(),
        log: log_tail(&dir),
        dir: Some(dir.display().to_string()),
    }
}

#[tauri::command]
pub async fn server_backups(db: State<'_, Db>) -> AppResult<BackupsInfo> {
    Ok(info(&db).await)
}

async fn need_dir(db: &Db) -> AppResult<PathBuf> {
    selfhost_dir(db).await.ok_or_else(|| AppError::Invalid("Omnex couldn't find the selfhost folder. Choose it in Server → Backups.".into()))
}

/// Runs selfhost/backup.sh now, streaming its output.
#[tauri::command]
pub async fn server_backup_now(app: AppHandle, db: State<'_, Db>, on_line: Channel<String>) -> AppResult<()> {
    let dir = need_dir(&db).await?;
    let bash = git_bash().ok_or_else(|| AppError::Invalid("Backups need Git Bash (winget install Git.Git).".into()))?;
    let copy = db.setting_get(COPY_SETTING).ok().flatten();
    let script = backup_script(&dir.display().to_string(), copy.as_deref());
    let c = cmd::command(&bash, &["-c".to_string(), script]);
    let (ok, tail) = cmd::stream(c, Duration::from_secs(30 * 60), |l| {
        let _ = on_line.send(l.to_string());
    })
    .await?;
    if !ok {
        return Err(AppError::Invalid(tail.last().cloned().unwrap_or_else(|| "The backup didn't finish.".into())));
    }
    let _ = db.audit("server.backup", "backup now");
    super::changed(&app);
    Ok(())
}

/// Turns the nightly backup (02:30, newest 14 kept) on or off.
#[tauri::command]
pub async fn server_backup_schedule(app: AppHandle, db: State<'_, Db>, on: bool) -> AppResult<()> {
    let dir = need_dir(&db).await?;
    if cfg!(windows) {
        let copy = db.setting_get(COPY_SETTING).ok().flatten();
        cmd::run(Path::new("powershell.exe"), &schedule_args(&dir, on, copy.as_deref()), Duration::from_secs(60)).await?.check("Windows didn't accept the schedule")?;
    } else {
        let script = if on {
            format!("(crontab -l 2>/dev/null | grep -v 'selfhost.*backup.sh'; echo \"30 2 * * * cd {} && bash backup.sh >> backups/backup.log 2>&1\") | crontab -", sh_quote(&dir.display().to_string()))
        } else {
            "crontab -l 2>/dev/null | grep -v 'backup.sh' | crontab -".to_string()
        };
        cmd::run(Path::new("/bin/sh"), &["-c".to_string(), script], Duration::from_secs(20)).await?.check("cron didn't accept the schedule")?;
    }
    let _ = db.audit("server.backup", if on { "schedule on" } else { "schedule off" });
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn server_backup_open(app: AppHandle, db: State<'_, Db>) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let dir = need_dir(&db).await?.join("backups");
    std::fs::create_dir_all(&dir)?;
    app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

fn pick(app: &AppHandle, title: &str) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog().file().set_title(title).blocking_pick_folder().and_then(|f| f.into_path().ok()).map(|p| p.display().to_string())
}

/// Choose the selfhost folder (the one with backup.sh); `clear` goes back to finding it.
#[tauri::command]
pub async fn server_selfhost_pick(app: AppHandle, db: State<'_, Db>, clear: Option<bool>) -> AppResult<Option<String>> {
    if clear == Some(true) {
        db.setting_set(DIR_SETTING, "")?;
        return Ok(None);
    }
    let a2 = app.clone();
    let Some(d) = tauri::async_runtime::spawn_blocking(move || pick(&a2, "The selfhost folder of your Omnex server")).await.map_err(|e| AppError::Invalid(e.to_string()))? else { return Ok(None) };
    if !usable(Path::new(&d)) {
        return Err(AppError::Invalid("That folder has no backup.sh. Pick the selfhost folder from the server kit.".into()));
    }
    db.setting_set(DIR_SETTING, &d)?;
    super::changed(&app);
    Ok(Some(d))
}

/// Choose (or clear) the second folder every backup is copied to.
#[tauri::command]
pub async fn server_backup_copy_pick(app: AppHandle, db: State<'_, Db>, clear: Option<bool>) -> AppResult<Option<String>> {
    if clear == Some(true) {
        db.setting_set(COPY_SETTING, "")?;
        return Ok(None);
    }
    let a2 = app.clone();
    let Some(d) = tauri::async_runtime::spawn_blocking(move || pick(&a2, "A second folder for server backups")).await.map_err(|e| AppError::Invalid(e.to_string()))? else { return Ok(None) };
    db.setting_set(COPY_SETTING, &d)?;
    Ok(Some(d))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_backup_names() {
        assert_eq!(parse_stamp("omnex-db-20261204-023000.sql.gz").as_deref(), Some("20261204-023000"));
        assert_eq!(parse_stamp("omnex-files-20261204-023000.tar.gz").as_deref(), Some("20261204-023000"));
        assert_eq!(parse_stamp("env-20261204-023000"), None);
        assert_eq!(parse_stamp("omnex-db-latest.sql.gz"), None);
        let items = group(&[
            ("omnex-db-20261203-023000.sql.gz".into(), 100, 1),
            ("omnex-db-20261204-023000.sql.gz".into(), 200, 2),
            ("omnex-files-20261204-023000.tar.gz".into(), 50, 2),
            ("backup.log".into(), 9, 3),
        ]);
        assert_eq!(items.len(), 2);
        assert_eq!((items[0].stamp.as_str(), items[0].db_bytes, items[0].files_bytes), ("20261204-023000", 200, Some(50)));
        assert_eq!(items[1].files_bytes, None);
    }

    #[test]
    fn finds_the_selfhost_folder_from_compose_files() {
        let files = vec![r"N:\srv\Omnex\selfhost\supabase\docker\docker-compose.yml".to_string(), r"N:\srv\Omnex\selfhost\docker-compose.omnex.yml".to_string()];
        assert_eq!(selfhost_from_files(&files), Some(PathBuf::from(r"N:\srv\Omnex\selfhost")));
        assert_eq!(selfhost_from_files(&["/x/compose.yml".to_string()]), None);
    }

    #[test]
    fn backup_command_lines() {
        assert_eq!(to_posix(r"N:\srv\Omnex\selfhost"), "/n/srv/Omnex/selfhost");
        assert_eq!(to_posix("/Users/me/OmnexServer/selfhost"), "/Users/me/OmnexServer/selfhost");
        let s = backup_script(r"N:\srv\it's here\selfhost", Some(r"E:\Backups"));
        assert!(s.ends_with(r"bash '/n/srv/it'\''s here/selfhost/backup.sh'"), "{s}");
        assert!(s.contains("export OMNEX_BACKUP_COPY_TO='/e/Backups'; "));
        assert!(!backup_script("/srv/selfhost", None).contains("OMNEX_BACKUP_COPY_TO"));
        let on = schedule_args(Path::new(r"N:\srv\selfhost"), true, Some(r"E:\Backups"));
        assert_eq!(on[..5], ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]);
        assert!(on[5].ends_with("schedule-backup-windows.ps1"));
        assert_eq!(on[6..], ["-CopyTo", r"E:\Backups"]);
        let off = schedule_args(Path::new(r"N:\srv\selfhost"), false, Some(r"E:\Backups"));
        assert_eq!(off.last().map(String::as_str), Some("-Remove"));
    }

    #[test]
    fn reads_the_scheduled_task() {
        let text = "Folder: \\\r\nHostName:                             SERVER-PC\r\nTaskName:                             \\Omnex sync server backup\r\nNext Run Time:                        12/6/2026 2:30:00 AM\r\nStatus:                               Ready\r\nLast Run Time:                        12/5/2026 2:30:01 AM\r\nLast Result:                          0\r\n";
        let s = parse_schtasks(text);
        assert!(s.on);
        assert_eq!(s.next_run.as_deref(), Some("12/6/2026 2:30:00 AM"));
        assert_eq!(s.last_run.as_deref(), Some("12/5/2026 2:30:01 AM"));
        assert_eq!(s.last_result.as_deref(), Some("OK"));
        let never = parse_schtasks("TaskName: \\Omnex sync server backup\nLast Run Time: 11/30/1999 12:00:00 AM\nLast Result: 267011\n");
        assert_eq!((never.last_run, never.last_result.as_deref()), (None, Some("code 267011")));
        assert!(!parse_schtasks("").on);
    }
}
