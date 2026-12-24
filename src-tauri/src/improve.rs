//! 5.15 Improve: the rules behind the Improve page.
//!
//! Omnex keeps proposing one small change at a time, tests it against what is in use now, and keeps it only
//! when it is really better. This file holds the parts that must never depend on an AI's opinion:
//! - which area to work on next (`next_track`),
//! - which AI does the work (`pick_worker`: cloud when available, home AI when not),
//! - whether a change is better (`judge`, on paired tests),
//! - whether it may go live alone or must wait for the owner (`after_keep`),
//! - which files the loop may never touch (`protected`),
//! - a ledger with undo (`Db::improve_*`).
//!
//! Deterministic: no AI is asked anything here.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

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
    ];
    const UNDER: &[&str] = &["src-tauri/capabilities/", "scripts/", "selfhost/", ".github/", ".git/", ".omnex/", "improve/tests/"];
    EXACT.contains(&p) || UNDER.iter().any(|u| p.starts_with(u)) || p.rsplit('/').next().is_some_and(|f| f.starts_with(".env"))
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
}

impl Db {
    pub fn improve_init(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute_batch(
                "CREATE TABLE IF NOT EXISTS improve_changes (
                    id TEXT PRIMARY KEY, track TEXT NOT NULL, title TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL,
                    state TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS improve_changes_track ON improve_changes(track, created_at);",
            )?;
            Ok(())
        })
    }

    pub fn improve_propose(&self, track: Track, title: &str, before: &str, after: &str) -> AppResult<String> {
        let id = new_id();
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO improve_changes (id, track, title, before, after, state, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'testing', ?6)",
                params![id, track.id(), title, before, after, now_ms()],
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
            let mut q = c.prepare("SELECT id, track, title, before, after, state, why, created_at FROM improve_changes ORDER BY rowid DESC LIMIT ?1")?;
            let rows = q.query_map([limit], |r| {
                Ok(Change { id: r.get(0)?, track: r.get(1)?, title: r.get(2)?, before: r.get(3)?, after: r.get(4)?, state: r.get(5)?, why: r.get(6)?, created_at: r.get(7)? })
            })?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })
    }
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
