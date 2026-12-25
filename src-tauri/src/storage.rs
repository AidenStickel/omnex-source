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
    pub parent_id: Option<String>,
    pub actions_enabled: bool,
    pub cli_session_id: Option<String>,
    /// 5.8 (N57): never kept after you leave it, never synced or remembered.
    pub temporary: bool,
    /// 5.8 (N53): About you is not sent in this chat.
    pub about_off: bool,
    /// 5.8 (N55): "", "off", "low", "medium" or "high" ("" = the model's default).
    pub thinking: String,
    /// 5.9 (N92): folder name ("" = none), tags and archive.
    pub folder: String,
    pub tags: Vec<String>,
    pub archived: bool,
    /// 5.11: where a synced chat comes from ("web:claude:<id>", "web:chatgpt:<id>", "claude-code:<id>", "codex:<id>").
    pub source: Option<String>,
    /// 5.11: the original chat's address, and when live sync last changed it.
    pub sync_url: Option<String>,
    pub synced_at: Option<i64>,
}

/// 5.8 (N56): an earlier answer to the same message, kept when you retry or edit.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MessageVersion {
    pub id: String,
    /// The user message this answered.
    pub anchor_id: String,
    pub content: String,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub created_at: i64,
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
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    pub cost_usd: Option<f64>,
    pub attachments: Vec<crate::attachments::AttachmentInfo>,
    /// 5.8.4: what the AI thought before answering, when the model shares it.
    pub reasoning: Option<String>,
    /// 5.11: where the message was written ("claude", "chatgpt", "claude-code", "codex"; None = in Omnex).
    pub origin: Option<String>,
}

impl Message {
    fn blank(conversation_id: &str, role: &str, content: &str, status: &str, created_at: i64) -> Self {
        Message {
            id: new_id(),
            conversation_id: conversation_id.into(),
            role: role.into(),
            content: content.into(),
            status: status.into(),
            error: None,
            provider_id: None,
            model: None,
            created_at,
            input_tokens: None,
            output_tokens: None,
            cost_usd: None,
            attachments: vec![],
            reasoning: None,
            origin: None,
        }
    }
}

/// Rows written when a chat exchange starts.
pub struct Exchange {
    /// Model-switch notice and/or the user message, in order.
    pub before: Vec<Message>,
    pub assistant: Message,
}

/// Attachment row with its storage path (backend only).
pub struct AttachmentRow {
    pub info: crate::attachments::AttachmentInfo,
    pub path: String,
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

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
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

    // ---------- conversations ----------

    pub fn conversations(&self) -> AppResult<Vec<Conversation>> {
        self.conversation_rows("", [])
    }

    /// 5.12 (CORE-31): `filter` is a WHERE clause over `conversations c` ("" = every chat).
    fn conversation_rows<P: rusqlite::Params>(&self, filter: &str, p: P) -> AppResult<Vec<Conversation>> {
        let c = self.conn();
        let mut st = c.prepare(&format!(
            "SELECT c.id, c.project_id, c.title, c.provider_id, c.model, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role != 'system'),
                    c.parent_id, c.actions_enabled, c.cli_session_id, c.temporary, c.about_off, c.thinking,
                    c.folder, c.tags, c.archived, c.source, c.sync_url, c.synced_at
             FROM conversations c {filter} ORDER BY c.updated_at DESC"
        ))?;
        let rows = st
            .query_map(p, |r| {
                Ok(Conversation {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    title: r.get(2)?,
                    provider_id: r.get(3)?,
                    model: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                    message_count: r.get(7)?,
                    parent_id: r.get(8)?,
                    actions_enabled: r.get::<_, i64>(9)? != 0,
                    cli_session_id: r.get(10)?,
                    temporary: r.get::<_, i64>(11)? != 0,
                    about_off: r.get::<_, i64>(12)? != 0,
                    thinking: r.get(13)?,
                    folder: r.get(14)?,
                    tags: serde_json::from_str(&r.get::<_, String>(15)?).unwrap_or_default(),
                    archived: r.get::<_, i64>(16)? != 0,
                    source: r.get(17)?,
                    sync_url: r.get(18)?,
                    synced_at: r.get(19)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// 5.12 (CORE-31): one row by id, instead of loading and counting every chat.
    pub fn conversation(&self, id: &str) -> AppResult<Conversation> {
        self.conversation_rows("WHERE c.id = ?1", [id])?
            .into_iter()
            .next()
            .ok_or_else(|| AppError::NotFound("conversation".into()))
    }

    #[cfg(test)]
    pub fn conversation_create(&self, provider_id: &str, model: &str) -> AppResult<Conversation> {
        self.conversation_create_in("default", provider_id, model)
    }

    pub fn conversation_create_in(&self, project_id: &str, provider_id: &str, model: &str) -> AppResult<Conversation> {
        self.conversation_create_opts(project_id, provider_id, model, false)
    }

    /// 5.8 (N57): `temporary` chats are created with the flag set, so the sync triggers never queue them.
    pub fn conversation_create_opts(&self, project_id: &str, provider_id: &str, model: &str, temporary: bool) -> AppResult<Conversation> {
        let id = new_id();
        let now = now_ms();
        let n = self.conn().execute(
            "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, temporary)
             SELECT ?1, p.id, ?6, ?2, ?3, ?4, ?4, ?7 FROM projects p WHERE p.id = ?5",
            params![id, provider_id, model, now, project_id, if temporary { "Temporary chat" } else { "New conversation" }, temporary as i64],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("project".into()));
        }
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

    /// Deletes a conversation and (via ON DELETE CASCADE) all its messages and
    /// attachment rows, in one transaction. Returns (messages removed, attachment
    /// file paths) so the caller can delete the files after the commit.
    pub fn conversation_delete(&self, id: &str) -> AppResult<(i64, Vec<String>)> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM messages WHERE conversation_id = ?1", [id], |r| r.get(0))?;
        let paths = attachment_paths(&tx, "WHERE m.conversation_id = ?1", [id])?;
        let n = tx.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete', ?1, ?2)",
            params![format!("{id} ({count} messages)"), now_ms()],
        )?;
        tx.commit()?;
        Ok((count, paths))
    }

    pub fn conversations_delete_all(&self) -> AppResult<(i64, Vec<String>)> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let paths = attachment_paths(&tx, "", [])?;
        let n = tx.execute("DELETE FROM conversations", [])? as i64;
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete_all', ?1, ?2)",
            params![format!("{n} conversations"), now_ms()],
        )?;
        tx.commit()?;
        Ok((n, paths))
    }

    // ---------- messages ----------

    /// 5.8.4: keeps the reasoning shown while the answer streamed.
    pub fn message_set_reasoning(&self, id: &str, reasoning: &str) -> AppResult<()> {
        let text: String = reasoning.chars().take(100_000).collect();
        self.conn().execute("UPDATE messages SET reasoning = ?2 WHERE id = ?1", rusqlite::params![id, text])?;
        Ok(())
    }

    pub fn messages(&self, conversation_id: &str) -> AppResult<Vec<Message>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, conversation_id, role, content, status, error, provider_id, model, created_at,
                    input_tokens, output_tokens, cost_usd, reasoning, origin
             FROM messages WHERE conversation_id = ?1 ORDER BY created_at, rowid",
        )?;
        let mut rows = st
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
                    input_tokens: r.get(9)?,
                    output_tokens: r.get(10)?,
                    cost_usd: r.get(11)?,
                    attachments: vec![],
                    reasoning: r.get(12)?,
                    origin: r.get(13)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut st = c.prepare(
            "SELECT a.id, a.name, a.kind, a.mime, a.size_bytes, a.message_id FROM attachments a
             JOIN messages m ON m.id = a.message_id WHERE m.conversation_id = ?1 ORDER BY a.created_at",
        )?;
        let atts = st
            .query_map([conversation_id], |r| {
                Ok((
                    r.get::<_, String>(5)?,
                    crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (mid, a) in atts {
            if let Some(m) = rows.iter_mut().find(|m| m.id == mid) {
                m.attachments.push(a);
            }
        }
        Ok(rows)
    }

    /// Starts an exchange in one transaction: optional model-switch notice,
    /// the user message (linking pending attachments), and an empty streaming
    /// assistant message. Titles a new conversation from its first prompt.
    pub fn begin_exchange(
        &self,
        conversation_id: &str,
        user_text: Option<&str>,
        attachment_ids: &[String],
        provider_id: &str,
        model: &str,
    ) -> AppResult<Exchange> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let row: Option<(String, String, String)> = tx
            .query_row("SELECT title, provider_id, model FROM conversations WHERE id = ?1", [conversation_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?;
        let (title, prev_provider, prev_model) = row.ok_or_else(|| AppError::NotFound("conversation".into()))?;
        // 5.12.1: new messages always sort after the ones already in the chat, even when two exchanges
        // start in the same millisecond (fast Macs) or the clock steps back.
        let last: i64 = tx.query_row("SELECT COALESCE(MAX(created_at), 0) FROM messages WHERE conversation_id = ?1", [conversation_id], |r| r.get(0))?;
        let now = now_ms().max(last + 1);
        let mut before = Vec::new();

        // Instant Model Switching (42): visible divider when the model changes mid-conversation.
        let prior: i64 = tx.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND role IN ('user','assistant')",
            [conversation_id],
            |r| r.get(0),
        )?;
        if prior > 0 && (prev_provider != provider_id || prev_model != model) {
            let mut m = Message::blank(
                conversation_id,
                "system",
                &format!("Switched from {prev_model} to {model}. {prior} earlier messages are carried over as context."),
                "complete",
                now,
            );
            m.provider_id = Some(provider_id.into());
            m.model = Some(model.into());
            tx.execute(
                "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at)
                 VALUES (?1, ?2, 'system', ?3, 'complete', ?4, ?5, ?6)",
                params![m.id, conversation_id, m.content, provider_id, model, now],
            )?;
            before.push(m);
        }

        if let Some(text) = user_text {
            let mut m = Message::blank(conversation_id, "user", text, "complete", now + 1);
            tx.execute(
                "INSERT INTO messages (id, conversation_id, role, content, status, created_at)
                 VALUES (?1, ?2, 'user', ?3, 'complete', ?4)",
                params![m.id, conversation_id, text, m.created_at],
            )?;
            for aid in attachment_ids {
                let n = tx.execute("UPDATE attachments SET message_id = ?2 WHERE id = ?1 AND message_id IS NULL", params![aid, m.id])?;
                if n == 0 {
                    return Err(AppError::Invalid("Attachment not found or already sent.".into()));
                }
                let info = tx.query_row(
                    "SELECT id, name, kind, mime, size_bytes FROM attachments WHERE id = ?1",
                    [aid],
                    |r| Ok(crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? }),
                )?;
                m.attachments.push(info);
            }
            if title == "New conversation" {
                let t: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
                let t: String = t.chars().take(60).collect();
                let t = if t.is_empty() { "Attachment".to_string() } else { t };
                tx.execute("UPDATE conversations SET title = ?2 WHERE id = ?1", params![conversation_id, t])?;
            }
            before.push(m);
        }

        let mut assistant = Message::blank(conversation_id, "assistant", "", "streaming", now + 2);
        assistant.provider_id = Some(provider_id.into());
        assistant.model = Some(model.into());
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
        Ok(Exchange { before, assistant })
    }

    pub fn finish_message(&self, id: &str, content: &str, status: &str, error: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "UPDATE messages SET content = ?2, status = ?3, error = ?4 WHERE id = ?1",
            params![id, content, status, error],
        )?;
        Ok(())
    }

    /// 5.12 (CHAT-12): saves the text of an answer that is still streaming (it stays 'streaming').
    pub fn message_set_partial(&self, id: &str, content: &str) -> AppResult<()> {
        self.conn().execute("UPDATE messages SET content = ?2 WHERE id = ?1 AND status = 'streaming'", params![id, content])?;
        Ok(())
    }

    /// Stores provider-reported usage on the message and in usage_events.
    #[allow(clippy::too_many_arguments)]
    pub fn record_usage(
        &self,
        message_id: &str,
        conversation_id: &str,
        provider_id: &str,
        model: &str,
        kind: &str,
        input_tokens: Option<u64>,
        output_tokens: Option<u64>,
        cost_usd: Option<f64>,
        account: Option<&str>,
    ) -> AppResult<()> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE messages SET input_tokens = ?2, output_tokens = ?3, cost_usd = ?4 WHERE id = ?1",
            params![message_id, input_tokens.map(|x| x as i64), output_tokens.map(|x| x as i64), cost_usd],
        )?;
        tx.execute(
            "INSERT INTO usage_events (conversation_id, provider_id, model, kind, input_tokens, output_tokens, cost_usd, priced, created_at, account)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                conversation_id,
                provider_id,
                model,
                kind,
                input_tokens.map(|x| x as i64),
                output_tokens.map(|x| x as i64),
                cost_usd,
                cost_usd.is_some() as i64,
                now_ms(),
                account
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Cloud spend since `since_ms`: (USD, number of cloud requests without a price).
    pub fn month_spend(&self, since_ms: i64) -> AppResult<(f64, i64)> {
        Ok(self.conn().query_row(
            "SELECT COALESCE(SUM(cost_usd), 0), COALESCE(SUM(CASE WHEN priced = 0 AND kind = 'cloud' THEN 1 ELSE 0 END), 0)
             FROM usage_events WHERE created_at >= ?1",
            [since_ms],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    /// Usage totals grouped by provider and model since `since_ms`.
    pub fn usage_by_model(&self, since_ms: i64) -> AppResult<Vec<UsageRow>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT provider_id, model, kind, COUNT(*), COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(cost_usd),0)
             FROM usage_events WHERE created_at >= ?1 GROUP BY provider_id, model, kind ORDER BY 7 DESC, 4 DESC",
        )?;
        let rows = st
            .query_map([since_ms], |r| {
                Ok(UsageRow {
                    provider_id: r.get(0)?,
                    model: r.get(1)?,
                    kind: r.get(2)?,
                    requests: r.get(3)?,
                    input_tokens: r.get(4)?,
                    output_tokens: r.get(5)?,
                    cost_usd: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// For regenerate: removes the trailing assistant message and returns the
    /// last user message (whose attachments stay linked for context).
    pub fn pop_last_assistant(&self, conversation_id: &str) -> AppResult<String> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let last: Option<(String, String)> = tx
            .query_row(
                "SELECT id, role FROM messages WHERE conversation_id = ?1 AND role != 'system' ORDER BY created_at DESC, rowid DESC LIMIT 1",
                [conversation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((id, role)) = last
            && role == "assistant"
        {
            keep_version(&tx, conversation_id, &id)?;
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

    // ---------- 5.8: versions, edits, per-chat options ----------

    /// Earlier answers in a conversation, oldest first.
    pub fn message_versions(&self, conversation_id: &str) -> AppResult<Vec<MessageVersion>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT id, anchor_id, content, provider_id, model, created_at FROM message_versions WHERE conversation_id = ?1 ORDER BY created_at, rowid")?;
        let rows = st
            .query_map([conversation_id], |r| Ok(MessageVersion { id: r.get(0)?, anchor_id: r.get(1)?, content: r.get(2)?, provider_id: r.get(3)?, model: r.get(4)?, created_at: r.get(5)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Edits one of your messages: its old answer is kept as a version, everything after it is removed,
    /// and the text is replaced. The caller then asks for a new answer (regenerate).
    /// 5.12 (CHAT-01): when more than the one answer right after it would be removed, the edit is refused
    /// with `EDIT_REMOVES_LATER: <n>` unless `confirmed_removed` is that count (the person agreed).
    pub fn message_edit(&self, conversation_id: &str, message_id: &str, content: &str, confirmed_removed: Option<i64>) -> AppResult<()> {
        let content = content.trim();
        if content.is_empty() {
            return Err(AppError::Invalid("The message can't be empty.".into()));
        }
        let mut c = self.conn();
        let tx = c.transaction()?;
        let (role, created, rowid): (String, i64, i64) = tx
            .query_row("SELECT role, created_at, rowid FROM messages WHERE id = ?1 AND conversation_id = ?2", [message_id, conversation_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?
            .ok_or_else(|| AppError::Invalid("That message is gone.".into()))?;
        if role != "user" {
            return Err(AppError::Invalid("Only your own messages can be edited.".into()));
        }
        let next: Option<(String, String)> = tx
            .query_row(
                "SELECT id, role FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) AND role != 'system' ORDER BY created_at, rowid LIMIT 1",
                params![conversation_id, created, rowid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let later: i64 = tx.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) AND role != 'system'",
            params![conversation_id, created, rowid],
            |r| r.get(0),
        )?;
        let kept_as_version = matches!(&next, Some((_, r)) if r == "assistant") as i64;
        if later > kept_as_version && confirmed_removed != Some(later) {
            return Err(AppError::Invalid(format!("EDIT_REMOVES_LATER: {later}")));
        }
        if let Some((id, role)) = next
            && role == "assistant"
        {
            keep_version(&tx, conversation_id, &id)?;
        }
        // 5.12 (CORE-10): files attached to the removed messages go with them.
        let paths = attachment_paths(&tx, "WHERE m.conversation_id = ?1 AND (m.created_at > ?2 OR (m.created_at = ?2 AND m.rowid > ?3))", params![conversation_id, created, rowid])?;
        tx.execute("DELETE FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3))", params![conversation_id, created, rowid])?;
        tx.execute("UPDATE messages SET content = ?1 WHERE id = ?2", params![content, message_id])?;
        tx.execute("UPDATE conversations SET updated_at = ?1 WHERE id = ?2", params![now_ms(), conversation_id])?;
        tx.commit()?;
        drop(c);
        crate::attachments::remove_files(&paths);
        Ok(())
    }

    /// Makes an earlier answer the current one again (the current one becomes that version).
    pub fn version_restore(&self, conversation_id: &str, version_id: &str) -> AppResult<()> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let (anchor, content, provider, model): (String, String, Option<String>, Option<String>) = tx
            .query_row("SELECT anchor_id, content, provider_id, model FROM message_versions WHERE id = ?1 AND conversation_id = ?2", [version_id, conversation_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .optional()?
            .ok_or_else(|| AppError::Invalid("That version is gone.".into()))?;
        let (created, rowid): (i64, i64) = tx.query_row("SELECT created_at, rowid FROM messages WHERE id = ?1", [&anchor], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let current: Option<(String, String, Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT id, content, provider_id, model FROM messages WHERE conversation_id = ?1 AND role = 'assistant' AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) ORDER BY created_at, rowid LIMIT 1",
                params![conversation_id, created, rowid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((cur_id, cur_content, cur_provider, cur_model)) = current else {
            return Err(AppError::Invalid("There's no answer to swap with.".into()));
        };
        tx.execute("UPDATE message_versions SET content = ?1, provider_id = ?2, model = ?3 WHERE id = ?4", params![cur_content, cur_provider, cur_model, version_id])?;
        tx.execute("UPDATE messages SET content = ?1, provider_id = ?2, model = ?3, status = 'complete', error = NULL WHERE id = ?4", params![content, provider, model, cur_id])?;
        tx.commit()?;
        Ok(())
    }

    /// Per-chat options (5.8): temporary, About you off, thinking level.
    pub fn conversation_options(&self, id: &str, temporary: Option<bool>, about_off: Option<bool>, thinking: Option<&str>) -> AppResult<()> {
        let c = self.conn();
        if let Some(v) = temporary {
            c.execute("UPDATE conversations SET temporary = ?1 WHERE id = ?2", params![v as i64, id])?;
        }
        if let Some(v) = about_off {
            c.execute("UPDATE conversations SET about_off = ?1 WHERE id = ?2", params![v as i64, id])?;
        }
        if let Some(v) = thinking {
            if !["", "off", "low", "medium", "high"].contains(&v) {
                return Err(AppError::Invalid("Unknown thinking level.".into()));
            }
            c.execute("UPDATE conversations SET thinking = ?1 WHERE id = ?2", params![v, id])?;
        }
        Ok(())
    }

    /// (temporary, about_off, thinking) for one chat; defaults for unknown or empty ids.
    pub fn conversation_flags(&self, id: &str) -> AppResult<(bool, bool, String)> {
        if id.is_empty() {
            return Ok((false, false, String::new()));
        }
        Ok(self
            .conn()
            .query_row("SELECT temporary, about_off, thinking FROM conversations WHERE id = ?1", [id], |r| Ok((r.get::<_, i64>(0)? != 0, r.get::<_, i64>(1)? != 0, r.get::<_, String>(2)?)))
            .optional()?
            .unwrap_or((false, false, String::new())))
    }

    /// Temporary chats are removed when Omnex starts and when you leave them.
    /// 5.12 (CORE-10): their attachment files are deleted too ("never kept" includes pasted pictures).
    pub fn purge_temporary(&self, keep: Option<&str>) -> AppResult<usize> {
        let (n, paths) = {
            let mut c = self.conn();
            let tx = c.transaction()?;
            let keep = keep.unwrap_or("");
            let paths = attachment_paths(&tx, "JOIN conversations tc ON tc.id = m.conversation_id WHERE tc.temporary = 1 AND tc.id != ?1", [keep])?;
            let n = tx.execute("DELETE FROM conversations WHERE temporary = 1 AND id != ?1", [keep])?;
            tx.commit()?;
            (n, paths)
        };
        crate::attachments::remove_files(&paths);
        Ok(n)
    }

    // ---------- provider endpoints ----------

    pub fn provider_endpoint(&self, provider_id: &str) -> AppResult<Option<String>> {
        Ok(self
            .conn()
            .query_row("SELECT endpoint FROM providers WHERE id = ?1", [provider_id], |r| r.get::<_, Option<String>>(0))
            .optional()?
            .flatten())
    }

    pub fn provider_set_endpoint(&self, provider_id: &str, endpoint: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO providers (id, endpoint, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET endpoint = excluded.endpoint, updated_at = excluded.updated_at",
            params![provider_id, endpoint, now_ms()],
        )?;
        Ok(())
    }

    // ---------- attachments ----------

    /// A pending (not yet sent) attachment with its path.
    pub fn attachment_pending(&self, id: &str) -> AppResult<Option<AttachmentRow>> {
        Ok(self
            .conn()
            .query_row(
                "SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE id = ?1 AND message_id IS NULL",
                [id],
                |r| {
                    Ok(AttachmentRow {
                        info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                        path: r.get(5)?,
                    })
                },
            )
            .optional()?)
    }

    /// 5.9: any attachment (sent or not) with its path.
    pub fn attachment_get(&self, id: &str) -> AppResult<Option<AttachmentRow>> {
        Ok(self
            .conn()
            .query_row("SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE id = ?1", [id], |r| {
                Ok(AttachmentRow {
                    info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                    path: r.get(5)?,
                })
            })
            .optional()?)
    }

    pub fn attachment_insert(&self, id: &str, name: &str, kind: &str, mime: &str, size: i64, path: &str) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO attachments (id, message_id, name, kind, mime, size_bytes, path, created_at) VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, name, kind, mime, size, path, now_ms()],
        )?;
        Ok(())
    }

    /// Deletes a not-yet-sent attachment row; returns its file path.
    pub fn attachment_discard_pending(&self, id: &str) -> AppResult<Option<String>> {
        let c = self.conn();
        let path: Option<String> = c
            .query_row("SELECT path FROM attachments WHERE id = ?1 AND message_id IS NULL", [id], |r| r.get(0))
            .optional()?;
        if path.is_some() {
            c.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        }
        Ok(path)
    }

    pub fn attachments_for_message(&self, message_id: &str) -> AppResult<Vec<AttachmentRow>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE message_id = ?1 ORDER BY created_at")?;
        let rows = st
            .query_map([message_id], |r| {
                Ok(AttachmentRow {
                    info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                    path: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Pending attachments older than a day (abandoned drafts) — removed at startup.
    pub fn stale_pending_attachments(&self, older_than_ms: i64) -> AppResult<Vec<String>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT path FROM attachments WHERE message_id IS NULL AND created_at < ?1")?;
        let paths = st.query_map([older_than_ms], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        c.execute("DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?1", [older_than_ms])?;
        Ok(paths)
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

    /// 5.12 (CORE-25): deletes audit rows older than `days` and adds how many to the `device.auditPruned` count (this computer only).
    pub fn audit_prune(&self, days: i64) -> AppResult<usize> {
        let cutoff = now_ms() - days * 86_400_000;
        let n = self.conn().execute("DELETE FROM audit_events WHERE created_at < ?1", [cutoff])?;
        if n > 0 {
            let before: usize = self.setting_get("device.auditPruned")?.and_then(|v| v.parse().ok()).unwrap_or(0);
            self.setting_set("device.auditPruned", &(before + n).to_string())?;
        }
        Ok(n)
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRow {
    pub provider_id: String,
    pub model: String,
    pub kind: String,
    pub requests: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
}

fn attachment_paths<P: rusqlite::Params>(c: &Connection, filter: &str, p: P) -> AppResult<Vec<String>> {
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
fn keep_version(tx: &rusqlite::Transaction<'_>, conversation_id: &str, assistant_id: &str) -> AppResult<()> {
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
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.attachment_insert("att1", "a.txt", "text", "text/plain", 3, "C:/x/a.txt").unwrap();
        let ex = db.begin_exchange(&c.id, Some("hello world"), &["att1".into()], "mock", "mock-claude-style").unwrap();
        assert_eq!(ex.before.len(), 1);
        assert_eq!(ex.before[0].attachments.len(), 1);
        db.finish_message(&ex.assistant.id, "hi", "complete", None).unwrap();
        let msgs = db.messages(&c.id).unwrap();
        assert_eq!(msgs.len(), 2);
        assert_eq!(msgs[0].attachments[0].name, "a.txt");
        assert_eq!(db.conversation(&c.id).unwrap().title, "hello world");
        let (n, paths) = db.conversation_delete(&c.id).unwrap();
        assert_eq!((n, paths), (2, vec!["C:/x/a.txt".to_string()]));
        assert!(db.messages(&c.id).unwrap().is_empty());
        assert!(db.conversation_delete(&c.id).is_err());
    }

    #[test]
    fn attachment_cannot_be_sent_twice() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.attachment_insert("att1", "a.txt", "text", "text/plain", 3, "p").unwrap();
        db.begin_exchange(&c.id, Some("one"), &["att1".into()], "mock", "mock-claude-style").unwrap();
        assert!(db.begin_exchange(&c.id, Some("two"), &["att1".into()], "mock", "mock-claude-style").is_err());
    }

    #[test]
    fn model_switch_adds_divider() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        let ex = db.begin_exchange(&c.id, Some("q1"), &[], "mock", "mock-claude-style").unwrap();
        db.finish_message(&ex.assistant.id, "a1", "complete", None).unwrap();
        let ex2 = db.begin_exchange(&c.id, Some("q2"), &[], "mock", "mock-chatgpt-style").unwrap();
        assert_eq!(ex2.before[0].role, "system");
        assert!(ex2.before[0].content.contains("2 earlier messages"));
        assert_eq!(db.conversation(&c.id).unwrap().model, "mock-chatgpt-style");
    }

    #[test]
    fn usage_and_spend() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
        db.record_usage(&ex.assistant.id, &c.id, "anthropic", "claude-opus-5-5", "cloud", Some(1000), Some(500), Some(0.014), None).unwrap();
        db.record_usage(&ex.assistant.id, &c.id, "openai", "x", "cloud", Some(10), Some(5), None, Some("acct-1")).unwrap();
        let (spent, unpriced) = db.month_spend(0).unwrap();
        assert!((spent - 0.014).abs() < 1e-9);
        assert_eq!(unpriced, 1);
        assert_eq!(db.messages(&c.id).unwrap()[1].output_tokens, Some(5));
        assert_eq!(db.usage_by_model(0).unwrap().len(), 2);
    }

    #[test]
    fn regenerate_pops_assistant() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
        db.finish_message(&ex.assistant.id, "ans", "complete", None).unwrap();
        assert_eq!(db.pop_last_assistant(&c.id).unwrap(), "q");
        assert_eq!(db.messages(&c.id).unwrap().len(), 1);
        // 5.8 (N56): the popped answer is kept as a version of "q".
        let v = db.message_versions(&c.id).unwrap();
        assert_eq!((v.len(), v[0].content.as_str(), v[0].anchor_id.as_str()), (1, "ans", ex.before.last().unwrap().id.as_str()));
    }

    #[test]
    fn edit_keeps_versions_and_restore_swaps() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "m").unwrap();
        let a = db.begin_exchange(&c.id, Some("first"), &[], "mock", "m").unwrap();
        db.finish_message(&a.assistant.id, "one", "complete", None).unwrap();
        let b = db.begin_exchange(&c.id, Some("second"), &[], "mock", "m").unwrap();
        db.finish_message(&b.assistant.id, "two", "complete", None).unwrap();
        let first = a.before.last().unwrap().id.clone();
        // 5.12 (CHAT-01): "second" and its answer would go too, so the edit needs the count confirmed.
        let e = db.message_edit(&c.id, &first, "first, edited", None).unwrap_err().to_string();
        assert!(e.contains("EDIT_REMOVES_LATER: 3"), "{e}");
        assert!(db.message_edit(&c.id, &first, "first, edited", Some(2)).is_err(), "a stale count is refused");
        assert_eq!(db.messages(&c.id).unwrap().len(), 4, "nothing was removed");
        db.message_edit(&c.id, &first, "first, edited", Some(3)).unwrap();
        let ms = db.messages(&c.id).unwrap();
        assert_eq!(ms.iter().map(|m| m.content.as_str()).collect::<Vec<_>>(), vec!["first, edited"], "everything after the edited message is gone");
        let v = db.message_versions(&c.id).unwrap();
        assert_eq!((v.len(), v[0].content.as_str()), (1, "one"));
        // A new answer arrives, then the old one is brought back.
        let ans = db.begin_exchange(&c.id, None, &[], "mock", "m").unwrap();
        db.finish_message(&ans.assistant.id, "new", "complete", None).unwrap();
        db.version_restore(&c.id, &v[0].id).unwrap();
        assert_eq!(db.messages(&c.id).unwrap()[1].content, "one");
        assert_eq!(db.message_versions(&c.id).unwrap()[0].content, "new");
        assert!(db.message_edit(&c.id, &ans.assistant.id, "x", None).is_err(), "answers can't be edited");
        // Editing the last message (only its own answer follows) needs no confirmation.
        let last_user = db.messages(&c.id).unwrap()[0].id.clone();
        db.message_edit(&c.id, &last_user, "again", None).unwrap();
    }

    /// 5.12.1: two exchanges in the same millisecond (or a clock that steps back) keep their order,
    /// so an edit still keeps the first answer as a version. This failed on Apple silicon runners.
    #[test]
    fn exchanges_stay_in_order_when_the_clock_does_not_move() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "m").unwrap();
        let a = db.begin_exchange(&c.id, Some("first"), &[], "mock", "m").unwrap();
        db.finish_message(&a.assistant.id, "one", "complete", None).unwrap();
        // Push the first exchange far into the future: the next one starts "earlier" by the clock.
        let ahead = now_ms() + 60_000;
        db.with_conn(|cn| Ok(cn.execute("UPDATE messages SET created_at = created_at + ?1 WHERE conversation_id = ?2", params![ahead - now_ms(), c.id])?)).unwrap();
        let b = db.begin_exchange(&c.id, Some("second"), &[], "mock", "m").unwrap();
        db.finish_message(&b.assistant.id, "two", "complete", None).unwrap();
        let order: Vec<String> = db.messages(&c.id).unwrap().into_iter().map(|m| m.content).collect();
        assert_eq!(order, vec!["first", "one", "second", "two"]);
        db.message_edit(&c.id, &a.before.last().unwrap().id, "first, edited", Some(3)).unwrap();
        let v = db.message_versions(&c.id).unwrap();
        assert_eq!(v.iter().map(|x| x.content.as_str()).collect::<Vec<_>>(), vec!["one"]);
    }

    #[test]
    fn temporary_chats_never_reach_the_sync_outbox() {
        let db = Db::open_in_memory().unwrap();
        let t = db.conversation_create_opts("default", "mock", "m", true).unwrap();
        let ex = db.begin_exchange(&t.id, Some("secret"), &[], "mock", "m").unwrap();
        db.finish_message(&ex.assistant.id, "ok", "complete", None).unwrap();
        let queued = |id: &str| db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM sync_outbox WHERE key = ?1", [id], |r| r.get::<_, i64>(0))?)).unwrap();
        assert_eq!(queued(&t.id), 0);
        assert_eq!(queued(&ex.assistant.id), 0);
        let normal = db.conversation_create("mock", "m").unwrap();
        assert_eq!(queued(&normal.id), 1, "normal chats still sync");
        assert_eq!(db.purge_temporary(None).unwrap(), 1);
        assert!(db.conversations().unwrap().iter().all(|c| !c.temporary));
    }

    /// CORE-25: old audit rows are pruned and counted; CORE-11: big feature values fit in settings.
    #[test]
    fn audit_prune_and_big_settings() {
        let db = Db::open_in_memory().unwrap();
        db.with_conn(|c| Ok(c.execute("INSERT INTO audit_events (kind, detail, created_at) VALUES ('old', '', 1)", [])?)).unwrap();
        db.audit("new", "").unwrap();
        assert_eq!(db.audit_prune(90).unwrap(), 1);
        assert_eq!(db.setting_get("device.auditPruned").unwrap().as_deref(), Some("1"));
        assert!(db.audit_recent(10).unwrap().iter().all(|e| e.kind != "old"));
        let big = "x".repeat(40 * 1024);
        assert!(db.setting_set("pricing.openrouter", &big).is_ok());
        assert!(db.setting_set("gdrive.links.p1", &big).is_ok());
        assert!(db.setting_set("ui.theme", &big).is_err(), "ordinary settings keep the 16 KB cap");
    }

    /// "Update voice commands": approving 177 learned commands (about 50 KB with their app
    /// paths) failed with "Setting value is too large." because the list is one setting.
    #[test]
    fn approved_voice_commands_fit_in_one_setting() {
        let db = Db::open_in_memory().unwrap();
        let one = r#"{"phrase":"open windows media player","on":true,"kind":"app","steps":[{"action":"open_target","target":"C:\\Program Files\\Windows Media Player\\wmplayer.exe","editor":null}],"source":"ai"},"#;
        let list = format!("{{\"v\":1,\"commands\":[{}]}}", one.repeat(800).trim_end_matches(','));
        assert!(list.len() > 100 * 1024, "800 commands is well over the old 16 KB cap");
        assert!(db.setting_set("device.voice.learned", &list).is_ok(), "hundreds of approved commands save");
        assert_eq!(db.setting_get("device.voice.learned").unwrap().as_deref(), Some(list.as_str()));
        assert!(db.setting_set("device.voice.other", &"x".repeat(40 * 1024)).is_err(), "only the learned list gets the bigger cap");
    }

    /// CORE-10: leaving a temporary chat, or editing a message, also deletes the attachment files.
    #[test]
    fn removed_messages_take_their_attachment_files() {
        let db = Db::open_in_memory().unwrap();
        let dir = std::env::temp_dir().join(format!("omnex-att-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = |n: &str| {
            let p = dir.join(n);
            std::fs::write(&p, b"png").unwrap();
            p
        };
        let a = file("a.png");
        db.attachment_insert("att-a", "a.png", "image", "image/png", 3, &a.display().to_string()).unwrap();
        let t = db.conversation_create_opts("default", "mock", "m", true).unwrap();
        db.begin_exchange(&t.id, Some("look"), &["att-a".to_string()], "mock", "m").unwrap();
        db.purge_temporary(None).unwrap();
        assert!(!a.exists(), "the temporary chat's picture is gone");
        // Edit: the later message's file goes with it.
        let b = file("b.png");
        db.attachment_insert("att-b", "b.png", "image", "image/png", 3, &b.display().to_string()).unwrap();
        let c = db.conversation_create("mock", "m").unwrap();
        let first = db.begin_exchange(&c.id, Some("one"), &[], "mock", "m").unwrap();
        db.finish_message(&first.assistant.id, "ok", "complete", None).unwrap();
        db.begin_exchange(&c.id, Some("two"), &["att-b".to_string()], "mock", "m").unwrap();
        db.message_edit(&c.id, &first.before.last().unwrap().id, "one, edited", Some(3)).unwrap(); // 5.12: the person agreed to remove the 3 later messages
        assert!(!b.exists(), "the edited-away message's picture is gone");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn interrupted_streams_recovered() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
        // 5.12 (CHAT-12): the partial answer saved during the stream survives the crash.
        db.message_set_partial(&ex.assistant.id, "half an ans").unwrap();
        assert_eq!(db.recover_interrupted().unwrap(), 1);
        let m = db.messages(&c.id).unwrap().pop().unwrap();
        assert_eq!((m.content.as_str(), m.status.as_str()), ("half an ans", "cancelled"));
        db.message_set_partial(&ex.assistant.id, "late").unwrap();
        assert_eq!(db.messages(&c.id).unwrap().pop().unwrap().content, "half an ans", "a finished answer is never overwritten");
    }

    #[test]
    fn rejects_bad_setting_keys() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.setting_set("theme", "dark").is_ok());
        assert!(db.setting_set("bad key!", "x").is_err());
        assert_eq!(db.setting_get("theme").unwrap().as_deref(), Some("dark"));
    }
}
