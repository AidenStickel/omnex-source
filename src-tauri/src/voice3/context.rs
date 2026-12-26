//! Voice meaning ladder: what is happening on this PC, so a vague word picks the right meaning ("stop" with music
//! playing pauses it; "unpause" with nothing paused resumes the last thing played; "close it" is the window in
//! front). Read from the Windows media session (playing / paused, the title) and the open windows (the same list
//! `voice3_windows` reads). Cached for 1 s so a burst of commands reads it once. No hooks, nothing recorded.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

use super::windows::{friendly, open_apps, WinInfo};
use crate::error::AppResult;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PcContext {
    /// "playing", "paused", "none" (no media session) or "unknown" (the media session couldn't be read).
    pub media: String,
    /// The last thing a media session showed ("Artist - Song"), kept after it stops, for "unpause".
    pub last_media: Option<String>,
    /// The program in front (Omnex itself is left out).
    pub front_app: Option<String>,
    pub open_apps: Vec<String>,
}

/// One reading of the media session: playing or not, and its title.
#[derive(Clone, Debug, PartialEq)]
pub struct MediaNow {
    pub playing: bool,
    pub title: String,
}

/// The context from one reading. `media` is None when there is no session, Err when it couldn't be read.
pub fn build(media: Result<Option<MediaNow>, String>, last: Option<String>, front: Option<WinInfo>, list: &[WinInfo]) -> PcContext {
    let (state, title) = match &media {
        Ok(Some(m)) => (if m.playing { "playing" } else { "paused" }, Some(m.title.trim().to_string()).filter(|t| !t.is_empty())),
        Ok(None) => ("none", None),
        Err(_) => ("unknown", None),
    };
    PcContext {
        media: state.into(),
        last_media: title.or(last),
        front_app: front.filter(|w| !w.own).map(|w| friendly(&w)).filter(|s| !s.is_empty()),
        open_apps: open_apps(list).into_iter().map(|a| a.label).collect(),
    }
}

/// The media title to remember: "Artist - Song", or just the song.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn media_title(title: &str, artist: &str) -> String {
    match (title.trim(), artist.trim()) {
        ("", _) => String::new(),
        (t, "") => t.to_string(),
        (t, a) => format!("{a} - {t}"),
    }
}

static CACHE: Mutex<Option<(Instant, PcContext)>> = Mutex::new(None);
static LAST_MEDIA: Mutex<Option<String>> = Mutex::new(None);

fn read() -> PcContext {
    use super::windows::Desk;
    let desk = super::windows::desk();
    let media = media::now();
    let last = LAST_MEDIA.lock().ok().and_then(|g| g.clone());
    let c = build(media, last, desk.foreground(), &desk.windows());
    if let (Some(t), Ok(mut g)) = (c.last_media.clone(), LAST_MEDIA.lock()) {
        *g = Some(t);
    }
    c
}

/// What is happening on the PC now (cached 1 s).
#[tauri::command]
pub async fn voice3_context() -> AppResult<PcContext> {
    if let Some((at, c)) = CACHE.lock().ok().and_then(|g| g.clone())
        && at.elapsed() < Duration::from_secs(1)
    {
        return Ok(c);
    }
    let c = tokio::task::spawn_blocking(read).await.unwrap_or_default();
    if let Ok(mut g) = CACHE.lock() {
        *g = Some((Instant::now(), c.clone()));
    }
    Ok(c)
}

#[cfg(windows)]
mod media {
    use super::{media_title, MediaNow};
    use windows_future::{AsyncStatus, IAsyncOperation};
    use windows::Media::Control::{GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};

    /// Waits up to ~1 s for a Windows async call.
    fn wait<T: windows::core::RuntimeType + 'static>(op: IAsyncOperation<T>) -> windows::core::Result<T> {
        for _ in 0..100 {
            if op.Status()? != AsyncStatus::Started {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        op.GetResults()
    }

    pub fn now() -> Result<Option<MediaNow>, String> {
        let read = || -> windows::core::Result<Option<MediaNow>> {
            let mgr = wait(Manager::RequestAsync()?)?;
            let Ok(s) = mgr.GetCurrentSession() else { return Ok(None) };
            let playing = s.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
            let title = wait(s.TryGetMediaPropertiesAsync()?).map(|p| media_title(&p.Title().unwrap_or_default().to_string(), &p.Artist().unwrap_or_default().to_string())).unwrap_or_default();
            Ok(Some(MediaNow { playing, title }))
        };
        read().map_err(|e| e.to_string())
    }
}

#[cfg(not(windows))]
mod media {
    pub fn now() -> Result<Option<super::MediaNow>, String> {
        Err("No media session on this system.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn win(id: isize, title: &str, exe: &str, own: bool) -> WinInfo {
        WinInfo { id, title: title.into(), exe: exe.into(), pid: id as u32, own }
    }

    #[test]
    fn playing_paused_none_and_unknown() {
        let m = |playing| Ok(Some(MediaNow { playing, title: "Daft Punk - One More Time".into() }));
        assert_eq!(build(m(true), None, None, &[]).media, "playing");
        assert_eq!(build(m(false), None, None, &[]).media, "paused");
        assert_eq!(build(m(false), None, None, &[]).last_media.as_deref(), Some("Daft Punk - One More Time"));
        assert_eq!(build(Ok(None), None, None, &[]).media, "none");
        assert_eq!(build(Err("no".into()), None, None, &[]).media, "unknown");
    }

    #[test]
    fn the_last_thing_played_is_kept_after_it_stops() {
        let c = build(Ok(None), Some("Lo-fi beats".into()), None, &[]);
        assert_eq!(c.media, "none");
        assert_eq!(c.last_media.as_deref(), Some("Lo-fi beats"));
        // An empty title doesn't replace what was remembered.
        let c = build(Ok(Some(MediaNow { playing: false, title: " ".into() })), Some("Lo-fi beats".into()), None, &[]);
        assert_eq!(c.last_media.as_deref(), Some("Lo-fi beats"));
    }

    #[test]
    fn front_app_leaves_omnex_out_and_open_apps_are_listed() {
        let list = vec![win(1, "todo.txt - Notepad", "notepad", false), win(2, "Omnex", "omnex", true), win(3, "Spotify Premium", "spotify", false)];
        let c = build(Ok(None), None, Some(list[0].clone()), &list);
        assert_eq!(c.front_app.as_deref(), Some("Notepad"));
        assert_eq!(c.open_apps, vec!["Notepad".to_string(), "Spotify".to_string()]);
        assert_eq!(build(Ok(None), None, Some(list[1].clone()), &list).front_app, None);
    }

    #[test]
    fn media_titles() {
        assert_eq!(media_title("One More Time", "Daft Punk"), "Daft Punk - One More Time");
        assert_eq!(media_title("A video", ""), "A video");
        assert_eq!(media_title("", "Someone"), "");
    }

    #[test]
    fn sends_camel_case() {
        let j = serde_json::to_value(build(Ok(None), Some("x".into()), None, &[])).unwrap();
        assert!(j.get("lastMedia").is_some() && j.get("frontApp").is_some() && j.get("openApps").is_some());
    }
}
