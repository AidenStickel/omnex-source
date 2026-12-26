//! Live captions, the sound part: the PC's sound (loopback, at the speakers' own rate) is mixed to mono, kept as a
//! short rolling window, and handed over every `step` as a chunk of the last `window` (so chunks overlap and no word
//! is lost at a cut). Quiet chunks are skipped; chunks go to whisper at 16 kHz.

use std::collections::VecDeque;

/// Chunks quieter than this (RMS of -1..1 samples, about -48 dB) are skipped.
pub const SILENCE_RMS: f32 = 0.004;
/// Whisper's rate.
pub const WHISPER_RATE: u32 = 16_000;

/// The rolling window of mono samples and when the next chunk is due.
pub struct Chunker {
    pub rate: u32,
    window: usize,
    step: usize,
    buf: VecDeque<f32>,
    since: usize,
}

impl Chunker {
    pub fn new(rate: u32, window_ms: u32, step_ms: u32) -> Self {
        let n = |ms: u32| (rate as u64 * ms as u64 / 1000).max(1) as usize;
        Chunker { rate, window: n(window_ms), step: n(step_ms.min(window_ms)), buf: VecDeque::with_capacity(n(window_ms)), since: 0 }
    }

    pub fn push(&mut self, mono: &[f32]) {
        for &s in mono {
            if self.buf.len() == self.window {
                self.buf.pop_front();
            }
            self.buf.push_back(s);
        }
        self.since += mono.len();
    }

    /// The last `window` of sound once `step` of new sound came in (None until then).
    pub fn take(&mut self) -> Option<Vec<f32>> {
        if self.since < self.step {
            return None;
        }
        self.since = 0;
        Some(self.buf.iter().copied().collect())
    }

    /// Sound stopped for a while: start fresh, so old sound isn't captioned again with the new.
    pub fn reset(&mut self) {
        self.buf.clear();
        self.since = 0;
    }
}

/// Interleaved frames to mono (the channels averaged).
#[cfg_attr(not(windows), allow(dead_code))] // the loopback capture is Windows-only (Linux CI)
pub fn downmix(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    interleaved.chunks_exact(channels).map(|f| f.iter().sum::<f32>() / channels as f32).collect()
}

/// A new rate: each output sample is the average of the input samples it covers (a simple low-pass, so speech
/// stays clear going from 44.1 / 48 kHz down to 16 kHz).
pub fn resample(x: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || x.is_empty() || from == 0 || to == 0 {
        return x.to_vec();
    }
    let ratio = from as f64 / to as f64;
    let n = (x.len() as f64 / ratio).floor() as usize;
    (0..n)
        .map(|i| {
            let a = (i as f64 * ratio).floor() as usize;
            let b = (((i + 1) as f64 * ratio).ceil() as usize).clamp(a + 1, x.len());
            x[a..b].iter().sum::<f32>() / (b - a) as f32
        })
        .collect()
}

/// Loudness (root mean square).
pub fn rms(x: &[f32]) -> f32 {
    if x.is_empty() {
        return 0.0;
    }
    (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt()
}

/// 16-bit PCM samples to -1..1.
#[cfg_attr(not(windows), allow(dead_code))] // the loopback capture is Windows-only (Linux CI)
pub fn i16_to_f32(x: &[i16]) -> Vec<f32> {
    x.iter().map(|&s| s as f32 / 32768.0).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_come_every_step_and_overlap() {
        let mut c = Chunker::new(1000, 4000, 3000); // 1 kHz: 4,000-sample window, a chunk every 3,000
        c.push(&vec![0.1; 2999]);
        assert!(c.take().is_none());
        c.push(&[0.1]);
        assert_eq!(c.take().map(|v| v.len()), Some(3000), "the first chunk is what came in so far");
        assert!(c.take().is_none(), "nothing new yet");
        let fresh: Vec<f32> = (0..3000).map(|i| i as f32).collect();
        c.push(&fresh);
        let w = c.take().unwrap();
        assert_eq!(w.len(), 4000, "full window: 1 s of the last chunk plus 3 s new");
        assert_eq!(w[0], 0.1);
        assert_eq!(w[999], 0.1);
        assert_eq!(w[1000], 0.0);
        assert_eq!(*w.last().unwrap(), 2999.0);
    }

    #[test]
    fn reset_forgets_old_sound() {
        let mut c = Chunker::new(1000, 4000, 1000);
        c.push(&vec![0.5; 3000]);
        c.reset();
        assert!(c.take().is_none());
        c.push(&vec![0.2; 1000]);
        assert_eq!(c.take().unwrap(), vec![0.2; 1000]);
    }

    #[test]
    fn stereo_mixes_to_mono() {
        assert_eq!(downmix(&[1.0, 0.0, 0.5, 0.5], 2), vec![0.5, 0.5]);
        assert_eq!(downmix(&[0.3, 0.4], 1), vec![0.3, 0.4]);
        assert_eq!(downmix(&[1.0, 1.0, 0.3], 2), vec![1.0], "a cut-off frame is left out, never a panic");
    }

    #[test]
    fn resampling_48k_to_16k_averages_threes() {
        let x: Vec<f32> = (0..9).map(|i| i as f32).collect();
        assert_eq!(resample(&x, 48_000, 16_000), vec![1.0, 4.0, 7.0]);
        assert_eq!(resample(&x, 16_000, 16_000), x);
        let y = resample(&vec![0.25; 44_100], 44_100, 16_000);
        assert_eq!(y.len(), 16_000);
        assert!(y.iter().all(|s| (s - 0.25).abs() < 1e-6));
    }

    #[test]
    fn quiet_is_quiet() {
        assert!(rms(&vec![0.001; 100]) < SILENCE_RMS);
        assert!(rms(&[0.5, -0.5, 0.5, -0.5]) > 0.4);
        assert_eq!(rms(&[]), 0.0);
        assert_eq!(i16_to_f32(&[0, 16384, -32768]), vec![0.0, 0.5, -1.0]);
    }
}
