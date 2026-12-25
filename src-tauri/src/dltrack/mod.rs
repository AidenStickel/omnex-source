//! Downloads tracker: one list for everything Omnex downloads (Installs apps, AI models, Omnex updates,
//! the Library). Each source keeps doing its own work; it wraps the download in `track` and reports
//! bytes with `add` (or `absolute` when it only learns totals). The tracker runs one download at a time
//! (the rest wait in Up next), pauses, cancels, caps the speed, holds new starts in Game mode, keeps
//! the last 200 finished ones and sends `omnex://downloads` about four times a second.
//!
//! - model.rs: the data and plain rules (tested). hub.rs: the shared list. store.rs: saving, the
//!   event loop and the done/failed alerts. commands.rs: what the page calls.

pub mod commands;
pub mod hub;
pub mod model;
pub mod sources;
pub mod store;

use std::future::Future;
use std::time::{Duration, Instant};

use serde_json::Value;

use hub::Turn;
use model::{Job, Retry, State};

pub use store::start;

/// The event with the list (about four a second while something downloads).
pub const EVENT: &str = "omnex://downloads";
/// Sent once when a download finishes or fails: `{ id, name, ok, error }`.
pub const DONE_EVENT: &str = "omnex://download-done";

/// The error a download returns when it was cancelled from the Downloads page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stopped;
pub const STOPPED_TEXT: &str = "Cancelled from Downloads.";

impl std::fmt::Display for Stopped {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(STOPPED_TEXT)
    }
}
impl From<Stopped> for String {
    fn from(_: Stopped) -> String {
        STOPPED_TEXT.into()
    }
}
impl From<Stopped> for crate::error::AppError {
    fn from(_: Stopped) -> Self {
        crate::error::AppError::Invalid(STOPPED_TEXT.into())
    }
}

/// What a source tells the tracker about a new download.
#[derive(Clone, Debug)]
pub struct Spec {
    pub kind: &'static str,
    pub source: &'static str,
    pub key: String,
    pub name: String,
    pub total: Option<u64>,
    pub dest: Option<String>,
    pub pausable: bool,
    pub capped: bool,
    pub cancellable: bool,
    pub retry: Option<Retry>,
    /// An error with exactly this text means the source paused itself (its part file is kept).
    pub stopped_text: Option<&'static str>,
}

impl Spec {
    /// A download Omnex streams itself: it can pause, and the speed cap applies.
    pub fn new(kind: &'static str, source: &'static str, key: impl Into<String>, name: impl Into<String>) -> Spec {
        Spec { kind, source, key: key.into(), name: name.into(), total: None, dest: None, pausable: true, capped: true, cancellable: true, retry: None, stopped_text: None }
    }
    pub fn total(mut self, t: u64) -> Spec {
        self.total = (t > 0).then_some(t);
        self
    }
    pub fn dest(mut self, d: impl Into<String>) -> Spec {
        self.dest = Some(d.into()).filter(|d: &String| !d.is_empty());
        self
    }
    /// Another program moves the bytes (winget, Ollama, LM Studio, the updater): no pause, no cap.
    pub fn external(mut self) -> Spec {
        self.pausable = false;
        self.capped = false;
        self
    }
    pub fn no_cancel(mut self) -> Spec {
        self.cancellable = false;
        self
    }
    pub fn retry(mut self, command: &str, args: Value) -> Spec {
        self.retry = Some(Retry { command: command.into(), args, channel: None });
        self
    }
    /// The retry command takes a progress Channel in this argument.
    pub fn channel(mut self, arg: &str) -> Spec {
        if let Some(r) = self.retry.as_mut() {
            r.channel = Some(arg.into());
        }
        self
    }
    pub fn stopped_text(mut self, t: &'static str) -> Spec {
        self.stopped_text = Some(t);
        self
    }

    fn job(self, id: String, now: i64) -> Job {
        Job {
            id,
            kind: self.kind.into(),
            source: self.source.into(),
            key: format!("{}:{}", self.source, self.key),
            name: self.name.chars().take(160).collect(),
            total: self.total,
            done: 0,
            speed: 0.0,
            eta: None,
            pct: None,
            state: State::Queued,
            dest: self.dest,
            error: None,
            phase: None,
            pausable: self.pausable,
            cancellable: self.cancellable,
            capped: self.capped,
            retry: self.retry,
            queued_at: now,
            started_at: None,
            ended_at: None,
            sample_done: 0,
        }
    }
}

tokio::task_local! {
    static CURRENT: String;
}

fn current() -> Option<String> {
    CURRENT.try_with(|id| id.clone()).ok()
}

fn now() -> i64 {
    crate::storage::now_ms()
}

/// Adds a download to the queue and returns its id (the page and `track` use it).
pub fn enqueue(spec: Spec) -> String {
    let id = uuid::Uuid::new_v4().to_string();
    let job = spec.job(id.clone(), now());
    hub::with(|h| {
        h.history.retain(|old| old.key != job.key); // a new try replaces the old entry
        h.history_dirty = true;
        h.add(job)
    });
    id
}

/// Waits until it is this download's turn (one at a time, not paused, Game mode off).
pub async fn wait_turn(id: &str) -> Result<(), Stopped> {
    loop {
        match hub::with(|h| h.turn(id, now())) {
            Turn::Go => return Ok(()),
            Turn::Stop => return Err(Stopped),
            Turn::Wait => tokio::time::sleep(Duration::from_millis(250)).await,
        }
    }
}

async fn watch_cancel(id: &str) {
    loop {
        let stop = hub::with(|h| h.controls.get(id).is_none_or(|c| c.cancel.load(std::sync::atomic::Ordering::SeqCst)));
        if stop {
            return;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Ends a live download and sends the alerts.
pub fn finish(id: &str, state: State, error: Option<String>) {
    if let Some(job) = hub::with(|h| h.finish(id, state, error, now())) {
        store::ended(&job);
    }
}

/// Marks a download cancelled if its future is dropped before it ends (an abort or a window closing).
struct Guard(Option<String>);
impl Drop for Guard {
    fn drop(&mut self) {
        if let Some(id) = self.0.take() {
            finish(&id, State::Cancelled, Some("Stopped before it finished.".into()));
        }
    }
}

/// Runs one download through the tracker: waits its turn, runs `fut`, then records how it ended.
/// Inside `fut`, `add`, `skip`, `absolute`, `phase`… report on this download. A `track` inside another
/// one (the same task) just runs its future, so nothing waits for itself.
pub async fn track<T, E>(spec: Spec, fut: impl Future<Output = Result<T, E>>) -> Result<T, E>
where
    E: From<Stopped> + std::fmt::Display,
{
    if current().is_some() {
        return fut.await;
    }
    let stopped_text = spec.stopped_text;
    let id = enqueue(spec);
    let mut guard = Guard(Some(id.clone()));
    let run = async {
        wait_turn(&id).await.map_err(E::from)?;
        fut.await
    };
    let r = CURRENT
        .scope(id.clone(), async {
            tokio::select! {
                r = run => r,
                _ = watch_cancel(&id) => Err(E::from(Stopped)),
            }
        })
        .await;
    guard.0 = None;
    let (cancelled, by_source) = hub::with(|h| {
        h.controls.get(&id).map(|c| (c.cancel.load(std::sync::atomic::Ordering::SeqCst), c.source_paused.load(std::sync::atomic::Ordering::SeqCst))).unwrap_or((true, false))
    });
    let error = r.as_ref().err().map(|e| e.to_string());
    let by_source = by_source || (error.is_some() && error.as_deref() == stopped_text);
    let state = model::ending(r.is_ok(), cancelled, by_source);
    finish(&id, state, if state == State::Done { None } else { error });
    r
}

// ---------- reports from inside a tracked download ----------

/// `n` more bytes arrived. Waits while paused (and under the speed cap); fails when cancelled.
pub async fn add(n: u64) -> Result<(), Stopped> {
    let Some(id) = current() else { return Ok(()) };
    let wait = hub::with(|h| h.bytes(&id, n, Instant::now()));
    let running = hub::with(|h| h.jobs.iter().any(|j| j.id == id && j.state == State::Running));
    if !running {
        wait_turn(&id).await?;
    }
    if wait > 0.0 {
        tokio::time::sleep(Duration::from_secs_f64(wait.min(5.0))).await;
    }
    if hub::with(|h| h.controls.get(&id).is_none_or(|c| c.cancel.load(std::sync::atomic::Ordering::SeqCst))) {
        return Err(Stopped);
    }
    Ok(())
}

/// Bytes already on disk from an earlier try (a resumed download).
pub fn skip(n: u64) {
    if let Some(id) = current() {
        hub::with(|h| h.skip(&id, n));
    }
}

/// One chunk from the updater's callback (`total` is the full size when known).
pub fn chunk(n: usize, total: Option<u64>) {
    if let Some(id) = current() {
        hub::with(|h| {
            if let Some(j) = h.job_mut(&id) {
                j.done = j.done.saturating_add(n as u64);
                if j.total.is_none() {
                    j.total = total.filter(|t| *t > 0);
                }
                h.dirty = true;
            }
        });
    }
}

/// Totals a source reports itself (Ollama, LM Studio, the Library's file).
pub fn absolute(done: u64, total: u64) {
    if let Some(id) = current() {
        hub::with(|h| h.absolute(&id, done, Some(total)));
    }
}

/// The full size, once the source learns it.
pub fn set_total(total: u64) {
    if let Some(id) = current() {
        hub::with(|h| h.absolute(&id, h.jobs.iter().find(|j| j.id == id).map(|j| j.done).unwrap_or(0), Some(total)));
    }
}

/// A percent, for downloads that report no bytes (winget).
pub fn percent(p: Option<f64>) {
    if let (Some(id), Some(p)) = (current(), p) {
        hub::with(|h| {
            if let Some(j) = h.job_mut(&id) {
                j.pct = Some(p.clamp(0.0, 100.0));
                h.dirty = true;
            }
        });
    }
}

/// What it is doing now ("Checking the SHA-256", "Unpacking").
pub fn phase(text: &str) {
    if let Some(id) = current() {
        hub::with(|h| {
            if let Some(j) = h.job_mut(&id) {
                j.phase = Some(text.chars().take(120).collect()).filter(|s: &String| !s.is_empty());
                h.dirty = true;
            }
        });
    }
}

/// A source's own progress step: everything but plain download lines becomes the phase.
pub fn stage(stage: &str, line: &str) {
    if stage != "download" {
        phase(line);
    }
}

/// Where the files end up (for Open folder).
pub fn dest(path: &std::path::Path) {
    if let Some(id) = current() {
        hub::with(|h| {
            if let Some(j) = h.job_mut(&id) {
                j.dest = Some(path.display().to_string());
                h.dirty = true;
            }
        });
    }
}

/// The source stopped by itself and kept its part file: show it as paused, not done.
pub fn paused_by_source() {
    if let Some(id) = current() {
        hub::with(|h| {
            if let Some(c) = h.controls.get(&id) {
                c.source_paused.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        });
    }
}

/// Reads a whole response body while reporting it (size from Content-Length).
pub async fn body(r: reqwest::Response) -> Result<Vec<u8>, String> {
    use futures_util::StreamExt;
    if let Some(t) = r.content_length() {
        set_total(t);
    }
    let mut out = Vec::new();
    let mut s = r.bytes_stream();
    while let Some(c) = s.next().await {
        let c = c.map_err(|e| format!("The download stopped: {e}"))?;
        out.extend_from_slice(&c);
        add(c.len() as u64).await?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests;
