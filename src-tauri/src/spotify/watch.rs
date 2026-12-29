//! What Spotify is playing on this PC, from Windows' media session (the lyrics code's reader): read locally every
//! 1.5 s while the main window wants it, and only a change is sent on (`omnex://spotify-track`): a new song, or
//! playing ↔ paused. No Web API polling; the window fetches Spotify's own details (art, liked) once per song, and
//! only while a Spotify surface shows. New songs go into the listening log when it's on.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use serde::Serialize;

use crate::lyrics::Track;

pub const TRACK_EVENT: &str = "omnex://spotify-track";
pub const EVERY_MS: u64 = 1500;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrackEvent {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u64,
    pub position_ms: u64,
    pub playing: bool,
    /// A new song started (false: only playing / paused changed, or Spotify stopped: empty title).
    pub started: bool,
}

/// Spotify's own media session ("Spotify.exe", or "SpotifyAB.SpotifyMusic_…" for the Store app).
pub fn is_spotify_app(app: &str) -> bool {
    app.to_lowercase().contains("spotify")
}

/// The change to send, if any: `last` is (song key, playing) from the previous read.
pub fn change(last: &mut Option<(String, bool)>, t: Option<&Track>) -> Option<TrackEvent> {
    let t = t.filter(|t| is_spotify_app(&t.app) && !t.title.is_empty());
    match (t, last.as_ref()) {
        (None, None) => None,
        (None, Some(_)) => {
            *last = None;
            Some(TrackEvent { title: String::new(), artist: String::new(), album: String::new(), duration_ms: 0, position_ms: 0, playing: false, started: false })
        }
        (Some(t), prev) => {
            let key = format!("{}\u{1f}{}", t.title, t.artist);
            let started = prev.is_none_or(|(k, _)| *k != key);
            if !started && prev.is_some_and(|(_, p)| *p == t.playing) {
                return None;
            }
            *last = Some((key, t.playing));
            Some(TrackEvent { title: t.title.clone(), artist: t.artist.clone(), album: t.album.clone(), duration_ms: t.duration_ms, position_ms: t.position_ms, playing: t.playing, started })
        }
    }
}

static GEN: AtomicU64 = AtomicU64::new(0);
static ON: AtomicBool = AtomicBool::new(false);
static LOG: AtomicBool = AtomicBool::new(true);

/// Starts or stops the watcher; `log` turns the listening log on or off.
pub fn set(app: &tauri::AppHandle, on: bool, log: bool) {
    LOG.store(log, Ordering::Relaxed);
    if !on {
        ON.store(false, Ordering::Relaxed);
        GEN.fetch_add(1, Ordering::Relaxed);
        return;
    }
    if ON.swap(true, Ordering::Relaxed) {
        return;
    }
    let id = GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        use tauri::Emitter;
        let mut last = None;
        while GEN.load(Ordering::Relaxed) == id {
            let t = crate::lyrics::media::read();
            if let Some(ev) = change(&mut last, t.as_ref()) {
                if ev.started && ev.playing && LOG.load(Ordering::Relaxed) {
                    let (ti, ar, al) = (ev.title.clone(), ev.artist.clone(), ev.album.clone());
                    let _ = crate::argus::daylog::with_db(&app, |c| super::log::add(c, super::auth::now_ms(), &ti, &ar, &al));
                }
                let _ = app.emit(TRACK_EVENT, &ev);
            }
            std::thread::sleep(std::time::Duration::from_millis(EVERY_MS));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(title: &str, playing: bool, app: &str) -> Track {
        Track { title: title.into(), artist: "A".into(), album: "B".into(), duration_ms: 1000, position_ms: 0, playing, app: app.into() }
    }

    #[test]
    fn only_changes_are_sent() {
        let mut last = None;
        let e = change(&mut last, Some(&t("One", true, "Spotify.exe"))).unwrap();
        assert!(e.started && e.playing);
        assert_eq!(change(&mut last, Some(&t("One", true, "Spotify.exe"))), None, "nothing new");
        let e = change(&mut last, Some(&t("One", false, "Spotify.exe"))).unwrap();
        assert!(!e.started && !e.playing, "paused");
        assert!(change(&mut last, Some(&t("Two", true, "Spotify.exe"))).unwrap().started);
        let e = change(&mut last, Some(&t("Video", true, "Chrome"))).unwrap();
        assert_eq!(e.title, "", "another app in front: Spotify stopped as far as Argus knows");
        assert_eq!(change(&mut last, None), None);
    }

    #[test]
    fn spotify_apps() {
        assert!(is_spotify_app("Spotify.exe"));
        assert!(is_spotify_app("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"));
        assert!(!is_spotify_app("Chrome"));
    }
}
