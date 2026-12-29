//! The tracker's one shared list: live downloads in queue order, the history, settings and the speed
//! numbers. Every change goes through `with`, which marks the list changed for the next event.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Instant;

use serde::Serialize;

use super::model::{self, Job, Settings, State};

/// Stop flags for one live download.
#[derive(Default)]
pub struct Control {
    pub cancel: AtomicBool,
    /// The source stopped it itself and kept the part already downloaded (shown as paused).
    pub source_paused: AtomicBool,
}

#[derive(Default)]
pub struct Hub {
    pub jobs: Vec<Job>,
    pub history: Vec<Job>,
    pub controls: HashMap<String, Arc<Control>>,
    pub settings: Settings,
    /// Game mode is on (read by the event loop).
    pub game: bool,
    pub dirty: bool,
    pub history_dirty: bool,
    /// Network speed now and the highest this session, bytes a second.
    pub net: f64,
    pub peak: f64,
    /// Omnex's own disk writes, bytes a second.
    pub disk: f64,
    cap_start: Option<Instant>,
    cap_bytes: u64,
    last_sample: Option<Instant>,
}

static HUB: LazyLock<Mutex<Hub>> = LazyLock::new(|| Mutex::new(Hub::default()));

/// Runs `f` on the shared list.
pub fn with<R>(f: impl FnOnce(&mut Hub) -> R) -> R {
    let mut h = HUB.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut h)
}

/// What the bar and the page get.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// Running, queued and paused downloads, in queue order.
    pub active: Vec<Job>,
    /// Finished, failed, cancelled and stopped ones, newest first (only when it changed, in events).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history: Option<Vec<Job>>,
    pub net: f64,
    pub peak: f64,
    pub disk: f64,
    /// Queued downloads are waiting for Game mode to end.
    pub held: bool,
    pub settings: Settings,
}

/// Start-or-wait answer for a queued download.
#[derive(Debug, PartialEq)]
pub enum Turn {
    Go,
    Wait,
    Stop,
}

impl Hub {
    pub fn held(&self) -> bool {
        self.settings.pause_in_game && self.game
    }

    pub fn job_mut(&mut self, id: &str) -> Option<&mut Job> {
        self.jobs.iter_mut().find(|j| j.id == id)
    }

    pub fn add(&mut self, job: Job) -> Arc<Control> {
        let c = Arc::new(Control::default());
        self.controls.insert(job.id.clone(), c.clone());
        self.jobs.push(job);
        self.dirty = true;
        c
    }

    /// Starts `id` when it is its turn.
    pub fn turn(&mut self, id: &str, now: i64) -> Turn {
        if self.controls.get(id).is_none_or(|c| c.cancel.load(Ordering::SeqCst)) {
            return Turn::Stop;
        }
        let held = self.held();
        let ok = model::may_start(&self.jobs, id, held);
        let Some(j) = self.job_mut(id) else { return Turn::Stop };
        match j.state {
            State::Running => Turn::Go,
            State::Queued if ok => {
                j.state = State::Running;
                j.started_at.get_or_insert(now);
                j.sample_done = j.done;
                self.dirty = true;
                Turn::Go
            }
            _ => Turn::Wait,
        }
    }

    /// Ends a live download: it leaves the queue and goes to the front of the history.
    pub fn finish(&mut self, id: &str, state: State, error: Option<String>, now: i64) -> Option<Job> {
        let i = self.jobs.iter().position(|j| j.id == id)?;
        let mut j = self.jobs.remove(i);
        self.controls.remove(id);
        j.state = state;
        j.error = error;
        j.ended_at = Some(now);
        j.speed = 0.0;
        j.eta = None;
        if state == State::Done
            && let Some(t) = j.total
        {
            j.done = j.done.max(t);
        }
        model::into_history(&mut self.history, j.clone());
        self.dirty = true;
        self.history_dirty = true;
        Some(j)
    }

    pub fn pause(&mut self, id: &str) -> Result<(), String> {
        let j = self.job_mut(id).ok_or("That download isn't running any more.")?;
        if !j.pausable {
            return Err("This download can't pause. You can cancel it.".into());
        }
        if matches!(j.state, State::Running | State::Queued) {
            j.state = State::Paused;
            j.speed = 0.0;
            j.eta = None;
            self.dirty = true;
        }
        Ok(())
    }

    pub fn resume(&mut self, id: &str) -> Result<(), String> {
        let j = self.job_mut(id).ok_or("That download isn't waiting any more.")?;
        if j.state == State::Paused {
            model::requeue_next(&mut self.jobs, id);
            self.dirty = true;
        }
        Ok(())
    }

    pub fn cancel(&mut self, id: &str) -> Result<(), String> {
        let j = self.jobs.iter().find(|j| j.id == id).ok_or("That download isn't running any more.")?;
        if !j.cancellable {
            return Err("This download can't be stopped from Omnex.".into());
        }
        if let Some(c) = self.controls.get(id) {
            c.cancel.store(true, Ordering::SeqCst);
        }
        Ok(())
    }

    /// Pauses (or resumes) every download that can pause. Returns how many changed.
    pub fn pause_all(&mut self, pause: bool) -> usize {
        let ids: Vec<String> = self.jobs.iter().filter(|j| j.pausable && (j.state == State::Paused) != pause).map(|j| j.id.clone()).collect();
        for id in &ids {
            let _ = if pause { self.pause(id) } else { self.resume(id) };
        }
        ids.len()
    }

    pub fn reorder(&mut self, id: &str, how: &str) -> bool {
        let moved = model::reorder(&mut self.jobs, id, how);
        self.dirty |= moved;
        moved
    }

    /// Bytes arrived for `id`. Returns how long to wait to stay under the speed cap (seconds).
    pub fn bytes(&mut self, id: &str, n: u64, at: Instant) -> f64 {
        let limit = self.settings.limit_bps();
        let Some(j) = self.job_mut(id) else { return 0.0 };
        j.done = j.done.saturating_add(n);
        let capped = j.capped;
        self.dirty = true;
        if !capped || limit.is_none() {
            return 0.0;
        }
        let start = match self.cap_start {
            Some(s) if at.duration_since(s).as_secs_f64() < 1.0 => s,
            _ => {
                self.cap_bytes = 0;
                self.cap_start = Some(at);
                at
            }
        };
        self.cap_bytes += n;
        model::cap_wait(self.cap_bytes, at.duration_since(start).as_secs_f64(), limit)
    }

    /// Bytes already on disk from an earlier try (not counted as speed).
    pub fn skip(&mut self, id: &str, n: u64) {
        if let Some(j) = self.job_mut(id) {
            j.done = j.done.saturating_add(n);
            j.sample_done = j.sample_done.saturating_add(n);
            self.dirty = true;
        }
    }

    /// Progress a source reports as totals (Ollama, LM Studio, the updater).
    pub fn absolute(&mut self, id: &str, done: u64, total: Option<u64>) {
        if let Some(j) = self.job_mut(id) {
            if done < j.done {
                j.sample_done = done; // a new layer or file started: no negative speed
            }
            j.done = done;
            if let Some(t) = total.filter(|t| *t > 0) {
                j.total = Some(t);
            }
            self.dirty = true;
        }
    }

    /// Takes a speed reading for the running download (the event loop calls this a few times a second).
    pub fn sample(&mut self, at: Instant) {
        let dt = self.last_sample.map(|t| at.duration_since(t).as_secs_f64()).unwrap_or(0.0);
        self.last_sample = Some(at);
        let mut net = 0.0;
        for j in self.jobs.iter_mut().filter(|j| j.state == State::Running) {
            if dt > 0.05 {
                let now = j.done.saturating_sub(j.sample_done) as f64 / dt;
                j.speed = model::smooth(j.speed, now);
                j.sample_done = j.done;
                j.eta = model::eta(j.done, j.total, j.speed);
            }
            net += j.speed;
        }
        self.net = net;
        self.peak = self.peak.max(net);
    }

    pub fn running(&self) -> bool {
        self.jobs.iter().any(|j| j.state == State::Running)
    }

    pub fn snapshot(&mut self, with_history: bool) -> Snapshot {
        if with_history {
            self.history_dirty = false;
        }
        self.dirty = false;
        Snapshot {
            active: self.jobs.clone(),
            history: with_history.then(|| self.history.clone()),
            net: self.net,
            peak: self.peak,
            disk: self.disk,
            held: self.held() && self.jobs.iter().any(|j| j.state == State::Queued),
            settings: self.settings.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::model::tests::job;
    use super::*;
    use std::time::Duration;

    fn hub(states: &[(&str, State)]) -> Hub {
        let mut h = Hub::default();
        for (id, s) in states {
            h.add(job(id, *s));
        }
        h
    }

    #[test]
    fn turns_go_in_order_and_cancel_stops_a_waiting_job() {
        let mut h = hub(&[("a", State::Queued), ("b", State::Queued)]);
        assert_eq!(h.turn("b", 1), Turn::Wait);
        assert_eq!(h.turn("a", 1), Turn::Go);
        assert_eq!(h.jobs[0].started_at, Some(1));
        assert_eq!(h.turn("b", 2), Turn::Wait, "one at a time");
        h.cancel("b").unwrap();
        assert_eq!(h.turn("b", 2), Turn::Stop);
        h.finish("a", State::Done, None, 3);
        assert_eq!(h.history[0].id, "a");
        assert_eq!(h.turn("zz", 3), Turn::Stop);
    }

    #[test]
    fn game_mode_holds_new_starts_only_when_the_setting_is_on() {
        let mut h = hub(&[("a", State::Queued)]);
        h.game = true;
        assert_eq!(h.turn("a", 1), Turn::Wait);
        assert!(h.snapshot(false).held);
        h.settings.pause_in_game = false;
        assert_eq!(h.turn("a", 1), Turn::Go);
    }

    #[test]
    fn pausing_frees_the_queue_and_resume_goes_next() {
        let mut h = hub(&[("a", State::Queued), ("b", State::Queued)]);
        assert_eq!(h.turn("a", 1), Turn::Go);
        h.pause("a").unwrap();
        assert_eq!(h.turn("b", 2), Turn::Go, "the next one starts while a is paused");
        h.resume("a").unwrap();
        assert_eq!(h.jobs.iter().map(|j| j.id.as_str()).collect::<Vec<_>>(), ["b", "a"]);
        assert_eq!(h.turn("a", 3), Turn::Wait);
        let mut fixed = job("c", State::Queued);
        fixed.pausable = false;
        fixed.cancellable = false;
        h.add(fixed);
        assert!(h.pause("c").is_err());
        assert!(h.cancel("c").is_err());
        assert_eq!(h.pause_all(true), 2, "a and b pause; c can't");
        assert_eq!(h.pause_all(false), 2);
    }

    #[test]
    fn bytes_count_speed_and_the_cap_asks_to_wait() {
        let mut h = hub(&[("a", State::Queued)]);
        h.turn("a", 1);
        let t0 = Instant::now();
        h.sample(t0);
        h.skip("a", 500);
        assert_eq!(h.bytes("a", 1000, t0), 0.0, "no cap");
        h.sample(t0 + Duration::from_secs(1));
        assert!((h.jobs[0].speed - 1000.0).abs() < 1e-6, "skipped bytes aren't speed: {}", h.jobs[0].speed);
        assert_eq!(h.jobs[0].done, 1500);
        assert_eq!(h.peak, 1000.0);
        h.settings.limit_mbps = 1.0;
        let t1 = t0 + Duration::from_secs(5);
        assert!((h.bytes("a", 500_000, t1) - 0.5).abs() < 1e-6);
        assert!((h.bytes("a", 500_000, t1 + Duration::from_millis(500)) - 0.5).abs() < 1e-6);
        h.jobs[0].capped = false;
        assert_eq!(h.bytes("a", 5_000_000, t1), 0.0, "the cap only applies where Omnex streams the bytes");
    }

    #[test]
    fn reported_totals_fill_size_and_never_make_speed_negative() {
        let mut h = hub(&[("a", State::Queued)]);
        h.turn("a", 1);
        h.absolute("a", 800, Some(1000));
        h.absolute("a", 100, Some(0));
        assert_eq!(h.jobs[0].total, Some(1000), "a zero total keeps the known size");
        let t = Instant::now();
        h.sample(t);
        h.sample(t + Duration::from_secs(1));
        assert!(h.jobs[0].speed >= 0.0);
        let done = h.finish("a", State::Done, None, 5).unwrap();
        assert_eq!(done.done, 1000, "done fills the bar");
        let snap = h.snapshot(true);
        assert!(snap.active.is_empty() && snap.history.unwrap().len() == 1);
        assert!(!h.history_dirty);
    }
}
