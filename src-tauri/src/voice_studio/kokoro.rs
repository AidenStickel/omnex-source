//! Voice Studio: Kokoro blends. A Kokoro v1.0 voices.bin holds one style table (510 × 256 floats) per
//! speaker; a blend is the weighted sum of a few tables. sherpa-onnx needs exactly the model's speaker count,
//! so a COPY of voices.bin is written with the blend in the last slot (the original is only read), as the
//! voice lab's tools/kokoro.js does.

use std::path::{Path, PathBuf};

/// Floats per speaker in Kokoro v1.0's voices.bin.
pub const PER: usize = 510 * 256;

/// The blended style table for `mix` (names → weights, already normalized or not).
pub fn blend(src: &[f32], per: usize, names: &[&str], mix: &[(String, f64)]) -> Result<Vec<f32>, String> {
    if per == 0 || !src.len().is_multiple_of(per) {
        return Err("That voices file isn't a Kokoro v1.0 voices file.".into());
    }
    let total: f64 = mix.iter().filter(|(_, w)| w.is_finite() && *w > 0.0).map(|(_, w)| w).sum();
    if total <= 0.0 {
        return Err("The blend needs at least one voice with a weight above 0.".into());
    }
    let mut out = vec![0f32; per];
    for (name, w) in mix.iter().filter(|(_, w)| w.is_finite() && *w > 0.0) {
        let sid = names.iter().position(|n| n == name).ok_or_else(|| format!("Kokoro has no voice called {name}."))?;
        let s = src.get(sid * per..(sid + 1) * per).ok_or_else(|| format!("The voices file has no slot for {name}."))?;
        let k = (*w / total) as f32;
        for (o, x) in out.iter_mut().zip(s) {
            *o += x * k;
        }
    }
    Ok(out)
}

pub fn read_floats(b: &[u8]) -> Vec<f32> {
    b.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect()
}

pub fn write_floats(v: &[f32]) -> Vec<u8> {
    let mut b = Vec::with_capacity(v.len() * 4);
    for x in v {
        b.extend_from_slice(&x.to_le_bytes());
    }
    b
}

/// A copy of `orig` with the blend in the last speaker slot. Returns that slot's speaker id.
pub fn write_blend_file(orig: &Path, out: &Path, names: &[&str], mix: &[(String, f64)]) -> Result<u32, String> {
    let bytes = std::fs::read(orig).map_err(|e| format!("Can't read Kokoro's voices file: {e}"))?;
    let mut all = read_floats(&bytes);
    let style = blend(&all, PER, names, mix)?;
    let speakers = all.len() / PER;
    if speakers <= names.len() {
        return Err("This Kokoro voices file has no spare slot for a blend (use Kokoro v1.0 multi-language).".into());
    }
    let slot = speakers - 1;
    all[slot * PER..(slot + 1) * PER].copy_from_slice(&style);
    if let Some(d) = out.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = out.with_extension("bin.part");
    std::fs::write(&tmp, write_floats(&all)).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, out).map_err(|e| e.to_string())?;
    Ok(slot as u32)
}

/// sherpa-onnx-offline-tts arguments for Kokoro with a chosen voices file (a blend copy or the original).
pub fn kokoro_args(model_dir: &Path, voices: &Path, british: bool, sid: u32, speed: f64, out: &Path, text: &str) -> Vec<String> {
    let f = |n: &str| model_dir.join(n).display().to_string();
    let mut a = vec![format!("--kokoro-model={}", f("model.onnx")), format!("--kokoro-voices={}", voices.display()), format!("--kokoro-tokens={}", f("tokens.txt"))];
    let lex: Vec<String> = [if british { "lexicon-gb-en.txt" } else { "lexicon-us-en.txt" }, "lexicon-zh.txt"].iter().filter(|n| model_dir.join(n).exists()).map(|n| f(n)).collect();
    if !lex.is_empty() {
        a.push(format!("--kokoro-lexicon={}", lex.join(",")));
    }
    if model_dir.join("espeak-ng-data").is_dir() {
        a.push(format!("--kokoro-data-dir={}", f("espeak-ng-data")));
    }
    if model_dir.join("dict").is_dir() {
        a.push(format!("--kokoro-dict-dir={}", f("dict")));
    }
    a.push(format!("--kokoro-length-scale={:.2}", 1.0 / speed.clamp(0.5, 2.0)));
    a.push(format!("--sid={sid}"));
    a.push("--num-threads=4".into());
    a.push("--debug=0".into());
    a.push(format!("--output-filename={}", out.display()));
    // The sentence goes last; a leading dash would read as an option.
    a.push(crate::voice_tts::clean_text(text));
    a
}

/// The blend copy's path inside the studio's work folder (one per recipe, so previews reuse it).
pub fn blend_path(work: &Path, mix: &[(String, f64)]) -> PathBuf {
    let mut key = String::new();
    for (n, w) in mix {
        key.push_str(&format!("{n}{:.3};", w));
    }
    let mut h: u64 = 1469598103934665603;
    for b in key.bytes() {
        h = (h ^ b as u64).wrapping_mul(1099511628211);
    }
    work.join("blends").join(format!("kokoro-{h:016x}.bin"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blend_is_the_weighted_sum() {
        let per = 4;
        let src = vec![1.0, 1.0, 1.0, 1.0, 3.0, 3.0, 3.0, 3.0, 9.0, 9.0, 9.0, 9.0];
        let names = ["a", "b", "c"];
        let out = blend(&src, per, &names, &[("a".into(), 1.0), ("b".into(), 3.0)]).unwrap();
        assert_eq!(out, vec![2.5; 4]);
        // Weights that don't add up to 1 are normalized; zero and broken weights are ignored.
        let out2 = blend(&src, per, &names, &[("a".into(), 0.5), ("c".into(), 0.5), ("b".into(), 0.0), ("b".into(), f64::NAN)]).unwrap();
        assert_eq!(out2, vec![5.0; 4]);
        assert!(blend(&src, per, &names, &[("zz".into(), 1.0)]).unwrap_err().contains("zz"));
        assert!(blend(&src, per, &names, &[]).is_err());
        assert!(blend(&src[..5], per, &names, &[("a".into(), 1.0)]).is_err());
    }

    #[test]
    fn blend_file_is_a_copy_with_the_last_slot_replaced() {
        let d = std::env::temp_dir().join(format!("omnex-vs-kokoro-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let names = ["a", "b"];
        let mut src = vec![0f32; PER * 3];
        src[..PER].fill(1.0);
        src[PER..2 * PER].fill(2.0);
        src[2 * PER..].fill(7.0);
        let orig = d.join("voices.bin");
        std::fs::write(&orig, write_floats(&src)).unwrap();
        let out = d.join("blends").join("x.bin");
        let sid = write_blend_file(&orig, &out, &names, &[("a".into(), 0.5), ("b".into(), 0.5)]).unwrap();
        assert_eq!(sid, 2);
        let got = read_floats(&std::fs::read(&out).unwrap());
        assert_eq!(got[0], 1.0);
        assert_eq!(got[PER], 2.0);
        assert_eq!(got[2 * PER], 1.5);
        assert_eq!(read_floats(&std::fs::read(&orig).unwrap())[2 * PER], 7.0, "the original is untouched");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn args_point_at_the_blend_copy() {
        let a = kokoro_args(Path::new("/m"), Path::new("/w/blend.bin"), true, 52, 0.8, Path::new("/o.wav"), "-Hello there");
        assert!(a.contains(&"--kokoro-voices=/w/blend.bin".to_string()));
        assert!(a.contains(&"--sid=52".to_string()));
        assert!(a.contains(&"--kokoro-length-scale=1.25".to_string()));
        assert_eq!(a.last().unwrap(), "Hello there");
        let p1 = blend_path(Path::new("/w"), &[("a".into(), 0.5)]);
        assert_eq!(p1, blend_path(Path::new("/w"), &[("a".into(), 0.5)]));
        assert_ne!(p1, blend_path(Path::new("/w"), &[("a".into(), 0.6)]));
    }
}
