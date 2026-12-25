//! Where learned voice commands live: their own SQLite tables, per computer and never synced (they are not in
//! `sync::TABLES`, the same rule as `device.*` settings). One row per command, so the count has no practical
//! cap. The tables are made on first use (like `route_results`), so the schema version and the version
//! switcher are untouched.
//!
//! One-time move: the old `device.voice.learned` setting is copied in, read back and compared, and only then
//! cleared. A setting that can't be read is left where it is.
//!
//! The scan's own state lives here too: the review waiting to be saved (`pending`) and the local-AI job
//! (`job`, `job.queue`, and one row of suggestions per finished batch), so nothing is lost on a restart.

use std::collections::{BTreeMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{Candidate, Target, LEARNED_KEY, MAX_STEPS};
use crate::error::{AppError, AppResult};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct StoredStep {
    pub action: String,
    pub args: BTreeMap<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct LearnedCommand {
    pub phrase: String,
    pub kind: String,
    pub steps: Vec<StoredStep>,
    pub targets: Vec<String>,
    pub source: String,
    pub on: bool,
    /// Everything else the window keeps with a command (origin, alternate phrasings, shortcut, schedule,
    /// event, status, note, uses, last run...). Kept as is.
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

impl LearnedCommand {
    /// Made by the owner or by Omnex itself (routines), not by the scan.
    pub fn custom(&self) -> bool {
        matches!(self.extra.get("origin").and_then(Value::as_str), Some("mine" | "auto"))
    }
}

/// Steps a routine the owner or Omnex made may have (a scan's command has at most `MAX_STEPS`).
pub const MAX_CUSTOM_STEPS: usize = 20;

/// The same shape the window uses (`LearnedStore` in src/lib/voice/learned.ts).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct LearnedStore {
    pub v: u8,
    pub commands: Vec<LearnedCommand>,
    pub targets: BTreeMap<String, Target>,
    pub scanned_at: i64,
}

const MIGRATED: &str = "learned.migrated";
const SCANNED_AT: &str = "learned.scannedAt";

/// Makes the tables (first use) and moves the old setting in (once).
pub fn ready(c: &mut Connection) -> AppResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS voice_learned (
            phrase TEXT PRIMARY KEY, pos INTEGER NOT NULL, kind TEXT NOT NULL, steps TEXT NOT NULL,
            targets TEXT NOT NULL, source TEXT NOT NULL, enabled INTEGER NOT NULL, extra TEXT NOT NULL DEFAULT '{}');
         CREATE TABLE IF NOT EXISTS voice_learned_targets (id TEXT PRIMARY KEY, target TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS voice_scan_state (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS voice_scan_ai (batch INTEGER PRIMARY KEY, candidates TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS voice_history (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, heard TEXT NOT NULL, ok INTEGER NOT NULL, plan TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS voice_history_at ON voice_history(at);",
    )?;
    if state_get(c, MIGRATED)?.is_none() {
        migrate_setting(c)?;
    }
    Ok(())
}

/// What the one-time move did (for the audit log and tests).
#[derive(Debug, PartialEq)]
pub enum Moved {
    Nothing,
    Copied(usize),
    /// The setting couldn't be read; it stays, untouched.
    KeptUnreadable,
    /// The copy didn't match; the setting stays and the move is tried again next time.
    NotVerified,
}

/// Copies `device.voice.learned` into the table, checks the copy, then clears the setting.
pub fn migrate_setting(c: &mut Connection) -> AppResult<Moved> {
    let raw: Option<String> = c.query_row("SELECT value FROM settings WHERE key = ?1", [LEARNED_KEY], |r| r.get(0)).optional()?;
    let Some(raw) = raw else {
        state_set(c, MIGRATED, "1")?;
        return Ok(Moved::Nothing);
    };
    let Ok(old) = serde_json::from_str::<LearnedStore>(&raw) else {
        state_set(c, MIGRATED, "unreadable")?;
        return Ok(Moved::KeptUnreadable);
    };
    // Anything already in the table stays first; the setting's commands are added after it.
    let mut merged = load(c)?;
    let have: HashSet<String> = merged.commands.iter().map(|x| x.phrase.clone()).collect();
    merged.commands.extend(old.commands.iter().filter(|x| !have.contains(&x.phrase)).cloned());
    for (id, t) in &old.targets {
        merged.targets.entry(id.clone()).or_insert_with(|| t.clone());
    }
    merged.scanned_at = merged.scanned_at.max(old.scanned_at);
    save_all(c, &merged)?;
    // Verified: every usable command of the setting is in the table, switched on or off the same way.
    let back = load(c)?;
    let want = clean(old).commands;
    let ok = want.iter().all(|w| back.commands.iter().any(|b| b.phrase == w.phrase && (b.on == w.on || have.contains(&w.phrase))));
    if !ok {
        // Tried again next time; the old copy stays.
        return Ok(Moved::NotVerified);
    }
    let tx = c.transaction()?;
    tx.execute("DELETE FROM settings WHERE key = ?1", [LEARNED_KEY])?;
    tx.execute("INSERT INTO voice_scan_state (k, v, updated_at) VALUES (?1, '1', ?2) ON CONFLICT(k) DO UPDATE SET v = '1'", params![MIGRATED, now()])?;
    tx.commit()?;
    Ok(Moved::Copied(want.len()))
}

fn now() -> i64 {
    crate::storage::now_ms()
}

/// JSON text for a value (serde_json errors as the app's error type).
pub fn js<T: Serialize + ?Sized>(v: &T) -> AppResult<String> {
    serde_json::to_string(v).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Drops commands that can't be kept: no phrase, a phrase over 60 characters, no steps or too many, a
/// repeated phrase. Routines the owner or Omnex made may be longer (100 characters, 20 steps). (The window
/// checks every step again when it loads them.)
pub fn clean(mut s: LearnedStore) -> LearnedStore {
    let mut seen = HashSet::new();
    s.commands.retain(|c| {
        let (len, steps) = if c.custom() { (100, MAX_CUSTOM_STEPS) } else { (60, MAX_STEPS) };
        !c.phrase.trim().is_empty() && c.phrase.len() <= len && !c.steps.is_empty() && c.steps.len() <= steps && seen.insert(c.phrase.clone())
    });
    s.targets.retain(|id, t| *id == t.id);
    s.v = 1;
    s
}

/// Every learned command, in the order they were added, and every remembered target.
pub fn load(c: &Connection) -> AppResult<LearnedStore> {
    let mut st = c.prepare("SELECT phrase, kind, steps, targets, source, enabled, extra FROM voice_learned ORDER BY pos")?;
    let commands = st
        .query_map([], |r| {
            let steps: String = r.get(2)?;
            let targets: String = r.get(3)?;
            Ok(LearnedCommand {
                phrase: r.get(0)?,
                kind: r.get(1)?,
                steps: serde_json::from_str(&steps).unwrap_or_default(),
                targets: serde_json::from_str(&targets).unwrap_or_default(),
                source: r.get(4)?,
                on: r.get::<_, i64>(5)? != 0,
                extra: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_default(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut st = c.prepare("SELECT id, target FROM voice_learned_targets")?;
    let targets = st
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .filter_map(|(id, t)| serde_json::from_str::<Target>(&t).ok().map(|t| (id, t)))
        .collect();
    let scanned_at = state_get(c, SCANNED_AT)?.and_then(|v| v.parse().ok()).unwrap_or(0);
    Ok(LearnedStore { v: 1, commands, targets, scanned_at })
}

/// Replaces the whole list in one transaction.
pub fn save_all(c: &mut Connection, store: &LearnedStore) -> AppResult<usize> {
    let s = clean(store.clone());
    let tx = c.transaction()?;
    tx.execute("DELETE FROM voice_learned", [])?;
    tx.execute("DELETE FROM voice_learned_targets", [])?;
    {
        let mut ins = tx.prepare("INSERT INTO voice_learned (phrase, pos, kind, steps, targets, source, enabled, extra) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")?;
        for (i, x) in s.commands.iter().enumerate() {
            ins.execute(params![x.phrase, i as i64, x.kind, js(&x.steps)?, js(&x.targets)?, x.source, x.on as i64, js(&x.extra)?])?;
        }
        let mut ins = tx.prepare("INSERT INTO voice_learned_targets (id, target) VALUES (?1, ?2)")?;
        for (id, t) in &s.targets {
            ins.execute(params![id, js(t)?])?;
        }
    }
    tx.execute("INSERT INTO voice_scan_state (k, v, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at", params![SCANNED_AT, s.scanned_at.to_string(), now()])?;
    tx.commit()?;
    Ok(s.commands.len())
}

/// Switches commands on or off by phrase; returns how many changed.
pub fn set_on(c: &mut Connection, phrases: &[String], on: bool) -> AppResult<usize> {
    let tx = c.transaction()?;
    let mut n = 0;
    {
        let mut up = tx.prepare("UPDATE voice_learned SET enabled = ?1 WHERE phrase = ?2")?;
        for p in phrases {
            n += up.execute(params![on as i64, p])?;
        }
    }
    tx.commit()?;
    Ok(n)
}

/// Removes commands by phrase; returns how many went.
pub fn remove(c: &mut Connection, phrases: &[String]) -> AppResult<usize> {
    let tx = c.transaction()?;
    let mut n = 0;
    {
        let mut del = tx.prepare("DELETE FROM voice_learned WHERE phrase = ?1")?;
        for p in phrases {
            n += del.execute([p])?;
        }
    }
    tx.commit()?;
    Ok(n)
}

/// Counts one use of a command: `uses` + 1 and `lastUsed` now. False when there is no such command.
pub fn mark_used(c: &Connection, phrase: &str, at: i64) -> AppResult<bool> {
    let extra: Option<String> = c.query_row("SELECT extra FROM voice_learned WHERE phrase = ?1", [phrase], |r| r.get(0)).optional()?;
    let Some(extra) = extra else { return Ok(false) };
    let mut m: serde_json::Map<String, Value> = serde_json::from_str(&extra).unwrap_or_default();
    let uses = m.get("uses").and_then(Value::as_u64).unwrap_or(0) + 1;
    m.insert("uses".into(), uses.into());
    m.insert("lastUsed".into(), at.into());
    c.execute("UPDATE voice_learned SET extra = ?1 WHERE phrase = ?2", params![js(&m)?, phrase])?;
    Ok(true)
}

// ---------- what was said (for commands Omnex makes by itself) ----------

/// One thing said to voice control: what was heard, whether a command ran, and what it did.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Heard {
    pub at: i64,
    pub heard: String,
    pub ok: bool,
    pub plan: Vec<String>,
}

/// How long what was said is kept (on this computer only).
pub const HISTORY_DAYS: i64 = 90;

pub fn history_add(c: &Connection, h: &Heard) -> AppResult<()> {
    let heard: String = h.heard.chars().take(300).collect();
    let plan: Vec<String> = h.plan.iter().take(20).map(|p| p.chars().take(200).collect()).collect();
    c.execute("INSERT INTO voice_history (at, heard, ok, plan) VALUES (?1, ?2, ?3, ?4)", params![h.at, heard, h.ok as i64, js(&plan)?])?;
    c.execute("DELETE FROM voice_history WHERE at < ?1", [h.at - HISTORY_DAYS * 86_400_000])?;
    Ok(())
}

/// What was said since `since` (ms), oldest first.
pub fn history_since(c: &Connection, since: i64) -> AppResult<Vec<Heard>> {
    let mut st = c.prepare("SELECT at, heard, ok, plan FROM voice_history WHERE at >= ?1 ORDER BY at, id")?;
    let rows = st
        .query_map([since], |r| Ok(Heard { at: r.get(0)?, heard: r.get(1)?, ok: r.get::<_, i64>(2)? != 0, plan: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default() }))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// (all, switched on)
#[cfg(test)]
pub fn counts(c: &Connection) -> AppResult<(usize, usize)> {
    Ok(c.query_row("SELECT COUNT(*), COALESCE(SUM(enabled), 0) FROM voice_learned", [], |r| Ok((r.get::<_, i64>(0)? as usize, r.get::<_, i64>(1)? as usize)))?)
}

/// Just what opening one target needs: the switched-on commands that mention it, and the target and editor.
pub fn open_view(c: &Connection, target: &str, editor: Option<&str>) -> AppResult<LearnedStore> {
    let quoted = js(&target)?;
    let mut st = c.prepare("SELECT steps FROM voice_learned WHERE enabled = 1 AND instr(steps, ?1) > 0")?;
    let commands = st
        .query_map([&quoted], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|s| LearnedCommand { on: true, steps: serde_json::from_str(&s).unwrap_or_default(), ..Default::default() })
        .collect();
    let mut targets = BTreeMap::new();
    for id in [Some(target), editor].into_iter().flatten() {
        let t: Option<String> = c.query_row("SELECT target FROM voice_learned_targets WHERE id = ?1", [id], |r| r.get(0)).optional()?;
        if let Some(t) = t.and_then(|t| serde_json::from_str::<Target>(&t).ok()) {
            targets.insert(id.to_string(), t);
        }
    }
    Ok(LearnedStore { v: 1, commands, targets, scanned_at: 0 })
}

// ---------- the scan's saved state ----------

pub fn state_get(c: &Connection, k: &str) -> AppResult<Option<String>> {
    Ok(c.query_row("SELECT v FROM voice_scan_state WHERE k = ?1", [k], |r| r.get(0)).optional()?)
}

pub fn state_set(c: &Connection, k: &str, v: &str) -> AppResult<()> {
    c.execute("INSERT INTO voice_scan_state (k, v, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at", params![k, v, now()])?;
    Ok(())
}

pub fn state_del(c: &Connection, k: &str) -> AppResult<()> {
    c.execute("DELETE FROM voice_scan_state WHERE k = ?1", [k])?;
    Ok(())
}

/// The AI's checked suggestions for one finished batch.
pub fn ai_put(c: &Connection, batch: usize, found: &[Candidate]) -> AppResult<()> {
    c.execute("INSERT OR REPLACE INTO voice_scan_ai (batch, candidates) VALUES (?1, ?2)", params![batch as i64, js(&found)?])?;
    Ok(())
}

/// Every suggestion so far, in batch order.
pub fn ai_all(c: &Connection) -> AppResult<Vec<Candidate>> {
    let mut st = c.prepare("SELECT candidates FROM voice_scan_ai ORDER BY batch")?;
    let rows = st.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows.iter().flat_map(|r| serde_json::from_str::<Vec<Candidate>>(r).unwrap_or_default()).collect())
}

pub fn ai_clear(c: &Connection) -> AppResult<()> {
    c.execute("DELETE FROM voice_scan_ai", [])?;
    Ok(())
}
