//! What's playing, for lyrics: the title, artist, album, length and position from Windows' media session (the same
//! session the meaning ladder reads in voice3/context.rs, which only needs playing / paused and the title). Apps
//! update the position now and then, so while playing it is moved on by the time since that update. Other systems
//! have no media session: nothing plays.

use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(windows), allow(dead_code))] // only Windows has a media session (Linux CI)
pub struct Track {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// 0 when the app doesn't say.
    pub duration_ms: u64,
    pub position_ms: u64,
    pub playing: bool,
    /// The app playing it (its Windows app id, such as "Spotify.exe" or "Chrome").
    pub app: String,
}

/// 100 ns ticks to ms.
const TICK_MS: i64 = 10_000;

/// The position now, ms: the app's position at its last update (100 ns ticks, from the timeline's start), moved on by
/// the time since that update while playing, kept inside the track.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn position_now(pos: i64, start: i64, end: i64, updated: i64, now: i64, playing: bool) -> u64 {
    let mut rel = pos - start;
    if playing && updated > 0 && now > updated {
        // An hour at most: a stale or wrong clock never sends it far ahead.
        rel += (now - updated).min(3_600 * 1_000 * TICK_MS);
    }
    if end > start {
        rel = rel.min(end - start);
    }
    (rel.max(0) / TICK_MS) as u64
}

/// The track length, ms (0 when unknown).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn length_ms(start: i64, end: i64) -> u64 {
    if end > start { ((end - start) / TICK_MS) as u64 } else { 0 }
}

/// Now as Windows time (100 ns ticks since 1601), the clock the timeline's update time uses.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn now_ticks() -> i64 {
    let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    (unix.as_secs() as i64 + 11_644_473_600) * 10_000_000 + unix.subsec_nanos() as i64 / 100
}

#[cfg(windows)]
pub fn read() -> Option<Track> {
    use windows::Media::Control::{GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status};
    use windows_future::{AsyncStatus, IAsyncOperation};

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

    let read = || -> windows::core::Result<Option<Track>> {
        let mgr = wait(Manager::RequestAsync()?)?;
        let Ok(s) = mgr.GetCurrentSession() else { return Ok(None) };
        let playing = s.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
        let p = wait(s.TryGetMediaPropertiesAsync()?)?;
        let tl = s.GetTimelineProperties()?;
        let (start, end) = (tl.StartTime()?.Duration, tl.EndTime()?.Duration);
        let pos = tl.Position()?.Duration;
        let updated = tl.LastUpdatedTime()?.UniversalTime;
        Ok(Some(Track {
            title: p.Title()?.to_string().trim().to_string(),
            artist: p.Artist()?.to_string().trim().to_string(),
            album: p.AlbumTitle().map(|a| a.to_string()).unwrap_or_default().trim().to_string(),
            duration_ms: length_ms(start, end),
            position_ms: position_now(pos, start, end, updated, now_ticks(), playing),
            playing,
            app: s.SourceAppUserModelId().map(|a| a.to_string()).unwrap_or_default(),
        }))
    };
    read().ok().flatten().filter(|t| !t.title.is_empty())
}

#[cfg(not(windows))]
pub fn read() -> Option<Track> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: i64 = 10_000_000; // one second in ticks

    #[test]
    fn the_position_moves_on_while_playing() {
        assert_eq!(position_now(30 * S, 0, 200 * S, 1_000 * S, 1_002 * S, true), 32_000);
        assert_eq!(position_now(30 * S, 0, 200 * S, 1_000 * S, 1_002 * S, false), 30_000, "paused: stays put");
        assert_eq!(position_now(30 * S, 0, 200 * S, 0, 1_002 * S, true), 30_000, "no update time: as reported");
    }

    #[test]
    fn the_position_stays_inside_the_track() {
        assert_eq!(position_now(199 * S, 0, 200 * S, 1_000 * S, 1_010 * S, true), 200_000);
        assert_eq!(position_now(5 * S, 10 * S, 200 * S, 0, 0, false), 0, "before the start");
        assert_eq!(position_now(15 * S, 10 * S, 0, 0, 0, false), 5_000, "unknown end: no cap");
        assert_eq!(position_now(30 * S, 0, 0, 1_000 * S, 1_000 * S + 100_000 * S, true), 3_630_000, "an hour ahead at most");
    }

    #[test]
    fn length_and_clock() {
        assert_eq!(length_ms(0, 213 * S), 213_000);
        assert_eq!(length_ms(5, 5), 0);
        // 2026 in Windows time is well past 1.3e17 ticks.
        assert!(now_ticks() > 130_000_000_000_000_000);
    }
}
