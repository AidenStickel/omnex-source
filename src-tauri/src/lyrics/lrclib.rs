//! Synced lyrics from LRCLIB (https://lrclib.net, free, no key). Only the song's title, artist, album and length are
//! sent, only when lyrics are wanted, never in offline mode; answers are kept for the session so a song is looked up
//! once. `/api/get` is tried first (an exact match), then `/api/search` with the closest length.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};

const BASE: &str = "https://lrclib.net/api";
/// LRCLIB asks apps to say who they are.
const AGENT: &str = concat!("Omnex/", env!("CARGO_PKG_VERSION"), " (desktop companion lyrics)");

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsHit {
    pub track: String,
    pub artist: String,
    /// LRC text with line times.
    pub synced: Option<String>,
    pub plain: Option<String>,
    pub instrumental: bool,
}

/// One LRCLIB record (both endpoints).
#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Record {
    pub track_name: Option<String>,
    pub artist_name: Option<String>,
    pub duration: Option<f64>,
    pub instrumental: Option<bool>,
    pub synced_lyrics: Option<String>,
    pub plain_lyrics: Option<String>,
}

fn hit(r: Record) -> LyricsHit {
    let some = |s: Option<String>| s.filter(|t| !t.trim().is_empty());
    LyricsHit {
        track: r.track_name.unwrap_or_default(),
        artist: r.artist_name.unwrap_or_default(),
        synced: some(r.synced_lyrics),
        plain: some(r.plain_lyrics),
        instrumental: r.instrumental.unwrap_or(false),
    }
}

/// The best search result: synced lyrics first, then the closest length (within 2 s when the length is known; another
/// cut of the song a few seconds longer or shorter has different timings).
/// How far a search result's length may be from the playing song's.
pub const MATCH_SECS: f64 = 2.0;

pub fn best(records: Vec<Record>, secs: Option<u32>) -> Option<LyricsHit> {
    let off = |r: &Record| match (secs, r.duration) {
        (Some(s), Some(d)) => (d - s as f64).abs(),
        _ => 0.0,
    };
    records
        .into_iter()
        .filter(|r| r.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty()) || r.instrumental == Some(true))
        .filter(|r| off(r) <= MATCH_SECS)
        .min_by(|a, b| off(a).total_cmp(&off(b)).then((a.synced_lyrics.is_none()).cmp(&b.synced_lyrics.is_none())))
        .map(hit)
}

/// The query for `/api/get` (and `/api/search` without the album and length).
pub fn query(title: &str, artist: &str, album: &str, secs: Option<u32>) -> Vec<(&'static str, String)> {
    let mut q = vec![("track_name", title.trim().to_string()), ("artist_name", artist.trim().to_string())];
    if !album.trim().is_empty() {
        q.push(("album_name", album.trim().to_string()));
    }
    if let Some(s) = secs.filter(|s| *s > 0) {
        q.push(("duration", s.to_string()));
    }
    q
}

pub fn cache_key(title: &str, artist: &str, secs: Option<u32>) -> String {
    format!("{}|{}|{}", title.trim().to_lowercase(), artist.trim().to_lowercase(), secs.unwrap_or(0))
}

static CACHE: Mutex<Option<HashMap<String, Option<LyricsHit>>>> = Mutex::new(None);

/// A lookup made before (Some(None) = looked up, nothing found; None = never looked up).
pub fn cached(key: &str) -> Option<Option<LyricsHit>> {
    CACHE.lock().ok()?.as_ref()?.get(key).cloned()
}

fn remember(key: String, v: Option<LyricsHit>) {
    if let Ok(mut g) = CACHE.lock() {
        let m = g.get_or_insert_with(HashMap::new);
        if m.len() > 300 {
            m.clear();
        }
        m.insert(key, v);
    }
}

/// Looks the song up on LRCLIB. Err = LRCLIB couldn't be reached (not remembered, so it's tried again later).
pub async fn lookup(title: &str, artist: &str, album: &str, secs: Option<u32>) -> Result<Option<LyricsHit>, String> {
    let key = cache_key(title, artist, secs);
    if let Some(v) = cached(&key) {
        return Ok(v);
    }
    let http = crate::providers::http();
    let get = |url: String, q: Vec<(&'static str, String)>| http.get(url).query(&q).header(reqwest::header::USER_AGENT, AGENT).timeout(Duration::from_secs(10)).send();
    let mut found = None;
    if !artist.trim().is_empty() {
        let r = get(format!("{BASE}/get"), query(title, artist, album, secs)).await.map_err(|_| "LRCLIB didn't answer.".to_string())?;
        if r.status().is_success() {
            found = r.json::<Record>().await.ok().map(hit).filter(|h| h.synced.is_some() || h.instrumental);
        } else if r.status().as_u16() != 404 {
            return Err(format!("LRCLIB answered {}.", r.status()));
        }
    }
    if found.is_none() {
        let q = if artist.trim().is_empty() { vec![("q", title.trim().to_string())] } else { query(title, artist, "", None) };
        let r = get(format!("{BASE}/search"), q).await.map_err(|_| "LRCLIB didn't answer.".to_string())?;
        if r.status().is_success() {
            found = best(r.json::<Vec<Record>>().await.unwrap_or_default(), secs);
        }
    }
    remember(key, found.clone());
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(track: &str, d: f64, synced: bool) -> Record {
        Record { track_name: Some(track.into()), artist_name: Some("A".into()), duration: Some(d), synced_lyrics: synced.then(|| "[00:01.00]hi".into()), plain_lyrics: Some("hi".into()), instrumental: Some(false) }
    }

    #[test]
    fn the_closest_length_with_synced_lyrics_wins() {
        let h = best(vec![rec("far", 260.0, true), rec("close", 212.0, true), rec("plain only", 213.0, false)], Some(213)).unwrap();
        assert_eq!(h.track, "close");
        assert_eq!(h.synced.as_deref(), Some("[00:01.00]hi"));
    }

    #[test]
    fn nothing_close_enough_is_nothing() {
        assert!(best(vec![rec("far", 260.0, true)], Some(213)).is_none());
        assert!(best(vec![rec("plain only", 213.0, false)], Some(213)).is_none());
        assert_eq!(best(vec![rec("any", 260.0, true)], None).unwrap().track, "any", "unknown length: any synced match");
    }

    #[test]
    fn a_different_cut_of_the_song_is_not_a_match() {
        // Live 2026-12-26: a 200 s upload's lyrics were used for Spotify's 203 s album cut and ran out of sync.
        assert!(best(vec![rec("other cut", 200.0, true)], Some(203)).is_none());
        assert_eq!(best(vec![rec("same cut", 204.5, true)], Some(203)).unwrap().track, "same cut");
    }

    #[test]
    fn records_parse_from_lrclib_json() {
        let r: Record = serde_json::from_str(r#"{"id":1,"trackName":"One More Time","artistName":"Daft Punk","albumName":"Discovery","duration":320.0,"instrumental":false,"plainLyrics":"One more time","syncedLyrics":"[00:01.00]One more time"}"#).unwrap();
        let h = hit(r);
        assert_eq!((h.track.as_str(), h.artist.as_str()), ("One More Time", "Daft Punk"));
        assert!(h.synced.is_some() && !h.instrumental);
        let blank: Record = serde_json::from_str(r#"{"trackName":"X","syncedLyrics":"  ","plainLyrics":null}"#).unwrap();
        assert_eq!(hit(blank).synced, None);
    }

    #[test]
    fn only_title_artist_album_and_length_are_sent() {
        let q = query(" One More Time ", "Daft Punk", "", Some(320));
        assert_eq!(q, vec![("track_name", "One More Time".to_string()), ("artist_name", "Daft Punk".to_string()), ("duration", "320".to_string())]);
        assert_eq!(query("T", "A", "Al", None).len(), 3);
        assert_eq!(query("T", "A", "", Some(0)).len(), 2, "an unknown length isn't sent");
    }

    #[test]
    fn the_cache_remembers_misses_too() {
        let k = cache_key("Test Song Zz", "Nobody", Some(1));
        assert_eq!(cached(&k), None);
        remember(k.clone(), None);
        assert_eq!(cached(&k), Some(None));
        assert_eq!(cache_key(" A ", "B", None), "a|b|0");
    }
}
