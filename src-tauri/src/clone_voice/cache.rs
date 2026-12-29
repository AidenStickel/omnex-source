//! Justin's set lines on disk (Omnex's data folder, voice/clone-cache/<key>.wav): a cached line plays at once
//! without loading the model. Size-capped; the line played longest ago goes first. Audio stays on this PC.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use super::plan;

pub struct Cache {
    pub dir: PathBuf,
    pub cap: u64,
}

fn is_wav(b: &[u8]) -> bool {
    b.len() > 44 && &b[..4] == b"RIFF" && &b[8..12] == b"WAVE"
}

fn age_ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Cache {
    pub fn new(dir: PathBuf) -> Cache {
        Cache { dir, cap: plan::CACHE_CAP_BYTES }
    }

    fn file(&self, key: &str) -> Option<PathBuf> {
        // Keys are hex (plan::cache_key); anything else never reaches the disk.
        (!key.is_empty() && key.chars().all(|c| c.is_ascii_hexdigit())).then(|| self.dir.join(format!("{key}.wav")))
    }

    pub fn has(&self, key: &str) -> bool {
        self.file(key).is_some_and(|p| p.is_file())
    }

    /// A cached line's audio; a hit counts as a play (it moves to the back of the eviction line).
    pub fn get(&self, key: &str) -> Option<Vec<u8>> {
        let p = self.file(key)?;
        let b = std::fs::read(&p).ok().filter(|b| is_wav(b))?;
        if let Ok(f) = std::fs::File::options().write(true).open(&p) {
            let _ = f.set_modified(SystemTime::now());
        }
        Some(b)
    }

    /// Keeps a line (WAV only), then trims the cache to its cap.
    pub fn put(&self, key: &str, wav: &[u8]) -> std::io::Result<bool> {
        let Some(p) = self.file(key) else { return Ok(false) };
        if !is_wav(wav) || wav.len() as u64 > self.cap {
            return Ok(false);
        }
        std::fs::create_dir_all(&self.dir)?;
        let tmp = p.with_extension("part");
        std::fs::write(&tmp, wav)?;
        std::fs::rename(&tmp, &p)?;
        self.trim();
        Ok(true)
    }

    fn files(&self) -> Vec<(String, u64, u64)> {
        let Ok(rd) = std::fs::read_dir(&self.dir) else { return vec![] };
        rd.flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x == "wav"))
            .filter_map(|e| {
                let m = e.metadata().ok()?;
                Some((e.file_name().to_string_lossy().into_owned(), m.len(), m.modified().map(age_ms).unwrap_or(0)))
            })
            .collect()
    }

    /// Deletes the oldest lines until the cache fits its cap. Returns how many went.
    pub fn trim(&self) -> usize {
        let gone = plan::evict(&self.files(), self.cap);
        for name in &gone {
            let _ = std::fs::remove_file(self.dir.join(Path::new(name).file_name().unwrap_or_default()));
        }
        gone.len()
    }

    /// (lines, bytes) on disk.
    pub fn stats(&self) -> (usize, u64) {
        let f = self.files();
        (f.len(), f.iter().map(|x| x.1).sum())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(n: usize) -> Vec<u8> {
        let mut b = b"RIFF\0\0\0\0WAVEfmt ".to_vec();
        b.resize(44 + n, 1);
        b
    }

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-clone-cache-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn lines_are_kept_found_and_never_written_outside_the_folder() {
        let c = Cache::new(temp("keep"));
        let k = plan::cache_key("clone:omnex-justin", None, 1.0, "Done.");
        assert!(c.get(&k).is_none() && !c.has(&k));
        assert!(c.put(&k, &wav(100)).unwrap());
        assert!(c.has(&k));
        assert_eq!(c.get(&k).unwrap().len(), 144);
        assert_eq!(c.stats(), (1, 144));
        assert!(!c.put("../evil", &wav(10)).unwrap(), "only hex keys");
        assert!(!c.put(&k, b"not audio").unwrap(), "only WAV audio");
        assert!(c.get("..\\x").is_none());
        let _ = std::fs::remove_dir_all(&c.dir);
    }

    #[test]
    fn the_cache_stays_under_its_cap_oldest_out() {
        let mut c = Cache::new(temp("cap"));
        c.cap = 300;
        let keys: Vec<String> = ["a", "b", "c"].iter().map(|t| plan::cache_key("clone:x", None, 1.0, t)).collect();
        for k in &keys {
            c.put(k, &wav(100)).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        // a and b are 144 bytes each: the third put pushed the oldest (a) out.
        assert!(!c.has(&keys[0]) && c.has(&keys[1]) && c.has(&keys[2]));
        // Playing b makes it the newest, so c goes next.
        std::thread::sleep(std::time::Duration::from_millis(20));
        c.get(&keys[1]).unwrap();
        c.put(&plan::cache_key("clone:x", None, 1.0, "d"), &wav(100)).unwrap();
        assert!(c.has(&keys[1]) && !c.has(&keys[2]));
        assert!(c.stats().1 <= 300);
        let _ = std::fs::remove_dir_all(&c.dir);
    }
}
