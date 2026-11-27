//! SQLite persistence: migrations, settings, projects, conversations, messages
//! and audit events. Lives in the Windows per-user app-data directory.
//!
//! Rules: foreign keys on, WAL journal, every multi-row write in a transaction,
//! schema version tracked with `PRAGMA user_version`.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{AppError, AppResult};

/// Ordered migrations. Index + 1 = schema version. Never edit a shipped entry;
/// append a new one instead.
const MIGRATIONS: &[&str] = &[
    // v1: Windows foundation (handbook section 16 data model, first slice).
    r#"
    CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE projects (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE conversations (
        id          TEXT PRIMARY KEY,
        project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model       TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_conversations_updated ON conversations(updated_at DESC);
    CREATE TABLE messages (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role            TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
        content         TEXT NOT NULL,
        status          TEXT NOT NULL CHECK (status IN ('complete','streaming','cancelled','error')),
        error           TEXT,
        provider_id     TEXT,
        model           TEXT,
        created_at      INTEGER NOT NULL
    );
    CREATE INDEX idx_messages_conversation ON messages(conversation_id, created_at);
    CREATE TABLE providers (
        id             TEXT PRIMARY KEY,
        credential_ref TEXT,
        endpoint       TEXT,
        enabled        INTEGER NOT NULL DEFAULT 1,
        updated_at     INTEGER NOT NULL
    );
    CREATE TABLE audit_events (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        kind       TEXT NOT NULL,
        detail     TEXT NOT NULL,
        created_at INTEGER NOT NULL
    );
    INSERT INTO projects (id, name, created_at, updated_at)
        VALUES ('default', 'General', strftime('%s','now')*1000, strftime('%s','now')*1000);
    "#,
];

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub provider_id: String,
    pub model: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub message_count: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub status: String,
    pub error: Option<String>,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub created_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub id: i64,
    pub kind: String,
    pub detail: String,
    pub created_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbInfo {
    pub path: String,
    pub schema_version: i64,
    pub latest_schema_version: i64,
    pub size_bytes: u64,
    pub conversations: i64,
    pub messages: i64,
}

pub struct Db {
    conn: Mutex<Connection>,
    path: PathBuf,
}

impl Db {
    pub fn open(dir: &Path) -> AppResult<Self> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join("omnex.db");
        let mut conn = Connection::open(&path)?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;",
        )?;
        migrate(&mut conn)?;
        Ok(Self { conn: Mutex::new(conn), path })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        migrate(&mut conn)?;
        Ok(Self { conn: Mutex::new(conn), path: PathBuf::from(":memory:") })
    }

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        // A panic while holding the lock poisons it; the data is still valid
        // SQLite state, so recover rather than crash every later command.
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn path(&self) -> &Path {
        &self.path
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

    pub fn setting_get(&self, key: &str) -> AppResult<Option<String>> {
        let c = self.conn();
        Ok(c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn setting_set(&self, key: &str, value: &str) -> AppResult<()> {
        validate_setting_key(key)?;
        if value.len() > 16 * 1024 {
            return Err(AppError::Invalid("Setting value is too large.".into()));
        }
        self.conn().execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, now_ms()],
        )?;
        Ok(())
    }

    // ---------- conversations ----------

    pub fn conversations(&self) -> AppResult<Vec<Conversation>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT c.id, c.project_id, c.title, c.provider_id, c.model, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id)
             FROM conversations c ORDER BY c.updated_at DESC",
        )?;
        let rows = st
            .query_map([], |r| {
                Ok(Conversation {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    title: r.get(2)?,
                    provider_id: r.get(3)?,
                    model: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                    message_count: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn conversation(&self, id: &str) -> AppResult<Conversation> {
        self.conversations()?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| AppError::NotFound("conversation".into()))
    }

    pub fn conversation_create(&self, provider_id: &str, model: &str) -> AppResult<Conversation> {
        let id = new_id();
        let now = now_ms();
        self.conn().execute(
            "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at)
             VALUES (?1, 'default', 'New conversation', ?2, ?3, ?4, ?4)",
            params![id, provider_id, model, now],
        )?;
        self.audit("conversation.create", &id)?;
        self.conversation(&id)
    }

    pub fn conversation_rename(&self, id: &str, title: &str) -> AppResult<()> {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 200 {
            return Err(AppError::Invalid("Title must be 1-200 characters.".into()));
        }
        let n = self.conn().execute(
            "UPDATE conversations SET title = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, title, now_ms()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        Ok(())
    }

    pub fn conversation_set_model(&self, id: &str, provider_id: &str, model: &str) -> AppResult<()> {
        self.conn().execute(
            "UPDATE conversations SET provider_id = ?2, model = ?3 WHERE id = ?1",
            params![id, provider_id, model],
        )?;
        Ok(())
    }

    /// Deletes a conversation and (via ON DELETE CASCADE) all its messages,
    /// in one transaction. Returns the number of messages removed.
    pub fn conversation_delete(&self, id: &str) -> AppResult<i64> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let count: i64 = tx.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1",
            [id],
            |r| r.get(0),
        )?;
        let n = tx.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete', ?1, ?2)",
            params![format!("{id} ({count} messages)"), now_ms()],
        )?;
        tx.commit()?;
        Ok(count)
    }

    pub fn conversations_delete_all(&self) -> AppResult<i64> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let n = tx.execute("DELETE FROM conversations", [])? as i64;
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete_all', ?1, ?2)",
            params![format!("{n} conversations"), now_ms()],
        )?;
        tx.commit()?;
        Ok(n)
    }

    // ---------- messages ----------

    pub fn messages(&self, conversation_id: &str) -> AppResult<Vec<Message>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, conversation_id, role, content, status, error, provider_id, model, created_at
             FROM messages WHERE conversation_id = ?1 ORDER BY created_at, rowid",
        )?;
        let rows = st
            .query_map([conversation_id], |r| {
                Ok(Message {
                    id: r.get(0)?,
                    conversation_id: r.get(1)?,
                    role: r.get(2)?,
                    content: r.get(3)?,
                    status: r.get(4)?,
                    error: r.get(5)?,
                    provider_id: r.get(6)?,
                    model: r.get(7)?,
                    created_at: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Inserts the user message and an empty streaming assistant message in
    /// one transaction. Titles a new conversation from its first prompt.
    pub fn begin_exchange(
        &self,
        conversation_id: &str,
        user_text: Option<&str>,
        provider_id: &str,
        model: &str,
    ) -> AppResult<(Option<Message>, Message)> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let exists: Option<String> = tx
            .query_row("SELECT title FROM conversations WHERE id = ?1", [conversation_id], |r| r.get(0))
            .optional()?;
        let title = exists.ok_or_else(|| AppError::NotFound("conversation".into()))?;
        let now = now_ms();
        let user = match user_text {
            Some(text) => {
                let m = Message {
                    id: new_id(),
                    conversation_id: conversation_id.into(),
                    role: "user".into(),
                    content: text.into(),
                    status: "complete".into(),
                    error: None,
                    provider_id: None,
                    model: None,
                    created_at: now,
                };
                tx.execute(
                    "INSERT INTO messages (id, conversation_id, role, content, status, created_at)
                     VALUES (?1, ?2, 'user', ?3, 'complete', ?4)",
                    params![m.id, m.conversation_id, m.content, m.created_at],
                )?;
                if title == "New conversation" {
                    let t: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
                    let t: String = t.chars().take(60).collect();
                    tx.execute("UPDATE conversations SET title = ?2 WHERE id = ?1", params![conversation_id, t])?;
                }
                Some(m)
            }
            None => None,
        };
        let assistant = Message {
            id: new_id(),
            conversation_id: conversation_id.into(),
            role: "assistant".into(),
            content: String::new(),
            status: "streaming".into(),
            error: None,
            provider_id: Some(provider_id.into()),
            model: Some(model.into()),
            created_at: now + 1,
        };
        tx.execute(
            "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at)
             VALUES (?1, ?2, 'assistant', '', 'streaming', ?3, ?4, ?5)",
            params![assistant.id, conversation_id, provider_id, model, assistant.created_at],
        )?;
        tx.execute(
            "UPDATE conversations SET updated_at = ?2, provider_id = ?3, model = ?4 WHERE id = ?1",
            params![conversation_id, now, provider_id, model],
        )?;
        tx.commit()?;
        Ok((user, assistant))
    }

    pub fn finish_message(&self, id: &str, content: &str, status: &str, error: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "UPDATE messages SET content = ?2, status = ?3, error = ?4 WHERE id = ?1",
            params![id, content, status, error],
        )?;
        Ok(())
    }

    /// For regenerate: removes the trailing assistant message, returns the last user prompt.
    pub fn pop_last_assistant(&self, conversation_id: &str) -> AppResult<String> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let last: Option<(String, String)> = tx
            .query_row(
                "SELECT id, role FROM messages WHERE conversation_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
                [conversation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((id, role)) = last
            && role == "assistant"
        {
            tx.execute("DELETE FROM messages WHERE id = ?1", [id])?;
        }
        let prompt: Option<String> = tx
            .query_row(
                "SELECT content FROM messages WHERE conversation_id = ?1 AND role = 'user' ORDER BY created_at DESC LIMIT 1",
                [conversation_id],
                |r| r.get(0),
            )
            .optional()?;
        tx.commit()?;
        prompt.ok_or_else(|| AppError::Invalid("Nothing to regenerate.".into()))
    }

    /// Any message left 'streaming' by a crash is marked cancelled at startup.
    pub fn recover_interrupted(&self) -> AppResult<usize> {
        Ok(self.conn().execute(
            "UPDATE messages SET status = 'cancelled', error = 'Interrupted (app closed)' WHERE status = 'streaming'",
            [],
        )?)
    }

    // ---------- providers (credential references only) ----------

    pub fn provider_set_credential_ref(&self, provider_id: &str, credential_ref: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO providers (id, credential_ref, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET credential_ref = excluded.credential_ref, updated_at = excluded.updated_at",
            params![provider_id, credential_ref, now_ms()],
        )?;
        Ok(())
    }

    // ---------- audit ----------

    pub fn audit(&self, kind: &str, detail: &str) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES (?1, ?2, ?3)",
            params![kind, crate::security::redact(detail), now_ms()],
        )?;
        Ok(())
    }

    pub fn audit_recent(&self, limit: i64) -> AppResult<Vec<AuditEvent>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, kind, detail, created_at FROM audit_events ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = st
            .query_map([limit.clamp(1, 1000)], |r| {
                Ok(AuditEvent { id: r.get(0)?, kind: r.get(1)?, detail: r.get(2)?, created_at: r.get(3)? })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    // ---------- diagnostics ----------

    pub fn info(&self) -> AppResult<DbInfo> {
        let c = self.conn();
        let schema_version: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        let conversations: i64 = c.query_row("SELECT COUNT(*) FROM conversations", [], |r| r.get(0))?;
        let messages: i64 = c.query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))?;
        let size_bytes = std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0);
        Ok(DbInfo {
            path: self.path.display().to_string(),
            schema_version,
            latest_schema_version: MIGRATIONS.len() as i64,
            size_bytes,
            conversations,
            messages,
        })
    }

    pub fn integrity_check(&self) -> AppResult<String> {
        Ok(self.conn().query_row("PRAGMA integrity_check", [], |r| r.get(0))?)
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_to_latest() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.info().unwrap().schema_version, MIGRATIONS.len() as i64);
    }

    #[test]
    fn delete_conversation_cascades_messages() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-fast").unwrap();
        let (_, a) = db.begin_exchange(&c.id, Some("hello world"), "mock", "mock-fast").unwrap();
        db.finish_message(&a.id, "hi", "complete", None).unwrap();
        assert_eq!(db.messages(&c.id).unwrap().len(), 2);
        assert_eq!(db.conversation(&c.id).unwrap().title, "hello world");
        assert_eq!(db.conversation_delete(&c.id).unwrap(), 2);
        assert!(db.messages(&c.id).unwrap().is_empty());
        assert!(db.conversation_delete(&c.id).is_err());
    }

    #[test]
    fn regenerate_pops_assistant() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-fast").unwrap();
        let (_, a) = db.begin_exchange(&c.id, Some("q"), "mock", "mock-fast").unwrap();
        db.finish_message(&a.id, "ans", "complete", None).unwrap();
        assert_eq!(db.pop_last_assistant(&c.id).unwrap(), "q");
        assert_eq!(db.messages(&c.id).unwrap().len(), 1);
    }

    #[test]
    fn interrupted_streams_recovered() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-fast").unwrap();
        db.begin_exchange(&c.id, Some("q"), "mock", "mock-fast").unwrap();
        assert_eq!(db.recover_interrupted().unwrap(), 1);
    }

    #[test]
    fn rejects_bad_setting_keys() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.setting_set("theme", "dark").is_ok());
        assert!(db.setting_set("bad key!", "x").is_err());
        assert_eq!(db.setting_get("theme").unwrap().as_deref(), Some("dark"));
    }
}
