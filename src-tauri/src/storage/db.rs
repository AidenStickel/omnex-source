//! Opening the database, migrations and settings.

use super::*;

impl Db {
    pub fn open(dir: &Path) -> AppResult<Self> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join("omnex.db");
        // 4.7.0 "Start fresh": keep the old database as a backup, begin empty.
        let marker = dir.join(RESET_MARKER);
        if marker.exists() {
            let backups = dir.join("backups");
            std::fs::create_dir_all(&backups)?;
            let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
            for ext in ["", "-wal", "-shm"] {
                let f = dir.join(format!("omnex.db{ext}"));
                if f.exists() {
                    std::fs::rename(&f, backups.join(format!("omnex-before-switch-{stamp}.db{ext}")))?;
                }
            }
            std::fs::remove_file(&marker)?;
        }
        let mut conn = Connection::open(&path)?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
        )?;
        migrate(&mut conn)?;
        crate::sync::prepare(&conn)?;
        Ok(Self { conn: Mutex::new(conn), path })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        migrate(&mut conn)?;
        crate::sync::prepare(&conn)?;
        Ok(Self { conn: Mutex::new(conn), path: PathBuf::from(":memory:") })
    }

    pub(super) fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        // A panic while holding the lock poisons it; the data is still valid
        // SQLite state, so recover rather than crash every later command.
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Runs `f` with the connection locked (used by feature modules).
    pub fn with_conn<T>(&self, f: impl FnOnce(&mut Connection) -> AppResult<T>) -> AppResult<T> {
        let mut c = self.conn();
        f(&mut c)
    }

    /// Consistent copy of the whole database (works while Omnex is running).
    pub fn vacuum_into(&self, dest: &Path) -> AppResult<()> {
        if dest.exists() {
            return Err(AppError::Invalid("Backup file already exists.".into()));
        }
        // 5.12 (CORE-09): copy through a second, read-only connection (WAL lets it read while the app writes),
        // so a long copy no longer holds the one database lock every command waits on.
        if self.path.is_file() {
            let c = Connection::open_with_flags(&self.path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            c.busy_timeout(std::time::Duration::from_secs(5))?;
            c.execute("VACUUM INTO ?1", [dest.display().to_string()])?;
            return Ok(());
        }
        self.conn().execute("VACUUM INTO ?1", [dest.display().to_string()])?;
        Ok(())
    }

    // ---------- settings ----------

    pub fn settings_all(&self) -> AppResult<Vec<(String, String)>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT key, value FROM settings ORDER BY key")?;
        let rows = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn setting_delete(&self, key: &str) -> AppResult<()> {
        self.conn().execute("DELETE FROM settings WHERE key = ?1", [key])?;
        Ok(())
    }

    pub fn setting_get(&self, key: &str) -> AppResult<Option<String>> {
        let c = self.conn();
        Ok(c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn setting_set(&self, key: &str, value: &str) -> AppResult<()> {
        validate_setting_key(key)?;
        // 5.6: phone snapshots (mobile.stats, mobile.pcStatus, mobile.models) and
        // autopilot plans are bigger than ordinary settings.
        // 5.12 (CORE-11): the OpenRouter price list (pricing.*) and Drive link lists (gdrive.links.*) too.
        // Overhaul: approved voice commands (device.voice.learned) hold every command and its app path.
        let big = ["mobile.", "autopilot.", "workflow.", "pricing.", "gdrive.links.", "device.voice.learned"];
        let cap = if big.iter().any(|p| key.starts_with(p)) { 512 * 1024 } else { 16 * 1024 };
        if value.len() > cap {
            return Err(AppError::Invalid("Setting value is too large.".into()));
        }
        self.conn().execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, now_ms()],
        )?;
        Ok(())
    }

}

pub(super) fn attachment_paths<P: rusqlite::Params>(c: &Connection, filter: &str, p: P) -> AppResult<Vec<String>> {
    let sql = format!("SELECT a.path FROM attachments a JOIN messages m ON m.id = a.message_id {filter}");
    let mut st = c.prepare(&sql)?;
    let rows = st.query_map(p, |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
    Ok(rows)
}

fn validate_setting_key(key: &str) -> AppResult<()> {
    let ok = !key.is_empty()
        && key.len() <= 64
        && key.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-');
    if ok { Ok(()) } else { Err(AppError::Invalid("Invalid setting key.".into())) }
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let latest = MIGRATIONS.len() as i64;
    if current > latest {
        return Err(AppError::Invalid(format!(
            "Database schema v{current} is newer than this app (v{latest}). Update Omnex."
        )));
    }
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (i + 1) as i64)?;
        tx.commit()?;
    }
    Ok(())
}

/// 5.8 (N56): copies an assistant message into message_versions, anchored to the user message before it.
pub(super) fn keep_version(tx: &rusqlite::Transaction<'_>, conversation_id: &str, assistant_id: &str) -> AppResult<()> {
    type Row = (String, Option<String>, Option<String>, i64, i64);
    let row: Option<Row> = tx
        .query_row("SELECT content, provider_id, model, created_at, rowid FROM messages WHERE id = ?1", [assistant_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
        .optional()?;
    let Some((content, provider, model, created, rowid)) = row else { return Ok(()) };
    if content.trim().is_empty() {
        return Ok(());
    }
    let anchor: Option<String> = tx
        .query_row(
            "SELECT id FROM messages WHERE conversation_id = ?1 AND role = 'user' AND (created_at < ?2 OR (created_at = ?2 AND rowid < ?3)) ORDER BY created_at DESC, rowid DESC LIMIT 1",
            params![conversation_id, created, rowid],
            |r| r.get(0),
        )
        .optional()?;
    let Some(anchor) = anchor else { return Ok(()) };
    tx.execute(
        "INSERT INTO message_versions (id, conversation_id, anchor_id, content, provider_id, model, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![uuid::Uuid::new_v4().to_string(), conversation_id, anchor, content, provider, model, now_ms()],
    )?;
    Ok(())
}
