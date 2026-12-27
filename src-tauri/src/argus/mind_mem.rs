//! Argus Mind (answer 9): every Argus conversation turn (voice and chat) kept on this PC, searchable with
//! SQLite FTS5 and, when a local embedding model is configured, by meaning. Viewable and deletable by item,
//! by day or all at once. Nothing here leaves the PC; the embedding call goes to the local model only.

use std::sync::atomic::{AtomicI64, Ordering};

use rusqlite::{params, params_from_iter, Connection};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

/// Longest turn kept (characters); longer text is cut.
const MAX_TEXT: usize = 4000;
/// Rows scanned for the meaning search (newest first).
const SEM_SCAN: i64 = 5000;
/// After an embedding failure, wait this long before trying again (ms).
const EMBED_BACKOFF_MS: i64 = 10 * 60 * 1000;
static EMBED_FAILED_AT: AtomicI64 = AtomicI64::new(0);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub id: i64,
    pub at: i64,
    pub day: String,
    pub role: String,
    pub source: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub day: String,
    pub count: i64,
}

pub fn init(c: &Connection) -> AppResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS argus_turns (
            id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, day TEXT NOT NULL,
            role TEXT NOT NULL, source TEXT NOT NULL, text TEXT NOT NULL, emb BLOB);
         CREATE INDEX IF NOT EXISTS argus_turns_day ON argus_turns(day);
         CREATE INDEX IF NOT EXISTS argus_turns_at ON argus_turns(at);
         CREATE VIRTUAL TABLE IF NOT EXISTS argus_turns_fts USING fts5(text, content='argus_turns', content_rowid='id', tokenize='porter unicode61');
         CREATE TRIGGER IF NOT EXISTS argus_turns_ai AFTER INSERT ON argus_turns BEGIN
            INSERT INTO argus_turns_fts(rowid, text) VALUES (new.id, new.text); END;
         CREATE TRIGGER IF NOT EXISTS argus_turns_ad AFTER DELETE ON argus_turns BEGIN
            INSERT INTO argus_turns_fts(argus_turns_fts, rowid, text) VALUES ('delete', old.id, old.text); END;",
    )?;
    Ok(())
}

fn clean_role(r: &str) -> &'static str {
    match r {
        "argus" | "assistant" => "argus",
        _ => "you",
    }
}

fn clean_source(s: &str) -> &'static str {
    match s {
        "voice" => "voice",
        "chat" => "chat",
        "phone" => "phone",
        _ => "other",
    }
}

/// A valid local day ("2026-12-27") or the day of `at` on this PC's clock.
fn day_of(day: Option<&str>, at: i64) -> String {
    if let Some(d) = day.filter(|d| d.len() == 10 && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-' && d.chars().all(|c| c.is_ascii_digit() || c == '-')) {
        return d.to_string();
    }
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(at).single().map(|t| t.format("%Y-%m-%d").to_string()).unwrap_or_else(|| "1970-01-01".into())
}

pub fn add(c: &Connection, at: i64, day: Option<&str>, role: &str, source: &str, text: &str) -> AppResult<i64> {
    let text: String = text.trim().chars().take(MAX_TEXT).collect();
    if text.is_empty() {
        return Err(AppError::Invalid("Nothing to remember.".into()));
    }
    init(c)?;
    c.execute(
        "INSERT INTO argus_turns (at, day, role, source, text) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![at, day_of(day, at), clean_role(role), clean_source(source), text],
    )?;
    Ok(c.last_insert_rowid())
}

/// Words of a question as an FTS5 query: each word quoted, with a prefix match ("gpu" finds "GPUs").
pub fn fts_query(q: &str) -> String {
    const STOP: &[&str] = &["the", "a", "an", "and", "or", "of", "to", "i", "me", "my", "about", "what", "did", "say", "said", "is", "it", "on", "in", "for", "you", "we", "that", "this", "was"];
    q.split(|c: char| !c.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|w| !w.is_empty() && !STOP.contains(&w.as_str()))
        .take(12)
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>()
        .join(" OR ")
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<Turn> {
    Ok(Turn { id: r.get(0)?, at: r.get(1)?, day: r.get(2)?, role: r.get(3)?, source: r.get(4)?, text: r.get(5)? })
}

/// Words search, newest first among the best matches. `since` / `until` are ms (0 = open).
pub fn search(c: &Connection, q: &str, since: i64, until: i64, limit: i64) -> AppResult<Vec<Turn>> {
    init(c)?;
    let fq = fts_query(q);
    let until = if until <= 0 { i64::MAX } else { until };
    let limit = limit.clamp(1, 200);
    if fq.is_empty() {
        return list_range(c, since, until, limit);
    }
    let mut st = c.prepare(
        "SELECT t.id, t.at, t.day, t.role, t.source, t.text FROM argus_turns_fts f JOIN argus_turns t ON t.id = f.rowid
         WHERE argus_turns_fts MATCH ?1 AND t.at >= ?2 AND t.at <= ?3 ORDER BY bm25(argus_turns_fts), t.at DESC LIMIT ?4",
    )?;
    let out = st.query_map(params![fq, since, until, limit], row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

fn list_range(c: &Connection, since: i64, until: i64, limit: i64) -> AppResult<Vec<Turn>> {
    let mut st = c.prepare("SELECT id, at, day, role, source, text FROM argus_turns WHERE at >= ?1 AND at <= ?2 ORDER BY at DESC LIMIT ?3")?;
    let out = st.query_map(params![since, until, limit], row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

/// One day's turns (oldest first) or the newest turns.
pub fn list(c: &Connection, day: Option<&str>, limit: i64, offset: i64) -> AppResult<Vec<Turn>> {
    init(c)?;
    let limit = limit.clamp(1, 500);
    let offset = offset.max(0);
    // A day reads oldest first (like a transcript); no day lists the newest first.
    let d = day.unwrap_or("");
    let mut st = c.prepare(
        "SELECT id, at, day, role, source, text FROM argus_turns WHERE (?1 = '' OR day = ?1)
         ORDER BY CASE WHEN ?1 = '' THEN -at ELSE at END LIMIT ?2 OFFSET ?3",
    )?;
    let out = st.query_map(params![d, limit, offset], row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

pub fn days(c: &Connection) -> AppResult<Vec<Day>> {
    init(c)?;
    let mut st = c.prepare("SELECT day, COUNT(*) FROM argus_turns GROUP BY day ORDER BY day DESC LIMIT 400")?;
    let out = st.query_map([], |r| Ok(Day { day: r.get(0)?, count: r.get(1)? }))?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

pub fn delete_ids(c: &Connection, ids: &[i64]) -> AppResult<usize> {
    init(c)?;
    if ids.is_empty() {
        return Ok(0);
    }
    let marks = vec!["?"; ids.len()].join(",");
    Ok(c.execute(&format!("DELETE FROM argus_turns WHERE id IN ({marks})"), params_from_iter(ids.iter()))?)
}

pub fn delete_day(c: &Connection, day: &str) -> AppResult<usize> {
    init(c)?;
    Ok(c.execute("DELETE FROM argus_turns WHERE day = ?1", [day])?)
}

pub fn clear(c: &Connection) -> AppResult<usize> {
    init(c)?;
    let n = c.execute("DELETE FROM argus_turns", [])?;
    c.execute("INSERT INTO argus_turns_fts(argus_turns_fts) VALUES ('rebuild')", [])?;
    Ok(n)
}

// ------------------------------------------------------------------ meaning search (optional)

pub fn emb_to_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|f| f.to_le_bytes()).collect()
}

pub fn blob_to_emb(b: &[u8]) -> Vec<f32> {
    b.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect()
}

fn set_emb(c: &Connection, id: i64, v: &[f32]) -> AppResult<()> {
    c.execute("UPDATE argus_turns SET emb = ?1 WHERE id = ?2", params![emb_to_blob(v), id])?;
    Ok(())
}

/// Turns whose meaning is close to the question's (cosine >= `min`), best first.
pub fn by_meaning(c: &Connection, q: &[f32], since: i64, until: i64, min: f64, limit: usize) -> AppResult<Vec<(f64, Turn)>> {
    init(c)?;
    let until = if until <= 0 { i64::MAX } else { until };
    let mut st = c.prepare("SELECT id, at, day, role, source, text, emb FROM argus_turns WHERE emb IS NOT NULL AND at >= ?1 AND at <= ?2 ORDER BY at DESC LIMIT ?3")?;
    let mut out: Vec<(f64, Turn)> = st
        .query_map(params![since, until, SEM_SCAN], |r| Ok((row(r)?, r.get::<_, Vec<u8>>(6)?)))?
        .filter_map(Result::ok)
        .map(|(t, b)| (crate::knowledge::cosine(q, &blob_to_emb(&b)), t))
        .filter(|(s, _)| *s >= min)
        .collect();
    out.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    out.truncate(limit);
    Ok(out)
}

/// Words hits first (in their order), then meaning hits not already there.
pub fn merge(words: Vec<Turn>, meaning: Vec<(f64, Turn)>, limit: usize) -> Vec<Turn> {
    let mut out = words;
    for (_, t) in meaning {
        if !out.iter().any(|x| x.id == t.id) {
            out.push(t);
        }
    }
    out.truncate(limit);
    out
}

/// Embeddings are used when the owner turned them on, or (on "auto") when an embedding model is set.
fn embed_on(db: &Db) -> bool {
    let pick = db.setting_get("argus.mind.embed").ok().flatten().unwrap_or_default();
    let model_set = db.setting_get("kb.embedModel").ok().flatten().is_some_and(|m| !m.trim().is_empty());
    let backoff = now_ms() - EMBED_FAILED_AT.load(Ordering::Relaxed) < EMBED_BACKOFF_MS;
    !backoff && (pick == "on" || (pick != "off" && model_set))
}

async fn embed_one(db: &Db, text: &str) -> Option<Vec<f32>> {
    let model = crate::knowledge::embed_model(db);
    match crate::knowledge::embed(db, &model, &[text.to_string()]).await {
        Ok(mut v) if !v.is_empty() && !v[0].is_empty() => Some(v.swap_remove(0)),
        _ => {
            EMBED_FAILED_AT.store(now_ms(), Ordering::Relaxed);
            None
        }
    }
}

// ------------------------------------------------------------------ commands

#[tauri::command]
pub async fn argus_mem_add(app: AppHandle, role: String, source: String, text: String, day: Option<String>) -> AppResult<i64> {
    let db = app.state::<Db>();
    let at = now_ms();
    let id = db.with_conn(|c| add(c, at, day.as_deref(), &role, &source, &text))?;
    if embed_on(&db)
        && let Some(v) = embed_one(&db, &text).await
    {
        let _ = db.with_conn(|c| set_emb(c, id, &v));
    }
    Ok(id)
}

#[tauri::command]
pub async fn argus_mem_search(app: AppHandle, query: String, since: Option<i64>, until: Option<i64>, limit: Option<i64>) -> AppResult<Vec<Turn>> {
    let db = app.state::<Db>();
    let (since, until, limit) = (since.unwrap_or(0), until.unwrap_or(0), limit.unwrap_or(20).clamp(1, 200));
    let words = db.with_conn(|c| search(c, &query, since, until, limit))?;
    if !query.trim().is_empty()
        && embed_on(&db)
        && let Some(q) = embed_one(&db, &query).await
    {
        let meaning = db.with_conn(|c| by_meaning(c, &q, since, until, 0.55, limit as usize))?;
        return Ok(merge(words, meaning, limit as usize));
    }
    Ok(words)
}

#[tauri::command]
pub fn argus_mem_list(db: tauri::State<'_, Db>, day: Option<String>, limit: Option<i64>, offset: Option<i64>) -> AppResult<Vec<Turn>> {
    db.with_conn(|c| list(c, day.as_deref(), limit.unwrap_or(100), offset.unwrap_or(0)))
}

#[tauri::command]
pub fn argus_mem_days(db: tauri::State<'_, Db>) -> AppResult<Vec<Day>> {
    db.with_conn(|c| days(c))
}

#[tauri::command]
pub fn argus_mem_delete(db: tauri::State<'_, Db>, ids: Vec<i64>) -> AppResult<usize> {
    db.with_conn(|c| delete_ids(c, &ids))
}

#[tauri::command]
pub fn argus_mem_delete_day(db: tauri::State<'_, Db>, day: String) -> AppResult<usize> {
    db.with_conn(|c| delete_day(c, &day))
}

#[tauri::command]
pub fn argus_mem_clear(db: tauri::State<'_, Db>) -> AppResult<usize> {
    db.with_conn(|c| clear(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }

    #[test]
    fn add_search_and_delete() {
        let c = conn();
        let a = add(&c, 1_000, Some("2026-12-20"), "you", "voice", "My GPU runs hot when I play games").unwrap();
        add(&c, 2_000, Some("2026-12-20"), "argus", "voice", "I will watch the graphics card temperature").unwrap();
        add(&c, 3_000, Some("2026-12-27"), "you", "chat", "Order pizza tonight").unwrap();
        let hits = search(&c, "what did I say about the gpu", 0, 0, 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, a);
        assert_eq!(search(&c, "gpu", 1_500, 0, 10).unwrap().len(), 0, "since filter");
        assert_eq!(search(&c, "games", 0, 1_500, 10).unwrap().len(), 1, "until filter");
        assert_eq!(days(&c).unwrap(), vec![Day { day: "2026-12-27".into(), count: 1 }, Day { day: "2026-12-20".into(), count: 2 }]);
        assert_eq!(list(&c, Some("2026-12-20"), 10, 0).unwrap().len(), 2);
        assert_eq!(delete_ids(&c, &[a]).unwrap(), 1);
        assert!(search(&c, "gpu", 0, 0, 10).unwrap().is_empty(), "the words index forgets deleted turns");
        assert_eq!(delete_day(&c, "2026-12-20").unwrap(), 1);
        assert_eq!(clear(&c).unwrap(), 1);
        assert!(list(&c, None, 10, 0).unwrap().is_empty());
    }

    #[test]
    fn roles_sources_and_limits() {
        let c = conn();
        add(&c, 1, Some("bad"), "assistant", "weird", &"x".repeat(5000)).unwrap();
        let t = &list(&c, None, 10, 0).unwrap()[0];
        assert_eq!((t.role.as_str(), t.source.as_str(), t.text.len()), ("argus", "other", MAX_TEXT));
        assert_eq!(t.day.len(), 10);
        assert!(add(&c, 1, None, "you", "chat", "   ").is_err());
    }

    #[test]
    fn fts_query_quotes_words() {
        assert_eq!(fts_query("what did I say about the GPU?"), "\"gpu\"*");
        assert_eq!(fts_query("ram \"drop\" table"), "\"ram\"* OR \"drop\"* OR \"table\"*");
        assert_eq!(fts_query("the of"), "");
        // An empty query lists the range instead.
        let c = conn();
        add(&c, 5, Some("2026-12-27"), "you", "chat", "hello").unwrap();
        assert_eq!(search(&c, "the", 0, 0, 5).unwrap().len(), 1);
    }

    #[test]
    fn meaning_search_and_merge() {
        let c = conn();
        let a = add(&c, 1, Some("2026-12-27"), "you", "voice", "graphics card").unwrap();
        let b = add(&c, 2, Some("2026-12-27"), "you", "voice", "pizza").unwrap();
        set_emb(&c, a, &[1.0, 0.0]).unwrap();
        set_emb(&c, b, &[0.0, 1.0]).unwrap();
        let hits = by_meaning(&c, &[0.9, 0.1], 0, 0, 0.55, 5).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].1.id, a);
        let words = search(&c, "pizza", 0, 0, 5).unwrap();
        let m = merge(words, hits, 5);
        assert_eq!(m.iter().map(|t| t.id).collect::<Vec<_>>(), vec![b, a]);
        assert_eq!(blob_to_emb(&emb_to_blob(&[1.5, -2.0])), vec![1.5, -2.0]);
    }
}
