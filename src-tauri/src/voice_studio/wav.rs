//! Voice Studio: reading WAV files and measuring a take (length, loudness, silence, clipping) for the
//! auto-check in src/lib/voice/studio/takes.ts.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq)]
pub struct Pcm {
    pub rate: u32,
    /// Mono samples, -1 … 1.
    pub samples: Vec<f32>,
}

/// PCM 8/16/24/32-bit or 32-bit float, any channel count (mixed to mono). Streamed headers (size 0xFFFFFFFF) read to the end.
pub fn decode(b: &[u8]) -> Result<Pcm, String> {
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return Err("Not a WAV file.".into());
    }
    let mut p = 12usize;
    let (mut fmt, mut channels, mut rate, mut bits) = (0u16, 0u16, 0u32, 0u16);
    while p + 8 <= b.len() {
        let id = &b[p..p + 4];
        let size = u32::from_le_bytes([b[p + 4], b[p + 5], b[p + 6], b[p + 7]]) as usize;
        let body = p + 8;
        if id == b"fmt " && body + 16 <= b.len() {
            fmt = u16::from_le_bytes([b[body], b[body + 1]]);
            channels = u16::from_le_bytes([b[body + 2], b[body + 3]]);
            rate = u32::from_le_bytes([b[body + 4], b[body + 5], b[body + 6], b[body + 7]]);
            bits = u16::from_le_bytes([b[body + 14], b[body + 15]]);
            if fmt == 0xFFFE && body + 26 <= b.len() {
                fmt = u16::from_le_bytes([b[body + 24], b[body + 25]]);
            }
        } else if id == b"data" {
            if channels == 0 || rate == 0 {
                return Err("The WAV file has no format block.".into());
            }
            let end = if size == 0xFFFF_FFFF || body + size > b.len() { b.len() } else { body + size };
            return Ok(Pcm { rate, samples: samples(&b[body..end], fmt, bits, channels)? });
        }
        p = body + size + (size & 1);
    }
    Err("The WAV file has no audio.".into())
}

fn samples(d: &[u8], fmt: u16, bits: u16, ch: u16) -> Result<Vec<f32>, String> {
    let width = (bits / 8) as usize;
    if width == 0 {
        return Err("Unsupported WAV sample size.".into());
    }
    let read = |s: &[u8]| -> Option<f32> {
        Some(match (fmt, bits) {
            (1, 8) => (s[0] as f32 - 128.0) / 128.0,
            (1, 16) => i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0,
            (1, 24) => (i32::from_le_bytes([0, s[0], s[1], s[2]]) >> 8) as f32 / 8_388_608.0,
            (1, 32) => i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f32 / 2_147_483_648.0,
            (3, 32) => f32::from_le_bytes([s[0], s[1], s[2], s[3]]),
            _ => return None,
        })
    };
    let frame = width * ch as usize;
    let mut out = Vec::with_capacity(d.len() / frame.max(1));
    for f in d.chunks_exact(frame) {
        let mut sum = 0.0;
        for c in f.chunks_exact(width) {
            sum += read(c).ok_or("Unsupported WAV format (use PCM or 32-bit float).")?;
        }
        out.push(sum / ch as f32);
    }
    Ok(out)
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub seconds: f64,
    /// RMS loudness of the voiced part, dBFS.
    pub mean_db: f64,
    pub peak_db: f64,
    /// Share of 20 ms windows below -45 dBFS.
    pub silence_ratio: f64,
    /// Share of samples at (or within 0.1% of) full scale.
    pub clipped: f64,
}

fn db(x: f64) -> f64 {
    if x <= 1e-9 { -120.0 } else { (20.0 * x.log10()).max(-120.0) }
}

pub fn measure(p: &Pcm) -> Metrics {
    let n = p.samples.len();
    if n == 0 || p.rate == 0 {
        return Metrics { seconds: 0.0, mean_db: -120.0, peak_db: -120.0, silence_ratio: 1.0, clipped: 0.0 };
    }
    let win = (p.rate as usize / 50).max(1);
    let (mut silent, mut windows, mut voiced_sq, mut voiced_n) = (0usize, 0usize, 0f64, 0usize);
    for w in p.samples.chunks(win) {
        let sq: f64 = w.iter().map(|s| (*s as f64) * (*s as f64)).sum();
        let rms = (sq / w.len() as f64).sqrt();
        windows += 1;
        if db(rms) < -45.0 {
            silent += 1;
        } else {
            voiced_sq += sq;
            voiced_n += w.len();
        }
    }
    let peak = p.samples.iter().fold(0f32, |m, s| m.max(s.abs())) as f64;
    let clipped = p.samples.iter().filter(|s| s.abs() >= 0.999).count() as f64 / n as f64;
    let mean = if voiced_n > 0 { db((voiced_sq / voiced_n as f64).sqrt()) } else { -120.0 };
    Metrics { seconds: n as f64 / p.rate as f64, mean_db: (mean * 10.0).round() / 10.0, peak_db: (db(peak) * 10.0).round() / 10.0, silence_ratio: silent as f64 / windows as f64, clipped }
}

/// 16-bit mono WAV bytes (test audio).
#[cfg(test)]
pub fn encode16(samples: &[f32], rate: u32) -> Vec<u8> {
    let data = (samples.len() * 2) as u32;
    let mut b = Vec::with_capacity(44 + data as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        b.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(secs: f64, amp: f32, rate: u32) -> Vec<f32> {
        (0..(secs * rate as f64) as usize).map(|i| amp * (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin()).collect()
    }

    #[test]
    fn round_trip_and_measure_a_tone_with_silence() {
        let mut s = tone(1.0, 0.25, 24_000);
        s.extend(vec![0.0; 24_000]);
        let pcm = decode(&encode16(&s, 24_000)).unwrap();
        assert_eq!(pcm.rate, 24_000);
        let m = measure(&pcm);
        assert!((m.seconds - 2.0).abs() < 1e-6);
        // A sine at 0.25 is about -15 dBFS RMS.
        assert!((m.mean_db + 15.1).abs() < 0.5, "{m:?}");
        assert!((m.peak_db + 12.0).abs() < 0.2, "{m:?}");
        assert!((m.silence_ratio - 0.5).abs() < 0.02, "{m:?}");
        assert_eq!(m.clipped, 0.0);
    }

    #[test]
    fn clipping_and_empty_audio() {
        let pcm = Pcm { rate: 8000, samples: vec![1.0; 800] };
        let m = measure(&pcm);
        assert_eq!(m.clipped, 1.0);
        assert_eq!(m.peak_db, 0.0);
        let e = measure(&Pcm { rate: 8000, samples: vec![] });
        assert_eq!(e.silence_ratio, 1.0);
    }

    #[test]
    fn streamed_headers_stereo_and_float() {
        let mut b = encode16(&tone(0.5, 0.5, 16_000), 16_000);
        b[40..44].copy_from_slice(&0xFFFF_FFFFu32.to_le_bytes());
        assert_eq!(decode(&b).unwrap().samples.len(), 8000);
        // Stereo float: left 0.5, right -0.5 → mono 0.
        let mut f = Vec::new();
        f.extend_from_slice(b"RIFF\0\0\0\0WAVEfmt ");
        f.extend_from_slice(&16u32.to_le_bytes());
        f.extend_from_slice(&3u16.to_le_bytes());
        f.extend_from_slice(&2u16.to_le_bytes());
        f.extend_from_slice(&8000u32.to_le_bytes());
        f.extend_from_slice(&64000u32.to_le_bytes());
        f.extend_from_slice(&8u16.to_le_bytes());
        f.extend_from_slice(&32u16.to_le_bytes());
        f.extend_from_slice(b"data");
        f.extend_from_slice(&16u32.to_le_bytes());
        for _ in 0..2 {
            f.extend_from_slice(&0.5f32.to_le_bytes());
            f.extend_from_slice(&(-0.5f32).to_le_bytes());
        }
        let p = decode(&f).unwrap();
        assert_eq!(p.samples, vec![0.0, 0.0]);
        assert!(decode(b"not a wav at all").is_err());
    }
}
