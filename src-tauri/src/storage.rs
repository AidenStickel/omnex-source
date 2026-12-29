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
    // v2: Unified chat (release 4.1) — token usage, cost, attachments.
    r#"
    ALTER TABLE messages ADD COLUMN input_tokens INTEGER;
    ALTER TABLE messages ADD COLUMN output_tokens INTEGER;
    ALTER TABLE messages ADD COLUMN cost_usd REAL;
    CREATE TABLE attachments (
        id         TEXT PRIMARY KEY,
        message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        kind       TEXT NOT NULL CHECK (kind IN ('text','image')),
        mime       TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        path       TEXT NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX idx_attachments_message ON attachments(message_id);
    CREATE TABLE usage_events (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT,
        provider_id     TEXT NOT NULL,
        model           TEXT NOT NULL,
        kind            TEXT NOT NULL,
        input_tokens    INTEGER,
        output_tokens   INTEGER,
        cost_usd        REAL,
        priced          INTEGER NOT NULL,
        created_at      INTEGER NOT NULL
    );
    CREATE INDEX idx_usage_created ON usage_events(created_at);
    "#,
    // v3: Workspaces (release 4.2) — project profiles, memories, branching,
    // import de-duplication, snapshots and full-text search over messages.
    r#"
    ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT '';
    ALTER TABLE projects ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
    ALTER TABLE projects ADD COLUMN default_model TEXT;
    ALTER TABLE projects ADD COLUMN offline_only INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE projects ADD COLUMN docs_cloud_allowed INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE conversations ADD COLUMN parent_id TEXT;
    ALTER TABLE conversations ADD COLUMN branch_message_id TEXT;
    ALTER TABLE conversations ADD COLUMN source TEXT;
    CREATE INDEX idx_conversations_source ON conversations(source);
    CREATE TABLE memories (
        id         TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        kind       TEXT NOT NULL CHECK (kind IN ('decision','requirement','progress','note','fact')),
        content    TEXT NOT NULL,
        access     TEXT NOT NULL DEFAULT 'all' CHECK (access IN ('all','local','off')),
        source     TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE INDEX idx_memories_project ON memories(project_id);
    CREATE TABLE snapshots (
        id         TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        path       TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='rowid');
    INSERT INTO messages_fts(messages_fts) VALUES ('rebuild');
    CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
    END;
    CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
    END;
    CREATE TRIGGER messages_fts_au AFTER UPDATE OF content ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
        INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
    END;
    "#,
    // v4: Memory and knowledge (release 4.3) — conversation summaries and the
    // project knowledge base (documents, chunks, keyword index, embeddings).
    r#"
    ALTER TABLE conversations ADD COLUMN summary TEXT;
    ALTER TABLE conversations ADD COLUMN summary_message_count INTEGER;
    ALTER TABLE conversations ADD COLUMN summary_model TEXT;
    ALTER TABLE conversations ADD COLUMN summary_at INTEGER;
    CREATE TABLE documents (
        id          TEXT PRIMARY KEY,
        project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name        TEXT NOT NULL,
        source_path TEXT NOT NULL,
        size_bytes  INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        created_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_documents_project ON documents(project_id);
    CREATE TABLE doc_chunks (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        idx         INTEGER NOT NULL,
        content     TEXT NOT NULL,
        embedding   BLOB,
        embed_model TEXT
    );
    CREATE INDEX idx_doc_chunks_document ON doc_chunks(document_id);
    CREATE VIRTUAL TABLE doc_chunks_fts USING fts5(content, content='doc_chunks', content_rowid='id');
    CREATE TRIGGER doc_chunks_fts_ai AFTER INSERT ON doc_chunks BEGIN
        INSERT INTO doc_chunks_fts(rowid, content) VALUES (new.id, new.content);
    END;
    CREATE TRIGGER doc_chunks_fts_ad AFTER DELETE ON doc_chunks BEGIN
        INSERT INTO doc_chunks_fts(doc_chunks_fts, rowid, content) VALUES ('delete', old.id, old.content);
    END;
    "#,
    // v5: Automation core (release 4.4) — tasks and their attempts.
    r#"
    CREATE TABLE tasks (
        id                   TEXT PRIMARY KEY,
        project_id           TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        conversation_id      TEXT REFERENCES conversations(id) ON DELETE SET NULL,
        conversation_was_set INTEGER NOT NULL DEFAULT 0,
        title                TEXT NOT NULL,
        prompt               TEXT NOT NULL CHECK (length(trim(prompt)) > 0),
        provider_id          TEXT NOT NULL,
        model                TEXT NOT NULL,
        state                TEXT NOT NULL CHECK (state IN ('queued','ready','submitting','running','completed','waiting_limit',
                                                            'paused','blocked','failed','cancelled','unknown_submission')),
        priority             INTEGER NOT NULL DEFAULT 1,
        dry_run              INTEGER NOT NULL DEFAULT 1,
        allow_sensitive      INTEGER NOT NULL DEFAULT 0,
        idempotency_key      TEXT NOT NULL UNIQUE,
        max_attempts         INTEGER NOT NULL DEFAULT 3,
        attempts             INTEGER NOT NULL DEFAULT 0,
        max_continuations    INTEGER NOT NULL DEFAULT 2,
        continuations        INTEGER NOT NULL DEFAULT 0,
        verify_contains      TEXT,
        verify_regex         TEXT,
        verify_files         TEXT,
        next_prompt          TEXT,
        next_run_at          INTEGER NOT NULL DEFAULT 0,
        last_error           TEXT,
        status_note          TEXT,
        created_at           INTEGER NOT NULL,
        updated_at           INTEGER NOT NULL,
        completed_at         INTEGER
    );
    CREATE INDEX idx_tasks_due ON tasks(state, next_run_at);
    CREATE TABLE task_attempts (
        id            TEXT PRIMARY KEY,
        task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        attempt_no    INTEGER NOT NULL,
        kind          TEXT NOT NULL CHECK (kind IN ('submit','continue','retry','dry_run')),
        state         TEXT NOT NULL CHECK (state IN ('submitting','running','completed','partial','failed','unknown','dry_run','cancelled')),
        message_id    TEXT,
        stop_reason   TEXT,
        error         TEXT,
        input_tokens  INTEGER,
        output_tokens INTEGER,
        started_at    INTEGER NOT NULL,
        finished_at   INTEGER
    );
    CREATE INDEX idx_attempts_task ON task_attempts(task_id);
    "#,
    // v6: Command center (release 4.5) — queue order, dependencies, schedules,
    // recurrence, approval gates, checkpoints, templates, provider usage limits,
    // computer actions, CLI sessions and session sync.
    r#"
    ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN depends_on TEXT;
    ALTER TABLE tasks ADD COLUMN run_at INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN recurrence TEXT;
    ALTER TABLE tasks ADD COLUMN requires_approval INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN checkpoint_to_memory INTEGER NOT NULL DEFAULT 0;
    UPDATE tasks SET position = rowid;
    CREATE TABLE prompt_templates (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        body       TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE provider_limits (
        provider_id TEXT PRIMARY KEY,
        reset_at    INTEGER NOT NULL,
        exact       INTEGER NOT NULL,
        reason      TEXT NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE TABLE computer_actions (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
        message_id      TEXT,
        kind            TEXT NOT NULL,
        params          TEXT NOT NULL,
        state           TEXT NOT NULL CHECK (state IN ('pending','approved','denied','done','failed')),
        result          TEXT,
        created_at      INTEGER NOT NULL,
        decided_at      INTEGER
    );
    CREATE INDEX idx_actions_conversation ON computer_actions(conversation_id, created_at);
    ALTER TABLE conversations ADD COLUMN cli_session_id TEXT;
    ALTER TABLE conversations ADD COLUMN cli_session_turns INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE conversations ADD COLUMN actions_enabled INTEGER NOT NULL DEFAULT 0;
    "#,
    // v7: Accounts and cloud sync (release 4.6) — local change outbox, sync
    // state, global ids for integer-keyed tables, and the device that owns
    // each automation task (only that device ever sends it).
    r#"
    CREATE TABLE sync_outbox (
        tbl TEXT NOT NULL,
        key TEXT NOT NULL,
        op  TEXT NOT NULL CHECK (op IN ('u','d')),
        ts  INTEGER NOT NULL,
        PRIMARY KEY (tbl, key)
    );
    CREATE TABLE sync_state (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
    );
    ALTER TABLE audit_events ADD COLUMN gid TEXT;
    UPDATE audit_events SET gid = lower(hex(randomblob(16)));
    CREATE UNIQUE INDEX idx_audit_gid ON audit_events(gid);
    ALTER TABLE usage_events ADD COLUMN gid TEXT;
    UPDATE usage_events SET gid = lower(hex(randomblob(16)));
    CREATE UNIQUE INDEX idx_usage_gid ON usage_events(gid);
    ALTER TABLE doc_chunks ADD COLUMN gid TEXT;
    UPDATE doc_chunks SET gid = lower(hex(randomblob(16)));
    CREATE UNIQUE INDEX idx_doc_chunks_gid ON doc_chunks(gid);
    ALTER TABLE tasks ADD COLUMN device_id TEXT;
    "#,
    // v8: Notification center (release 4.7.0). Local to this computer (not synced).
    r#"
    CREATE TABLE notifications (
        id          TEXT PRIMARY KEY,
        kind        TEXT NOT NULL,
        title       TEXT NOT NULL,
        body        TEXT NOT NULL,
        provider_id TEXT,
        reset_at    INTEGER,
        created_at  INTEGER NOT NULL,
        read_at     INTEGER
    );
    CREATE INDEX idx_notifications_created ON notifications(created_at DESC);
    "#,
    // v9: Multi-AI (release 4.9) — persona library (F57) and per-model run
    // records for performance scoring (59, F54). Kept as its own entry at the
    // end so it applies after the v8 accounts/notifications migration.
    // IF NOT EXISTS keeps it safe whatever position it lands in.
    r#"
    CREATE TABLE IF NOT EXISTS personas (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        prompt     TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS model_runs (
        id            TEXT PRIMARY KEY,
        provider_id   TEXT NOT NULL,
        model         TEXT NOT NULL,
        mode          TEXT NOT NULL,
        latency_ms    INTEGER NOT NULL,
        input_tokens  INTEGER,
        output_tokens INTEGER,
        cost_usd      REAL,
        ok            INTEGER NOT NULL,
        error         TEXT,
        vote          INTEGER NOT NULL DEFAULT 0,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_model_runs_model ON model_runs(provider_id, model);
    "#,
    // v10: device-local GitHub skills and connection profiles (credentials stay in the OS vault).
    r#"
    CREATE TABLE github_skills (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, repo TEXT NOT NULL, path TEXT NOT NULL,
        sha TEXT NOT NULL, content TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
        local_only INTEGER NOT NULL DEFAULT 1, UNIQUE(repo,path)
    );
    CREATE TABLE connection_accounts (id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
    CREATE UNIQUE INDEX connection_one_active ON connection_accounts(provider) WHERE active=1;
    CREATE TABLE connection_limits (provider TEXT NOT NULL, account TEXT NOT NULL, reset_at INTEGER NOT NULL,
        exact INTEGER NOT NULL, reason TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(provider,account));
    "#,
    // v11: Usage and cost (release 4.9) — subscription tracker (synced) and
    // per-task cost caps (F53).
    r#"
    CREATE TABLE subscriptions (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        provider    TEXT NOT NULL DEFAULT '',
        monthly_usd REAL NOT NULL,
        renews_day  INTEGER,
        active      INTEGER NOT NULL DEFAULT 1,
        notes       TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    ALTER TABLE tasks ADD COLUMN cost_cap_usd REAL;
    "#,
    // v12: Omnex Mobile (release 5.2) — prompts queued on the phone. Synced;
    // the host computer turns each one into a task (mobile.rs).
    r#"
    CREATE TABLE phone_requests (
        id              TEXT PRIMARY KEY,
        title           TEXT NOT NULL DEFAULT '',
        prompt          TEXT NOT NULL,
        project_id      TEXT,
        conversation_id TEXT,
        provider_id     TEXT,
        model           TEXT,
        state           TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','accepted','rejected')),
        task_id         TEXT,
        reason          TEXT,
        handled_by      TEXT,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
    );
    CREATE INDEX idx_phone_requests_state ON phone_requests(state, created_at);
    "#,
    // v13: Omnex Mobile 2.0 (release 5.4) — relayed chats and PC controls from the phone.
    r#"
    ALTER TABLE phone_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'task';
    ALTER TABLE phone_requests ADD COLUMN payload TEXT;
    ALTER TABLE phone_requests ADD COLUMN result TEXT;
    "#,
    // v14: Documents (release 5.6) — rich-text or block documents with AI help (synced).
    r#"
    CREATE TABLE editor_docs (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        format      TEXT NOT NULL DEFAULT 'rich',
        content     TEXT NOT NULL DEFAULT '',
        project_id  TEXT NOT NULL DEFAULT 'default',
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_editor_docs_updated ON editor_docs(updated_at);
    "#,
    // 5.7 (N69): usage history. Raw readings (two hours), one-minute and one-hour roll-ups (see metrics.rs).
    r#"
    CREATE TABLE metric_raw (
        ts      INTEGER NOT NULL,
        ai      TEXT NOT NULL,
        account TEXT NOT NULL,
        metric  TEXT NOT NULL,
        value   REAL NOT NULL,
        source  TEXT NOT NULL
    );
    CREATE INDEX idx_metric_raw ON metric_raw(metric, ts);
    CREATE TABLE metric_min (
        bucket INTEGER NOT NULL, ai TEXT NOT NULL, account TEXT NOT NULL, metric TEXT NOT NULL,
        sum REAL NOT NULL, max REAL NOT NULL, last REAL NOT NULL, last_ts INTEGER NOT NULL, n INTEGER NOT NULL,
        PRIMARY KEY (bucket, ai, account, metric)
    );
    CREATE INDEX idx_metric_min ON metric_min(metric, bucket);
    CREATE TABLE metric_hour (
        bucket INTEGER NOT NULL, ai TEXT NOT NULL, account TEXT NOT NULL, metric TEXT NOT NULL,
        sum REAL NOT NULL, max REAL NOT NULL, last REAL NOT NULL, last_ts INTEGER NOT NULL, n INTEGER NOT NULL,
        PRIMARY KEY (bucket, ai, account, metric)
    );
    CREATE INDEX idx_metric_hour ON metric_hour(metric, bucket);
    CREATE TABLE metric_state (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    "#,
    // 5.8 (N56, N57, N55, N53): earlier answers kept as versions, temporary chats, About you off per chat,
    // and the thinking level per chat.
    r#"
    CREATE TABLE message_versions (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        anchor_id       TEXT NOT NULL,
        content         TEXT NOT NULL,
        provider_id     TEXT,
        model           TEXT,
        created_at      INTEGER NOT NULL
    );
    CREATE INDEX idx_message_versions ON message_versions(conversation_id, anchor_id);
    ALTER TABLE conversations ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE conversations ADD COLUMN about_off INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE conversations ADD COLUMN thinking TEXT NOT NULL DEFAULT '';
    "#,
    // 5.8.4 (N127): Notes on every device, with a checklist, pins and attached files (both synced).
    r#"
    CREATE TABLE notes (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL DEFAULT '',
        body        TEXT NOT NULL DEFAULT '',
        items       TEXT NOT NULL DEFAULT '[]',
        pinned      INTEGER NOT NULL DEFAULT 0,
        device      TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_notes_updated ON notes(updated_at);
    CREATE TABLE note_files (
        id          TEXT PRIMARY KEY,
        note_id     TEXT NOT NULL,
        name        TEXT NOT NULL,
        mime        TEXT NOT NULL DEFAULT '',
        size        INTEGER NOT NULL DEFAULT 0,
        path        TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL
    );
    CREATE INDEX idx_note_files_note ON note_files(note_id);
    -- 5.8.4: the AI's visible reasoning for an answer (shown folded above it).
    ALTER TABLE messages ADD COLUMN reasoning TEXT;
    -- 5.8.4 (N108): opt-in crash reports from your devices (no message content; synced so every device lists them).
    CREATE TABLE crash_reports (
        id          TEXT PRIMARY KEY,
        device      TEXT NOT NULL DEFAULT '',
        version     TEXT NOT NULL DEFAULT '',
        os          TEXT NOT NULL DEFAULT '',
        kind        TEXT NOT NULL DEFAULT 'app',
        message     TEXT NOT NULL DEFAULT '',
        location    TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL
    );
    "#,
    // 5.9 "Every AI, every account".
    r#"
    -- N90: which account answered, for soft budgets per account.
    ALTER TABLE usage_events ADD COLUMN account TEXT;
    -- N92 / N63: chat folders, tags (JSON list) and archive, on every device.
    ALTER TABLE conversations ADD COLUMN folder TEXT NOT NULL DEFAULT '';
    ALTER TABLE conversations ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
    "#,
    // 5.11 live sync (chatsync.rs): chats from claude.ai / ChatGPT and where each message came from.
    r#"
    ALTER TABLE conversations ADD COLUMN sync_url TEXT;
    ALTER TABLE conversations ADD COLUMN synced_at INTEGER;
    ALTER TABLE conversations ADD COLUMN sync_title TEXT;
    ALTER TABLE messages ADD COLUMN origin TEXT;
    ALTER TABLE messages ADD COLUMN external_id TEXT;
    CREATE INDEX idx_messages_external ON messages(conversation_id, external_id) WHERE external_id IS NOT NULL;
    -- A synced chat you delete stays deleted on this computer (Settings → Live sync can forget the list).
    CREATE TABLE chat_sync_ignored (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TRIGGER chatsync_forget AFTER DELETE ON conversations WHEN OLD.source LIKE 'web:%' BEGIN
        INSERT OR REPLACE INTO chat_sync_ignored (key, at) VALUES (OLD.source, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
    END;
    "#,
];

/// The schema version this build writes (one per migration).
pub fn schema_latest() -> i64 {
    MIGRATIONS.len() as i64
}

/// 5.7 (N123): how to take a copy of the database back one schema version, for running an older Omnex
/// on a copy of today's data. Only migrations that purely add tables can be undone here; older ones
/// fall back to the newest compatible backup. Key: the schema version being undone.
pub const UNDO: &[(i64, &str)] = &[(19, "DROP TRIGGER IF EXISTS chatsync_forget; DROP TABLE IF EXISTS chat_sync_ignored; DROP INDEX IF EXISTS idx_messages_external; ALTER TABLE messages DROP COLUMN external_id; ALTER TABLE messages DROP COLUMN origin; ALTER TABLE conversations DROP COLUMN sync_title; ALTER TABLE conversations DROP COLUMN synced_at; ALTER TABLE conversations DROP COLUMN sync_url;"), (18,"ALTER TABLE usage_events DROP COLUMN account; ALTER TABLE conversations DROP COLUMN folder; ALTER TABLE conversations DROP COLUMN tags; ALTER TABLE conversations DROP COLUMN archived;"), (17, "DROP TRIGGER IF EXISTS sync_messages_ai; DROP TRIGGER IF EXISTS sync_messages_au; DROP TRIGGER IF EXISTS sync_messages_ad; ALTER TABLE messages DROP COLUMN reasoning; DROP TRIGGER IF EXISTS sync_notes_ai; DROP TRIGGER IF EXISTS sync_notes_au; DROP TRIGGER IF EXISTS sync_notes_ad; DROP TRIGGER IF EXISTS sync_note_files_ai; DROP TRIGGER IF EXISTS sync_note_files_au; DROP TRIGGER IF EXISTS sync_note_files_ad; DROP TRIGGER IF EXISTS sync_crash_reports_ai; DROP TRIGGER IF EXISTS sync_crash_reports_au; DROP TRIGGER IF EXISTS sync_crash_reports_ad; DROP TABLE IF EXISTS crash_reports; DROP TABLE IF EXISTS note_files; DROP TABLE IF EXISTS notes;"), (16, "DROP TRIGGER IF EXISTS sync_conversations_ai; DROP TRIGGER IF EXISTS sync_conversations_au; DROP TRIGGER IF EXISTS sync_conversations_ad; DROP TRIGGER IF EXISTS sync_messages_ai; DROP TRIGGER IF EXISTS sync_messages_au; DROP TRIGGER IF EXISTS sync_messages_ad; DROP TRIGGER IF EXISTS sync_attachments_ai; DROP TRIGGER IF EXISTS sync_attachments_au; DROP TRIGGER IF EXISTS sync_attachments_ad; DROP TABLE IF EXISTS message_versions; DELETE FROM conversations WHERE temporary = 1; ALTER TABLE conversations DROP COLUMN temporary; ALTER TABLE conversations DROP COLUMN about_off; ALTER TABLE conversations DROP COLUMN thinking;"), (15, "DROP TABLE IF EXISTS metric_raw; DROP TABLE IF EXISTS metric_min; DROP TABLE IF EXISTS metric_hour; DROP TABLE IF EXISTS metric_state;")];

/// File that tells the next start to begin with an empty database.
pub const RESET_MARKER: &str = "reset-on-start";

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub struct Db {
    conn: Mutex<Connection>,
    path: PathBuf,
}

mod conversations;
mod db;
mod edits;
mod messages;
mod records;
mod types;

pub use self::types::*;
use self::db::*;

#[cfg(test)]
mod tests;
