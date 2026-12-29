//! Justin's voice on demand: the pure decisions (no clock, no processes, no files), so each is easy to test.

use sha2::{Digest, Sha256};

/// The gated clone API (the voice lab's node server, light, on the processor).
pub const API_PORT: u16 = 8095;
/// The voice-copy model (llama-server, about 2.6 GB of graphics memory).
pub const MODEL_PORT: u16 = 8094;
/// Minutes with no clone-voice request before the model is unloaded (0 = never).
pub const IDLE_KEY: &str = "device.voice.cloneIdleMins";
pub const IDLE_DEFAULT: u32 = 5;
pub const IDLE_MAX: u32 = 240;
/// "If Justin isn't ready": "fast" = wait a few seconds, then the fast voice; "wait" = wait for the model to load.
pub const NOT_READY_KEY: &str = "device.voice.cloneNotReady";
/// How long "fast" waits for the model before the fast voice says the line.
pub const FAST_WAIT_MS: u64 = 6_000;
/// How long "wait" (and a line with no fast voice to fall back to) waits for the model to load.
pub const LOAD_WAIT_MS: u64 = 60_000;
/// Lines longer than this are answers, not set lines: they are not kept on disk.
pub const CACHE_MAX_CHARS: usize = 200;
/// The disk cache's size cap; the oldest lines go first.
pub const CACHE_CAP_BYTES: u64 = 200 * 1024 * 1024;

/// The idle minutes setting: a whole number from 0 to 240; anything else is the default (5).
pub fn idle_mins(raw: Option<&str>) -> u32 {
    raw.and_then(|s| s.trim().parse::<u32>().ok()).filter(|m| *m <= IDLE_MAX).unwrap_or(IDLE_DEFAULT)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotReady {
    /// Wait up to six seconds, then the fast voice (Kokoro) says the line.
    Fast,
    /// Wait for the model to load (up to a minute).
    Wait,
}

pub fn not_ready(raw: Option<&str>) -> NotReady {
    if raw.map(str::trim) == Some("wait") { NotReady::Wait } else { NotReady::Fast }
}

impl NotReady {
    pub fn id(self) -> &'static str {
        match self {
            NotReady::Fast => "fast",
            NotReady::Wait => "wait",
        }
    }
}

/// How long a line waits for the model. `can_fall_back`: the fast voice is ready to say it instead (the speaker's
/// checked lines); without it the line waits for the model, so it is never silent.
pub fn wait_ms(choice: NotReady, can_fall_back: bool) -> u64 {
    if choice == NotReady::Fast && can_fall_back { FAST_WAIT_MS } else { LOAD_WAIT_MS }
}

/// A request for the cloned voice through the gated clone API: port 8095 on this computer and a `clone:` or
/// `char:` voice. Other servers and voices are left alone.
pub fn is_clone_target(base: &str, voice: &str) -> bool {
    let v = voice.trim().to_ascii_lowercase();
    if !(v.starts_with("clone:") || v.starts_with("char:")) {
        return false;
    }
    reqwest::Url::parse(base).ok().and_then(|u| u.port_or_known_default()) == Some(API_PORT)
}

/// What the idle check knows at one moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Idle {
    pub now_ms: u64,
    pub last_use_ms: u64,
    pub idle_mins: u32,
    /// The model answers on its port.
    pub up: bool,
    /// A line is being made, or the model is loading.
    pub busy: bool,
}

/// Unload when the setting allows it, the model is up and nothing has asked for the voice for the set minutes.
/// (Whether Omnex started the model is checked after: it never stops a model it didn't start.)
pub fn should_unload(i: Idle) -> bool {
    i.idle_mins > 0 && i.up && !i.busy && i.now_ms.saturating_sub(i.last_use_ms) >= u64::from(i.idle_mins) * 60_000
}

/// A tone that changes the take ("calm", "excited"); "auto" and nothing are the same take.
pub fn tone_key(tone: Option<&str>) -> String {
    let t = tone.map(|t| t.trim().to_lowercase()).unwrap_or_default();
    if t == "auto" { String::new() } else { t }
}

/// The cache file's name for one line: the voice, tone, speed and the exact words (case and punctuation count).
pub fn cache_key(voice: &str, tone: Option<&str>, speed: f64, text: &str) -> String {
    let parts = [voice.trim().to_lowercase(), tone_key(tone), format!("{:.2}", speed.clamp(0.5, 2.0)), text.trim().to_string()];
    let mut h = Sha256::new();
    for part in &parts {
        h.update(part.as_bytes());
        h.update([0u8]);
    }
    h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Whether a line is kept on disk: a set line (short) at most `CACHE_MAX_CHARS` long.
pub fn cacheable(text: &str) -> bool {
    let n = text.trim().chars().count();
    n > 0 && n <= CACHE_MAX_CHARS
}

/// Which files to delete so the cache fits `cap`: the oldest first (by last play). `files`: (name, bytes, age key:
/// larger = newer).
pub fn evict(files: &[(String, u64, u64)], cap: u64) -> Vec<String> {
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    let mut by_age: Vec<&(String, u64, u64)> = files.iter().collect();
    by_age.sort_by_key(|f| (f.2, f.0.clone()));
    let mut out = Vec::new();
    for f in by_age {
        if total <= cap {
            break;
        }
        total -= f.1;
        out.push(f.0.clone());
    }
    out
}

/// The status line under the settings: "Justin's voice: loaded, 42 lines cached".
pub fn status_line(loaded: bool, loading: bool, lines: usize) -> String {
    let state = if loading { "loading" } else if loaded { "loaded" } else { "unloaded" };
    format!("Justin's voice: {state}, {lines} line{} cached", if lines == 1 { "" } else { "s" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_minutes_and_the_not_ready_choice_read_their_settings() {
        assert_eq!(idle_mins(None), 5);
        assert_eq!(idle_mins(Some("0")), 0, "0 = never unload");
        assert_eq!(idle_mins(Some(" 15 ")), 15);
        for bad in ["", "-1", "abc", "2.5", "241"] {
            assert_eq!(idle_mins(Some(bad)), 5, "{bad}");
        }
        assert_eq!(not_ready(None), NotReady::Fast);
        assert_eq!(not_ready(Some("wait")), NotReady::Wait);
        assert_eq!(not_ready(Some("other")), NotReady::Fast);
        assert_eq!(wait_ms(NotReady::Fast, true), 6_000, "wait up to 6 s, then the fast voice");
        assert_eq!(wait_ms(NotReady::Fast, false), LOAD_WAIT_MS, "no fast voice to fall back to: wait, never silent");
        assert_eq!(wait_ms(NotReady::Wait, true), LOAD_WAIT_MS);
    }

    #[test]
    fn only_clone_voices_on_the_gated_api_count() {
        assert!(is_clone_target("http://127.0.0.1:8095", "clone:omnex-justin"));
        assert!(is_clone_target("http://localhost:8095", " Char:atlas "));
        assert!(!is_clone_target("http://127.0.0.1:8091", "clone:omnex-justin"), "the older server");
        assert!(!is_clone_target("http://127.0.0.1:8095", "tara"), "a stock voice");
        assert!(!is_clone_target("http://127.0.0.1:80950", "clone:x"));
        assert!(!is_clone_target("not a url", "clone:x"));
    }

    #[test]
    fn the_model_unloads_only_after_the_idle_minutes_with_nothing_going_on() {
        let base = Idle { now_ms: 10 * 60_000, last_use_ms: 4 * 60_000, idle_mins: 5, up: true, busy: false };
        assert!(should_unload(base), "6 minutes idle, 5 allowed");
        assert!(!should_unload(Idle { last_use_ms: 6 * 60_000, ..base }), "4 minutes idle");
        assert!(should_unload(Idle { last_use_ms: 5 * 60_000, ..base }), "exactly 5 minutes");
        assert!(!should_unload(Idle { idle_mins: 0, ..base }), "0 = never");
        assert!(!should_unload(Idle { up: false, ..base }), "already unloaded");
        assert!(!should_unload(Idle { busy: true, ..base }), "a line is being made");
        assert!(!should_unload(Idle { last_use_ms: 11 * 60_000, ..base }), "a clock step back never unloads");
    }

    #[test]
    fn cache_keys_follow_voice_tone_speed_and_exact_words() {
        let k = cache_key("clone:omnex-justin", None, 1.0, "Welcome home, sir.");
        assert_eq!(k.len(), 32);
        assert_eq!(k, cache_key(" Clone:Omnex-Justin ", Some("auto"), 1.0, " Welcome home, sir. "), "voice case, auto tone and outer spaces don't matter");
        assert_eq!(k, cache_key("clone:omnex-justin", Some(""), 1.001, "Welcome home, sir."));
        assert_ne!(k, cache_key("clone:omnex-justin", None, 1.0, "Welcome home, sir"), "punctuation counts");
        assert_ne!(k, cache_key("clone:omnex-justin", None, 1.0, "welcome home, sir."), "case counts");
        assert_ne!(k, cache_key("clone:omnex-justin", Some("calm"), 1.0, "Welcome home, sir."));
        assert_ne!(k, cache_key("clone:omnex-justin", None, 1.1, "Welcome home, sir."));
        assert_ne!(k, cache_key("char:atlas", None, 1.0, "Welcome home, sir."));
        assert!(cacheable("Done.") && !cacheable("  ") && !cacheable(&"a".repeat(201)) && cacheable(&"a".repeat(200)));
    }

    #[test]
    fn eviction_drops_the_oldest_until_the_cache_fits() {
        let f = |n: &str, b: u64, age: u64| (n.to_string(), b, age);
        let files = vec![f("new", 40, 30), f("old", 50, 10), f("mid", 30, 20)];
        assert!(evict(&files, 120).is_empty(), "120 bytes fit");
        assert_eq!(evict(&files, 100), vec!["old"]);
        assert_eq!(evict(&files, 40), vec!["old", "mid"]);
        assert_eq!(evict(&files, 0), vec!["old", "mid", "new"]);
        assert!(evict(&[], 0).is_empty());
    }

    #[test]
    fn the_status_line_says_loaded_unloaded_or_loading() {
        assert_eq!(status_line(true, false, 42), "Justin's voice: loaded, 42 lines cached");
        assert_eq!(status_line(false, false, 1), "Justin's voice: unloaded, 1 line cached");
        assert_eq!(status_line(false, true, 0), "Justin's voice: loading, 0 lines cached");
    }
}
