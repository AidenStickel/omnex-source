//! Automation core (release 4.4): the Claude Auto-Resume idea rebuilt on the
//! Omnex gateway, using official APIs instead of desktop UI automation.
//!
//! Task states (handbook step 6.01): queued → ready → submitting → running →
//! completed, plus waiting_limit, paused, blocked, failed, cancelled and
//! unknown_submission. Every transition and attempt is persisted.
//!
//! Safety rules (handbook §03 and step 6):
//! - Automation is OFF and dry-run is ON by default.
//! - One worker, supervised, with a heartbeat (32).
//! - A task is bound to one conversation (2) and never submits while that
//!   conversation is streaming or was touched by the user in the last minute (10).
//! - Each submission is an attempt row written BEFORE the request. After a
//!   crash, an attempt with an unknown outcome becomes `unknown_submission`
//!   and is never repeated automatically (8).
//! - Rate limits and transient errors back off using provider retry-after (5).
//! - Every request passes the same offline / budget / privacy checks as chat.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::error::{AppError, AppResult};
use crate::gateway::{self, Pending, Streams};
use crate::providers::Finish;
use crate::storage::{new_id, now_ms, Db};

pub const CHANGED: &str = "omnex://automation-changed";
const TICK: Duration = Duration::from_secs(3);
const USER_IDLE_MS: i64 = 60_000;
const MAX_BACKOFF_MS: i64 = 30 * 60 * 1000;

pub const STATES: &[&str] = &[
    "queued",
    "ready",
    "submitting",
    "running",
    "completed",
    "waiting_limit",
    "paused",
    "blocked",
    "failed",
    "cancelled",
    "unknown_submission",
];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub project_id: String,
    pub conversation_id: Option<String>,
    pub title: String,
    pub prompt: String,
    pub provider_id: String,
    pub model: String,
    pub state: String,
    pub priority: i64,
    pub dry_run: bool,
    /// 5.12 (USE-16): "Run for real" was pressed, so it sends even with global dry run on
    /// (stored as dry_run = -1).
    pub force_real: bool,
    pub allow_sensitive: bool,
    pub max_attempts: i64,
    pub attempts: i64,
    pub max_continuations: i64,
    pub continuations: i64,
    pub verify_contains: Option<String>,
    pub verify_regex: Option<String>,
    pub verify_files: Option<String>,
    pub next_prompt: Option<String>,
    pub next_run_at: i64,
    pub last_error: Option<String>,
    pub status_note: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub completed_at: Option<i64>,
    pub conversation_was_set: bool,
    pub position: i64,
    /// Comma-separated task IDs that must complete first (13).
    pub depends_on: Option<String>,
    /// Earliest run time, ms (14). 0 = now.
    pub run_at: i64,
    /// hourly | daily | weekdays | weekly (15).
    pub recurrence: Option<String>,
    pub requires_approval: bool,
    pub approved: bool,
    pub checkpoint_to_memory: bool,
    /// N183: for a completed task, "pass" when its checks were set and passed, else "none" (shown as
    /// "No check"). Empty while it isn't completed.
    pub proof: String,
}

/// N183: the note of a task whose checks were set and passed.
pub const VERIFIED: &str = "Completed and verified.";
/// N183: the note of a task that completed with no checks set.
pub const NO_CHECK: &str = "Completed. No check was set.";

/// N183: a task shows Done with a green check only when its checks were set and passed.
pub fn proof_of(state: &str, has_checks: bool, note: Option<&str>) -> &'static str {
    match state {
        "completed" if has_checks && note == Some(VERIFIED) => "pass",
        "completed" => "none",
        _ => "",
    }
}

fn has_checks(contains: &Option<String>, regex: &Option<String>, files: &Option<String>) -> bool {
    [contains, regex, files].iter().any(|v| v.as_deref().is_some_and(|s| !s.trim().is_empty()))
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    pub id: String,
    pub task_id: String,
    pub attempt_no: i64,
    pub kind: String,
    pub state: String,
    pub message_id: Option<String>,
    pub stop_reason: Option<String>,
    pub error: Option<String>,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewTask {
    pub idempotency_key: String,
    pub project_id: String,
    pub conversation_id: Option<String>,
    pub title: String,
    pub prompt: String,
    pub provider_id: String,
    pub model: String,
    #[serde(default = "one")]
    pub priority: i64,
    #[serde(default = "yes")]
    pub dry_run: bool,
    #[serde(default = "three")]
    pub max_attempts: i64,
    #[serde(default = "two")]
    pub max_continuations: i64,
    pub verify_contains: Option<String>,
    pub verify_regex: Option<String>,
    pub verify_files: Option<String>,
    #[serde(default)]
    pub depends_on: Vec<String>,
    #[serde(default)]
    pub run_at: i64,
    #[serde(default)]
    pub recurrence: Option<String>,
    #[serde(default)]
    pub requires_approval: bool,
    #[serde(default)]
    pub checkpoint_to_memory: bool,
}
pub const RECURRENCES: &[&str] = &["hourly", "daily", "weekdays", "weekly"];

/// Next run for a recurring task, from the previous scheduled time (or now).
pub fn next_occurrence(recurrence: &str, from_ms: i64) -> Option<i64> {
    next_occurrence_after(recurrence, from_ms, now_ms())
}

/// 5.12 (USE-15): daily, weekday and weekly runs add calendar days and keep the local
/// clock time, so they stay at the same hour across daylight-saving changes.
pub fn next_occurrence_after(recurrence: &str, from_ms: i64, now: i64) -> Option<i64> {
    use chrono::{Datelike, Local, TimeZone, Weekday};
    let step = |ms: i64| -> Option<i64> {
        let from = Local.timestamp_millis_opt(ms).single()?;
        let (date, time) = (from.date_naive(), from.time());
        let local = |d: chrono::NaiveDate| {
            let at = d.and_time(time);
            // A clock time skipped by the spring change runs an hour later that day.
            at.and_local_timezone(Local).earliest().or_else(|| (at + chrono::Duration::hours(1)).and_local_timezone(Local).earliest()).map(|t| t.timestamp_millis())
        };
        match recurrence {
            "hourly" => Some(ms + 3_600_000),
            "daily" => local(date + chrono::Days::new(1)),
            "weekly" => local(date + chrono::Days::new(7)),
            "weekdays" => {
                let mut d = date + chrono::Days::new(1);
                while matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
                    d = d + chrono::Days::new(1);
                }
                local(d)
            }
            _ => None,
        }
    };
    // Never schedule in the past (e.g. after the PC was off for days).
    let mut n = step(from_ms)?;
    while n <= now {
        n = step(n)?;
    }
    Some(n)
}

fn one() -> i64 {
    1
}
fn two() -> i64 {
    2
}
fn three() -> i64 {
    3
}
fn yes() -> bool {
    true
}

/// Tasks this device may run: its own, or unowned ones from before sign-in.
/// Tasks synced from another computer are never sent from here.
const MINE: &str = "(device_id IS NULL OR device_id = (SELECT value FROM settings WHERE key = 'device.id'))";

const TASK_COLS: &str = "id, project_id, conversation_id, title, prompt, provider_id, model, state, priority, dry_run, allow_sensitive,
    max_attempts, attempts, max_continuations, continuations, verify_contains, verify_regex, verify_files, next_prompt,
    next_run_at, last_error, status_note, created_at, updated_at, completed_at, conversation_was_set,
    position, depends_on, run_at, recurrence, requires_approval, approved, checkpoint_to_memory";

fn row_task(r: &rusqlite::Row) -> rusqlite::Result<Task> {
    let mut t = row_task_fields(r)?;
    t.proof = proof_of(&t.state, has_checks(&t.verify_contains, &t.verify_regex, &t.verify_files), t.status_note.as_deref()).into();
    Ok(t)
}

fn row_task_fields(r: &rusqlite::Row) -> rusqlite::Result<Task> {
    Ok(Task {
        id: r.get(0)?,
        project_id: r.get(1)?,
        conversation_id: r.get(2)?,
        title: r.get(3)?,
        prompt: r.get(4)?,
        provider_id: r.get(5)?,
        model: r.get(6)?,
        state: r.get(7)?,
        priority: r.get(8)?,
        dry_run: r.get::<_, i64>(9)? > 0,
        force_real: r.get::<_, i64>(9)? < 0,
        allow_sensitive: r.get::<_, i64>(10)? != 0,
        max_attempts: r.get(11)?,
        attempts: r.get(12)?,
        max_continuations: r.get(13)?,
        continuations: r.get(14)?,
        verify_contains: r.get(15)?,
        verify_regex: r.get(16)?,
        verify_files: r.get(17)?,
        next_prompt: r.get(18)?,
        next_run_at: r.get(19)?,
        last_error: r.get(20)?,
        status_note: r.get(21)?,
        created_at: r.get(22)?,
        updated_at: r.get(23)?,
        completed_at: r.get(24)?,
        conversation_was_set: r.get::<_, i64>(25)? != 0,
        position: r.get(26)?,
        depends_on: r.get(27)?,
        run_at: r.get(28)?,
        recurrence: r.get(29)?,
        requires_approval: r.get::<_, i64>(30)? != 0,
        approved: r.get::<_, i64>(31)? != 0,
        checkpoint_to_memory: r.get::<_, i64>(32)? != 0,
        proof: String::new(),
    })
}

// ---------- pure decision helpers (unit-tested) ----------

/// Exponential backoff for retryable errors, honoring provider retry-after.
pub fn backoff_ms(attempt_no: i64, retry_after_secs: Option<u64>) -> i64 {
    if let Some(s) = retry_after_secs {
        return ((s as i64) * 1000).clamp(1_000, MAX_BACKOFF_MS);
    }
    let base = 30_000i64.saturating_mul(1i64 << (attempt_no.clamp(1, 10) - 1));
    base.min(MAX_BACKOFF_MS)
}

/// Smart Continuation Prompt (7) from confirmed progress.
pub fn continuation_prompt(partial: &str) -> String {
    let tail: String = partial.chars().rev().take(300).collect::<Vec<_>>().into_iter().rev().collect();
    format!(
        "Your previous reply stopped at the output limit. Continue exactly where you left off. \
         Do not repeat anything already written. Your last confirmed text ended with:\n«{tail}»"
    )
}

/// Task Verification (9). Returns the unmet criteria (empty = passed).
pub fn verify(task: &Task, answer: &str) -> Vec<String> {
    let mut unmet = Vec::new();
    if let Some(needle) = task.verify_contains.as_deref().map(str::trim).filter(|s| !s.is_empty())
        && !answer.to_lowercase().contains(&needle.to_lowercase())
    {
        unmet.push(format!("the answer must contain \"{needle}\""));
    }
    if let Some(pat) = task.verify_regex.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        match regex::Regex::new(pat) {
            Ok(re) if !re.is_match(answer) => unmet.push(format!("the answer must match /{pat}/")),
            Err(_) => unmet.push(format!("invalid check pattern /{pat}/")),
            _ => {}
        }
    }
    for path in task.verify_files.as_deref().unwrap_or("").lines().map(str::trim).filter(|p| !p.is_empty()) {
        let ok = std::fs::metadata(path)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .is_some_and(|t| t.as_millis() as i64 >= task.created_at);
        if !ok {
            unmet.push(format!("the file {path} must exist and be updated after the task was created"));
        }
    }
    unmet
}

pub fn retry_prompt(unmet: &[String]) -> String {
    format!(
        "Your previous answer did not meet these requirements: {}. Please complete the task so that it does.",
        unmet.join("; ")
    )
}

// ---------- persistence ----------

impl Db {
    pub fn tasks(&self) -> AppResult<Vec<Task>> {
        self.with_conn(|c| {
            let mut st = c.prepare(&format!(
                "SELECT {TASK_COLS} FROM tasks ORDER BY CASE state WHEN 'running' THEN 0 WHEN 'submitting' THEN 0 WHEN 'unknown_submission' THEN 1
                   WHEN 'blocked' THEN 1 WHEN 'ready' THEN 2 WHEN 'queued' THEN 2 WHEN 'waiting_limit' THEN 3 WHEN 'paused' THEN 4 ELSE 5 END,
                   priority DESC, created_at DESC LIMIT 500"
            ))?;
            // 5.12 (USE-29): open tasks come first; only the newest finished ones fill up to 500.
            let rows = st.query_map([], row_task)?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn task(&self, id: &str) -> AppResult<Task> {
        self.with_conn(|c| {
            c.query_row(&format!("SELECT {TASK_COLS} FROM tasks WHERE id = ?1"), [id], row_task)
                .optional()?
                .ok_or_else(|| AppError::NotFound("task".into()))
        })
    }

    /// Creates a task. The idempotency key makes double submissions return the existing task.
    pub fn task_create(&self, t: &NewTask) -> AppResult<Task> {
        // 2026-12-28: a task on Smart pick runs on the local smart model (Argus → Mind), fixed when it is created.
        let resolved;
        let t = if t.provider_id == crate::providers::SMART_PICK_PROVIDER {
            let (provider_id, model) = crate::providers::resolve_smart(&t.provider_id, &t.model, |k| self.setting_get(k).ok().flatten(), true);
            resolved = NewTask { provider_id, model, ..t.clone() };
            &resolved
        } else {
            t
        };
        let title = t.title.trim();
        let prompt = t.prompt.trim();
        if prompt.is_empty() {
            return Err(AppError::Invalid("A task needs a prompt (blank prompts are rejected).".into()));
        }
        if title.is_empty() || title.chars().count() > 200 || prompt.chars().count() > 100_000 {
            return Err(AppError::Invalid("Title must be 1-200 characters and the prompt under 100,000.".into()));
        }
        if t.idempotency_key.trim().is_empty() {
            return Err(AppError::Invalid("Missing idempotency key.".into()));
        }
        if let Some(r) = &t.recurrence
            && !RECURRENCES.contains(&r.as_str())
        {
            return Err(AppError::Invalid("Unknown repeat option.".into()));
        }
        for dep in &t.depends_on {
            self.task(dep).map_err(|_| AppError::Invalid("A task it depends on no longer exists.".into()))?;
        }
        if crate::providers::def(&t.provider_id).is_none() || t.model.trim().is_empty() {
            return Err(AppError::Invalid(if crate::providers::is_removed(&t.provider_id) {
                crate::providers::unknown_message(&t.provider_id)
            } else {
                "Choose a model for the task.".into()
            }));
        }
        if let Some(r) = t.verify_regex.as_deref().filter(|r| !r.trim().is_empty()) {
            regex::Regex::new(r).map_err(|e| AppError::Invalid(format!("Invalid check pattern: {e}")))?;
        }
        self.project(&t.project_id)?;
        if let Some(cid) = &t.conversation_id {
            let conv = self.conversation(cid)?;
            if conv.project_id != t.project_id {
                return Err(AppError::Invalid("That conversation belongs to another project.".into()));
            }
        }
        let existing: Option<String> = self.with_conn(|c| Ok(c.query_row("SELECT id FROM tasks WHERE idempotency_key = ?1", [&t.idempotency_key], |r| r.get(0)).optional()?))?;
        if let Some(id) = existing {
            return self.task(&id);
        }
        let id = new_id();
        let now = now_ms();
        self.with_conn(|c| {
            let position: i64 = c.query_row("SELECT COALESCE(MAX(position), 0) + 1 FROM tasks", [], |r| r.get(0))?;
            let deps = if t.depends_on.is_empty() { None } else { Some(t.depends_on.join(",")) };
            c.execute(
                "INSERT INTO tasks (id, project_id, conversation_id, conversation_was_set, title, prompt, provider_id, model, state, priority, dry_run,
                    idempotency_key, max_attempts, max_continuations, verify_contains, verify_regex, verify_files, next_run_at, created_at, updated_at,
                    position, depends_on, run_at, recurrence, requires_approval, checkpoint_to_memory, device_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'queued', ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 0, ?17, ?17, ?18, ?19, ?20, ?21, ?22, ?23,
                         (SELECT value FROM settings WHERE key = 'device.id'))",
                params![
                    id,
                    t.project_id,
                    t.conversation_id,
                    t.conversation_id.is_some() as i64,
                    title,
                    prompt,
                    t.provider_id,
                    t.model,
                    t.priority.clamp(0, 3),
                    t.dry_run as i64,
                    t.idempotency_key,
                    t.max_attempts.clamp(1, 10),
                    t.max_continuations.clamp(0, 10),
                    t.verify_contains,
                    t.verify_regex,
                    t.verify_files,
                    now,
                    position,
                    deps,
                    t.run_at.max(0),
                    t.recurrence,
                    t.requires_approval as i64,
                    t.checkpoint_to_memory as i64
                ],
            )?;
            Ok(())
        })?;
        self.task_event(&id, "created", title)?;
        self.task(&id)
    }

    fn task_event(&self, id: &str, what: &str, detail: &str) -> AppResult<()> {
        self.audit(&format!("task.{what}"), &format!("{id}: {detail}"))
    }

    /// Generic guarded transition: only applies when the current state is in `from`.
    pub fn task_transition(&self, id: &str, from: &[&str], to: &str, note: Option<&str>, error: Option<&str>, next_run_at: Option<i64>) -> AppResult<bool> {
        debug_assert!(STATES.contains(&to));
        let placeholders = from.iter().map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        let now = now_ms();
        let n = self.with_conn(|c| {
            Ok(c.execute(
                &format!(
                    "UPDATE tasks SET state = ?2, status_note = COALESCE(?3, status_note), last_error = ?4,
                        next_run_at = COALESCE(?5, next_run_at), updated_at = ?6,
                        completed_at = CASE WHEN ?2 IN ('completed','cancelled','failed') THEN ?6 ELSE completed_at END
                     WHERE id = ?1 AND state IN ({placeholders})"
                ),
                params![id, to, note, error, next_run_at, now],
            )?)
        })?;
        if n > 0 {
            self.task_event(id, to, note.or(error).unwrap_or(""))?;
        }
        Ok(n > 0)
    }

    pub fn task_set(&self, id: &str, sets: &str, p: &[&dyn rusqlite::ToSql]) -> AppResult<()> {
        self.with_conn(|c| {
            let sql = format!("UPDATE tasks SET {sets}, updated_at = {} WHERE id = ?1", now_ms());
            let mut all: Vec<&dyn rusqlite::ToSql> = vec![&id];
            all.extend_from_slice(p);
            c.execute(&sql, all.as_slice())?;
            Ok(())
        })
    }

    /// Writes the attempt row and moves the task to `submitting` in one transaction
    /// BEFORE anything is sent. Returns None if another tick already took the task.
    pub fn attempt_begin(&self, task_id: &str, kind: &str) -> AppResult<Option<Attempt>> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            let n = tx.execute(
                "UPDATE tasks SET state = 'submitting', attempts = attempts + 1, updated_at = ?2
                 WHERE id = ?1 AND state IN ('queued','ready','waiting_limit')",
                params![task_id, now_ms()],
            )?;
            if n == 0 {
                return Ok(None);
            }
            let attempt_no: i64 = tx.query_row("SELECT attempts FROM tasks WHERE id = ?1", [task_id], |r| r.get(0))?;
            let a = Attempt {
                id: new_id(),
                task_id: task_id.into(),
                attempt_no,
                kind: kind.into(),
                state: "submitting".into(),
                message_id: None,
                stop_reason: None,
                error: None,
                input_tokens: None,
                output_tokens: None,
                started_at: now_ms(),
                finished_at: None,
            };
            tx.execute(
                "INSERT INTO task_attempts (id, task_id, attempt_no, kind, state, started_at) VALUES (?1, ?2, ?3, ?4, 'submitting', ?5)",
                params![a.id, task_id, attempt_no, kind, a.started_at],
            )?;
            tx.commit()?;
            Ok(Some(a))
        })
    }

    pub fn attempt_running(&self, attempt_id: &str, task_id: &str, message_id: &str) -> AppResult<()> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            tx.execute("UPDATE task_attempts SET state = 'running', message_id = ?2 WHERE id = ?1", params![attempt_id, message_id])?;
            tx.execute("UPDATE tasks SET state = 'running', updated_at = ?2 WHERE id = ?1", params![task_id, now_ms()])?;
            tx.commit()?;
            Ok(())
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn attempt_finish(&self, attempt_id: &str, state: &str, stop_reason: Option<&str>, error: Option<&str>, input: Option<u64>, output: Option<u64>) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute(
                "UPDATE task_attempts SET state = ?2, stop_reason = ?3, error = ?4, input_tokens = ?5, output_tokens = ?6, finished_at = ?7 WHERE id = ?1",
                params![attempt_id, state, stop_reason, error, input.map(|x| x as i64), output.map(|x| x as i64), now_ms()],
            )?;
            Ok(())
        })
    }

    pub fn attempts(&self, task_id: &str) -> AppResult<Vec<Attempt>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, task_id, attempt_no, kind, state, message_id, stop_reason, error, input_tokens, output_tokens, started_at, finished_at
                 FROM task_attempts WHERE task_id = ?1 ORDER BY started_at DESC",
            )?;
            let rows = st
                .query_map([task_id], |r| {
                    Ok(Attempt {
                        id: r.get(0)?,
                        task_id: r.get(1)?,
                        attempt_no: r.get(2)?,
                        kind: r.get(3)?,
                        state: r.get(4)?,
                        message_id: r.get(5)?,
                        stop_reason: r.get(6)?,
                        error: r.get(7)?,
                        input_tokens: r.get(8)?,
                        output_tokens: r.get(9)?,
                        started_at: r.get(10)?,
                        finished_at: r.get(11)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Crash recovery: anything mid-submission at startup has an unknown
    /// outcome. It is never retried automatically; the user reconciles it.
    pub fn automation_recover(&self) -> AppResult<usize> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            tx.execute(
                &format!("UPDATE task_attempts SET state = 'unknown', finished_at = ?1 WHERE state IN ('submitting','running') AND task_id IN (SELECT id FROM tasks WHERE {MINE})"),
                [now_ms()],
            )?;
            let n = tx.execute(
                &format!("UPDATE tasks SET state = 'unknown_submission', status_note = 'Omnex closed while this task was being sent. Check the conversation, then Retry or Mark done.', updated_at = ?1
                 WHERE state IN ('submitting','running') AND {MINE}"),
                [now_ms()],
            )?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// The next runnable task: due (next_run_at and run_at), every dependency
    /// completed (13), ordered by priority then queue position (11, 12).
    pub fn next_due_task(&self) -> AppResult<Option<Task>> {
        // 5.12 (USE-19): page through the due tasks, so 50 tasks waiting on a dependency
        // can't hide a runnable one further down.
        const PAGE: i64 = 50;
        let now = now_ms();
        for page in 0.. {
            let candidates: Vec<Task> = self.with_conn(|c| {
                let mut st = c.prepare(&format!(
                    "SELECT {TASK_COLS} FROM tasks WHERE state IN ('queued','ready','waiting_limit') AND next_run_at <= ?1 AND run_at <= ?1 AND {MINE}
                     ORDER BY priority DESC, position, created_at LIMIT ?2 OFFSET ?3"
                ))?;
                let rows = st.query_map(params![now, PAGE, page * PAGE], row_task)?.collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            })?;
            let last = (candidates.len() as i64) < PAGE;
            for t in candidates {
                if self.deps_done(&t)? {
                    return Ok(Some(t));
                }
            }
            if last {
                break;
            }
        }
        Ok(None)
    }

    /// True when every dependency is completed. A cancelled or failed
    /// dependency blocks the task (it will never become runnable on its own).
    pub fn deps_done(&self, t: &Task) -> AppResult<bool> {
        let Some(deps) = t.depends_on.as_deref().filter(|d| !d.is_empty()) else { return Ok(true) };
        for id in deps.split(',') {
            match self.task(id.trim()) {
                Ok(d) if d.state == "completed" => {}
                Ok(d) if d.state == "failed" || d.state == "cancelled" => {
                    self.task_transition(&t.id, &["queued", "ready", "waiting_limit"], "blocked", Some(&format!("Depends on \"{}\", which {}.", d.title, d.state)), None, None)?;
                    return Ok(false);
                }
                Ok(_) => return Ok(false),
                Err(_) => return Ok(true), // dependency deleted: don't block forever
            }
        }
        Ok(true)
    }

    /// Moves a task up or down in the queue (11).
    pub fn task_move(&self, id: &str, up: bool) -> AppResult<()> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            let pos: i64 = tx.query_row("SELECT position FROM tasks WHERE id = ?1", [id], |r| r.get(0))?;
            let other: Option<(String, i64)> = tx
                .query_row(
                    if up {
                        "SELECT id, position FROM tasks WHERE position < ?1 AND state NOT IN ('completed','cancelled') ORDER BY position DESC LIMIT 1"
                    } else {
                        "SELECT id, position FROM tasks WHERE position > ?1 AND state NOT IN ('completed','cancelled') ORDER BY position LIMIT 1"
                    },
                    [pos],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            if let Some((oid, opos)) = other {
                tx.execute("UPDATE tasks SET position = ?2 WHERE id = ?1", params![id, opos])?;
                tx.execute("UPDATE tasks SET position = ?2 WHERE id = ?1", params![oid, pos])?;
            }
            tx.commit()?;
            Ok(())
        })
    }

    /// Recurring tasks (15): clone a finished run with the next schedule.
    pub fn task_schedule_next(&self, t: &Task) -> AppResult<Option<String>> {
        let Some(rec) = t.recurrence.as_deref() else { return Ok(None) };
        // 5.12 (USE-05): one next occurrence per run, whichever final state it reached first.
        let existing: Option<String> = self.with_conn(|c| {
            Ok(c.query_row("SELECT id FROM tasks WHERE substr(idempotency_key, 1, length(?1) + 1) = ?1 || ':'", [&t.id], |r| r.get(0)).optional()?)
        })?;
        if existing.is_some() {
            return Ok(existing);
        }
        let Some(next) = next_occurrence(rec, t.run_at.max(t.created_at)) else { return Ok(None) };
        let n = NewTask {
            idempotency_key: format!("{}:{}", t.id, next),
            project_id: t.project_id.clone(),
            conversation_id: None,
            title: t.title.clone(),
            prompt: t.prompt.clone(),
            provider_id: t.provider_id.clone(),
            model: t.model.clone(),
            priority: t.priority,
            dry_run: t.dry_run,
            max_attempts: t.max_attempts,
            max_continuations: t.max_continuations,
            verify_contains: t.verify_contains.clone(),
            verify_regex: t.verify_regex.clone(),
            verify_files: t.verify_files.clone(),
            depends_on: vec![],
            run_at: next,
            recurrence: Some(rec.to_string()),
            requires_approval: t.requires_approval,
            checkpoint_to_memory: t.checkpoint_to_memory,
        };
        Ok(Some(self.task_create(&n)?.id))
    }

    /// 5.12 (USE-08): Retry / Run again start fresh: attempts, continuations, the
    /// follow-up prompt and the last error are cleared with the state change.
    pub fn task_retry(&self, id: &str, from: &[&str], note: &str) -> AppResult<bool> {
        let placeholders = from.iter().map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        let n = self.with_conn(|c| {
            Ok(c.execute(
                &format!(
                    "UPDATE tasks SET state = 'ready', attempts = 0, continuations = 0, next_prompt = NULL, last_error = NULL,
                        status_note = ?2, next_run_at = 0, updated_at = ?3 WHERE id = ?1 AND state IN ({placeholders})"
                ),
                params![id, note, now_ms()],
            )?)
        })?;
        if n > 0 {
            self.task_event(id, "ready", note)?;
        }
        Ok(n > 0)
    }

    /// 5.12 (USE-03): approval only applies to a task that can still be approved.
    pub fn task_approve(&self, id: &str) -> AppResult<bool> {
        let n = self.with_conn(|c| {
            Ok(c.execute(
                "UPDATE tasks SET approved = 1, updated_at = ?2 WHERE id = ?1 AND state IN ('blocked','paused','queued','ready')",
                params![id, now_ms()],
            )?)
        })?;
        Ok(n > 0 && self.task_transition(id, &["blocked", "paused", "queued", "ready"], "ready", Some("Approved by you; sending next."), None, Some(0))?)
    }

    /// 5.12 (USE-29): task counts per state without loading every prompt.
    pub fn task_counts(&self) -> AppResult<HashMap<String, i64>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT state, COUNT(*) FROM tasks GROUP BY state")?;
            let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?.collect::<Result<HashMap<_, _>, _>>()?;
            Ok(rows)
        })
    }

    /// 5.12 (USE-29): finished occurrences of recurring tasks older than 30 days are removed
    /// (the newest occurrence of each series stays, it carries the schedule).
    pub fn tasks_prune(&self) -> AppResult<usize> {
        let cutoff = now_ms() - 30 * 86_400_000;
        self.with_conn(|c| {
            Ok(c.execute(
                &format!(
                    "DELETE FROM tasks WHERE recurrence IS NOT NULL AND state IN ('completed','cancelled','failed') AND completed_at < ?1 AND {MINE}
                       AND EXISTS (SELECT 1 FROM tasks n WHERE substr(n.idempotency_key, 1, length(tasks.id) + 1) = tasks.id || ':')"
                ),
                [cutoff],
            )?)
        })
    }
}

// ---------- worker ----------

#[derive(Default)]
pub struct Automation {
    pub heartbeat: AtomicI64,
    pub ticks: AtomicI64,
    pub restarts: AtomicI64,
    pub busy: AtomicBool,
    pub last_error: Mutex<Option<String>>,
    /// conversation ID → last time the user typed or sent there.
    pub user_activity: Mutex<HashMap<String, i64>>,
    pub current_stream: Mutex<Option<String>>,
    /// 5.12 (USE-06): other Omnex-started streams (scheduled prompts) Emergency stop cancels.
    pub bg_streams: Mutex<std::collections::HashSet<String>>,
}

/// 5.12 (USE-06): set by Emergency stop and cleared when Automation is turned back on.
/// Scheduled prompts, exports, workflow schedules and browser schedules check it.
pub const HALTED: &str = "automation.halted";
pub fn halted(db: &Db) -> bool {
    setting_on(db, HALTED, false)
}

pub fn bg_stream_started(app: &AppHandle, stream_id: &str) {
    if let Some(a) = app.try_state::<Automation>() {
        a.bg_streams.lock().unwrap_or_else(|p| p.into_inner()).insert(stream_id.to_string());
    }
}

pub fn bg_stream_done(app: &AppHandle, stream_id: &str) {
    if let Some(a) = app.try_state::<Automation>() {
        a.bg_streams.lock().unwrap_or_else(|p| p.into_inner()).remove(stream_id);
    }
}

fn setting_on(db: &Db, key: &str, default: bool) -> bool {
    match db.setting_get(key).ok().flatten().as_deref() {
        Some("1") => true,
        Some("0") => false,
        _ => default,
    }
}

pub fn enabled(db: &Db) -> bool {
    setting_on(db, "automation.enabled", false)
}
pub fn global_dry_run(db: &Db) -> bool {
    setting_on(db, "automation.dryRun", true)
}

fn notify(app: &AppHandle) {
    let _ = app.emit(CHANGED, ());
}

/// Tells the Automation page the queue changed (used by autopilot).
pub fn notify_changed(app: &AppHandle) {
    notify(app);
}

/// Starts the supervised worker loop (one instance per app).
pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(TICK).await;
            let auto = app.state::<Automation>();
            auto.heartbeat.store(now_ms(), Ordering::SeqCst);
            auto.ticks.fetch_add(1, Ordering::SeqCst);
            crate::limits::tick(&app);
            crate::usage::tick(&app.state::<Db>());
            // 5.9: once a minute (the loop ticks every 3 seconds): reminders, Drive sync, schedules,
            // local model updates and the heat watch.
            if auto.ticks.load(Ordering::SeqCst) % 20 == 0 {
                crate::handoff::reimport_tick(&app);
                crate::gdrive::tick(&app);
                crate::routine::tick(&app);
                crate::localtools::update_tick(&app);
                crate::localtools::tick(&app);
                crate::onepress::service::tick(&app);
            }
            if auto.ticks.load(Ordering::SeqCst) % 1200 == 1 {
                let _ = app.state::<Db>().tasks_prune(); // about once an hour
            }
            let db = app.state::<Db>();
            if !enabled(&db) || auto.busy.load(Ordering::SeqCst) {
                continue;
            }
            let task = match db.next_due_task() {
                Ok(Some(t)) => t,
                Ok(None) => continue,
                Err(e) => {
                    *auto.last_error.lock().unwrap_or_else(|p| p.into_inner()) = Some(e.to_string());
                    continue;
                }
            };
            auto.busy.store(true, Ordering::SeqCst);
            // Each task runs in its own spawned future; a panic there is caught
            // by the JoinHandle (supervision). 5.12 (USE-12): a separate supervisor
            // awaits it, so this loop keeps ticking (schedules, resets, heat watch)
            // while a task runs; `busy` keeps it to one task at a time.
            let app2 = app.clone();
            let tid = task.id.clone();
            let handle = tauri::async_runtime::spawn(async move { process(&app2, task).await });
            let app3 = app.clone();
            tauri::async_runtime::spawn(async move {
                let res = handle.await;
                let auto = app3.state::<Automation>();
                let db = app3.state::<Db>();
                match res {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) => {
                        *auto.last_error.lock().unwrap_or_else(|p| p.into_inner()) = Some(e.to_string());
                        let _ = db.task_transition(&tid, &["queued", "ready", "waiting_limit", "submitting", "running"], "blocked", None, Some(&e.to_string()), None);
                    }
                    Err(e) => {
                        auto.restarts.fetch_add(1, Ordering::SeqCst);
                        *auto.last_error.lock().unwrap_or_else(|p| p.into_inner()) = Some(format!("worker task crashed: {e}"));
                        let _ = db.automation_recover();
                    }
                }
                auto.busy.store(false, Ordering::SeqCst);
                notify(&app3);
            });
        }
    });
}

/// Runs one step of one task. Every exit path leaves the task in a defined state.
async fn process(app: &AppHandle, task: Task) -> AppResult<()> {
    let db = app.state::<Db>();
    let auto = app.state::<Automation>();
    let streams = app.state::<Streams>();

    // Conversation Lock (2): a task is bound to one conversation for its whole life.
    let conversation_id = match &task.conversation_id {
        Some(c) => c.clone(),
        None if task.conversation_was_set || task.attempts > 0 => {
            db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some("Its locked conversation was deleted."), None, None)?;
            return Ok(());
        }
        None => {
            let c = db.conversation_create_in(&task.project_id, &task.provider_id, &task.model)?;
            db.conversation_rename(&c.id, &format!("⟳ {}", task.title))?;
            db.task_set(&task.id, "conversation_id = ?2, conversation_was_set = 1", &[&c.id])?;
            let _ = app.emit(crate::gateway::CONVERSATION_UPDATED, serde_json::json!({ "conversationId": c.id }));
            c.id
        }
    };
    if db.conversation(&conversation_id).is_err() {
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some("Its locked conversation was deleted."), None, None)?;
        return Ok(());
    }

    // Smart Idle Detection (10).
    let last_user = auto.user_activity.lock().unwrap_or_else(|p| p.into_inner()).get(&conversation_id).copied().unwrap_or(0);
    if streams.active_in(&conversation_id) || now_ms() - last_user < USER_IDLE_MS {
        db.task_set(&task.id, "status_note = ?2, next_run_at = ?3", &[&"Waiting: you're using that conversation.", &(now_ms() + 15_000)])?;
        return Ok(());
    }

    // Usage limits (N11, 22): never send while the provider is out of usage.
    if let Some(l) = db.limit_get(&task.provider_id)?
        && l.reset_at > now_ms()
    {
        let note = format!(
            "Out of usage until {} ({}). Resumes automatically.",
            fmt_time(l.reset_at),
            if l.exact { "time stated by the provider" } else { "estimated" }
        );
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "waiting_limit", Some(&note), None, Some(l.reset_at + 30_000))?;
        return Ok(());
    }

    // Local AI skills: a skill set to run when the PC is idle waits until it is (checked every 10 minutes).
    if let Some(note) = crate::local_skills::idle_wait(&task.prompt) {
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "waiting_limit", Some(&note), None, Some(now_ms() + 600_000))?;
        return Ok(());
    }
    let prompt = task.next_prompt.clone().unwrap_or_else(|| task.prompt.clone());
    let kind = if task.next_prompt.is_some() { if task.continuations > 0 { "continue" } else { "retry" } } else { "submit" };
    let plan = gateway::build_plan(app, &conversation_id, &task.provider_id, &task.model, Some(Pending { text: &prompt, attachment_ids: &[] }))?;

    // Policy gates — same checks as chat.
    if let Some(reason) = &plan.preflight.blocked {
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some(reason), None, None)?;
        return Ok(());
    }
    if plan.preflight.needs_consent && !task.allow_sensitive {
        let kinds: Vec<String> = plan.preflight.findings.iter().map(|f| f.label.clone()).collect();
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some(&format!("Needs approval: would send {} to a cloud model.", kinds.join(", "))), None, None)?;
        return Ok(());
    }
    // Context Window Monitor (6).
    let ctx = plan.preflight.context.context_tokens.max(1);
    if plan.preflight.est_input_tokens * 100 / ctx >= 95 && !plan.preflight.context.summary_used {
        db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some("The conversation is nearly at the model's context limit. Summarize it (≡ Summary) or choose a larger-context model, then resume."), None, None)?;
        return Ok(());
    }

    // Dry Run Mode (33): record exactly what would happen; send nothing.
    // 5.12 (USE-16): "Run for real" (force_real) sends even with global dry run on.
    if task.dry_run || (global_dry_run(&db) && !task.force_real) {
        let Some(a) = db.attempt_begin(&task.id, "dry_run")? else { return Ok(()) };
        let mut note = format!(
            "Dry run: would send ~{} tokens ({} messages{}) to {} in the locked conversation.{} Press Run for real to send it.",
            plan.preflight.est_input_tokens,
            plan.preflight.context.messages_sent,
            if plan.preflight.est_cost_usd.is_some() { format!(", est. ${:.4}", plan.preflight.est_cost_usd.unwrap_or(0.0)) } else { String::new() },
            task.model,
            if global_dry_run(&db) && !task.dry_run { " Global dry run is on (Automation page)." } else { "" }
        );
        db.attempt_finish(&a.id, "dry_run", None, None, None, None)?;
        note.push_str(&series_note(&db, &task));
        db.task_transition(&task.id, &["submitting"], "completed", Some(&note), None, None)?;
        return Ok(());
    }

    // Per-Task Cost Cap (F53): pause for approval when this send would exceed it.
    if !task.approved {
        let cap = db.task_cost_cap(&task.id)?;
        if cap.is_some() {
            let spent = db.task_spent(&task.id, &task.provider_id, &task.model)?;
            if crate::usage::over_cap(cap, spent, plan.preflight.est_cost_usd) {
                let note = format!(
                    "Waiting for your approval: this send (~${:.4}) would bring the task to ${:.4}, above its ${:.2} cap.",
                    plan.preflight.est_cost_usd.unwrap_or(0.0),
                    spent + plan.preflight.est_cost_usd.unwrap_or(0.0),
                    cap.unwrap_or(0.0)
                );
                if db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some(&note), None, None)? {
                    task_notice("Task reached its cost cap", &task.title, &task.provider_id);
                }
                return Ok(());
            }
        }
    }

    // Task Approval Gate (20): pause before every real send until approved.
    if task.requires_approval && !task.approved {
        if db.task_transition(&task.id, &["queued", "ready", "waiting_limit"], "blocked", Some("Waiting for your approval before sending."), None, None)? {
            task_notice("Task needs your approval", &task.title, &task.provider_id);
        }
        return Ok(());
    }

    // 5.12 (USE-06): the stream id is known before the attempt row is written, so an
    // Emergency stop from here on cancels it.
    let stream_id = new_id();
    *auto.current_stream.lock().unwrap_or_else(|p| p.into_inner()) = Some(stream_id.clone());
    // Duplicate Prevention (8): attempt row + 'submitting' committed before sending.
    let Some(a) = db.attempt_begin(&task.id, kind)? else {
        *auto.current_stream.lock().unwrap_or_else(|p| p.into_inner()) = None;
        return Ok(());
    };
    if !enabled(&db) {
        // Stopped between picking the task and sending: send nothing.
        *auto.current_stream.lock().unwrap_or_else(|p| p.into_inner()) = None;
        db.attempt_finish(&a.id, "cancelled", Some("cancelled"), None, None, None)?;
        db.task_set(&task.id, "attempts = MAX(attempts - 1, 0)", &[])?;
        db.task_transition(&task.id, &["submitting"], "paused", Some("Stopped (emergency stop or Automation off) before sending."), None, None)?;
        return Ok(());
    }
    if task.requires_approval || task.approved {
        db.task_set(&task.id, "approved = 0", &[])?; // one approval = one send (also for cost caps)
    }
    let ex = db.begin_exchange(&conversation_id, Some(&prompt), &[], &task.provider_id, &task.model)?;
    db.attempt_running(&a.id, &task.id, &ex.assistant.id)?;
    notify(app);
    let sink: gateway::Sink = Arc::new(|_| {});
    let res = gateway::run(app, plan, conversation_id.clone(), ex.assistant.id.clone(), stream_id, sink).await;
    *auto.current_stream.lock().unwrap_or_else(|p| p.into_inner()) = None;

    let (inp, out) = (res.usage.input_tokens, res.usage.output_tokens);
    match (res.finish, res.error) {
        // 5.12 (USE-14): out of usage is checked first and doesn't use up an attempt,
        // so a task that hits its limit on the last attempt waits for the reset.
        (_, Some(e)) if e.is_retryable() && crate::limits::is_limit(&e) => {
            db.attempt_finish(&a.id, "failed", None, Some(&e.message()), inp, out)?;
            // Out of usage: wait for the reset the provider stated (or an estimate).
            let reset = crate::limits::record(&db, &task.provider_id, &e);
            let exact = db.limit_get(&task.provider_id)?.is_some_and(|l| l.exact);
            crate::notify::push("task", "Out of usage", &format!("{} resumes at {} ({}).", task.title, fmt_time(reset), if exact { "stated" } else { "estimated" }), Some(&task.provider_id), Some(reset));
            let note = format!("Out of usage until {}. Resumes automatically.", fmt_time(reset));
            db.task_transition(&task.id, &["running"], "waiting_limit", Some(&note), Some(&e.message()), Some(now_ms() + (reset - now_ms()).max(1_000) + 30_000))?;
            db.task_set(&task.id, "next_prompt = ?2, attempts = MAX(attempts - 1, 0)", &[&prompt])?;
        }
        // Automatic Error Recovery (5) + waiting for availability (1).
        (_, Some(e)) if e.is_retryable() => {
            db.attempt_finish(&a.id, "failed", None, Some(&e.message()), inp, out)?;
            if task.attempts + 1 >= task.max_attempts {
                let note = format!("Gave up after the maximum attempts.{}", series_note(&db, &task));
                db.task_transition(&task.id, &["running"], "failed", Some(&note), Some(&e.message()), None)?;
                task_notice("Task failed", &task.title, &task.provider_id);
            } else {
                let w = backoff_ms(task.attempts + 1, None);
                let note = format!("Waiting {}s before retrying (backoff).", w / 1000);
                db.task_transition(&task.id, &["running"], "waiting_limit", Some(&note), Some(&e.message()), Some(now_ms() + w))?;
                // The failed exchange is not repeated verbatim in history.
                db.task_set(&task.id, "next_prompt = ?2", &[&prompt])?;
            }
        }
        (_, Some(e)) => {
            db.attempt_finish(&a.id, "failed", None, Some(&e.message()), inp, out)?;
            let note = series_note(&db, &task);
            db.task_transition(&task.id, &["running"], "failed", (!note.is_empty()).then_some(note.trim()), Some(&e.message()), None)?;
            task_notice("Task failed", &task.title, &task.provider_id);
        }
        (Some(Finish::Cancelled), None) => {
            db.attempt_finish(&a.id, "cancelled", Some("cancelled"), None, inp, out)?;
            db.task_transition(&task.id, &["running"], "paused", Some("Stopped (emergency stop or user)."), None, None)?;
        }
        (Some(Finish::Refusal), None) => {
            db.attempt_finish(&a.id, "failed", Some("refusal"), Some("The model declined."), inp, out)?;
            let note = series_note(&db, &task);
            db.task_transition(&task.id, &["running"], "failed", (!note.is_empty()).then_some(note.trim()), Some("The model declined this task."), None)?;
            task_notice("Task failed", &format!("{}: the model declined.", task.title), &task.provider_id);
        }
        // Intelligent Completion Detection (3) → Smart Continuation (7).
        (Some(Finish::Length), None) => {
            db.attempt_finish(&a.id, "partial", Some("length"), None, inp, out)?;
            if task.continuations < task.max_continuations {
                let cp = continuation_prompt(&res.text);
                db.task_set(&task.id, "next_prompt = ?2, continuations = continuations + 1, attempts = attempts - 1", &[&cp])?;
                db.task_transition(&task.id, &["running"], "ready", Some("Reply hit the output limit; continuing."), None, Some(now_ms()))?;
            } else {
                db.task_set(&task.id, "next_prompt = NULL", &[])?;
                db.task_transition(&task.id, &["running"], "completed", Some("Completed with a partial final reply (continuation limit reached)."), None, None)?;
                on_completed(app, &db, &task, &res.text)?;
            }
        }
        (Some(Finish::Complete), None) | (None, None) => {
            // Task Verification (9).
            let full = full_answer_since(&db, &conversation_id, task.created_at)?;
            let unmet = verify(&task, &full);
            if unmet.is_empty() {
                db.attempt_finish(&a.id, "completed", Some("end"), None, inp, out)?;
                db.task_set(&task.id, "next_prompt = NULL", &[])?;
                // N183: "verified" only when there was something to check.
                let note = if has_checks(&task.verify_contains, &task.verify_regex, &task.verify_files) { VERIFIED } else { NO_CHECK };
                if note == VERIFIED {
                    // N185: a passed check teaches the router.
                    crate::route_learn::record(&db, &task.provider_id, &task.model, crate::router::classify(&task.prompt), "automation", true);
                }
                db.task_transition(&task.id, &["running"], "completed", Some(note), None, None)?;
                on_completed(app, &db, &task, &full)?;
            } else {
                db.attempt_finish(&a.id, "failed", Some("verification"), Some(&unmet.join("; ")), inp, out)?;
                crate::route_learn::record(&db, &task.provider_id, &task.model, crate::router::classify(&task.prompt), "automation", false); // N185
                if task.attempts + 1 >= task.max_attempts {
                    let note = format!("Verification failed.{}", series_note(&db, &task));
                    db.task_transition(&task.id, &["running"], "failed", Some(&note), Some(&unmet.join("; ")), None)?;
                    task_notice("Task failed", &format!("{}: verification failed.", task.title), &task.provider_id);
                } else {
                    db.task_set(&task.id, "next_prompt = ?2", &[&retry_prompt(&unmet)])?;
                    db.task_transition(&task.id, &["running"], "ready", Some("Verification failed; asking the model to fix it."), None, Some(now_ms()))?;
                }
            }
        }
    }
    Ok(())
}

fn fmt_time(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms).single().map(|d| d.format("%a %H:%M").to_string()).unwrap_or_default()
}

/// After a task completes: checkpoint to project memory (18), schedule the
/// next recurring run (15), notify (26).
fn on_completed(_app: &AppHandle, db: &Db, task: &Task, answer: &str) -> AppResult<()> {
    if task.checkpoint_to_memory {
        let excerpt: String = answer.chars().take(600).collect();
        let note = format!("Task \"{}\" completed {}: {}", task.title, fmt_time(now_ms()), excerpt.trim());
        db.memory_upsert(None, Some(&task.project_id), "progress", &note, "all", Some(&format!("task:{}", task.id)))?;
    }
    let next = db.task_schedule_next(task)?;
    let body = match next {
        Some(_) => format!("{} · next run scheduled ({}).", task.title, task.recurrence.as_deref().unwrap_or("")),
        None => task.title.clone(),
    };
    task_notice("Task completed", &body, &task.provider_id);
    Ok(())
}

/// 5.12 (USE-05): a recurring task schedules its next run whatever final state this run
/// reached (failed, declined, dry run), and the note says so. Empty for one-off tasks.
fn series_note(db: &Db, task: &Task) -> String {
    let Some(rec) = task.recurrence.as_deref() else { return String::new() };
    match db.task_schedule_next(task) {
        Ok(Some(_)) => format!(" Next run scheduled ({rec})."),
        _ => " The series stopped: the next run couldn't be scheduled.".into(),
    }
}

/// 5.12 (USE-17): task notices go through the notification center (Inbox "Runs",
/// phone snapshot) instead of a desktop-only toast; it still shows the desktop toast.
fn task_notice(title: &str, body: &str, provider: &str) {
    crate::notify::push("task", title, body, Some(provider), None);
}

/// Assistant text produced in this conversation since the task was created
/// (joins continuations so verification sees the whole answer).
fn full_answer_since(db: &Db, conversation_id: &str, since: i64) -> AppResult<String> {
    Ok(db
        .messages(conversation_id)?
        .into_iter()
        .filter(|m| m.role == "assistant" && m.created_at >= since)
        .map(|m| m.content)
        .collect::<Vec<_>>()
        .join("\n"))
}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationStatus {
    pub enabled: bool,
    pub dry_run: bool,
    pub heartbeat_age_ms: i64,
    pub healthy: bool,
    pub busy: bool,
    pub restarts: i64,
    pub last_error: Option<String>,
    pub counts: HashMap<String, i64>,
    pub legacy_control: Option<String>,
}

#[tauri::command]
pub fn automation_status(app: AppHandle) -> AppResult<AutomationStatus> {
    let db = app.state::<Db>();
    let auto = app.state::<Automation>();
    let hb = auto.heartbeat.load(Ordering::SeqCst);
    let age = if hb == 0 { i64::MAX } else { now_ms() - hb };
    let counts = db.task_counts()?;
    Ok(AutomationStatus {
        enabled: enabled(&db),
        dry_run: global_dry_run(&db),
        heartbeat_age_ms: age.min(9_999_999),
        healthy: age < TICK.as_millis() as i64 * 5,
        busy: auto.busy.load(Ordering::SeqCst),
        restarts: auto.restarts.load(Ordering::SeqCst),
        last_error: auto.last_error.lock().unwrap_or_else(|p| p.into_inner()).clone(),
        counts,
        legacy_control: crate::scheduler::legacy_control(),
    })
}

#[tauri::command]
pub fn automation_set(app: AppHandle, enabled: Option<bool>, dry_run: Option<bool>) -> AppResult<()> {
    let db = app.state::<Db>();
    if let Some(e) = enabled {
        db.setting_set("automation.enabled", if e { "1" } else { "0" })?;
        if e {
            // 5.12 (USE-06): turning Automation back on ends an Emergency stop.
            db.setting_set(HALTED, "0")?;
        }
        db.audit("automation.enabled", if e { "on" } else { "off" })?;
    }
    if let Some(d) = dry_run {
        db.setting_set("automation.dryRun", if d { "1" } else { "0" })?;
        db.audit("automation.dryRun", if d { "on" } else { "off" })?;
    }
    notify(&app);
    // 5.12 (USE-32): keep the tray's "Automation on" check mark in step.
    crate::desktop::sync_tray(&app);
    Ok(())
}

/// Emergency Stop: no new submissions, every Omnex-started request is cancelled, and
/// scheduled prompts, exports, workflow and browser schedules pause until Automation is on again.
#[tauri::command]
pub fn automation_emergency_stop(app: AppHandle) -> AppResult<()> {
    let db = app.state::<Db>();
    db.setting_set("automation.enabled", "0")?;
    db.setting_set(HALTED, "1")?;
    let auto = app.state::<Automation>();
    let streams = app.state::<Streams>();
    if let Some(sid) = auto.current_stream.lock().unwrap_or_else(|p| p.into_inner()).clone() {
        streams.cancel(&sid);
    }
    for sid in auto.bg_streams.lock().unwrap_or_else(|p| p.into_inner()).drain() {
        streams.cancel(&sid);
    }
    crate::chrome::engine::stop_all();
    db.audit("automation.emergency_stop", "all automation stopped")?;
    notify(&app);
    crate::desktop::sync_tray(&app);
    Ok(())
}

#[tauri::command]
pub fn task_list(db: State<'_, Db>) -> AppResult<Vec<Task>> {
    db.tasks()
}

#[tauri::command]
pub fn task_create(app: AppHandle, task: NewTask) -> AppResult<Task> {
    let t = app.state::<Db>().task_create(&task)?;
    notify(&app);
    Ok(t)
}

#[tauri::command]
pub fn task_attempts(db: State<'_, Db>, task_id: String) -> AppResult<Vec<Attempt>> {
    db.attempts(&task_id)
}

/// User actions on a task. `retry` after unknown_submission is the explicit
/// human reconciliation the handbook requires; nothing repeats on its own.
#[tauri::command]
pub fn task_action(app: AppHandle, id: String, action: String) -> AppResult<Task> {
    let db = app.state::<Db>();
    let ok = match action.as_str() {
        "pause" => db.task_transition(&id, &["queued", "ready", "waiting_limit", "blocked"], "paused", Some("Paused by you."), None, None)?,
        "resume" => db.task_transition(&id, &["paused", "blocked"], "ready", Some("Resumed."), None, Some(0))?,
        "cancel" => db.task_transition(&id, &["queued", "ready", "waiting_limit", "paused", "blocked", "unknown_submission", "failed"], "cancelled", Some("Cancelled by you."), None, None)?,
        "retry" => db.task_retry(&id, &["failed", "unknown_submission", "cancelled", "completed"], "Retry requested by you.")?,
        "mark_done" => {
            let ok = db.task_transition(&id, &["unknown_submission", "blocked", "failed", "paused"], "completed", Some("Marked done by you."), None, None)?;
            if ok {
                // 5.12 (USE-05): a recurring task keeps its schedule.
                let _ = db.task_schedule_next(&db.task(&id)?);
            }
            ok
        }
        "run_real" => {
            // 5.12 (USE-16): -1 = send for real even while global dry run is on.
            db.task_set(&id, "dry_run = -1", &[])?;
            db.task_retry(&id, &["completed", "queued", "ready", "paused", "blocked"], "Will run for real (dry run off for this task).")?
        }
        "approve" => db.task_approve(&id)?,
        "approve_sensitive" => {
            db.task_set(&id, "allow_sensitive = 1", &[])?;
            db.task_transition(&id, &["blocked"], "ready", Some("Sensitive data approved by you."), None, Some(0))?
        }
        _ => return Err(AppError::Invalid("Unknown action.".into())),
    };
    if !ok {
        return Err(AppError::Invalid(format!("Can't {action} a task in its current state.")));
    }
    notify(&app);
    db.task(&id)
}

#[tauri::command]
pub fn task_delete(app: AppHandle, id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let t = db.task(&id)?;
    if t.state == "running" || t.state == "submitting" {
        return Err(AppError::Invalid("Stop the task before deleting it.".into()));
    }
    db.with_conn(|c| {
        c.execute("DELETE FROM tasks WHERE id = ?1", [&id])?;
        Ok(())
    })?;
    db.audit("task.delete", &id)?;
    notify(&app);
    Ok(())
}

/// Moves a task up or down in the queue (11).
#[tauri::command]
pub fn task_move(app: AppHandle, id: String, up: bool) -> AppResult<()> {
    app.state::<Db>().task_move(&id, up)?;
    notify(&app);
    Ok(())
}

/// Called by the chat UI when the user types or sends in a conversation (10).
#[tauri::command]
pub fn automation_user_active(auto: State<'_, Automation>, conversation_id: String) {
    auto.user_activity.lock().unwrap_or_else(|p| p.into_inner()).insert(conversation_id, now_ms());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new_task(db: &Db, key: &str) -> Task {
        db.task_create(&NewTask {
            idempotency_key: key.into(),
            project_id: "default".into(),
            conversation_id: None,
            title: "Write release notes".into(),
            prompt: "Write release notes for 4.4".into(),
            provider_id: "mock".into(),
            model: "mock-claude-style".into(),
            priority: 1,
            dry_run: true,
            max_attempts: 3,
            max_continuations: 2,
            verify_contains: Some("release".into()),
            verify_regex: None,
            verify_files: None,
            depends_on: vec![],
            run_at: 0,
            recurrence: None,
            requires_approval: false,
            checkpoint_to_memory: false,
        })
        .unwrap()
    }

    #[test]
    fn done_tasks_show_a_green_check_only_when_their_checks_passed() {
        assert_eq!(proof_of("completed", true, Some(VERIFIED)), "pass");
        assert_eq!(proof_of("completed", false, Some(NO_CHECK)), "none");
        assert_eq!(proof_of("completed", true, Some("Marked done by you.")), "none", "marked done is not proof");
        assert_eq!(proof_of("completed", true, Some("Dry run: would send ~10 tokens")), "none");
        assert_eq!(proof_of("running", true, None), "");
        let db = Db::open_in_memory().unwrap();
        let t = new_task(&db, "proof-1"); // has verify_contains
        assert_eq!(t.proof, "");
        db.task_transition(&t.id, &["queued"], "completed", Some(VERIFIED), None, None).unwrap();
        assert_eq!(db.task(&t.id).unwrap().proof, "pass");
        let u = new_task(&db, "proof-2");
        db.task_set(&u.id, "verify_contains = NULL", &[]).unwrap();
        db.task_transition(&u.id, &["queued"], "completed", Some(VERIFIED), None, None).unwrap();
        assert_eq!(db.task(&u.id).unwrap().proof, "none", "nothing was checked, so no green check");
        assert!(db.tasks().unwrap().iter().filter(|x| x.state == "completed").all(|x| x.proof == "pass" || x.proof == "none"));
    }

    #[test]
    fn blank_prompt_and_duplicates_rejected() {
        let db = Db::open_in_memory().unwrap();
        let mut bad = NewTask {
            idempotency_key: "k0".into(),
            project_id: "default".into(),
            conversation_id: None,
            title: "t".into(),
            prompt: "   ".into(),
            provider_id: "mock".into(),
            model: "mock-claude-style".into(),
            priority: 1,
            dry_run: true,
            max_attempts: 3,
            max_continuations: 2,
            verify_contains: None,
            verify_regex: None,
            verify_files: None,
            depends_on: vec![],
            run_at: 0,
            recurrence: None,
            requires_approval: false,
            checkpoint_to_memory: false,
        };
        assert!(db.task_create(&bad).is_err());
        bad.prompt = "ok".into();
        bad.verify_regex = Some("(".into());
        assert!(db.task_create(&bad).is_err());
        let a = new_task(&db, "k1");
        let b = new_task(&db, "k1"); // double submit with the same key
        assert_eq!(a.id, b.id);
        assert_eq!(db.tasks().unwrap().len(), 1);
    }

    #[test]
    fn attempt_is_exclusive_and_crash_is_never_auto_retried() {
        let db = Db::open_in_memory().unwrap();
        let t = new_task(&db, "k");
        let a = db.attempt_begin(&t.id, "submit").unwrap().unwrap();
        // A second tick can't take the same task.
        assert!(db.attempt_begin(&t.id, "submit").unwrap().is_none());
        db.attempt_running(&a.id, &t.id, "msg-1").unwrap();
        // Simulated crash: Omnex restarts.
        assert_eq!(db.automation_recover().unwrap(), 1);
        let t2 = db.task(&t.id).unwrap();
        assert_eq!(t2.state, "unknown_submission");
        assert_eq!(db.attempts(&t.id).unwrap()[0].state, "unknown");
        // The worker never picks it up again by itself.
        assert!(db.next_due_task().unwrap().is_none());
        // Only an explicit user retry makes it runnable.
        assert!(db.task_transition(&t.id, &["unknown_submission"], "ready", None, None, Some(0)).unwrap());
        assert_eq!(db.next_due_task().unwrap().unwrap().id, t.id);
    }

    #[test]
    fn guarded_transitions() {
        let db = Db::open_in_memory().unwrap();
        let t = new_task(&db, "k");
        assert!(!db.task_transition(&t.id, &["running"], "completed", None, None, None).unwrap());
        assert!(db.task_transition(&t.id, &["queued"], "paused", None, None, None).unwrap());
        assert!(db.next_due_task().unwrap().is_none()); // paused tasks don't run
        assert!(db.task_transition(&t.id, &["paused"], "waiting_limit", None, None, Some(now_ms() + 60_000)).unwrap());
        assert!(db.next_due_task().unwrap().is_none()); // not due yet
    }

    #[test]
    fn retry_starts_fresh_and_approve_checks_the_state() {
        let db = Db::open_in_memory().unwrap();
        let t = new_task(&db, "k");
        db.task_set(&t.id, "attempts = 3, continuations = 2, next_prompt = 'stale', last_error = 'x', state = 'failed'", &[]).unwrap();
        assert!(db.task_retry(&t.id, &["failed"], "Retry requested by you.").unwrap());
        let r = db.task(&t.id).unwrap();
        assert_eq!((r.state.as_str(), r.attempts, r.continuations), ("ready", 0, 0));
        assert!(r.next_prompt.is_none() && r.last_error.is_none());
        // A completed gated task can't be approved (USE-03) and isn't left marked approved.
        db.task_set(&t.id, "state = 'completed', requires_approval = 1, approved = 0", &[]).unwrap();
        assert!(!db.task_approve(&t.id).unwrap());
        assert!(!db.task(&t.id).unwrap().approved);
        db.task_set(&t.id, "state = 'blocked'", &[]).unwrap();
        assert!(db.task_approve(&t.id).unwrap());
        let a = db.task(&t.id).unwrap();
        assert!(a.approved && a.state == "ready");
        assert_eq!(db.task_counts().unwrap().get("ready"), Some(&1));
    }

    #[test]
    fn recurring_tasks_schedule_one_next_run_and_keep_the_clock_time() {
        use chrono::{Local, TimeZone, Timelike};
        let db = Db::open_in_memory().unwrap();
        let mut t = new_task(&db, "k");
        db.task_set(&t.id, "recurrence = 'daily'", &[]).unwrap();
        t = db.task(&t.id).unwrap();
        let a = db.task_schedule_next(&t).unwrap().unwrap();
        // Failing and then being marked done must not add a second next run (USE-05).
        assert_eq!(db.task_schedule_next(&t).unwrap().unwrap(), a);
        assert!(series_note(&db, &t).contains("Next run scheduled"));
        assert_eq!(db.tasks().unwrap().len(), 2);
        // USE-15: daily and weekly runs keep 09:00 local time.
        let nine = Local.with_ymd_and_hms(2026, 3, 1, 9, 0, 0).single().unwrap().timestamp_millis();
        for rec in ["daily", "weekly", "weekdays"] {
            let n = next_occurrence_after(rec, nine, nine).unwrap();
            let d = Local.timestamp_millis_opt(n).single().unwrap();
            assert_eq!((d.hour(), d.minute()), (9, 0), "{rec}");
        }
        // Many days later still lands on 09:00 (no fixed 24 h steps).
        let later = Local.with_ymd_and_hms(2026, 11, 20, 12, 0, 0).single().unwrap().timestamp_millis();
        let d = Local.timestamp_millis_opt(next_occurrence_after("daily", nine, later).unwrap()).single().unwrap();
        assert_eq!((d.hour(), d.minute()), (9, 0));
        assert_eq!(next_occurrence_after("hourly", nine, nine), Some(nine + 3_600_000));
    }

    #[test]
    fn a_long_line_of_blocked_dependents_does_not_hide_a_runnable_task() {
        let db = Db::open_in_memory().unwrap();
        let first = new_task(&db, "first");
        // `first` is not due, so its 60 dependents can't run either.
        db.task_set(&first.id, "next_run_at = ?2", &[&(now_ms() + 3_600_000)]).unwrap();
        for i in 0..60 {
            let n = NewTask {
                idempotency_key: format!("dep{i}"),
                project_id: "default".into(),
                conversation_id: None,
                title: "dep".into(),
                prompt: "p".into(),
                provider_id: "mock".into(),
                model: "mock-claude-style".into(),
                priority: 3,
                dry_run: true,
                max_attempts: 3,
                max_continuations: 2,
                verify_contains: None,
                verify_regex: None,
                verify_files: None,
                depends_on: vec![first.id.clone()],
                run_at: 0,
                recurrence: None,
                requires_approval: false,
                checkpoint_to_memory: false,
            };
            db.task_create(&n).unwrap();
        }
        let free = new_task(&db, "free");
        assert_eq!(db.next_due_task().unwrap().unwrap().id, free.id);
    }

    #[test]
    fn backoff_and_prompts() {
        assert_eq!(backoff_ms(1, None), 30_000);
        assert_eq!(backoff_ms(2, None), 60_000);
        assert_eq!(backoff_ms(10, None), MAX_BACKOFF_MS);
        assert_eq!(backoff_ms(1, Some(7)), 7_000);
        assert_eq!(backoff_ms(1, Some(999_999)), MAX_BACKOFF_MS);
        let cp = continuation_prompt(&"#".repeat(1000));
        assert!(cp.contains("Do not repeat") && cp.matches('#').count() == 300);
    }

    #[test]
    fn verification_rules() {
        let db = Db::open_in_memory().unwrap();
        let mut t = new_task(&db, "k");
        assert!(verify(&t, "Here are the RELEASE notes").is_empty());
        assert_eq!(verify(&t, "nothing relevant").len(), 1);
        t.verify_regex = Some(r"\bv4\.4\b".into());
        assert_eq!(verify(&t, "release v4.3").len(), 1);
        assert!(verify(&t, "release v4.4").is_empty());
        t.verify_files = Some("Z:/definitely/missing/file.txt".into());
        assert_eq!(verify(&t, "release v4.4").len(), 1);
        assert!(retry_prompt(&["a".into()]).contains("did not meet"));
    }
}
