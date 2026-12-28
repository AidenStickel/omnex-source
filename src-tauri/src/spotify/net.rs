//! Spotify's network side behind one small trait, so the tests can stand in a fake (no real Spotify calls in tests):
//! Web API requests with the access token, and the token endpoint's form posts. Rate limits: a 429 sets a
//! "wait until" from its Retry-After; a short wait (≤ 5 s) is slept once and retried, a longer one answers plainly.

use std::future::Future;
use std::pin::Pin;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;

pub const API: &str = "https://api.spotify.com/v1";
/// The longest Retry-After slept through and retried; longer ones answer "slow down" at once.
pub const MAX_SLEEP_SECS: u64 = 5;

#[derive(Debug, Clone, PartialEq)]
pub struct Req {
    pub method: &'static str,
    /// After `/v1`, e.g. "/me/player/play".
    pub path: String,
    pub query: Vec<(String, String)>,
    pub json: Option<Value>,
}

impl Req {
    pub fn new(method: &'static str, path: impl Into<String>) -> Self {
        Req { method, path: path.into(), query: vec![], json: None }
    }
    pub fn q(mut self, k: &str, v: impl ToString) -> Self {
        self.query.push((k.to_string(), v.to_string()));
        self
    }
    pub fn body(mut self, v: Value) -> Self {
        self.json = Some(v);
        self
    }
    /// The full address with the query encoded.
    pub fn url(&self) -> String {
        let q = self.query.iter().map(|(k, v)| format!("{}={}", super::pkce::enc(k), super::pkce::enc(v))).collect::<Vec<_>>().join("&");
        if q.is_empty() { format!("{API}{}", self.path) } else { format!("{API}{}?{q}", self.path) }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Resp {
    pub status: u16,
    pub retry_after: Option<u64>,
    pub body: String,
}

pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send + 'a>>;

/// The network: the real one (reqwest) or a test fake.
pub trait Net: Send + Sync {
    fn send<'a>(&'a self, token: &'a str, req: &'a Req) -> BoxFut<'a, Resp>;
    /// A form post to the token endpoint.
    fn token<'a>(&'a self, form: &'a [(String, String)]) -> BoxFut<'a, Resp>;
    /// When an earlier 429 said to come back (each network keeps its own).
    fn gate(&self) -> &Mutex<Option<Instant>>;
}

pub struct RealNet;

fn retry_after(h: &reqwest::header::HeaderMap) -> Option<u64> {
    h.get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok())
}

static WAIT_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

impl Net for RealNet {
    fn gate(&self) -> &Mutex<Option<Instant>> {
        &WAIT_UNTIL
    }

    fn send<'a>(&'a self, token: &'a str, req: &'a Req) -> BoxFut<'a, Resp> {
        Box::pin(async move {
            let c = crate::providers::http();
            let m = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
            let mut b = c.request(m, req.url()).bearer_auth(token).timeout(Duration::from_secs(15));
            b = match &req.json {
                Some(j) => b.json(j),
                // Spotify wants a length on bodiless PUT / POST.
                None if req.method != "GET" => b.header("content-length", "0"),
                None => b,
            };
            let r = b.send().await.map_err(|_| "Spotify isn't answering. Check the internet connection.".to_string())?;
            let status = r.status().as_u16();
            let ra = retry_after(r.headers());
            Ok(Resp { status, retry_after: ra, body: r.text().await.unwrap_or_default() })
        })
    }

    fn token<'a>(&'a self, form: &'a [(String, String)]) -> BoxFut<'a, Resp> {
        Box::pin(async move {
            let r = crate::providers::http()
                .post(super::pkce::TOKEN)
                .header("content-type", "application/x-www-form-urlencoded")
                .body(super::pkce::form_body(form))
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|_| "Spotify's sign-in isn't answering. Check the internet connection.".to_string())?;
            let status = r.status().as_u16();
            let ra = retry_after(r.headers());
            Ok(Resp { status, retry_after: ra, body: r.text().await.unwrap_or_default() })
        })
    }
}

// ------------------------------------------------------------------ rate limits

/// What to do about a 429: sleep this long and retry, or give up (`None`) because it's too long.
pub fn plan_429(retry_after: Option<u64>) -> Option<Duration> {
    let s = retry_after.unwrap_or(1).max(1);
    (s <= MAX_SLEEP_SECS).then(|| Duration::from_secs(s))
}

/// Seconds still to wait from an earlier 429 (0 = go ahead).
pub fn blocked_secs(net: &dyn Net) -> u64 {
    let g = net.gate().lock().unwrap_or_else(|p| p.into_inner());
    g.map(|t| t.saturating_duration_since(Instant::now()).as_secs()).unwrap_or(0)
}

pub fn block_for(net: &dyn Net, secs: u64) {
    *net.gate().lock().unwrap_or_else(|p| p.into_inner()) = Some(Instant::now() + Duration::from_secs(secs));
}

pub fn slow_down(secs: u64) -> String {
    format!("Spotify asked me to slow down. Try again in {secs} seconds.")
}

/// The plain message for a failed Web API answer.
pub fn api_error(status: u16, body: &str) -> String {
    let reason = serde_json::from_str::<Value>(body).ok().and_then(|v| v["error"]["reason"].as_str().map(String::from)).unwrap_or_default();
    let msg = serde_json::from_str::<Value>(body).ok().and_then(|v| v["error"]["message"].as_str().map(String::from)).unwrap_or_default();
    match status {
        401 => "Spotify signed me out. Open the Spotify card to connect again.".into(),
        403 if reason == "PREMIUM_REQUIRED" || msg.to_lowercase().contains("premium") => "That needs Spotify Premium.".into(),
        403 => "Spotify didn't allow that. Your app may need the owner's account added under User Management.".into(),
        404 if reason == "NO_ACTIVE_DEVICE" || msg.to_lowercase().contains("device") => "That needs Spotify open on this PC.".into(),
        404 => "Spotify couldn't find that.".into(),
        429 => slow_down(30),
        s if s >= 500 => "Spotify is having trouble right now. Try again in a moment.".into(),
        _ if !msg.is_empty() => format!("Spotify said: {msg}"),
        s => format!("Spotify answered with an error ({s})."),
    }
}

/// Sends one request with the rate-limit rules: an earlier long 429 answers at once; a short Retry-After is slept and
/// retried once. Answers the JSON (Null for an empty body: 202/204) or the plain message.
pub async fn call(net: &dyn Net, token: &str, req: &Req) -> Result<Value, (u16, String)> {
    let left = blocked_secs(net);
    if left > 0 {
        return Err((429, slow_down(left)));
    }
    let mut tries = 0;
    loop {
        let r = net.send(token, req).await.map_err(|e| (0, e))?;
        if r.status == 429 {
            tries += 1;
            match plan_429(r.retry_after) {
                Some(d) if tries == 1 => {
                    tokio::time::sleep(d).await;
                    continue;
                }
                _ => {
                    let s = r.retry_after.unwrap_or(30).max(1);
                    block_for(net, s);
                    return Err((429, slow_down(s)));
                }
            }
        }
        if (200..300).contains(&r.status) {
            return Ok(if r.body.trim().is_empty() { Value::Null } else { serde_json::from_str(&r.body).unwrap_or(Value::Null) });
        }
        return Err((r.status, api_error(r.status, &r.body)));
    }
}

/// A test network: answers queued replies in order and records every request.
#[cfg(test)]
pub mod fake {
    use super::*;
    use std::collections::VecDeque;

    #[derive(Default)]
    pub struct FakeNet {
        pub replies: Mutex<VecDeque<Resp>>,
        pub sent: Mutex<Vec<(String, Req)>>,
        pub forms: Mutex<Vec<Vec<(String, String)>>>,
        pub wait: Mutex<Option<Instant>>,
    }

    pub fn ok(body: &str) -> Resp {
        Resp { status: 200, retry_after: None, body: body.into() }
    }
    pub fn status(s: u16, body: &str) -> Resp {
        Resp { status: s, retry_after: None, body: body.into() }
    }

    impl FakeNet {
        pub fn with(replies: Vec<Resp>) -> Self {
            FakeNet { replies: Mutex::new(replies.into()), ..Default::default() }
        }
        pub fn sent(&self) -> Vec<Req> {
            self.sent.lock().unwrap().iter().map(|(_, r)| r.clone()).collect()
        }
        fn next(&self) -> Resp {
            self.replies.lock().unwrap().pop_front().unwrap_or_else(|| status(204, ""))
        }
    }

    impl Net for FakeNet {
        fn gate(&self) -> &Mutex<Option<Instant>> {
            &self.wait
        }
        fn send<'a>(&'a self, token: &'a str, req: &'a Req) -> BoxFut<'a, Resp> {
            self.sent.lock().unwrap().push((token.to_string(), req.clone()));
            let r = self.next();
            Box::pin(async move { Ok(r) })
        }
        fn token<'a>(&'a self, form: &'a [(String, String)]) -> BoxFut<'a, Resp> {
            self.forms.lock().unwrap().push(form.to_vec());
            let r = self.next();
            Box::pin(async move { Ok(r) })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fake::*;
    use super::*;

    #[test]
    fn urls() {
        let r = Req::new("PUT", "/me/library").q("uris", "spotify:track:abc");
        assert_eq!(r.url(), "https://api.spotify.com/v1/me/library?uris=spotify%3Atrack%3Aabc");
        assert_eq!(Req::new("GET", "/me").url(), "https://api.spotify.com/v1/me");
    }

    #[test]
    fn plain_errors() {
        assert_eq!(api_error(404, r#"{"error":{"status":404,"message":"Player command failed: No active device found","reason":"NO_ACTIVE_DEVICE"}}"#), "That needs Spotify open on this PC.");
        assert_eq!(api_error(403, r#"{"error":{"status":403,"message":"Player command failed: Premium required","reason":"PREMIUM_REQUIRED"}}"#), "That needs Spotify Premium.");
        assert!(api_error(401, "").contains("connect again"));
        assert!(api_error(502, "").contains("trouble"));
    }

    #[test]
    fn the_429_plan() {
        assert_eq!(plan_429(Some(2)), Some(Duration::from_secs(2)));
        assert_eq!(plan_429(None), Some(Duration::from_secs(1)));
        assert_eq!(plan_429(Some(60)), None, "a long wait isn't slept through");
    }

    #[tokio::test]
    async fn rate_limits_retry_once_then_block() {
        let net = FakeNet::with(vec![Resp { status: 429, retry_after: Some(1), body: String::new() }, ok(r#"{"a":1}"#)]);
        let v = call(&net, "tok", &Req::new("GET", "/me")).await.unwrap();
        assert_eq!(v["a"], 1);
        assert_eq!(net.sent().len(), 2, "slept a second, then retried");
        assert_eq!(net.sent.lock().unwrap()[0].0, "tok");

        let net = FakeNet::with(vec![Resp { status: 429, retry_after: Some(40), body: String::new() }]);
        let e = call(&net, "tok", &Req::new("GET", "/me")).await.unwrap_err();
        assert_eq!(e.0, 429);
        assert!(e.1.contains("40 seconds"));
        let e2 = call(&net, "tok", &Req::new("GET", "/me")).await.unwrap_err();
        assert!(e2.1.contains("slow down"), "blocked without sending");
        assert_eq!(net.sent().len(), 1);
        let net = FakeNet::with(vec![status(204, "")]);
        assert_eq!(call(&net, "t", &Req::new("PUT", "/me/player/pause")).await.unwrap(), Value::Null);
    }
}
