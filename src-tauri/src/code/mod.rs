//! 5.10 Coding cockpit (N143–N156): the Code page's environments and agent sessions.
//!
//! - An environment is one or more local folders (picked or created) with optional variables. Omnex also
//!   finds the folders Claude Code and Codex already work in, imports them and keeps them in step.
//! - A session is a live Claude Code or Codex process (agent.rs) working in its own git worktree
//!   (`<repo>/.omnex/worktrees/<task>`, branch `omnex/<task>`), with review, pull requests, run and test.
//! - Everything goes through one dispatcher (`dispatch`), used by the desktop page, the phone and the
//!   laptop steering a session on the server PC (link.rs → POST /v1/code).
//!
//! Environments and sessions are per computer (folders are local), so they live in `<data>/code/` and
//! never sync. Each session's log is `<data>/code/logs/<id>.jsonl`.
pub mod agent;
pub mod extras;
pub mod git;
pub mod live;
pub mod remote;
pub mod run;
pub mod session;
pub mod tools;

use crate::{
    error::{AppError, AppResult},
    storage::{now_ms, Db},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};
use tauri::{AppHandle, Emitter, Manager};

pub const EVENT: &str = "omnex://code";
const NOTIFY_SETTING: &str = "device.code.notify";
const CAP_SETTING: &str = "device.code.maxParallel";
const AUTO_ADD_SETTING: &str = "device.code.autoAdd";

fn yes() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EnvVar {
    pub key: String,
    pub value: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Environment {
    pub id: String,
    pub name: String,
    pub folders: Vec<String>,
    pub vars: Vec<EnvVar>,
    pub pinned: bool,
    /// omnex | claude | codex | file
    pub source: String,
    /// Sessions Claude Code and Codex start in these folders show here by themselves.
    #[serde(default = "yes")]
    pub keep_sync: bool,
    /// New sessions get their own worktree (per-session switch on top).
    #[serde(default = "yes")]
    pub worktrees: bool,
    pub run_cmd: Option<String>,
    pub test_cmd: Option<String>,
    pub created_at: i64,
    pub last_used: i64,
    /// 5.10.1: skills installed for every project that are off in this environment (by name).
    pub skills_off: Vec<String>,
    /// 5.10.1: connectors from the hub that are off in this environment (by name).
    pub connectors_off: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Pr {
    pub number: u64,
    pub url: String,
    pub state: String,
    pub draft: bool,
    pub pass: u32,
    pub fail: u32,
    pub pending: u32,
    pub auto_merge: bool,
    /// Auto-fix tries per failing check name.
    pub fixes: HashMap<String, u32>,
    pub fixing: Option<String>,
    pub seen_comments: Vec<u64>,
    pub new_comments: u32,
    pub checked_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub id: String,
    pub env_id: String,
    pub title: String,
    /// claude | codex
    pub agent: String,
    /// Saved account id (None = this computer's sign-in).
    pub account: Option<String>,
    pub account_label: Option<String>,
    pub model: Option<String>,
    pub effort: String,
    /// plan | ask | acceptEdits | auto
    pub mode: String,
    /// queued | starting | running | waiting | idle | failed | stopped | limited | finished
    pub status: String,
    pub cwd: String,
    pub repo: Option<String>,
    pub worktree: Option<String>,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub base_branch: Option<String>,
    /// Shares another session's worktree (side chats, keep going): finishing is left to the owner.
    pub shared: bool,
    pub agent_session: Option<String>,
    /// Side chat: start as a fork of this agent session.
    pub fork_from: Option<String>,
    pub parent: Option<String>,
    pub handed_to: Option<String>,
    pub queued_prompt: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub cost_usd: f64,
    pub tokens_out: u64,
    pub context_pct: Option<f64>,
    pub plan_pct: Option<f64>,
    pub files_changed: u32,
    pub adds: u32,
    pub dels: u32,
    pub pr: Option<Pr>,
    /// merged | kept | discarded | handedOff
    pub finished: Option<String>,
    pub error: Option<String>,
    pub waiting: Option<String>,
    pub last_text: Option<String>,
    /// Prompts waiting for an answer (so the phone and other PCs can answer them).
    pub pending: Vec<Value>,
    pub limit: Option<String>,
    /// external: adopted from Claude Code / Codex
    pub origin: Option<String>,
    /// 5.11: the Claude Code / Codex session file followed (live.rs) and how far it has been shown.
    pub ext_file: Option<String>,
    pub ext_offset: u64,
    /// 5.11: last activity outside Omnex (the CLI or desktop app wrote to the session).
    pub live_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct State {
    pub envs: Vec<Environment>,
    pub sessions: Vec<Session>,
    /// Folders not to add automatically again (you removed or undid them).
    pub ignored: Vec<String>,
    /// Recently added from Claude Code / Codex (the "Synced from" notice).
    pub added: Vec<String>,
    /// 5.11: Claude Code / Codex session ids you deleted here; live sync doesn't bring them back.
    pub ignored_sessions: Vec<String>,
}

pub struct RunState {
    pub lines: VecDeque<(bool, String)>,
    pub url: Option<String>,
    pub exit: Option<Option<i32>>,
    pub command: String,
    pub cwd: String,
    pub kind: String,
    pub session: Option<String>,
    pub started: i64,
    pub handle: Option<run::RunHandle>,
}

pub struct Code {
    dir: PathBuf,
    pub state: Mutex<State>,
    logs: Mutex<HashMap<String, Vec<Value>>>,
    pub procs: Mutex<HashMap<String, Arc<agent::Proc>>>,
    pub runs: Mutex<HashMap<String, RunState>>,
    deltas: Mutex<HashMap<String, String>>,
    detect_cache: Mutex<Option<(i64, Vec<Value>)>>,
}

static CODE: OnceLock<Code> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn code() -> AppResult<&'static Code> {
    CODE.get().ok_or_else(|| AppError::Invalid("The Code page is still starting.".into()))
}

pub fn app() -> Option<&'static AppHandle> {
    APP.get()
}

pub fn invalid(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

/// Same folder? (case-insensitive on Windows, slashes ignored).
pub fn same_path(a: &str, b: &str) -> bool {
    norm(a) == norm(b)
}

pub fn norm(p: &str) -> String {
    let s = p.replace('\\', "/").trim_end_matches('/').to_string();
    if cfg!(windows) { s.to_lowercase() } else { s }
}

pub fn emit(v: Value) {
    if let Some(a) = APP.get() {
        let _ = a.emit(EVENT, v);
    }
}

pub fn setting(key: &str) -> Option<String> {
    APP.get().and_then(|a| a.state::<Db>().setting_get(key).ok().flatten())
}

impl Code {
    fn state_path(&self) -> PathBuf {
        self.dir.join("state.json")
    }

    fn log_path(&self, id: &str) -> PathBuf {
        self.dir.join("logs").join(format!("{id}.jsonl"))
    }

    pub fn save(&self) {
        let text = {
            let st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            serde_json::to_string_pretty(&*st).unwrap_or_default()
        };
        let tmp = self.dir.join("state.json.tmp");
        if std::fs::write(&tmp, text).is_ok() {
            let _ = std::fs::rename(&tmp, self.state_path());
        }
    }

    /// Changes one session and saves; tells the windows.
    pub fn update<R>(&self, id: &str, f: impl FnOnce(&mut Session) -> R) -> Option<R> {
        let (r, s) = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let s = st.sessions.iter_mut().find(|s| s.id == id)?;
            let r = f(s);
            s.updated_at = now_ms();
            (r, s.clone())
        };
        self.save();
        emit(json!({"kind": "session", "session": s}));
        Some(r)
    }

    pub fn session(&self, id: &str) -> AppResult<Session> {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().find(|s| s.id == id).cloned().ok_or_else(|| AppError::NotFound("session".into()))
    }

    pub fn env(&self, id: &str) -> AppResult<Environment> {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).envs.iter().find(|e| e.id == id).cloned().ok_or_else(|| AppError::NotFound("environment".into()))
    }

    pub fn log(&self, id: &str) -> Vec<Value> {
        let mut g = self.logs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(v) = g.get(id) {
            return v.clone();
        }
        let v: Vec<Value> = std::fs::read_to_string(self.log_path(id)).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
        g.insert(id.to_string(), v.clone());
        v
    }

    /// Adds one event to a session's log and tells the windows.
    pub fn push(&self, id: &str, mut ev: Value) -> usize {
        if ev.get("at").is_none() {
            ev["at"] = json!(now_ms());
        }
        let _ = self.log(id);
        let index = {
            let mut g = self.logs.lock().unwrap_or_else(|e| e.into_inner());
            let v = g.entry(id.to_string()).or_default();
            v.push(ev.clone());
            if v.len() > 6000 {
                v.drain(..1000);
            }
            v.len() - 1
        };
        let _ = std::fs::create_dir_all(self.dir.join("logs"));
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(self.log_path(id)) {
            use std::io::Write;
            let _ = writeln!(f, "{ev}");
        }
        if ev["t"] == "text" {
            self.deltas.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        }
        emit(json!({"kind": "event", "id": id, "index": index, "event": ev}));
        index
    }

    /// 5.11: adds many events at once (history brought in from Claude Code / Codex): one file write,
    /// and the windows are told once that the session changed.
    pub fn push_many(&self, id: &str, evs: Vec<Value>) {
        if evs.is_empty() {
            return;
        }
        let _ = self.log(id);
        let now = now_ms();
        let evs: Vec<Value> = evs
            .into_iter()
            .map(|mut ev| {
                if ev.get("at").is_none() {
                    ev["at"] = json!(now);
                }
                ev
            })
            .collect();
        let mut text = String::new();
        for ev in &evs {
            text.push_str(&ev.to_string());
            text.push('\n');
        }
        {
            let mut g = self.logs.lock().unwrap_or_else(|e| e.into_inner());
            let v = g.entry(id.to_string()).or_default();
            v.extend(evs);
            if v.len() > 6000 {
                let cut = v.len() - 5000;
                v.drain(..cut);
            }
        }
        let _ = std::fs::create_dir_all(self.dir.join("logs"));
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(self.log_path(id)) {
            use std::io::Write;
            let _ = f.write_all(text.as_bytes());
        }
        self.deltas.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        emit(json!({"kind": "events", "id": id}));
    }

    pub fn delta(&self, id: &str, text: &str) {
        let mut g = self.deltas.lock().unwrap_or_else(|e| e.into_inner());
        let d = g.entry(id.to_string()).or_default();
        d.push_str(text);
        if d.len() > 20_000 {
            let cut = d.len() - 15_000;
            let cut = (cut..d.len()).find(|i| d.is_char_boundary(*i)).unwrap_or(d.len());
            *d = d[cut..].to_string();
        }
        drop(g);
        emit(json!({"kind": "delta", "id": id, "text": text}));
    }

    pub fn live_text(&self, id: &str) -> String {
        self.deltas.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned().unwrap_or_default()
    }

    pub fn clear_delta(&self, id: &str) {
        self.deltas.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }

    pub fn forget_log(&self, id: &str) {
        self.logs.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        let _ = std::fs::remove_file(self.log_path(id));
    }
}

/// Starts the Code store (setup()). Sessions that were running when Omnex closed are marked stopped;
/// sending a message continues them where they left off.
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let Ok(dir) = crate::versions::data_dir(app.path()).map(|d| d.join("code")) else { return };
    let _ = std::fs::create_dir_all(dir.join("logs"));
    let mut st: State = std::fs::read_to_string(dir.join("state.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    for s in st.sessions.iter_mut() {
        if ["running", "starting", "waiting", "queued"].contains(&s.status.as_str()) {
            s.status = if s.status == "queued" { "queued".into() } else { "stopped".into() };
            s.pending.clear();
            s.waiting = None;
        }
    }
    let _ = CODE.set(Code {
        dir,
        state: Mutex::new(st),
        logs: Mutex::new(HashMap::new()),
        procs: Mutex::new(HashMap::new()),
        runs: Mutex::new(HashMap::new()),
        deltas: Mutex::new(HashMap::new()),
        detect_cache: Mutex::new(None),
    });
    // Background: pull request checks (auto-fix), review comments and new Claude Code / Codex folders.
    std::thread::spawn(|| {
        let mut tick: u64 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(60));
            tick += 1;
            session::watch_prs();
            if tick % 10 == 1 {
                let _ = auto_add();
            }
            session::pump_queue();
        }
    });
    // 5.11: Claude Code / Codex sessions written outside Omnex, followed live.
    live::start();
}

/// Stops every agent process (app exit).
pub fn shutdown() {
    live::persist();
    if let Some(c) = CODE.get() {
        for p in c.procs.lock().unwrap_or_else(|e| e.into_inner()).values() {
            p.kill();
        }
        for r in c.runs.lock().unwrap_or_else(|e| e.into_inner()).values() {
            if let Some(h) = &r.handle {
                h.stop();
            }
        }
    }
}

// ------------------------------------------------------------------ finding Claude Code / Codex sessions

/// One Claude Code or Codex session file on this PC.
#[derive(Clone, Debug)]
pub struct Found {
    /// "claude" | "codex"
    pub tool: &'static str,
    /// Claude session id, or the Codex thread id.
    pub id: String,
    pub folder: String,
    pub path: PathBuf,
    pub at: i64,
}

fn read_head(p: &Path, max: u64) -> String {
    use std::io::Read;
    let mut s = String::new();
    if let Ok(f) = std::fs::File::open(p) {
        let _ = f.take(max).read_to_string(&mut s);
    }
    s
}

fn mtime(p: &Path) -> i64 {
    std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn jsonl_in(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if ft.is_dir() && depth > 0 {
            jsonl_in(&p, depth - 1, out);
        } else if ft.is_file() && p.extension().and_then(|x| x.to_str()) == Some("jsonl") {
            out.push(p);
        }
    }
}

/// Every Claude Code and Codex session file, with its working folder. Fast: Claude Code keeps one
/// folder per project directory, so only the newest file there is read (its first lines), and Codex
/// files are read only up to their first line. Big files are fine (only the start is read).
pub fn scan() -> Vec<Found> {
    let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from) else { return vec![] };
    let sandbox = std::env::temp_dir().join("omnex-cli-sandbox").display().to_string().to_lowercase();
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(home.join(".claude").join("projects")) {
        for d in rd.flatten().filter(|d| d.file_type().map(|t| t.is_dir()).unwrap_or(false)) {
            let mut files = Vec::new();
            jsonl_in(&d.path(), 0, &mut files);
            let mut files: Vec<(PathBuf, i64)> = files.into_iter().map(|p| { let t = mtime(&p); (p, t) }).collect();
            files.sort_by_key(|f| std::cmp::Reverse(f.1));
            let cwd = files.iter().take(4).find_map(|(p, _)| crate::session_sync::parse_claude(&read_head(p, 256 * 1024)).0);
            let Some(cwd) = cwd else { continue };
            if cwd.to_lowercase().starts_with(&sandbox) {
                continue;
            }
            for (p, at) in files {
                let id = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
                out.push(Found { tool: "claude", id, folder: cwd.clone(), path: p, at });
            }
        }
    }
    let mut files = Vec::new();
    jsonl_in(&home.join(".codex").join("sessions"), 4, &mut files);
    for p in files {
        let (cwd, _) = crate::session_sync::parse_codex(&read_head(&p, 32 * 1024));
        let Some(cwd) = cwd else { continue };
        if cwd.to_lowercase().starts_with(&sandbox) {
            continue;
        }
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        let at = mtime(&p);
        out.push(Found { tool: "codex", id: extras::codex_thread_id(&stem), folder: cwd, path: p, at });
    }
    out
}

/// Folders that are never added by themselves (they stay in Import): temp folders and the Codex
/// app's per-day scratch folders.
fn noisy(p: &str) -> bool {
    let n = norm(p);
    n.contains("/appdata/local/temp/") || n.contains("/documents/codex/") || n.contains("/tmp/") || n.contains("/.omnex/worktrees/")
}

// ------------------------------------------------------------------ settings

pub fn notify_level() -> String {
    setting(NOTIFY_SETTING).filter(|s| ["status", "needs", "every", "off"].contains(&s.as_str())).unwrap_or_else(|| "status".into())
}

pub fn max_parallel() -> usize {
    setting(CAP_SETTING).and_then(|s| s.parse().ok()).unwrap_or(3)
}

pub fn auto_add_on() -> bool {
    setting(AUTO_ADD_SETTING).as_deref() != Some("0")
}

/// Desktop notice (and phone, through the notification center) per the Code notification setting.
pub fn notice(kind: &str, title: &str, body: &str) {
    let lvl = notify_level();
    let desktop = match (lvl.as_str(), kind) {
        ("off", _) => return,
        ("needs", "waiting") | ("needs", "limit") | ("needs", "failed") => true,
        ("needs", _) => false,
        ("status", "step") => return,
        ("status", _) => true,
        ("every", "step") => false,
        _ => true,
    };
    let k = if kind == "waiting" || kind == "limit" { "agent_waiting" } else { "agent_done" };
    crate::notify::push_with(k, title, body, Some("code"), None, desktop);
}

// ------------------------------------------------------------------ environments

fn folder_name(p: &str) -> String {
    p.replace('\\', "/").trim_end_matches('/').rsplit('/').next().unwrap_or(p).to_string()
}

/// Folders Claude Code and Codex have worked in, with session counts (cached for a minute).
pub fn detect(force: bool) -> Vec<Value> {
    let Ok(c) = code() else { return vec![] };
    if !force
        && let Some((at, v)) = c.detect_cache.lock().unwrap_or_else(|e| e.into_inner()).as_ref()
            && now_ms() - at < 60_000 {
                return v.clone();
            }
    let ours: Vec<String> = {
        let st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        st.sessions.iter().filter_map(|s| s.agent_session.clone()).collect()
    };
    let mut by: HashMap<String, (String, u32, u32, i64)> = HashMap::new(); // norm → (path, claude, codex, last)
    for f in scan() {
        if ours.iter().any(|o| o == &f.id) || f.folder.replace('\\', "/").contains("/.omnex/worktrees/") {
            continue;
        }
        let e = by.entry(norm(&f.folder)).or_insert((f.folder.clone(), 0, 0, 0));
        if f.tool == "codex" { e.2 += 1 } else { e.1 += 1 }
        e.3 = e.3.max(f.at);
    }
    let mut v: Vec<Value> = by
        .into_values()
        .filter(|(p, ..)| Path::new(p).is_dir())
        .map(|(p, cl, cx, last)| {
            let from = match (cl > 0, cx > 0) {
                (true, true) => "Claude Code and Codex",
                (false, true) => "Codex",
                _ => "Claude Code",
            };
            json!({"path": p, "name": folder_name(&p), "from": from, "claude": cl, "codex": cx, "sessions": cl + cx, "lastUsed": last})
        })
        .collect();
    v.sort_by(|a, b| b["lastUsed"].as_i64().cmp(&a["lastUsed"].as_i64()));
    *c.detect_cache.lock().unwrap_or_else(|e| e.into_inner()) = Some((now_ms(), v.clone()));
    v
}

/// Detected folders that are not environments yet. `found` comes from `detect`, called before
/// the state lock is taken (detect takes that lock itself).
fn detected_new(found: Vec<Value>, st: &State) -> Vec<Value> {
    found
        .into_iter()
        .filter(|d| {
            let p = d["path"].as_str().unwrap_or("");
            !st.envs.iter().any(|e| e.folders.iter().any(|f| same_path(f, p)))
        })
        .collect()
}

pub fn env_for_folder<'a>(st: &'a State, p: &str) -> Option<&'a Environment> {
    st.envs.iter().find(|e| e.folders.iter().any(|f| same_path(f, p)))
}

/// Adds folders Claude Code or Codex used in the last two weeks as environments (when that's on).
pub fn auto_add() -> AppResult<Vec<String>> {
    if !auto_add_on() {
        return Ok(vec![]);
    }
    let c = code()?;
    let fresh = now_ms() - 14 * 86_400_000;
    let found = detect(true);
    let mut added = vec![];
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        for d in found {
            let p = d["path"].as_str().unwrap_or("").to_string();
            if d["lastUsed"].as_i64().unwrap_or(0) < fresh || st.ignored.iter().any(|i| same_path(i, &p)) || env_for_folder(&st, &p).is_some() || home_like(&p) || noisy(&p) {
                continue;
            }
            let id = new_id();
            let source = if d["codex"].as_u64().unwrap_or(0) > d["claude"].as_u64().unwrap_or(0) { "codex" } else { "claude" };
            st.envs.push(Environment { id: id.clone(), name: folder_name(&p), folders: vec![p], source: source.into(), keep_sync: true, worktrees: true, created_at: now_ms(), last_used: d["lastUsed"].as_i64().unwrap_or(0), ..Default::default() });
            st.added.push(id.clone());
            added.push(id);
        }
        let keep: Vec<String> = st.added.iter().rev().take(20).rev().cloned().collect();
        st.added = keep;
    }
    if !added.is_empty() {
        c.save();
        emit(json!({"kind": "envs", "added": added}));
    }
    Ok(added)
}

/// The user's home folder or a drive root is never an environment by itself.
fn home_like(p: &str) -> bool {
    let n = norm(p);
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(|h| norm(&h.to_string_lossy())).unwrap_or_default();
    n == home || n.len() <= 3 || n.ends_with("/desktop") || n.ends_with("/downloads")
}

fn valid_name(name: &str) -> AppResult<String> {
    let n = name.trim();
    if n.is_empty() {
        return Err(invalid("Give the environment a name."));
    }
    if n.chars().count() > 80 {
        return Err(invalid("Use a shorter name (80 characters at most)."));
    }
    Ok(n.to_string())
}

/// Makes a new folder `name` inside `parent` (New environment → create one).
pub fn folder_create(parent: &str, name: &str) -> AppResult<String> {
    let n = name.trim();
    if n.is_empty() || n.len() > 120 || n.chars().any(|c| "<>:\"/\\|?*".contains(c) || c.is_control()) || n.ends_with('.') || n.ends_with(' ') {
        return Err(invalid("Folder names can't contain < > : \" / \\ | ? * or end with a dot or space."));
    }
    let parent = Path::new(parent.trim());
    if !parent.is_dir() {
        return Err(invalid("Choose a location that exists on this PC."));
    }
    let p = parent.join(n);
    if p.exists() {
        return Err(invalid(format!("{} already exists. Pick it with Add instead, or choose another name.", p.display())));
    }
    std::fs::create_dir_all(&p)?;
    Ok(p.display().to_string())
}

fn env_save(v: &Value) -> AppResult<Environment> {
    let c = code()?;
    let mut e: Environment = serde_json::from_value(v.clone()).map_err(|_| invalid("That environment is incomplete."))?;
    e.name = valid_name(&e.name)?;
    e.folders = e.folders.iter().map(|f| f.trim().to_string()).filter(|f| !f.is_empty()).collect();
    e.folders.dedup_by(|a, b| same_path(a, b));
    for f in &e.folders {
        if !Path::new(f).is_dir() {
            return Err(invalid(format!("{f} isn't a folder on this PC.")));
        }
    }
    e.vars.retain(|v| !v.key.trim().is_empty());
    for v in e.vars.iter_mut() {
        v.key = v.key.trim().to_string();
        if !v.key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(invalid(format!("{} isn't a valid variable name (letters, digits and _ only).", v.key)));
        }
    }
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if e.id.is_empty() {
            e.id = new_id();
            e.created_at = now_ms();
            if e.source.is_empty() {
                e.source = "omnex".into();
            }
            e.last_used = now_ms();
            st.envs.push(e.clone());
        } else if let Some(x) = st.envs.iter_mut().find(|x| x.id == e.id) {
            e.created_at = x.created_at;
            // Callers that don't know about skills and connectors (older phones, the edit dialog) keep them.
            if v.get("skillsOff").is_none() {
                e.skills_off = x.skills_off.clone();
            }
            if v.get("connectorsOff").is_none() {
                e.connectors_off = x.connectors_off.clone();
            }
            *x = e.clone();
        } else {
            return Err(AppError::NotFound("environment".into()));
        }
    }
    c.save();
    emit(json!({"kind": "envs"}));
    Ok(e)
}

fn env_remove(id: &str) -> AppResult<()> {
    let c = code()?;
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if st.sessions.iter().any(|s| s.env_id == id && ["running", "waiting", "starting"].contains(&s.status.as_str())) {
            return Err(invalid("Stop its running sessions first."));
        }
        let Some(e) = st.envs.iter().find(|e| e.id == id).cloned() else { return Ok(()) };
        // Detected folders you remove stay removed.
        if e.source == "claude" || e.source == "codex" {
            for f in &e.folders {
                if !st.ignored.iter().any(|i| same_path(i, f)) {
                    st.ignored.push(f.clone());
                }
            }
        }
        st.envs.retain(|e| e.id != id);
        st.added.retain(|a| a != id);
    }
    tools::forget(id);
    c.save();
    emit(json!({"kind": "envs"}));
    Ok(())
}

fn import(paths: &[String], keep_sync: bool) -> AppResult<Vec<String>> {
    let c = code()?;
    let det = detect(false);
    let mut out = vec![];
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        for p in paths {
            if !Path::new(p).is_dir() || env_for_folder(&st, p).is_some() {
                continue;
            }
            let d = det.iter().find(|d| same_path(d["path"].as_str().unwrap_or(""), p));
            let source = d.map(|d| if d["codex"].as_u64().unwrap_or(0) > d["claude"].as_u64().unwrap_or(0) { "codex" } else { "claude" }).unwrap_or("omnex");
            let id = new_id();
            st.ignored.retain(|i| !same_path(i, p));
            st.envs.push(Environment { id: id.clone(), name: folder_name(p), folders: vec![p.clone()], source: source.into(), keep_sync, worktrees: true, created_at: now_ms(), last_used: now_ms(), ..Default::default() });
            out.push(id);
        }
    }
    c.save();
    emit(json!({"kind": "envs"}));
    Ok(out)
}

/// The environment file another PC (or a teammate) can import.
pub fn export_json(e: &Environment) -> Value {
    json!({
        "omnexEnvironment": 1,
        "name": e.name,
        "folders": e.folders,
        "vars": e.vars.iter().map(|v| json!({"key": v.key})).collect::<Vec<_>>(),
        "runCommand": e.run_cmd,
        "testCommand": e.test_cmd,
        "worktrees": e.worktrees,
        "skillsOff": e.skills_off,
        "connectorsOff": e.connectors_off,
        "exportedAt": now_ms(),
    })
}

/// Skill or connector names from a JSON list (unusable names are dropped).
fn names(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().filter_map(Value::as_str).filter(|n| tools::valid_name(n)).map(str::to_string).collect()).unwrap_or_default()
}

/// Reads an environment file. Variable values are never exported, so they come back empty.
pub fn import_json(v: &Value) -> AppResult<Environment> {
    if v.get("omnexEnvironment").and_then(Value::as_u64) != Some(1) {
        return Err(invalid("That file isn't an Omnex environment file."));
    }
    let folders: Vec<String> = v["folders"].as_array().map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).filter(|f| Path::new(f).is_dir()).collect()).unwrap_or_default();
    Ok(Environment {
        name: v["name"].as_str().unwrap_or("Imported").to_string(),
        folders,
        vars: v["vars"].as_array().map(|a| a.iter().filter_map(|x| x["key"].as_str()).map(|k| EnvVar { key: k.into(), value: String::new() }).collect()).unwrap_or_default(),
        run_cmd: v["runCommand"].as_str().map(str::to_string),
        test_cmd: v["testCommand"].as_str().map(str::to_string),
        worktrees: v["worktrees"].as_bool().unwrap_or(true),
        skills_off: names(&v["skillsOff"]),
        connectors_off: names(&v["connectorsOff"]),
        source: "file".into(),
        keep_sync: true,
        ..Default::default()
    })
}

fn pick_folder(title: &str) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let app = APP.get()?;
    app.dialog().file().set_title(title).blocking_pick_folder().and_then(|p| p.into_path().ok()).map(|p| p.display().to_string())
}

fn status_rank(s: &str) -> u8 {
    match s {
        "waiting" | "limited" => 0,
        "running" | "starting" => 1,
        "queued" => 2,
        "failed" => 3,
        _ => 4,
    }
}

/// Everything the Code page needs to draw its sidebar.
pub fn snapshot() -> AppResult<Value> {
    let c = code()?;
    let found = detect(false);
    let st = c.state.lock().unwrap_or_else(|e| e.into_inner());
    let mut envs = st.envs.clone();
    envs.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.last_used.cmp(&a.last_used)));
    let mut sessions = st.sessions.clone();
    sessions.sort_by(|a, b| status_rank(&a.status).cmp(&status_rank(&b.status)).then(b.updated_at.cmp(&a.updated_at)));
    let added: Vec<Value> = st.added.iter().filter_map(|id| st.envs.iter().find(|e| &e.id == id)).map(|e| json!({"id": e.id, "name": e.name, "source": e.source})).collect();
    let detected = detected_new(found, &st);
    drop(st);
    let accounts: Vec<Value> = APP
        .get()
        .and_then(|a| crate::accounts::cli_profiles(&a.state::<Db>()).ok())
        .unwrap_or_default()
        .into_iter()
        .map(|(a, _)| json!({"id": a.id, "label": a.label, "agent": if a.provider == "codex-cli" { "codex" } else { "claude" }, "active": a.active}))
        .collect();
    let installed = |a: agent::Agent| APP.get().map(|app| session::binary(app, a).is_some()).unwrap_or(false);
    Ok(json!({
        "envs": envs,
        "sessions": sessions,
        "detected": detected,
        "added": added,
        "accounts": accounts,
        "agents": {"claude": installed(agent::Agent::Claude), "codex": installed(agent::Agent::Codex)},
        "settings": {"notify": notify_level(), "maxParallel": max_parallel(), "autoAdd": auto_add_on()},
        "device": crate::mobile::device_name(),
    }))
}

fn s(a: &Value, k: &str) -> String {
    a.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

fn opt(a: &Value, k: &str) -> Option<String> {
    a.get(k).and_then(Value::as_str).map(str::to_string).filter(|v| !v.is_empty())
}

/// Actions that open a window on this PC: not allowed from the phone or another PC.
const LOCAL_ONLY: &[&str] = &["folderPick", "envExport", "envImportFile", "envUse", "openFolder", "openTerminal"];

/// One entry point for every Code action (desktop, phone and other PCs).
pub fn dispatch(a: Value, remote: bool) -> AppResult<Value> {
    let kind = s(&a, "type");
    if remote && LOCAL_ONLY.contains(&kind.as_str()) {
        return Err(invalid("That works only on the computer itself."));
    }
    let c = code()?;
    match kind.as_str() {
        "state" => snapshot(),
        "detect" => Ok(json!(detect(a["force"].as_bool().unwrap_or(false)))),
        "envSave" => Ok(json!(env_save(&a["env"])?)),
        "envRemove" => env_remove(&s(&a, "id")).map(|_| json!({"ok": true})),
        "envPin" => {
            let id = s(&a, "id");
            {
                let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(e) = st.envs.iter_mut().find(|e| e.id == id) {
                    e.pinned = !e.pinned;
                }
            }
            c.save();
            emit(json!({"kind": "envs"}));
            Ok(json!({"ok": true}))
        }
        "folderCreate" => Ok(json!({"path": folder_create(&s(&a, "parent"), &s(&a, "name"))?})),
        "folderPick" => Ok(json!({"path": pick_folder(match s(&a, "purpose").as_str() {
            "location" => "Where should the new folder go?",
            "skill" => "Choose a skill folder (it has a SKILL.md file)",
            _ => "Choose a folder for this environment",
        })})),
        "import" => {
            let paths: Vec<String> = a["paths"].as_array().map(|x| x.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
            Ok(json!({"added": import(&paths, a["keepSync"].as_bool().unwrap_or(true))?}))
        }
        "undoAdded" => {
            let id = s(&a, "id");
            env_remove(&id)?;
            Ok(json!({"ok": true}))
        }
        "dismissAdded" => {
            c.state.lock().unwrap_or_else(|e| e.into_inner()).added.clear();
            c.save();
            emit(json!({"kind": "envs"}));
            Ok(json!({"ok": true}))
        }
        "autoAdd" => Ok(json!({"added": auto_add()?})),
        "envExport" => {
            use tauri_plugin_dialog::DialogExt;
            let e = c.env(&s(&a, "id"))?;
            let app = APP.get().ok_or_else(|| invalid("Not ready."))?;
            let file = app.dialog().file().set_file_name(format!("{}.omnex-env.json", e.name)).add_filter("Omnex environment", &["json"]).blocking_save_file().and_then(|p| p.into_path().ok());
            let Some(file) = file else { return Ok(json!({"path": null})) };
            std::fs::write(&file, serde_json::to_string_pretty(&export_json(&e)).unwrap_or_default())?;
            Ok(json!({"path": file.display().to_string()}))
        }
        "envImportFile" => {
            use tauri_plugin_dialog::DialogExt;
            let app = APP.get().ok_or_else(|| invalid("Not ready."))?;
            let Some(file) = app.dialog().file().add_filter("Omnex environment", &["json"]).blocking_pick_file().and_then(|p| p.into_path().ok()) else { return Ok(json!({"env": null})) };
            let v: Value = serde_json::from_str(&std::fs::read_to_string(&file)?).map_err(|_| invalid("That file isn't an Omnex environment file."))?;
            let e = import_json(&v)?;
            let e = env_save(&serde_json::to_value(&e).unwrap_or_default())?;
            Ok(json!({"env": e}))
        }
        "envUse" => extras::use_in(&c.env(&s(&a, "id"))?, &s(&a, "agent")).map(|_| json!({"ok": true})),
        "openFolder" => {
            let p = s(&a, "path");
            if !Path::new(&p).exists() {
                return Err(invalid("That folder no longer exists."));
            }
            let app = APP.get().ok_or_else(|| invalid("Not ready."))?;
            use tauri_plugin_opener::OpenerExt;
            app.opener().open_path(p, None::<&str>).map_err(|e| invalid(e.to_string()))?;
            Ok(json!({"ok": true}))
        }
        "openTerminal" => session::open_terminal(&s(&a, "id")).map(|_| json!({"ok": true})),
        "settings" => {
            let app = APP.get().ok_or_else(|| invalid("Not ready."))?;
            let db = app.state::<Db>();
            if let Some(n) = opt(&a, "notify") {
                db.setting_set(NOTIFY_SETTING, &n)?;
            }
            if let Some(m) = a.get("maxParallel").and_then(Value::as_u64) {
                db.setting_set(CAP_SETTING, &m.to_string())?;
            }
            if let Some(b) = a.get("autoAdd").and_then(Value::as_bool) {
                db.setting_set(AUTO_ADD_SETTING, if b { "1" } else { "0" })?;
            }
            session::pump_queue();
            Ok(json!({"notify": notify_level(), "maxParallel": max_parallel(), "autoAdd": auto_add_on()}))
        }
        // Sessions
        "start" => session::start(&a).map(|s| json!(s)),
        "send" => session::send(&s(&a, "id"), &s(&a, "text")).map(|_| json!({"ok": true})),
        "stop" => session::stop(&s(&a, "id")).map(|_| json!({"ok": true})),
        "decide" => session::decide(&s(&a, "id"), &s(&a, "rid"), a["allow"].as_bool().unwrap_or(false), a.get("input").cloned().filter(|v| !v.is_null()), opt(&a, "message")).map(|_| json!({"ok": true})),
        "planApprove" => session::plan_approve(&s(&a, "id"), opt(&a, "rid"), &s(&a, "plan"), &s(&a, "mode")).map(|_| json!({"ok": true})),
        "setMode" => session::set_mode(&s(&a, "id"), &s(&a, "mode")).map(|_| json!({"ok": true})),
        "events" => {
            let id = s(&a, "id");
            let after = a["after"].as_u64().unwrap_or(0) as usize;
            let log = c.log(&id);
            let from = after.min(log.len());
            Ok(json!({"events": &log[from..], "next": log.len(), "live": c.live_text(&id), "session": c.session(&id)?}))
        }
        "rename" => {
            let t = s(&a, "title").trim().chars().take(120).collect::<String>();
            if t.is_empty() {
                return Err(invalid("Give the session a name."));
            }
            c.update(&s(&a, "id"), |x| x.title = t);
            Ok(json!({"ok": true}))
        }
        "delete" => session::delete(&s(&a, "id")).map(|_| json!({"ok": true})),
        "fork" => session::fork(&s(&a, "id")).map(|s| json!(s)),
        "diff" => session::diff(&s(&a, "id")),
        "revertFile" => session::revert_file(&s(&a, "id"), &s(&a, "path")).map(|_| json!({"ok": true})),
        "revertHunk" => session::revert_hunk(&s(&a, "id"), &s(&a, "path"), a["hunk"].as_u64().unwrap_or(0) as usize).map(|_| json!({"ok": true})),
        "comments" => session::send_comments(&s(&a, "id"), a["comments"].as_array().cloned().unwrap_or_default(), opt(&a, "note")).map(|_| json!({"ok": true})),
        "commitSuggest" => session::commit_suggest(&s(&a, "id")).map(|m| json!({"message": m})),
        "commit" => session::commit(&s(&a, "id"), &s(&a, "message")).map(|r| json!({"commit": r})),
        "prDraft" => session::pr_draft(&s(&a, "id")),
        "prCreate" => session::pr_create(&s(&a, "id"), &s(&a, "title"), &s(&a, "body"), a["autoMerge"].as_bool().unwrap_or(false)).map(|p| json!(p)),
        "prStatus" => session::pr_status(&s(&a, "id")).map(|p| json!(p)),
        "prMerge" => session::pr_merge(&s(&a, "id"), a["auto"].as_bool().unwrap_or(false)).map(|_| json!({"ok": true})),
        "prComments" => session::pr_comments(&s(&a, "id")),
        "prCommentsSend" => session::pr_comments_send(&s(&a, "id"), a["ids"].as_array().map(|x| x.iter().filter_map(Value::as_u64).collect()).unwrap_or_default()).map(|_| json!({"ok": true})),
        "finish" => session::finish(&s(&a, "id"), &s(&a, "how"), opt(&a, "message")).map(|r| json!({"summary": r})),
        "summary" => session::summary_text(&s(&a, "id")).map(|t| json!({"summary": t})),
        "keepGoing" => session::keep_going(&s(&a, "id"), &s(&a, "agent"), opt(&a, "account"), &s(&a, "summary"), opt(&a, "text")).map(|s| json!(s)),
        "external" => extras::external(&s(&a, "envId")),
        "adopt" => extras::adopt(&s(&a, "envId"), &s(&a, "tool"), &s(&a, "sessionId"), &s(&a, "title")).map(|s| json!(s)),
        // Run, test and project setup
        "commands" => extras::commands(&s(&a, "envId")),
        "commandsSave" => extras::commands_save(&s(&a, "envId"), opt(&a, "run"), opt(&a, "test")).map(|_| json!({"ok": true})),
        // From another device only the saved or detected command runs (no typed-in commands).
        "run" => extras::run_start(opt(&a, "envId"), opt(&a, "sessionId"), &s(&a, "kind"), if remote { None } else { opt(&a, "command") }),
        "runStop" => extras::run_stop(&s(&a, "key")).map(|_| json!({"ok": true})),
        "runLog" => extras::run_log(&s(&a, "key")),
        "runs" => Ok(extras::runs()),
        "files" => extras::files(opt(&a, "envId"), opt(&a, "sessionId"), &s(&a, "q")),
        "fetchPage" => extras::fetch_page(&s(&a, "url")),
        "instructions" => extras::instructions(&s(&a, "envId")),
        "instructionsSave" => extras::instructions_save(&s(&a, "envId"), &s(&a, "shared"), &s(&a, "claude"), &s(&a, "codex")).map(|_| json!({"ok": true})),
        "tools" => tools::state(&s(&a, "envId")),
        "toolsSet" => tools::set(&s(&a, "envId"), names(&a["skillsOff"]), names(&a["connectorsOff"])),
        "skillAddFolder" => tools::add_folder(&s(&a, "envId"), &s(&a, "path")),
        "skillCopy" => tools::copy_user(&s(&a, "envId"), &s(&a, "name"), a["turnOff"].as_bool().unwrap_or(false)),
        "skillRemove" => tools::remove(&s(&a, "envId"), &s(&a, "name")),
        _ => Err(invalid("Unknown Code action.")),
    }
}

/// Tauri command: every Code action on this computer.
#[tauri::command]
pub async fn code_call(action: Value) -> AppResult<Value> {
    tauri::async_runtime::spawn_blocking(move || dispatch(action, false)).await.map_err(|e| invalid(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_compare_like_the_os() {
        assert!(same_path("N:\\CodingStuff\\Omnex\\", "N:/CodingStuff/Omnex"));
        if cfg!(windows) {
            assert!(same_path("n:/codingstuff/omnex", "N:\\CodingStuff\\Omnex"));
        }
        assert_eq!(folder_name("N:\\CodingStuff\\RovePlay"), "RovePlay");
        assert!(home_like("C:\\"));
    }

    #[test]
    fn environment_files_round_trip_without_secret_values() {
        let dir = std::env::temp_dir();
        let e = Environment { name: "My app".into(), folders: vec![dir.display().to_string()], vars: vec![EnvVar { key: "TOKEN".into(), value: "secret".into() }], run_cmd: Some("npm run dev".into()), worktrees: true, ..Default::default() };
        let j = export_json(&e);
        assert!(!j.to_string().contains("secret"), "values never leave the PC");
        let back = import_json(&j).unwrap();
        assert_eq!(back.name, "My app");
        assert_eq!(back.folders.len(), 1);
        assert_eq!(back.vars[0].key, "TOKEN");
        assert_eq!(back.vars[0].value, "");
        assert_eq!(back.run_cmd.as_deref(), Some("npm run dev"));
        assert!(import_json(&json!({"name": "x"})).is_err());
    }

    #[test]
    fn new_folders_are_checked_and_created() {
        let base = std::env::temp_dir().join(format!("omnex-code-test-{}", new_id()));
        std::fs::create_dir_all(&base).unwrap();
        assert!(folder_create(&base.display().to_string(), "bad:name").is_err());
        assert!(folder_create(&base.join("missing").display().to_string(), "ok").is_err());
        let p = folder_create(&base.display().to_string(), "My app").unwrap();
        assert!(Path::new(&p).is_dir());
        assert!(folder_create(&base.display().to_string(), "My app").is_err(), "already exists");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn sessions_deserialize_with_defaults() {
        let s: Session = serde_json::from_value(json!({"id": "a", "envId": "e", "agent": "claude"})).unwrap();
        assert_eq!(s.status, "");
        assert!(s.pending.is_empty());
        let e: Environment = serde_json::from_value(json!({"id": "e", "name": "x"})).unwrap();
        assert!(e.keep_sync && e.worktrees, "new switches default to on");
    }
}
