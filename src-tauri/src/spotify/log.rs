//! "Remember what played" (owner's answer 8): a private listening log on this PC only, in the day log's own file
//! (`<data>/argus/daylog.db`, table `plays`, never synced). A Spotify song is written when it starts (the same song
//! again within 10 minutes is one play). Cleared with the day log (by day or all) or on its own from the Spotify card.
//! Questions ("What was that song I played yesterday afternoon?") are answered from it with plain code.

use rusqlite::{params, Connection};
use serde::Serialize;

use crate::error::AppResult;

/// The same song again within this long is one play (ms).
pub const SAME_PLAY_MS: i64 = 10 * 60_000;

pub fn init(c: &Connection) -> AppResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS plays (
            id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, at INTEGER NOT NULL,
            title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', album TEXT NOT NULL DEFAULT '');
         CREATE INDEX IF NOT EXISTS plays_at ON plays(at);",
    )?;
    Ok(())
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Play {
    pub at: i64,
    pub title: String,
    pub artist: String,
    pub album: String,
}

/// Writes a play unless it's the same song as the last one within 10 minutes. Answers whether it was written.
pub fn add(c: &Connection, at: i64, title: &str, artist: &str, album: &str) -> AppResult<bool> {
    init(c)?;
    let title = title.trim();
    if title.is_empty() {
        return Ok(false);
    }
    let last: Option<(i64, String, String)> = c.query_row("SELECT at, title, artist FROM plays ORDER BY at DESC LIMIT 1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok();
    if let Some((t, ti, ar)) = last
        && ti == title
        && ar == artist.trim()
        && (at - t).abs() < SAME_PLAY_MS
    {
        return Ok(false);
    }
    c.execute("INSERT INTO plays (day, at, title, artist, album) VALUES (?1, ?2, ?3, ?4, ?5)", params![crate::argus::daylog::day_of(at), at, title, artist.trim(), album.trim()])?;
    Ok(true)
}

/// Plays between two times (ms), newest first, optionally only those whose title, artist or album has `q`.
pub fn find(c: &Connection, from: i64, to: i64, q: &str, limit: i64) -> AppResult<Vec<Play>> {
    init(c)?;
    let like = format!("%{}%", q.trim().to_lowercase());
    let mut st = c.prepare("SELECT at, title, artist, album FROM plays WHERE at >= ?1 AND at < ?2 AND (?3 = '%%' OR lower(title || ' ' || artist || ' ' || album) LIKE ?3) ORDER BY at DESC LIMIT ?4")?;
    let out = st.query_map(params![from, to, like, limit.clamp(1, 500)], |r| Ok(Play { at: r.get(0)?, title: r.get(1)?, artist: r.get(2)?, album: r.get(3)? }))?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

pub fn count(c: &Connection) -> AppResult<i64> {
    init(c)?;
    Ok(c.query_row("SELECT COUNT(*) FROM plays", [], |r| r.get(0))?)
}

/// Forgets one day ("2026-12-27") or everything (None). Answers how many plays went.
pub fn forget(c: &Connection, day: Option<&str>) -> AppResult<usize> {
    init(c)?;
    Ok(match day {
        Some(d) => c.execute("DELETE FROM plays WHERE day = ?1", [d])?,
        None => c.execute("DELETE FROM plays", [])?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(d: u32, h: u32, m: u32) -> i64 {
        use chrono::TimeZone;
        chrono::Local.with_ymd_and_hms(2026, 12, d, h, m, 0).single().unwrap().timestamp_millis()
    }

    #[test]
    fn plays_are_kept_and_found() {
        let c = Connection::open_in_memory().unwrap();
        assert!(add(&c, at(26, 14, 0), "Bohemian Rhapsody", "Queen", "A Night at the Opera").unwrap());
        assert!(!add(&c, at(26, 14, 5), "Bohemian Rhapsody", "Queen", "").unwrap(), "the same song within 10 minutes is one play");
        assert!(add(&c, at(26, 15, 30), "Under Pressure", "Queen", "Hot Space").unwrap());
        assert!(add(&c, at(27, 9, 0), "Hotline Bling", "Drake", "Views").unwrap());
        assert!(!add(&c, at(27, 9, 1), "  ", "x", "").unwrap());
        // "yesterday afternoon" (Dec 26, 12:00–18:00), newest first.
        let p = find(&c, at(26, 12, 0), at(26, 18, 0), "", 10).unwrap();
        assert_eq!(p.iter().map(|x| x.title.as_str()).collect::<Vec<_>>(), vec!["Under Pressure", "Bohemian Rhapsody"]);
        assert_eq!(find(&c, 0, i64::MAX, "drake", 10).unwrap()[0].title, "Hotline Bling");
        assert_eq!(find(&c, 0, i64::MAX, "opera", 10).unwrap().len(), 1);
        assert_eq!(count(&c).unwrap(), 3);
    }

    #[test]
    fn forgotten_by_day_or_all() {
        let c = Connection::open_in_memory().unwrap();
        add(&c, at(26, 14, 0), "A", "x", "").unwrap();
        add(&c, at(27, 14, 0), "B", "x", "").unwrap();
        assert_eq!(forget(&c, Some("2026-12-26")).unwrap(), 1);
        assert_eq!(forget(&c, None).unwrap(), 1);
        assert_eq!(count(&c).unwrap(), 0);
    }
}
