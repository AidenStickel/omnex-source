//! Omnex Mobile 2.0 live link (release 5.4).
//!
//! A small HTTPS server inside Omnex that the Android app talks to directly
//! for streaming chat, statistics, models and PC control. Safety:
//! - Runs only on the phone's host computer, and only while that is switched on.
//! - Answers only private addresses: Tailscale (100.64.0.0/10), home networks
//!   (10/8, 172.16/12, 192.168/16), link-local and loopback. Anything else is refused.
//! - Every request carries the phone's Omnex sign-in token; the computer asks
//!   the owner's own sync server who it belongs to and accepts only the same
//!   account this computer is signed in to (cached for five minutes).
//! - TLS with a self-signed certificate. Its SHA-256 fingerprint is published
//!   with the computer's addresses in the synced setting `mobile.liveHost`, and
//!   the phone pins it, so the connection stays private on home Wi-Fi too.
//! - Chat goes through `gateway::begin_chat`, so the privacy firewall, budget,
//!   offline switch, usage limits and usage records apply exactly as on the PC.

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::gateway::{ChatEvent, Privacy, Sink};
use crate::storage::{Db, now_ms};

pub const DEFAULT_PORT: u16 = 20130;
pub const PORT_SETTING: &str = "device.mobileLinkPort";
pub const ENABLED_SETTING: &str = "device.mobileLink";
pub const HOST_INFO_SETTING: &str = "mobile.liveHost";
/// 5.12: largest request body the link accepts. A chat carries up to 4 photos of up to
/// 6 MB each, base64-encoded (about 32 MB), plus the text; axum's own default is 2 MB.
pub const BODY_LIMIT: usize = 40 * 1024 * 1024;

static RUNNING: Mutex<Option<(axum_server::Handle, u16)>> = Mutex::new(None);

// ---------------------------------------------------------------- pure helpers (tested)

/// Private networks only: Tailscale, home LANs, link-local and loopback.
pub fn allowed_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, ..] = v.octets();
            v.is_loopback() || v.is_private() || v.is_link_local() || (a == 100 && (64..128).contains(&b))
        }
        IpAddr::V6(v) => {
            if let Some(m) = v.to_ipv4_mapped() {
                return allowed_peer(IpAddr::V4(m));
            }
            let s = v.segments();
            v.is_loopback()
                || (s[0] & 0xfe00) == 0xfc00 // unique local (includes Tailscale fd7a:115c:a1e0::/48)
                || (s[0] & 0xffc0) == 0xfe80 // link-local
        }
    }
}

pub fn fingerprint(der: &[u8]) -> String {
    Sha256::digest(der).iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(":")
}

fn bearer(headers: &HeaderMap) -> Option<String> {
    let v = headers.get("authorization")?.to_str().ok()?;
    let t = v.strip_prefix("Bearer ")?.trim();
    (!t.is_empty() && t.len() < 8192).then(|| t.to_string())
}

// ---------------------------------------------------------------- certificate + addresses

fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("mobile-link");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Loads or creates the link certificate. Returns (cert PEM, key PEM, fingerprint).
fn certificate(app: &AppHandle) -> AppResult<(String, String, String)> {
    let d = dir(app)?;
    let (cp, kp) = (d.join("cert.pem"), d.join("key.pem"));
    if !(cp.is_file() && kp.is_file()) {
        let ck = rcgen::generate_simple_self_signed(vec!["omnex-pc".to_string(), "localhost".to_string()])
            .map_err(|e| AppError::Invalid(format!("Could not create the link certificate: {e}")))?;
        std::fs::write(&cp, ck.cert.pem())?;
        std::fs::write(&kp, ck.key_pair.serialize_pem())?;
    }
    let cert = std::fs::read_to_string(&cp)?;
    let key = std::fs::read_to_string(&kp)?;
    let der = pem_der(&cert).ok_or_else(|| AppError::Invalid("Link certificate is damaged; remove the mobile-link folder.".into()))?;
    Ok((cert, key, fingerprint(&der)))
}

fn pem_der(pem: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let body: String = pem.lines().filter(|l| !l.starts_with("-----")).collect();
    base64::engine::general_purpose::STANDARD.decode(body).ok()
}

/// This computer's Tailscale and home-network IPv4 addresses.
fn addresses() -> Vec<Value> {
    let mut out = Vec::new();
    let ts = crate::installs::find(
        &[if cfg!(windows) { "tailscale.exe" } else { "tailscale" }],
        &[std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("Tailscale")), Some(PathBuf::from("/Applications/Tailscale.app/Contents/MacOS"))],
    );
    if let Some(ts) = ts {
        let mut c = std::process::Command::new(ts);
        c.args(["ip", "-4"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        if let Ok(o) = c.output() {
            for l in String::from_utf8_lossy(&o.stdout).lines() {
                if let Ok(ip) = l.trim().parse::<IpAddr>() {
                    out.push(json!({ "kind": "tailscale", "ip": ip.to_string() }));
                }
            }
        }
    }
    // The address the OS would use for the internet = the home-network address.
    // A UDP "connect" picks the route without sending anything.
    if let Ok(s) = std::net::UdpSocket::bind("0.0.0.0:0")
        && s.connect("192.0.2.1:9").is_ok()
        && let Ok(a) = s.local_addr()
        && allowed_peer(a.ip())
        && !a.ip().is_loopback()
        && !out.iter().any(|v| v["ip"] == a.ip().to_string())
    {
        out.push(json!({ "kind": "wifi", "ip": a.ip().to_string() }));
    }
    out
}

fn port(db: &Db) -> u16 {
    db.setting_get(PORT_SETTING).ok().flatten().and_then(|v| v.parse().ok()).filter(|p| *p >= 1024).unwrap_or(DEFAULT_PORT)
}

/// 5.11 (Server page): the port the live link listens on right now, if it runs.
pub fn running_port() -> Option<u16> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|(_, p)| *p)
}

pub fn enabled(db: &Db) -> bool {
    db.mobile_is_host() && db.setting_get(ENABLED_SETTING).ok().flatten().as_deref() != Some("0")
}

// ---------------------------------------------------------------- server state + auth

#[derive(Clone)]
struct Link {
    app: AppHandle,
    /// sha256(token) → valid until (ms)
    tokens: Arc<Mutex<HashMap<String, i64>>>,
    /// Phone voice update: the certificate fingerprint, for the pairing reply.
    fp: String,
}

/// 5.12: why a phone's token was refused, so the phone can say what to do.
/// `status`: the sync server's HTTP status (None: it couldn't be reached); `same_account`:
/// whether the token belongs to this computer's account.
fn verdict(status: Option<u16>, same_account: bool) -> Result<(), (StatusCode, &'static str)> {
    match status {
        None => Err((StatusCode::SERVICE_UNAVAILABLE, "Your PC couldn't reach your sync server to check this phone's sign-in. Try again in a minute.")),
        Some(s) if (200..300).contains(&s) && same_account => Ok(()),
        Some(s) if (200..300).contains(&s) => Err((StatusCode::UNAUTHORIZED, "This phone is signed in to a different Omnex account.")),
        Some(401 | 403) => Err((StatusCode::UNAUTHORIZED, "This phone's sign-in has expired. Open Omnex on the phone again, or sign in again.")),
        Some(_) => Err((StatusCode::SERVICE_UNAVAILABLE, "Your sync server couldn't check this phone's sign-in right now. Try again in a minute.")),
    }
}

async fn verify(link: &Link, token: &str) -> Result<(), (StatusCode, &'static str)> {
    let key = format!("{:x}", Sha256::digest(token.as_bytes()));
    let now = now_ms();
    if link.tokens.lock().unwrap_or_else(|e| e.into_inner()).get(&key).is_some_and(|t| *t > now) {
        return Ok(());
    }
    let Some((url, anon, me)) = crate::cloud::link_identity(&link.app) else {
        return Err((StatusCode::SERVICE_UNAVAILABLE, "This PC isn't signed in to Omnex sync, so it can't check the phone."));
    };
    let res = crate::providers::http()
        .get(format!("{url}/auth/v1/user"))
        .header("apikey", anon)
        .bearer_auth(token)
        .timeout(Duration::from_secs(8))
        .send()
        .await;
    let out = match res {
        Ok(r) => {
            let status = r.status().as_u16();
            let same = r.status().is_success() && r.json::<Value>().await.ok().and_then(|v| v["id"].as_str().map(|s| s == me)).unwrap_or(false);
            verdict(Some(status), same)
        }
        Err(_) => verdict(None, false),
    };
    if out.is_ok() {
        let mut t = link.tokens.lock().unwrap_or_else(|e| e.into_inner());
        t.retain(|_, until| *until > now);
        t.insert(key, now + 5 * 60_000);
    }
    out
}

/// Phone voice update: who may in, before any account check (pure, tested).
#[derive(Debug, PartialEq)]
enum Admit {
    /// Let the request through.
    Pass,
    Refuse(StatusCode, &'static str),
    /// A bearer token that isn't a paired phone's: ask the sync server whose it is.
    CheckAccount(String),
}

fn admit(path: &str, peer_ok: bool, token: Option<String>, is_paired: impl FnOnce(&str) -> bool) -> Admit {
    if !peer_ok {
        return Admit::Refuse(StatusCode::FORBIDDEN, "Only Tailscale and home-network devices may connect.");
    }
    // Pairing with a code shown on the PC needs no sign-in (phone_pair.rs).
    if path == "/v1/pair" {
        return Admit::Pass;
    }
    let Some(token) = token else {
        return Admit::Refuse(StatusCode::UNAUTHORIZED, "Sign in to Omnex on the phone first, or pair it with a code (Server → Phone and PCs).");
    };
    // A phone paired with a code on this PC (works while the sync server is down).
    if is_paired(&token) {
        return Admit::Pass;
    }
    Admit::CheckAccount(token)
}

async fn guard(State(link): State<Link>, ConnectInfo(peer): ConnectInfo<SocketAddr>, req: Request, next: Next) -> Response {
    let ok = allowed_peer(peer.ip());
    let verdict = admit(req.uri().path(), ok, bearer(req.headers()), |t| crate::phone_pair::check_token(&link.app.state::<Db>(), t));
    match verdict {
        Admit::Pass => next.run(req).await,
        Admit::Refuse(code, why) => {
            if !ok {
                let _ = link.app.state::<Db>().audit("mobile.link.refused", &peer.ip().to_string());
            }
            (code, why).into_response()
        }
        Admit::CheckAccount(token) => match verify(&link, &token).await {
            Ok(()) => next.run(req).await,
            Err((code, why)) => (code, why).into_response(),
        },
    }
}

fn err(e: impl std::fmt::Display) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response()
}

// ---------------------------------------------------------------- routes

async fn hello(State(link): State<Link>) -> Json<Value> {
    let db = link.app.state::<Db>();
    Json(json!({ "name": crate::mobile::device_name(), "device": db.device_id(), "version": link.app.package_info().version.to_string() }))
}

async fn status(State(link): State<Link>) -> Response {
    match crate::mobile::pc_status(&link.app).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(e),
    }
}

#[derive(Deserialize)]
struct RangeQ {
    range: Option<String>,
}
async fn stats(State(link): State<Link>, Query(q): Query<RangeQ>) -> Response {
    let (f, t) = crate::usage::range(q.range.as_deref().unwrap_or("month"), None, None);
    match link.app.state::<Db>().usage_report(f, t) {
        Ok(r) => Json(json!(r)).into_response(),
        Err(e) => err(e),
    }
}

async fn models(State(link): State<Link>) -> Response {
    match crate::mobile::model_catalog(&link.app).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(e),
    }
}

async fn conversations(State(link): State<Link>) -> Response {
    match link.app.state::<Db>().conversations() {
        Ok(mut c) => {
            c.truncate(80);
            Json(json!(c)).into_response()
        }
        Err(e) => err(e),
    }
}

async fn messages(State(link): State<Link>, Path(id): Path<String>) -> Response {
    match link.app.state::<Db>().messages(&id) {
        Ok(m) => Json(json!(m)).into_response(),
        Err(e) => err(e),
    }
}

async fn tasks(State(link): State<Link>) -> Response {
    match link.app.state::<Db>().tasks() {
        Ok(mut t) => {
            t.truncate(100);
            Json(json!(t)).into_response()
        }
        Err(e) => err(e),
    }
}

async fn control(State(link): State<Link>, Json(action): Json<Value>) -> Response {
    match crate::mobile::execute_control(&link.app, &action).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatIn {
    conversation_id: Option<String>,
    project_id: Option<String>,
    provider_id: String,
    model: String,
    text: String,
    privacy: Option<String>,
    /// 5.6: research the web first and cite the sources.
    web: Option<bool>,
    /// 5.6: photos from the phone: [{name, data (base64)}].
    images: Option<Vec<PhoneImage>>,
    /// 5.9: location and calendar the person shared from the phone (phonectx.rs).
    phone: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct PhoneImage {
    name: String,
    data: String,
}

async fn chat(State(link): State<Link>, headers: HeaderMap, Json(body): Json<ChatIn>) -> Response {
    let app = link.app.clone();
    let privacy = match body.privacy.as_deref() {
        Some("allow") => Privacy::Allow,
        Some("redact") => Privacy::Redact,
        _ => Privacy::Check,
    };
    let conv = match crate::mobile::ensure_conversation(&app, body.conversation_id.as_deref(), body.project_id.as_deref(), &body.provider_id, &body.model) {
        Ok(c) => c,
        Err(e) => return err(e),
    };
    if let Some(p) = &body.phone {
        crate::phonectx::stash(&conv, p);
    }
    if body.web.unwrap_or(false)
        && let Err(e) = crate::gateway::research_for(&app, &conv, &body.text, privacy).await
    {
        return err(e);
    }
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel::<ChatEvent>();
    let sink: Sink = Arc::new(move |e| {
        let _ = tx.send(e);
    });
    let mut atts = Vec::new();
    for img in body.images.iter().flatten().take(4) {
        match crate::images::attach_from_phone(&app, &img.name, &img.data) {
            Ok(id) => atts.push(id),
            Err(e) => return err(e),
        }
    }
    // N206: the home AI answers one or two questions at a time; devices wait their turn and see it.
    if crate::home_queue::is_home(&app.state::<Db>(), &body.provider_id, &body.model) {
        drop(sink);
        return home_chat(app, &headers, conv, body.provider_id, body.model, body.text, privacy, atts);
    }
    let (stream_id, message_id) = match crate::gateway::begin_chat(&app, &conv, &body.provider_id, &body.model, &body.text, privacy, &atts, sink) {
        Ok(v) => v,
        Err(e) => return err(e),
    };
    let first = Event::default().event("conversation").json_data(json!({ "conversationId": conv, "streamId": stream_id, "messageId": message_id })).ok();
    let head = futures_util::stream::iter(first.into_iter().map(Ok::<_, Infallible>));
    let body = futures_util::stream::unfold(rx, |mut rx| async move {
        let e = rx.recv().await?;
        let ev = Event::default().json_data(&e).unwrap_or_else(|_| Event::default().data("{}"));
        Some((Ok::<_, Infallible>(ev), rx))
    });
    use futures_util::StreamExt;
    Sse::new(head.chain(body)).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))).into_response()
}

/// N206: a home-AI chat through the queue. The stream starts at once with `queue` events (place and
/// expected wait), then the usual `conversation` event and the answer. The device id comes from the
/// `X-Omnex-Device` header (per-device limits).
#[allow(clippy::too_many_arguments)]
fn home_chat(app: AppHandle, headers: &HeaderMap, conv: String, provider: String, model: String, text: String, privacy: Privacy, atts: Vec<String>) -> Response {
    let device = crate::home_queue::device_key(headers.get("x-omnex-device").and_then(|v| v.to_str().ok()));
    let ticket = match crate::home_queue::HOME.join(&device, now_ms()) {
        Ok(t) => t,
        Err(why) => return (StatusCode::TOO_MANY_REQUESTS, Json(json!({ "error": why }))).into_response(),
    };
    let (qrx, crx) = crate::home_queue::queued(ticket, move |sink| {
        crate::gateway::begin_chat(&app, &conv, &provider, &model, &text, privacy, &atts, sink)
            .map(|(stream_id, message_id)| json!({ "conversationId": conv, "streamId": stream_id, "messageId": message_id }))
            .map_err(|e| e.to_string())
    });
    let head = futures_util::stream::unfold(qrx, |mut rx| async move {
        let v = rx.recv().await?;
        let ev = if v["event"] == "conversation" { Event::default().event("conversation").json_data(&v["data"]) } else { Event::default().json_data(&v) };
        Some((Ok::<_, Infallible>(ev.unwrap_or_else(|_| Event::default().data("{}"))), rx))
    });
    let body = futures_util::stream::unfold(crx, |mut rx| async move {
        let e = rx.recv().await?;
        let ev = Event::default().json_data(&e).unwrap_or_else(|_| Event::default().data("{}"));
        Some((Ok::<_, Infallible>(ev), rx))
    });
    use futures_util::StreamExt;
    Sse::new(head.chain(body)).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))).into_response()
}

/// N206: the home AI's queue and limits, for devices.
async fn home(State(link): State<Link>) -> Json<Value> {
    let db = link.app.state::<Db>();
    Json(json!({ "queue": crate::home_queue::HOME.view(), "wake": wake_for(&addresses()), "pc": db.device_id() }))
}

/// N206: the wake-on-LAN details for this PC's home-network address (checked at most every 10 minutes).
fn wake_for(addrs: &[Value]) -> Option<crate::home_queue::Wake> {
    static CACHE: Mutex<Option<(i64, String, Option<crate::home_queue::Wake>)>> = Mutex::new(None);
    let ip = addrs.iter().find(|a| a["kind"] == "wifi").and_then(|a| a["ip"].as_str())?.to_string();
    let now = now_ms();
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, cip, w)) = c.as_ref()
        && cip == &ip
        && now - at < 10 * 60_000
    {
        return w.clone();
    }
    let w = crate::home_queue::wake_info(&ip);
    *c = Some((now, ip, w.clone()));
    w
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CancelIn {
    stream_id: String,
}
async fn cancel(State(link): State<Link>, Json(b): Json<CancelIn>) -> Json<Value> {
    Json(json!({ "cancelled": link.app.state::<crate::gateway::Streams>().cancel(&b.stream_id) }))
}

// ---------------------------------------------------------------- start / stop

/// Starts or stops the server to match the settings, and republishes the
/// addresses + fingerprint the phone needs. Safe to call repeatedly.
async fn code_action(Json(action): Json<Value>) -> Response {
    match tauri::async_runtime::spawn_blocking(move || crate::code::dispatch(action, true)).await {
        Ok(Ok(v)) => Json(v).into_response(),
        Ok(Err(e)) => err(e),
        Err(e) => err(e),
    }
}

/// Phone voice update: pair with the 6-digit code the PC shows.
async fn pair(State(link): State<Link>, Json(body): Json<Value>) -> Response {
    match crate::phone_pair::pair_request(&link.app, &body, &link.fp) {
        Ok(v) => Json(v).into_response(),
        Err((code, msg)) => (StatusCode::from_u16(code).unwrap_or(StatusCode::UNAUTHORIZED), Json(json!({ "error": msg }))).into_response(),
    }
}

/// Phone voice update: "Hey Omnex" from the phone (phone_voice.rs).
async fn voice(State(link): State<Link>, Json(body): Json<Value>) -> Response {
    match crate::phone_voice::handle(&link.app, body).await {
        Ok(v) => Json(v).into_response(),
        Err(crate::phone_voice::Refused(code, msg)) => (StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_REQUEST), Json(json!({ "error": msg }))).into_response(),
    }
}

/// Phone voice update: home AI engines, graphics card mode and Learn from the phone (phone_extras.rs).
async fn pcx(State(link): State<Link>, Json(action): Json<Value>) -> Response {
    match crate::phone_extras::dispatch(&link.app, action).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(e),
    }
}

async fn chrome_action(Json(action): Json<Value>) -> Response {
    match crate::chrome::dispatch(action, true).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err(e),
    }
}

pub async fn sync_state(app: &AppHandle) -> AppResult<Value> {
    let db = app.state::<Db>();
    let want = enabled(&db);
    let p = port(&db);
    let running = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|(_, port)| *port);
    if (!want || running.is_some_and(|r| r != p))
        && let Some((h, _)) = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take()
    {
        h.graceful_shutdown(Some(Duration::from_secs(2)));
    }
    if !want {
        return Ok(json!({ "running": false }));
    }
    let (cert, key, fp) = certificate(app)?;
    if RUNNING.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let config = axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
            .await
            .map_err(|e| AppError::Invalid(format!("Link TLS setup failed: {e}")))?;
        let link = Link { app: app.clone(), tokens: Arc::new(Mutex::new(HashMap::new())), fp: fp.clone() };
        let router = Router::new()
            .route("/v1/hello", get(hello))
            .route("/v1/status", get(status))
            .route("/v1/stats", get(stats))
            .route("/v1/models", get(models))
            .route("/v1/conversations", get(conversations))
            .route("/v1/conversations/{id}/messages", get(messages))
            .route("/v1/tasks", get(tasks))
            .route("/v1/control", post(control))
            .route("/v1/chat", post(chat))
            .route("/v1/chat/cancel", post(cancel))
            // N206: the home AI's queue for devices.
            .route("/v1/home", get(home))
            // 5.10 (N150, N151): Code sessions from the phone and from other PCs.
            .route("/v1/code", post(code_action))
            // 5.11: browser tasks from the phone (list, start, approve, stop).
            .route("/v1/chrome", post(chrome_action))
            // Phone voice update: pairing without the sync server, and voice commands.
            .route("/v1/pair", post(pair))
            .route("/v1/pcx", post(pcx))
            .route("/v1/voice", post(voice).layer(DefaultBodyLimit::max(crate::phone_voice::MAX_BODY)))
            // 5.12: photos from the phone are larger than axum's 2 MB default.
            .layer(DefaultBodyLimit::max(BODY_LIMIT))
            .layer(middleware::from_fn_with_state(link.clone(), guard))
            .with_state(link);
        let handle = axum_server::Handle::new();
        let addr = SocketAddr::from(([0, 0, 0, 0], p));
        // Fail fast with a clear message if the port is taken.
        std::net::TcpListener::bind(addr).map_err(|e| AppError::Invalid(format!("Port {p} is in use ({e}). Pick another in Server → Phone & PCs.")))?;
        let h2 = handle.clone();
        tauri::async_runtime::spawn(async move {
            let _ = axum_server::bind_rustls(addr, config).handle(h2).serve(router.into_make_service_with_connect_info::<SocketAddr>()).await;
        });
        *RUNNING.lock().unwrap_or_else(|e| e.into_inner()) = Some((handle, p));
        let _ = db.audit("mobile.link.start", &p.to_string());
    }
    let addrs = addresses();
    let info = json!({
        "device": db.device_id(),
        "name": crate::mobile::device_name(),
        "port": p,
        "fingerprint": fp,
        // N206: lets the phone wake this PC from the same Wi-Fi.
        "wake": wake_for(&addrs),
        "addresses": addrs,
        "updatedAt": now_ms(),
    });
    // Synced, so the phone learns where to connect and which certificate to trust.
    let text = info.to_string();
    if db.setting_get(HOST_INFO_SETTING).ok().flatten().and_then(|v| serde_json::from_str::<Value>(&v).ok()).map(|mut v| {
        v["updatedAt"] = json!(0);
        v
    }) != Some({
        let mut v = info.clone();
        v["updatedAt"] = json!(0);
        v
    }) {
        db.setting_set(HOST_INFO_SETTING, &text)?;
    }
    Ok(json!({ "running": true, "port": p, "fingerprint": info["fingerprint"], "addresses": info["addresses"] }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_private_networks_may_connect() {
        for ok in ["100.101.102.103", "100.64.0.1", "192.168.1.20", "10.0.0.5", "172.20.1.1", "127.0.0.1", "169.254.3.4", "::1", "fd7a:115c:a1e0::1", "fe80::1", "::ffff:192.168.1.2"] {
            assert!(allowed_peer(ok.parse().unwrap()), "{ok}");
        }
        for bad in ["8.8.8.8", "100.128.0.1", "100.63.255.255", "172.32.0.1", "2001:4860:4860::8888", "::ffff:8.8.8.8", "203.0.113.9"] {
            assert!(!allowed_peer(bad.parse().unwrap()), "{bad}");
        }
    }

    #[test]
    fn bearer_tokens_are_parsed_strictly() {
        let mut h = HeaderMap::new();
        assert!(bearer(&h).is_none());
        h.insert("authorization", "Basic abc".parse().unwrap());
        assert!(bearer(&h).is_none());
        h.insert("authorization", "Bearer   ".parse().unwrap());
        assert!(bearer(&h).is_none());
        h.insert("authorization", "Bearer eyJ.abc.def".parse().unwrap());
        assert_eq!(bearer(&h).as_deref(), Some("eyJ.abc.def"));
    }

    #[tokio::test]
    async fn serves_https_with_the_generated_certificate() {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let ck = rcgen::generate_simple_self_signed(vec!["omnex-pc".to_string()]).unwrap();
        let (cert, key) = (ck.cert.pem(), ck.key_pair.serialize_pem());
        let expected = fingerprint(ck.cert.der());
        let config = axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes()).await.unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let router: Router = Router::new().route("/v1/ping", get(|| async { "pong" }));
        let handle = axum_server::Handle::new();
        let h2 = handle.clone();
        tokio::spawn(async move { axum_server::from_tcp_rustls(listener, config).handle(h2).serve(router.into_make_service()).await });
        handle.listening().await;
        // The phone pins the fingerprint; here we only check TLS works end to end.
        let client = reqwest::Client::builder().danger_accept_invalid_certs(true).tls_info(true).build().unwrap();
        let res = client.get(format!("https://{addr}/v1/ping")).send().await.unwrap();
        let info = res.extensions().get::<reqwest::tls::TlsInfo>().and_then(|t| t.peer_certificate().map(fingerprint));
        assert_eq!(res.text().await.unwrap(), "pong");
        assert_eq!(info.as_deref(), Some(expected.as_str()), "served certificate matches the published fingerprint");
        handle.shutdown();
    }

    /// 5.12 (MOB-03): a chat with several phone photos is far over axum's 2 MB default.
    #[tokio::test]
    async fn photo_sized_bodies_fit_under_the_link_limit() {
        // 4 photos of 6 MB, base64, plus text (checked when compiling).
        const _: () = assert!(BODY_LIMIT >= 4 * 6 * 1024 * 1024 * 4 / 3 + 64 * 1024);
        async fn serve(router: Router) -> (SocketAddr, axum_server::Handle) {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let handle = axum_server::Handle::new();
            let h2 = handle.clone();
            tokio::spawn(async move { axum_server::from_tcp(listener).handle(h2).serve(router.into_make_service()).await });
            handle.listening().await;
            (addr, handle)
        }
        let echo = |limit: Option<usize>| {
            let r = Router::new().route("/v1/chat", post(|Json(v): Json<Value>| async move { v["images"][0]["data"].as_str().map(str::len).unwrap_or(0).to_string() }));
            match limit {
                Some(l) => r.layer(DefaultBodyLimit::max(l)),
                None => r,
            }
        };
        // About 8 MB of base64, like two or three camera photos.
        let body = json!({ "text": "what is this?", "images": [{ "name": "a.jpg", "data": "A".repeat(8 * 1024 * 1024) }] });
        let client = reqwest::Client::new();
        let (plain, h1) = serve(echo(None)).await;
        // axum's default refuses it: a 413, or the connection closes before the upload ends.
        if let Ok(res) = client.post(format!("http://{plain}/v1/chat")).json(&body).send().await {
            assert_eq!(res.status(), reqwest::StatusCode::PAYLOAD_TOO_LARGE);
        }
        let (limited, h2) = serve(echo(Some(BODY_LIMIT))).await;
        let res = client.post(format!("http://{limited}/v1/chat")).json(&body).send().await.unwrap();
        assert_eq!(res.status(), reqwest::StatusCode::OK);
        assert_eq!(res.text().await.unwrap(), (8 * 1024 * 1024).to_string());
        h1.shutdown();
        h2.shutdown();
    }

    /// 5.12 (MOB-23): the phone learns why its token was refused.
    #[test]
    fn refused_tokens_say_why() {
        assert!(verdict(Some(200), true).is_ok());
        assert_eq!(verdict(Some(200), false).unwrap_err().1, "This phone is signed in to a different Omnex account.");
        let (code, why) = verdict(Some(401), false).unwrap_err();
        assert_eq!(code, StatusCode::UNAUTHORIZED);
        assert!(why.contains("expired"));
        assert_eq!(verdict(None, false).unwrap_err().0, StatusCode::SERVICE_UNAVAILABLE, "an unreachable sync server isn't a wrong account");
        assert_eq!(verdict(Some(502), false).unwrap_err().0, StatusCode::SERVICE_UNAVAILABLE);
    }

    /// Phone voice update: pairing needs no sign-in, paired tokens skip the sync server, and only
    /// private networks get in at all.
    #[test]
    fn paired_phones_and_pairing_are_admitted_only_from_private_networks() {
        let paired = |t: &str| t == "paired-token";
        assert_eq!(admit("/v1/pair", true, None, paired), Admit::Pass, "pairing needs no token");
        assert_eq!(admit("/v1/pair", false, None, paired).unwrap_refuse(), StatusCode::FORBIDDEN, "but only from a private network");
        assert_eq!(admit("/v1/voice", true, Some("paired-token".into()), paired), Admit::Pass);
        assert_eq!(admit("/v1/voice", false, Some("paired-token".into()), paired).unwrap_refuse(), StatusCode::FORBIDDEN);
        assert_eq!(admit("/v1/voice", true, None, paired).unwrap_refuse(), StatusCode::UNAUTHORIZED);
        assert_eq!(admit("/v1/voice", true, Some("revoked".into()), paired), Admit::CheckAccount("revoked".into()), "an unknown token goes to the account check");
        // A real paired list: removing the phone stops its token at once.
        let db = Db::open_in_memory().unwrap();
        let mut slot = Some(crate::phone_pair::Code { code: "222222".into(), expires: i64::MAX, tries: 0 });
        let crate::phone_pair::Redeem::Ok { token, phone } = crate::phone_pair::redeem(&mut slot, "222222", "P", 1) else { panic!() };
        db.setting_set(crate::phone_pair::PAIRS_SETTING, &serde_json::to_string(&vec![phone]).unwrap()).unwrap();
        assert_eq!(admit("/v1/voice", true, Some(token.clone()), |t| crate::phone_pair::check_token(&db, t)), Admit::Pass);
        db.setting_set(crate::phone_pair::PAIRS_SETTING, "[]").unwrap();
        assert!(matches!(admit("/v1/voice", true, Some(token), |t| crate::phone_pair::check_token(&db, t)), Admit::CheckAccount(_)));
    }

    impl Admit {
        fn unwrap_refuse(self) -> StatusCode {
            match self {
                Admit::Refuse(c, _) => c,
                other => panic!("expected a refusal, got {other:?}"),
            }
        }
    }

    #[test]
    fn certificate_fingerprints_are_sha256_hex_pairs() {
        let ck = rcgen::generate_simple_self_signed(vec!["omnex-pc".to_string()]).unwrap();
        let fp = fingerprint(ck.cert.der());
        assert_eq!(fp.len(), 32 * 3 - 1);
        assert_eq!(pem_der(&ck.cert.pem()).map(|d| fingerprint(&d)), Some(fp));
    }
}
