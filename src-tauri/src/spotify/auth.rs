//! Spotify sign-in and the token (stored only on this PC, in Windows' credential store under "spotify:token"; never
//! synced, never in the settings). Connect: a one-time loopback listener on 127.0.0.1 catches Spotify's redirect, the
//! code is traded for tokens with the PKCE verifier, the access token refreshes itself a minute before it runs out,
//! and Disconnect forgets it.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::net::{call, Net, Req};
use super::pkce::{self, Callback};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Tok {
    pub access: String,
    pub refresh: String,
    /// When the access token runs out (unix ms).
    pub exp: i64,
    /// The Client ID it was granted to (refreshing needs it).
    pub client: String,
    #[serde(default)]
    pub scope: String,
    /// The Spotify account's display name, for the card.
    #[serde(default)]
    pub name: String,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Reads the token endpoint's answer. A refresh may leave out the refresh token: the old one stays.
pub fn parse_token(body: &str, client: &str, old: Option<&Tok>, now: i64) -> Result<Tok, String> {
    let v: Value = serde_json::from_str(body).map_err(|_| "Spotify's sign-in answered with something unexpected.".to_string())?;
    if let Some(e) = v["error"].as_str() {
        let d = v["error_description"].as_str().unwrap_or("");
        return Err(match e {
            "invalid_grant" => "Spotify's sign-in expired. Open the Spotify card to connect again.".into(),
            "invalid_client" => "Spotify doesn't know that Client ID. Check it in the Spotify card.".into(),
            _ => format!("Spotify's sign-in failed: {}", if d.is_empty() { e } else { d }),
        });
    }
    let access = v["access_token"].as_str().unwrap_or("").to_string();
    if access.is_empty() {
        return Err("Spotify's sign-in didn't send a token.".into());
    }
    let refresh = v["refresh_token"].as_str().map(String::from).or_else(|| old.map(|o| o.refresh.clone())).unwrap_or_default();
    let secs = v["expires_in"].as_i64().unwrap_or(3600);
    Ok(Tok {
        access,
        refresh,
        exp: now + secs * 1000,
        client: client.to_string(),
        scope: v["scope"].as_str().map(String::from).or_else(|| old.map(|o| o.scope.clone())).unwrap_or_default(),
        name: old.map(|o| o.name.clone()).unwrap_or_default(),
    })
}

/// Refresh a minute before it runs out.
pub fn needs_refresh(t: &Tok, now: i64) -> bool {
    t.exp - now < 60_000
}

// ------------------------------------------------------------------ the stored token

/// The token in memory: outer None = not read from the credential store yet.
static TOK: Mutex<Option<Option<Tok>>> = Mutex::new(None);

#[cfg(not(test))]
fn vault_read() -> Option<Tok> {
    let e = crate::security::misc_entry("spotify:token").ok()?;
    serde_json::from_str(&e.get_password().ok()?).ok()
}
#[cfg(test)]
fn vault_read() -> Option<Tok> {
    None
}

#[cfg(not(test))]
fn vault_write(t: Option<&Tok>) {
    if let Ok(e) = crate::security::misc_entry("spotify:token") {
        match t {
            Some(t) => {
                let _ = e.set_password(&serde_json::to_string(t).unwrap_or_default());
            }
            None => {
                let _ = e.delete_credential();
            }
        }
    }
}
#[cfg(test)]
fn vault_write(_t: Option<&Tok>) {}

pub fn load() -> Option<Tok> {
    let mut g = TOK.lock().unwrap_or_else(|p| p.into_inner());
    if g.is_none() {
        *g = Some(vault_read());
    }
    g.clone().flatten()
}

pub fn store(t: Option<&Tok>) {
    *TOK.lock().unwrap_or_else(|p| p.into_inner()) = Some(t.cloned());
    vault_write(t);
}

pub const NOT_CONNECTED: &str = "Spotify isn't connected. Open the Spotify card to connect.";

/// A working access token (refreshed when needed, or when `force`d after a 401).
pub async fn access(net: &dyn Net, force: bool) -> Result<String, String> {
    let t = load().ok_or_else(|| NOT_CONNECTED.to_string())?;
    if !force && !needs_refresh(&t, now_ms()) {
        return Ok(t.access);
    }
    if t.refresh.is_empty() {
        return Err(NOT_CONNECTED.into());
    }
    let r = net.token(&pkce::refresh_form(&t.client, &t.refresh)).await?;
    match parse_token(&r.body, &t.client, Some(&t), now_ms()) {
        Ok(n) => {
            store(Some(&n));
            Ok(n.access)
        }
        Err(e) => {
            // A refused refresh token is dead: forget it so the card offers Connect.
            if r.status == 400 {
                store(None);
            }
            Err(e)
        }
    }
}

/// One Web API call with the stored token; a 401 refreshes once and tries again.
pub async fn api(net: &dyn Net, req: &Req) -> Result<Value, String> {
    let tok = access(net, false).await?;
    match call(net, &tok, req).await {
        Err((401, _)) => {
            let tok = access(net, true).await?;
            call(net, &tok, req).await.map_err(|e| e.1)
        }
        r => r.map_err(|e| e.1),
    }
}

// ------------------------------------------------------------------ connect

static CANCEL: tokio::sync::Notify = tokio::sync::Notify::const_new();

pub fn cancel() {
    CANCEL.notify_waiters();
}

fn page(title: &str, text: &str) -> String {
    let html = format!("<!doctype html><meta charset=utf-8><title>{title}</title><body style=\"background:#0b0f14;color:#cfe;font:16px system-ui;display:grid;place-items:center;height:90vh\"><div><h2>{title}</h2><p>{text}</p></div>");
    format!("HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{html}", html.len())
}

/// Waits for Spotify's redirect on the loopback port. Answers the code.
async fn wait_for_code(listener: tokio::net::TcpListener, state: &str) -> Result<String, String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    loop {
        let (mut sock, _) = listener.accept().await.map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; 8192];
        let mut n = 0;
        while n < buf.len() {
            let got = tokio::time::timeout(Duration::from_secs(5), sock.read(&mut buf[n..])).await.unwrap_or(Ok(0)).unwrap_or(0);
            if got == 0 {
                break;
            }
            n += got;
            if buf[..n].windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let req = String::from_utf8_lossy(&buf[..n]);
        let line = req.lines().next().unwrap_or("");
        match pkce::parse_callback(line, state) {
            Callback::Code(c) => {
                let _ = sock.write_all(page("Spotify is connected", "You can close this tab and go back to Omnex.").as_bytes()).await;
                return Ok(c);
            }
            Callback::Denied(e) => {
                let _ = sock.write_all(page("Spotify wasn't connected", "Nothing was shared. You can close this tab.").as_bytes()).await;
                return Err(if e == "access_denied" { "You didn't allow it, so Spotify isn't connected.".into() } else { format!("Spotify's sign-in failed: {e}") });
            }
            Callback::Other => {
                let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
            }
        }
    }
}

/// The whole sign-in: listen, open the browser, wait (5 minutes at most, or Cancel), trade the code, read the name.
pub async fn connect(net: &dyn Net, client: &str, port: u16, open: impl FnOnce(&str) -> Result<(), String>) -> Result<Tok, String> {
    let client = client.trim();
    if !pkce::valid_client_id(client) {
        return Err("That doesn't look like a Spotify Client ID (32 letters and numbers from your app's page).".into());
    }
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|_| format!("Port {port} is in use on this PC. Pick another port in the Spotify card (and change the redirect address in your Spotify app to match)."))?;
    let (ver, st) = (pkce::verifier(), pkce::state());
    if !pkce::valid_verifier(&ver) {
        return Err("Couldn't make a sign-in code. Try Connect again.".into());
    }
    open(&pkce::authorize_url(client, port, &st, &pkce::challenge(&ver)))?;
    let code = tokio::select! {
        r = wait_for_code(listener, &st) => r?,
        _ = tokio::time::sleep(Duration::from_secs(300)) => return Err("Spotify's sign-in timed out. Try Connect again.".into()),
        _ = CANCEL.notified() => return Err("Connecting was cancelled.".into()),
    };
    let r = net.token(&pkce::exchange_form(client, &code, port, &ver)).await?;
    let mut t = parse_token(&r.body, client, None, now_ms())?;
    if let Ok(me) = call(net, &t.access, &Req::new("GET", "/me")).await {
        t.name = me["display_name"].as_str().or(me["id"].as_str()).unwrap_or("").to_string();
    }
    store(Some(&t));
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::super::net::fake::*;
    use super::*;

    #[test]
    fn token_replies() {
        let t = parse_token(r#"{"access_token":"A1","token_type":"Bearer","scope":"s","expires_in":3600,"refresh_token":"R1"}"#, "cid", None, 1_000).unwrap();
        assert_eq!((t.access.as_str(), t.refresh.as_str(), t.exp, t.client.as_str()), ("A1", "R1", 3_601_000, "cid"));
        let t2 = parse_token(r#"{"access_token":"A2","expires_in":3600}"#, "cid", Some(&t), 5_000).unwrap();
        assert_eq!(t2.refresh, "R1", "a refresh without a new refresh token keeps the old one");
        assert_eq!(t2.scope, "s");
        assert!(parse_token(r#"{"error":"invalid_grant","error_description":"Refresh token revoked"}"#, "cid", None, 0).unwrap_err().contains("connect again"));
        assert!(parse_token(r#"{"error":"invalid_client"}"#, "cid", None, 0).unwrap_err().contains("Client ID"));
    }

    #[test]
    fn refresh_timing() {
        let t = Tok { exp: 100_000, ..Default::default() };
        assert!(!needs_refresh(&t, 30_000));
        assert!(needs_refresh(&t, 50_000), "a minute ahead");
    }

    #[tokio::test]
    async fn not_connected_and_refresh_then_retry() {
        store(None);
        let net = FakeNet::with(vec![]);
        assert_eq!(api(&net, &Req::new("GET", "/me")).await.unwrap_err(), NOT_CONNECTED);
        store(Some(&Tok { access: "old".into(), refresh: "R".into(), exp: now_ms() + 3_600_000, client: "cid".into(), ..Default::default() }));
        // 401 → refresh (form post) → retry with the new token.
        let net = FakeNet::with(vec![status(401, ""), ok(r#"{"access_token":"new","expires_in":3600}"#), ok(r#"{"id":"me"}"#)]);
        let v = api(&net, &Req::new("GET", "/me")).await.unwrap();
        assert_eq!(v["id"], "me");
        let sent = net.sent.lock().unwrap().iter().map(|(t, _)| t.clone()).collect::<Vec<_>>();
        assert_eq!(sent, vec!["old", "new"]);
        assert_eq!(net.forms.lock().unwrap()[0], pkce::refresh_form("cid", "R"));
        assert_eq!(load().unwrap().refresh, "R");
        store(None);
    }

    #[tokio::test]
    async fn a_bad_client_id_never_opens_the_browser() {
        let net = FakeNet::with(vec![]);
        let r = connect(&net, "nope", 43118, |_| panic!("opened")).await;
        assert!(r.unwrap_err().contains("Client ID"));
    }
}
