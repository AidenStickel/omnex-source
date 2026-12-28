//! Spotify sign-in pieces (Authorization Code with PKCE, no client secret): the code verifier, its S256 challenge,
//! the state value, the authorize link and the loopback redirect address. Spotify's rules (checked 2026-12-27):
//! `localhost` is not allowed; a loopback redirect is `http://127.0.0.1:<port>/callback` and must be registered with
//! a port; with PKCE any port works as long as the path matches. Pure: tests below (RFC 7636 appendix B vector).

use base64::Engine;
use sha2::{Digest, Sha256};

pub const AUTHORIZE: &str = "https://accounts.spotify.com/authorize";
pub const TOKEN: &str = "https://accounts.spotify.com/api/token";
/// The default loopback port (the owner registers `http://127.0.0.1:43117/callback`).
pub const DEFAULT_PORT: u16 = 43117;
/// Everything Argus asks for: playback, the current song, the library, and the owner's playlists.
pub const SCOPES: &str = "user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private";

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// Random bytes from the system's secure generator (uuid v4 draws on it): 16 per uuid.
fn random_bytes(n: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(n + 16);
    while out.len() < n {
        out.extend_from_slice(uuid::Uuid::new_v4().as_bytes());
    }
    out.truncate(n);
    out
}

/// A new code verifier: 64 URL-safe characters (43–128 allowed; letters, digits, `-` and `_`).
pub fn verifier() -> String {
    b64(&random_bytes(48))
}

/// A new state value (checked when Spotify sends the owner back).
pub fn state() -> String {
    b64(&random_bytes(18))
}

/// The S256 challenge: base64url (no padding) of the verifier's SHA-256.
pub fn challenge(verifier: &str) -> String {
    b64(&Sha256::digest(verifier.as_bytes()))
}

/// A verifier Spotify accepts.
pub fn valid_verifier(v: &str) -> bool {
    (43..=128).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b))
}

/// The exact redirect address to register in the Spotify developer app.
pub fn redirect_uri(port: u16) -> String {
    format!("http://127.0.0.1:{port}/callback")
}

/// Percent-encodes a query value (RFC 3986 unreserved characters stay).
pub fn enc(s: &str) -> String {
    let mut o = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

/// Decodes a query value ("+" is a space).
pub fn dec(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < b.len() => {
                let h = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|x| u8::from_str_radix(x, 16).ok());
                match h {
                    Some(v) => {
                        out.push(v);
                        i += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The link the browser opens to sign in.
pub fn authorize_url(client_id: &str, port: u16, state: &str, challenge: &str) -> String {
    format!(
        "{AUTHORIZE}?client_id={}&response_type=code&redirect_uri={}&code_challenge_method=S256&code_challenge={}&state={}&scope={}",
        enc(client_id),
        enc(&redirect_uri(port)),
        enc(challenge),
        enc(state),
        enc(SCOPES)
    )
}

/// A Client ID looks like Spotify's: 32 hex characters.
pub fn valid_client_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// What came back to `/callback`: the code, or Spotify's error ("access_denied" when the owner said no).
#[derive(Debug, PartialEq, Eq)]
pub enum Callback {
    Code(String),
    Denied(String),
    /// Not the callback (a favicon request, another path) or a stale state: keep waiting.
    Other,
}

/// Reads the request line ("GET /callback?code=…&state=… HTTP/1.1") against the state we sent.
pub fn parse_callback(request_line: &str, want_state: &str) -> Callback {
    let target = request_line.split_whitespace().nth(1).unwrap_or("");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/callback" {
        return Callback::Other;
    }
    let mut code = None;
    let mut error = None;
    let mut st = None;
    for kv in query.split('&') {
        let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
        match k {
            "code" => code = Some(dec(v)),
            "error" => error = Some(dec(v)),
            "state" => st = Some(dec(v)),
            _ => {}
        }
    }
    if st.as_deref() != Some(want_state) {
        return Callback::Other;
    }
    match (code, error) {
        (_, Some(e)) => Callback::Denied(e),
        (Some(c), None) if !c.is_empty() => Callback::Code(c),
        _ => Callback::Other,
    }
}

/// The form for trading the code for tokens.
pub fn exchange_form(client_id: &str, code: &str, port: u16, verifier: &str) -> Vec<(String, String)> {
    [("grant_type", "authorization_code"), ("code", code), ("redirect_uri", &redirect_uri(port)), ("client_id", client_id), ("code_verifier", verifier)]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

/// The form for a new access token (PKCE: the client id, no secret).
pub fn refresh_form(client_id: &str, refresh: &str) -> Vec<(String, String)> {
    [("grant_type", "refresh_token"), ("refresh_token", refresh), ("client_id", client_id)].into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}

/// A form body ("a=1&b=2").
pub fn form_body(f: &[(String, String)]) -> String {
    f.iter().map(|(k, v)| format!("{}={}", enc(k), enc(v))).collect::<Vec<_>>().join("&")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rfc_7636_challenge() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn verifiers_are_fresh_and_valid() {
        let (a, b) = (verifier(), verifier());
        assert_ne!(a, b);
        assert_eq!(a.len(), 64);
        assert!(valid_verifier(&a) && valid_verifier(&b));
        assert!(!valid_verifier("short"));
        assert!(!valid_verifier(&"a b".repeat(20)));
        assert_ne!(state(), state());
    }

    #[test]
    fn the_redirect_and_authorize_link() {
        assert_eq!(redirect_uri(43117), "http://127.0.0.1:43117/callback");
        let u = authorize_url("0123456789abcdef0123456789abcdef", 43117, "st8", "chal");
        assert!(u.starts_with("https://accounts.spotify.com/authorize?client_id=0123456789abcdef0123456789abcdef&response_type=code"));
        assert!(u.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A43117%2Fcallback"));
        assert!(u.contains("code_challenge_method=S256&code_challenge=chal&state=st8"));
        assert!(u.contains("scope=user-read-playback-state%20user-modify-playback-state"));
        assert!(!u.contains("localhost"));
    }

    #[test]
    fn client_ids() {
        assert!(valid_client_id("0123456789abcdef0123456789ABCDEF"));
        assert!(!valid_client_id("0123456789abcdef"));
        assert!(!valid_client_id("0123456789abcdef0123456789abcdeg"));
    }

    #[test]
    fn the_callback() {
        let line = "GET /callback?code=AQB%2Bx&state=st8 HTTP/1.1";
        assert_eq!(parse_callback(line, "st8"), Callback::Code("AQB+x".into()));
        assert_eq!(parse_callback("GET /callback?error=access_denied&state=st8 HTTP/1.1", "st8"), Callback::Denied("access_denied".into()));
        assert_eq!(parse_callback(line, "other"), Callback::Other, "a stale state is ignored");
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1", "st8"), Callback::Other);
        assert_eq!(parse_callback("GET /callback?state=st8 HTTP/1.1", "st8"), Callback::Other);
    }

    #[test]
    fn forms_and_encoding() {
        let f = exchange_form("cid", "c0de", 43117, "ver");
        assert_eq!(form_body(&f), "grant_type=authorization_code&code=c0de&redirect_uri=http%3A%2F%2F127.0.0.1%3A43117%2Fcallback&client_id=cid&code_verifier=ver");
        assert_eq!(form_body(&refresh_form("cid", "r/1")), "grant_type=refresh_token&refresh_token=r%2F1&client_id=cid");
        assert_eq!(dec("a%20b+c%2"), "a b c%2");
        assert_eq!(enc("Abbey Road"), "Abbey%20Road");
    }
}
