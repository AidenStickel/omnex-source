//! N204: instant phone alerts. The phone registers a UnifiedPush address (for example the owner's own
//! ntfy server) and syncs it as `fleet.push.<phone id>`. When an approval or notice appears, the host PC
//! publishes the status snapshot as before, then sends each phone a wake-up.
//!
//! Rules:
//! - The wake-up carries no content: only `{"omnex":"wake","at":<snapshot time>}`. The phone reads
//!   the details from the synced snapshot with its own sign-in, so the push service never sees them.
//! - Addresses must be https, or http on this computer, a home network or Tailscale.
//! - Wake-ups close together are sent as one (a short wait, then the newest snapshot time).
//! - The 15-minute background check on the phone stays as the fallback.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::storage::{Db, now_ms};

pub const PREFIX: &str = "fleet.push.";
/// Addresses the phone hasn't refreshed in this long are ignored (an old or reset phone).
const MAX_AGE_MS: i64 = 90 * 24 * 3_600_000;
const MAX_ENDPOINTS: usize = 5;
/// Time for the sync loop to upload the new snapshot before the phone is woken.
const COALESCE: Duration = Duration::from_millis(1_500);

static PENDING: AtomicBool = AtomicBool::new(false);

/// Whether a push address may be used: https anywhere, http only on this computer, a home network or Tailscale.
pub fn valid_endpoint(url: &str) -> bool {
    let url = url.trim();
    if url.is_empty() || url.len() > 600 {
        return false;
    }
    let Ok(u) = reqwest::Url::parse(url) else { return false };
    let Some(host) = u.host_str().map(|h| h.trim_matches(['[', ']']).to_ascii_lowercase()) else { return false };
    if !u.username().is_empty() || u.password().is_some() {
        return false;
    }
    match u.scheme() {
        "https" => true,
        "http" => private_host(&host),
        _ => false,
    }
}

fn private_host(h: &str) -> bool {
    if h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") || h.ends_with(".ts.net") {
        return true;
    }
    match h.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => {
            let o = ip.octets();
            ip.is_loopback() || ip.is_private() || (o[0] == 100 && (64..128).contains(&o[1]))
        }
        Ok(std::net::IpAddr::V6(ip)) => ip.is_loopback() || (ip.segments()[0] & 0xfe00) == 0xfc00,
        Err(_) => false,
    }
}

/// Usable addresses from the synced `fleet.push.*` records (newest first, at most five).
pub fn endpoints_from(records: &[(String, String)], now: i64) -> Vec<String> {
    let mut list: Vec<(i64, String)> = records
        .iter()
        .filter(|(k, _)| k.starts_with(PREFIX))
        .filter_map(|(_, v)| {
            let v: Value = serde_json::from_str(v).ok()?;
            let url = v["endpoint"].as_str()?.trim().to_string();
            let at = v["at"].as_i64().unwrap_or(0);
            (valid_endpoint(&url) && now - at < MAX_AGE_MS).then_some((at, url))
        })
        .collect();
    list.sort_by_key(|a| std::cmp::Reverse(a.0));
    let mut out: Vec<String> = Vec::new();
    for (_, u) in list {
        if !out.contains(&u) {
            out.push(u);
        }
    }
    out.truncate(MAX_ENDPOINTS);
    out
}

pub fn endpoints(db: &Db) -> Vec<String> {
    endpoints_from(&db.settings_with_prefix(PREFIX).unwrap_or_default(), now_ms())
}

/// The whole wake-up: no titles, no text, only the time of the snapshot to read.
pub fn wake_body(at: i64) -> String {
    json!({ "omnex": "wake", "at": at }).to_string()
}

/// Sends one wake-up to every address. Returns how many accepted it.
pub async fn send_wake(client: &reqwest::Client, endpoints: &[String], at: i64) -> usize {
    let body = wake_body(at);
    let mut ok = 0;
    for url in endpoints {
        let sent = client
            .post(url)
            .header("Content-Type", "application/json")
            // Web Push hints: deliver now, and drop it after a minute (an approval waits ~2 minutes).
            .header("TTL", "60")
            .header("Urgency", "high")
            .body(body.clone())
            .timeout(Duration::from_secs(10))
            .send()
            .await;
        if sent.is_ok_and(|r| r.status().is_success()) {
            ok += 1;
        }
    }
    ok
}

/// Wakes the phones shortly, after the new snapshot has had time to sync. Calls close together send one wake-up.
pub fn wake_soon(app: &AppHandle) {
    if PENDING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(COALESCE).await;
        PENDING.store(false, Ordering::SeqCst);
        let (urls, at) = {
            let db = app.state::<Db>();
            let at = db
                .setting_get("mobile.pcStatus")
                .ok()
                .flatten()
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .and_then(|v| v["at"].as_i64())
                .unwrap_or_else(now_ms);
            (endpoints(&db), at)
        };
        if urls.is_empty() {
            return;
        }
        let n = send_wake(crate::providers::http(), &urls, at).await;
        if n < urls.len() {
            let _ = app.state::<Db>().audit("mobile.push", &format!("{n} of {} phones took the wake-up", urls.len()));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn only_safe_push_addresses_are_used() {
        assert!(valid_endpoint("https://ntfy.sh/upAbC123?up=1"));
        assert!(valid_endpoint("https://desktop.tail8b74d9.ts.net:8443/upXYZ?up=1"));
        assert!(valid_endpoint("http://desktop.tail8b74d9.ts.net:2586/upXYZ"));
        assert!(valid_endpoint("http://192.168.1.20:2586/up1"));
        assert!(valid_endpoint("http://100.101.1.2/up1"));
        assert!(valid_endpoint("http://127.0.0.1:2586/up1"));
        assert!(!valid_endpoint("http://example.com/up1"), "plain http over the internet");
        assert!(!valid_endpoint("ftp://192.168.1.2/x"));
        assert!(!valid_endpoint("https://user:pw@ntfy.sh/up"));
        assert!(!valid_endpoint("not a url"));
        assert!(!valid_endpoint(&format!("https://ntfy.sh/{}", "a".repeat(700))));
    }

    #[test]
    fn addresses_come_from_fresh_phone_records() {
        let now = 1_000_000_000_000;
        let rec = |k: &str, url: &str, at: i64| (format!("{PREFIX}{k}"), json!({ "endpoint": url, "at": at }).to_string());
        let records = vec![
            rec("a", "https://ntfy.sh/upA?up=1", now - 1_000),
            rec("b", "https://ntfy.sh/upB?up=1", now - 10),
            rec("old", "https://ntfy.sh/upOld", now - MAX_AGE_MS - 1),
            rec("bad", "http://example.com/up", now),
            rec("dup", "https://ntfy.sh/upB?up=1", now - 5),
            ("fleet.device.a".into(), "{}".into()),
            (format!("{PREFIX}junk"), "not json".into()),
        ];
        assert_eq!(endpoints_from(&records, now), vec!["https://ntfy.sh/upB?up=1".to_string(), "https://ntfy.sh/upA?up=1".to_string()]);
    }

    #[test]
    fn the_wake_up_carries_no_content() {
        let v: Value = serde_json::from_str(&wake_body(42)).unwrap();
        assert_eq!(v, json!({ "omnex": "wake", "at": 42 }));
    }

    /// A fake push server on this computer: the wake-up arrives within two seconds, content-free.
    #[tokio::test]
    async fn a_wake_up_reaches_the_push_server_at_once() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://127.0.0.1:{}/upTEST?up=1", listener.local_addr().unwrap().port());
        let server = tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 2048];
            loop {
                let n = s.read(&mut chunk).await.unwrap();
                buf.extend_from_slice(&chunk[..n]);
                let text = String::from_utf8_lossy(&buf).to_string();
                if let Some(i) = text.find("\r\n\r\n") {
                    let len = text[..i].lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
                    if buf.len() >= i + 4 + len || n == 0 {
                        s.write_all(b"HTTP/1.1 201 Created\r\ncontent-length: 0\r\n\r\n").await.unwrap();
                        return text;
                    }
                }
            }
        });
        let started = std::time::Instant::now();
        let n = send_wake(&reqwest::Client::new(), std::slice::from_ref(&url), 77).await;
        let req = tokio::time::timeout(Duration::from_secs(2), server).await.unwrap().unwrap();
        assert_eq!(n, 1);
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(req.starts_with("POST /upTEST?up=1 "));
        assert!(req.to_ascii_lowercase().contains("ttl: 60"));
        assert!(req.ends_with(&wake_body(77)), "{req}");
    }

    #[tokio::test]
    async fn an_unreachable_phone_server_is_counted_not_fatal() {
        // Nothing listens on port 9 here.
        assert_eq!(send_wake(&reqwest::Client::new(), &["http://127.0.0.1:9/up".to_string()], 1).await, 0);
    }
}
