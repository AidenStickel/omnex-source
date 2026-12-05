//! Automatic Backups (backlog 31). Once a day (checked at startup and every hour after, 5.12) and on
//! demand, the database is copied with `VACUUM INTO` — a consistent snapshot even while Omnex is
//! running. The newest 7 daily copies are kept.
//!
//! 5.12 (CORE-07): only `omnex-YYYYMMDD-HHMMSS.db` files count as daily copies. "Start fresh" copies
//! (`omnex-before-switch-*`), pre-downgrade copies (`before-<ver>-*`) and pre-restore copies are listed
//! separately with their own limit. 5.12 (CORE-08): any copy can be restored from Settings; the swap
//! happens at the next start, before the database opens.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

pub const KEEP: usize = 7;
/// Reset, pre-downgrade and pre-restore copies kept (newest first).
pub const KEEP_OTHER: usize = 5;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Written next to omnex.db; holds the backup file name to restore at the next start.
pub const RESTORE_MARKER: &str = "restore-on-start";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub size_bytes: u64,
    pub created_at: i64,
    /// "daily", "reset" (Start fresh), "downgrade" (before installing an older version) or "restore".
    pub kind: &'static str,
}

pub fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("backups");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// True for the exact daily name `omnex-YYYYMMDD-HHMMSS.db`.
pub fn is_daily(name: &str) -> bool {
    let Some(stamp) = name.strip_prefix("omnex-").and_then(|s| s.strip_suffix(".db")) else { return false };
    let b = stamp.as_bytes();
    b.len() == 15 && b[8] == b'-' && b.iter().enumerate().all(|(i, c)| i == 8 || c.is_ascii_digit())
}

/// What kind of backup a file in the backups folder is, or None if it is not one.
fn kind_of(name: &str) -> Option<&'static str> {
    if !name.ends_with(".db") {
        return None;
    }
    if is_daily(name) {
        Some("daily")
    } else if name.starts_with("omnex-before-switch-") {
        Some("reset")
    } else if name.starts_with("omnex-before-restore-") {
        Some("restore")
    } else if name.starts_with("before-") {
        Some("downgrade")
    } else {
        None
    }
}

/// Every backup: daily copies first (newest first by their timestamp name), then the other copies
/// (newest first by file time).
pub fn list(dir: &Path) -> Vec<BackupInfo> {
    let all: Vec<BackupInfo> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let kind = kind_of(&name)?;
            let meta = e.metadata().ok()?;
            let created = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
            Some(BackupInfo { name, size_bytes: meta.len(), created_at: created, kind })
        })
        .collect();
    let (mut daily, mut other): (Vec<_>, Vec<_>) = all.into_iter().partition(|b| b.kind == "daily");
    daily.sort_by(|a, b| b.name.cmp(&a.name));
    other.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.name.cmp(&a.name)));
    daily.extend(other);
    daily
}

/// Daily copies only, newest first.
pub fn daily(dir: &Path) -> Vec<PathBuf> {
    list(dir).into_iter().filter(|b| b.kind == "daily").map(|b| dir.join(b.name)).collect()
}

/// Deletes daily copies past KEEP and other copies past KEEP_OTHER.
pub fn prune(dir: &Path) {
    let all = list(dir);
    let old_daily = all.iter().filter(|b| b.kind == "daily").skip(KEEP);
    let old_other = all.iter().filter(|b| b.kind != "daily").skip(KEEP_OTHER);
    for old in old_daily.chain(old_other) {
        let _ = std::fs::remove_file(dir.join(&old.name));
        if old.kind == "reset" {
            for ext in ["-wal", "-shm"] {
                let _ = std::fs::remove_file(dir.join(format!("{}{ext}", old.name)));
            }
        }
    }
}

pub fn run_backup(db: &Db, dir: &Path) -> AppResult<BackupInfo> {
    let name = format!("omnex-{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S"));
    let dest = dir.join(&name);
    db.vacuum_into(&dest)?;
    db.setting_set(LAST, &now_ms().to_string())?;
    db.audit("backup.create", &name)?;
    prune(dir);
    let size = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(BackupInfo { name, size_bytes: size, created_at: now_ms(), kind: "daily" })
}

/// 5.12 (SRV-12): when this computer last backed up. A `device.` key never syncs; the old
/// `backup.last` did, so one computer's daily backup stopped the others' own.
pub const LAST: &str = "device.backupLast";

/// The last backup time on this computer: the setting, else (first run after 5.12) the newest
/// backup file in this computer's own folder. The old synced `backup.last` is never trusted.
pub fn last_backup(db: &Db, dir: &Path) -> i64 {
    db.setting_get(LAST).ok().flatten().and_then(|v| v.parse::<i64>().ok()).unwrap_or_else(|| list(dir).iter().map(|b| b.created_at).max().unwrap_or(0))
}

/// Backs up if the last backup on this computer is older than a day.
fn check(app: &AppHandle) {
    let db = app.state::<Db>();
    let Ok(d) = dir(app) else { return };
    if now_ms() - last_backup(&db, &d) < DAY_MS {
        return;
    }
    let _ = db.audit_prune(90); // 5.12 (CORE-25): the audit log keeps 90 days
    if let Err(e) = run_backup(&db, &d) {
        let _ = db.audit("backup.error", &e.to_string());
    }
}

/// Startup hook (runs on its own thread): checks now and then every hour, so an Omnex that lives in the
/// tray for weeks still makes a daily copy.
pub fn auto(app: &AppHandle) {
    loop {
        check(app);
        std::thread::sleep(std::time::Duration::from_secs(60 * 60));
    }
}

/// Schedules `name` to replace omnex.db at the next start. Refuses names that are not backups in the
/// folder and copies made by a newer Omnex.
pub fn schedule_restore(data_dir: &Path, name: &str) -> AppResult<()> {
    let backups = data_dir.join("backups");
    if name.contains(['/', '\\']) || name.contains("..") || kind_of(name).is_none() {
        return Err(AppError::Invalid("That is not a backup file.".into()));
    }
    let file = backups.join(name);
    if !file.is_file() {
        return Err(AppError::NotFound(format!("backup {name}")));
    }
    let v: i64 = rusqlite::Connection::open(&file)?.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if v > crate::storage::schema_latest() {
        return Err(AppError::Invalid("That backup was made by a newer Omnex. Update Omnex first.".into()));
    }
    std::fs::write(data_dir.join(RESTORE_MARKER), name)?;
    Ok(())
}

/// Called at startup before the database opens: if a restore was scheduled, keeps the current database
/// as `omnex-before-restore-<time>.db` and puts the chosen backup in its place.
pub fn apply_pending_restore(data_dir: &Path) -> AppResult<Option<String>> {
    let marker = data_dir.join(RESTORE_MARKER);
    let Ok(name) = std::fs::read_to_string(&marker) else { return Ok(None) };
    let name = name.trim().to_string();
    std::fs::remove_file(&marker)?;
    let backups = data_dir.join("backups");
    let src = backups.join(&name);
    if name.contains(['/', '\\']) || name.contains("..") || kind_of(&name).is_none() || !src.is_file() {
        return Ok(None);
    }
    let live = data_dir.join("omnex.db");
    if live.exists() {
        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
        // A plain copy is safe here: nothing has the database open yet. Fold the WAL in first.
        if let Ok(c) = rusqlite::Connection::open(&live) {
            let _ = c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
        std::fs::copy(&live, backups.join(format!("omnex-before-restore-{stamp}.db")))?;
    }
    for ext in ["-wal", "-shm"] {
        let _ = std::fs::remove_file(data_dir.join(format!("omnex.db{ext}")));
    }
    std::fs::copy(&src, &live)?;
    Ok(Some(name))
}

#[tauri::command]
pub async fn backup_now(app: AppHandle) -> AppResult<BackupInfo> {
    // 5.12 (CORE-09): off the main thread; vacuum_into uses its own connection, so the app keeps working.
    tauri::async_runtime::spawn_blocking(move || {
        let d = dir(&app)?;
        run_backup(&app.state::<Db>(), &d)
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

#[tauri::command]
pub fn backup_list(app: AppHandle) -> AppResult<Vec<BackupInfo>> {
    Ok(list(&dir(&app)?))
}

#[tauri::command]
pub fn backup_open_dir(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let d = dir(&app)?;
    app.opener().open_path(d.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

/// 5.12 (CORE-08): restores a backup. The current database is kept as a backup, then Omnex restarts.
#[tauri::command]
pub fn backup_restore(app: AppHandle, name: String) -> AppResult<()> {
    let data = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    schedule_restore(&data, &name)?;
    app.state::<Db>().audit("backup.restore", &name)?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let t = std::env::temp_dir().join(format!("omnex-backup-test-{}", crate::storage::new_id()));
        std::fs::create_dir_all(t.join("backups")).unwrap();
        t
    }

    #[test]
    fn backs_up_and_prunes() {
        let tmp = tmp();
        let db = Db::open(&tmp.join("data")).unwrap();
        db.setting_set("ui.theme", "light").unwrap();
        let bdir = tmp.join("backups");
        for i in 0..9 {
            std::fs::write(bdir.join(format!("omnex-20200101-00000{i}.db")), b"x").unwrap();
        }
        let b = run_backup(&db, &bdir).unwrap();
        let all = list(&bdir);
        assert_eq!(all.len(), KEEP);
        assert_eq!(all[0].name, b.name);
        // The backup is a real, openable database with the data.
        let copy = rusqlite::Connection::open(bdir.join(&b.name)).unwrap();
        let theme: String = copy.query_row("SELECT value FROM settings WHERE key = 'ui.theme'", [], |r| r.get(0)).unwrap();
        assert_eq!(theme, "light");
        drop(copy);
        // 5.12 (SRV-12): the time is per computer and never synced; another device's backup.last is ignored.
        assert!(crate::sync::is_local_setting(LAST));
        db.setting_set("backup.last", &now_ms().to_string()).unwrap();
        db.setting_set(LAST, "5").unwrap();
        assert_eq!(last_backup(&db, &bdir), 5);
        db.with_conn(|c| Ok(c.execute("DELETE FROM settings WHERE key = ?1", [LAST])?)).unwrap();
        assert!(last_backup(&db, &bdir) > 0, "falls back to this computer's newest file");
        let empty = tmp.join("none");
        assert_eq!(last_backup(&db, &empty), 0);
        drop(db);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// CORE-07: reset and pre-downgrade copies no longer eat the 7 daily slots, and have their own limit.
    #[test]
    fn other_copies_do_not_crowd_out_daily_ones() {
        let tmp = tmp();
        let bdir = tmp.join("backups");
        for i in 0..8 {
            std::fs::write(bdir.join(format!("omnex-before-switch-20260101-00000{i}.db")), b"x").unwrap();
            std::fs::write(bdir.join(format!("omnex-2026010{}-000000.db", i + 1)), b"x").unwrap();
        }
        std::fs::write(bdir.join("before-5.8.3-20260101-000000.db"), b"x").unwrap();
        std::fs::write(bdir.join("notes.txt"), b"x").unwrap();
        prune(&bdir);
        let all = list(&bdir);
        assert_eq!(all.iter().filter(|b| b.kind == "daily").count(), KEEP);
        assert_eq!(all.iter().filter(|b| b.kind != "daily").count(), KEEP_OTHER);
        assert_eq!(all[0].name, "omnex-20260108-000000.db");
        assert!(!bdir.join("omnex-20260101-000000.db").exists());
        assert!(is_daily("omnex-20261205-123456.db"));
        assert!(!is_daily("omnex-before-switch-20261205-123456.db"));
        assert!(!is_daily("omnex-2026120-1234567.db"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// CORE-08: a scheduled restore swaps the backup in before the database opens and keeps the old one.
    #[test]
    fn restore_swaps_the_database_at_next_start() {
        let tmp = tmp();
        let data = tmp.clone();
        {
            let db = Db::open(&data).unwrap();
            db.setting_set("ui.theme", "light").unwrap();
            run_backup(&db, &data.join("backups")).unwrap();
            db.setting_set("ui.theme", "dark").unwrap();
        }
        let name = daily(&data.join("backups"))[0].file_name().unwrap().to_string_lossy().into_owned();
        assert!(schedule_restore(&data, "../omnex.db").is_err());
        assert!(schedule_restore(&data, "nope.db").is_err());
        schedule_restore(&data, &name).unwrap();
        assert_eq!(apply_pending_restore(&data).unwrap().as_deref(), Some(name.as_str()));
        assert!(!data.join(RESTORE_MARKER).exists());
        let db = Db::open(&data).unwrap();
        assert_eq!(db.setting_get("ui.theme").unwrap().as_deref(), Some("light"));
        assert!(list(&data.join("backups")).iter().any(|b| b.kind == "restore"));
        drop(db);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
