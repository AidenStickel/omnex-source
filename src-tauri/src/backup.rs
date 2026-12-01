//! Automatic Backups (backlog 31). Once a day at startup (and on demand),
//! the database is copied with `VACUUM INTO` — a consistent snapshot even
//! while Omnex is running. The newest 7 copies are kept.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

pub const KEEP: usize = 7;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub size_bytes: u64,
    pub created_at: i64,
}

pub fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("backups");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

pub fn list(dir: &Path) -> Vec<BackupInfo> {
    let mut out: Vec<BackupInfo> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !(name.starts_with("omnex-") && name.ends_with(".db")) {
                return None;
            }
            let meta = e.metadata().ok()?;
            let created = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
            Some(BackupInfo { name, size_bytes: meta.len(), created_at: created })
        })
        .collect();
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

pub fn run_backup(db: &Db, dir: &Path) -> AppResult<BackupInfo> {
    let name = format!("omnex-{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S"));
    let dest = dir.join(&name);
    db.vacuum_into(&dest)?;
    db.setting_set("backup.last", &now_ms().to_string())?;
    db.audit("backup.create", &name)?;
    // Prune old copies.
    for old in list(dir).into_iter().skip(KEEP) {
        let _ = std::fs::remove_file(dir.join(old.name));
    }
    let size = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(BackupInfo { name, size_bytes: size, created_at: now_ms() })
}

/// Startup hook: back up if the last backup is older than a day.
pub fn auto(app: &AppHandle) {
    let db = app.state::<Db>();
    let last = db.setting_get("backup.last").ok().flatten().and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
    if now_ms() - last < DAY_MS {
        return;
    }
    if let Ok(d) = dir(app)
        && let Err(e) = run_backup(&db, &d)
    {
        let _ = db.audit("backup.error", &e.to_string());
    }
}

#[tauri::command]
pub fn backup_now(app: AppHandle) -> AppResult<BackupInfo> {
    let d = dir(&app)?;
    run_backup(&app.state::<Db>(), &d)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backs_up_and_prunes() {
        let tmp = std::env::temp_dir().join(format!("omnex-backup-test-{}", crate::storage::new_id()));
        std::fs::create_dir_all(&tmp).unwrap();
        let db = Db::open(&tmp.join("data")).unwrap();
        db.setting_set("ui.theme", "light").unwrap();
        let bdir = tmp.join("backups");
        std::fs::create_dir_all(&bdir).unwrap();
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
        drop(db);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
