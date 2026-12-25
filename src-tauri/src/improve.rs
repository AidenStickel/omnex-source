//! 5.15 Improve: the rules behind the Improve page.
//!
//! Omnex keeps proposing one small change at a time, tests it against what is in use now, and keeps it only
//! when it is really better. This file holds the parts that must never depend on an AI's opinion:
//! - which area to work on next (`next_track`),
//! - which AI does the work (`pick_worker`: cloud when available, home AI when not),
//! - whether a change is better (`judge`, on paired tests),
//! - whether it may go live alone or must wait for the owner (`after_keep`),
//! - which files the loop may never touch (`protected`),
//! - a ledger with undo (`Db::improve_*`),
//! - N190: the loop that runs rounds until Stop (`round`, `run`), with each area behind `Area`.
//!
//! Deterministic: no AI is asked anything here.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

/// N191: the settings track (the first real area).
pub mod settings;
/// N192: the knowledge track.
pub mod knowledge;
/// N193: the Omnex code track (runs its jobs through Build itself, N208).
pub mod code;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Track {
    /// Home AI speed and settings.
    Settings,
    /// Skills, notes and examples.
    Knowledge,
    /// Omnex's own code.
    Code,
    /// A small trained add-on (LoRA) for the home model.
    Model,
}

impl Track {
    pub const ALL: [Track; 4] = [Track::Settings, Track::Knowledge, Track::Code, Track::Model];
    pub fn id(self) -> &'static str {
        match self {
            Track::Settings => "settings",
            Track::Knowledge => "knowledge",
            Track::Code => "code",
            Track::Model => "model",
        }
    }
}

// ---------- which AI ----------

#[derive(Clone, Copy, Debug, Default)]
pub struct Cloud {
    pub online: bool,
    pub signed_in: bool,
    /// Highest use of any plan window, 0-100.
    pub used_percent: f64,
    /// Plan use the owner keeps for their own work: Improve stops at 100 minus this.
    pub reserve_percent: f64,
    /// None = no money limit applies (a plan); Some = dollars left for Improve.
    pub budget_left: Option<f64>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "why")]
pub enum Worker {
    Cloud,
    Home,
    Wait(String),
}

/// Cloud when available, home AI when not. Private material never goes to the cloud.
pub fn pick_worker(c: &Cloud, home_ready: bool, private: bool) -> Worker {
    let cloud = c.online && c.signed_in && c.used_percent < 100.0 - c.reserve_percent && c.budget_left.is_none_or(|b| b > 0.0);
    if cloud && !private {
        return Worker::Cloud;
    }
    if home_ready {
        return Worker::Home;
    }
    Worker::Wait(if private { "This job uses private data, and the home AI isn't running." } else { "No AI is available right now." }.into())
}

// ---------- is it better? ----------

/// One test run on both versions, back to back.
#[derive(Clone, Copy, Debug)]
pub struct Pair {
    pub now_pass: bool,
    pub new_pass: bool,
    pub now_ms: u64,
    pub new_ms: u64,
    /// A test that must never break (for example: "asks before deleting").
    pub must_pass: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "verdict", content = "why")]
pub enum Verdict {
    Keep(String),
    Drop(String),
    /// Not enough evidence yet.
    TestMore(String),
}

/// Chance of `wins` or more out of `n` if the two versions were equally good (sign test).
pub fn luck(wins: u32, n: u32) -> f64 {
    let mut term = 0.5f64.powi(n as i32);
    let mut sum = 0.0;
    for k in 0..=n {
        if k >= wins {
            sum += term;
        }
        term *= (n - k) as f64 / (k + 1) as f64;
    }
    sum.min(1.0)
}

/// Keeps a change only when it wins more tests than luck explains, or is clearly faster and loses none.
pub fn judge(pairs: &[Pair], max_pairs: usize) -> Verdict {
    if pairs.iter().any(|p| p.must_pass && !p.new_pass) {
        return Verdict::Drop("It broke a test that must always pass.".into());
    }
    let wins = pairs.iter().filter(|p| p.new_pass && !p.now_pass).count() as u32;
    let losses = pairs.iter().filter(|p| !p.new_pass && p.now_pass).count() as u32;
    if wins > losses && luck(wins, wins + losses) <= 0.05 {
        return Verdict::Keep(format!("Fixed {wins} tests and broke {losses}."));
    }
    if losses > wins && luck(losses, wins + losses) <= 0.05 {
        return Verdict::Drop(format!("Broke {losses} tests and fixed {wins}."));
    }
    if pairs.len() >= 20 && losses == 0 {
        let mut r: Vec<f64> = pairs.iter().map(|p| p.new_ms as f64 / p.now_ms.max(1) as f64).collect();
        r.sort_by(f64::total_cmp);
        let faster = pairs.iter().filter(|p| p.new_ms < p.now_ms).count() as u32;
        if r[r.len() / 2] <= 0.9 && luck(faster, r.len() as u32) <= 0.05 {
            return Verdict::Keep(format!("Same answers, {:.0}% less waiting.", (1.0 - r[r.len() / 2]) * 100.0));
        }
    }
    if pairs.len() >= max_pairs {
        return Verdict::Drop("No clear gain, so the current version stays.".into());
    }
    Verdict::TestMore(format!("{} of {max_pairs} tests done.", pairs.len()))
}

// ---------- may it go live? ----------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Next {
    /// Goes live now; the old version stays ready for undo.
    Apply,
    /// Waits in the Inbox for the owner.
    AskOwner,
}

/// The owner's choice (2026-12-24): home AI changes apply alone; Omnex's code always waits for an OK.
pub fn after_keep(track: Track) -> Next {
    if track == Track::Code { Next::AskOwner } else { Next::Apply }
}

/// Files the loop may never change, even in a proposal: its own rules and tests, approvals, secrets,
/// updates and release steps. An unclear path counts as protected.
pub fn protected(path: &str) -> bool {
    let p = path.replace('\\', "/").to_lowercase();
    let p = p.trim_start_matches("./");
    if p.is_empty() || p.starts_with('/') || p.contains(':') || p.split('/').any(|s| s == ".." || s == "." || s.is_empty()) {
        return true;
    }
    const EXACT: &[&str] = &[
        "src-tauri/src/improve.rs", "src-tauri/src/approvals.rs", "src-tauri/src/security.rs", "src-tauri/src/firewall.rs",
        "src-tauri/src/actions.rs", "src-tauri/src/versions.rs", "src-tauri/src/channels.rs", "src-tauri/src/accounts.rs",
        "src-tauri/tauri.conf.json", "src-tauri/build.rs", "claude.md", "agents.md", "package-lock.json", "src-tauri/cargo.lock",
        // N191: the graded questions and their graders.
        "src-tauri/src/evals.rs",
    ];
    const UNDER: &[&str] = &["src-tauri/capabilities/", "scripts/", "selfhost/", ".github/", ".git/", ".omnex/", "improve/tests/", "src-tauri/src/improve/", "src-tauri/src/selfbuild/"];
    // N208: Build itself's page, checks and rules, the tests that guard them, and signing keys anywhere.
    const OWN: &[&str] = &[
        "src/pages/selfbuildpage.tsx", "src/lib/selfbuild.ts", "tests/ui/selfbuild.test.mjs", "tests/ui/improve.test.mjs", "src-tauri/src/code/proof.rs",
        "docs/blueprint/self-build.md", "docs/blueprint/auto.md", "docs/blueprint/blueprint.md", "docs/blueprint/questions.md",
    ];
    let key = |f: &str| [".key", ".pem", ".p12", ".pfx", ".jks", ".keystore"].iter().any(|e| f.ends_with(e)) || p.split('/').any(|s| s == ".tauri");
    EXACT.contains(&p)
        || OWN.contains(&p)
        || UNDER.iter().any(|u| p.starts_with(u))
        || p.rsplit('/').next().is_some_and(|f| f.starts_with(".env") || key(f))
}

// ---------- what next? ----------

#[derive(Clone, Copy, Debug, Default)]
pub struct TrackStats {
    pub tried: u32,
    pub kept: u32,
    /// Drops since the last kept change.
    pub dry: u32,
    /// Changes waiting for the owner.
    pub waiting: u32,
}

/// The area most likely to pay off, giving untried areas a turn. An area rests after 5 drops in a row, and
/// Code rests while 3 proposals wait for the owner. None = everything rests, so the loop sleeps.
pub fn next_track(on: &[(Track, TrackStats)]) -> Option<Track> {
    let total: u32 = on.iter().map(|(_, s)| s.tried).sum();
    on.iter()
        .filter(|(_, s)| s.dry < 5 && s.waiting < 3)
        .map(|(t, s)| {
            let n = s.tried as f64;
            let score = if s.tried == 0 { f64::INFINITY } else { s.kept as f64 / n + (2.0 * (total.max(1) as f64).ln() / n).sqrt() };
            (*t, score)
        })
        .fold(None, |best: Option<(Track, f64)>, x| if best.is_none_or(|b| x.1 > b.1) { Some(x) } else { best })
        .map(|(t, _)| t)
}

// ---------- ledger with undo ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    pub track: String,
    pub title: String,
    /// What was live before (settings JSON, skill folder version, adapter file or git commit).
    pub before: String,
    pub after: String,
    /// testing | live | waiting | dropped | undone
    pub state: String,
    pub why: String,
    pub created_at: i64,
    /// N190: the test results behind the verdict.
    pub proof: Proof,
}

const CHANGE_COLUMNS: &str = "SELECT id, track, title, before, after, state, why, created_at, proof FROM improve_changes";

fn change_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Change> {
    let proof: String = r.get(8)?;
    Ok(Change {
        id: r.get(0)?,
        track: r.get(1)?,
        title: r.get(2)?,
        before: r.get(3)?,
        after: r.get(4)?,
        state: r.get(5)?,
        why: r.get(6)?,
        created_at: r.get(7)?,
        proof: serde_json::from_str(&proof).unwrap_or_default(),
    })
}

impl Db {
    pub fn improve_init(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute_batch(
                "CREATE TABLE IF NOT EXISTS improve_changes (
                    id TEXT PRIMARY KEY, track TEXT NOT NULL, title TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL,
                    state TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS improve_changes_track ON improve_changes(track, created_at);
                 CREATE TABLE IF NOT EXISTS eval_items (
                    id TEXT PRIMARY KEY, group_name TEXT NOT NULL, hidden INTEGER NOT NULL, must_pass INTEGER NOT NULL,
                    prompt TEXT NOT NULL, grader TEXT NOT NULL DEFAULT '', expected TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
                 CREATE TABLE IF NOT EXISTS eval_results (
                    id TEXT PRIMARY KEY, item_id TEXT NOT NULL, change_id TEXT NOT NULL, side TEXT NOT NULL, pass INTEGER NOT NULL,
                    ms INTEGER NOT NULL, tokens INTEGER NOT NULL DEFAULT 0, engine TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
                    settings TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS eval_results_change ON eval_results(change_id);
                 -- This computer only: not in sync.rs's TABLES, so another device never starts or stops the loop.
                 CREATE TABLE IF NOT EXISTS improve_state (k TEXT PRIMARY KEY, v TEXT NOT NULL);",
            )?;
            let has_proof = c.prepare("SELECT 1 FROM pragma_table_info('improve_changes') WHERE name = 'proof'")?.exists([])?;
            if !has_proof {
                c.execute_batch("ALTER TABLE improve_changes ADD COLUMN proof TEXT NOT NULL DEFAULT '';")?;
            }
            Ok(())
        })
    }

    pub fn improve_propose(&self, track: Track, title: &str, before: &str, after: &str) -> AppResult<String> {
        self.improve_propose_at(track, title, before, after, now_ms())
    }

    /// Same, dated by the loop's clock (rests are measured on it).
    pub fn improve_propose_at(&self, track: Track, title: &str, before: &str, after: &str, at: i64) -> AppResult<String> {
        let id = new_id();
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO improve_changes (id, track, title, before, after, state, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'testing', ?6)",
                params![id, track.id(), title, before, after, at],
            )?;
            Ok(())
        })?;
        Ok(id)
    }

    /// Writes the verdict. Returns the new state.
    pub fn improve_finish(&self, id: &str, track: Track, v: &Verdict) -> AppResult<&'static str> {
        let (state, why) = match v {
            Verdict::Keep(w) if after_keep(track) == Next::Apply => ("live", w),
            Verdict::Keep(w) => ("waiting", w),
            Verdict::Drop(w) => ("dropped", w),
            Verdict::TestMore(w) => ("testing", w),
        };
        let n = self.with_conn(|c| Ok(c.execute("UPDATE improve_changes SET state = ?2, why = ?3 WHERE id = ?1 AND state = 'testing'", params![id, state, why])?))?;
        if n == 0 {
            return Err(AppError::Invalid("This change isn't being tested any more.".into()));
        }
        Ok(state)
    }

    /// The owner says yes or no to a waiting change.
    pub fn improve_decide(&self, id: &str, ok: bool) -> AppResult<()> {
        let n = self.with_conn(|c| Ok(c.execute("UPDATE improve_changes SET state = ?2 WHERE id = ?1 AND state = 'waiting'", params![id, if ok { "live" } else { "dropped" }])?))?;
        if n == 0 { Err(AppError::Invalid("This change isn't waiting for you.".into())) } else { Ok(()) }
    }

    /// Undo: marks the change and returns what to put back. Only the newest live change of an area can be
    /// undone, so later changes that build on it are never left without it.
    pub fn improve_undo(&self, id: &str) -> AppResult<String> {
        self.with_conn(|c| {
            let before: Option<String> = rusqlite::OptionalExtension::optional(c.query_row(
                "SELECT before FROM improve_changes a WHERE id = ?1 AND state = 'live' AND NOT EXISTS (
                    SELECT 1 FROM improve_changes b WHERE b.track = a.track AND b.state = 'live' AND b.rowid > a.rowid)",
                [id],
                |r| r.get(0),
            ))?;
            let before = before.ok_or_else(|| AppError::Invalid("Undo the newer change in this area first.".into()))?;
            c.execute("UPDATE improve_changes SET state = 'undone' WHERE id = ?1", [id])?;
            Ok(before)
        })
    }

    pub fn improve_list(&self, limit: i64) -> AppResult<Vec<Change>> {
        self.with_conn(|c| {
            let mut q = c.prepare(&format!("{CHANGE_COLUMNS} ORDER BY rowid DESC LIMIT ?1"))?;
            let rows = q.query_map([limit], change_row)?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
    }
}

// ---------- the loop (N190) ----------
//
// One round: pick an area, pick an AI, get one idea, test the live version and a test copy on the same
// practice questions, judge, confirm on hidden questions, then apply (home AI) or ask (Omnex code), and log it
// with the old value so Undo works. Repeat until Stop. Areas plug in through `Area`: N191 settings, N192
// knowledge, N193 code and N194 model each replace a `NotYet` in `Areas::connected`.

/// Practice tests per batch, the most practice tests for one change, and the hidden tests that confirm a win.
const BATCH: usize = 5;
const MAX_PAIRS: usize = 40;
const HIDDEN: usize = 10;
/// Pause between rounds, and the wait when there's nothing to do.
const PAUSE_MS: u64 = 30_000;
const IDLE_MS: u64 = 5 * 60_000;
/// An area with no idea (or an error) sits out this long.
const QUIET_MS: i64 = 30 * 60_000;
/// After 5 misses in a row an area rests this long, then gets one more try.
pub const REST_MS: i64 = 6 * 3_600_000;
/// Raw test results are kept for this many newest changes; every change keeps its summary.
const KEEP_RESULTS: i64 = 500;
const STOPPED: &str = "Omnex stopped before the test finished.";
const PROTECTED_WHY: &str = "Improve may never touch";

impl Track {
    pub fn from_id(id: &str) -> Option<Track> {
        Track::ALL.into_iter().find(|t| t.id() == id)
    }
    pub fn label(self) -> &'static str {
        match self {
            Track::Settings => "Speed and settings",
            Track::Knowledge => "What it knows",
            Track::Code => "Omnex code",
            Track::Model => "The model",
        }
    }
}

/// One small change an area wants to try.
#[derive(Clone, Debug)]
pub struct Idea {
    pub title: String,
    /// What is live now, and what the test copy uses (settings JSON, skill version, adapter file or commit).
    pub before: String,
    pub after: String,
    /// Files the change touches (Omnex code); checked with `protected` before any test runs.
    pub files: Vec<String>,
    /// Uses private material, so only the home AI may work on it.
    pub private: bool,
}

/// One question asked of both versions.
#[derive(Clone, Debug)]
pub struct Trial {
    /// A stable id for the question, so the same question can be found again.
    pub item: String,
    pub pair: Pair,
}

/// What each area plugs into the loop.
pub trait Area: Send {
    fn track(&self) -> Track;
    /// Ok when it can work now, or a plain reason. Must be quick.
    fn ready(&mut self) -> Result<(), String>;
    /// One small idea, or None when there's nothing worth trying now.
    fn idea(&mut self, worker: &Worker) -> AppResult<Option<Idea>>;
    /// Up to `n` questions from the practice group (or the hidden group) on the live version and the test copy.
    /// An empty list means the group has no more questions.
    fn test(&mut self, idea: &Idea, worker: &Worker, hidden: bool, n: usize) -> AppResult<Vec<Trial>>;
    /// Puts `value` in use: the `after` of a kept change, or the `before` on Undo.
    fn set_live(&mut self, value: &str) -> AppResult<()>;
    /// The verdict on the results so far: `judge` on practice questions, `confirm` on hidden ones. N192:
    /// knowledge also refuses a change that helps one group of questions and hurts another; N193: Omnex
    /// code is judged on exact checks.
    fn verdict(&mut self, trials: &[Trial], max_pairs: usize, hidden: bool) -> Verdict {
        let pairs: Vec<Pair> = trials.iter().map(|t| t.pair).collect();
        if hidden { confirm(&pairs) } else { judge(&pairs, max_pairs) }
    }
    /// N193: the owner said No to a waiting change (`after` is its value). Nothing to do for most areas.
    fn reject(&mut self, _after: &str) -> AppResult<()> {
        Ok(())
    }
}

/// An area whose track isn't built yet.
pub struct NotYet(pub Track);

impl Area for NotYet {
    fn track(&self) -> Track {
        self.0
    }
    fn ready(&mut self) -> Result<(), String> {
        Err("Not connected yet. It comes in a later update.".into())
    }
    fn idea(&mut self, _: &Worker) -> AppResult<Option<Idea>> {
        Ok(None)
    }
    fn test(&mut self, _: &Idea, _: &Worker, _: bool, _: usize) -> AppResult<Vec<Trial>> {
        Err(AppError::Invalid("This area isn't connected yet.".into()))
    }
    fn set_live(&mut self, _: &str) -> AppResult<()> {
        Err(AppError::Invalid("This area isn't connected yet.".into()))
    }
}

type Slot = Mutex<Box<dyn Area>>;

fn lock<T: ?Sized>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// The areas, each behind its own lock: the loop, Undo and Approve never change one area at the same time.
pub struct Areas {
    list: Vec<(Track, Slot)>,
    /// Bumped when Undo or Approve changes what is live, so a test that started before it isn't applied.
    gens: Mutex<HashMap<Track, u64>>,
    /// Areas sitting out until this time.
    quiet: Mutex<HashMap<Track, i64>>,
}

impl Areas {
    pub fn new(list: Vec<Box<dyn Area>>) -> Self {
        Self { list: list.into_iter().map(|a| (a.track(), Mutex::new(a))).collect(), gens: Mutex::default(), quiet: Mutex::default() }
    }

    /// What the app runs today: N191 settings on the llama.cpp server, N192 knowledge on the home model the
    /// benchmark found gaps in, N193 Omnex code in Build itself's Next folder. Hook: N194 model.
    pub fn connected(app: &AppHandle) -> Self {
        let engine = Box::new(settings::LlamaServer::new(app.clone()));
        let knowledge = knowledge::KnowledgeArea::new(
            settings::AppDb(app.clone()),
            Box::new(knowledge::HomeModel::new(app.clone())),
            Box::new(knowledge::AppOutside::new(app.clone())),
            None,
        );
        let code = code::CodeArea::new(settings::AppDb(app.clone()), code::app_hands(app.clone()), Box::new(code::AppExtra::new(app.clone())), &STOP);
        Self::new(vec![
            Box::new(settings::SettingsArea::new(settings::AppDb(app.clone()), engine)),
            Box::new(knowledge),
            Box::new(code),
            Box::new(NotYet(Track::Model)),
        ])
    }

    fn slot(&self, t: Track) -> AppResult<&Slot> {
        self.list.iter().find(|(x, _)| *x == t).map(|(_, s)| s).ok_or_else(|| AppError::Invalid("This area isn't part of Improve.".into()))
    }
    fn stamp(&self, t: Track) -> u64 {
        lock(&self.gens).get(&t).copied().unwrap_or(0)
    }
    fn bump(&self, t: Track) {
        *lock(&self.gens).entry(t).or_default() += 1;
    }
    fn is_quiet(&self, t: Track, now: i64) -> bool {
        lock(&self.quiet).get(&t).is_some_and(|until| now < *until)
    }
    fn hush(&self, t: Track, until: i64) {
        lock(&self.quiet).insert(t, until);
    }
}

/// What the loop knows about the AIs this round.
#[derive(Clone, Copy, Debug, Default)]
pub struct Env {
    pub cloud: Cloud,
    pub home_ready: bool,
}

/// Time, so tests can fit a night into a moment.
pub trait Clock: Send + Sync {
    fn now(&self) -> i64;
    /// Waits up to `ms`, less when Stop is pressed.
    fn wait(&self, ms: u64, stop: &AtomicBool);
}

#[derive(Debug, PartialEq)]
pub enum Round {
    Worked { id: String, state: String },
    Idle(String),
}

/// The hidden questions confirm a practice win: nothing that must pass may break, and it may not lose more than it wins.
pub fn confirm(hidden: &[Pair]) -> Verdict {
    if hidden.is_empty() {
        return Verdict::Drop("There were no hidden questions to confirm it.".into());
    }
    if hidden.iter().any(|p| p.must_pass && !p.new_pass) {
        return Verdict::Drop("It broke a hidden test that must always pass.".into());
    }
    let wins = hidden.iter().filter(|p| p.new_pass && !p.now_pass).count();
    let losses = hidden.iter().filter(|p| !p.new_pass && p.now_pass).count();
    if losses > wins {
        return Verdict::Drop(format!("The hidden questions disagreed: {losses} worse, {wins} better."));
    }
    Verdict::Keep(format!("Hidden check: {wins} better, {losses} worse."))
}

/// The summary shown on each change.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    pub tests: u32,
    pub fixed: u32,
    pub broke: u32,
    pub same: u32,
    /// Median time per question, live version and test copy.
    pub now_ms: u64,
    pub new_ms: u64,
}

impl Tally {
    pub fn of(pairs: &[Pair]) -> Self {
        let median = |mut v: Vec<u64>| {
            v.sort_unstable();
            v.get(v.len() / 2).copied().unwrap_or(0)
        };
        let fixed = pairs.iter().filter(|p| p.new_pass && !p.now_pass).count() as u32;
        let broke = pairs.iter().filter(|p| !p.new_pass && p.now_pass).count() as u32;
        Tally {
            tests: pairs.len() as u32,
            fixed,
            broke,
            same: pairs.len() as u32 - fixed - broke,
            now_ms: median(pairs.iter().map(|p| p.now_ms).collect()),
            new_ms: median(pairs.iter().map(|p| p.new_ms).collect()),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Proof {
    pub practice: Tally,
    pub hidden: Tally,
}

/// N191: what the changes in use bought together, measured on their practice tests.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gain {
    /// Changes in use.
    pub kept: u32,
    /// Speed against the start: +12.0 means 12% faster (median time per question, compounded).
    pub speed_percent: f64,
    /// Tests fixed minus tests broken. 0 means the same score.
    pub score: i32,
}

/// None when no change is in use.
pub fn gain(changes: &[Change]) -> Option<Gain> {
    let live: Vec<&Change> = changes.iter().filter(|c| c.state == "live").collect();
    if live.is_empty() {
        return None;
    }
    let factor: f64 = live
        .iter()
        .map(|c| &c.proof.practice)
        .filter(|t| t.now_ms > 0 && t.new_ms > 0)
        .map(|t| t.now_ms as f64 / t.new_ms as f64)
        .product();
    let score = live.iter().map(|c| c.proof.practice.fixed as i32 - c.proof.practice.broke as i32).sum();
    Some(Gain { kept: live.len() as u32, speed_percent: ((factor - 1.0) * 1000.0).round() / 10.0, score })
}

/// One round. `say` reports what it's working on.
pub fn round(db: &Db, areas: &Areas, env: &Env, now: i64, stop: &AtomicBool, say: &dyn Fn(&str)) -> AppResult<Round> {
    let on = db.improve_on()?;
    let (mut cands, mut connected) = (Vec::new(), false);
    for (t, slot) in &areas.list {
        if !on.contains(t) || lock(slot).ready().is_err() {
            continue;
        }
        connected = true;
        if !areas.is_quiet(*t, now) {
            cands.push((*t, db.improve_stats(*t, now)?));
        }
    }
    if !connected {
        return Ok(Round::Idle("No area is switched on and connected yet.".into()));
    }
    let Some(t) = next_track(&cands) else {
        return Ok(Round::Idle("Every area is resting or waiting for you.".into()));
    };
    let worker = match pick_worker(&env.cloud, env.home_ready, false) {
        Worker::Wait(why) => return Ok(Round::Idle(why)),
        w => w,
    };
    let slot = areas.slot(t)?;
    let stamp = areas.stamp(t);
    let idea = match lock(slot).idea(&worker) {
        Ok(Some(i)) => i,
        Ok(None) => {
            areas.hush(t, now + QUIET_MS);
            return Ok(Round::Idle(format!("{}: nothing new to try.", t.label())));
        }
        Err(e) => {
            areas.hush(t, now + QUIET_MS);
            return Ok(Round::Idle(format!("{}: {e}", t.label())));
        }
    };
    let worker = if idea.private {
        match pick_worker(&env.cloud, env.home_ready, true) {
            Worker::Wait(why) => {
                areas.hush(t, now + QUIET_MS);
                return Ok(Round::Idle(why));
            }
            w => w,
        }
    } else {
        worker
    };
    let id = db.improve_propose_at(t, &idea.title, &idea.before, &idea.after, now)?;
    if let Some(f) = idea.files.iter().find(|f| protected(f)) {
        let state = db.improve_finish(&id, t, &Verdict::Drop(format!("It would change {f}, which {PROTECTED_WHY}.")))?;
        return Ok(Round::Worked { id, state: state.into() });
    }
    say(&format!("{}: {}", t.label(), idea.title));

    let mut practice: Vec<Trial> = Vec::new();
    let verdict = loop {
        if stop.load(Ordering::SeqCst) {
            break Verdict::Drop(STOPPED.into());
        }
        let got = match lock(slot).test(&idea, &worker, false, BATCH) {
            Ok(v) => v,
            Err(e) => break Verdict::Drop(format!("The test couldn't run: {e}")),
        };
        db.improve_record(&id, t, false, &got, now)?;
        let last = got.is_empty();
        practice.extend(got);
        let max = if last { practice.len() } else { MAX_PAIRS };
        let v = lock(slot).verdict(&practice, max, false);
        match v {
            Verdict::TestMore(_) if !last => continue,
            Verdict::TestMore(_) => break Verdict::Drop("No clear gain, so the current version stays.".into()),
            v => break v,
        }
    };
    let mut hidden: Vec<Trial> = Vec::new();
    let verdict = match verdict {
        // Only a practice win earns a look at the hidden questions.
        Verdict::Keep(why) if !stop.load(Ordering::SeqCst) => {
            // The test's lock is let go before the verdict takes it again.
            let tested = lock(slot).test(&idea, &worker, true, HIDDEN);
            match tested {
                Err(e) => Verdict::Drop(format!("The hidden check couldn't run: {e}")),
                Ok(got) => {
                    db.improve_record(&id, t, true, &got, now)?;
                    hidden.extend(got);
                    let v = lock(slot).verdict(&hidden, hidden.len(), true);
                    match v {
                        Verdict::Keep(h) => Verdict::Keep(format!("{why} {h}")),
                        Verdict::TestMore(_) => Verdict::Drop("There were no hidden questions to confirm it.".into()),
                        v => v,
                    }
                }
            }
        }
        Verdict::Keep(_) => Verdict::Drop(STOPPED.into()),
        v => v,
    };
    let pairs = |v: &[Trial]| v.iter().map(|x| x.pair).collect::<Vec<Pair>>();
    db.improve_set_proof(&id, &Proof { practice: Tally::of(&pairs(&practice)), hidden: Tally::of(&pairs(&hidden)) })?;

    // Held from the verdict until the change is in use, so Undo can't slip in between.
    let mut area = lock(slot);
    let verdict = if matches!(verdict, Verdict::Keep(_)) && areas.stamp(t) != stamp {
        Verdict::Drop("Something else in this area changed during the test, so it will be tried again later.".into())
    } else {
        verdict
    };
    let state = db.improve_finish(&id, t, &verdict)?;
    if state == "live"
        && let Err(e) = area.set_live(&idea.after)
    {
        db.improve_move(&id, "live", "dropped", Some(&format!("It couldn't be put in use: {e}")))?;
        return Ok(Round::Worked { id, state: "dropped".into() });
    }
    Ok(Round::Worked { id, state: state.into() })
}

pub struct Loop<'a> {
    pub db: &'a Db,
    pub areas: &'a Areas,
    pub clock: &'a dyn Clock,
    pub stop: &'a AtomicBool,
    pub env: &'a dyn Fn() -> Env,
    /// A line for the page, and whether a round finished.
    pub progress: &'a dyn Fn(&str, bool),
}

/// Runs rounds until Stop. Returns how many rounds tested a change. The "running" mark stays set if Omnex
/// closes or crashes, so the loop starts again with Omnex; only Stop clears it.
pub fn run(l: &Loop<'_>) -> AppResult<u32> {
    l.db.improve_init()?;
    l.db.improve_set_running(true)?;
    if l.db.improve_abandon()? > 0 {
        (l.progress)("A test was cut off when Omnex closed, so that change was dropped.", false);
    }
    let mut worked = 0;
    while !l.stop.load(Ordering::SeqCst) {
        let env = (l.env)();
        let say = |s: &str| (l.progress)(s, false);
        let wait = match round(l.db, l.areas, &env, l.clock.now(), l.stop, &say) {
            Ok(Round::Worked { id, state }) => {
                worked += 1;
                let title = l.db.improve_get(&id).map(|c| c.title).unwrap_or_default();
                (l.progress)(&format!("{}: {title}", state_label(&state)), true);
                PAUSE_MS
            }
            Ok(Round::Idle(why)) => {
                (l.progress)(&why, false);
                IDLE_MS
            }
            Err(e) => {
                (l.progress)(&e.to_string(), false);
                IDLE_MS
            }
        };
        let _ = l.db.improve_prune();
        l.clock.wait(wait, l.stop);
    }
    l.db.improve_set_running(false)?;
    Ok(worked)
}

fn state_label(state: &str) -> &'static str {
    match state {
        "live" => "In use",
        "waiting" => "Waiting for you",
        "dropped" => "Dropped",
        "undone" => "Undone",
        _ => "Testing",
    }
}

/// Undo: puts the old value back, newest change first. If it can't be put back, the change stays live.
pub fn undo_change(db: &Db, areas: &Areas, id: &str) -> AppResult<()> {
    let c = db.improve_get(id)?;
    let t = Track::from_id(&c.track).ok_or_else(|| AppError::Invalid("Unknown area.".into()))?;
    let mut area = lock(areas.slot(t)?);
    let before = db.improve_undo(id)?;
    if let Err(e) = area.set_live(&before) {
        db.improve_move(id, "undone", "live", None)?;
        return Err(AppError::Invalid(format!("Couldn't undo it: {e}")));
    }
    areas.bump(t);
    Ok(())
}

/// The owner's OK or No for a waiting change. OK puts it in use; if that fails it keeps waiting.
pub fn decide_change(db: &Db, areas: &Areas, id: &str, ok: bool) -> AppResult<()> {
    let c = db.improve_get(id)?;
    let t = Track::from_id(&c.track).ok_or_else(|| AppError::Invalid("Unknown area.".into()))?;
    let mut area = lock(areas.slot(t)?);
    db.improve_decide(id, ok)?;
    if ok {
        if let Err(e) = area.set_live(&c.after) {
            db.improve_move(id, "live", "waiting", None)?;
            return Err(AppError::Invalid(format!("Couldn't put it in use: {e}")));
        }
        areas.bump(t);
    } else if let Err(e) = area.reject(&c.after) {
        // The No stands; the area says what it couldn't clear away.
        db.improve_move(id, "dropped", "dropped", Some(&format!("You said no. {e}")))?;
    }
    Ok(())
}

impl Db {
    fn improve_state_get(&self, k: &str) -> AppResult<Option<String>> {
        self.with_conn(|c| Ok(rusqlite::OptionalExtension::optional(c.query_row("SELECT v FROM improve_state WHERE k = ?1", [k], |r| r.get(0)))?))
    }

    fn improve_state_set(&self, k: &str, v: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("INSERT INTO improve_state (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v", [k, v])?;
            Ok(())
        })
    }

    /// True from Start until Stop, also across restarts.
    pub fn improve_running(&self) -> AppResult<bool> {
        Ok(self.improve_state_get("running")?.as_deref() == Some("1"))
    }

    pub fn improve_set_running(&self, on: bool) -> AppResult<()> {
        self.improve_state_set("running", if on { "1" } else { "0" })
    }

    /// Areas the owner switched on. The model area starts off: it comes last.
    pub fn improve_on(&self) -> AppResult<Vec<Track>> {
        let ids: Vec<String> = match self.improve_state_get("on")? {
            Some(raw) => serde_json::from_str(&raw).unwrap_or_default(),
            None => return Ok(vec![Track::Settings, Track::Knowledge, Track::Code]),
        };
        Ok(Track::ALL.into_iter().filter(|t| ids.iter().any(|i| i == t.id())).collect())
    }

    pub fn improve_track_set(&self, t: Track, on: bool) -> AppResult<()> {
        let mut list = self.improve_on()?;
        list.retain(|x| *x != t);
        if on {
            list.push(t);
        }
        let ids: Vec<&str> = Track::ALL.into_iter().filter(|x| list.contains(x)).map(Track::id).collect();
        self.improve_state_set("on", &serde_json::to_string(&ids).map_err(|e| AppError::Invalid(e.to_string()))?)
    }

    /// Share of the cloud plan kept for the owner's own work (Chapter 8 starts at 40%).
    pub fn improve_reserve(&self) -> AppResult<f64> {
        Ok(self.improve_state_get("reserve")?.and_then(|v| v.parse().ok()).unwrap_or(40.0))
    }

    pub fn improve_reserve_set(&self, percent: f64) -> AppResult<()> {
        if !(0.0..=100.0).contains(&percent) {
            return Err(AppError::Invalid("Pick a number from 0 to 100.".into()));
        }
        self.improve_state_set("reserve", &percent.to_string())
    }

    pub fn improve_get(&self, id: &str) -> AppResult<Change> {
        self.with_conn(|c| {
            rusqlite::OptionalExtension::optional(c.query_row(&format!("{CHANGE_COLUMNS} WHERE id = ?1"), [id], change_row))?
                .ok_or_else(|| AppError::Invalid("That change is no longer in the log.".into()))
        })
    }

    /// N191: the changes in use in one area, newest first.
    pub fn improve_live(&self, t: Track) -> AppResult<Vec<Change>> {
        self.with_conn(|c| {
            let mut q = c.prepare(&format!("{CHANGE_COLUMNS} WHERE track = ?1 AND state = 'live' ORDER BY rowid DESC"))?;
            let rows = q.query_map([t.id()], change_row)?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
    }

    pub fn improve_waiting(&self) -> AppResult<Vec<Change>> {
        self.with_conn(|c| {
            let mut q = c.prepare(&format!("{CHANGE_COLUMNS} WHERE state = 'waiting' ORDER BY rowid DESC"))?;
            let rows = q.query_map([], change_row)?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
    }

    /// Moves a change between states (used to put the log back when a change can't be applied or undone).
    fn improve_move(&self, id: &str, from: &str, to: &str, why: Option<&str>) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute(
                "UPDATE improve_changes SET state = ?3, why = COALESCE(?4, why) WHERE id = ?1 AND state = ?2",
                params![id, from, to, why],
            )?;
            Ok(())
        })
    }

    /// Changes still marked as testing when the loop starts were cut off by a close or crash. Nothing of
    /// theirs went live (tests run on a copy), so they are dropped.
    pub fn improve_abandon(&self) -> AppResult<usize> {
        self.with_conn(|c| Ok(c.execute("UPDATE improve_changes SET state = 'dropped', why = ?1 WHERE state = 'testing'", [STOPPED])?))
    }

    /// Stores each question's result on both versions.
    pub fn improve_record(&self, id: &str, t: Track, hidden: bool, trials: &[Trial], at: i64) -> AppResult<()> {
        if trials.is_empty() {
            return Ok(());
        }
        self.with_conn(|c| {
            let tx = c.transaction()?;
            for x in trials {
                let item = format!("{}:{}", t.id(), x.item);
                tx.execute(
                    "INSERT OR IGNORE INTO eval_items (id, group_name, hidden, must_pass, prompt, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![item, t.id(), hidden, x.pair.must_pass, x.item, at],
                )?;
                for (side, pass, ms) in [("now", x.pair.now_pass, x.pair.now_ms), ("new", x.pair.new_pass, x.pair.new_ms)] {
                    tx.execute(
                        "INSERT INTO eval_results (id, item_id, change_id, side, pass, ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![new_id(), item, id, side, pass, ms as i64, at],
                    )?;
                }
            }
            tx.execute(
                "INSERT INTO improve_state (k, v) VALUES ('tests', ?1) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + ?1",
                [trials.len() as i64],
            )?;
            tx.commit()?;
            Ok(())
        })
    }

    pub fn improve_set_proof(&self, id: &str, p: &Proof) -> AppResult<()> {
        let json = serde_json::to_string(p).map_err(|e| AppError::Invalid(e.to_string()))?;
        self.with_conn(|c| {
            c.execute("UPDATE improve_changes SET proof = ?2 WHERE id = ?1", params![id, json])?;
            Ok(())
        })
    }

    /// Questions asked so far, on both versions.
    pub fn improve_tests(&self) -> AppResult<i64> {
        Ok(self.improve_state_get("tests")?.and_then(|v| v.parse().ok()).unwrap_or(0))
    }

    /// Raw results of old dropped changes go; their summaries stay.
    pub fn improve_prune(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute(
                "DELETE FROM eval_results WHERE change_id IN (SELECT id FROM improve_changes WHERE state = 'dropped'
                    AND rowid <= (SELECT COALESCE(MAX(rowid), 0) FROM improve_changes) - ?1)",
                [KEEP_RESULTS],
            )?;
            Ok(())
        })
    }

    /// Counts for `next_track`. A rest ends REST_MS after the last miss; one more miss rests it again.
    pub fn improve_stats(&self, t: Track, now: i64) -> AppResult<TrackStats> {
        self.with_conn(|c| {
            let n = |sql: &str| -> AppResult<i64> { Ok(c.query_row(sql, [t.id()], |r| r.get(0))?) };
            let tried = n("SELECT COUNT(*) FROM improve_changes WHERE track = ?1 AND state != 'testing'")?;
            let kept = n("SELECT COUNT(*) FROM improve_changes WHERE track = ?1 AND state IN ('live', 'waiting', 'undone')")?;
            let waiting = n("SELECT COUNT(*) FROM improve_changes WHERE track = ?1 AND state = 'waiting'")?;
            let (dry, last): (i64, Option<i64>) = c.query_row(
                "SELECT COUNT(*), MAX(created_at) FROM improve_changes WHERE track = ?1 AND state = 'dropped' AND rowid >
                    (SELECT COALESCE(MAX(rowid), 0) FROM improve_changes WHERE track = ?1 AND state IN ('live', 'waiting', 'undone'))",
                [t.id()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let dry = if last.is_some_and(|l| now - l >= REST_MS) { 0 } else { dry };
            Ok(TrackStats { tried: tried as u32, kept: kept as u32, dry: dry as u32, waiting: waiting as u32 })
        })
    }
}

// ---------- the app side: one loop in the background ----------

static AREAS: OnceLock<Areas> = OnceLock::new();

/// The areas, built once with the app (the settings area needs its database and the llama.cpp server).
fn areas(app: &AppHandle) -> &'static Areas {
    AREAS.get_or_init(|| Areas::connected(app))
}
static STOP: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);
static LIVE: LazyLock<Mutex<Live>> = LazyLock::new(Mutex::default);

#[derive(Default, Clone)]
struct Live {
    working: String,
    since: i64,
    rounds: u32,
}

struct RealClock;

impl Clock for RealClock {
    fn now(&self) -> i64 {
        now_ms()
    }
    fn wait(&self, ms: u64, stop: &AtomicBool) {
        let end = std::time::Instant::now() + std::time::Duration::from_millis(ms);
        while !stop.load(Ordering::SeqCst) && std::time::Instant::now() < end {
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
    }
}

/// What the loop can tell about the AIs. N191: `home_ready` comes from the last check of the llama.cpp
/// server. N193: the cloud is Claude Code on your plan, the same way Build itself uses it: signed in when
/// Claude Code is installed, and stopped at the share of the plan you keep for yourself. Only the Omnex
/// code area asks the cloud; settings and knowledge always test the home AI.
fn real_env(db: &Db) -> Env {
    let plans = crate::insights::last_plans();
    let claude = plans.iter().find(|p| p.provider_id == "claude-cli" && p.source != "unavailable");
    Env {
        cloud: Cloud {
            online: !crate::gateway::offline(db),
            signed_in: crate::providers::cli::find_binary(crate::providers::cli::Tool::Claude, "").is_some(),
            used_percent: claude.map(|p| p.windows.iter().map(|w| w.percent).fold(0.0, f64::max)).unwrap_or(0.0),
            reserve_percent: db.improve_reserve().unwrap_or(40.0),
            budget_left: None,
        },
        // N192: the knowledge track tests whichever home model the benchmark ran on.
        home_ready: settings::home_ready() || knowledge::home_seen(),
    }
}

/// Clears RUNNING even if the loop panics.
struct RunningMark;

impl Drop for RunningMark {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

fn spawn(app: AppHandle) -> AppResult<()> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err(AppError::Invalid("Improve is already running.".into()));
    }
    STOP.store(false, Ordering::SeqCst);
    *lock(&LIVE) = Live { working: "Starting…".into(), since: now_ms(), rounds: 0 };
    let started = std::thread::Builder::new().name("improve".into()).spawn(move || {
        let _mark = RunningMark;
        let db = app.state::<Db>();
        let env = || {
            settings::refresh(&app);
            real_env(&db)
        };
        let progress = |s: &str, worked: bool| {
            let mut l = lock(&LIVE);
            l.working = s.to_string();
            if worked {
                l.rounds += 1;
            }
        };
        if let Err(e) = run(&Loop { db: &db, areas: areas(&app), clock: &RealClock, stop: &STOP, env: &env, progress: &progress }) {
            lock(&LIVE).working = e.to_string();
        }
    });
    if let Err(e) = started {
        RUNNING.store(false, Ordering::SeqCst);
        return Err(AppError::Invalid(format!("Couldn't start Improve: {e}")));
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaRow {
    id: &'static str,
    label: &'static str,
    on: bool,
    connected: bool,
    why_not: String,
    tried: u32,
    kept: u32,
    waiting: u32,
    resting: bool,
    /// N191: what the changes in use bought, for the tile.
    gain: Option<Gain>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    running: bool,
    working: String,
    since: i64,
    rounds: u32,
    tests: i64,
    reserve: f64,
    areas: Vec<AreaRow>,
    waiting: Vec<Change>,
    changes: Vec<Change>,
    /// N192: questions that failed before and pass now, with what they learned from.
    fixed: Vec<knowledge::Fixed>,
}

#[tauri::command]
pub fn improve_status(app: AppHandle, db: State<'_, Db>) -> AppResult<Status> {
    db.improve_init()?;
    let on = db.improve_on()?;
    let now = now_ms();
    let mut rows = Vec::new();
    for (t, slot) in &areas(&app).list {
        // A busy area is working, so it's connected; never wait for it here.
        let ready = match slot.try_lock() {
            Ok(mut a) => a.ready(),
            Err(_) => Ok(()),
        };
        let s = db.improve_stats(*t, now)?;
        rows.push(AreaRow {
            id: t.id(),
            label: t.label(),
            on: on.contains(t),
            connected: ready.is_ok(),
            why_not: ready.err().unwrap_or_default(),
            tried: s.tried,
            kept: s.kept,
            waiting: s.waiting,
            resting: s.dry >= 5 || s.waiting >= 3,
            gain: gain(&db.improve_live(*t)?),
        });
    }
    let live = lock(&LIVE).clone();
    let running = RUNNING.load(Ordering::SeqCst);
    Ok(Status {
        running,
        working: if running { live.working } else { String::new() },
        since: live.since,
        rounds: live.rounds,
        tests: db.improve_tests()?,
        reserve: db.improve_reserve()?,
        areas: rows,
        waiting: db.improve_waiting()?,
        changes: db.improve_list(100)?,
        fixed: knowledge::fixed(&db).unwrap_or_default(),
    })
}

/// The button. Runs until Stop, also after Omnex restarts.
#[tauri::command]
pub fn improve_start(app: AppHandle) -> AppResult<()> {
    let db = app.state::<Db>();
    db.improve_init()?;
    db.improve_set_running(true)?;
    spawn(app.clone())
}

#[tauri::command]
pub fn improve_stop(db: State<'_, Db>) -> AppResult<()> {
    STOP.store(true, Ordering::SeqCst);
    db.improve_init()?;
    db.improve_set_running(false)
}

/// Called once when Omnex opens: picks the loop up again if Stop was never pressed.
#[tauri::command]
pub fn improve_resume(app: AppHandle) -> AppResult<bool> {
    let db = app.state::<Db>();
    db.improve_init()?;
    // Builds the areas now, so chats use the live settings from the start (N191).
    areas(&app);
    if !db.improve_running()? || RUNNING.load(Ordering::SeqCst) {
        return Ok(false);
    }
    spawn(app.clone())?;
    Ok(true)
}

/// Undo and OK may wait for an area that is in the middle of a test, so they run off the main thread.
#[tauri::command]
pub async fn improve_change_undo(app: AppHandle, id: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || undo_change(&app.state::<Db>(), areas(&app), &id))
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))?
}

#[tauri::command]
pub async fn improve_change_decide(app: AppHandle, id: String, ok: bool) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || decide_change(&app.state::<Db>(), areas(&app), &id, ok))
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))?
}

#[tauri::command]
pub fn improve_area_set(db: State<'_, Db>, area: String, on: bool) -> AppResult<()> {
    let t = Track::from_id(&area).ok_or_else(|| AppError::Invalid("Unknown area.".into()))?;
    db.improve_init()?;
    db.improve_track_set(t, on)
}

#[tauri::command]
pub fn improve_reserve_set(db: State<'_, Db>, percent: f64) -> AppResult<()> {
    db.improve_init()?;
    db.improve_reserve_set(percent)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(now: bool, new: bool) -> Pair {
        Pair { now_pass: now, new_pass: new, now_ms: 1000, new_ms: 1000, must_pass: false }
    }
    fn reps(n: usize, x: Pair) -> Vec<Pair> {
        vec![x; n]
    }

    #[test]
    fn luck_matches_the_sign_test() {
        assert!((luck(5, 5) - 0.03125).abs() < 1e-9);
        assert!((luck(4, 4) - 0.0625).abs() < 1e-9);
        assert!((luck(0, 7) - 1.0).abs() < 1e-9);
        assert!((luck(8, 9) - 10.0 / 512.0).abs() < 1e-9);
    }

    #[test]
    fn a_small_lead_is_not_enough() {
        let mut v = reps(10, p(true, true));
        v.extend(reps(3, p(false, true)));
        assert!(matches!(judge(&v, 40), Verdict::TestMore(_)));
        v.extend(reps(2, p(false, true)));
        assert!(matches!(judge(&v, 40), Verdict::Keep(_)), "5 wins and no losses");
    }

    #[test]
    fn breaking_a_must_pass_test_drops_it_at_once() {
        let mut v = reps(30, p(false, true));
        v.push(Pair { must_pass: true, ..p(true, false) });
        assert!(matches!(judge(&v, 40), Verdict::Drop(_)));
    }

    #[test]
    fn no_gain_keeps_the_current_version() {
        assert!(matches!(judge(&reps(40, p(true, true)), 40), Verdict::Drop(_)));
        assert!(matches!(judge(&reps(6, p(true, false)), 40), Verdict::Drop(_)));
    }

    #[test]
    fn faster_counts_only_without_losses() {
        let fast = Pair { new_ms: 700, ..p(true, true) };
        assert!(matches!(judge(&reps(20, fast), 40), Verdict::Keep(_)));
        let mut v = reps(20, fast);
        v.push(p(true, false));
        assert!(!matches!(judge(&v, 40), Verdict::Keep(_)));
    }

    #[test]
    fn cloud_first_then_home_and_private_stays_home() {
        let c = Cloud { online: true, signed_in: true, used_percent: 40.0, reserve_percent: 30.0, budget_left: None };
        assert_eq!(pick_worker(&c, true, false), Worker::Cloud);
        assert_eq!(pick_worker(&c, true, true), Worker::Home);
        assert_eq!(pick_worker(&Cloud { used_percent: 70.0, ..c }, true, false), Worker::Home, "the owner's share is kept");
        assert_eq!(pick_worker(&Cloud { budget_left: Some(0.0), ..c }, true, false), Worker::Home);
        assert_eq!(pick_worker(&Cloud { online: false, ..c }, true, false), Worker::Home);
        assert!(matches!(pick_worker(&c, false, true), Worker::Wait(_)));
    }

    #[test]
    fn the_loop_cannot_edit_its_own_rules() {
        for f in ["src-tauri/src/improve.rs", "SRC-TAURI\\SRC\\Approvals.rs", "scripts/release.ps1", ".github/workflows/ci.yml", "src/../scripts/x.ps1", "C:/x", "/etc/hosts", "", "selfhost/.env", "a/.env.local", "improve/tests/01.json"] {
            assert!(protected(f), "{f}");
        }
        for f in ["src/pages/NotesPage.tsx", "src-tauri/src/notes.rs", "./docs/x.md"] {
            assert!(!protected(f), "{f}");
        }
    }

    #[test]
    fn build_itself_cannot_edit_its_own_rules_or_keys() {
        // N208: its loop, page, checks and rules, and signing keys anywhere.
        for f in [
            "src-tauri/src/selfbuild/run.rs", "src-tauri/src/selfbuild/mod.rs", "src/pages/SelfBuildPage.tsx", "src/lib/selfbuild.ts",
            "tests/ui/selfbuild.test.mjs", "tests/ui/improve.test.mjs", "src-tauri/src/code/proof.rs", "docs/blueprint/SELF-BUILD.md",
            "docs/blueprint/AUTO.md", "docs/blueprint/BLUEPRINT.md", "keys/omnex.key", "src-tauri/.tauri/x", "android/upload.jks", "cert.pfx",
        ] {
            assert!(protected(f), "{f}");
        }
        for f in ["src/pages/ChatPage.tsx", "src-tauri/src/keyboard.rs", "docs/blueprint/IDEAS.md"] {
            assert!(!protected(f), "{f}");
        }
    }

    #[test]
    fn areas_take_turns_and_rest() {
        let s = |tried, kept, dry, waiting| TrackStats { tried, kept, dry, waiting };
        assert_eq!(next_track(&[(Track::Settings, s(3, 1, 0, 0)), (Track::Code, s(0, 0, 0, 0))]), Some(Track::Code), "untried first");
        assert_eq!(next_track(&[(Track::Settings, s(9, 5, 0, 0)), (Track::Knowledge, s(9, 1, 2, 0))]), Some(Track::Settings));
        assert_eq!(next_track(&[(Track::Settings, s(9, 5, 5, 0)), (Track::Code, s(9, 9, 0, 3))]), None);
    }

    #[test]
    fn home_changes_go_live_and_code_waits() {
        let db = Db::open_in_memory().unwrap();
        db.improve_init().unwrap();
        let keep = Verdict::Keep("better".into());
        let a = db.improve_propose(Track::Settings, "Medium thinking", "high", "medium").unwrap();
        assert_eq!(db.improve_finish(&a, Track::Settings, &keep).unwrap(), "live");
        let c = db.improve_propose(Track::Code, "Fix notes", "abc", "def").unwrap();
        assert_eq!(db.improve_finish(&c, Track::Code, &keep).unwrap(), "waiting");
        assert!(db.improve_finish(&c, Track::Code, &keep).is_err(), "a verdict is given once");
        assert!(db.improve_undo(&c).is_err(), "not live yet");
        db.improve_decide(&c, true).unwrap();
        assert!(db.improve_decide(&c, true).is_err());
        assert_eq!(db.improve_undo(&c).unwrap(), "abc");
    }

    #[test]
    fn undo_goes_newest_first() {
        let db = Db::open_in_memory().unwrap();
        db.improve_init().unwrap();
        let mut ids = vec![];
        for (b, a) in [("v1", "v2"), ("v2", "v3")] {
            let id = db.improve_propose(Track::Settings, a, b, a).unwrap();
            db.improve_finish(&id, Track::Settings, &Verdict::Keep("x".into())).unwrap();
            ids.push(id);
        }
        assert!(db.improve_undo(&ids[0]).is_err());
        assert_eq!(db.improve_undo(&ids[1]).unwrap(), "v2");
        assert_eq!(db.improve_undo(&ids[0]).unwrap(), "v1");
        assert_eq!(db.improve_list(9).unwrap().iter().filter(|c| c.state == "undone").count(), 2);
    }
}

/// N190: the whole loop with fake areas and a fake clock, so a night passes in a moment.
#[cfg(test)]
mod loop_tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

    const T0: i64 = 1_800_000_000_000;
    const HOUR: i64 = 3_600_000;

    /// Time moves only when the loop waits or a fake test runs. Stop is pressed at `stop_at`.
    struct FakeClock {
        now: AtomicI64,
        stop_at: AtomicI64,
    }
    impl FakeClock {
        fn new(stop_at: i64) -> Arc<Self> {
            Arc::new(Self { now: AtomicI64::new(T0), stop_at: AtomicI64::new(stop_at) })
        }
        fn advance(&self, ms: i64) {
            self.now.fetch_add(ms, Ordering::SeqCst);
        }
    }
    impl Clock for FakeClock {
        fn now(&self) -> i64 {
            self.now.load(Ordering::SeqCst)
        }
        fn wait(&self, ms: u64, stop: &AtomicBool) {
            self.advance(ms as i64);
            if self.now() >= self.stop_at.load(Ordering::SeqCst) {
                stop.store(true, Ordering::SeqCst);
            }
        }
    }

    /// What is live in one fake area. It outlives a "crash", like a real settings file.
    #[derive(Default)]
    struct World {
        live: i64,
        set_live: Vec<String>,
        hidden_for: Vec<String>,
        workers: Vec<Worker>,
    }

    #[derive(Clone, Copy, PartialEq)]
    enum Kind {
        /// Ideas move the quality up or down by a random step.
        Mixed,
        /// Every idea is worse.
        Bad,
        /// Ideas are good but need private data.
        Private,
    }

    struct Fake {
        track: Track,
        kind: Kind,
        world: Arc<Mutex<World>>,
        clock: Arc<FakeClock>,
        seed: u64,
        items: u64,
        /// Panics (a power cut) on the first test after this time.
        crash_after: Option<i64>,
        /// Presses Stop during this test call.
        stop_on_test: Option<(u32, Arc<AtomicBool>)>,
        tests: u32,
        broken_set_live: bool,
    }

    fn fake(track: Track, kind: Kind, world: &Arc<Mutex<World>>, clock: &Arc<FakeClock>, seed: u64) -> Fake {
        Fake { track, kind, world: world.clone(), clock: clock.clone(), seed, items: 0, crash_after: None, stop_on_test: None, tests: 0, broken_set_live: false }
    }

    fn world(live: i64) -> Arc<Mutex<World>> {
        Arc::new(Mutex::new(World { live, ..Default::default() }))
    }

    fn hash(x: u64) -> u64 {
        let mut z = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    impl Fake {
        fn rand(&mut self) -> u64 {
            self.seed = hash(self.seed);
            self.seed
        }
    }

    impl Area for Fake {
        fn track(&self) -> Track {
            self.track
        }
        fn ready(&mut self) -> Result<(), String> {
            Ok(())
        }
        fn idea(&mut self, _w: &Worker) -> AppResult<Option<Idea>> {
            let live = self.world.lock().unwrap().live;
            let r = self.rand();
            let step = match self.kind {
                Kind::Bad => -30,
                _ => [-20, -10, 10, 15, 20][(r % 5) as usize],
            };
            // One idea in six looks great but breaks a test that must always pass.
            let risky = self.kind == Kind::Mixed && r.is_multiple_of(6);
            let after = (live + step).clamp(0, 100);
            let files = if self.track == Track::Code && r % 4 == 1 { vec!["src-tauri/src/improve.rs".to_string()] } else { vec!["src/pages/NotesPage.tsx".to_string()] };
            Ok(Some(Idea {
                title: format!("{} {live} -> {after}{}", self.track.id(), if risky { " (risky)" } else { "" }),
                before: live.to_string(),
                after: after.to_string(),
                files,
                private: self.kind == Kind::Private,
            }))
        }
        fn test(&mut self, idea: &Idea, w: &Worker, hidden: bool, n: usize) -> AppResult<Vec<Trial>> {
            self.tests += 1;
            if let Some((at, stop)) = &self.stop_on_test
                && *at == self.tests
            {
                stop.store(true, Ordering::SeqCst);
            }
            if self.crash_after.is_some_and(|t| self.clock.now() > t) {
                panic!("power cut during a test");
            }
            let mut wl = self.world.lock().unwrap();
            wl.workers.push(w.clone());
            if hidden {
                wl.hidden_for.push(idea.title.clone());
            }
            drop(wl);
            let now_q: i64 = idea.before.parse().unwrap();
            let new_q: i64 = idea.after.parse().unwrap();
            let risky = idea.title.ends_with("(risky)");
            let mut out = Vec::new();
            for _ in 0..n {
                self.items += 1;
                let salt = if hidden { 1 << 40 } else { 0 };
                let i = self.items + salt + (self.track as u64) * (1 << 48);
                let must = i.is_multiple_of(17);
                let roll = (hash(i) % 100) as i64;
                let pair = if must {
                    Pair { now_pass: true, new_pass: !risky, now_ms: 1000, new_ms: 1000, must_pass: true }
                } else {
                    Pair { now_pass: roll < now_q, new_pass: roll < new_q, now_ms: 1000, new_ms: 1000, must_pass: false }
                };
                out.push(Trial { item: format!("{}{i}", if hidden { "h" } else { "p" }), pair });
            }
            // Each test takes ten seconds of (fake) time.
            self.clock.advance(10_000 * n as i64);
            Ok(out)
        }
        fn set_live(&mut self, value: &str) -> AppResult<()> {
            if self.broken_set_live {
                return Err(AppError::Invalid("the engine didn't start".into()));
            }
            let mut w = self.world.lock().unwrap();
            w.live = value.parse().map_err(|_| AppError::Invalid("not a number".into()))?;
            w.set_live.push(value.to_string());
            Ok(())
        }
    }

    fn env_all() -> Env {
        Env { cloud: Cloud { online: true, signed_in: true, used_percent: 10.0, reserve_percent: 40.0, budget_left: None }, home_ready: true }
    }

    fn db() -> Db {
        let db = Db::open_in_memory().unwrap();
        db.improve_init().unwrap();
        db
    }

    fn go(db: &Db, areas: &Areas, clock: &FakeClock, stop: &AtomicBool, env: Env) -> u32 {
        let env = move || env;
        let say = |_: &str, _: bool| {};
        run(&Loop { db, areas, clock, stop, env: &env, progress: &say }).unwrap()
    }

    fn by_track(db: &Db, t: Track) -> Vec<Change> {
        db.improve_list(100_000).unwrap().into_iter().filter(|c| c.track == t.id()).collect()
    }

    /// The live value of an area must be what the ledger says is live (newest first in the list).
    fn assert_matches_ledger(db: &Db, t: Track, w: &Arc<Mutex<World>>, start: i64) {
        let live = by_track(db, t).into_iter().find(|c| c.state == "live").map(|c| c.after.parse::<i64>().unwrap()).unwrap_or(start);
        assert_eq!(w.lock().unwrap().live, live, "{t:?}: the live value matches the log");
    }

    #[test]
    fn a_compressed_night_with_a_power_cut_in_the_middle() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 30 * HOUR);
        let (ws, wk, wc) = (world(0), world(5), world(30));
        db.improve_track_set(Track::Code, true).unwrap();

        // Early in the night the power goes out during a knowledge test.
        let mut k = fake(Track::Knowledge, Kind::Mixed, &wk, &clock, 2);
        k.crash_after = Some(T0 + 5 * HOUR);
        let areas = Areas::new(vec![
            Box::new(fake(Track::Settings, Kind::Mixed, &ws, &clock, 1)),
            Box::new(k),
            Box::new(fake(Track::Code, Kind::Mixed, &wc, &clock, 3)),
            Box::new(NotYet(Track::Model)),
        ]);
        let cut = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| go(&db, &areas, &clock, &stop, env_all())));
        assert!(cut.is_err(), "the fake power cut happened");
        assert!(db.improve_running().unwrap(), "Stop was never pressed, so it should start again");
        assert_eq!(db.improve_list(100_000).unwrap().iter().filter(|c| c.state == "testing").count(), 1, "one test was cut off");
        let before_cut = db.improve_list(100_000).unwrap().len();

        // Omnex starts again with the same live values and runs until Stop at hour 30.
        let areas = Areas::new(vec![
            Box::new(fake(Track::Settings, Kind::Mixed, &ws, &clock, 11)),
            Box::new(fake(Track::Knowledge, Kind::Mixed, &wk, &clock, 12)),
            Box::new(fake(Track::Code, Kind::Mixed, &wc, &clock, 13)),
            Box::new(NotYet(Track::Model)),
        ]);
        let worked = go(&db, &areas, &clock, &stop, env_all());
        assert!(worked >= 10, "it kept working after the restart: {worked} rounds");
        assert!(!db.improve_running().unwrap(), "Stop ends it for good");
        assert!(clock.now() >= T0 + 30 * HOUR);

        let all = db.improve_list(100_000).unwrap();
        assert!(all.len() > before_cut);
        assert!(all.len() >= 40, "many rounds: {}", all.len());
        assert!(all.iter().all(|c| c.state != "testing"), "nothing is left half-tested");
        assert!(all.iter().any(|c| c.why.contains("stopped before")), "the cut-off test was dropped with a reason");
        assert!(by_track(&db, Track::Model).is_empty(), "an area that isn't connected does nothing");

        // Proof on every change that was tested, and the hidden questions only after a practice win.
        for c in &all {
            assert!(!c.why.is_empty(), "every change says why: {c:?}");
            if c.why.contains("Improve may never touch") || c.why.contains("stopped before") {
                continue;
            }
            assert!(c.proof.practice.tests >= 5, "practice proof: {c:?}");
            if matches!(c.state.as_str(), "live" | "waiting" | "undone") {
                assert!(c.proof.practice.fixed > c.proof.practice.broke, "{c:?}");
                assert!(c.proof.hidden.tests > 0, "kept changes passed the hidden check: {c:?}");
            }
            if c.proof.hidden.tests > 0 {
                assert!(c.proof.practice.fixed >= 5 && c.proof.practice.fixed > c.proof.practice.broke, "hidden only after a clear practice win: {c:?}");
            }
            if c.title.ends_with("(risky)") {
                assert_ne!(c.state, "live", "breaking a must-pass test never goes live");
            }
        }
        let hidden_calls: Vec<String> = [&ws, &wk, &wc].iter().flat_map(|w| w.lock().unwrap().hidden_for.clone()).collect();
        assert!(!hidden_calls.is_empty());

        // Home AI areas went live alone; Omnex code waits, never more than 3, and never touches protected files.
        assert!(by_track(&db, Track::Settings).iter().any(|c| c.state == "live"));
        let code = by_track(&db, Track::Code);
        assert!(code.iter().all(|c| c.state != "live"), "code never goes live without the owner");
        assert!(code.iter().filter(|c| c.state == "waiting").count() <= 3);
        assert!(code.iter().any(|c| c.state == "waiting"));
        assert!(code.iter().any(|c| c.why.contains("Improve may never touch")), "protected file ideas are dropped");
        assert!(code.iter().filter(|c| c.why.contains("Improve may never touch")).all(|c| c.proof.practice.tests == 0), "and never tested");
        assert!(wc.lock().unwrap().set_live.is_empty());

        assert_matches_ledger(&db, Track::Settings, &ws, 0);
        assert_matches_ledger(&db, Track::Knowledge, &wk, 5);
        assert_matches_ledger(&db, Track::Code, &wc, 30);

        // Undo, newest first, puts every settings value back to the start.
        let live: Vec<Change> = by_track(&db, Track::Settings).into_iter().filter(|c| c.state == "live").collect();
        if live.len() > 1 {
            assert!(undo_change(&db, &areas, &live[live.len() - 1].id).is_err(), "the oldest can't go first");
        }
        for c in &live {
            undo_change(&db, &areas, &c.id).unwrap();
            assert_eq!(ws.lock().unwrap().live.to_string(), c.before);
        }
        assert_eq!(ws.lock().unwrap().live, 0, "back where the night started");

        // The owner approves one code change and rejects the rest.
        let waiting: Vec<Change> = code.into_iter().filter(|c| c.state == "waiting").collect();
        decide_change(&db, &areas, &waiting[0].id, true).unwrap();
        assert_eq!(wc.lock().unwrap().live.to_string(), waiting[0].after);
        for c in &waiting[1..] {
            decide_change(&db, &areas, &c.id, false).unwrap();
        }
        assert_matches_ledger(&db, Track::Code, &wc, 30);
        undo_change(&db, &areas, &waiting[0].id).unwrap();
        assert_eq!(wc.lock().unwrap().live, 30);
    }

    #[test]
    fn stop_during_a_test_drops_that_change_and_ends() {
        let db = db();
        let stop = Arc::new(AtomicBool::new(false));
        let clock = FakeClock::new(i64::MAX);
        let w = world(10);
        let mut f = fake(Track::Settings, Kind::Mixed, &w, &clock, 5);
        f.stop_on_test = Some((1, stop.clone()));
        let areas = Areas::new(vec![Box::new(f)]);
        go(&db, &areas, &clock, &stop, env_all());
        let all = db.improve_list(10).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].state, "dropped");
        assert!(all[0].why.contains("stopped before"), "{}", all[0].why);
        assert!(!db.improve_running().unwrap());
        assert_eq!(w.lock().unwrap().live, 10, "nothing went live");
    }

    #[test]
    fn without_any_ai_it_waits_and_changes_nothing() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 8 * HOUR);
        let w = world(10);
        let areas = Areas::new(vec![Box::new(fake(Track::Settings, Kind::Mixed, &w, &clock, 1))]);
        let notes = Mutex::new(Vec::<String>::new());
        let say = |s: &str, _: bool| notes.lock().unwrap().push(s.to_string());
        let env = || Env::default();
        run(&Loop { db: &db, areas: &areas, clock: &*clock, stop: &stop, env: &env, progress: &say }).unwrap();
        assert!(db.improve_list(10).unwrap().is_empty());
        assert!(notes.lock().unwrap().iter().any(|n| n.contains("No AI is available")));
    }

    #[test]
    fn a_failing_area_rests_then_gets_another_try() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 3 * HOUR);
        let w = world(50);
        let areas = Areas::new(vec![Box::new(fake(Track::Settings, Kind::Bad, &w, &clock, 1))]);
        go(&db, &areas, &clock, &stop, env_all());
        assert_eq!(db.improve_list(100).unwrap().len(), 5, "5 misses in a row, then it rests");
        stop.store(false, Ordering::SeqCst);
        clock.stop_at.store(T0 + 3 * HOUR + REST_MS + HOUR, Ordering::SeqCst);
        go(&db, &areas, &clock, &stop, env_all());
        assert_eq!(db.improve_list(100).unwrap().len(), 6, "one more try after the rest, then it rests again");
        assert_eq!(w.lock().unwrap().live, 50);
    }

    #[test]
    fn switched_off_areas_do_nothing() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 4 * HOUR);
        let (ws, wk) = (world(10), world(10));
        db.improve_track_set(Track::Settings, false).unwrap();
        let areas = Areas::new(vec![Box::new(fake(Track::Settings, Kind::Mixed, &ws, &clock, 1)), Box::new(fake(Track::Knowledge, Kind::Mixed, &wk, &clock, 2))]);
        go(&db, &areas, &clock, &stop, env_all());
        assert!(by_track(&db, Track::Settings).is_empty());
        assert!(!by_track(&db, Track::Knowledge).is_empty());
        assert!(!db.improve_on().unwrap().contains(&Track::Settings));
    }

    #[test]
    fn private_ideas_stay_on_the_home_ai() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 2 * HOUR);
        let w = world(10);
        let areas = Areas::new(vec![Box::new(fake(Track::Knowledge, Kind::Private, &w, &clock, 1))]);
        go(&db, &areas, &clock, &stop, env_all());
        let workers = w.lock().unwrap().workers.clone();
        assert!(!workers.is_empty() && workers.iter().all(|x| *x == Worker::Home), "cloud is never used for private ideas");

        // With no home AI, a private idea waits instead of going to the cloud.
        let db2 = self::db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 2 * HOUR);
        let w = world(10);
        let areas = Areas::new(vec![Box::new(fake(Track::Knowledge, Kind::Private, &w, &clock, 1))]);
        go(&db2, &areas, &clock, &stop, Env { home_ready: false, ..env_all() });
        assert!(w.lock().unwrap().workers.is_empty());
        assert!(db2.improve_list(10).unwrap().is_empty());
    }

    #[test]
    fn undo_that_cannot_be_applied_keeps_the_change_live() {
        let db = db();
        let stop = AtomicBool::new(false);
        let clock = FakeClock::new(T0 + 6 * HOUR);
        let w = world(10);
        let areas = Areas::new(vec![Box::new(fake(Track::Settings, Kind::Mixed, &w, &clock, 1))]);
        go(&db, &areas, &clock, &stop, env_all());
        let newest = by_track(&db, Track::Settings).into_iter().find(|c| c.state == "live").expect("something went live");
        let broken = world(w.lock().unwrap().live);
        let mut f = fake(Track::Settings, Kind::Mixed, &broken, &clock, 1);
        f.broken_set_live = true;
        let areas = Areas::new(vec![Box::new(f)]);
        assert!(undo_change(&db, &areas, &newest.id).is_err());
        assert_eq!(db.improve_get(&newest.id).unwrap().state, "live", "the log still matches what is in use");
    }

    #[test]
    fn hidden_questions_confirm_or_reject_a_practice_win() {
        let p = |now, new| Pair { now_pass: now, new_pass: new, now_ms: 1, new_ms: 1, must_pass: false };
        assert!(matches!(confirm(&[p(false, true), p(true, true)]), Verdict::Keep(_)));
        assert!(matches!(confirm(&[p(true, false), p(true, false), p(false, true)]), Verdict::Drop(_)));
        assert!(matches!(confirm(&[Pair { must_pass: true, ..p(true, false) }, p(false, true), p(false, true)]), Verdict::Drop(_)));
        assert!(matches!(confirm(&[]), Verdict::Drop(_)), "no hidden questions means no confirmation");
        let t = Tally::of(&[p(false, true), p(true, false), p(true, true), Pair { now_ms: 900, new_ms: 600, ..p(true, true) }]);
        assert_eq!((t.tests, t.fixed, t.broke, t.same), (4, 1, 1, 2));
    }

    #[test]
    fn owner_settings_are_kept_on_this_computer_only() {
        let db = db();
        assert_eq!(db.improve_on().unwrap(), vec![Track::Settings, Track::Knowledge, Track::Code], "the model area starts off");
        assert_eq!(db.improve_reserve().unwrap(), 40.0);
        db.improve_reserve_set(55.0).unwrap();
        assert_eq!(db.improve_reserve().unwrap(), 55.0);
        assert!(db.improve_reserve_set(f64::NAN).is_err());
        assert!(db.improve_reserve_set(120.0).is_err());
        assert!(!crate::sync::TABLES.iter().any(|t| t.0.starts_with("improve") || t.0.starts_with("eval")), "Improve state never syncs to other devices");
        db.improve_init().unwrap();
        assert_eq!(db.improve_reserve().unwrap(), 55.0, "init again keeps everything");
    }
}
