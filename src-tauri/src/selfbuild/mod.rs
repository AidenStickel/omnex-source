//! N208 Build itself (Omnex Next). One toggle: while it is on, Omnex improves a separate copy of itself
//! nonstop. Your everyday Omnex changes only when you press Keep. Design: docs/blueprint/SELF-BUILD.md.
//!
//! - `ideas`: where the work comes from (ideas.mjs moved into Rust, plus logs, updates and your ideas).
//! - `run`: the loop. One job at a time: check the limits, pick a job, work on it in a fresh folder from
//!   the `next` branch, check it (N183), have a second AI review it, keep it in Next or throw it away.
//!   After three passed jobs (or two hours with one) Next is rebuilt into the empty one of two slots, A
//!   and B, and started on its own data; a slot that won't build or start is never used.
//! - `next`: the Next folder, branch and data (made in one click), and the git steps. It never works on
//!   `main` or your own branch, never pushes and never publishes.
//! - `app`: the page's commands, the real AI and build steps, and the phone card.
//!
//! Everything that decides is plain code. Only the job itself, the review and the idea round ask an AI.

pub mod app;
pub mod ideas;
pub mod next;
pub mod run;

use std::path::{Path, PathBuf};

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};
pub use ideas::{Job, Lane};

/// The branch Next lives on. Fixed, so it can never be `main` or your own branch.
pub const NEXT_BRANCH: &str = "next";
/// Branch that collects the changes you Keep, made from your own branch. You merge it yourself.
pub const KEPT_BRANCH: &str = "omnex-kept";
/// Job branches: `next-job/<id>`.
pub const JOB_PREFIX: &str = "next-job/";
/// Branches Next may never change.
pub const OFF_LIMITS: &[&str] = &["main", "master"];

/// The owner's rule: work and builds go on G: when it exists.
#[cfg(windows)]
pub fn default_folder() -> String {
    r"G:\OmnexWork\next".into()
}

#[cfg(not(windows))]
pub fn default_folder() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    format!("{home}/OmnexWork/next")
}

/// What the owner can change on the page.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    /// Next's own folder: its source (`src`), data, slots, work folders and build files.
    pub folder: String,
    /// Your Omnex source folder (the git repository Next branches from).
    pub source: String,
    /// The branch Next starts from the first time.
    pub base: String,
    /// Your everyday branch. Next never changes it; Keep collects changes on `omnex-kept` made from it.
    pub owner_branch: String,
    /// Share of the Claude plan kept for you (percent).
    pub reserve: f64,
    /// Money a week, when an API key is used (dollars).
    pub money_week: f64,
    pub claude_per_day: u32,
    pub job_minutes: u32,
    pub free_gb: u32,
    /// Processor share builds may use while you work.
    pub cpu_percent: u32,
    /// "Move safe fixes by themselves": small fixes that ran 7 days in Next with no error are kept alone.
    pub auto_move: bool,
    /// The home AI server (Anthropic format) and model, used when the cloud isn't available.
    pub home_url: String,
    pub home_model: String,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            folder: default_folder(),
            source: String::new(),
            base: "main".into(),
            owner_branch: "main".into(),
            reserve: 40.0,
            money_week: 5.0,
            claude_per_day: 12,
            job_minutes: 60,
            free_gb: 30,
            cpu_percent: 50,
            auto_move: false,
            home_url: crate::code::home::DEFAULT_URL.into(),
            home_model: String::new(),
        }
    }
}

/// Folders inside Next's folder.
#[derive(Clone, Debug, PartialEq)]
pub struct Paths {
    pub folder: PathBuf,
    /// The `next` branch's worktree.
    pub src: PathBuf,
    /// Next's own data (OMNEX_DATA_DIR). Starts empty: Next never sees your real chats.
    pub data: PathBuf,
    pub slots: PathBuf,
    pub work: PathBuf,
    /// Shared build files for every job and slot (CARGO_TARGET_DIR).
    pub target: PathBuf,
    /// The `omnex-kept` worktree.
    pub kept: PathBuf,
    /// Page checks and pictures.
    pub checks: PathBuf,
    /// One line per finished job, so it's never tried again by accident.
    pub log: PathBuf,
}

impl Paths {
    pub fn of(folder: &Path) -> Paths {
        Paths {
            folder: folder.to_path_buf(),
            src: folder.join("src"),
            data: folder.join("data"),
            slots: folder.join("slots"),
            work: folder.join("work"),
            target: folder.join("target"),
            kept: folder.join("kept"),
            checks: folder.join("checks"),
            log: folder.join("next-log.jsonl"),
        }
    }
    pub fn slot(&self, s: Slot) -> PathBuf {
        self.slots.join(s.id())
    }
}

fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/").to_lowercase();
    s.trim_end_matches('/').to_string()
}

/// True when `inner` is `outer` or inside it (by name; folders that don't exist yet count too).
pub fn inside(inner: &Path, outer: &Path) -> bool {
    let (i, o) = (norm(inner), norm(outer));
    !o.is_empty() && (i == o || i.starts_with(&format!("{o}/")))
}

/// Refuses settings that could reach your real data, your own branch or Next's own folder layout.
pub fn check_config(c: &Config, real_data: &Path) -> AppResult<()> {
    let folder = Path::new(c.folder.trim());
    if c.folder.trim().is_empty() || !folder.is_absolute() {
        return Err(AppError::Invalid("Pick a full folder path for Omnex Next, such as G:\\OmnexWork\\next.".into()));
    }
    if inside(folder, real_data) || inside(real_data, folder) {
        return Err(AppError::Invalid("Next's folder can't be in or around your real Omnex data.".into()));
    }
    let source = Path::new(c.source.trim());
    if !c.source.trim().is_empty() && (inside(folder, source) || inside(source, folder)) {
        return Err(AppError::Invalid("Next's folder must be outside your Omnex source folder.".into()));
    }
    let own = c.owner_branch.trim();
    if own.is_empty() || own == NEXT_BRANCH || own == KEPT_BRANCH || own.starts_with(JOB_PREFIX) {
        return Err(AppError::Invalid("Your own branch can't be one of Next's branches.".into()));
    }
    if c.base.trim().is_empty() {
        return Err(AppError::Invalid("Pick the branch Next starts from.".into()));
    }
    let ok_name = |b: &str| !b.starts_with('-') && !b.contains("..") && b.chars().all(|ch| ch.is_ascii_alphanumeric() || "/._-".contains(ch));
    if !ok_name(own) || !ok_name(c.base.trim()) {
        return Err(AppError::Invalid("That branch name isn't valid.".into()));
    }
    if !(0.0..=100.0).contains(&c.reserve) || c.money_week < 0.0 || c.cpu_percent == 0 || c.cpu_percent > 100 || c.job_minutes == 0 {
        return Err(AppError::Invalid("A limit is out of range.".into()));
    }
    Ok(())
}

/// Branches Next may change: `next`, job branches and `omnex-kept`, never `main`, `master` or your own.
pub fn may_change(branch: &str, owner_branch: &str) -> bool {
    let b = branch.trim();
    !b.is_empty() && !OFF_LIMITS.contains(&b) && b != owner_branch.trim() && (b == NEXT_BRANCH || b == KEPT_BRANCH || b.starts_with(JOB_PREFIX))
}

// ---------- the two slots ----------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Slot {
    A,
    B,
}

impl Slot {
    pub fn id(self) -> &'static str {
        match self {
            Slot::A => "a",
            Slot::B => "b",
        }
    }
    pub fn other(self) -> Slot {
        match self {
            Slot::A => Slot::B,
            Slot::B => Slot::A,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SlotInfo {
    pub commit: String,
    pub at: i64,
    pub pictures: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Slots {
    /// The slot that is Next now (the last good version).
    pub live: Option<Slot>,
    pub a: Option<SlotInfo>,
    pub b: Option<SlotInfo>,
    /// Being built: if Omnex closes in the middle, this slot counts as empty again.
    pub building: Option<Slot>,
    pub updates: u32,
    pub failed_updates: u32,
    pub last_error: String,
}

impl Slots {
    pub fn get(&self, s: Slot) -> Option<&SlotInfo> {
        match s {
            Slot::A => self.a.as_ref(),
            Slot::B => self.b.as_ref(),
        }
    }
    pub fn set(&mut self, s: Slot, v: Option<SlotInfo>) {
        match s {
            Slot::A => self.a = v,
            Slot::B => self.b = v,
        }
    }
    /// The slot a new build goes into: never the working one.
    pub fn empty(&self) -> Slot {
        self.live.map(Slot::other).unwrap_or(Slot::A)
    }
    pub fn live_info(&self) -> Option<&SlotInfo> {
        self.live.and_then(|s| self.get(s))
    }
}

// ---------- the job log ----------

/// A job's state. `next`: in the `next` branch, not yet in a running slot. `waiting`: in the running Next,
/// ready for you. `kept`: on `omnex-kept`, for your Omnex.
pub const STATES: &[&str] = &["found", "working", "next", "waiting", "thrown", "kept", "undone"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub id: String,
    pub kind: String,
    pub lane: String,
    pub title: String,
    pub why: String,
    pub score: f64,
    pub size: f64,
    pub state: String,
    pub branch: String,
    pub commit_id: String,
    /// The check's last lines and the review.
    pub proof: String,
    /// Pictures of Next with this change (paths).
    pub pictures: Vec<String>,
    pub ai: String,
    pub minutes: f64,
    pub cost: f64,
    pub tries: u32,
    /// What "better" means for this job, written before any code changed.
    pub goal: String,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Row {
    pub fn job(&self) -> Job {
        Job { id: self.id.clone(), kind: self.kind.clone(), title: self.title.clone(), why: self.why.clone(), score: self.score, size: self.size }
    }
    pub fn ready_for_you(&self) -> bool {
        self.state == "next" || self.state == "waiting"
    }
}

const COLS: &str = "SELECT id, kind, lane, title, why, score, size, state, branch, commit_id, proof, pictures, ai, minutes, cost, tries, goal, created_at, updated_at FROM selfbuild_jobs";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Row> {
    let pics: String = r.get(11)?;
    Ok(Row {
        id: r.get(0)?,
        kind: r.get(1)?,
        lane: r.get(2)?,
        title: r.get(3)?,
        why: r.get(4)?,
        score: r.get(5)?,
        size: r.get(6)?,
        state: r.get(7)?,
        branch: r.get(8)?,
        commit_id: r.get(9)?,
        proof: r.get(10)?,
        pictures: serde_json::from_str(&pics).unwrap_or_default(),
        ai: r.get(12)?,
        minutes: r.get(13)?,
        cost: r.get(14)?,
        tries: r.get::<_, i64>(15)? as u32,
        goal: r.get(16)?,
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

fn json<T: Serialize>(v: &T) -> AppResult<String> {
    serde_json::to_string(v).map_err(|e| AppError::Invalid(e.to_string()))
}

impl Db {
    /// This computer only: none of these tables are in sync.rs, so another device never starts or stops it.
    pub fn selfbuild_init(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute_batch(
                "CREATE TABLE IF NOT EXISTS selfbuild_jobs (
                    id TEXT PRIMARY KEY, kind TEXT NOT NULL, lane TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL DEFAULT '',
                    score REAL NOT NULL DEFAULT 0, size REAL NOT NULL DEFAULT 2, state TEXT NOT NULL, branch TEXT NOT NULL DEFAULT '',
                    commit_id TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL DEFAULT '', pictures TEXT NOT NULL DEFAULT '[]',
                    ai TEXT NOT NULL DEFAULT '', minutes REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
                    goal TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS selfbuild_jobs_state ON selfbuild_jobs(state, updated_at);
                 CREATE TABLE IF NOT EXISTS selfbuild_state (k TEXT PRIMARY KEY, v TEXT NOT NULL);
                 -- Page names and how often they were opened. Never what you typed.
                 CREATE TABLE IF NOT EXISTS selfbuild_usage (page TEXT PRIMARY KEY, opens INTEGER NOT NULL, last INTEGER NOT NULL);",
            )?;
            Ok(())
        })
    }

    pub fn sb_get(&self, k: &str) -> AppResult<Option<String>> {
        self.with_conn(|c| Ok(c.query_row("SELECT v FROM selfbuild_state WHERE k = ?1", [k], |r| r.get(0)).optional()?))
    }

    pub fn sb_set(&self, k: &str, v: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("INSERT INTO selfbuild_state (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v", [k, v])?;
            Ok(())
        })
    }

    pub fn sb_num(&self, k: &str) -> AppResult<i64> {
        Ok(self.sb_get(k)?.and_then(|v| v.parse().ok()).unwrap_or(0))
    }

    pub fn sb_add(&self, k: &str, n: i64) -> AppResult<i64> {
        let v = self.sb_num(k)? + n;
        self.sb_set(k, &v.to_string())?;
        Ok(v)
    }

    /// The toggle. Stays on across restarts until you turn it off.
    pub fn sb_on(&self) -> AppResult<bool> {
        Ok(self.sb_get("on")?.as_deref() == Some("1"))
    }

    pub fn sb_set_on(&self, on: bool) -> AppResult<()> {
        self.sb_set("on", if on { "1" } else { "0" })?;
        if on && self.sb_num("on_since")? == 0 {
            self.sb_set("on_since", &now_ms().to_string())?;
        }
        if !on {
            self.sb_set("on_since", "0")?;
        }
        Ok(())
    }

    pub fn sb_config(&self) -> AppResult<Config> {
        Ok(self.sb_get("config")?.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default())
    }

    pub fn sb_config_set(&self, c: &Config) -> AppResult<()> {
        self.sb_set("config", &json(c)?)
    }

    pub fn sb_slots(&self) -> AppResult<Slots> {
        Ok(self.sb_get("slots")?.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default())
    }

    pub fn sb_slots_set(&self, s: &Slots) -> AppResult<()> {
        self.sb_set("slots", &json(s)?)
    }

    /// Adds a job as found, or returns the row that is already there.
    pub fn sb_job_add(&self, j: &Job, at: i64) -> AppResult<Row> {
        self.with_conn(|c| {
            c.execute(
                "INSERT OR IGNORE INTO selfbuild_jobs (id, kind, lane, title, why, score, size, state, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'found', ?8, ?8)",
                params![j.id, j.kind, j.lane().id(), j.title, j.why, j.score, j.size, at],
            )?;
            Ok(())
        })?;
        self.sb_job(&j.id)
    }

    pub fn sb_job(&self, id: &str) -> AppResult<Row> {
        self.with_conn(|c| c.query_row(&format!("{COLS} WHERE id = ?1"), [id], row).optional()?.ok_or_else(|| AppError::Invalid("That job isn't in the log.".into())))
    }

    pub fn sb_jobs(&self, where_sql: &str, limit: i64) -> AppResult<Vec<Row>> {
        self.with_conn(|c| {
            let mut q = c.prepare(&format!("{COLS} {where_sql} LIMIT ?1"))?;
            let rows = q.query_map([limit], row)?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
    }

    pub fn sb_in_state(&self, states: &[&str]) -> AppResult<Vec<Row>> {
        let list = states.iter().filter(|s| STATES.contains(s)).map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        self.sb_jobs(&format!("WHERE state IN ({list}) ORDER BY rowid"), 100_000)
    }

    pub fn sb_count(&self, states: &[&str]) -> AppResult<i64> {
        let list = states.iter().filter(|s| STATES.contains(s)).map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        self.with_conn(|c| Ok(c.query_row(&format!("SELECT COUNT(*) FROM selfbuild_jobs WHERE state IN ({list})"), [], |r| r.get(0))?))
    }

    /// Moves a job between states. Fails when it isn't in `from` any more (something else moved it).
    pub fn sb_move(&self, id: &str, from: &[&str], to: &str, at: i64) -> AppResult<()> {
        let list = from.iter().filter(|s| STATES.contains(s)).map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
        let n = self.with_conn(|c| Ok(c.execute(&format!("UPDATE selfbuild_jobs SET state = ?2, updated_at = ?3 WHERE id = ?1 AND state IN ({list})"), params![id, to, at])?))?;
        if n == 0 { Err(AppError::Invalid("That job has moved on already.".into())) } else { Ok(()) }
    }

    pub fn sb_update(&self, r: &Row) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute(
                "UPDATE selfbuild_jobs SET state = ?2, branch = ?3, commit_id = ?4, proof = ?5, pictures = ?6, ai = ?7, minutes = ?8,
                    cost = ?9, tries = ?10, goal = ?11, why = ?12, updated_at = ?13 WHERE id = ?1",
                params![r.id, r.state, r.branch, r.commit_id, r.proof, json(&r.pictures)?, r.ai, r.minutes, r.cost, r.tries, r.goal, r.why, r.updated_at],
            )?;
            Ok(())
        })
    }

    /// Ids already tried (anything past found), so the finder skips them.
    pub fn sb_tried(&self) -> AppResult<std::collections::HashSet<String>> {
        self.with_conn(|c| {
            let mut q = c.prepare("SELECT id FROM selfbuild_jobs WHERE state != 'found'")?;
            let ids = q.query_map([], |r| r.get::<_, String>(0))?;
            Ok(ids.collect::<Result<_, _>>()?)
        })
    }

    /// Jobs attempted per lane (for the 40/35/25 split).
    pub fn sb_lane_counts(&self) -> AppResult<Vec<(Lane, i64)>> {
        self.with_conn(|c| {
            let mut q = c.prepare("SELECT lane, COUNT(*) FROM selfbuild_jobs WHERE state NOT IN ('found', 'working') GROUP BY lane")?;
            let rows = q.query_map([], |r| Ok((Lane::from_id(&r.get::<_, String>(0)?), r.get(1)?)))?;
            Ok(rows.collect::<Result<_, _>>()?)
        })
    }

    pub fn sb_page_open(&self, page: &str) -> AppResult<()> {
        let page: String = page.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').take(40).collect();
        if page.is_empty() {
            return Ok(());
        }
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO selfbuild_usage (page, opens, last) VALUES (?1, 1, ?2) ON CONFLICT(page) DO UPDATE SET opens = opens + 1, last = excluded.last",
                params![page, now_ms()],
            )?;
            Ok(())
        })
    }

    /// The pages you open most (name and count).
    pub fn sb_top_pages(&self, n: i64) -> AppResult<Vec<(String, i64)>> {
        self.with_conn(|c| {
            let mut q = c.prepare("SELECT page, opens FROM selfbuild_usage ORDER BY opens DESC, page LIMIT ?1")?;
            let rows = q.query_map([n], |r| Ok((r.get(0)?, r.get(1)?)))?;
            Ok(rows.collect::<Result<_, _>>()?)
        })
    }
}

/// One line of `next-log.jsonl`.
pub fn log_line(r: &Row) -> String {
    serde_json::json!({ "id": r.id, "result": r.state, "why": r.why, "at": r.updated_at }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Db {
        let db = Db::open_in_memory().unwrap();
        db.selfbuild_init().unwrap();
        db
    }

    #[test]
    fn next_defaults_to_the_g_drive_and_is_editable() {
        let c = Config::default();
        if cfg!(windows) {
            assert_eq!(c.folder, r"G:\OmnexWork\next");
        }
        assert_eq!((c.reserve, c.money_week, c.claude_per_day, c.job_minutes, c.free_gb), (40.0, 5.0, 12, 60, 30), "SELF-BUILD.md's starting limits");
        assert!(!c.auto_move, "Move safe fixes by themselves starts off");
        let d = db();
        let mut c2 = c.clone();
        c2.folder = if cfg!(windows) { r"D:\Elsewhere\next".into() } else { "/elsewhere/next".into() };
        d.sb_config_set(&c2).unwrap();
        assert_eq!(d.sb_config().unwrap().folder, c2.folder);
    }

    #[test]
    fn settings_that_could_reach_real_data_or_main_are_refused() {
        let (real, src, folder) = if cfg!(windows) {
            (r"C:\Users\x\AppData\Roaming\omnex", r"N:\CodingStuff\Omnex", r"G:\OmnexWork\next")
        } else {
            ("/home/x/.local/share/omnex", "/code/Omnex", "/work/next")
        };
        let ok = Config { folder: folder.into(), source: src.into(), ..Default::default() };
        assert!(check_config(&ok, Path::new(real)).is_ok());
        let bad = |f: &dyn Fn(&mut Config)| {
            let mut c = ok.clone();
            f(&mut c);
            check_config(&c, Path::new(real)).is_err()
        };
        assert!(bad(&|c| c.folder = format!("{real}/next")), "inside the real data");
        assert!(bad(&|c| c.folder = format!("{src}/next")), "inside the source repo");
        assert!(bad(&|c| c.folder = "next".into()), "not a full path");
        assert!(bad(&|c| c.owner_branch = "next".into()));
        assert!(bad(&|c| c.owner_branch = "omnex-kept".into()));
        assert!(bad(&|c| c.base = "-x".into()));
        assert!(bad(&|c| c.reserve = 140.0));
    }

    #[test]
    fn next_never_changes_main_or_your_branch() {
        assert!(may_change("next", "main") && may_change("next-job/abc", "main") && may_change("omnex-kept", "main"));
        for b in ["main", "master", "overhaul", "", "feature/x"] {
            assert!(!may_change(b, "overhaul"), "{b}");
        }
        assert!(!may_change("next", "next"), "your branch wins even if it were named next");
    }

    #[test]
    fn a_new_build_never_goes_into_the_working_slot() {
        let mut s = Slots::default();
        assert_eq!(s.empty(), Slot::A);
        s.live = Some(Slot::A);
        assert_eq!(s.empty(), Slot::B);
        s.live = Some(Slot::B);
        assert_eq!(s.empty(), Slot::A);
    }

    #[test]
    fn jobs_move_through_their_states() {
        let d = db();
        let j = ideas::job("bug", "x", "Fix x", "why", 4.0, 0.9, 2.5);
        let r = d.sb_job_add(&j, 10).unwrap();
        assert_eq!((r.state.as_str(), r.lane.as_str()), ("found", "fix"));
        assert!(d.sb_tried().unwrap().is_empty());
        d.sb_move("bug:x", &["found"], "working", 11).unwrap();
        assert!(d.sb_move("bug:x", &["found"], "working", 12).is_err(), "moved on already");
        assert!(d.sb_tried().unwrap().contains("bug:x"));
        assert_eq!(d.sb_lane_counts().unwrap(), vec![], "working doesn't count yet");
        d.sb_move("bug:x", &["working"], "next", 13).unwrap();
        assert_eq!(d.sb_lane_counts().unwrap(), vec![(Lane::Fix, 1)]);
        assert_eq!(d.sb_count(&["next", "waiting"]).unwrap(), 1);
        assert!(log_line(&d.sb_job("bug:x").unwrap()).contains("\"result\":\"next\""));
    }

    #[test]
    fn the_toggle_and_usage_stay_on_this_computer() {
        let d = db();
        assert!(!d.sb_on().unwrap());
        d.sb_set_on(true).unwrap();
        assert!(d.sb_on().unwrap() && d.sb_num("on_since").unwrap() > 0);
        d.sb_page_open("chat").unwrap();
        d.sb_page_open("chat").unwrap();
        d.sb_page_open("code; DROP TABLE x").unwrap();
        assert_eq!(d.sb_top_pages(5).unwrap()[0], ("chat".to_string(), 2));
        let synced = include_str!("../sync.rs");
        for t in ["selfbuild_jobs", "selfbuild_state", "selfbuild_usage"] {
            assert!(!synced.contains(t), "{t} is never synced");
        }
    }
}
