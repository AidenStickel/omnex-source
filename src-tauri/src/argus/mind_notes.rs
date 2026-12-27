//! Argus Mind inbox (answer 10): incoming Discord messages and phone texts, read from Windows' own
//! notification list (the same toasts you see; texts arrive there through Phone Link). Windows keeps that list
//! in a small SQLite file in your profile; Omnex reads a copy, read only, and never changes it. Replies never go
//! through here: the window copies an approved reply and opens the app for you (Discord's terms forbid
//! automating a personal account, and Phone Link has no public send API).
#![cfg_attr(not(windows), allow(dead_code))] // Readers used only by the Windows-only callers; tests use them everywhere.

use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Toast {
    pub id: i64,
    pub app: String,
    pub at: i64,
    pub texts: Vec<String>,
}

/// Windows FILETIME (100 ns since 1601) to Unix ms.
pub fn filetime_ms(ft: i64) -> i64 {
    ft / 10_000 - 11_644_473_600_000
}

/// The text lines of a toast's XML (`<toast><visual><binding><text>…`).
pub fn toast_texts(xml: &str) -> Vec<String> {
    let Ok(doc) = roxmltree::Document::parse(xml) else { return Vec::new() };
    doc.descendants()
        .filter(|n| n.has_tag_name("text"))
        .filter_map(|n| n.text().map(|t| t.trim().chars().take(600).collect::<String>()))
        .filter(|t| !t.is_empty())
        .take(6)
        .collect()
}

#[cfg(windows)]
fn read(limit: i64) -> AppResult<Vec<Toast>> {
    use crate::error::AppError;
    use rusqlite::{Connection, OpenFlags};
    let base = std::env::var("LOCALAPPDATA").map_err(|_| AppError::Invalid("Can't find your profile folder.".into()))?;
    let src = std::path::Path::new(&base).join("Microsoft\\Windows\\Notifications");
    let db = src.join("wpndatabase.db");
    if !db.is_file() {
        return Ok(Vec::new());
    }
    // A private copy (with its write-ahead log), so Windows' own file is never locked or changed.
    let tmp = std::env::temp_dir().join(format!("omnex-wpn-{}-{}", std::process::id(), crate::storage::new_id()));
    std::fs::create_dir_all(&tmp)?;
    let copy = tmp.join("wpn.db");
    let opened = std::fs::copy(&db, &copy).ok().map(|_| {
        for ext in ["-wal", "-shm"] {
            let _ = std::fs::copy(src.join(format!("wpndatabase.db{ext}")), tmp.join(format!("wpn.db{ext}")));
        }
        copy.clone()
    });
    // The private copy opens normally (its log needs a writable index file); Windows' own file only read only.
    let c = match opened {
        Some(path) => Connection::open(path)?,
        None => Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?,
    };
    let mut st = c.prepare(
        "SELECT n.Id, h.PrimaryId, n.ArrivalTime, n.Payload FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId
         WHERE n.Type = 'toast' ORDER BY n.ArrivalTime DESC LIMIT ?1",
    )?;
    let out = st
        .query_map([limit.clamp(1, 200)], |r| {
            let payload: Vec<u8> = r.get::<_, Option<Vec<u8>>>(3)?.unwrap_or_default();
            Ok(Toast { id: r.get(0)?, app: r.get(1)?, at: filetime_ms(r.get(2)?), texts: toast_texts(&String::from_utf8_lossy(&payload)) })
        })?
        .filter_map(Result::ok)
        .filter(|t| !t.texts.is_empty())
        .collect();
    drop(st);
    drop(c);
    let _ = std::fs::remove_dir_all(&tmp);
    Ok(out)
}

#[cfg(not(windows))]
fn read(_limit: i64) -> AppResult<Vec<Toast>> {
    Ok(Vec::new())
}

/// The newest toasts (every app; the window keeps Discord and Phone Link ones).
#[tauri::command]
pub async fn argus_toasts(limit: Option<i64>) -> AppResult<Vec<Toast>> {
    crate::error::blocking(move || read(limit.unwrap_or(60))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toast_text_and_time() {
        let xml = r#"<toast launch="x"><visual><binding template="ToastGeneric"><text>Sam</text><text>  Are we still on for tonight? </text><image src="a.png"/></binding></visual></toast>"#;
        assert_eq!(toast_texts(xml), vec!["Sam".to_string(), "Are we still on for tonight?".to_string()]);
        assert!(toast_texts("not xml <").is_empty());
        // 2021-01-01T00:00:00Z
        assert_eq!(filetime_ms(132_539_328_000_000_000), 1_609_459_200_000);
    }
}
