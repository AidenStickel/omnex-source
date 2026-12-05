//! 5.7 (N68 live telemetry and hooks, N80 instant Codex events).
//!
//! A small HTTP listener on 127.0.0.1 only, protected by a per-install secret:
//! - `POST /v1/metrics`, `POST /v1/logs`: OpenTelemetry (OTLP over HTTP, JSON) from Claude Code (and any
//!   CLI that can export OTLP). Tokens, cost, lines of code, commits, pull requests, edit decisions,
//!   active time, API requests and errors arrive the moment the CLI reports them.
//! - `POST /hooks/claude`: Claude Code hook events (session start and end, each tool call, notifications
//!   such as "needs your permission", stop). They drive the live agent status and the Inbox.
//! - `POST /hooks/codex`: Codex's `notify` program call when an agent turn completes.
//!
//! "Connect" writes the needed settings into Claude Code's settings.json (env + hooks, after a backup)
//! and Codex's config.toml (`notify`), for this computer's sign-in and every Omnex account profile.
//! "Disconnect" removes exactly what Omnex added. Nothing here ever reads or touches sign-in tokens.
use crate::{
    error::{AppError, AppResult},
    storage::{now_ms, Db},
};
use axum::{
    extract::State as AxState,
    http::{HeaderMap, StatusCode},
    routing::post,
    Json, Router,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter, Manager};

pub const DEFAULT_PORT: u16 = 47318;
const MARK: &str = "omnex-telemetry"; // tag on everything Omnex writes into CLI settings

#[derive(Clone)]
struct Ctx { secret: String, app: AppHandle }

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentState {
    pub session_id: String,
    pub ai: String,
    pub account: String,
    pub project: Option<String>,
    /// "working", "tool", "waiting", "idle", "finished"
    pub status: String,
    pub detail: Option<String>,
    pub started_at: i64,
    pub updated_at: i64,
    pub tool_calls: u64,
}

static AGENTS: LazyLock<Mutex<HashMap<String, AgentState>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static PORT: Mutex<Option<u16>> = Mutex::new(None);
/// Cumulative OTLP sums: last value per series, so only the growth is recorded.
static CUMULATIVE: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

// ---------- config: port and secret (app data folder, never synced) ----------

fn config_path(app: &AppHandle) -> Option<PathBuf> { crate::versions::data_dir(app.path()).ok().map(|d| d.join("telemetry.json")) }

fn load_or_create(app: &AppHandle) -> (u16, String) {
    let path = config_path(app);
    if let Some(v) = path.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str::<Value>(&t).ok())
        && let (Some(port), Some(secret)) = (v.get("port").and_then(Value::as_u64), v.get("secret").and_then(Value::as_str))
    {
        return (port as u16, secret.to_string());
    }
    let secret = uuid::Uuid::new_v4().simple().to_string();
    if let Some(p) = path { let _ = std::fs::write(p, json!({ "port": DEFAULT_PORT, "secret": secret }).to_string()); }
    (DEFAULT_PORT, secret)
}

// ---------- OTLP parsing (pure, tested) ----------

fn attr_value(v: &Value) -> Option<String> {
    let v = v.get("value")?;
    for k in ["stringValue", "intValue", "doubleValue", "boolValue"] {
        if let Some(x) = v.get(k) { return Some(x.as_str().map(str::to_string).unwrap_or_else(|| x.to_string())); }
    }
    None
}
fn attrs(list: Option<&Value>) -> HashMap<String, String> {
    list.and_then(Value::as_array).map(|a| a.iter().filter_map(|kv| Some((kv.get("key")?.as_str()?.to_string(), attr_value(kv)?))).collect()).unwrap_or_default()
}
fn num(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))) }
fn nanos_to_ms(v: Option<&Value>) -> Option<i64> { v.and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse::<i64>().ok()))).map(|n| n / 1_000_000) }

/// Which AI a resource belongs to, from its service.name.
pub fn ai_of(service: Option<&str>) -> String {
    match service.unwrap_or("").to_ascii_lowercase() {
        s if s.contains("claude") => "claude-cli".into(),
        s if s.contains("codex") => "codex-cli".into(),
        s if s.contains("gemini") => "gemini-cli".into(),
        s if s.is_empty() => "unknown".into(),
        s => s,
    }
}

/// Omnex's name for a telemetry metric and its attributes, e.g. claude_code.token.usage{type=input} → tokens.input.
pub fn metric_name(name: &str, a: &HashMap<String, String>) -> String {
    let t = a.get("type").map(String::as_str);
    let short = ["claude_code.", "codex.", "gemini_cli."].iter().find_map(|p| name.strip_prefix(p)).or_else(|| name.split_once('.').map(|x| x.1)).unwrap_or(name);
    match (short, t) {
        ("token.usage", Some(t)) => format!("otel.tokens.{}", match t { "cacheRead" => "cache_read", "cacheCreation" => "cache_write", x => x }),
        ("cost.usage", _) => "otel.cost_usd".into(),
        ("lines_of_code.count", Some("added")) => "work.lines_added".into(),
        ("lines_of_code.count", Some("removed")) => "work.lines_removed".into(),
        ("commit.count", _) => "work.commits".into(),
        ("pull_request.count", _) => "work.prs".into(),
        ("session.count", _) => "sessions".into(),
        ("active_time.total", _) => format!("active_s.{}", t.unwrap_or("all")),
        ("code_edit_tool.decision", _) => format!("edits.{}", a.get("decision").map(String::as_str).unwrap_or("unknown")),
        _ => format!("otel.{}", name.replace(['/', ' '], "_")),
    }
}

#[derive(Debug, PartialEq)]
pub struct OtelPoint { pub ai: String, pub metric: String, pub ts: i64, pub value: f64, pub series: String, pub cumulative: bool }

/// Data points from an OTLP JSON metrics export.
pub fn parse_metrics(body: &Value) -> Vec<OtelPoint> {
    let mut out = Vec::new();
    for rm in body.get("resourceMetrics").and_then(Value::as_array).into_iter().flatten() {
        let res = attrs(rm.pointer("/resource/attributes"));
        let ai = ai_of(res.get("service.name").map(String::as_str));
        for sm in rm.get("scopeMetrics").and_then(Value::as_array).into_iter().flatten() {
            for m in sm.get("metrics").and_then(Value::as_array).into_iter().flatten() {
                let Some(name) = m.get("name").and_then(Value::as_str) else { continue };
                let (data, cumulative) = if let Some(s) = m.get("sum") {
                    (s, s.get("aggregationTemporality").and_then(Value::as_i64) == Some(2))
                } else if let Some(g) = m.get("gauge") { (g, false) } else { continue };
                for dp in data.get("dataPoints").and_then(Value::as_array).into_iter().flatten() {
                    let Some(value) = num(dp, "asDouble").or_else(|| num(dp, "asInt")) else { continue };
                    let a = attrs(dp.get("attributes"));
                    let mut keys: Vec<_> = a.iter().map(|(k, v)| format!("{k}={v}")).collect();
                    keys.sort();
                    out.push(OtelPoint {
                        ai: ai.clone(),
                        metric: metric_name(name, &a),
                        ts: nanos_to_ms(dp.get("timeUnixNano")).unwrap_or_else(now_ms),
                        value,
                        series: format!("{ai}|{name}|{}|{}", keys.join(","), dp.get("startTimeUnixNano").map(|v| v.to_string()).unwrap_or_default()),
                        cumulative,
                    });
                }
            }
        }
    }
    out
}

#[derive(Debug, PartialEq)]
pub struct OtelEvent { pub ai: String, pub name: String, pub ts: i64, pub attrs: HashMap<String, String> }

/// Events (log records) from an OTLP JSON logs export, e.g. claude_code.api_request.
pub fn parse_logs(body: &Value) -> Vec<OtelEvent> {
    let mut out = Vec::new();
    for rl in body.get("resourceLogs").and_then(Value::as_array).into_iter().flatten() {
        let res = attrs(rl.pointer("/resource/attributes"));
        let ai = ai_of(res.get("service.name").map(String::as_str));
        for sl in rl.get("scopeLogs").and_then(Value::as_array).into_iter().flatten() {
            for r in sl.get("logRecords").and_then(Value::as_array).into_iter().flatten() {
                let a = attrs(r.get("attributes"));
                let name = a.get("event.name").cloned().or_else(|| r.pointer("/body/stringValue").and_then(Value::as_str).map(str::to_string)).unwrap_or_else(|| "event".into());
                out.push(OtelEvent { ai: ai.clone(), name, ts: nanos_to_ms(r.get("timeUnixNano")).filter(|t| *t > 0).unwrap_or_else(now_ms), attrs: a });
            }
        }
    }
    out
}

/// The growth of a cumulative counter since its last report (the first report only sets the baseline).
fn growth(series: &str, value: f64) -> f64 {
    let Ok(mut m) = CUMULATIVE.lock() else { return 0.0 };
    let prev = m.insert(series.to_string(), value);
    match prev { Some(p) if value >= p => value - p, Some(_) => value, None => 0.0 }
}

fn active_account(ai: &str) -> String {
    // 5.8.0 fix: the account in use by activity first (see live_usage::in_use_home).
    if let Some(a) = crate::live_usage::in_use_account(ai) {
        return a;
    }
    crate::accounts::cli_env(ai).and_then(|(_, h)| Path::new(&h).file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or_else(|| "default".into())
}

/// 5.7.1: which account sent an export. Omnex tags each Claude Code folder's telemetry with its account
/// (an X-Omnex-Account header), so usage is counted for the account that did the work, not whichever
/// account Omnex has in use. Exports without the tag (Codex, or folders set up before 5.7.1) fall back to
/// the account in use.
fn header_account(h: &HeaderMap) -> Option<String> {
    let v = h.get("x-omnex-account")?.to_str().ok()?.trim();
    (!v.is_empty() && v.len() <= 64 && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).then(|| v.to_string())
}

fn record_points(points: Vec<OtelPoint>, account: Option<&str>) {
    for p in points {
        let v = if p.cumulative { growth(&p.series, p.value) } else { p.value };
        let acct = account.map(str::to_string).unwrap_or_else(|| active_account(&p.ai));
        crate::metrics::add(p.ts, &p.ai, &acct, &p.metric, v, "otel");
    }
}

fn record_events(events: Vec<OtelEvent>, account: Option<&str>) {
    for e in events {
        let acct = account.map(str::to_string).unwrap_or_else(|| active_account(&e.ai));
        let short = e.name.rsplit('.').next().unwrap_or(&e.name).to_string();
        crate::metrics::add(e.ts, &e.ai, &acct, &format!("events.{short}"), 1.0, "otel");
        let n = |k: &str| e.attrs.get(k).and_then(|v| v.parse::<f64>().ok());
        match short.as_str() {
            "api_request" => {
                if let Some(ms) = n("duration_ms") { crate::metrics::add(e.ts, &e.ai, &acct, "api.latency_ms", ms, "otel"); }
                crate::metrics::add(e.ts, &e.ai, &acct, "api.requests", 1.0, "otel");
            }
            "api_error" => crate::metrics::add(e.ts, &e.ai, &acct, "api.errors", 1.0, "otel"),
            "tool_result" => {
                crate::metrics::add(e.ts, &e.ai, &acct, "tools.calls", 1.0, "otel");
                if e.attrs.get("success").map(String::as_str) == Some("false") { crate::metrics::add(e.ts, &e.ai, &acct, "tools.failures", 1.0, "otel"); }
            }
            "user_prompt" => crate::metrics::add(e.ts, &e.ai, &acct, "prompts", 1.0, "otel"),
            _ => {}
        }
    }
}

// ---------- hooks (pure part tested) ----------

fn folder_name(p: &str) -> Option<String> { p.rsplit(['/', '\\']).find(|s| !s.is_empty()).map(str::to_string) }

/// Updates an agent from a Claude Code hook event. Returns a notice (title, body) when it needs the person.
pub fn apply_claude_hook(agents: &mut HashMap<String, AgentState>, ev: &Value, account: &str, now: i64) -> Option<(String, String)> {
    let sid = ev.get("session_id").and_then(Value::as_str)?.to_string();
    let event = ev.get("hook_event_name").and_then(Value::as_str).unwrap_or("");
    let a = agents.entry(sid.clone()).or_insert_with(|| AgentState { session_id: sid.clone(), ai: "claude-cli".into(), account: account.into(), started_at: now, ..Default::default() });
    if let Some(cwd) = ev.get("cwd").and_then(Value::as_str) { a.project = folder_name(cwd); }
    a.updated_at = now;
    let tool = ev.get("tool_name").and_then(Value::as_str).map(str::to_string);
    let place = a.project.clone().unwrap_or_else(|| "a session".into());
    match event {
        "SessionStart" => { a.status = "idle".into(); a.detail = Some("Session started".into()); }
        "UserPromptSubmit" => { a.status = "working".into(); a.detail = Some("Working on your prompt".into()); }
        "PreToolUse" => { a.status = "tool".into(); a.tool_calls += 1; a.detail = tool.map(|t| format!("Using {t}")); }
        "PostToolUse" => { a.status = "working".into(); a.detail = tool.map(|t| format!("Finished {t}")); }
        "Notification" => {
            a.status = "waiting".into();
            let msg = ev.get("message").and_then(Value::as_str).unwrap_or("Claude Code needs you").to_string();
            a.detail = Some(msg.clone());
            return Some((format!("Claude Code is waiting in {place}"), msg));
        }
        "Stop" => { a.status = "finished".into(); a.detail = Some("Finished its turn".into()); return Some((format!("Claude Code finished in {place}"), "Ready for your next message.".into())); }
        "SessionEnd" => { a.status = "finished".into(); a.detail = Some("Session ended".into()); }
        "PreCompact" => { a.detail = Some("Compacting its context".into()); }
        _ => {}
    }
    None
}

/// A Codex notify payload (agent-turn-complete). Returns the notice to show.
pub fn apply_codex_notify(agents: &mut HashMap<String, AgentState>, ev: &Value, account: &str, now: i64) -> Option<(String, String)> {
    if ev.get("type").and_then(Value::as_str) != Some("agent-turn-complete") { return None; }
    let sid = ev.get("thread-id").or_else(|| ev.get("turn-id")).and_then(Value::as_str).unwrap_or("codex").to_string();
    let cwd = ev.get("cwd").and_then(Value::as_str).and_then(folder_name);
    let a = agents.entry(sid.clone()).or_insert_with(|| AgentState { session_id: sid, ai: "codex-cli".into(), account: account.into(), started_at: now, ..Default::default() });
    if cwd.is_some() { a.project = cwd; }
    a.status = "finished".into();
    a.updated_at = now;
    let last = ev.get("last-assistant-message").and_then(Value::as_str).unwrap_or("").trim();
    let body: String = if last.is_empty() { "Ready for your next message.".into() } else { last.chars().take(160).collect() };
    a.detail = Some(body.clone());
    Some((format!("Codex finished{}", a.project.as_ref().map(|p| format!(" in {p}")).unwrap_or_default()), body))
}

fn account_for_transcript(path: Option<&str>, profiles: &[(String, PathBuf)]) -> String {
    let Some(p) = path else { return "default".into() };
    profiles.iter().find(|(_, dir)| Path::new(p).starts_with(dir)).map(|(id, _)| id.clone()).unwrap_or_else(|| "default".into())
}

// ---------- server ----------

fn authorized(ctx: &Ctx, h: &HeaderMap) -> bool {
    h.get("authorization").and_then(|v| v.to_str().ok()).is_some_and(|v| v.trim() == format!("Bearer {}", ctx.secret))
}

async fn metrics_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, Json(body): Json<Value>) -> StatusCode {
    if !authorized(&ctx, &h) { return StatusCode::UNAUTHORIZED; }
    let points = parse_metrics(&body);
    crate::metrics::ok("otel", Some(format!("{} readings in the last export", points.len())));
    record_points(points, header_account(&h).as_deref());
    StatusCode::OK
}

async fn logs_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, Json(body): Json<Value>) -> StatusCode {
    if !authorized(&ctx, &h) { return StatusCode::UNAUTHORIZED; }
    crate::metrics::ok("otel", None);
    record_events(parse_logs(&body), header_account(&h).as_deref());
    StatusCode::OK
}

fn notice_and_push(ctx: &Ctx, kind: &str, notice: Option<(String, String)>, ai: &str) {
    if let Some((title, body)) = notice { crate::insights::agent_notice(&ctx.app.state::<Db>(), kind, &title, &body, Some(ai)); }
    let _ = ctx.app.emit("omnex://agents", agents_snapshot());
}

async fn claude_hook_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, Json(ev): Json<Value>) -> StatusCode {
    if !authorized(&ctx, &h) { return StatusCode::UNAUTHORIZED; }
    let profiles = crate::accounts::cli_profiles(&ctx.app.state::<Db>()).unwrap_or_default().into_iter().map(|(a, p)| (a.id, p)).collect::<Vec<_>>();
    let account = account_for_transcript(ev.get("transcript_path").and_then(Value::as_str), &profiles);
    crate::metrics::ok("claude-hooks", None);
    let event = ev.get("hook_event_name").and_then(Value::as_str).unwrap_or("").to_string();
    let notice = AGENTS.lock().ok().and_then(|mut g| apply_claude_hook(&mut g, &ev, &account, now_ms()));
    crate::metrics::add(now_ms(), "claude-cli", &account, &format!("hooks.{event}"), 1.0, "claude-hooks");
    // "Finished" notices only while the window isn't focused, so they don't nag while you watch.
    let kind = if event == "Notification" { "agent_waiting" } else { "agent_done" };
    let focused = ctx.app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
    notice_and_push(&ctx, kind, if kind == "agent_done" && focused { None } else { notice }, "claude-cli");
    StatusCode::OK
}

/// 5.8 (N106): Claude Code's status line (the reply is printed in the terminal).
async fn status_line_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, body: String) -> (StatusCode, String) {
    if !authorized(&ctx, &h) { return (StatusCode::UNAUTHORIZED, String::new()); }
    let session: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
    (StatusCode::OK, crate::status_line::current(&session))
}

/// 5.8 (N100): a Claude Code permission prompt; the reply body is the hook's answer ("" = ask in the terminal).
async fn claude_permission_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, Json(ev): Json<Value>) -> (StatusCode, String) {
    if !authorized(&ctx, &h) { return (StatusCode::UNAUTHORIZED, String::new()); }
    let profiles = crate::accounts::cli_profiles(&ctx.app.state::<Db>()).unwrap_or_default().into_iter().map(|(a, p)| (a.id, p)).collect::<Vec<_>>();
    let account = account_for_transcript(ev.get("transcript_path").and_then(Value::as_str), &profiles);
    (StatusCode::OK, crate::approvals::request(&ctx.app, &ev, &account).await)
}

async fn codex_hook_route(AxState(ctx): AxState<Ctx>, h: HeaderMap, Json(ev): Json<Value>) -> StatusCode {
    if !authorized(&ctx, &h) { return StatusCode::UNAUTHORIZED; }
    let account = active_account("codex-cli");
    crate::metrics::ok("codex-notify", None);
    crate::metrics::add(now_ms(), "codex-cli", &account, "hooks.turn_complete", 1.0, "codex-notify");
    let notice = AGENTS.lock().ok().and_then(|mut g| apply_codex_notify(&mut g, &ev, &account, now_ms()));
    let focused = ctx.app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
    notice_and_push(&ctx, "agent_done", if focused { None } else { notice }, "codex-cli");
    StatusCode::OK
}

/// Starts the localhost listener (tries the saved port, then the next nine).
pub fn start(app: AppHandle) {
    crate::metrics::source("otel", "Live telemetry (OpenTelemetry)", "all", 60_000);
    crate::metrics::source("claude-hooks", "Claude Code hooks", "claude-cli", 3_600_000);
    crate::metrics::source("codex-notify", "Codex finished-turn events", "codex-cli", 3_600_000);
    let (port, secret) = load_or_create(&app);
    let ctx = Ctx { secret, app: app.clone() };
    let router = Router::new()
        .route("/v1/metrics", post(metrics_route))
        .route("/v1/logs", post(logs_route))
        .route("/hooks/claude", post(claude_hook_route))
        .route("/hooks/claude/permission", post(claude_permission_route))
        .route("/statusline", post(status_line_route))
        .route("/hooks/codex", post(codex_hook_route))
        .with_state(ctx);
    tauri::async_runtime::spawn(async move {
        // 5.11: 47319 belongs to the browser extension bridge (chrome/bridge.rs); never take it.
        for p in (port..port + 11).filter(|p| *p != crate::chrome::bridge::PORT).take(10) {
            if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", p)).await {
                if let Ok(mut g) = PORT.lock() { *g = Some(p); }
                tag_connected_folders(&app);
                let _ = axum::serve(listener, router).await;
                return;
            }
        }
        crate::metrics::fail("otel", "Omnex couldn't open its local telemetry port (47318–47327 are all in use).");
    });
}

/// 5.7.1: Claude Code folders connected before account tags existed get their tag once, so their telemetry
/// counts for the right account. Only files Omnex already set up are touched, and only the tag is added:
/// the endpoint and key stay as they are (a test copy of Omnex must never point them at itself).
fn tag_connected_folders(app: &AppHandle) {
    let (claude, _) = cli_dirs(&app.state::<Db>());
    for (d, account) in claude {
        let f = d.join("settings.json");
        let Ok(text) = std::fs::read_to_string(&f) else { continue };
        let Ok(mut cur) = serde_json::from_str::<Value>(&text) else { continue };
        let tagged = with_account_tag(&mut cur, &account);
        let permission = with_permission_hook(&mut tagged.clone().unwrap_or(cur.clone())).or(tagged);
        let next = with_status_line(&mut permission.clone().unwrap_or(cur)).or(permission);
        if let Some(next) = next {
            backup(&f);
            let _ = std::fs::write(&f, serde_json::to_string_pretty(&next).unwrap_or_default());
        }
    }
}

/// 5.8 (N106): folders connected before 5.8 get Omnex's status line (when they have none), with the
/// port and key of Omnex's own Stop hook. None when there is nothing to add.
fn with_status_line(s: &mut Value) -> Option<Value> {
    if s.get("statusLine").is_some() { return None; }
    let stop = s.pointer("/hooks/Stop")?.as_array()?.iter().find(|g| g.to_string().contains(MARK))?;
    let cmd = stop.pointer("/hooks/0/command")?.as_str()?;
    let port: u16 = cmd.split("http://127.0.0.1:").nth(1)?.split('/').next()?.parse().ok()?;
    let secret = cmd.split("Bearer ").nth(1)?.split('\\').next()?.split('"').next()?.to_string();
    s.as_object_mut()?.insert("statusLine".into(), json!({ "type": "command", "command": status_command(port, &secret), "padding": 0 }));
    Some(s.clone())
}

/// 5.8 (N100): folders connected before 5.8 get the PermissionRequest hook, copied from Omnex's own Stop hook
/// (same port and key). None when there is nothing to add.
fn with_permission_hook(s: &mut Value) -> Option<Value> {
    let hooks = s.get("hooks")?;
    if hooks.get("PermissionRequest").is_some_and(|v| v.to_string().contains(MARK)) { return None; }
    let stop = hooks.get("Stop")?.as_array()?.iter().find(|g| g.to_string().contains(MARK))?;
    let cmd = stop.pointer("/hooks/0/command")?.as_str()?;
    if !cmd.contains("/hooks/claude ") { return None; }
    let wait = crate::approvals::WAIT_SECS;
    let cmd = cmd.replace("/hooks/claude ", "/hooks/claude/permission ").replace("-m 2 ", &format!("-m {} ", wait + 5));
    let entry = json!({ "matcher": "*", "hooks": [{ "type": "command", "command": cmd, "timeout": wait + 10 }], MARK: true });
    let list = s["hooks"].as_object_mut()?.entry("PermissionRequest").or_insert_with(|| json!([]));
    list.as_array_mut()?.push(entry);
    Some(s.clone())
}

/// The settings with the account tag added to Omnex's telemetry headers, or None when there is nothing to add.
fn with_account_tag(s: &mut Value, account: &str) -> Option<Value> {
    let ours = s.pointer("/env/OTEL_EXPORTER_OTLP_ENDPOINT").and_then(Value::as_str).is_some_and(|e| e.starts_with("http://127.0.0.1:47"));
    let headers = s.pointer("/env/OTEL_EXPORTER_OTLP_HEADERS").and_then(Value::as_str)?.to_string();
    if !ours || headers.contains("X-Omnex-Account=") { return None; }
    s["env"]["OTEL_EXPORTER_OTLP_HEADERS"] = Value::String(format!("{headers},X-Omnex-Account={account}"));
    Some(s.clone())
}

pub fn agents_snapshot() -> Vec<AgentState> {
    let mut v: Vec<AgentState> = AGENTS.lock().map(|g| g.values().cloned().collect()).unwrap_or_default();
    v.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
    v
}

/// 5.8 (N99): one row of the agent list: the session from the logs plus what the hooks last said.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AgentRow {
    #[serde(flatten)]
    pub row: crate::live_usage::SessionRow,
    /// From hooks when connected: "working", "tool", "waiting", "idle", "finished".
    pub status: Option<String>,
    pub detail: Option<String>,
    pub tool_calls: Option<u64>,
}

/// Every Claude Code and Codex session from the last 24 hours on every account, newest first.
#[tauri::command]
pub fn agent_sessions() -> Vec<AgentRow> {
    let hooks = agents_snapshot();
    crate::live_usage::sessions(now_ms() - 86_400_000)
        .into_iter()
        .map(|row| {
            let h = hooks.iter().find(|a| a.session_id == row.session.id);
            AgentRow { status: h.map(|a| a.status.clone()), detail: h.and_then(|a| a.detail.clone()), tool_calls: h.map(|a| a.tool_calls), row }
        })
        .collect()
}

/// Reopens a session in a terminal, on the account it ran on.
#[tauri::command]
pub fn agent_resume(app: AppHandle, provider_id: String, account_id: Option<String>, session_id: String) -> AppResult<()> {
    use crate::providers::cli::Tool;
    let tool = if provider_id == "claude-cli" { Tool::Claude } else { Tool::Codex };
    let db = app.state::<Db>();
    let path = db.provider_endpoint(&provider_id).ok().flatten().unwrap_or_default();
    let home = match account_id {
        Some(id) => crate::accounts::cli_profiles(&db)?.into_iter().find(|(a, _)| a.id == id).map(|(_, p)| p.display().to_string()),
        None => None,
    };
    crate::providers::cli::resume_in(tool, &path, &session_id, home).map_err(AppError::Invalid)
}

/// Agents Omnex has heard from (hooks and notify), newest first.
#[tauri::command]
pub fn agents_live() -> Vec<AgentState> { agents_snapshot() }

// ---------- connect / disconnect ----------

fn home() -> PathBuf { std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default() }

/// Claude Code folders (with the account each belongs to: "default" is this computer's sign-in) and Codex
/// folders, for this computer's sign-in and every Omnex account profile.
fn cli_dirs(db: &Db) -> (Vec<(PathBuf, String)>, Vec<PathBuf>) {
    let mut claude = vec![(home().join(".claude"), "default".to_string())];
    let mut codex = vec![home().join(".codex")];
    for (a, dir) in crate::accounts::cli_profiles(db).unwrap_or_default() {
        if a.provider == "claude-cli" { claude.push((dir, a.id)) } else if a.provider == "codex-cli" { codex.push(dir) }
    }
    (claude, codex)
}

/// 5.8 (N106): prints Omnex's line; prints "Omnex" alone when Omnex isn't running.
fn status_command(port: u16, secret: &str) -> String {
    format!("curl -s -m 1 -X POST -H \"Authorization: Bearer {secret}\" --data-binary @- http://127.0.0.1:{port}/statusline || echo Omnex")
}

fn hook_command(port: u16, secret: &str, path: &str) -> String {
    hook_command_wait(port, secret, path, 2)
}

/// Same, waiting up to `secs` for Omnex's answer (5.8: permission requests wait for Allow or Deny).
fn hook_command_wait(port: u16, secret: &str, path: &str, secs: u64) -> String {
    format!("curl -s -m {secs} -X POST -H \"Authorization: Bearer {secret}\" -H \"Content-Type: application/json\" --data-binary @- http://127.0.0.1:{port}{path} || exit 0")
}

const HOOK_EVENTS: [&str; 8] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd", "PreCompact"];

/// 5.12 (USE-10): true when the settings already send OpenTelemetry somewhere other than Omnex.
pub fn foreign_otel(s: &Value) -> bool {
    s.pointer("/env/OTEL_EXPORTER_OTLP_ENDPOINT").and_then(Value::as_str).is_some_and(|e| !e.starts_with("http://127.0.0.1:47"))
}

/// The port of Omnex's endpoint in Claude Code settings, if it points at Omnex.
fn omnex_port(s: &Value) -> Option<u16> {
    s.pointer("/env/OTEL_EXPORTER_OTLP_ENDPOINT").and_then(Value::as_str)?.strip_prefix("http://127.0.0.1:")?.trim_end_matches('/').parse().ok()
}

/// Claude Code settings.json with Omnex's telemetry env and hooks added (or removed when `on` is false).
/// 5.12 (USE-10): connecting leaves settings that send telemetry elsewhere unchanged.
pub fn claude_settings(mut s: Value, port: u16, secret: &str, account: &str, on: bool) -> Value {
    if !s.is_object() { s = json!({}); }
    if on && foreign_otel(&s) { return s; }
    let env_keys = ["CLAUDE_CODE_ENABLE_TELEMETRY", "OTEL_METRICS_EXPORTER", "OTEL_LOGS_EXPORTER", "OTEL_EXPORTER_OTLP_PROTOCOL", "OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_HEADERS", "OTEL_METRIC_EXPORT_INTERVAL", "OTEL_LOGS_EXPORT_INTERVAL"];
    let env = s.as_object_mut().unwrap().entry("env").or_insert_with(|| json!({}));
    if let Some(env) = env.as_object_mut() {
        // Only remove values Omnex set (its endpoint), never someone else's telemetry setup.
        let ours = env.get("OTEL_EXPORTER_OTLP_ENDPOINT").and_then(Value::as_str).is_some_and(|e| e.starts_with("http://127.0.0.1:47"));
        if ours { for k in env_keys { env.remove(k); } }
        if on {
            for (k, v) in [
                ("CLAUDE_CODE_ENABLE_TELEMETRY", "1".to_string()), ("OTEL_METRICS_EXPORTER", "otlp".into()), ("OTEL_LOGS_EXPORTER", "otlp".into()),
                ("OTEL_EXPORTER_OTLP_PROTOCOL", "http/json".into()), ("OTEL_EXPORTER_OTLP_ENDPOINT", format!("http://127.0.0.1:{port}")),
                ("OTEL_EXPORTER_OTLP_HEADERS", format!("Authorization=Bearer {secret},X-Omnex-Account={account}")), ("OTEL_METRIC_EXPORT_INTERVAL", "10000".into()), ("OTEL_LOGS_EXPORT_INTERVAL", "5000".into()),
            ] { env.insert(k.into(), Value::String(v)); }
        }
    }
    if s.get("env").and_then(Value::as_object).is_some_and(|e| e.is_empty()) { s.as_object_mut().unwrap().remove("env"); }
    let hooks = s.as_object_mut().unwrap().entry("hooks").or_insert_with(|| json!({}));
    if let Some(hooks) = hooks.as_object_mut() {
        for ev in HOOK_EVENTS {
            let list = hooks.entry(ev).or_insert_with(|| json!([]));
            if let Some(arr) = list.as_array_mut() {
                arr.retain(|g| !g.to_string().contains(MARK));
                if on {
                    let mut g = json!({ "hooks": [{ "type": "command", "command": hook_command(port, secret, "/hooks/claude"), "timeout": 5 }], MARK: true });
                    if ev == "PreToolUse" || ev == "PostToolUse" { g["matcher"] = json!("*"); }
                    arr.push(g);
                }
            }
            if hooks.get(ev).and_then(Value::as_array).is_some_and(|a| a.is_empty()) { hooks.remove(ev); }
        }
        // 5.8 (N100): permission prompts can be answered in Omnex (approvals.rs). Answers at once with no
        // decision unless "Approve from Omnex" is on, so the terminal prompt isn't delayed.
        let list = hooks.entry("PermissionRequest").or_insert_with(|| json!([]));
        if let Some(arr) = list.as_array_mut() {
            arr.retain(|g| !g.to_string().contains(MARK));
            if on {
                arr.push(json!({ "matcher": "*", "hooks": [{ "type": "command", "command": hook_command_wait(port, secret, "/hooks/claude/permission", crate::approvals::WAIT_SECS + 5), "timeout": crate::approvals::WAIT_SECS + 10 }], MARK: true }));
            }
        }
        if hooks.get("PermissionRequest").and_then(Value::as_array).is_some_and(|a| a.is_empty()) { hooks.remove("PermissionRequest"); }
    }
    // 5.8 (N106): Omnex's status line, only when there's no status line of your own.
    let ours = |v: &Value| v.pointer("/command").and_then(Value::as_str).is_some_and(|c| c.contains("/statusline") && c.contains("127.0.0.1:47"));
    let obj = s.as_object_mut().unwrap();
    if obj.get("statusLine").is_some_and(ours) { obj.remove("statusLine"); }
    if on && !obj.contains_key("statusLine") {
        obj.insert("statusLine".into(), json!({ "type": "command", "command": status_command(port, secret), "padding": 0 }));
    }
    if s.get("hooks").and_then(Value::as_object).is_some_and(|h| h.is_empty()) { s.as_object_mut().unwrap().remove("hooks"); }
    s
}

/// Codex config.toml with Omnex's notify line added (or removed). Leaves someone else's notify alone.
pub fn codex_config(text: &str, port: u16, secret: &str, on: bool) -> Result<String, String> {
    let mut lines: Vec<String> = text.lines().filter(|l| !l.contains(MARK)).map(str::to_string).collect();
    // `notify` must be a top-level key: before the first [table].
    let top_end = lines.iter().position(|l| l.trim_start().starts_with('[')).unwrap_or(lines.len());
    if on {
        if lines[..top_end].iter().any(|l| l.trim_start().starts_with("notify")) {
            return Err("Codex already has a notify program set in config.toml; Omnex left it alone.".into());
        }
        let line = format!(
            "notify = [\"curl\", \"-s\", \"-m\", \"2\", \"-X\", \"POST\", \"-H\", \"Authorization: Bearer {secret}\", \"-H\", \"Content-Type: application/json\", \"http://127.0.0.1:{port}/hooks/codex\", \"-d\"] # {MARK}"
        );
        lines.insert(top_end, line);
    }
    let mut out = lines.join("\n");
    if !out.is_empty() { out.push('\n'); }
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryStatus { pub port: Option<u16>, pub claude_connected: usize, pub claude_total: usize, pub codex_connected: usize, pub codex_total: usize, pub notes: Vec<String> }

/// 5.12 (USE-10): keeps the first backup (the file as it was before Omnex changed it); later
/// writes never overwrite it.
fn backup(path: &Path) {
    let to = path.with_extension(format!("{}.omnex-backup", path.extension().and_then(|e| e.to_str()).unwrap_or("bak")));
    if path.exists() && !to.exists() { let _ = std::fs::copy(path, to); }
}

/// Whether Claude Code and Codex are connected, per folder.
/// 5.12 (USE-11): a folder counts as connected only when it sends to the port Omnex listens on;
/// a folder still pointing at another port gets a note (Connect again fixes it).
#[tauri::command]
pub fn telemetry_status(app: AppHandle) -> AppResult<TelemetryStatus> {
    let (claude, codex) = cli_dirs(&app.state::<Db>());
    let port = PORT.lock().ok().and_then(|g| *g);
    let mut notes = Vec::new();
    let mut claude_connected = 0;
    for (d, _) in &claude {
        let Ok(text) = std::fs::read_to_string(d.join("settings.json")) else { continue };
        if !text.contains(MARK) { continue; }
        let sent_to = serde_json::from_str::<Value>(&text).ok().as_ref().and_then(omnex_port);
        match (sent_to, port) {
            (Some(a), Some(b)) if a != b => notes.push(format!("{} sends to port {a}, but Omnex listens on {b}. Press Connect to point it at Omnex again.", d.display())),
            _ => claude_connected += 1,
        }
    }
    let mut codex_connected = 0;
    for d in &codex {
        let Ok(text) = std::fs::read_to_string(d.join("config.toml")) else { continue };
        let Some(line) = text.lines().find(|l| l.contains(MARK)) else { continue };
        match port {
            Some(b) if !line.contains(&format!("127.0.0.1:{b}/")) => notes.push(format!("{} sends Codex alerts to another port; Omnex listens on {b}. Press Connect to point it at Omnex again.", d.display())),
            _ => codex_connected += 1,
        }
    }
    Ok(TelemetryStatus {
        port,
        claude_connected,
        claude_total: claude.iter().filter(|(d, _)| d.is_dir()).count(),
        codex_connected,
        codex_total: codex.iter().filter(|d| d.is_dir()).count(),
        notes,
    })
}

/// Connects (or disconnects) live telemetry and hooks for Claude Code and/or Codex, on every account folder.
/// The owner clicks this; Omnex backs up each file before changing it and only touches what it added.
#[tauri::command]
pub fn telemetry_connect(app: AppHandle, target: String, on: bool) -> AppResult<TelemetryStatus> {
    let port = PORT.lock().ok().and_then(|g| *g).ok_or_else(|| AppError::Invalid("Omnex's telemetry listener isn't running yet.".into()))?;
    let (saved, secret) = load_or_create(&app);
    // 5.12 (USE-11): the CLIs now point at the port Omnex listens on; remember it so the next
    // start listens there first (it may differ from the saved one when that was taken).
    if on && saved != port
        && let Some(path) = config_path(&app)
    {
        let _ = std::fs::write(path, json!({ "port": port, "secret": secret }).to_string());
    }
    let (claude, codex) = cli_dirs(&app.state::<Db>());
    let mut notes = Vec::new();
    if target == "claude" || target == "all" {
        for (d, account) in claude.iter().filter(|(d, _)| d.is_dir()) {
            let f = d.join("settings.json");
            let cur = std::fs::read_to_string(&f).ok().map(|t| serde_json::from_str::<Value>(&t)).transpose()
                .map_err(|_| AppError::Invalid(format!("{} isn't valid JSON, so Omnex didn't change it.", f.display())))?.unwrap_or_else(|| json!({}));
            if on && foreign_otel(&cur) {
                notes.push(format!("{} already sends telemetry to another OpenTelemetry endpoint; Omnex left it alone.", f.display()));
                continue;
            }
            let next = claude_settings(cur.clone(), port, &secret, account, on);
            if next != cur {
                backup(&f);
                std::fs::write(&f, serde_json::to_string_pretty(&next).unwrap_or_default())?;
            }
        }
    }
    if target == "codex" || target == "all" {
        for d in codex.iter().filter(|d| d.is_dir()) {
            let f = d.join("config.toml");
            let cur = std::fs::read_to_string(&f).unwrap_or_default();
            match codex_config(&cur, port, &secret, on) {
                Ok(next) => { if next != cur { backup(&f); std::fs::write(&f, next)?; } }
                Err(n) => notes.push(n),
            }
        }
    }
    let mut st = telemetry_status(app)?;
    st.notes.extend(notes);
    Ok(st)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_claude_code_metrics_export() {
        let body = json!({"resourceMetrics":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"claude-code"}}]},
          "scopeMetrics":[{"metrics":[
            {"name":"claude_code.token.usage","sum":{"aggregationTemporality":1,"dataPoints":[
              {"attributes":[{"key":"type","value":{"stringValue":"input"}},{"key":"model","value":{"stringValue":"claude-opus-5-5"}}],"asDouble":120,"timeUnixNano":"1796000000000000000"},
              {"attributes":[{"key":"type","value":{"stringValue":"cacheRead"}}],"asInt":"5000","timeUnixNano":"1796000000000000000"}]}},
            {"name":"claude_code.lines_of_code.count","sum":{"aggregationTemporality":2,"dataPoints":[{"attributes":[{"key":"type","value":{"stringValue":"added"}}],"asInt":"42","startTimeUnixNano":"1","timeUnixNano":"1796000000000000000"}]}},
            {"name":"claude_code.cost.usage","sum":{"dataPoints":[{"asDouble":0.25}]}}
          ]}]}]});
        let p = parse_metrics(&body);
        assert_eq!(p.len(), 4);
        assert_eq!((p[0].ai.as_str(), p[0].metric.as_str(), p[0].value, p[0].ts), ("claude-cli", "otel.tokens.input", 120.0, 1_796_000_000_000));
        assert_eq!((p[1].metric.as_str(), p[1].value), ("otel.tokens.cache_read", 5000.0));
        assert_eq!((p[2].metric.as_str(), p[2].cumulative), ("work.lines_added", true));
        assert_eq!(p[3].metric, "otel.cost_usd");
    }

    #[test]
    fn cumulative_counters_record_only_growth() {
        assert_eq!(growth("t-series", 10.0), 0.0, "first report is the baseline");
        assert_eq!(growth("t-series", 14.0), 4.0);
        assert_eq!(growth("t-series", 3.0), 3.0, "a restarted counter starts over");
    }

    #[test]
    fn reads_events_from_logs_export() {
        let body = json!({"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"claude-code"}}]},
          "scopeLogs":[{"logRecords":[{"timeUnixNano":"1796000000000000000","body":{"stringValue":"claude_code.api_request"},
            "attributes":[{"key":"event.name","value":{"stringValue":"api_request"}},{"key":"duration_ms","value":{"intValue":"850"}}]}]}]}]});
        let e = parse_logs(&body);
        assert_eq!(e.len(), 1);
        assert_eq!((e[0].name.as_str(), e[0].attrs["duration_ms"].as_str(), e[0].ts), ("api_request", "850", 1_796_000_000_000));
    }

    #[test]
    fn hooks_drive_agent_status_and_notices() {
        let mut m = HashMap::new();
        let ev = |name: &str, extra: Value| { let mut v = json!({"session_id":"s1","cwd":"C:\\Code\\api","hook_event_name":name}); for (k, x) in extra.as_object().unwrap() { v[k] = x.clone(); } v };
        assert!(apply_claude_hook(&mut m, &ev("SessionStart", json!({})), "default", 1).is_none());
        apply_claude_hook(&mut m, &ev("PreToolUse", json!({"tool_name":"Bash"})), "default", 2);
        assert_eq!((m["s1"].status.as_str(), m["s1"].detail.as_deref(), m["s1"].tool_calls), ("tool", Some("Using Bash"), 1));
        let n = apply_claude_hook(&mut m, &ev("Notification", json!({"message":"Claude needs your permission to use Bash"})), "default", 3).unwrap();
        assert_eq!(n.0, "Claude Code is waiting in api");
        assert_eq!(m["s1"].status, "waiting");
        assert!(apply_claude_hook(&mut m, &ev("Stop", json!({})), "default", 4).is_some());
        assert!(apply_claude_hook(&mut m, &json!({"hook_event_name":"Stop"}), "default", 5).is_none(), "no session id → ignored");
    }

    #[test]
    fn codex_notify_marks_finished() {
        let mut m = HashMap::new();
        let n = apply_codex_notify(&mut m, &json!({"type":"agent-turn-complete","turn-id":"t1","last-assistant-message":"Done: tests pass.","cwd":"/home/me/web"}), "default", 9).unwrap();
        assert_eq!(n, ("Codex finished in web".to_string(), "Done: tests pass.".to_string()));
        assert!(apply_codex_notify(&mut m, &json!({"type":"other"}), "default", 9).is_none());
    }

    #[test]
    fn claude_settings_add_and_remove_only_omnex_parts() {
        let mine = json!({"model":"opus","env":{"FOO":"1"},"hooks":{"Stop":[{"hooks":[{"type":"command","command":"say done"}]}]}});
        let on = claude_settings(mine.clone(), 47318, "sec", "default", true);
        assert_eq!(on["env"]["CLAUDE_CODE_ENABLE_TELEMETRY"], "1");
        assert_eq!(on["env"]["OTEL_EXPORTER_OTLP_HEADERS"], "Authorization=Bearer sec,X-Omnex-Account=default");
        assert_eq!(on["hooks"]["Stop"].as_array().unwrap().len(), 2, "the person's own Stop hook stays");
        assert_eq!(on["hooks"]["PreToolUse"][0]["matcher"], "*");
        let twice = claude_settings(on.clone(), 47318, "sec", "default", true);
        assert_eq!(twice, on, "connecting twice changes nothing");
        let off = claude_settings(on.clone(), 47318, "sec", "default", false);
        assert_eq!(off, mine, "disconnect restores the original settings");
        // 5.8 (N100): the permission hook waits for Omnex's answer.
        let ph = on["hooks"]["PermissionRequest"][0]["hooks"][0].clone();
        assert!(ph["command"].as_str().unwrap().contains("/hooks/claude/permission"));
        assert!(ph["timeout"].as_u64().unwrap() > crate::approvals::WAIT_SECS);
        // Folders connected before 5.8 get it once, from the Stop hook.
        let mut old = on.clone();
        old["hooks"].as_object_mut().unwrap().remove("PermissionRequest");
        let up = with_permission_hook(&mut old).unwrap();
        assert_eq!(up["hooks"]["PermissionRequest"], on["hooks"]["PermissionRequest"]);
        assert!(with_permission_hook(&mut up.clone()).is_none());
        // 5.8 (N106): status line added, removed on disconnect, never over the person's own.
        assert!(on["statusLine"]["command"].as_str().unwrap().contains("/statusline"));
        assert!(off.get("statusLine").is_none());
        let theirs = claude_settings(json!({"statusLine": {"type": "command", "command": "my-line"}}), 47318, "sec", "default", true);
        assert_eq!(theirs["statusLine"]["command"], "my-line");
        let mut old2 = on.clone();
        old2.as_object_mut().unwrap().remove("statusLine");
        let up2 = with_status_line(&mut old2).unwrap();
        assert_eq!(up2["statusLine"], on["statusLine"]);
    }

    #[test]
    fn someone_elses_telemetry_and_the_first_backup_are_kept() {
        // USE-10: connecting never replaces the person's own OpenTelemetry setup.
        let theirs = json!({"env":{"OTEL_EXPORTER_OTLP_ENDPOINT":"https://otel.example.com","CLAUDE_CODE_ENABLE_TELEMETRY":"1"}});
        assert!(foreign_otel(&theirs));
        assert_eq!(claude_settings(theirs.clone(), 47318, "sec", "default", true), theirs);
        assert_eq!(claude_settings(theirs.clone(), 47318, "sec", "default", false), theirs);
        // USE-34: the person's key order survives an edit.
        let mine: Value = serde_json::from_str(r#"{"zeta":1,"alpha":2}"#).unwrap();
        let on = claude_settings(mine, 47318, "sec", "default", true);
        let text = serde_json::to_string(&on).unwrap();
        assert!(text.find("zeta").unwrap() < text.find("alpha").unwrap());
        assert_eq!(omnex_port(&on), Some(47318));
        // The first backup is the pre-Omnex file; later writes don't overwrite it.
        let dir = std::env::temp_dir().join(format!("omnex-backup-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        std::fs::write(&f, "original").unwrap();
        backup(&f);
        std::fs::write(&f, "changed").unwrap();
        backup(&f);
        assert_eq!(std::fs::read_to_string(dir.join("settings.json.omnex-backup")).unwrap(), "original");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn adds_the_account_tag_once_and_keeps_endpoint_and_key() {
        let mut s = json!({"env":{"OTEL_EXPORTER_OTLP_ENDPOINT":"http://127.0.0.1:47318","OTEL_EXPORTER_OTLP_HEADERS":"Authorization=Bearer old"}});
        let next = with_account_tag(&mut s, "acc-1").unwrap();
        assert_eq!(next["env"]["OTEL_EXPORTER_OTLP_HEADERS"], "Authorization=Bearer old,X-Omnex-Account=acc-1");
        assert_eq!(next["env"]["OTEL_EXPORTER_OTLP_ENDPOINT"], "http://127.0.0.1:47318");
        assert!(with_account_tag(&mut next.clone(), "acc-1").is_none(), "already tagged");
        let mut theirs = json!({"env":{"OTEL_EXPORTER_OTLP_ENDPOINT":"https://otel.example.com","OTEL_EXPORTER_OTLP_HEADERS":"x=1"}});
        assert!(with_account_tag(&mut theirs, "default").is_none(), "someone else's telemetry is left alone");
        let mut h = HeaderMap::new();
        h.insert("x-omnex-account", "acc-1".parse().unwrap());
        assert_eq!(header_account(&h).as_deref(), Some("acc-1"));
        h.insert("x-omnex-account", "../etc".parse().unwrap());
        assert!(header_account(&h).is_none());
    }

    #[test]
    fn codex_config_notify_line() {
        let cfg = "model = \"gpt-5.5\"\n\n[profiles.fast]\nmodel = \"x\"\n";
        let on = codex_config(cfg, 47318, "sec", true).unwrap();
        let notify_at = on.find("notify =").unwrap();
        assert!(notify_at < on.find("[profiles").unwrap(), "notify goes before the first table");
        assert!(on.contains("/hooks/codex"));
        assert_eq!(codex_config(&on, 47318, "sec", false).unwrap(), cfg);
        assert!(codex_config("notify = [\"my-tool\"]\n", 47318, "sec", true).is_err(), "someone else's notify is left alone");
    }

    #[test]
    fn transcript_paths_map_to_accounts() {
        let profiles = vec![("work".to_string(), PathBuf::from("/data/connection-accounts/work"))];
        assert_eq!(account_for_transcript(Some("/data/connection-accounts/work/projects/x/s.jsonl"), &profiles), "work");
        assert_eq!(account_for_transcript(Some("/home/me/.claude/projects/x/s.jsonl"), &profiles), "default");
    }
}
