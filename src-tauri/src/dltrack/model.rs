//! The Downloads tracker's data and its plain rules (no Tauri, no clock): job states, the one-at-a-time
//! queue, speed smoothing, time left and the speed cap. Tests at the bottom.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Where a download is in its life.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Queued,
    Running,
    Paused,
    Failed,
    Done,
    Cancelled,
}

impl State {
    /// Still waiting, running or paused in this session (not in the history yet).
    pub fn live(self) -> bool {
        matches!(self, State::Queued | State::Running | State::Paused)
    }
}

/// How the page starts a stopped download again: the command that started it, with its arguments.
/// `channel` names an argument that takes a progress Channel (the page passes a fresh one).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Retry {
    pub command: String,
    pub args: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<String>,
}

/// One download, as the bar and the Downloads page show it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    /// app, model, update, library or file.
    pub kind: String,
    /// The part of Omnex that started it (installs, models, versions, library…).
    pub source: String,
    /// One download per key: a new one replaces a finished or failed one with the same key.
    pub key: String,
    pub name: String,
    pub total: Option<u64>,
    pub done: u64,
    /// Bytes a second, smoothed.
    pub speed: f64,
    /// Seconds left.
    pub eta: Option<u64>,
    /// Percent, for downloads that report a percent but no bytes (winget).
    pub pct: Option<f64>,
    pub state: State,
    pub dest: Option<String>,
    pub error: Option<String>,
    /// What it is doing now (Checking, Unpacking…).
    pub phase: Option<String>,
    pub pausable: bool,
    pub cancellable: bool,
    /// Omnex streams the bytes itself, so the speed cap applies.
    pub capped: bool,
    pub retry: Option<Retry>,
    pub queued_at: i64,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// Bytes counted at the last speed sample (not sent).
    #[serde(skip)]
    pub sample_done: u64,
}

/// The owner's Downloads settings (per computer).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Speed cap in megabytes a second; 0 is no cap.
    pub limit_mbps: f64,
    /// Queued downloads wait while Game mode is on.
    pub pause_in_game: bool,
    /// A pop-up note (and an Inbox note) when a download finishes or fails.
    pub popup: bool,
    /// A short sound when a download finishes or fails.
    pub sound: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { limit_mbps: 0.0, pause_in_game: true, popup: true, sound: true }
    }
}

impl Settings {
    /// Cleans a saved or sent value: no negative or absurd caps.
    pub fn clean(mut self) -> Self {
        if !self.limit_mbps.is_finite() || self.limit_mbps < 0.0 {
            self.limit_mbps = 0.0;
        }
        self.limit_mbps = self.limit_mbps.min(10_000.0);
        self
    }
    /// The cap in bytes a second, when there is one.
    pub fn limit_bps(&self) -> Option<f64> {
        (self.limit_mbps > 0.0).then_some(self.limit_mbps * 1_000_000.0)
    }
}

/// How many finished, failed and cancelled downloads are kept.
pub const HISTORY_MAX: usize = 200;

// ---------- the queue: one download at a time ----------

/// Whether `id` may start now: nothing else runs, it is the first queued job, and nothing holds the queue.
pub fn may_start(jobs: &[Job], id: &str, held: bool) -> bool {
    if held || jobs.iter().any(|j| j.state == State::Running) {
        return false;
    }
    jobs.iter().find(|j| j.state == State::Queued).is_some_and(|j| j.id == id)
}

/// Moves a live job within the queue: "top", "up" or "down". False when nothing moved.
pub fn reorder(jobs: &mut [Job], id: &str, how: &str) -> bool {
    let Some(i) = jobs.iter().position(|j| j.id == id && j.state.live()) else { return false };
    let target = match how {
        "top" => 0,
        "up" => match jobs[..i].iter().rposition(|j| j.state.live()) {
            Some(k) => k,
            None => return false,
        },
        "down" => match jobs[i + 1..].iter().position(|j| j.state.live()) {
            Some(k) => i + 1 + k,
            None => return false,
        },
        _ => return false,
    };
    if target == i {
        return false;
    }
    if target < i {
        jobs[target..=i].rotate_right(1);
    } else {
        jobs[i..=target].rotate_left(1);
    }
    true
}

/// Puts a resumed job back in line, just after the running one (it goes next).
pub fn requeue_next(jobs: &mut Vec<Job>, id: &str) {
    let Some(i) = jobs.iter().position(|j| j.id == id) else { return };
    let mut j = jobs.remove(i);
    j.state = State::Queued;
    let at = jobs.iter().position(|x| x.state != State::Running).unwrap_or(jobs.len());
    jobs.insert(at, j);
}

/// Adds a finished job to the front of the history, drops older ones with the same key, keeps HISTORY_MAX.
pub fn into_history(history: &mut Vec<Job>, job: Job) {
    history.retain(|h| h.key != job.key && h.id != job.id);
    history.insert(0, job);
    history.truncate(HISTORY_MAX);
}

// ---------- speed, time left and the cap ----------

/// Smoothed speed from the last value and a new reading (bytes a second).
pub fn smooth(prev: f64, now: f64) -> f64 {
    if prev <= 0.0 { now } else { prev * 0.7 + now * 0.3 }
}

/// Seconds left, when the size is known and it is moving.
pub fn eta(done: u64, total: Option<u64>, speed: f64) -> Option<u64> {
    let t = total?;
    if speed < 1.0 || done >= t {
        return None;
    }
    Some(((t - done) as f64 / speed).ceil() as u64)
}

/// Seconds to wait so `bytes` sent over `elapsed` seconds stay under `limit` bytes a second.
pub fn cap_wait(bytes: u64, elapsed: f64, limit: Option<f64>) -> f64 {
    match limit {
        Some(l) if l > 0.0 => (bytes as f64 / l - elapsed).max(0.0),
        _ => 0.0,
    }
}

/// How a download ended, from its result.
pub fn ending(ok: bool, cancelled: bool, paused_by_source: bool) -> State {
    if paused_by_source {
        State::Paused
    } else if cancelled {
        State::Cancelled
    } else if ok {
        State::Done
    } else {
        State::Failed
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn job(id: &str, state: State) -> Job {
        Job {
            id: id.into(),
            kind: "file".into(),
            source: "test".into(),
            key: id.into(),
            name: id.into(),
            total: None,
            done: 0,
            speed: 0.0,
            eta: None,
            pct: None,
            state,
            dest: None,
            error: None,
            phase: None,
            pausable: true,
            cancellable: true,
            capped: true,
            retry: None,
            queued_at: 0,
            started_at: None,
            ended_at: None,
            sample_done: 0,
        }
    }
    fn ids(jobs: &[Job]) -> Vec<&str> {
        jobs.iter().map(|j| j.id.as_str()).collect()
    }

    #[test]
    fn only_the_first_queued_job_starts_and_only_when_nothing_runs() {
        let mut jobs = vec![job("a", State::Paused), job("b", State::Queued), job("c", State::Queued)];
        assert!(may_start(&jobs, "b", false), "a paused job is skipped");
        assert!(!may_start(&jobs, "c", false), "c waits for b");
        assert!(!may_start(&jobs, "b", true), "Game mode holds the queue");
        jobs[1].state = State::Running;
        assert!(!may_start(&jobs, "c", false), "one at a time");
        jobs[1].state = State::Done;
        assert!(may_start(&jobs, "c", false));
    }

    #[test]
    fn the_queue_moves_up_down_and_to_the_top() {
        let mut jobs = vec![job("a", State::Running), job("b", State::Queued), job("c", State::Queued), job("d", State::Queued)];
        assert!(reorder(&mut jobs, "d", "top"));
        assert_eq!(ids(&jobs), ["d", "a", "b", "c"]);
        assert!(reorder(&mut jobs, "b", "down"));
        assert_eq!(ids(&jobs), ["d", "a", "c", "b"]);
        assert!(reorder(&mut jobs, "c", "up"));
        assert_eq!(ids(&jobs), ["d", "c", "a", "b"]);
        assert!(!reorder(&mut jobs, "b", "down"), "already last");
        assert!(!reorder(&mut jobs, "d", "up"), "already first");
        assert!(!reorder(&mut jobs, "x", "top"), "unknown id");
        assert!(!reorder(&mut jobs, "a", "sideways"));
    }

    #[test]
    fn a_resumed_job_goes_next_after_the_running_one() {
        let mut jobs = vec![job("a", State::Running), job("b", State::Queued), job("c", State::Paused)];
        requeue_next(&mut jobs, "c");
        assert_eq!(ids(&jobs), ["a", "c", "b"]);
        assert_eq!(jobs[1].state, State::Queued);
    }

    #[test]
    fn history_keeps_the_newest_two_hundred_and_one_per_key() {
        let mut h = Vec::new();
        for i in 0..250 {
            into_history(&mut h, job(&format!("j{i}"), State::Done));
        }
        assert_eq!(h.len(), HISTORY_MAX);
        assert_eq!(h[0].id, "j249");
        let mut again = job("new", State::Failed);
        again.key = "j249".into();
        into_history(&mut h, again);
        assert_eq!(h[0].id, "new");
        assert!(!h.iter().any(|j| j.id == "j249"), "a retry replaces the old entry");
    }

    #[test]
    fn speed_is_smoothed_and_time_left_follows_it() {
        assert_eq!(smooth(0.0, 100.0), 100.0);
        assert!((smooth(100.0, 200.0) - 130.0).abs() < 1e-9);
        assert_eq!(eta(50, Some(150), 10.0), Some(10));
        assert_eq!(eta(50, Some(151), 10.0), Some(11), "rounds up");
        assert_eq!(eta(50, None, 10.0), None, "unknown size");
        assert_eq!(eta(50, Some(150), 0.0), None, "not moving");
        assert_eq!(eta(150, Some(150), 10.0), None, "finished");
    }

    #[test]
    fn the_speed_cap_waits_only_when_ahead() {
        assert_eq!(cap_wait(1_000_000, 0.5, None), 0.0);
        assert!((cap_wait(1_000_000, 0.5, Some(1_000_000.0)) - 0.5).abs() < 1e-9);
        assert_eq!(cap_wait(1_000_000, 2.0, Some(1_000_000.0)), 0.0);
        let s = Settings { limit_mbps: 2.5, ..Default::default() };
        assert_eq!(s.limit_bps(), Some(2_500_000.0));
        assert_eq!(Settings::default().limit_bps(), None);
        assert_eq!(Settings { limit_mbps: -3.0, ..Default::default() }.clean().limit_mbps, 0.0);
        assert_eq!(Settings { limit_mbps: f64::NAN, ..Default::default() }.clean().limit_mbps, 0.0);
    }

    #[test]
    fn endings() {
        assert_eq!(ending(true, false, false), State::Done);
        assert_eq!(ending(false, false, false), State::Failed);
        assert_eq!(ending(false, true, false), State::Cancelled);
        assert_eq!(ending(true, false, true), State::Paused);
        assert!(State::Paused.live() && !State::Done.live());
    }

    #[test]
    fn settings_and_jobs_use_the_page_names() {
        let v = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(v, serde_json::json!({ "limitMbps": 0.0, "pauseInGame": true, "popup": true, "sound": true }));
        let s: Settings = serde_json::from_str(r#"{"limitMbps":3}"#).unwrap();
        assert!(s.pause_in_game, "missing fields keep their defaults");
        let v = serde_json::to_value(job("a", State::Queued)).unwrap();
        for k in ["id", "kind", "source", "name", "total", "done", "speed", "eta", "state", "dest", "error", "pausable", "cancellable", "retry", "queuedAt", "startedAt", "endedAt"] {
            assert!(v.get(k).is_some(), "{k}");
        }
        assert!(v.get("sampleDone").is_none());
        assert_eq!(v["state"], "queued");
    }
}
