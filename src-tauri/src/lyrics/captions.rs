//! Live captions of the PC's sound: loopback capture (loopback.rs) → 4 s chunks every 3 s (audio.rs) → quiet chunks
//! skipped → the local whisper server (speech.rs, on this computer only) → the overlap left out (text.rs) → the new
//! words sent to the companion window as `omnex://captions` { text } (or { error }). One run at a time. Paused (voice
//! first) chunks are dropped, so voice commands have the speech model to themselves.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use super::audio::{resample, rms, Chunker, SILENCE_RMS, WHISPER_RATE};
use super::text::{keep_tail, made_up, merge_new};
use crate::storage::Db;

pub const EVENT: &str = "omnex://captions";
const WINDOW_MS: u32 = 4_000;
const STEP_MS: u32 = 3_000;

static RUN: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);
static PAUSED: AtomicBool = AtomicBool::new(false);
static HEARD: Mutex<String> = Mutex::new(String::new());

pub fn running() -> bool {
    RUN.lock().map(|g| g.is_some()).unwrap_or(false)
}

/// The last words captioned (for "What song is this?").
pub fn heard() -> String {
    HEARD.lock().map(|g| g.clone()).unwrap_or_default()
}

pub fn set_paused(on: bool) {
    PAUSED.store(on, Ordering::Relaxed);
}

pub fn stop() {
    if let Ok(mut g) = RUN.lock()
        && let Some(s) = g.take()
    {
        s.store(true, Ordering::Relaxed);
    }
}

/// Starts captioning (no-op when already running).
pub fn start(app: &AppHandle) {
    let Ok(mut g) = RUN.lock() else { return };
    if g.is_some() {
        return;
    }
    let stop = Arc::new(AtomicBool::new(false));
    *g = Some(stop.clone());
    drop(g);
    PAUSED.store(false, Ordering::Relaxed);
    if let Ok(mut h) = HEARD.lock() {
        h.clear();
    }
    let chunks = Arc::new(Mutex::new(Chunker::new(48_000, WINDOW_MS, STEP_MS)));
    let (c1, s1, a1) = (chunks.clone(), stop.clone(), app.clone());
    let spawned = std::thread::Builder::new().name("omnex-captions".into()).spawn(move || {
        let c2 = c1.clone();
        let r = super::loopback::run(
            &s1,
            |mono, rate| {
                if let Ok(mut c) = c1.lock() {
                    if c.rate != rate {
                        *c = Chunker::new(rate, WINDOW_MS, STEP_MS);
                    }
                    c.push(mono);
                }
            },
            || {
                if let Ok(mut c) = c2.lock() {
                    c.reset();
                }
            },
        );
        if let Err(e) = r {
            let _ = a1.emit(EVENT, serde_json::json!({ "error": e }));
            finish(&s1);
        }
    });
    if spawned.is_err() {
        finish(&stop);
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut tail = String::new();
        let mut failed = false;
        while !stop.load(Ordering::Relaxed) {
            tokio::time::sleep(Duration::from_millis(250)).await;
            let Some((w, rate)) = chunks.lock().ok().and_then(|mut c| c.take().map(|w| (w, c.rate))) else { continue };
            if PAUSED.load(Ordering::Relaxed) || rms(&w) < SILENCE_RMS {
                continue;
            }
            let secs = w.len() as f32 / rate.max(1) as f32;
            let wav = crate::voice_tts::wav_bytes(&resample(&w, rate, WHISPER_RATE), WHISPER_RATE);
            let db = app.state::<Db>();
            match crate::speech::transcribe_local(&db, wav, 20).await {
                Ok(t) => {
                    failed = false;
                    if made_up(&t) || t.split_whitespace().count() as f32 > 6.0 * secs + 4.0 {
                        continue;
                    }
                    let new = merge_new(&tail, &t);
                    if new.is_empty() || stop.load(Ordering::Relaxed) {
                        continue;
                    }
                    tail = keep_tail(&format!("{tail} {new}"), 30);
                    if let Ok(mut h) = HEARD.lock() {
                        *h = tail.clone();
                    }
                    let _ = app.emit(EVENT, serde_json::json!({ "text": new }));
                }
                Err(e) => {
                    // Said once per outage; tried again every few seconds.
                    if !failed {
                        let _ = app.emit(EVENT, serde_json::json!({ "error": e.to_string() }));
                    }
                    failed = true;
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            }
        }
    });
}

/// Ends this run (only if it's still the current one).
fn finish(stop: &Arc<AtomicBool>) {
    stop.store(true, Ordering::Relaxed);
    if let Ok(mut g) = RUN.lock()
        && g.as_ref().is_some_and(|s| Arc::ptr_eq(s, stop))
    {
        *g = None;
    }
}
