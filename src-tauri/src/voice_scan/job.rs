//! The local-AI job: every new thing goes to the local AI, `BATCH` at a time, in the background. Progress is
//! saved after each batch (`store`), so the job can be paused, resumed after a restart, or stopped; stopping
//! keeps every suggestion made so far. The window shows a progress bar with time left.

use std::future::Future;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::store::{ai_put, js, state_get, state_set};
use super::suggest::{parse_suggestions, suggest_system, suggest_user};
use super::{Candidate, Target};
use crate::error::AppResult;
use crate::storage::Db;

pub const RUN: u8 = 0;
pub const PAUSE: u8 = 1;
pub const STOP: u8 = 2;

const JOB: &str = "job";
const QUEUE: &str = "job.queue";
/// Tries per batch before it is skipped.
const TRIES: usize = 3;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    /// running | paused | stopped | done
    pub status: String,
    /// Batches in all, and finished (answered or skipped).
    pub total: usize,
    pub done: usize,
    pub failed: usize,
    /// Things sent to the AI, and suggestions it made so far.
    pub things: usize,
    pub found: usize,
    /// Which local AI ("LM Studio · qwen3.5-4b").
    pub ai: String,
    pub provider: String,
    pub model: String,
    /// Time spent waiting for the AI (for the time left).
    pub elapsed_ms: u64,
    pub note: Option<String>,
    pub started_at: i64,
}

impl Job {
    /// Rough time left: the batches still to do, each as long as the ones before took on average.
    pub fn eta_ms(&self) -> Option<u64> {
        (self.done > 0 && self.done < self.total).then(|| self.elapsed_ms / self.done as u64 * (self.total - self.done) as u64)
    }
}

/// The batches, saved once when the job starts.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Queue {
    pub batches: Vec<Vec<Target>>,
    pub editors: Vec<Target>,
}

/// What the window shows: the job, the time left and the stage (`ai`), sent as the progress event.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobStatus {
    #[serde(flatten)]
    pub job: Job,
    pub eta_ms: Option<u64>,
    pub stage: String,
}

impl From<Job> for JobStatus {
    fn from(job: Job) -> Self {
        Self { eta_ms: job.eta_ms(), stage: "ai".into(), job }
    }
}

/// One batch's suggestions, sent to the window as they come.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub job_id: String,
    pub batch: usize,
    pub candidates: Vec<Candidate>,
}

pub enum Event {
    Progress(JobStatus),
    Found(Found),
}

// ---------- saved state ----------

pub fn load_job(db: &Db) -> AppResult<Option<Job>> {
    db.with_conn(|c| {
        super::store::ready(c)?;
        Ok(state_get(c, JOB)?.and_then(|v| serde_json::from_str(&v).ok()))
    })
}

pub fn save_job(db: &Db, job: &Job) -> AppResult<()> {
    db.with_conn(|c| {
        super::store::ready(c)?;
        state_set(c, JOB, &js(job)?)
    })
}

/// A new job replaces the last one: its suggestions and batches are cleared.
pub fn create(db: &Db, job: &Job, queue: &Queue) -> AppResult<()> {
    db.with_conn(|c| {
        super::store::ready(c)?;
        let tx = c.transaction()?;
        super::store::ai_clear(&tx)?;
        state_set(&tx, QUEUE, &js(queue)?)?;
        state_set(&tx, JOB, &js(job)?)?;
        tx.commit()?;
        Ok(())
    })
}

/// Forgets the job, its batches and suggestions.
pub fn clear(db: &Db) -> AppResult<()> {
    db.with_conn(|c| {
        super::store::ready(c)?;
        super::store::state_del(c, JOB)?;
        super::store::state_del(c, QUEUE)?;
        super::store::ai_clear(c)
    })
}

fn load_queue(db: &Db) -> AppResult<Queue> {
    db.with_conn(|c| Ok(state_get(c, QUEUE)?.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()))
}

// ---------- control: pause, resume, stop ----------

static CONTROL: Mutex<Option<(String, Arc<AtomicU8>)>> = Mutex::new(None);

fn control() -> MutexGuard<'static, Option<(String, Arc<AtomicU8>)>> {
    CONTROL.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether a runner for this job is working now (in this run of Omnex).
pub fn alive(id: &str) -> bool {
    control().as_ref().is_some_and(|(i, _)| i == id)
}

/// Registers a runner for `id` (replacing and stopping any other) and returns its flag.
pub fn claim(id: &str) -> Arc<AtomicU8> {
    let mut g = control();
    if let Some((_, old)) = g.take() {
        old.store(STOP, Ordering::SeqCst);
    }
    let flag = Arc::new(AtomicU8::new(RUN));
    *g = Some((id.to_string(), flag.clone()));
    flag
}

/// Sends pause, resume (RUN) or stop to a running job. False when no runner has this job.
pub fn signal(id: &str, what: u8) -> bool {
    let g = control();
    match g.as_ref() {
        Some((i, f)) if i == id => {
            f.store(what, Ordering::SeqCst);
            true
        }
        _ => false,
    }
}

/// Stops whatever runner is working (a new scan is starting).
pub fn stop_any() {
    if let Some((_, f)) = control().take() {
        f.store(STOP, Ordering::SeqCst);
    }
}

/// The runner would stop: under the control lock, unless Resume came in meanwhile. Saves the final state.
fn try_exit(db: &Db, job: &Job, flag: &AtomicU8, force: bool) -> bool {
    let mut g = control();
    if !force && flag.load(Ordering::SeqCst) == RUN {
        return false;
    }
    let _ = save_job(db, job);
    if g.as_ref().is_some_and(|(i, _)| *i == job.id) {
        *g = None;
    }
    true
}

async fn until_signal(flag: &AtomicU8) {
    while flag.load(Ordering::SeqCst) == RUN {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Runs the job's remaining batches. `ask(system, user)` asks the local AI; `emit` sends events to the window.
/// Pause and stop take effect at once (a batch in progress is dropped and asked again on resume).
pub async fn run<F, Fut>(db: &Db, id: &str, flag: &AtomicU8, ask: F, emit: &(dyn Fn(Event) + Sync)) -> AppResult<()>
where
    F: Fn(String, String) -> Fut,
    Fut: Future<Output = Result<String, String>>,
{
    let queue = load_queue(db)?;
    let system = suggest_system();
    let eds: Vec<&Target> = queue.editors.iter().collect();
    let mut skipped_last = false;
    loop {
        let Some(mut job) = load_job(db)? else { return Ok(()) };
        if job.id != id {
            return Ok(()); // a newer scan replaced this job
        }
        if job.done >= job.total || job.done >= queue.batches.len() {
            job.status = "done".into();
            try_exit(db, &job, flag, true);
            emit(Event::Progress(job.into()));
            return Ok(());
        }
        let wanted = flag.load(Ordering::SeqCst);
        if wanted != RUN {
            job.status = if wanted == STOP { "stopped" } else { "paused" }.into();
            if try_exit(db, &job, flag, false) {
                emit(Event::Progress(job.into()));
                return Ok(());
            }
            continue;
        }
        let batch: Vec<&Target> = queue.batches[job.done].iter().collect();
        let user = suggest_user(&batch, &eds);
        let started = Instant::now();
        let mut answer: Option<Result<String, String>> = None;
        for _ in 0..TRIES {
            tokio::select! {
                // An answer that is already in is kept, even if Pause came at the same moment.
                biased;
                r = ask(system.clone(), user.clone()) => answer = Some(r),
                _ = until_signal(flag) => { answer = None; break; }
            }
            if matches!(answer, Some(Ok(_))) {
                break;
            }
        }
        let Some(answer) = answer else { continue }; // paused or stopped mid-batch: handled at the top
        job.elapsed_ms += started.elapsed().as_millis() as u64;
        let found = match &answer {
            Ok(raw) => parse_suggestions(raw, &batch, &eds),
            Err(_) => Vec::new(),
        };
        if answer.is_err() {
            if skipped_last {
                // Two batches in a row got no answer: the AI is probably off. Pause; this batch is asked again.
                job.status = "paused".into();
                job.note = Some("The local AI stopped answering. Start it again, then press Resume.".into());
                try_exit(db, &job, flag, true);
                emit(Event::Progress(job.into()));
                return Ok(());
            }
            skipped_last = true;
            job.failed += 1;
        } else {
            skipped_last = false;
            job.note = None;
        }
        let batch_no = job.done;
        job.found += found.len();
        job.done += 1;
        // Saved together, and only while this is still the current job.
        let kept = db.with_conn(|c| {
            let current: Option<Job> = state_get(c, JOB)?.and_then(|v| serde_json::from_str(&v).ok());
            if current.is_none_or(|j| j.id != id) {
                return Ok(false);
            }
            let tx = c.transaction()?;
            ai_put(&tx, batch_no, &found)?;
            state_set(&tx, JOB, &js(&job)?)?;
            tx.commit()?;
            Ok(true)
        })?;
        if !kept {
            return Ok(());
        }
        if !found.is_empty() {
            emit(Event::Found(Found { job_id: id.to_string(), batch: batch_no, candidates: found }));
        }
        emit(Event::Progress(job.into()));
    }
}

/// The job as the window should see it: a job left "running" by an earlier run of Omnex is paused.
pub fn status(db: &Db) -> AppResult<Option<JobStatus>> {
    let Some(mut job) = load_job(db)? else { return Ok(None) };
    if job.status == "running" && !alive(&job.id) {
        job.status = "paused".into();
        job.note = Some("Paused when Omnex closed. Press Resume to go on.".into());
        save_job(db, &job)?;
    }
    Ok(Some(job.into()))
}
