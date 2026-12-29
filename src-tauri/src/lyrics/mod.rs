//! Lyrics and captions in the companion's bubble (owner, 2026-12-26; spec "Lyrics and captions in the companion's
//! bubble"). Songs: synced lyrics from LRCLIB by the title and artist in Windows' now-playing info, timed to the
//! music's position (the companion window times the lines: src/lib/companion/lrc.ts). Videos and anything else: live
//! captions of the PC's sound through the local whisper server (captions.rs). The companion window decides what shows
//! (the When setting); these commands only answer.

mod audio;
mod captions;
pub(crate) mod loopback; // also Spotify's beat finder
mod lrclib;
pub(crate) mod media; // also Spotify's track watcher
mod text;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;
pub use lrclib::LyricsHit;
pub use media::Track;

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NowPlaying {
    pub track: Option<Track>,
    /// The last words captioned (empty when captions are off).
    pub heard: String,
    pub captions: bool,
}

/// What's playing now (title, artist, length, position), and the captions' last words.
#[tauri::command]
pub async fn lyrics_now_playing() -> AppResult<NowPlaying> {
    let track = tokio::task::spawn_blocking(media::read).await.unwrap_or(None);
    let on = captions::running();
    Ok(NowPlaying { track, heard: if on { captions::heard() } else { String::new() }, captions: on })
}

/// Synced lyrics for a song from LRCLIB (title, artist, album and length only). `cache_only` answers from songs looked
/// up before and never goes online ("What song is this?"). Offline mode: nothing is looked up.
#[tauri::command]
pub async fn lyrics_lookup(app: AppHandle, title: String, artist: String, album: Option<String>, duration_secs: Option<u32>, cache_only: Option<bool>) -> AppResult<Option<LyricsHit>> {
    if title.trim().is_empty() {
        return Ok(None);
    }
    let secs = duration_secs.filter(|s| *s > 0);
    if cache_only.unwrap_or(false) {
        return Ok(lrclib::cached(&lrclib::cache_key(&title, &artist, secs)).flatten());
    }
    if crate::gateway::offline(&app.state::<Db>()) {
        return Err(AppError::Invalid("Offline mode is on, so lyrics aren't looked up.".into()));
    }
    lrclib::lookup(&title, &artist, album.as_deref().unwrap_or(""), secs).await.map_err(AppError::Invalid)
}

/// Live captions: "start", "stop", "pause" / "resume" (voice first pauses them while you talk to the companion).
/// Answers whether captions are running.
#[tauri::command]
pub async fn lyrics_captions(app: AppHandle, op: String) -> AppResult<bool> {
    match op.as_str() {
        "start" => captions::start(&app),
        "stop" => captions::stop(),
        "pause" => captions::set_paused(true),
        "resume" => captions::set_paused(false),
        _ => return Err(AppError::Invalid(format!("Unknown captions command “{op}”."))),
    }
    Ok(captions::running())
}

/// On a real PC only (`cargo test -- --ignored lyrics::live`): the speakers open for loopback, Windows' media
/// session reads, and LRCLIB answers for a well-known song.
#[cfg(test)]
mod live {
    use std::sync::atomic::{AtomicBool, Ordering};

    #[test]
    #[ignore]
    fn loopback_opens_and_runs() {
        let stop = AtomicBool::new(false);
        let started = std::time::Instant::now();
        let mut got = 0usize;
        let mut rate = 0u32;
        let r = std::thread::scope(|sc| {
            sc.spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                stop.store(true, Ordering::Relaxed);
            });
            super::loopback::run(
                &stop,
                |m, r| {
                    got += m.len();
                    rate = r;
                },
                || {},
            )
        });
        println!("loopback: {r:?}, {got} samples at {rate} Hz in {:?}", started.elapsed());
        assert!(r.is_ok());
    }

    #[test]
    #[ignore]
    fn media_session_reads() {
        println!("now playing: {:?}", super::media::read());
    }

    #[tokio::test]
    #[ignore]
    async fn lrclib_answers() {
        let h = super::lrclib::lookup("Never Gonna Give You Up", "Rick Astley", "", Some(213)).await.unwrap().expect("a match");
        println!("{} by {}: {} synced chars", h.track, h.artist, h.synced.as_deref().map(str::len).unwrap_or(0));
        assert!(h.synced.is_some());
    }
}
