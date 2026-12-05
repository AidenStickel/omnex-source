//! 5.11: the link between Omnex and the browser extension.
//!
//! One WebSocket server on 127.0.0.1:47319 (never other addresses) with three doors:
//! - `/host`: the native messaging relay (`omnex.exe --chrome-host`, started by the browser). It proves
//!   itself with the host token Omnex writes to the bridge file (readable only by this Windows user).
//! - `/ext`: the extension itself in WebSocket mode. The Origin must be the pinned extension, and it pairs
//!   once with a 6-digit code shown in Omnex (5 minutes), then uses a long token (Omnex keeps its SHA-256).
//! - `/mcp`: the stdio MCP relay for Code sessions (`omnex.exe --chrome-mcp`), with the host token.
//!
//! The JSON protocol is the same on every door (see the design doc).

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

use super::{invalid, now_ms, with, EXT_ID};
use crate::error::AppResult;

pub const PORT: u16 = 47319;
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Copy, PartialEq, Debug)]
enum Role {
    Ext,
    Mcp,
}

struct Conn {
    id: u64,
    role: Role,
    tx: mpsc::UnboundedSender<String>,
    browser: String,
    mode: String,
    version: String,
    since: i64,
}

static CONNS: Mutex<Vec<Conn>> = Mutex::new(Vec::new());
type Waiter = oneshot::Sender<Result<Value, String>>;
static PENDING: Mutex<Option<HashMap<String, Waiter>>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);
/// The pairing code, when it expires, and wrong guesses so far.
static PAIR: Mutex<Option<(String, i64, u32)>> = Mutex::new(None);
static HOST_TOKEN: OnceLock<String> = OnceLock::new();
static RUNNING: Mutex<Option<String>> = Mutex::new(None);

/// 5.12 (BRW-20): wrong guesses before a pairing code stops working, and how long a paired token lasts.
const PAIR_TRIES: u32 = 5;
pub const PAIR_DAYS: i64 = 90;
/// 5.12 (BRW-36): sync batches and big pages can exceed tungstenite's 16 MiB frame default.
const MAX_MSG: usize = 128 * 1024 * 1024;
/// Sent to a connection's writer to close the socket (Unpair all).
const CLOSE: &str = "\u{0}close";

/// 5.12 (BRW-11): which browser connection a task or a panel request belongs to.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Route {
    pub conn: u64,
    pub browser: String,
}

fn ws_config() -> tokio_tungstenite::tungstenite::protocol::WebSocketConfig {
    tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default().max_message_size(Some(MAX_MSG)).max_frame_size(Some(MAX_MSG))
}

fn sha(s: &str) -> String {
    hex(&Sha256::digest(s.as_bytes()))
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn random_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Where the relays find the port and host token: a per-user folder, the same for every copy of Omnex
/// (the newest running copy wins).
pub fn bridge_file() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"))
    } else {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config"))
    }?;
    Some(base.join("Omnex").join("chrome-bridge.json"))
}

/// A new pairing code for WebSocket mode, valid for five minutes.
pub fn new_pair_code() -> String {
    let n = u32::from_le_bytes(uuid::Uuid::new_v4().as_bytes()[..4].try_into().unwrap_or([0; 4])) % 1_000_000;
    let code = format!("{n:06}");
    *PAIR.lock().unwrap_or_else(|e| e.into_inner()) = Some((code.clone(), now_ms() + 5 * 60_000, 0));
    code
}

/// 5.12 (BRW-20): a code works once, and five wrong guesses (from anyone) end it.
fn take_pair(code: &str) -> bool {
    let mut g = PAIR.lock().unwrap_or_else(|e| e.into_inner());
    let Some((c, exp, tries)) = g.as_mut() else { return false };
    if now_ms() >= *exp {
        *g = None;
        return false;
    }
    if c == code.trim() {
        *g = None;
        return true;
    }
    *tries += 1;
    if *tries >= PAIR_TRIES {
        *g = None;
    }
    false
}

/// True when the token was paired and hasn't expired.
fn token_ok(t: &str) -> bool {
    if t.is_empty() {
        return false;
    }
    let h = sha(t);
    let now = now_ms();
    super::read(|s| s.pairs.iter().any(|p| p.hash == h && now - p.created < PAIR_DAYS * 86_400_000))
}

/// Closes every WebSocket-mode browser link (after Unpair all).
pub fn drop_ws() {
    for c in CONNS.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|c| c.role == Role::Ext && c.mode == "ws") {
        let _ = c.tx.send(CLOSE.to_string());
    }
}

/// Connected browsers (for the window and the phone).
pub fn browsers() -> Vec<Value> {
    CONNS.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|c| c.role == Role::Ext).map(|c| json!({"browser": c.browser, "mode": c.mode, "version": c.version, "since": c.since})).collect()
}

/// The connection for a route: the same one if it's still there, else the newest from the same browser
/// (a restarted service worker reconnects with a new id but the same tabs), else the newest.
fn pick(route: Option<&Route>) -> Option<(mpsc::UnboundedSender<String>, Route)> {
    let g = CONNS.lock().unwrap_or_else(|e| e.into_inner());
    let ext = || g.iter().filter(|c| c.role == Role::Ext);
    let c = route
        .and_then(|r| ext().find(|c| c.id == r.conn).or_else(|| ext().filter(|c| c.browser == r.browser).max_by_key(|c| c.since)))
        .or_else(|| ext().max_by_key(|c| c.since))?;
    Some((c.tx.clone(), Route { conn: c.id, browser: c.browser.clone() }))
}

pub fn connected() -> bool {
    CONNS.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|c| c.role == Role::Ext)
}

/// Last error starting the server (port in use), for Settings.
pub fn server_error() -> Option<String> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Sends an event to every connected extension.
pub fn event(method: &str, params: Value) {
    let msg = json!({"type": "event", "method": method, "params": params}).to_string();
    for c in CONNS.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|c| c.role == Role::Ext) {
        let _ = c.tx.send(msg.clone());
    }
}

/// Asks the newest connected extension to do something and waits for the answer.
pub async fn call(method: &str, params: Value, timeout_s: u64) -> AppResult<Value> {
    call_on(None, method, params, timeout_s).await.map(|(v, _)| v)
}

/// 5.12 (BRW-11): asks the browser a task or request belongs to (see `pick`), and says which one answered.
pub async fn call_on(route: Option<&Route>, method: &str, params: Value, timeout_s: u64) -> AppResult<(Value, Route)> {
    let (tx, used) = pick(route).ok_or_else(|| invalid("The Omnex extension isn't connected. Open Chrome (or Edge) with the Omnex extension, or set it up in Omnex → Browser → Setup."))?;
    call_tx(tx, method, params, timeout_s).await.map(|v| (v, used))
}

async fn call_tx(tx: mpsc::UnboundedSender<String>, method: &str, params: Value, timeout_s: u64) -> AppResult<Value> {
    let id = super::new_id();
    let (wtx, wrx) = oneshot::channel();
    PENDING.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(id.clone(), wtx);
    let _ = tx.send(json!({"id": id, "type": "req", "method": method, "params": params}).to_string());
    let out = tokio::time::timeout(Duration::from_secs(timeout_s), wrx).await;
    if let Some(m) = PENDING.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        m.remove(&id);
    }
    match out {
        Ok(Ok(Ok(v))) => Ok(v),
        Ok(Ok(Err(e))) => Err(invalid(e)),
        Ok(Err(_)) => Err(invalid("The browser disconnected.")),
        Err(_) => Err(invalid(format!("The browser didn't answer {method} in {timeout_s} s."))),
    }
}

/// Starts the server once (Omnex start).
pub fn start() {
    let token = HOST_TOKEN.get_or_init(random_token).clone();
    tauri::async_runtime::spawn(async move {
        // 5.12 (BRW-35): after a restart the old copy may still hold the port for a moment; keep trying.
        let listener = loop {
            match tokio::net::TcpListener::bind(("127.0.0.1", PORT)).await {
                Ok(l) => {
                    *RUNNING.lock().unwrap_or_else(|x| x.into_inner()) = None;
                    break l;
                }
                Err(e) => {
                    *RUNNING.lock().unwrap_or_else(|x| x.into_inner()) = Some(format!("Port {PORT} is in use ({e}). Close the other copy of Omnex; this one keeps trying."));
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            }
        };
        if let Some(f) = bridge_file() {
            let _ = std::fs::create_dir_all(f.parent().unwrap_or(&f));
            let _ = std::fs::write(&f, json!({"port": PORT, "token": token, "pid": std::process::id(), "version": VERSION}).to_string());
        }
        loop {
            let Ok((stream, peer)) = listener.accept().await else { continue };
            if !peer.ip().is_loopback() {
                continue;
            }
            tauri::async_runtime::spawn(serve(stream));
        }
    });
}

#[allow(clippy::result_large_err)]
async fn serve(stream: tokio::net::TcpStream) {
    let mut path = String::new();
    let mut origin = String::new();
    let ws = tokio_tungstenite::accept_hdr_async_with_config(
        stream,
        |req: &tokio_tungstenite::tungstenite::handshake::server::Request, resp| {
            path = req.uri().path().to_string();
            origin = req.headers().get("origin").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            Ok(resp)
        },
        Some(ws_config()),
    )
    .await;
    let Ok(ws) = ws else { return };
    let door = path.clone();
    // A web page can open a WebSocket to localhost too; only the extension's own origin may use /ext,
    // and the relays never send an Origin header.
    let ok_origin = match door.as_str() {
        "/ext" => origin.trim_end_matches('/') == format!("chrome-extension://{EXT_ID}"),
        "/host" | "/mcp" => origin.is_empty(),
        _ => false,
    };
    if !ok_origin {
        return;
    }
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    tauri::async_runtime::spawn(async move {
        while let Some(m) = rx.recv().await {
            if m == CLOSE {
                break;
            }
            if sink.send(Message::Text(m.into())).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });
    // First message: authentication.
    let first = match tokio::time::timeout(Duration::from_secs(15), stream.next()).await {
        Ok(Some(Ok(Message::Text(t)))) => serde_json::from_str::<Value>(&t).unwrap_or(Value::Null),
        _ => return,
    };
    let host_token = HOST_TOKEN.get().cloned().unwrap_or_default();
    let reply = |id: &Value, ok: bool, v: Value| if ok { json!({"id": id, "type": "res", "ok": true, "result": v}) } else { json!({"id": id, "type": "res", "ok": false, "error": v}) }.to_string();
    let role = match door.as_str() {
        "/host" | "/mcp" => {
            if first.get("type").and_then(|x| x.as_str()) != Some("auth") || first.get("token").and_then(|x| x.as_str()) != Some(host_token.as_str()) || host_token.is_empty() {
                return;
            }
            if door == "/host" { Role::Ext } else { Role::Mcp }
        }
        _ => {
            let id = first.get("id").cloned().unwrap_or(Value::Null);
            let method = first.get("method").and_then(|x| x.as_str()).unwrap_or("");
            let p = first.get("params").cloned().unwrap_or(Value::Null);
            match method {
                "pair" => {
                    if !take_pair(p.get("code").and_then(|x| x.as_str()).unwrap_or("")) {
                        // A pause per wrong guess, on top of the five-guess limit.
                        tokio::time::sleep(Duration::from_secs(1)).await;
                        let _ = tx.send(reply(&id, false, json!("That code is wrong or expired. Get a new one in Omnex → Browser → Setup.")));
                        return;
                    }
                    let token = random_token();
                    with(|s| s.pairs.push(super::Pair { hash: sha(&token), created: now_ms() }));
                    let _ = tx.send(reply(&id, true, json!({"token": token})));
                }
                "auth" => {
                    let t = p.get("token").and_then(|x| x.as_str()).unwrap_or("");
                    if !token_ok(t) {
                        let _ = tx.send(reply(&id, false, json!("Pair again: Omnex doesn't know this extension.")));
                        return;
                    }
                    let _ = tx.send(reply(&id, true, json!({"ok": true})));
                }
                _ => return,
            }
            Role::Ext
        }
    };
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let mode = if door == "/ext" { "ws" } else { "native" };
    CONNS.lock().unwrap_or_else(|e| e.into_inner()).push(Conn { id, role, tx: tx.clone(), browser: "Browser".into(), mode: mode.into(), version: String::new(), since: now_ms() });
    if role == Role::Ext {
        super::changed("browsers", json!(browsers()));
    }
    let mut parts: HashMap<String, String> = HashMap::new();
    while let Some(Ok(msg)) = stream.next().await {
        let Message::Text(t) = msg else { continue };
        let Ok(mut v) = serde_json::from_str::<Value>(&t) else { continue };
        // Large messages may arrive in parts.
        if v.get("type").and_then(|x| x.as_str()) == Some("part") {
            let pid = v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
            parts.entry(pid.clone()).or_default().push_str(v.get("data").and_then(|x| x.as_str()).unwrap_or(""));
            if v.get("last").and_then(|x| x.as_bool()) != Some(true) {
                continue;
            }
            let Some(whole) = parts.remove(&pid) else { continue };
            let Ok(w) = serde_json::from_str::<Value>(&whole) else { continue };
            v = w;
        }
        match v.get("type").and_then(|x| x.as_str()) {
            Some("res") => {
                let rid = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
                if let Some(w) = PENDING.lock().unwrap_or_else(|e| e.into_inner()).as_mut().and_then(|m| m.remove(rid)) {
                    let r = if v.get("ok").and_then(|x| x.as_bool()) == Some(true) { Ok(v.get("result").cloned().unwrap_or(Value::Null)) } else { Err(v.get("error").and_then(|x| x.as_str()).unwrap_or("The browser said no.").to_string()) };
                    let _ = w.send(r);
                }
            }
            Some("req") => {
                let rid = v.get("id").cloned().unwrap_or(Value::Null);
                let method = v.get("method").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let params = v.get("params").cloned().unwrap_or(Value::Null);
                if method == "hello" {
                    let browser: String = params.get("browser").and_then(|x| x.as_str()).unwrap_or("Browser").chars().take(40).collect();
                    let mut g = CONNS.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(c) = g.iter_mut().find(|c| c.id == id) {
                        c.browser = browser.clone();
                        c.version = params.get("version").and_then(|x| x.as_str()).unwrap_or("").chars().take(20).collect();
                        // Only a native relay may call itself native: the /ext door is always WebSocket.
                        if door != "/ext"
                            && let Some(m) = params.get("mode").and_then(|x| x.as_str())
                        {
                            c.mode = if m == "ws" { "ws".into() } else { "native".into() };
                        }
                    }
                    drop(g);
                    if role == Role::Ext && super::read(|s| s.last_browser != browser) {
                        with(|s| s.last_browser = browser.clone());
                    }
                    let st = super::install::status();
                    let ext_version = st.get("shipped").and_then(|x| x.as_str()).map(str::to_string);
                    let _ = tx.send(reply(&rid, true, json!({"omnex": VERSION, "settings": super::ext_settings(), "extVersion": ext_version, "extBuild": st.get("build")})));
                    super::changed("browsers", json!(browsers()));
                    continue;
                }
                let tx2 = tx.clone();
                let from = Route { conn: id, browser: CONNS.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).map(|c| c.browser.clone()).unwrap_or_default() };
                tauri::async_runtime::spawn(async move {
                    let out = match role {
                        Role::Ext => super::assist::handle(&method, params, Some(from)).await,
                        Role::Mcp => super::engine::mcp_call(&method, params).await,
                    };
                    let _ = tx2.send(match out {
                        Ok(v) => json!({"id": rid, "type": "res", "ok": true, "result": v}).to_string(),
                        Err(e) => json!({"id": rid, "type": "res", "ok": false, "error": e.to_string()}).to_string(),
                    });
                });
            }
            // 5.12 (BRW-30): a task's tab was closed in the browser.
            Some("event") if role == Role::Ext && v.get("method").and_then(|x| x.as_str()) == Some("tabs.closed") => {
                if let Some(tab) = v.pointer("/params/tabId").and_then(|x| x.as_i64()) {
                    super::engine::tab_closed(tab);
                }
            }
            _ => {}
        }
    }
    CONNS.lock().unwrap_or_else(|e| e.into_inner()).retain(|c| c.id != id);
    if role == Role::Ext {
        super::changed("browsers", json!(browsers()));
    }
}

// ---------- relays (separate processes started by the browser or by Claude Code / Codex) ----------

fn read_bridge() -> Option<(u16, String)> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(bridge_file()?).ok()?).ok()?;
    Some((v.get("port")?.as_u64()? as u16, v.get("token")?.as_str()?.to_string()))
}

/// Native messaging frame: 4-byte native-endian length, then UTF-8 JSON.
pub fn read_frame(r: &mut impl Read) -> Option<String> {
    let mut len = [0u8; 4];
    r.read_exact(&mut len).ok()?;
    let n = u32::from_ne_bytes(len) as usize;
    if n > 64 * 1024 * 1024 {
        return None;
    }
    let mut buf = vec![0u8; n];
    r.read_exact(&mut buf).ok()?;
    String::from_utf8(buf).ok()
}

/// Writes one or more frames; messages over the browser's 1 MB limit are split into "part" frames.
pub fn write_frames(w: &mut impl Write, msg: &str) -> std::io::Result<()> {
    const MAX: usize = 900_000;
    let mut frames = vec![];
    if msg.len() <= MAX {
        frames.push(msg.to_string());
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        let mut rest = msg;
        let mut seq = 0;
        while !rest.is_empty() {
            let mut cut = rest.len().min(MAX / 2);
            while !rest.is_char_boundary(cut) {
                cut -= 1;
            }
            let (a, b) = rest.split_at(cut);
            frames.push(json!({"type": "part", "id": id, "seq": seq, "last": b.is_empty(), "data": a}).to_string());
            rest = b;
            seq += 1;
        }
    }
    for f in frames {
        w.write_all(&(f.len() as u32).to_ne_bytes())?;
        w.write_all(f.as_bytes())?;
    }
    w.flush()
}

/// `omnex.exe --chrome-host`: started by the browser; passes frames between the extension and Omnex.
pub fn run_native_host() -> i32 {
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return 1 };
    let (out_tx, out_rx) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        let mut out = std::io::stdout().lock();
        while let Ok(m) = out_rx.recv() {
            if write_frames(&mut out, &m).is_err() {
                break;
            }
        }
    });
    let offline = |why: &str| json!({"type": "event", "method": "omnex.offline", "params": {"message": why}}).to_string();
    rt.block_on(async move {
        let Some((port, token)) = read_bridge() else {
            let _ = out_tx.send(offline("Open Omnex on this computer."));
            tokio::time::sleep(Duration::from_millis(300)).await;
            return 0;
        };
        let Ok((ws, _)) = tokio_tungstenite::connect_async_with_config(format!("ws://127.0.0.1:{port}/host"), Some(ws_config()), false).await else {
            let _ = out_tx.send(offline("Open Omnex on this computer."));
            tokio::time::sleep(Duration::from_millis(300)).await;
            return 0;
        };
        let (mut sink, mut stream) = ws.split();
        if sink.send(Message::Text(json!({"type": "auth", "token": token}).to_string().into())).await.is_err() {
            return 1;
        }
        let (in_tx, mut in_rx) = mpsc::unbounded_channel::<String>();
        std::thread::spawn(move || {
            let mut stdin = std::io::stdin().lock();
            while let Some(f) = read_frame(&mut stdin) {
                if in_tx.send(f).is_err() {
                    break;
                }
            }
        });
        loop {
            tokio::select! {
                m = in_rx.recv() => match m {
                    Some(m) => if sink.send(Message::Text(m.into())).await.is_err() { break },
                    None => break, // the browser closed the port
                },
                m = stream.next() => match m {
                    Some(Ok(Message::Text(t))) => { let _ = out_tx.send(t.to_string()); }
                    Some(Ok(_)) => {}
                    _ => { let _ = out_tx.send(offline("Omnex closed.")); tokio::time::sleep(Duration::from_millis(300)).await; break }
                },
            }
        }
        0
    })
}

/// The browser tools Code sessions get.
pub fn mcp_tools() -> Value {
    let tab = json!({"type": "integer", "description": "Tab id from chrome_tabs or chrome_open"});
    json!([
        {"name": "chrome_tabs", "description": "List the open browser tabs (id, address, title).", "inputSchema": {"type": "object", "properties": {}}},
        {"name": "chrome_open", "description": "Open an address in a new tab in the Omnex tab group. Returns the tab id.", "inputSchema": {"type": "object", "properties": {"url": {"type": "string"}}, "required": ["url"]}},
        {"name": "chrome_navigate", "description": "Go to an address in a tab and wait for it to load.", "inputSchema": {"type": "object", "properties": {"tabId": tab, "url": {"type": "string"}}, "required": ["tabId", "url"]}},
        {"name": "chrome_read", "description": "Read a tab: address, title, visible text and numbered interactive elements.", "inputSchema": {"type": "object", "properties": {"tabId": tab}, "required": ["tabId"]}},
        {"name": "chrome_act", "description": "Act on an element number from chrome_read: click, type, select, enter, scroll (text up/down), key, hover, check. Never types into password or card fields.", "inputSchema": {"type": "object", "properties": {"tabId": tab, "op": {"type": "string", "enum": ["click", "type", "select", "enter", "scroll", "key", "hover", "check"]}, "id": {"type": "integer"}, "text": {"type": "string"}, "key": {"type": "string"}}, "required": ["tabId", "op"]}},
        {"name": "chrome_screenshot", "description": "A screenshot of the tab (JPEG).", "inputSchema": {"type": "object", "properties": {"tabId": tab}, "required": ["tabId"]}},
        {"name": "chrome_console", "description": "Console messages the tab logged since the extension started watching it.", "inputSchema": {"type": "object", "properties": {"tabId": tab}, "required": ["tabId"]}},
        {"name": "chrome_network", "description": "Network requests the tab made (method, address, status).", "inputSchema": {"type": "object", "properties": {"tabId": tab}, "required": ["tabId"]}},
        {"name": "chrome_eval", "description": "Run JavaScript in the tab and return the result (for checking your own app).", "inputSchema": {"type": "object", "properties": {"tabId": tab, "code": {"type": "string"}}, "required": ["tabId", "code"]}}
    ])
}

enum McpOutcome {
    Answer(Result<Value, String>),
    /// The socket is gone (a send failed or it closed before answering).
    Dead,
    Timeout,
}

type McpWs = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn mcp_round_trip(s: &mut McpWs, rid: &str, tool: &str, args: &Value) -> McpOutcome {
    if s.send(Message::Text(json!({"id": rid, "type": "req", "method": "mcp.call", "params": {"tool": tool, "args": args}}).to_string().into())).await.is_err() {
        return McpOutcome::Dead;
    }
    let until = tokio::time::Instant::now() + Duration::from_secs(120);
    loop {
        match tokio::time::timeout_at(until, s.next()).await {
            Err(_) => return McpOutcome::Timeout,
            Ok(None) | Ok(Some(Err(_))) => return McpOutcome::Dead,
            Ok(Some(Ok(Message::Close(_)))) => return McpOutcome::Dead,
            Ok(Some(Ok(Message::Text(t)))) => {
                let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
                if v.get("id").and_then(|x| x.as_str()) == Some(rid) {
                    return McpOutcome::Answer(if v.get("ok").and_then(|x| x.as_bool()) == Some(true) { Ok(v.get("result").cloned().unwrap_or(Value::Null)) } else { Err(v.get("error").and_then(|x| x.as_str()).unwrap_or("Failed.").to_string()) });
                }
            }
            Ok(Some(Ok(_))) => {}
        }
    }
}

/// `omnex.exe --chrome-mcp`: a stdio MCP server for Claude Code and Codex that forwards to Omnex.
pub fn run_mcp() -> i32 {
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return 1 };
    let (in_tx, mut in_rx) = mpsc::unbounded_channel::<String>();
    std::thread::spawn(move || {
        let stdin = std::io::stdin();
        let mut line = String::new();
        loop {
            line.clear();
            match stdin.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    if in_tx.send(line.trim().to_string()).is_err() {
                        break;
                    }
                }
            }
        }
    });
    let say = |v: Value| {
        let mut out = std::io::stdout().lock();
        let _ = writeln!(out, "{v}");
        let _ = out.flush();
    };
    rt.block_on(async move {
        let mut ws: Option<McpWs> = None;
        while let Some(line) = in_rx.recv().await {
            let Ok(req) = serde_json::from_str::<Value>(&line) else { continue };
            let id = req.get("id").cloned();
            let method = req.get("method").and_then(|x| x.as_str()).unwrap_or("");
            let Some(id) = id else { continue }; // notifications need no answer
            match method {
                "initialize" => {
                    let pv = req.pointer("/params/protocolVersion").and_then(|x| x.as_str()).unwrap_or("2025-06-18");
                    say(json!({"jsonrpc": "2.0", "id": id, "result": {"protocolVersion": pv, "capabilities": {"tools": {}}, "serverInfo": {"name": "omnex-chrome", "version": VERSION}, "instructions": "Browser tools from Omnex: the owner's own browser through the Omnex extension. Open your app with chrome_open, read it with chrome_read, act with chrome_act, and check chrome_console and chrome_network."}}));
                }
                "ping" => say(json!({"jsonrpc": "2.0", "id": id, "result": {}})),
                "tools/list" => say(json!({"jsonrpc": "2.0", "id": id, "result": {"tools": mcp_tools()}})),
                "tools/call" => {
                    let tool = req.pointer("/params/name").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let args = req.pointer("/params/arguments").cloned().unwrap_or(json!({}));
                    // 5.12 (BRW-44): a socket from before an Omnex restart fails on first use; drop it and
                    // retry once on a fresh connection. A timeout says so instead of "closed".
                    let mut result = Err("Omnex isn't running on this computer.".to_string());
                    for attempt in 0..2 {
                        if ws.is_none()
                            && let Some((port, token)) = read_bridge()
                            && let Ok((mut s, _)) = tokio_tungstenite::connect_async_with_config(format!("ws://127.0.0.1:{port}/mcp"), Some(ws_config()), false).await
                            && s.send(Message::Text(json!({"type": "auth", "token": token}).to_string().into())).await.is_ok()
                        {
                            ws = Some(s);
                        }
                        let Some(s) = ws.as_mut() else { break };
                        let rid = uuid::Uuid::new_v4().to_string();
                        let outcome = mcp_round_trip(s, &rid, &tool, &args).await;
                        match outcome {
                            McpOutcome::Answer(r) => {
                                result = r;
                                break;
                            }
                            McpOutcome::Timeout => {
                                ws = None;
                                result = Err("Omnex didn't answer in 120 s.".into());
                                break;
                            }
                            McpOutcome::Dead => {
                                ws = None;
                                result = Err("Omnex closed the connection.".into());
                                if attempt == 1 {
                                    break;
                                }
                            }
                        }
                    }
                    let content = match &result {
                        Ok(v) => match v.get("jpeg").and_then(|x| x.as_str()) {
                            Some(b64) => json!([{"type": "image", "data": b64, "mimeType": "image/jpeg"}]),
                            None => json!([{"type": "text", "text": serde_json::to_string_pretty(v).unwrap_or_default()}]),
                        },
                        Err(e) => json!([{"type": "text", "text": e}]),
                    };
                    say(json!({"jsonrpc": "2.0", "id": id, "result": {"content": content, "isError": result.is_err()}}));
                }
                _ => say(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": "Method not found"}})),
            }
        }
        0
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_round_trip_and_split_large_messages() {
        let mut buf = vec![];
        write_frames(&mut buf, "{\"a\":1}").unwrap();
        assert_eq!(read_frame(&mut buf.as_slice()).as_deref(), Some("{\"a\":1}"));
        let big = format!("{{\"x\":\"{}é\"}}", "a".repeat(2_000_000));
        let mut buf = vec![];
        write_frames(&mut buf, &big).unwrap();
        let mut r = buf.as_slice();
        let mut joined = String::new();
        let mut n = 0;
        while let Some(f) = read_frame(&mut r) {
            assert!(f.len() < 1_000_000);
            let v: Value = serde_json::from_str(&f).unwrap();
            assert_eq!(v["type"], "part");
            joined.push_str(v["data"].as_str().unwrap());
            n += 1;
            if v["last"] == true {
                break;
            }
        }
        assert!(n >= 4);
        assert_eq!(joined, big);
    }

    #[test]
    fn pairing_codes_work_once() {
        let c = new_pair_code();
        assert_eq!(c.len(), 6);
        assert!(!take_pair("000000x"));
        assert!(take_pair(&c));
        assert!(!take_pair(&c));
        // Five wrong guesses end the code, even if the sixth is right.
        let c = new_pair_code();
        let wrong = if c == "000001" { "000002" } else { "000001" };
        for _ in 0..PAIR_TRIES {
            assert!(!take_pair(wrong));
        }
        assert!(!take_pair(&c));
    }

    #[test]
    fn every_mcp_tool_has_a_schema() {
        let t = mcp_tools();
        let names: Vec<&str> = t.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"chrome_read") && names.contains(&"chrome_act") && names.len() == 9);
        assert!(t.as_array().unwrap().iter().all(|x| x["inputSchema"]["type"] == "object"));
    }
}
