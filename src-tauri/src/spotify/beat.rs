//! Argus's rings react to the beat (owner's answer 5d). Spotify's audio-features and audio-analysis endpoints are
//! closed to new apps (Spotify, 2024-11-27), so the beat is found here, on the PC's own sound: the same WASAPI
//! loopback the live captions use (lyrics/loopback.rs), a one-pole low-pass for the kick drum, ~23 ms energy windows
//! and an onset when a window is well above the last second's average. It runs only while Spotify plays, the beat
//! setting is on and Argus is the companion (the main window starts and stops it); Windows sends no sound while
//! nothing plays, so it costs almost nothing when idle. Emits `omnex://spotify-beat` { s: 0.2..1 }.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

pub const BEAT_EVENT: &str = "omnex://spotify-beat";

/// Finds beats in a stream of mono samples.
pub struct BeatFinder {
    rate: u32,
    lp: f32,
    acc: f32,
    n: usize,
    win: usize,
    hist: Vec<f32>,
    at: usize,
    filled: usize,
    clock_ms: f64,
    last_beat_ms: f64,
}

/// Beats closer than this are one beat (ms): at most ~200 bpm.
pub const MIN_GAP_MS: f64 = 300.0;
/// A window this many times the last second's average is a beat.
pub const RATIO: f32 = 1.45;
/// Quieter than this is silence (mean square of the low band).
pub const FLOOR: f32 = 1e-5;

impl BeatFinder {
    pub fn new(rate: u32) -> Self {
        let rate = rate.max(8000);
        let win = (rate as usize / 43).max(64); // ~23 ms
        BeatFinder { rate, lp: 0.0, acc: 0.0, n: 0, win, hist: vec![0.0; 43], at: 0, filled: 0, clock_ms: 0.0, last_beat_ms: -1e9 }
    }

    /// Feeds samples; answers the strongest beat in them (0.2..1), if any.
    pub fn feed(&mut self, samples: &[f32]) -> Option<f32> {
        // One-pole low-pass at ~150 Hz: the kick and bass.
        let k = 1.0 - (-2.0 * std::f32::consts::PI * 150.0 / self.rate as f32).exp();
        let mut best: Option<f32> = None;
        for &x in samples {
            self.lp += k * (x - self.lp);
            self.acc += self.lp * self.lp;
            self.n += 1;
            if self.n < self.win {
                continue;
            }
            let e = self.acc / self.n as f32;
            self.clock_ms += self.n as f64 * 1000.0 / self.rate as f64;
            self.acc = 0.0;
            self.n = 0;
            let mean = if self.filled == 0 { 0.0 } else { self.hist.iter().take(self.filled).sum::<f32>() / self.filled as f32 };
            if self.filled >= 8 && e > FLOOR && e > mean * RATIO && self.clock_ms - self.last_beat_ms >= MIN_GAP_MS {
                self.last_beat_ms = self.clock_ms;
                let s = ((e / mean.max(1e-9) - 1.0) / 2.0).clamp(0.2, 1.0);
                best = Some(best.map_or(s, |b: f32| b.max(s)));
            }
            self.hist[self.at] = e;
            self.at = (self.at + 1) % self.hist.len();
            self.filled = (self.filled + 1).min(self.hist.len());
        }
        best
    }
}

static RUN: AtomicU64 = AtomicU64::new(0);
static STOP: std::sync::Mutex<Option<Arc<AtomicBool>>> = std::sync::Mutex::new(None);

pub fn running() -> bool {
    STOP.lock().unwrap_or_else(|p| p.into_inner()).is_some()
}

/// Starts or stops the beat finder. Answers whether it runs now.
pub fn set(app: &tauri::AppHandle, on: bool) -> bool {
    let mut g = STOP.lock().unwrap_or_else(|p| p.into_inner());
    if !on {
        if let Some(s) = g.take() {
            s.store(true, Ordering::Relaxed);
        }
        return false;
    }
    if g.is_some() {
        return true;
    }
    let stop = Arc::new(AtomicBool::new(false));
    *g = Some(stop.clone());
    let id = RUN.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        use tauri::Emitter;
        let mut f: Option<BeatFinder> = None;
        let _ = crate::lyrics::loopback::run(
            &stop,
            |m, rate| {
                let bf = f.get_or_insert_with(|| BeatFinder::new(rate));
                if let Some(s) = bf.feed(m) {
                    let _ = app.emit(BEAT_EVENT, serde_json::json!({ "s": (s * 100.0).round() / 100.0 }));
                }
            },
            || {},
        );
        // Stopped by itself (no speakers): forget it so it can start again.
        let mut g = STOP.lock().unwrap_or_else(|p| p.into_inner());
        if RUN.load(Ordering::Relaxed) == id && g.as_ref().is_some_and(|s| Arc::ptr_eq(s, &stop)) {
            *g = None;
        }
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 120 bpm kick: a 60 Hz burst every 500 ms over quiet hiss.
    fn kicks(rate: u32, secs: f32) -> Vec<f32> {
        let n = (rate as f32 * secs) as usize;
        (0..n)
            .map(|i| {
                let t = i as f32 / rate as f32;
                let ph = t % 0.5;
                let kick = if ph < 0.08 { (2.0 * std::f32::consts::PI * 60.0 * t).sin() * (1.0 - ph / 0.08) } else { 0.0 };
                kick + 0.01 * ((i * 7919 % 1000) as f32 / 1000.0 - 0.5)
            })
            .collect()
    }

    #[test]
    fn finds_a_steady_kick() {
        let rate = 48_000;
        let mut b = BeatFinder::new(rate);
        let audio = kicks(rate, 6.0);
        let beats = audio.chunks(960).filter(|c| b.feed(c).is_some()).count();
        assert!((10..=13).contains(&beats), "about 2 beats a second after warming up, got {beats}");
    }

    #[test]
    fn silence_and_steady_tone_are_not_beats() {
        let mut b = BeatFinder::new(44_100);
        assert_eq!(vec![0.0f32; 44_100 * 3].chunks(882).filter(|c| b.feed(c).is_some()).count(), 0);
        let tone: Vec<f32> = (0..44_100 * 3).map(|i| (i as f32 * 0.01).sin() * 0.5).collect();
        let mut b = BeatFinder::new(44_100);
        assert!(tone.chunks(882).filter(|c| b.feed(c).is_some()).count() <= 1);
    }
}
