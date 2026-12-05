//! 5.6.11: live token and context tracking for the Claude and ChatGPT accounts in use (owner: "stream/track
//! as much as possible from each AI"). Everything comes from the session logs Claude Code and Codex
//! already write on this computer, for the account Omnex has active (CLAUDE_CONFIG_DIR / CODEX_HOME, or
//! ~/.claude and ~/.codex). Nothing leaves the computer.
//! - Claude Code: `<dir>/projects/<project>/<session>.jsonl` (and subagent files below it). Every
//!   assistant turn carries `message.usage` (input, cache write, cache read, output tokens).
//! - Codex: `<dir>/sessions/YYYY/MM/DD/*.jsonl`. `token_count` events carry the session's running total,
//!   the last turn and the model's context window; `turn_context` names the model.
//!
//! The app asks every second. Files are read incrementally: only bytes appended since the last read are
//! parsed, and the folders are walked for new sessions about every 10 s.
use crate::{error::{AppError, AppResult}, storage::now_ms};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    /// New (uncached) input tokens.
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
    /// Reasoning tokens (Codex; already part of `output`).
    pub reasoning: u64,
    pub total: u64,
}
impl Tokens {
    fn add(&mut self, o: &Tokens) {
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
        self.cache_write += o.cache_write;
        self.reasoning += o.reasoning;
        self.total += o.total;
    }
    fn minus(&self, o: &Tokens) -> Tokens {
        Tokens {
            input: self.input.saturating_sub(o.input),
            output: self.output.saturating_sub(o.output),
            cache_read: self.cache_read.saturating_sub(o.cache_read),
            cache_write: self.cache_write.saturating_sub(o.cache_write),
            reasoning: self.reasoning.saturating_sub(o.reasoning),
            total: self.total.saturating_sub(o.total),
        }
    }
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LiveSession {
    pub id: String,
    pub model: Option<String>,
    /// The project folder's name.
    pub project: Option<String>,
    /// Tokens in the model's context after the latest turn.
    pub context_used: u64,
    pub context_window: Option<u64>,
    pub session_tokens: u64,
    pub last_turn: Tokens,
    pub turns: u64,
    pub updated_at: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LiveUsage {
    pub provider_id: String,
    /// None = this computer's own sign-in; Some(id) = a saved Omnex account profile.
    pub account_id: Option<String>,
    /// 5.7.1: the saved account's name (None for this computer's own sign-in).
    pub label: Option<String>,
    /// 5.7.1: the account Omnex has in use. Every account with logs is tracked (and counted in the
    /// history under its own name); the menu, chat panel and plan meters show the one in use.
    pub active: bool,
    pub available: bool,
    pub note: Option<String>,
    pub today: Tokens,
    pub turns_today: u64,
    pub sessions_today: u64,
    /// Tokens per model today, biggest first.
    pub models_today: Vec<(String, u64)>,
    /// 5.7: tokens per model today, split by kind (for subscription value at API prices).
    pub model_tokens: Vec<(String, Tokens)>,
    pub last_minute: u64,
    /// Tokens per minute for the last 30 minutes, oldest first.
    pub per_minute: Vec<u64>,
    pub last_activity: Option<i64>,
    /// The AI wrote something in the last few seconds.
    pub streaming: bool,
    pub current: Option<LiveSession>,
    pub as_of: i64,
}

// ---------- parsing (pure, tested) ----------

fn ts_of(v: &Value) -> i64 {
    v.get("timestamp").and_then(Value::as_str).and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.timestamp_millis()).unwrap_or(0)
}
fn s(v: Option<&Value>) -> Option<String> { v.and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string) }

#[derive(Debug, PartialEq)]
pub struct ClaudeTurn { pub id: Option<String>, pub ts: i64, pub model: Option<String>, pub tokens: Tokens, pub sidechain: bool, pub cwd: Option<String> }

/// One Claude Code assistant turn with token usage, or None for any other line.
pub fn claude_turn(line: &str) -> Option<ClaudeTurn> {
    if !line.contains("\"usage\"") { return None; }
    let v: Value = serde_json::from_str(line).ok()?;
    if v.get("type").and_then(Value::as_str) != Some("assistant") { return None; }
    let m = v.get("message")?;
    let u = m.get("usage")?;
    let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
    let mut t = Tokens { input: n("input_tokens"), output: n("output_tokens"), cache_read: n("cache_read_input_tokens"), cache_write: n("cache_creation_input_tokens"), reasoning: 0, total: 0 };
    t.total = t.input + t.output + t.cache_read + t.cache_write;
    if t.total == 0 { return None; }
    Some(ClaudeTurn { id: s(m.get("id")), ts: ts_of(&v), model: s(m.get("model")).filter(|m| !m.starts_with('<')), tokens: t, sidechain: v.get("isSidechain").and_then(Value::as_bool).unwrap_or(false), cwd: s(v.get("cwd")) })
}

#[derive(Debug, PartialEq)]
pub enum CodexEvent {
    Tokens { ts: i64, total: Tokens, last: Tokens, window: Option<u64> },
    Model(String),
    Meta { cwd: Option<String> },
}

fn codex_tokens(o: &Value) -> Tokens {
    let n = |k: &str| o.get(k).and_then(Value::as_u64).unwrap_or(0);
    let cached = n("cached_input_tokens");
    let total = match n("total_tokens") { 0 => n("input_tokens") + n("output_tokens"), t => t };
    Tokens { input: n("input_tokens").saturating_sub(cached), output: n("output_tokens"), cache_read: cached, cache_write: 0, reasoning: n("reasoning_output_tokens"), total }
}

/// A Codex token count, model or session-start record, or None for any other line.
pub fn codex_event(line: &str) -> Option<CodexEvent> {
    if !(line.contains("token_count") || line.contains("turn_context") || line.contains("session_meta")) { return None; }
    let v: Value = serde_json::from_str(line).ok()?;
    let p = v.get("payload")?;
    match v.get("type").and_then(Value::as_str)? {
        "event_msg" if p.get("type").and_then(Value::as_str) == Some("token_count") => {
            let info = p.get("info").filter(|i| i.is_object())?;
            Some(CodexEvent::Tokens {
                ts: ts_of(&v),
                total: codex_tokens(info.get("total_token_usage")?),
                last: info.get("last_token_usage").map(codex_tokens).unwrap_or_default(),
                window: info.get("model_context_window").and_then(Value::as_u64),
            })
        }
        "turn_context" => s(p.get("model")).map(CodexEvent::Model),
        "session_meta" => Some(CodexEvent::Meta { cwd: s(p.get("cwd")) }),
        _ => None,
    }
}

/// Some(parsed?) for lines that should carry usage; None for every other line.
pub fn format_check(claude: bool, line: &str) -> Option<bool> {
    if claude {
        (line.contains("\"type\":\"assistant\"") && line.contains("\"message\"")).then(|| claude_turn(line).is_some() || line.contains("\"output_tokens\":0"))
    } else {
        line.contains("\"token_count\"").then(|| codex_event(line).is_some() || line.contains("\"info\":null"))
    }
}

/// Claude's context window: 200k, unless the turn already holds more (then it's a 1M-context session).
pub fn claude_window(model: Option<&str>, used: u64) -> u64 {
    if used > 200_000 || model.is_some_and(|m| m.contains("1m")) { 1_000_000 } else { 200_000 }
}

/// The last folder in a path, for both Windows (`C:\Code\app`) and macOS/Linux (`/Users/me/app`) paths,
/// whichever computer wrote the log.
fn folder_name(p: &str) -> Option<String> {
    p.rsplit(['/', '\\']).find(|s| !s.is_empty()).map(str::to_string)
}

// ---------- incremental tracking ----------

#[derive(Default)]
struct FileAcc {
    offset: u64,
    seen: HashSet<String>,
    prev_total: Option<Tokens>,
    main: bool,
    session: LiveSession,
}

#[derive(Default)]
struct Agg {
    today: Tokens,
    turns: u64,
    models: HashMap<String, Tokens>,
    /// minute index (ms / 60000) → tokens
    minutes: HashMap<i64, u64>,
    sessions: HashSet<String>,
    last_activity: i64,
    /// 5.12 (USE-38): message ids counted in today's totals for this account folder, so a turn
    /// copied into a resumed session's new file isn't counted twice.
    counted: HashSet<String>,
}
impl Agg {
    fn count(&mut self, ts: i64, t: &Tokens, model: Option<&str>, session: &str, midnight: i64) {
        if ts < midnight || t.total == 0 { return; }
        self.today.add(t);
        self.turns += 1;
        self.models.entry(model.unwrap_or("unknown").to_string()).or_default().add(t);
        *self.minutes.entry(ts / 60_000).or_default() += t.total;
        self.sessions.insert(session.to_string());
        self.last_activity = self.last_activity.max(ts);
    }
}

fn apply_claude(acc: &mut FileAcc, agg: &mut Agg, session_id: &str, line: &str, midnight: i64) {
    let Some(turn) = claude_turn(line) else { return };
    // Claude Code writes one line per content block, all with the same message id and usage: count it once.
    if let Some(id) = &turn.id && !acc.seen.insert(id.clone()) { return; }
    if turn.id.as_ref().is_none_or(|id| agg.counted.insert(id.clone())) {
        agg.count(turn.ts, &turn.tokens, turn.model.as_deref(), session_id, midnight);
    }
    let s = &mut acc.session;
    s.session_tokens += turn.tokens.total;
    s.turns += 1;
    if turn.sidechain { return; }
    acc.main = true;
    s.id = session_id.to_string();
    if turn.model.is_some() { s.model = turn.model.clone(); }
    if let Some(cwd) = &turn.cwd { s.project = folder_name(cwd); }
    s.context_used = turn.tokens.total;
    s.context_window = Some(claude_window(s.model.as_deref(), s.context_used));
    s.last_turn = turn.tokens;
    s.updated_at = s.updated_at.max(turn.ts);
}

fn apply_codex(acc: &mut FileAcc, agg: &mut Agg, session_id: &str, line: &str, midnight: i64) {
    let Some(ev) = codex_event(line) else { return };
    let s = &mut acc.session;
    s.id = session_id.to_string();
    match ev {
        CodexEvent::Model(m) => s.model = Some(m),
        CodexEvent::Meta { cwd } => { if let Some(c) = cwd { s.project = folder_name(&c); } }
        CodexEvent::Tokens { ts, total, last, window } => {
            let delta = match &acc.prev_total { Some(p) if total.total >= p.total => total.minus(p), _ => total.clone() };
            if delta.total > 0 {
                agg.count(ts, &delta, s.model.as_deref(), session_id, midnight);
                s.turns += 1;
            }
            acc.main = true;
            s.session_tokens = total.total;
            s.context_used = last.total;
            if window.is_some() { s.context_window = window; }
            s.last_turn = last;
            s.updated_at = s.updated_at.max(ts);
            acc.prev_total = Some(total);
        }
    }
}

struct Tracker {
    // 5.8 (N99): whose folder this is, for the agent list.
    provider: &'static str,
    account_id: Option<String>,
    account_label: Option<String>,
    midnight: i64,
    walked_at: i64,
    files: HashMap<PathBuf, FileAcc>,
    agg: Agg,
    newest_write: i64,
}
impl Tracker {
    fn new(midnight: i64, provider: &'static str, h: &Home) -> Self { Tracker { provider, account_id: h.account_id.clone(), account_label: h.label.clone(), midnight, walked_at: 0, files: HashMap::new(), agg: Agg::default(), newest_write: 0 } }
}

/// One tracker per log folder (5.7.1: per account, not per AI, so switching accounts doesn't drop or mix totals).
static STATE: Mutex<Option<HashMap<PathBuf, Tracker>>> = Mutex::new(None);

/// A log folder to watch: this computer's own sign-in (account None) or a saved account profile.
#[derive(Clone, Debug)]
pub struct Home {
    pub root: PathBuf,
    pub account_id: Option<String>,
    pub label: Option<String>,
    pub active: bool,
}

/// Every log folder to watch for one AI, the account in use first. 5.7.1: before, only the account in
/// use was read, so Claude Code run in a terminal (which always uses this computer's own sign-in) went
/// uncounted whenever another account was active in Omnex.
pub fn homes(provider: &str, profiles: &[(crate::accounts::Account, PathBuf)]) -> Vec<Home> {
    homes_in(provider, &home(), crate::accounts::selected_id(provider).as_deref(), profiles)
}

fn homes_in(provider: &str, user_home: &Path, active_id: Option<&str>, profiles: &[(crate::accounts::Account, PathBuf)]) -> Vec<Home> {
    let claude = provider == "claude-cli";
    let logs = if claude { "projects" } else { "sessions" };
    let mut out = Vec::new();
    let own = user_home.join(if claude { ".claude" } else { ".codex" });
    if active_id.is_none() || own.join(logs).is_dir() {
        out.push(Home { root: own, account_id: None, label: None, active: active_id.is_none() });
    }
    for (a, dir) in profiles.iter().filter(|(a, _)| a.provider == provider) {
        let active = active_id == Some(a.id.as_str());
        if active || dir.join(logs).is_dir() {
            out.push(Home { root: dir.clone(), account_id: Some(a.id.clone()), label: Some(a.label.clone()), active });
        }
    }
    out.sort_by_key(|h| !h.active);
    out
}

fn home() -> PathBuf { std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default() }

fn local_midnight() -> i64 {
    use chrono::{Local, TimeZone};
    let d = Local::now().date_naive();
    d.and_hms_opt(0, 0, 0).and_then(|t| Local.from_local_datetime(&t).earliest()).map(|t| t.timestamp_millis()).unwrap_or(0)
}

fn mtime_ms(m: &std::fs::Metadata) -> i64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Session files written today under `dir` (up to `depth` folders down).
fn walk_today(dir: &Path, depth: u8, since: i64, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let Ok(m) = e.metadata() else { continue };
        if m.is_dir() {
            if depth > 0 { walk_today(&p, depth - 1, since, out); }
        } else if p.extension().is_some_and(|x| x == "jsonl") && mtime_ms(&m) >= since {
            out.push(p);
        }
    }
}

/// Complete new lines appended to `path` since `offset` (the offset moves past them).
fn read_new(path: &Path, offset: &mut u64, len: u64) -> Option<String> {
    if len <= *offset { return None; }
    let mut f = std::fs::File::open(path).ok()?;
    f.seek(SeekFrom::Start(*offset)).ok()?;
    let mut buf = Vec::with_capacity((len - *offset) as usize);
    f.take(len - *offset).read_to_end(&mut buf).ok()?;
    let end = buf.iter().rposition(|b| *b == b'\n')? + 1; // a half-written last line waits for the next read
    *offset += end as u64;
    Some(String::from_utf8_lossy(&buf[..end]).into_owned())
}

fn poll(provider: &'static str, h: &Home) -> LiveUsage {
    let claude = provider == "claude-cli";
    let root = h.root.clone();
    let now = now_ms();
    let midnight = local_midnight();
    let mut out = LiveUsage { provider_id: provider.into(), account_id: h.account_id.clone(), label: h.label.clone(), active: h.active, available: false, note: None, today: Tokens::default(), turns_today: 0, sessions_today: 0, models_today: vec![], model_tokens: vec![], last_minute: 0, per_minute: vec![0; 30], last_activity: None, streaming: false, current: None, as_of: now };
    let logs = root.join(if claude { "projects" } else { "sessions" });
    if !logs.is_dir() {
        out.note = Some(if claude { "Claude Code hasn't been used with this account on this computer yet." } else { "Codex hasn't been used with this account on this computer yet." }.into());
        return out;
    }
    out.available = true;
    let Ok(mut guard) = STATE.lock() else { return out };
    let map = guard.get_or_insert_with(HashMap::new);
    let t = map.entry(root.clone()).or_insert_with(|| Tracker::new(midnight, provider, h));
    if t.midnight != midnight { *t = Tracker::new(midnight, provider, h); }
    t.account_label = h.label.clone();
    if now - t.walked_at >= 10_000 {
        let mut found = Vec::new();
        walk_today(&logs, if claude { 3 } else { 4 }, midnight, &mut found);
        for p in found { t.files.entry(p).or_default(); }
        t.walked_at = now;
    }
    let Tracker { files, agg, newest_write, .. } = t;
    // 5.7 (N75): lines that look like usage records but don't parse mean the CLI changed its log format.
    let (mut candidates, mut parsed) = (0u32, 0u32);
    for (path, acc) in files.iter_mut() {
        let Ok(m) = std::fs::metadata(path) else { continue };
        *newest_write = (*newest_write).max(mtime_ms(&m));
        if m.len() < acc.offset { *acc = FileAcc::default(); } // file was rewritten: start over
        let Some(text) = read_new(path, &mut acc.offset, m.len()) else { continue };
        let session_id = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        for line in text.lines() {
            if let Some(ok) = format_check(claude, line) { candidates += 1; parsed += ok as u32; }
            if claude { apply_claude(acc, agg, &session_id, line, midnight) } else { apply_codex(acc, agg, &session_id, line, midnight) }
        }
    }
    if candidates >= 20 && parsed == 0 {
        crate::metrics::fail(if claude { "claude-logs" } else { "codex-logs" }, &format!("{}'s log format seems to have changed: Omnex couldn't read {candidates} usage lines. Update Omnex, or report it with Feedback.", if claude { "Claude Code" } else { "Codex" }));
    }
    let minute = now / 60_000;
    agg.minutes.retain(|m, _| *m > minute - 30);
    out.per_minute = (0..30).map(|i| agg.minutes.get(&(minute - 29 + i)).copied().unwrap_or(0)).collect();
    out.last_minute = out.per_minute[29] + out.per_minute[28] * (60 - (now / 1000) % 60) as u64 / 60;
    out.today = agg.today.clone();
    out.turns_today = agg.turns;
    out.sessions_today = agg.sessions.len() as u64;
    let mut models: Vec<(String, u64)> = agg.models.iter().map(|(k, v)| (k.clone(), v.total)).collect();
    out.model_tokens = agg.models.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    models.sort_by_key(|m| std::cmp::Reverse(m.1));
    out.models_today = models;
    let activity = agg.last_activity.max(*newest_write);
    if activity > 0 { out.last_activity = Some(activity); }
    out.streaming = now - activity < 10_000;
    out.current = files.values().filter(|f| f.main).map(|f| &f.session).max_by_key(|s| s.updated_at).cloned();
    if claude && activity > 0 { crate::plan_usage::CLAUDE_ACTIVE_AT.fetch_max(activity, std::sync::atomic::Ordering::Relaxed); }
    out
}

/// 5.8 (N99): one Claude Code or Codex session from today, on any account.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub provider_id: String,
    pub account_id: Option<String>,
    pub account_label: Option<String>,
    pub session: LiveSession,
}

/// 5.8 (N101): the log file of a session the trackers know.
pub fn session_file(session_id: &str) -> Option<PathBuf> {
    let g = STATE.lock().ok()?;
    g.as_ref()?.values().flat_map(|t| t.files.iter()).find(|(_, f)| f.session.id == session_id).map(|(p, _)| p.clone())
}

/// Sessions written to since `since` (ms), newest first (from the trackers the live loop keeps up to date).
pub fn sessions(since: i64) -> Vec<SessionRow> {
    let Ok(g) = STATE.lock() else { return vec![] };
    let mut out: Vec<SessionRow> = g
        .as_ref()
        .map(|m| {
            m.values()
                .flat_map(|t| t.files.values().filter(|f| f.main && f.session.updated_at >= since).map(move |f| SessionRow { provider_id: t.provider.to_string(), account_id: t.account_id.clone(), account_label: t.account_label.clone(), session: f.session.clone() }))
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|r| std::cmp::Reverse(r.session.updated_at));
    out
}

/// 5.7: what was already counted for each AI and account, so only the growth is recorded in the history.
static RECORDED: Mutex<Option<HashMap<String, (i64, Tokens)>>> = Mutex::new(None);

/// Records the new tokens since the last poll and the context level in the usage history (metrics.rs).
fn record(u: &LiveUsage) {
    let ai = u.provider_id.as_str();
    let acct = u.account_id.clone().unwrap_or_else(|| "default".into());
    let src = if ai == "claude-cli" { "claude-logs" } else { "codex-logs" };
    if !u.available { crate::metrics::fail(src, u.note.as_deref().unwrap_or("No session logs yet.")); return; }
    crate::metrics::ok(src, None);
    let key = format!("{ai}/{acct}");
    let Ok(mut g) = RECORDED.lock() else { return };
    let map = g.get_or_insert_with(HashMap::new);
    let midnight = local_midnight();
    let prev = map.get(&key).filter(|(m, _)| *m == midnight).map(|(_, t)| t.clone());
    if let Some(p) = &prev {
        let d = u.today.minus(p);
        let ts = u.last_activity.unwrap_or(u.as_of);
        for (m, v) in [("tokens.input", d.input), ("tokens.output", d.output), ("tokens.cache_read", d.cache_read), ("tokens.cache_write", d.cache_write), ("tokens.total", d.total)] {
            crate::metrics::add(ts, ai, &acct, m, v as f64, src);
        }
    }
    // Per model too, for subscription value at API prices.
    for (model, t) in &u.model_tokens {
        let mk = format!("{key}/{model}");
        let before = map.get(&mk).filter(|(m, _)| *m == midnight).map(|(_, t)| t.clone());
        if let Some(b) = &before {
            let d = t.minus(b);
            let ts = u.last_activity.unwrap_or(u.as_of);
            for (k, v) in [("input", d.input), ("output", d.output), ("cache_read", d.cache_read), ("cache_write", d.cache_write)] {
                crate::metrics::add(ts, ai, &acct, &format!("model.{model}.{k}"), v as f64, src);
            }
        } else if prev.is_some() {
            // A model first seen after the baseline: all of its tokens are new.
            for (k, v) in [("input", t.input), ("output", t.output), ("cache_read", t.cache_read), ("cache_write", t.cache_write)] {
                crate::metrics::add(u.as_of, ai, &acct, &format!("model.{model}.{k}"), v as f64, src);
            }
        }
        map.insert(mk, (midnight, t.clone()));
    }
    // The first poll after start (or after midnight) sets the baseline instead of counting the whole day again.
    map.insert(key, (midnight, u.today.clone()));
    if let Some(c) = &u.current {
        crate::metrics::gauge(u.as_of, ai, &acct, "context.used", c.context_used as f64, src);
        if let Some(w) = c.context_window.filter(|w| *w > 0) {
            crate::metrics::gauge(u.as_of, ai, &acct, "context.pct", c.context_used as f64 / w as f64 * 100.0, src);
        }
    }
    crate::metrics::gauge(u.as_of, ai, &acct, "tokens.per_min", u.last_minute as f64, src);
}

/// Every Claude and ChatGPT account with logs on this computer, the account in use first for each AI.
fn poll_every(profiles: &[(crate::accounts::Account, PathBuf)]) -> Vec<LiveUsage> {
    let mut v: Vec<LiveUsage> = ["claude-cli", "codex-cli"].into_iter().flat_map(|p| homes(p, profiles).into_iter().map(move |h| poll(p, &h))).collect();
    mark_in_use(&mut v, now_ms());
    v
}

/// 5.8.0 fix: how recent activity must be for an account to count as the one you're using.
pub const IN_USE_WINDOW_MS: i64 = 30 * 60_000;

/// "In use" follows what you actually do: for each AI, the account whose Claude Code / Codex wrote most
/// recently (within IN_USE_WINDOW_MS). With no recent activity anywhere, the account selected in Omnex
/// stays in use. Before, the selected account was always shown as in use, so working in a terminal on
/// your other account showed (and recorded) the wrong one. The account in use comes first.
pub fn mark_in_use(v: &mut [LiveUsage], now: i64) {
    for p in ["claude-cli", "codex-cli"] {
        let newest = v
            .iter()
            .enumerate()
            .filter(|(_, l)| l.provider_id == p && l.available)
            .filter_map(|(i, l)| l.last_activity.filter(|t| now - *t < IN_USE_WINDOW_MS).map(|t| (i, t)))
            .max_by_key(|(_, t)| *t)
            .map(|(i, _)| i);
        if let Some(i) = newest {
            for (j, l) in v.iter_mut().enumerate() {
                if l.provider_id == p {
                    l.active = j == i;
                }
            }
        }
    }
    v.sort_by_key(|l| (l.provider_id != "claude-cli", !l.active));
}

/// The account in use for an AI right now, by activity: Some(None) = this computer's own sign-in,
/// Some(Some(folder)) = a saved account's folder, None = no recent activity (use the selected account).
pub fn in_use_home(provider: &str) -> Option<Option<PathBuf>> {
    let now = now_ms();
    let g = STATE.lock().ok()?;
    let (root, t) = g
        .as_ref()?
        .iter()
        .filter(|(_, t)| t.provider == provider)
        .map(|(root, t)| (root, t.agg.last_activity.max(t.newest_write)))
        .filter(|(_, at)| now - *at < IN_USE_WINDOW_MS)
        .max_by_key(|(_, at)| *at)?;
    let _ = t;
    let tracker = g.as_ref()?.get(root)?;
    Some(tracker.account_id.as_ref().map(|_| root.clone()))
}

/// The account id in use by activity ("default" = this computer's sign-in), or None without recent activity.
pub fn in_use_account(provider: &str) -> Option<String> {
    in_use_home(provider).map(|h| h.and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())).unwrap_or_else(|| "default".into()))
}

/// Polls every account and records the readings under each account (the backend loop calls this every second).
pub fn poll_all(db: &crate::storage::Db) -> Vec<LiveUsage> {
    let profiles = crate::accounts::cli_profiles(db).unwrap_or_default();
    let v = poll_every(&profiles);
    v.iter().for_each(record);
    v
}

/// Live tokens, context and activity for every Claude and ChatGPT account, the one in use first. The app asks every second.
#[tauri::command]
pub async fn live_usage(db: tauri::State<'_, crate::storage::Db>) -> AppResult<Vec<LiveUsage>> {
    let profiles = crate::accounts::cli_profiles(&db).unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || poll_every(&profiles)).await.map_err(|e| AppError::Invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MID: i64 = 1_796_000_000_000; // "midnight" for the tests

    fn claude_line(id: &str, ts: &str, input: u64, cache_read: u64, out: u64, side: bool) -> String {
        format!(r#"{{"type":"assistant","isSidechain":{side},"cwd":"C:\\Code\\omnex","sessionId":"s1","timestamp":"{ts}","message":{{"id":"{id}","model":"claude-opus-5-5","usage":{{"input_tokens":{input},"cache_creation_input_tokens":100,"cache_read_input_tokens":{cache_read},"output_tokens":{out}}}}}}}"#)
    }

    #[test]
    fn reads_a_claude_turn() {
        let t = claude_turn(&claude_line("m1", "2026-12-01T10:00:00Z", 10, 5_000, 300, false)).unwrap();
        assert_eq!(t.tokens, Tokens { input: 10, output: 300, cache_read: 5_000, cache_write: 100, reasoning: 0, total: 5_410 });
        assert_eq!(t.model.as_deref(), Some("claude-opus-5-5"));
        assert!(claude_turn(r#"{"type":"user","message":{"usage":{}}}"#).is_none());
        assert!(claude_turn("not json with \"usage\"").is_none());
    }

    #[test]
    fn counts_each_claude_message_once_and_tracks_context() {
        let (mut acc, mut agg) = (FileAcc::default(), Agg::default());
        let a = claude_line("m1", "2026-12-01T10:00:00Z", 10, 5_000, 300, false);
        apply_claude(&mut acc, &mut agg, "s1", &a, MID);
        apply_claude(&mut acc, &mut agg, "s1", &a, MID); // same message id, second content block
        apply_claude(&mut acc, &mut agg, "s1", &claude_line("m2", "2026-12-01T10:01:00Z", 20, 6_000, 100, true), MID);
        assert_eq!(agg.turns, 2);
        assert_eq!(agg.today.total, 5_410 + 6_220);
        assert_eq!(acc.session.context_used, 5_410, "subagent turns don't change the main context");
        assert_eq!(acc.session.context_window, Some(200_000));
        assert_eq!(acc.session.project.as_deref(), Some("omnex"));
        // Turns from before midnight count for the session but not for today.
        apply_claude(&mut acc, &mut agg, "s1", &claude_line("m0", "2020-01-01T00:00:00Z", 1, 1, 1, false), MID);
        assert_eq!(agg.turns, 2);
        // USE-38: a resumed session's new file repeats m1; today's totals count it once.
        let mut resumed = FileAcc::default();
        apply_claude(&mut resumed, &mut agg, "s2", &a, MID);
        assert_eq!(agg.turns, 2);
        assert_eq!(resumed.session.session_tokens, 5_410, "the new file's own session still shows it");
    }

    #[test]
    fn reads_codex_token_counts_as_deltas() {
        let tok = |ts: &str, tin: u64, tcached: u64, tout: u64, last: u64| format!(
            r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"token_count","info":{{"total_token_usage":{{"input_tokens":{tin},"cached_input_tokens":{tcached},"output_tokens":{tout},"reasoning_output_tokens":5,"total_tokens":{}}},"last_token_usage":{{"input_tokens":{last},"cached_input_tokens":0,"output_tokens":0,"total_tokens":{last}}},"model_context_window":258400}},"rate_limits":null}}}}"#,
            tin + tout
        );
        let lines = [
            r#"{"timestamp":"2026-12-01T09:59:00Z","type":"session_meta","payload":{"id":"abc","cwd":"/home/me/api"}}"#.to_string(),
            r#"{"timestamp":"2026-12-01T09:59:01Z","type":"turn_context","payload":{"model":"gpt-5.5-codex","cwd":"/home/me/api"}}"#.to_string(),
            tok("2026-12-01T10:00:00Z", 1_000, 200, 100, 1_100),
            tok("2026-12-01T10:01:00Z", 3_000, 1_200, 400, 2_300),
            r#"{"timestamp":"2026-12-01T10:01:01Z","type":"event_msg","payload":{"type":"token_count","info":null}}"#.to_string(),
        ];
        let (mut acc, mut agg) = (FileAcc::default(), Agg::default());
        for l in &lines { apply_codex(&mut acc, &mut agg, "abc", l, MID); }
        assert_eq!(agg.turns, 2);
        assert_eq!(agg.today.total, 3_400, "the session total, counted as two deltas");
        assert_eq!(agg.today.cache_read, 1_200);
        let s = &acc.session;
        assert_eq!((s.model.as_deref(), s.project.as_deref()), (Some("gpt-5.5-codex"), Some("api")));
        assert_eq!((s.context_used, s.context_window, s.session_tokens), (2_300, Some(258_400), 3_400));
    }

    #[test]
    #[ignore = "reads this computer's real Claude Code and Codex logs"]
    fn live_usage_on_this_computer() {
        for p in ["claude-cli", "codex-cli"] {
            for h in homes_in(p, &home(), None, &[]) {
                let t = std::time::Instant::now();
                let u = poll(p, &h);
                let first = t.elapsed();
                let t = std::time::Instant::now();
                let _ = poll(p, &h);
                let c = u.current.as_ref();
                println!("{p} {:?}: available={} today={} in={} out={} cache_r={} cache_w={} turns={} sessions={} ctx={:?}/{:?} project={:?} model={:?} streaming={} first read {:?}, next {:?}", h.root, u.available, u.today.total, u.today.input, u.today.output, u.today.cache_read, u.today.cache_write, u.turns_today, u.sessions_today, c.map(|c| c.context_used), c.and_then(|c| c.context_window), c.and_then(|c| c.project.clone()), c.and_then(|c| c.model.clone()), u.streaming, first, t.elapsed());
            }
        }
    }

    #[test]
    fn format_alarm_spots_unreadable_usage_lines() {
        let good = claude_line("m1", "2026-12-01T10:00:00Z", 10, 5, 3, false);
        assert_eq!(format_check(true, &good), Some(true));
        let renamed = good.replace("\"usage\"", "\"tokenUsage\"");
        assert_eq!(format_check(true, &renamed), Some(false));
        assert_eq!(format_check(true, r#"{"type":"user","message":{}}"#), None);
        assert_eq!(format_check(false, r#"{"type":"event_msg","payload":{"type":"token_count","info":null}}"#), Some(true));
    }

    #[test]
    fn folder_names_from_any_platform() {
        assert_eq!(folder_name(r"C:\Code\omnex").as_deref(), Some("omnex"));
        assert_eq!(folder_name("/Users/me/api/").as_deref(), Some("api"));
        assert_eq!(folder_name("").as_deref(), None);
    }

    #[test]
    fn claude_window_grows_for_1m_sessions() {
        assert_eq!(claude_window(Some("claude-opus-5-5"), 50_000), 200_000);
        assert_eq!(claude_window(Some("claude-opus-5-5"), 450_000), 1_000_000);
    }

    #[test]
    fn reads_only_complete_appended_lines() {
        let dir = std::env::temp_dir().join(format!("omnex-live-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("s.jsonl");
        std::fs::write(&f, "one\ntwo\nhal").unwrap();
        let mut off = 0;
        assert_eq!(read_new(&f, &mut off, std::fs::metadata(&f).unwrap().len()).as_deref(), Some("one\ntwo\n"));
        std::fs::write(&f, "one\ntwo\nhalf\n").unwrap();
        assert_eq!(read_new(&f, &mut off, std::fs::metadata(&f).unwrap().len()).as_deref(), Some("half\n"));
        assert!(read_new(&f, &mut off, std::fs::metadata(&f).unwrap().len()).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_account_in_use_follows_recent_activity() {
        let now = 10_000_000;
        let mk = |acct: Option<&str>, active: bool, last: Option<i64>| LiveUsage { provider_id: "claude-cli".into(), account_id: acct.map(str::to_string), label: None, active, available: true, note: None, today: Tokens::default(), turns_today: 0, sessions_today: 0, models_today: vec![], model_tokens: vec![], last_minute: 0, per_minute: vec![], last_activity: last, streaming: false, current: None, as_of: now };
        // Selected in Omnex: the saved (idle) account. Working in a terminal: this computer's sign-in.
        let mut v = vec![mk(Some("gmail"), true, None), mk(None, false, Some(now - 60_000))];
        mark_in_use(&mut v, now);
        assert_eq!((v[0].account_id.as_deref(), v[0].active, v[1].active), (None, true, false), "this computer's sign-in is in use and first");
        // Nothing recent anywhere: the selected account stays in use.
        let mut v = vec![mk(Some("gmail"), true, Some(now - 2 * IN_USE_WINDOW_MS)), mk(None, false, None)];
        mark_in_use(&mut v, now);
        assert!(v[0].active && v[0].account_id.as_deref() == Some("gmail"));
        // The most recent of two active accounts wins.
        let mut v = vec![mk(Some("gmail"), false, Some(now - 1_000)), mk(None, true, Some(now - 120_000))];
        mark_in_use(&mut v, now);
        assert_eq!(v[0].account_id.as_deref(), Some("gmail"));
        assert!(v[0].active && !v[1].active);
    }

    #[test]
    fn tracks_every_account_with_logs_and_puts_the_one_in_use_first() {
        let base = std::env::temp_dir().join(format!("omnex-homes-{}", std::process::id()));
        let user = base.join("user");
        let p1 = base.join("acc-1");
        let p2 = base.join("acc-2");
        std::fs::create_dir_all(user.join(".claude").join("projects")).unwrap();
        std::fs::create_dir_all(p1.join("projects")).unwrap();
        std::fs::create_dir_all(&p2).unwrap(); // never used Claude Code: no logs
        let acct = |id: &str, label: &str| crate::accounts::Account { id: id.into(), provider: "claude-cli".into(), label: label.into(), active: false };
        let profiles = vec![(acct("acc-1", "Work"), p1.clone()), (acct("acc-2", "Spare"), p2.clone())];
        // A saved account in use comes first, and this computer's own sign-in is still tracked.
        let h = homes_in("claude-cli", &user, Some("acc-1"), &profiles);
        assert_eq!(h.iter().map(|h| (h.account_id.clone(), h.active)).collect::<Vec<_>>(), vec![(Some("acc-1".into()), true), (None, false)]);
        assert_eq!(h[0].label.as_deref(), Some("Work"));
        // This computer's sign-in in use; an account without logs is skipped unless it is the one in use.
        let h = homes_in("claude-cli", &user, None, &profiles);
        assert_eq!(h.iter().map(|h| (h.account_id.clone(), h.active)).collect::<Vec<_>>(), vec![(None, true), (Some("acc-1".into()), false)]);
        let h = homes_in("claude-cli", &user, Some("acc-2"), &profiles);
        assert_eq!(h[0].account_id.as_deref(), Some("acc-2"));
        assert!(h[0].active);
        // Other AIs' accounts are ignored.
        assert!(homes_in("codex-cli", &user, None, &profiles).iter().all(|h| h.account_id.is_none()));
        let _ = std::fs::remove_dir_all(&base);
    }
}
