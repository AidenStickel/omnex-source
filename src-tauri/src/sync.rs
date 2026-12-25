//! Cloud sync engine (release 4.6), the local half.
//!
//! Every syncable table has triggers that record a change (table, key, op,
//! time) in `sync_outbox`. The cloud loop (`cloud.rs`) reads the outbox, sends
//! the current row state, and pulls rows other devices changed. Conflicts are
//! resolved per row: the newest edit wins. A local edit that is newer than an
//! incoming row is kept and pushed instead.
//!
//! Deterministic and testable offline: nothing here talks to the network.

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// (table, key column, integer-keyed). Parents before children; deletes run in reverse.
/// Integer-keyed tables sync by their `gid` column, never by the local rowid.
pub const TABLES: &[(&str, &str, bool)] = &[
    ("settings", "key", false),
    ("projects", "id", false),
    ("providers", "id", false),
    ("prompt_templates", "id", false),
    ("provider_limits", "provider_id", false),
    ("conversations", "id", false),
    ("messages", "id", false),
    ("attachments", "id", false),
    ("memories", "id", false),
    ("snapshots", "id", false),
    ("documents", "id", false),
    ("doc_chunks", "gid", true),
    ("tasks", "id", false),
    ("task_attempts", "id", false),
    ("computer_actions", "id", false),
    // 5.12 (CORE-25): audit_events no longer sync (a log of this computer, pruned after 90 days).
    ("usage_events", "gid", true),
    // 4.9 Usage and cost
    ("subscriptions", "id", false),
    // 4.9 Multi-AI
    ("personas", "id", false),
    ("model_runs", "id", false),
    // 5.2 Omnex Mobile
    ("phone_requests", "id", false),
    ("editor_docs", "id", false),
    // 5.8.4 Notes on every device
    ("notes", "id", false),
    ("note_files", "id", false),
    ("crash_reports", "id", false),
];

/// Settings that belong to one computer and never sync: sign-in, sync state,
/// the device id, the offline safety switch, and folder paths that differ
/// between machines.
pub fn is_local_setting(key: &str) -> bool {
    const PREFIXES: &[&str] = &["sync.", "auth.", "device.", "cloud."];
    const EXACT: &[&str] = &["offline.enabled", "actions.grants", "sessionSync.folders", "app.lastSeenVersion", "update.lastCheck"];
    PREFIXES.iter().any(|p| key.starts_with(p)) || EXACT.contains(&key)
}

/// 5.12 (SRV-09): a hybrid logical clock. A change is dated after every row this device has pulled,
/// even when its own clock runs behind, so a later edit made on a slow clock still wins.
const NOW_SQL: &str = "MAX(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), COALESCE((SELECT CAST(v AS INTEGER) FROM sync_state WHERE k = 'hlc'), 0) + 1)";
const NOT_APPLYING: &str = "NOT EXISTS (SELECT 1 FROM sync_state WHERE k = 'applying')";

fn table(tbl: &str) -> AppResult<(&'static str, &'static str, bool)> {
    TABLES.iter().copied().find(|t| t.0 == tbl).ok_or_else(|| AppError::Invalid(format!("Not a synced table: {tbl}")))
}

fn rank(tbl: &str) -> usize {
    TABLES.iter().position(|t| t.0 == tbl).unwrap_or(usize::MAX)
}

/// Runs at every database open: gives this computer a device id and installs
/// the change triggers (idempotent).
pub fn prepare(conn: &Connection) -> AppResult<()> {
    let has: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = 'device.id'", [], |r| r.get(0)).optional()?;
    if has.is_none() {
        conn.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES ('device.id', ?1, ?2)",
            params![uuid::Uuid::new_v4().to_string(), crate::storage::now_ms()],
        )?;
    }
    // 5.12 (SRV-01): no apply is running at open. Clears a flag left set by
    // builds before 5.12, which would otherwise stop all change tracking.
    conn.execute("DELETE FROM sync_state WHERE k = 'applying'", [])?;
    // 5.12 (SRV-24): the schema grew since the last open (an upgrade, or coming back after a
    // downgrade dropped tables): pull every row again so new or recreated tables fill up.
    // Newest-wins makes the re-pull safe.
    let latest = crate::storage::schema_latest();
    let seen: Option<i64> = conn.query_row("SELECT v FROM sync_state WHERE k = 'schema'", [], |r| r.get::<_, String>(0)).optional()?.and_then(|v| v.parse().ok());
    if seen.is_some_and(|s| s < latest) {
        conn.execute("UPDATE sync_state SET v = '0' WHERE k = 'last_seq'", [])?;
    }
    mark_schema(conn, latest)?;
    // Reinstalled on every open so trigger fixes reach existing databases.
    // 5.12 (CORE-25): tables that stopped syncing lose their triggers and queued rows.
    let mut sql = String::new();
    for t in ["audit_events"] {
        for s in ["gid", "ai", "au", "ad"] {
            sql.push_str(&format!("DROP TRIGGER IF EXISTS sync_{t}_{s};"));
        }
        sql.push_str(&format!("DELETE FROM sync_outbox WHERE tbl = '{t}';"));
    }
    for (t, _, _) in TABLES {
        for s in ["gid", "ai", "au", "ad"] {
            sql.push_str(&format!("DROP TRIGGER IF EXISTS sync_{t}_{s};"));
        }
    }
    for (t, key, int) in TABLES {
        let enqueue = |op: &str, row: &str| {
            // DELETE + INSERT, not INSERT OR REPLACE: an outer UPSERT would override OR REPLACE.
            format!(
                "DELETE FROM sync_outbox WHERE tbl = '{t}' AND key = {row}.{key};
                 INSERT INTO sync_outbox (tbl, key, op, ts) VALUES ('{t}', {row}.{key}, '{op}', {NOW_SQL});"
            )
        };
        if *int {
            // New local rows get a global id first; that UPDATE then enqueues the row.
            sql.push_str(&format!(
                "CREATE TRIGGER sync_{t}_gid AFTER INSERT ON {t} WHEN NEW.gid IS NULL BEGIN
                    UPDATE {t} SET gid = lower(hex(randomblob(16))) WHERE rowid = NEW.rowid;
                 END;
                 CREATE TRIGGER sync_{t}_ai AFTER INSERT ON {t} WHEN NEW.gid IS NOT NULL AND {NOT_APPLYING} BEGIN {} END;
                 CREATE TRIGGER sync_{t}_au AFTER UPDATE ON {t} WHEN NEW.gid IS NOT NULL AND {NOT_APPLYING} BEGIN {} END;
                 CREATE TRIGGER sync_{t}_ad AFTER DELETE ON {t} WHEN OLD.gid IS NOT NULL AND {NOT_APPLYING} BEGIN {} END;",
                enqueue("u", "NEW"),
                enqueue("u", "NEW"),
                enqueue("d", "OLD"),
            ));
        } else {
            // 5.8 (N57): temporary chats, their messages and attachments are never synced.
            let (gn, go) = (not_temporary(t, "NEW"), not_temporary(t, "OLD"));
            sql.push_str(&format!(
                "CREATE TRIGGER sync_{t}_ai AFTER INSERT ON {t} WHEN {NOT_APPLYING}{gn} BEGIN {} END;
                 CREATE TRIGGER sync_{t}_au AFTER UPDATE ON {t} WHEN {NOT_APPLYING}{gn} BEGIN {} END;
                 CREATE TRIGGER sync_{t}_ad AFTER DELETE ON {t} WHEN {NOT_APPLYING}{go} BEGIN {} END;",
                enqueue("u", "NEW"),
                enqueue("u", "NEW"),
                enqueue("d", "OLD"),
            ));
        }
    }
    conn.execute_batch(&sql)?;
    Ok(())
}

/// Records the schema the synced tables were last complete for (see `prepare`).
pub fn mark_schema(conn: &Connection, schema: i64) -> AppResult<()> {
    conn.execute("INSERT OR REPLACE INTO sync_state (k, v) VALUES ('schema', ?1)", [schema.to_string()])?;
    Ok(())
}

/// 5.14 (N189): pages learned from browsing (their project, documents and pieces) stay on this computer.
fn learned_browsing(c: &Connection, tbl: &str, key: &str) -> AppResult<bool> {
    let sql = match tbl {
        "projects" => "SELECT 1 FROM settings s WHERE s.key = ?1 AND s.value = ?2",
        "documents" => "SELECT 1 FROM documents d JOIN settings s ON s.key = ?1 AND s.value = d.project_id WHERE d.id = ?2",
        "doc_chunks" => "SELECT 1 FROM doc_chunks k JOIN documents d ON d.id = k.document_id JOIN settings s ON s.key = ?1 AND s.value = d.project_id WHERE k.gid = ?2",
        _ => return Ok(false),
    };
    Ok(c.query_row(sql, params![crate::learn::BROWSING_KEY, key], |_| Ok(())).optional()?.is_some())
}

/// Extra trigger condition that keeps temporary chats out of sync (empty for other tables).
fn not_temporary(tbl: &str, row: &str) -> String {
    match tbl {
        "conversations" => format!(" AND COALESCE({row}.temporary, 0) = 0"),
        "messages" => format!(" AND NOT EXISTS (SELECT 1 FROM conversations tc WHERE tc.id = {row}.conversation_id AND tc.temporary = 1)"),
        "attachments" => format!(" AND {row}.message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages tm JOIN conversations tc ON tc.id = tm.conversation_id WHERE tm.id = {row}.message_id AND tc.temporary = 1)"),
        _ => String::new(),
    }
}

fn columns(conn: &Connection, tbl: &str) -> AppResult<Vec<(String, String)>> {
    let mut st = conn.prepare(&format!("PRAGMA table_info({tbl})"))?;
    let cols = st.query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?.collect::<Result<Vec<_>, _>>()?;
    Ok(cols)
}

fn to_json(v: ValueRef<'_>) -> Value {
    use base64::Engine;
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        // Blobs (embeddings) travel as {"$b64": "..."}.
        ValueRef::Blob(b) => serde_json::json!({ "$b64": base64::engine::general_purpose::STANDARD.encode(b) }),
    }
}

fn from_json(v: &Value) -> SqlValue {
    use base64::Engine;
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => n.as_i64().map(SqlValue::Integer).unwrap_or_else(|| SqlValue::Real(n.as_f64().unwrap_or(0.0))),
        Value::String(s) => SqlValue::Text(s.clone()),
        Value::Object(o) => match o.get("$b64").and_then(Value::as_str) {
            Some(b) => base64::engine::general_purpose::STANDARD.decode(b).map(SqlValue::Blob).unwrap_or(SqlValue::Null),
            None => SqlValue::Text(v.to_string()),
        },
        Value::Array(_) => SqlValue::Text(v.to_string()),
    }
}

/// Current state of one row as JSON (integer `id` columns are left out; they are local).
pub fn row_json(conn: &Connection, tbl: &str, key: &str) -> AppResult<Option<Map<String, Value>>> {
    let (t, keycol, int) = table(tbl)?;
    let cols: Vec<String> = columns(conn, t)?.into_iter().map(|c| c.0).filter(|c| !(int && c == "id")).collect();
    let sql = format!("SELECT {} FROM {t} WHERE {keycol} = ?1", cols.join(", "));
    Ok(conn
        .query_row(&sql, [key], |r| {
            let mut m = Map::new();
            for (i, c) in cols.iter().enumerate() {
                m.insert(c.clone(), to_json(r.get_ref(i)?));
            }
            Ok(m)
        })
        .optional()?)
}

/// Rewrites an incoming row before it is stored (table, key, row).
pub type RowFix<'a> = &'a dyn Fn(&str, &str, &mut Map<String, Value>);

/// One row on its way to the cloud.
#[derive(Debug, Clone, Serialize)]
pub struct Outgoing {
    pub tbl: String,
    pub key: String,
    pub data: Option<Map<String, Value>>,
    pub deleted: bool,
    pub ts: i64,
    pub device: String,
}

/// One row from the cloud.
#[derive(Debug, Clone, Deserialize)]
pub struct Incoming {
    pub tbl: String,
    pub key: String,
    pub data: Option<Map<String, Value>>,
    pub deleted: bool,
    pub ts: i64,
    pub device: String,
    #[serde(default)]
    pub seq: i64,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyReport {
    pub applied: usize,
    pub skipped: usize,
    pub failed: usize,
    /// (table, key) of rows that have a file to download (attachments, snapshots).
    #[serde(skip)]
    pub files: Vec<(String, String)>,
    /// 5.12 (SRV-18): tables that had rows applied, so the UI reloads only what changed.
    #[serde(skip)]
    pub tables: std::collections::BTreeSet<String>,
}

/// 5.12 (SRV-06/07): a file whose upload or download failed, retried with backoff.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Retry {
    pub tbl: String,
    pub key: String,
    pub tries: u32,
    pub next: i64,
}

/// Lists of files to retry (in `sync_state`).
pub const FILES_UP: &str = "files_up";
pub const FILES_DOWN: &str = "files_down";
const RETRY_MAX_TRIES: u32 = 40;

/// 5 s, 10 s, 20 s … up to an hour.
pub fn retry_delay_ms(tries: u32) -> i64 {
    (5_000i64 << tries.clamp(1, 11).saturating_sub(1)).min(3_600_000)
}

/// A row key that is safe in a local file name (5.12, SRV-10): ids are UUIDs or hex.
pub fn safe_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 64 && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

impl Db {
    pub fn device_id(&self) -> String {
        self.setting_get("device.id").ok().flatten().unwrap_or_default()
    }

    pub fn sync_get(&self, k: &str) -> Option<String> {
        self.with_conn(|c| Ok(c.query_row("SELECT v FROM sync_state WHERE k = ?1", [k], |r| r.get(0)).optional()?)).ok().flatten()
    }

    pub fn sync_put(&self, k: &str, v: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("INSERT OR REPLACE INTO sync_state (k, v) VALUES (?1, ?2)", params![k, v])?;
            Ok(())
        })
    }

    /// 5.12 (SRV-09): remembers the newest change time pulled from the server (the logical clock).
    /// Times more than a day ahead of this clock are capped so one bad clock can't run it away.
    pub fn sync_seen_ts(&self, ts: i64) -> AppResult<()> {
        let ts = ts.min(crate::storage::now_ms() + 86_400_000);
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO sync_state (k, v) VALUES ('hlc', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(sync_state.v AS INTEGER) < CAST(excluded.v AS INTEGER)",
                [ts.to_string()],
            )?;
            Ok(())
        })
    }

    fn retry_load(&self, list: &str) -> Vec<Retry> {
        self.sync_get(list).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }

    fn retry_save(&self, list: &str, v: &[Retry]) -> AppResult<()> {
        self.sync_put(list, &serde_json::to_string(v).unwrap_or_else(|_| "[]".into()))
    }

    /// A file transfer failed: try again later (gives up after many tries).
    pub fn sync_retry_failed(&self, list: &str, tbl: &str, key: &str, now: i64) -> AppResult<()> {
        let mut v = self.retry_load(list);
        match v.iter_mut().find(|r| r.tbl == tbl && r.key == key) {
            Some(r) => {
                r.tries += 1;
                r.next = now + retry_delay_ms(r.tries);
            }
            None => v.push(Retry { tbl: tbl.into(), key: key.into(), tries: 1, next: now + retry_delay_ms(1) }),
        }
        v.retain(|r| r.tries <= RETRY_MAX_TRIES);
        if v.len() > 1000 {
            let cut = v.len() - 1000;
            v.drain(..cut);
        }
        self.retry_save(list, &v)
    }

    pub fn sync_retry_done(&self, list: &str, tbl: &str, key: &str) -> AppResult<()> {
        let mut v = self.retry_load(list);
        let n = v.len();
        v.retain(|r| !(r.tbl == tbl && r.key == key));
        if v.len() != n { self.retry_save(list, &v) } else { Ok(()) }
    }

    /// Files whose next try is due.
    pub fn sync_retry_due(&self, list: &str, now: i64) -> Vec<(String, String)> {
        self.retry_load(list).into_iter().filter(|r| r.next <= now).map(|r| (r.tbl, r.key)).collect()
    }

    /// Files still waiting to upload or download.
    pub fn sync_retry_count(&self) -> usize {
        self.retry_load(FILES_UP).len() + self.retry_load(FILES_DOWN).len()
    }

    pub fn sync_pending(&self) -> i64 {
        self.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))?)).unwrap_or(0)
    }

    /// First sign-in on this computer: queue every existing row, dated by its
    /// own timestamp so newer data already in the cloud wins. Also claims
    /// unowned automation tasks for this device.
    pub fn sync_enqueue_all(&self) -> AppResult<usize> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            let mut n = 0;
            for (t, key, _) in TABLES {
                let names: Vec<String> = columns(&tx, t)?.into_iter().map(|c| c.0).collect();
                let ts = if names.iter().any(|c| c == "updated_at") {
                    "updated_at"
                } else if names.iter().any(|c| c == "created_at") {
                    "created_at"
                } else {
                    "0"
                };
                n += tx.execute(
                    &format!("INSERT OR IGNORE INTO sync_outbox (tbl, key, op, ts) SELECT '{t}', {key}, 'u', {ts} FROM {t} WHERE {key} IS NOT NULL"),
                    [],
                )?;
            }
            tx.execute(
                "UPDATE tasks SET device_id = (SELECT value FROM settings WHERE key = 'device.id') WHERE device_id IS NULL",
                [],
            )?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// 5.12 (SRV-04): pull everything again and queue every local row (each dated by its own time).
    pub fn sync_resync(&self) -> AppResult<usize> {
        self.sync_put("last_seq", "0")?;
        self.sync_enqueue_all()
    }

    /// 5.12 (SRV-17): moving to another sync server: forget this server's account, position, vault
    /// and file retries. The first sign-in on the new server then uploads everything.
    pub fn sync_forget_server(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM sync_state WHERE k IN ('user', 'last_seq', 'vault_salt', 'vault_seen', 'files_up', 'files_down')", [])?;
            Ok(())
        })
    }

    /// Next rows to push, parents first, up to roughly `max_bytes` of JSON.
    pub fn sync_outgoing(&self, max_rows: usize, max_bytes: usize) -> AppResult<Vec<Outgoing>> {
        let device = self.device_id();
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT tbl, key, op, ts FROM sync_outbox")?;
            let mut items: Vec<(String, String, String, i64)> =
                st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<Result<Vec<_>, _>>()?;
            items.sort_by_key(|(t, _, op, ts)| (op == "d", rank(t), *ts));
            let mut out = Vec::new();
            let mut bytes = 0usize;
            for (tbl, key, op, ts) in items {
                if out.len() >= max_rows || (bytes >= max_bytes && !out.is_empty()) {
                    break;
                }
                if (tbl == "settings" && is_local_setting(&key)) || (op != "d" && learned_browsing(c, &tbl, &key)?) {
                    c.execute("DELETE FROM sync_outbox WHERE tbl = ?1 AND key = ?2", params![tbl, key])?;
                    continue;
                }
                let data = if op == "d" { None } else { row_json(c, &tbl, &key)? };
                let deleted = data.is_none();
                bytes += data.as_ref().map(|d| Value::Object(d.clone()).to_string().len()).unwrap_or(64);
                out.push(Outgoing { tbl, key, data, deleted, ts, device: device.clone() });
            }
            Ok(out)
        })
    }

    /// The cloud accepted these rows: drop them from the outbox unless they
    /// changed again while the push was in flight.
    pub fn sync_ack(&self, rows: &[Outgoing]) -> AppResult<()> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            for r in rows {
                tx.execute("DELETE FROM sync_outbox WHERE tbl = ?1 AND key = ?2 AND ts = ?3", params![r.tbl, r.key, r.ts])?;
            }
            tx.commit()?;
            Ok(())
        })
    }

    /// Applies rows from other devices. `fix` may rewrite a row before it is
    /// stored (local file paths). Newest edit wins against pending local edits.
    pub fn sync_apply(&self, rows: &[Incoming], fix: RowFix<'_>) -> AppResult<ApplyReport> {
        let me = self.device_id();
        let mut rows: Vec<&Incoming> = rows.iter().filter(|r| r.device != me && table(&r.tbl).is_ok()).collect();
        // Upserts parents-first, then deletes children-first.
        rows.sort_by_key(|r| if r.deleted { (1, usize::MAX - rank(&r.tbl)) } else { (0, rank(&r.tbl)) });
        self.with_conn(|c| {
            let mut rep = ApplyReport::default();
            // 5.12 (SRV-01): set and clear 'applying' inside one transaction. An
            // error, a panic or a crash rolls the flag back with the rows, so it can
            // never stay set and silence every sync trigger.
            let mut tx = c.transaction()?;
            tx.execute("INSERT OR REPLACE INTO sync_state (k, v) VALUES ('applying', '1')", [])?;
            for r in &rows {
                if r.tbl == "settings" && is_local_setting(&r.key) {
                    rep.skipped += 1;
                    continue;
                }
                let pending: Option<i64> =
                    tx.query_row("SELECT ts FROM sync_outbox WHERE tbl = ?1 AND key = ?2", params![r.tbl, r.key], |x| x.get(0)).optional()?;
                if pending.is_some_and(|ts| ts > r.ts) {
                    rep.skipped += 1; // our newer local edit wins and will be pushed
                    continue;
                }
                let sp = tx.savepoint()?;
                let ok = apply_one(&sp, r, fix);
                match ok {
                    Ok(file) => {
                        sp.execute("DELETE FROM sync_outbox WHERE tbl = ?1 AND key = ?2", params![r.tbl, r.key])?;
                        sp.commit()?;
                        rep.applied += 1;
                        rep.tables.insert(r.tbl.clone());
                        if file {
                            rep.files.push((r.tbl.clone(), r.key.clone()));
                        }
                    }
                    Err(e) => {
                        drop(sp); // rolls back this row only
                        eprintln!("sync: skipped {}/{}: {e}", r.tbl, r.key);
                        rep.failed += 1;
                    }
                }
            }
            tx.execute("DELETE FROM sync_state WHERE k = 'applying'", [])?;
            tx.commit()?;
            Ok(rep)
        })
    }
}

/// Applies one incoming row. Returns true when the row has a file to fetch.
fn apply_one(c: &Connection, r: &Incoming, fix: RowFix<'_>) -> AppResult<bool> {
    let (t, keycol, int) = table(&r.tbl)?;
    if r.deleted || r.data.is_none() {
        // 5.12 (CORE-10): a delete from another device also removes the attachment files here.
        let paths = match t {
            "attachments" => crate::attachments::paths_for(c, "WHERE a.id = ?1", [&r.key]),
            "messages" => crate::attachments::paths_for(c, "WHERE m.id = ?1", [&r.key]),
            "conversations" => crate::attachments::paths_for(c, "WHERE m.conversation_id = ?1", [&r.key]),
            _ => Vec::new(),
        };
        c.execute(&format!("DELETE FROM {t} WHERE {keycol} = ?1"), [&r.key])?;
        crate::attachments::remove_files(&paths);
        return Ok(false);
    }
    let mut data = r.data.clone().unwrap_or_default();
    data.insert(keycol.to_string(), Value::String(r.key.clone()));
    fix(t, &r.key, &mut data);
    let local: Vec<String> = columns(c, t)?.into_iter().map(|c| c.0).collect();
    let cols: Vec<&String> = local.iter().filter(|col| !(int && col.as_str() == "id") && data.contains_key(col.as_str())).collect();
    if cols.is_empty() {
        return Err(AppError::Invalid("Row has no known columns.".into()));
    }
    let names: Vec<&str> = cols.iter().map(|s| s.as_str()).collect();
    let marks: Vec<String> = (1..=cols.len()).map(|i| format!("?{i}")).collect();
    let updates: Vec<String> = names.iter().filter(|n| **n != keycol).map(|n| format!("{n} = excluded.{n}")).collect();
    let sql = format!(
        "INSERT INTO {t} ({}) VALUES ({}) ON CONFLICT({keycol}) DO {}",
        names.join(", "),
        marks.join(", "),
        if updates.is_empty() { "NOTHING".to_string() } else { format!("UPDATE SET {}", updates.join(", ")) }
    );
    let values: Vec<SqlValue> = names.iter().map(|n| from_json(&data[*n])).collect();
    c.execute(&sql, rusqlite::params_from_iter(values))?;
    Ok(t == "attachments" || t == "snapshots" || t == "note_files")
}

// ---------- end-to-end encrypted secrets ----------

/// Encrypts the secrets bundle with a key derived from the sync passphrase.
/// The cloud stores only salt, nonce and ciphertext.
pub mod e2e {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD as B64;
    use chacha20poly1305::aead::rand_core::RngCore;
    use chacha20poly1305::aead::{Aead, AeadCore, KeyInit, OsRng};
    use chacha20poly1305::{XChaCha20Poly1305, XNonce};

    use crate::error::{AppError, AppResult};

    pub fn new_salt() -> String {
        let mut s = [0u8; 16];
        OsRng.fill_bytes(&mut s);
        B64.encode(s)
    }

    /// Argon2id(passphrase, salt) → 32-byte key.
    pub fn derive(passphrase: &str, salt_b64: &str) -> AppResult<[u8; 32]> {
        if passphrase.chars().count() < 8 {
            return Err(AppError::Invalid("Use a sync passphrase of at least 8 characters.".into()));
        }
        let salt = B64.decode(salt_b64).map_err(|_| AppError::Invalid("Bad salt.".into()))?;
        let mut key = [0u8; 32];
        argon2::Argon2::default()
            .hash_password_into(passphrase.as_bytes(), &salt, &mut key)
            .map_err(|e| AppError::Invalid(e.to_string()))?;
        Ok(key)
    }

    /// Returns (nonce, ciphertext), both base64.
    pub fn seal(key: &[u8; 32], plain: &[u8]) -> AppResult<(String, String)> {
        let cipher = XChaCha20Poly1305::new(key.into());
        let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
        let ct = cipher.encrypt(&nonce, plain).map_err(|_| AppError::Invalid("Encryption failed.".into()))?;
        Ok((B64.encode(nonce), B64.encode(ct)))
    }

    /// Fails with a clear message when the passphrase is wrong.
    pub fn open(key: &[u8; 32], nonce_b64: &str, ct_b64: &str) -> AppResult<Vec<u8>> {
        let nonce = B64.decode(nonce_b64).map_err(|_| AppError::Invalid("Bad nonce.".into()))?;
        let ct = B64.decode(ct_b64).map_err(|_| AppError::Invalid("Bad ciphertext.".into()))?;
        if nonce.len() != 24 {
            return Err(AppError::Invalid("Bad nonce.".into()));
        }
        XChaCha20Poly1305::new(key.into())
            .decrypt(XNonce::from_slice(&nonce), ct.as_ref())
            .map_err(|_| AppError::Invalid("That sync passphrase is not correct.".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outbox(db: &Db) -> Vec<(String, String, String)> {
        db.with_conn(|c| {
            let mut st = c.prepare("SELECT tbl, key, op FROM sync_outbox ORDER BY tbl, key")?;
            Ok(st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>()?)
        })
        .unwrap()
    }

    fn clear(db: &Db) {
        db.with_conn(|c| Ok(c.execute("DELETE FROM sync_outbox", [])?)).unwrap();
    }

    #[test]
    fn changes_are_queued_and_coalesced() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        let p = db.project_create("Work").unwrap();
        db.with_conn(|c| Ok(c.execute("UPDATE projects SET name = 'Work 2' WHERE id = ?1", [&p.id])?)).unwrap();
        let projects = |db: &Db| outbox(db).into_iter().filter(|o| o.0 == "projects").collect::<Vec<_>>();
        assert_eq!(projects(&db), vec![("projects".into(), p.id.clone(), "u".into())]);
        db.with_conn(|c| Ok(c.execute("DELETE FROM projects WHERE id = ?1", [&p.id])?)).unwrap();
        assert_eq!(projects(&db), vec![("projects".into(), p.id, "d".into())]);
    }

    #[test]
    fn integer_tables_get_global_ids() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        db.with_conn(|c| Ok(c.execute("INSERT INTO usage_events (provider_id, model, kind, priced, created_at) VALUES ('mock', 'hello', 'chat', 0, 1)", [])?)).unwrap();
        let o = outbox(&db);
        assert_eq!(o.len(), 1);
        assert_eq!(o[0].0, "usage_events");
        assert_eq!(o[0].1.len(), 32);
        let row = db.with_conn(|c| row_json(c, "usage_events", &o[0].1)).unwrap().unwrap();
        assert!(!row.contains_key("id") && row["model"] == "hello");
        // CORE-25: the audit log stays on this computer.
        clear(&db);
        db.audit("test", "hello").unwrap();
        assert!(outbox(&db).is_empty());
    }

    #[test]
    fn push_builds_rows_and_skips_local_settings() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        db.setting_set("ui.theme", "carbon").unwrap();
        db.setting_set("auth.session", "secret-ish").unwrap();
        db.setting_set("offline.enabled", "1").unwrap();
        let out = db.sync_outgoing(100, 1 << 20).unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].key, "ui.theme");
        assert_eq!(out[0].data.as_ref().unwrap()["value"], "carbon");
        db.sync_ack(&out).unwrap();
        assert_eq!(db.sync_pending(), 0, "local-only settings are dropped, pushed rows acked");
    }

    #[test]
    fn apply_upserts_without_echo_and_newest_wins() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        let mut data = Map::new();
        data.insert("name".into(), "From laptop".into());
        data.insert("created_at".into(), 1.into());
        data.insert("updated_at".into(), 1.into());
        let inc = Incoming { tbl: "projects".into(), key: "p-remote".into(), data: Some(data.clone()), deleted: false, ts: 100, device: "laptop".into(), seq: 1 };
        let rep = db.sync_apply(std::slice::from_ref(&inc), &|_, _, _| {}).unwrap();
        assert_eq!(rep.applied, 1);
        assert!(outbox(&db).is_empty(), "applied rows are not echoed back");
        let name: String = db.with_conn(|c| Ok(c.query_row("SELECT name FROM projects WHERE id = 'p-remote'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(name, "From laptop");

        // A newer local edit beats an older incoming one.
        db.with_conn(|c| Ok(c.execute("UPDATE projects SET name = 'Local' WHERE id = 'p-remote'", [])?)).unwrap();
        let mut old = inc.clone();
        old.ts = 1;
        assert_eq!(db.sync_apply(&[old], &|_, _, _| {}).unwrap().skipped, 1);
        // Our own rows coming back are ignored.
        let mut own = inc.clone();
        own.device = db.device_id();
        assert_eq!(db.sync_apply(&[own], &|_, _, _| {}).unwrap().applied, 0);
        // Remote delete.
        let del = Incoming { deleted: true, data: None, ts: i64::MAX, ..inc };
        db.sync_apply(&[del], &|_, _, _| {}).unwrap();
        let n: i64 = db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM projects WHERE id = 'p-remote'", [], |r| r.get(0))?)).unwrap();
        assert_eq!(n, 0);
    }

    fn applying_set(db: &Db) -> bool {
        db.sync_get("applying").is_some()
    }

    #[test]
    fn a_panic_during_apply_never_leaves_tracking_off() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        let mut data = Map::new();
        data.insert("name".into(), "Remote".into());
        data.insert("created_at".into(), 1.into());
        data.insert("updated_at".into(), 1.into());
        let inc = Incoming { tbl: "projects".into(), key: "p-x".into(), data: Some(data), deleted: false, ts: 1, device: "mac".into(), seq: 1 };
        let boom = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _ = db.sync_apply(std::slice::from_ref(&inc), &|_, _, _| panic!("boom"));
        }));
        assert!(boom.is_err());
        assert!(!applying_set(&db), "the flag rolls back with the transaction");
        db.project_create("After").unwrap();
        assert!(outbox(&db).iter().any(|o| o.0 == "projects"), "local edits are still queued");
    }

    #[test]
    fn a_stale_applying_flag_is_cleared_at_open() {
        let db = Db::open_in_memory().unwrap();
        db.sync_put("applying", "1").unwrap();
        clear(&db);
        db.project_create("Ignored").unwrap();
        assert!(outbox(&db).is_empty(), "the flag silences triggers");
        db.with_conn(|c| prepare(c)).unwrap();
        assert!(!applying_set(&db));
        db.project_create("Tracked").unwrap();
        assert_eq!(outbox(&db).iter().filter(|o| o.0 == "projects").count(), 1);
    }

    #[test]
    fn resync_and_server_moves() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        db.sync_put("user", "u1").unwrap();
        db.sync_put("last_seq", "500").unwrap();
        db.sync_put("vault_salt", "s").unwrap();
        assert!(db.sync_resync().unwrap() > 0);
        assert_eq!(db.sync_get("last_seq").as_deref(), Some("0"));
        assert!(outbox(&db).iter().any(|o| o.0 == "projects"), "every row is queued again");
        assert_eq!(db.sync_get("user").as_deref(), Some("u1"), "a resync keeps the account");
        db.sync_forget_server().unwrap();
        assert!(db.sync_get("user").is_none() && db.sync_get("last_seq").is_none() && db.sync_get("vault_salt").is_none());
    }

    #[test]
    fn failed_files_are_retried_with_backoff() {
        let db = Db::open_in_memory().unwrap();
        db.sync_retry_failed(FILES_UP, "attachments", "a1", 1_000).unwrap();
        assert!(db.sync_retry_due(FILES_UP, 1_000).is_empty(), "not before the delay");
        assert_eq!(db.sync_retry_due(FILES_UP, 6_000), vec![("attachments".to_string(), "a1".to_string())]);
        db.sync_retry_failed(FILES_UP, "attachments", "a1", 6_000).unwrap();
        assert!(db.sync_retry_due(FILES_UP, 11_000).is_empty(), "the second wait is longer");
        assert_eq!(db.sync_retry_count(), 1);
        db.sync_retry_done(FILES_UP, "attachments", "a1").unwrap();
        assert_eq!(db.sync_retry_count(), 0);
        assert_eq!(retry_delay_ms(1), 5_000);
        assert_eq!(retry_delay_ms(30), 3_600_000);
        assert!(safe_key("0b7a-11ef_x") && !safe_key("../x") && !safe_key(""));
    }

    #[test]
    fn local_changes_are_dated_after_pulled_ones() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        // Another device's clock is an hour ahead of ours.
        let ahead = crate::storage::now_ms() + 3_600_000;
        db.sync_seen_ts(ahead).unwrap();
        db.sync_seen_ts(5).unwrap(); // never goes back
        db.project_create("Later edit").unwrap();
        let ts: i64 = db.with_conn(|c| Ok(c.query_row("SELECT ts FROM sync_outbox WHERE tbl = 'projects'", [], |r| r.get(0))?)).unwrap();
        assert!(ts > ahead, "the edit wins over what we already saw");
    }

    #[test]
    fn a_grown_schema_pulls_everything_again() {
        let db = Db::open_in_memory().unwrap();
        db.sync_put("last_seq", "900").unwrap();
        db.with_conn(|c| prepare(c)).unwrap();
        assert_eq!(db.sync_get("last_seq").as_deref(), Some("900"), "same schema keeps the position");
        // A downgrade took the data back one schema; this build opens it again.
        db.with_conn(|c| mark_schema(c, crate::storage::schema_latest() - 1)).unwrap();
        db.with_conn(|c| prepare(c)).unwrap();
        assert_eq!(db.sync_get("last_seq").as_deref(), Some("0"));
        assert_eq!(db.sync_get("schema"), Some(crate::storage::schema_latest().to_string()));
    }

    #[test]
    fn integer_rows_apply_by_gid_and_blobs_roundtrip() {
        let a = Db::open_in_memory().unwrap();
        let b = Db::open_in_memory().unwrap();
        a.with_conn(|c| {
            c.execute("INSERT INTO documents (id, project_id, name, source_path, size_bytes, chunk_count, created_at) VALUES ('d1','default','n','p',1,1,1)", [])?;
            c.execute("INSERT INTO doc_chunks (document_id, idx, content, embedding) VALUES ('d1', 0, 'hello world', x'0102ff')", [])?;
            Ok(())
        })
        .unwrap();
        let out = a.sync_outgoing(100, 1 << 20).unwrap();
        let incoming: Vec<Incoming> = out
            .iter()
            .filter(|o| o.tbl == "documents" || o.tbl == "doc_chunks")
            .map(|o| Incoming { tbl: o.tbl.clone(), key: o.key.clone(), data: o.data.clone(), deleted: o.deleted, ts: o.ts, device: "a".into(), seq: 0 })
            .collect();
        assert_eq!(b.sync_apply(&incoming, &|_, _, _| {}).unwrap().applied, 2);
        let (content, emb): (String, Vec<u8>) =
            b.with_conn(|c| Ok(c.query_row("SELECT content, embedding FROM doc_chunks", [], |r| Ok((r.get(0)?, r.get(1)?)))?)).unwrap();
        assert_eq!(content, "hello world");
        assert_eq!(emb, vec![1, 2, 255]);
        // The keyword index follows applied rows.
        assert_eq!(b.kb_keyword("default", "hello", 3).unwrap().len(), 1);
    }

    #[test]
    fn enqueue_all_claims_tasks() {
        let db = Db::open_in_memory().unwrap();
        clear(&db);
        let n = db.sync_enqueue_all().unwrap();
        assert!(n >= 2, "default project and settings queued");
        assert!(outbox(&db).iter().any(|o| o.0 == "projects" && o.1 == "default"));
    }

    #[test]
    fn e2e_roundtrip_and_wrong_passphrase() {
        let salt = e2e::new_salt();
        let k = e2e::derive("correct horse battery", &salt).unwrap();
        let (n, ct) = e2e::seal(&k, b"{\"openai\":\"sk-test\"}").unwrap();
        assert_eq!(e2e::open(&k, &n, &ct).unwrap(), b"{\"openai\":\"sk-test\"}");
        let wrong = e2e::derive("wrong horse battery", &salt).unwrap();
        assert!(e2e::open(&wrong, &n, &ct).is_err());
        assert!(e2e::derive("short", &salt).is_err());
    }
}
