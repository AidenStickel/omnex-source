//! N182: any coding agent that speaks the Agent Client Protocol (ACP, agentclientprotocol.com) runs
//! inside the Code page: Pi (through pi-acp), OpenCode (`opencode acp`), Gemini CLI and others.
//!
//! The agent is a child process; Omnex talks JSON-RPC 2.0 with it, one message per line on its stdin
//! and stdout: `initialize`, then `session/new` (or `session/load` to continue), then one
//! `session/prompt` per message. The agent streams `session/update` notifications (text, tool calls,
//! plans, usage) and asks with `session/request_permission`; Omnex shows that as the same Allow / Deny
//! card Claude Code's `can_use_tool` and Codex approvals use (desktop, phone, other PCs). Stop sends
//! `session/cancel` and withdraws any card that is still waiting.
//!
//! Everything is turned into the same `agent::Out` values as Claude Code and Codex, so sessions,
//! notices, the proof check (N183) and the phone work the same for every agent.
//!
//! The agent list is `<data>/code/acp-agents.json` (name, command, arguments, variables). Omnex ships
//! presets for Pi, OpenCode and Gemini CLI (`acp_files/agents.json`); an entry in your file with the
//! same id replaces a preset, and `"off": true` hides one.
use super::agent::{self, OnOut, Out};
use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};

/// Session agent ids for ACP agents start with this (`acp:pi`); Claude Code and Codex are plain.
pub const PREFIX: &str = "acp:";
const PROTOCOL_VERSION: u64 = 1;
const SHIPPED: &str = include_str!("acp_files/agents.json");
/// Files presets can copy into the session folder (`files[].from`).
const SHIPPED_FILES: &[(&str, &str)] = &[("pi/ask-first.ts", include_str!("acp_files/pi/ask-first.ts")), ("pi/omnex-ask-edits.ts", include_str!("acp_files/pi/omnex-ask-edits.ts"))];
const LIST_FILE: &str = "acp-agents.json";

pub fn is_acp(agent: &str) -> bool {
    agent.starts_with(PREFIX)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FileCopy {
    /// A shipped file (`pi/ask-first.ts`) or an absolute path to your own.
    pub from: String,
    /// Where it goes, relative to the session's folder.
    pub to: String,
}

/// One agent in the list.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// The program (found on PATH) or a full path to it.
    pub command: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    /// Extra variables in Ask and Plan mode (how an agent is told to ask before it changes things).
    pub ask_env: BTreeMap<String, String>,
    pub files: Vec<FileCopy>,
    /// How to install it (shown when it is missing).
    pub install: String,
    pub note: String,
    pub off: bool,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct ListFile {
    agents: Vec<Preset>,
}

pub fn shipped() -> Vec<Preset> {
    serde_json::from_str::<ListFile>(SHIPPED).map(|l| l.agents).unwrap_or_default()
}

/// Your list over the shipped presets: same id replaces, new ids are added, `off` hides, entries
/// without an id or command are skipped.
pub fn merge(shipped: Vec<Preset>, mine: Vec<Preset>) -> Vec<Preset> {
    let mut out = shipped;
    for p in mine {
        let id = p.id.trim().to_string();
        if id.is_empty() {
            continue;
        }
        match out.iter_mut().find(|x| x.id == id) {
            Some(x) => *x = Preset { id, ..p },
            None => out.push(Preset { id, ..p }),
        }
    }
    out.retain(|p| !p.off && !p.command.trim().is_empty() && p.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    for p in out.iter_mut() {
        if p.name.trim().is_empty() {
            p.name = p.id.clone();
        }
    }
    out
}

/// `<data>/code/acp-agents.json`; written with the presets the first time, so it is easy to edit.
pub fn list_path() -> Option<PathBuf> {
    let c = super::code().ok()?;
    let p = c.dir.join(LIST_FILE);
    if !p.exists() {
        let _ = std::fs::write(&p, SHIPPED);
    }
    Some(p)
}

pub fn presets() -> Vec<Preset> {
    let mine = list_path().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str::<ListFile>(&t).ok()).map(|l| l.agents).unwrap_or_default();
    merge(shipped(), mine)
}

pub fn preset(agent: &str) -> Option<Preset> {
    let id = agent.strip_prefix(PREFIX)?;
    presets().into_iter().find(|p| p.id == id)
}

/// The agent's name for messages ("Pi"); Claude Code and Codex keep theirs.
pub fn agent_name(agent: &str) -> String {
    match agent.strip_prefix(PREFIX) {
        Some(id) => preset(agent).map(|p| p.name).unwrap_or_else(|| id.to_string()),
        None => agent::Agent::parse(agent).name().to_string(),
    }
}

/// Finds a command: a full path, or a name on PATH (with .cmd / .exe / .bat on Windows) and in the
/// usual npm and Homebrew folders.
pub fn find_command(cmd: &str) -> Option<PathBuf> {
    let cmd = cmd.trim();
    if cmd.is_empty() {
        return None;
    }
    let p = Path::new(cmd);
    if p.is_absolute() || cmd.contains('/') || cmd.contains('\\') {
        return p.is_file().then(|| p.to_path_buf());
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home = Path::new(&home);
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".npm-global").join("bin"));
        dirs.push(home.join(".opencode").join("bin"));
    }
    if cfg!(target_os = "macos") {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(Path::new(&appdata).join("npm"));
    }
    let exts: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat", ""] } else { &[""] };
    for d in dirs {
        for e in exts {
            let f = d.join(format!("{cmd}{e}"));
            if f.is_file() {
                return Some(f);
            }
        }
    }
    None
}

/// The agents for the Code page's picker.
pub fn snapshot() -> Value {
    let list: Vec<Value> = presets()
        .into_iter()
        .map(|p| json!({"id": format!("{PREFIX}{}", p.id), "name": p.name, "installed": find_command(&p.command).is_some(), "install": p.install, "note": p.note}))
        .collect();
    json!({"agents": list, "file": list_path().map(|p| p.display().to_string())})
}

fn shipped_file(from: &str) -> Option<String> {
    if let Some((_, t)) = SHIPPED_FILES.iter().find(|(k, _)| *k == from) {
        return Some(t.to_string());
    }
    let p = Path::new(from);
    if p.is_absolute() { std::fs::read_to_string(p).ok() } else { None }
}

/// Copies a preset's files (Pi's ask-first.ts) into the session folder and keeps them out of Git
/// (`.git/info/exclude`), so they never show in the diff or a commit. Returns the files written.
pub fn install_files(p: &Preset, cwd: &Path) -> Vec<String> {
    let mut wrote = Vec::new();
    let mut ours = Vec::new();
    for f in &p.files {
        let rel = f.to.trim().replace('\\', "/");
        if rel.is_empty() || rel.starts_with('/') || rel.split('/').any(|s| s == "..") || rel.contains(':') {
            continue;
        }
        ours.push(rel.clone());
        let Some(text) = shipped_file(&f.from) else { continue };
        let dest = cwd.join(&rel);
        if std::fs::read_to_string(&dest).is_ok_and(|t| t == text) {
            continue;
        }
        // Only Omnex's own files (omnex-*) are replaced; a file you put there yourself stays.
        let name = dest.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        if dest.exists() && !name.starts_with("omnex-") {
            continue;
        }
        if let Some(dir) = dest.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if std::fs::write(&dest, text).is_ok() {
            wrote.push(rel);
        }
    }
    if !ours.is_empty() {
        exclude_from_git(cwd, &ours);
    }
    wrote
}

fn exclude_from_git(cwd: &Path, paths: &[String]) {
    let Ok(common) = super::git::git(cwd, &["rev-parse", "--git-common-dir"]) else { return };
    let common = PathBuf::from(common.trim());
    let common = if common.is_absolute() { common } else { cwd.join(common) };
    let file = common.join("info").join("exclude");
    let old = std::fs::read_to_string(&file).unwrap_or_default();
    let mut add = String::new();
    for p in paths {
        let line = format!("/{}", p.trim_start_matches('/'));
        if !old.lines().any(|l| l.trim() == line) {
            add.push_str(&line);
            add.push('\n');
        }
    }
    if add.is_empty() {
        return;
    }
    let _ = std::fs::create_dir_all(common.join("info"));
    let sep = if old.is_empty() || old.ends_with('\n') { "" } else { "\n" };
    let _ = std::fs::write(&file, format!("{old}{sep}# Omnex: files for ACP agents\n{add}"));
}

/// How to start one ACP agent for a session.
pub struct Launch {
    pub preset: Preset,
    pub bin: PathBuf,
    pub cwd: PathBuf,
    /// The Omnex environment's variables.
    pub vars: Vec<(String, String)>,
    /// plan | ask | acceptEdits | auto
    pub mode: String,
    /// The agent's session id to continue (`session/load`, when the agent supports it).
    pub resume: Option<String>,
}

/// The command line and variables for a launch (tests check them without starting anything).
pub fn command_for(l: &Launch) -> (Vec<String>, Vec<(String, String)>) {
    let mut env: Vec<(String, String)> = l.preset.env.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    if l.mode == "ask" || l.mode == "plan" {
        env.extend(l.preset.ask_env.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    env.push(("OMNEX_MODE".into(), l.mode.clone()));
    env.extend(l.vars.iter().filter(|(k, _)| !k.trim().is_empty()).map(|(k, v)| (k.trim().to_string(), v.clone())));
    (l.preset.args.clone(), env)
}

fn hidden(c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let _ = c;
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        return s.to_string();
    }
    let mut t: String = s.chars().take(n).collect();
    t.push('…');
    t
}

/// What one ACP agent process is doing.
#[derive(Default)]
struct St {
    cwd: String,
    mode: String,
    resume: Option<String>,
    load_ok: bool,
    session: Option<String>,
    ready: bool,
    /// Messages waiting for the session or for the running turn to end.
    queue: Vec<String>,
    /// The running `session/prompt` request and when it started.
    prompt: Option<u64>,
    started: Option<Instant>,
    /// Our requests waiting for a reply: id → method.
    calls: HashMap<u64, String>,
    /// Permission requests waiting for you: rid → (JSON-RPC id, options).
    asks: HashMap<String, (Value, Vec<Value>)>,
    /// This turn's text not yet logged as a "text" event.
    text: String,
    kinds: HashMap<String, String>,
    done_tools: HashSet<String>,
    /// The agent's own modes (OpenCode: build, plan) and the current one.
    modes: Vec<String>,
    mode_now: Option<String>,
    ctx: u64,
    output: u64,
    cost_total: Option<f64>,
    cost_at_start: f64,
}

/// Messages to write and things to report after one step (written and reported without the lock).
#[derive(Default)]
struct Step {
    writes: Vec<Value>,
    outs: Vec<Out>,
    kill: bool,
}

pub struct AcpProc {
    name: String,
    out: Mutex<Option<Box<dyn Write + Send>>>,
    child: Mutex<Option<Child>>,
    alive: AtomicBool,
    /// Omnex ended it (Stop, Finish, Delete): its exit is not a failure.
    killed: AtomicBool,
    st: Mutex<St>,
    next: AtomicU64,
    /// Per-process token in prompt ids (a new process numbers its requests from 0 again).
    token: String,
    window: AtomicU64,
    on: OnOut,
}

impl AcpProc {
    /// A process-less agent connection (spawn uses it; tests feed it lines). Sends `initialize`.
    pub fn new(name: &str, out: Box<dyn Write + Send>, cwd: &str, mode: &str, resume: Option<String>, token: &str, on: OnOut) -> Arc<AcpProc> {
        let p = Arc::new(AcpProc {
            name: name.to_string(),
            out: Mutex::new(Some(out)),
            child: Mutex::new(None),
            alive: AtomicBool::new(true),
            killed: AtomicBool::new(false),
            st: Mutex::new(St { cwd: cwd.to_string(), mode: mode.to_string(), resume: resume.filter(|r| !r.is_empty()), ..Default::default() }),
            next: AtomicU64::new(1),
            token: token.to_string(),
            window: AtomicU64::new(0),
            on,
        });
        let id = p.rpc_id();
        p.lock().calls.insert(id, "initialize".into());
        p.write(&json!({"jsonrpc": "2.0", "id": id, "method": "initialize", "params": {
            "protocolVersion": PROTOCOL_VERSION,
            "clientCapabilities": {"fs": {"readTextFile": false, "writeTextFile": false}, "terminal": false},
            "clientInfo": {"name": "omnex", "title": "Omnex", "version": env!("CARGO_PKG_VERSION")},
        }}));
        p
    }

    /// Starts the agent's process and reads its output on a thread.
    pub fn spawn(l: Launch, on: OnOut) -> AppResult<Arc<AcpProc>> {
        let name = l.preset.name.clone();
        let (args, env) = command_for(&l);
        let mut c = Command::new(&l.bin);
        c.args(&args).envs(env).current_dir(&l.cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        hidden(&mut c);
        let mut child = c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start {name}: {e}")))?;
        let stdin = child.stdin.take().ok_or_else(|| AppError::Invalid(format!("No input to {name}.")))?;
        let stdout = child.stdout.take().ok_or_else(|| AppError::Invalid(format!("No output from {name}.")))?;
        let stderr = child.stderr.take();
        let token = uuid::Uuid::new_v4().simple().to_string()[..6].to_string();
        let p = AcpProc::new(&name, Box::new(stdin), &l.cwd.display().to_string(), &l.mode, l.resume.clone(), &token, on);
        *p.child.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
        let tail = Arc::new(Mutex::new(String::new()));
        if let Some(e) = stderr {
            let tail = tail.clone();
            std::thread::spawn(move || {
                for line in agent::lossy_lines(e) {
                    let mut t = tail.lock().unwrap_or_else(|e| e.into_inner());
                    t.push_str(&line);
                    t.push('\n');
                    if t.len() > 4000 {
                        let cut = t.len() - 3000;
                        let cut = (cut..t.len()).find(|i| t.is_char_boundary(*i)).unwrap_or(t.len());
                        *t = t[cut..].to_string();
                    }
                }
            });
        }
        let p2 = p.clone();
        std::thread::spawn(move || {
            for line in agent::lossy_lines(stdout) {
                p2.line(&line);
            }
            p2.alive.store(false, Ordering::SeqCst);
            let code = p2.wait_exit();
            // Give the stderr reader a moment to collect the last words.
            std::thread::sleep(std::time::Duration::from_millis(100));
            let t = tail.lock().map(|t| t.clone()).unwrap_or_default();
            p2.eof(code, t);
        });
        Ok(p)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, St> {
        self.st.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn rpc_id(&self) -> u64 {
        self.next.fetch_add(1, Ordering::SeqCst)
    }

    fn write(&self, v: &Value) -> bool {
        let mut g = self.out.lock().unwrap_or_else(|e| e.into_inner());
        let Some(w) = g.as_mut() else { return false };
        let mut line = v.to_string();
        line.push('\n');
        w.write_all(line.as_bytes()).and_then(|_| w.flush()).is_ok()
    }

    fn apply(&self, s: Step) {
        for w in &s.writes {
            self.write(w);
        }
        for o in s.outs {
            (self.on)(o);
        }
        if s.kill {
            self.kill();
        }
    }

    pub fn alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    /// Context window size from the agent's last usage report.
    pub fn window(&self) -> Option<u64> {
        Some(self.window.load(Ordering::SeqCst)).filter(|w| *w > 0)
    }

    /// One line from the agent.
    pub fn line(&self, line: &str) {
        let line = line.trim();
        if line.is_empty() {
            return;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else { return };
        let s = {
            let mut st = self.lock();
            self.step(&mut st, &v)
        };
        self.apply(s);
    }

    fn step(&self, st: &mut St, v: &Value) -> Step {
        let mut s = Step::default();
        let method = v.get("method").and_then(Value::as_str);
        let has_id = v.get("id").is_some_and(|i| !i.is_null());
        match (method, has_id) {
            (None, true) => self.reply(st, v, &mut s),
            (Some(m), true) => self.request(st, m, v, &mut s),
            (Some("session/update"), false) => self.update(st, &v["params"]["update"], &mut s),
            _ => {}
        }
        s
    }

    fn open_session(&self, st: &mut St, s: &mut Step) {
        let id = self.rpc_id();
        let (method, params) = match st.resume.clone().filter(|_| st.load_ok) {
            Some(r) => ("session/load", json!({"sessionId": r, "cwd": st.cwd, "mcpServers": []})),
            None => ("session/new", json!({"cwd": st.cwd, "mcpServers": []})),
        };
        st.calls.insert(id, method.into());
        s.writes.push(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}));
    }

    /// Replies to our requests.
    fn reply(&self, st: &mut St, v: &Value, s: &mut Step) {
        let Some(id) = v["id"].as_u64() else { return };
        let Some(method) = st.calls.remove(&id) else { return };
        if let Some(e) = v.get("error") {
            let msg = e.get("message").and_then(Value::as_str).unwrap_or("The agent reported an error.").to_string();
            match method.as_str() {
                "session/load" => {
                    s.outs.push(Out::Event(json!({"t": "note", "text": format!("{} couldn't reopen the earlier session ({}). Starting a new one.", self.name, clip(&msg, 200))})));
                    st.resume = None;
                    self.open_session(st, s);
                }
                "initialize" | "session/new" => {
                    let auth = msg.to_lowercase().contains("auth") || e.get("code").and_then(Value::as_i64) == Some(-32000);
                    let text = if auth { format!("{} needs you to sign in. Run it once in a terminal to sign in, then send again. ({})", self.name, clip(&msg, 300)) } else { format!("{} couldn't start a session: {}", self.name, clip(&msg, 400)) };
                    if agent::looks_like_limit(&msg) {
                        s.outs.push(Out::Limit(clip(&msg, 300)));
                    }
                    s.outs.push(Out::Event(json!({"t": "error", "text": text})));
                    st.queue.clear();
                    s.outs.push(Out::Turn { ok: false, cost: None });
                    s.kill = true;
                }
                "session/prompt" => {
                    if agent::looks_like_limit(&msg) {
                        s.outs.push(Out::Limit(clip(&msg, 300)));
                    }
                    self.end_turn(st, false, "error", Some(clip(&msg, 600)), s);
                }
                _ => {}
            }
            return;
        }
        let r = &v["result"];
        match method.as_str() {
            "initialize" => {
                st.load_ok = r["agentCapabilities"].get("loadSession").and_then(Value::as_bool).unwrap_or(false);
                self.open_session(st, s);
            }
            "session/new" | "session/load" => {
                let sid = if method == "session/new" { r.get("sessionId").and_then(Value::as_str).map(str::to_string) } else { st.resume.clone() };
                let Some(sid) = sid else {
                    s.outs.push(Out::Event(json!({"t": "error", "text": format!("{} didn't open a session.", self.name)})));
                    s.outs.push(Out::Turn { ok: false, cost: None });
                    s.kill = true;
                    return;
                };
                st.session = Some(sid.clone());
                st.ready = true;
                if let Some(m) = r.get("modes") {
                    st.modes = m["availableModes"].as_array().map(|a| a.iter().filter_map(|x| x.get("id").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default();
                    st.mode_now = m.get("currentModeId").and_then(Value::as_str).map(str::to_string);
                }
                s.outs.push(Out::AgentSession(sid));
                let mode = st.mode.clone();
                self.agent_mode(st, &mode, s);
                self.next_prompt(st, s);
            }
            "session/prompt" => {
                let reason = r.get("stopReason").and_then(Value::as_str).unwrap_or("end_turn").to_string();
                // Newer agents report the turn's tokens with the answer.
                if let Some(u) = r.get("usage") {
                    let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
                    st.output += n("outputTokens");
                    let ctx = n("inputTokens") + n("cachedReadTokens");
                    if ctx > 0 {
                        st.ctx = ctx;
                    }
                    s.outs.push(Out::Usage { context: st.ctx, output: st.output });
                }
                let (ok, err) = match reason.as_str() {
                    "end_turn" => (true, None),
                    "cancelled" => (false, None),
                    "max_tokens" => (false, Some("It stopped at its answer length limit.".to_string())),
                    "max_turn_requests" => (false, Some("It stopped after too many steps in one turn.".to_string())),
                    "refusal" => (false, Some("It refused to continue.".to_string())),
                    other => (false, Some(format!("It stopped ({other})."))),
                };
                self.end_turn(st, ok, &reason, err, s);
            }
            _ => {}
        }
    }

    /// Plan mode uses the agent's own "plan" mode when it has one.
    fn agent_mode(&self, st: &mut St, mode: &str, s: &mut Step) {
        let Some(sid) = st.session.clone() else { return };
        if !st.modes.iter().any(|m| m == "plan") {
            return;
        }
        let want = if mode == "plan" {
            "plan".to_string()
        } else if st.mode_now.as_deref() == Some("plan") {
            ["default", "build", "code"].iter().find(|m| st.modes.iter().any(|x| x == *m)).map(|m| m.to_string()).or_else(|| st.modes.iter().find(|m| *m != "plan").cloned()).unwrap_or_default()
        } else {
            return;
        };
        if want.is_empty() || st.mode_now.as_deref() == Some(want.as_str()) {
            return;
        }
        let id = self.rpc_id();
        st.calls.insert(id, "session/set_mode".into());
        st.mode_now = Some(want.clone());
        s.writes.push(json!({"jsonrpc": "2.0", "id": id, "method": "session/set_mode", "params": {"sessionId": sid, "modeId": want}}));
    }

    fn next_prompt(&self, st: &mut St, s: &mut Step) {
        if !st.ready || st.prompt.is_some() || st.queue.is_empty() {
            return;
        }
        let text = st.queue.remove(0);
        let m = self.prompt_msg(st, &text);
        s.writes.push(m);
    }

    fn prompt_msg(&self, st: &mut St, text: &str) -> Value {
        let id = self.rpc_id();
        st.calls.insert(id, "session/prompt".into());
        st.prompt = Some(id);
        st.started = Some(Instant::now());
        st.cost_at_start = st.cost_total.unwrap_or(0.0);
        st.done_tools.clear();
        let plan_by_text = st.mode == "plan" && !st.modes.iter().any(|m| m == "plan");
        let body = if plan_by_text { format!("{}{text}", agent::CODEX_PLAN_PREFIX) } else { text.to_string() };
        json!({"jsonrpc": "2.0", "id": id, "method": "session/prompt", "params": {"sessionId": st.session.clone().unwrap_or_default(), "prompt": [{"type": "text", "text": body}]}})
    }

    fn flush_text(&self, st: &mut St, s: &mut Step) {
        let t = std::mem::take(&mut st.text);
        if !t.trim().is_empty() {
            s.outs.push(Out::Event(json!({"t": "text", "text": t})));
        }
    }

    /// Withdraws waiting cards (the turn ended or was cancelled), answering the agent "cancelled".
    fn withdraw(&self, st: &mut St, s: &mut Step, tell_agent: bool) {
        let mut asks: Vec<(String, (Value, Vec<Value>))> = st.asks.drain().collect();
        asks.sort_by(|a, b| a.0.cmp(&b.0));
        for (rid, (rpc, _)) in asks {
            if tell_agent {
                s.writes.push(json!({"jsonrpc": "2.0", "id": rpc, "result": {"outcome": {"outcome": "cancelled"}}}));
            }
            s.outs.push(Out::Event(json!({"t": "answer", "rid": rid, "allow": false, "withdrawn": true})));
        }
    }

    fn end_turn(&self, st: &mut St, ok: bool, status: &str, error: Option<String>, s: &mut Step) {
        self.flush_text(st, s);
        self.withdraw(st, s, false);
        let ms = st.started.take().map(|t| t.elapsed().as_millis() as u64);
        let cost = st.cost_total.map(|c| c - st.cost_at_start).filter(|c| *c > 0.0);
        st.prompt = None;
        if let Some(e) = &error {
            s.outs.push(Out::Event(json!({"t": "error", "text": e})));
        }
        s.outs.push(Out::Event(json!({"t": "result", "ok": ok, "cost": cost, "ms": ms, "error": error, "status": status})));
        s.outs.push(Out::Turn { ok, cost });
        self.next_prompt(st, s);
    }

    /// Requests from the agent.
    fn request(&self, st: &mut St, method: &str, v: &Value, s: &mut Step) {
        let rpc = v["id"].clone();
        let p = &v["params"];
        if method != "session/request_permission" {
            // Omnex offers no file system or terminal to agents: they use their own tools.
            s.writes.push(json!({"jsonrpc": "2.0", "id": rpc, "error": {"code": -32601, "message": format!("{method} is not supported by Omnex.")}}));
            return;
        }
        let tc = &p["toolCall"];
        let call_id = tc.get("toolCallId").and_then(Value::as_str).unwrap_or("").to_string();
        let kind = tc.get("kind").and_then(Value::as_str).map(str::to_string).or_else(|| st.kinds.get(&call_id).cloned()).unwrap_or_default();
        let mut tc2 = tc.clone();
        if tc2.get("kind").is_none() && !kind.is_empty() {
            tc2["kind"] = json!(kind);
        }
        let options: Vec<Value> = p["options"].as_array().cloned().unwrap_or_default();
        // Accept edits lets file changes and reading through; Auto (worktree only) lets everything through.
        let auto = st.mode == "auto" || (st.mode == "acceptEdits" && ["edit", "read", "search", "think"].contains(&kind.as_str()));
        if auto {
            s.writes.push(json!({"jsonrpc": "2.0", "id": rpc, "result": crate::approvals::acp_outcome(&options, true)}));
            return;
        }
        let (tool, summary) = crate::approvals::acp_summary(&tc2);
        let rid = format!("a{}-{}", self.token, rpc.to_string().trim_matches('"'));
        st.asks.insert(rid.clone(), (rpc, options));
        s.outs.push(Out::Event(json!({"t": "ask", "rid": rid, "kind": "permission", "tool": tool, "summary": clip(&summary, 400)})));
    }

    fn tool_text(u: &Value) -> String {
        let mut parts: Vec<String> = Vec::new();
        if let Some(a) = u.get("content").and_then(Value::as_array) {
            for c in a {
                match c.get("type").and_then(Value::as_str) {
                    Some("content") => {
                        if let Some(t) = c["content"].get("text").and_then(Value::as_str) {
                            parts.push(t.to_string());
                        }
                    }
                    Some("diff") => parts.push(format!("Changed {}", c.get("path").and_then(Value::as_str).unwrap_or("a file"))),
                    _ => {}
                }
            }
        }
        match u.get("rawOutput") {
            Some(Value::String(t)) => parts.push(t.clone()),
            Some(o) => {
                if let Some(t) = o.get("output").or_else(|| o.get("stdout")).and_then(Value::as_str) {
                    parts.push(t.to_string());
                }
            }
            None => {}
        }
        parts.join("\n")
    }

    /// `session/update` notifications.
    fn update(&self, st: &mut St, u: &Value, s: &mut Step) {
        let kind = u.get("sessionUpdate").and_then(Value::as_str).unwrap_or("");
        match kind {
            "agent_message_chunk" => {
                if let Some(t) = u["content"].get("text").and_then(Value::as_str) {
                    st.text.push_str(t);
                    s.outs.push(Out::Delta(t.to_string()));
                }
            }
            "tool_call" | "tool_call_update" => {
                let id = u.get("toolCallId").and_then(Value::as_str).unwrap_or("").to_string();
                if let Some(k) = u.get("kind").and_then(Value::as_str) {
                    st.kinds.insert(id.clone(), k.to_string());
                }
                if kind == "tool_call" {
                    self.flush_text(st, s);
                    let (name, summary) = crate::approvals::acp_summary(u);
                    s.outs.push(Out::Event(json!({"t": "tool", "id": id, "name": name, "summary": clip(&summary, 300)})));
                }
                let status = u.get("status").and_then(Value::as_str).unwrap_or("");
                if (status == "completed" || status == "failed") && st.done_tools.insert(id.clone()) {
                    s.outs.push(Out::Event(json!({"t": "toolResult", "id": id, "ok": status == "completed", "text": clip(&Self::tool_text(u), 2000)})));
                }
            }
            "plan" => {
                self.flush_text(st, s);
                let todos: Vec<Value> = u["entries"].as_array().map(|a| a.iter().map(|e| json!({"content": e.get("content").and_then(Value::as_str).unwrap_or(""), "status": e.get("status").and_then(Value::as_str).unwrap_or("pending")})).collect()).unwrap_or_default();
                let n = todos.len();
                s.outs.push(Out::Event(json!({"t": "tool", "name": "TodoWrite", "summary": format!("Plan: {n} step{}", if n == 1 { "" } else { "s" }), "todos": todos})));
            }
            "usage_update" => {
                let used = u.get("used").and_then(Value::as_u64).unwrap_or(0);
                if let Some(size) = u.get("size").and_then(Value::as_u64).filter(|x| *x > 0) {
                    self.window.store(size, Ordering::SeqCst);
                }
                if let Some(c) = u["cost"].get("amount").and_then(Value::as_f64) {
                    st.cost_total = Some(c);
                }
                if used > 0 {
                    st.ctx = used;
                    s.outs.push(Out::Usage { context: used, output: st.output });
                }
            }
            "current_mode_update" => {
                st.mode_now = u.get("currentModeId").and_then(Value::as_str).map(str::to_string);
            }
            _ => {}
        }
    }

    /// The process ended. Mid-answer that is a failed turn (unless Omnex ended it), then the exit.
    pub fn eof(&self, code: Option<i32>, tail: String) {
        let mut s = Step::default();
        {
            let mut st = self.lock();
            st.ready = false;
            st.queue.clear();
            if st.prompt.is_some() && !self.killed.load(Ordering::SeqCst) {
                let last = tail.lines().rev().find(|l| !l.trim().is_empty()).map(|l| format!(" Last message: {}", clip(l.trim(), 300))).unwrap_or_default();
                self.end_turn(&mut st, false, "died", Some(format!("{} stopped in the middle of its answer.{last}", self.name)), &mut s);
            } else {
                self.withdraw(&mut st, &mut s, false);
                st.prompt = None;
            }
            s.writes.clear();
        }
        if agent::looks_like_limit(&tail) {
            s.outs.push(Out::Limit(clip(tail.trim(), 300)));
        }
        s.outs.push(Out::Exit(code, tail));
        self.apply(s);
    }

    /// A message from you; it waits for the session and for a running turn.
    pub fn send(&self, text: &str) -> AppResult<()> {
        if !self.alive() {
            return Err(AppError::Invalid("The session has stopped. Send again to restart it.".into()));
        }
        let msg = {
            let mut st = self.lock();
            if !st.ready || st.prompt.is_some() {
                st.queue.push(text.to_string());
                return Ok(());
            }
            self.prompt_msg(&mut st, text)
        };
        if self.write(&msg) { Ok(()) } else { Err(AppError::Invalid("The session has stopped. Send again to restart it.".into())) }
    }

    /// Allow or Deny a waiting card. A Deny note goes to the agent as your next message.
    pub fn answer(&self, rid: &str, allow: bool, message: Option<&str>) -> AppResult<()> {
        let (rpc, options) = {
            let mut st = self.lock();
            let a = st.asks.remove(rid).ok_or_else(|| AppError::Invalid("That request already ended.".into()))?;
            if !allow
                && let Some(m) = message.map(str::trim).filter(|m| !m.is_empty())
            {
                st.queue.push(format!("I said no to that step: {m}"));
            }
            a
        };
        let ok = self.write(&json!({"jsonrpc": "2.0", "id": rpc, "result": crate::approvals::acp_outcome(&options, allow)}));
        if ok { Ok(()) } else { Err(AppError::Invalid("The session has stopped.".into())) }
    }

    pub fn set_mode(&self, mode: &str) {
        let s = {
            let mut st = self.lock();
            st.mode = mode.to_string();
            let mut s = Step::default();
            self.agent_mode(&mut st, mode, &mut s);
            s
        };
        self.apply(s);
    }

    /// Stop: `session/cancel`, and every waiting card is withdrawn (answered "cancelled", as the
    /// protocol asks). The agent then ends the turn with stopReason "cancelled".
    pub fn interrupt(&self) {
        let s = {
            let mut st = self.lock();
            let mut s = Step::default();
            st.queue.clear();
            if let (Some(sid), Some(_)) = (st.session.clone(), st.prompt) {
                s.writes.push(json!({"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": sid}}));
                self.withdraw(&mut st, &mut s, true);
            }
            s
        };
        self.apply(s);
    }

    pub fn kill(&self) {
        self.killed.store(true, Ordering::SeqCst);
        self.alive.store(false, Ordering::SeqCst);
        *self.out.lock().unwrap_or_else(|e| e.into_inner()) = None;
        if let Some(c) = self.child.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            agent::kill_tree(c);
        }
    }

    /// Waits for the process to end without holding the child lock (Stop and Finish need it).
    fn wait_exit(&self) -> Option<i32> {
        for _ in 0..600 {
            {
                let mut g = self.child.lock().unwrap_or_else(|e| e.into_inner());
                match g.as_mut().map(|c| c.try_wait()) {
                    None => return None,
                    Some(Ok(Some(s))) => return s.code(),
                    Some(Err(_)) => return None,
                    Some(Ok(None)) => {}
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        if let Some(c) = self.child.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            agent::kill_tree(c);
            return c.try_wait().ok().flatten().and_then(|s| s.code());
        }
        None
    }

    /// Cards waiting (tests).
    #[cfg(test)]
    fn waiting(&self) -> Vec<String> {
        let mut v: Vec<String> = self.lock().asks.keys().cloned().collect();
        v.sort();
        v
    }
}

impl Drop for AcpProc {
    fn drop(&mut self) {
        if let Some(c) = self.child.get_mut().unwrap_or_else(|e| e.into_inner()).as_mut()
            && matches!(c.try_wait(), Ok(None))
        {
            agent::kill_tree(c);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Collects what Omnex writes to the agent.
    #[derive(Clone, Default)]
    struct Sink(Arc<Mutex<Vec<u8>>>);
    impl Write for Sink {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    impl Sink {
        fn lines(&self) -> Vec<Value> {
            String::from_utf8_lossy(&self.0.lock().unwrap()).lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
        }
    }

    fn as_json(o: Out) -> Value {
        match o {
            Out::Event(v) => v,
            Out::Delta(d) => json!({"delta": d}),
            Out::Thinking(n) => json!({"thinking": n}),
            Out::AgentSession(s) => json!({"session": s}),
            Out::Turn { ok, cost } => json!({"turn": ok, "cost": cost}),
            Out::Usage { context, output } => json!({"ctx": context, "out": output}),
            Out::Plan(p) => json!({"plan": p}),
            Out::Limit(t) => json!({"limit": t}),
            Out::Exit(c, _) => json!({"exit": c}),
        }
    }

    fn conn(mode: &str, resume: Option<&str>) -> (Arc<AcpProc>, Sink, Arc<Mutex<Vec<Value>>>) {
        let sink = Sink::default();
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        let on: OnOut = Arc::new(move |o| g.lock().unwrap().push(as_json(o)));
        let p = AcpProc::new("Pi", Box::new(sink.clone()), "/work/demo", mode, resume.map(str::to_string), "tk", on);
        (p, sink, got)
    }

    /// Every field in `want` is in `got` with the same value (objects only need the listed keys).
    fn has(got: &Value, want: &Value) -> bool {
        match (got, want) {
            (Value::Object(g), Value::Object(w)) => w.iter().all(|(k, wv)| g.get(k).is_some_and(|gv| has(gv, wv))),
            (Value::Array(g), Value::Array(w)) => g.len() == w.len() && g.iter().zip(w).all(|(a, b)| has(a, b)),
            _ => got == want,
        }
    }

    /// Replays a recorded ACP transcript: "agent" lines are fed in, "omnex" lines must be written in
    /// that order, "event" lines must be reported in that order, and "do" lines are your actions.
    fn replay(fixture: &str, mode: &str) -> (Arc<AcpProc>, Vec<Value>, Vec<Value>) {
        let (p, sink, got) = conn(mode, None);
        let mut want_out: Vec<Value> = Vec::new();
        let mut want_ev: Vec<Value> = Vec::new();
        for (n, l) in fixture.lines().enumerate().filter(|(_, l)| !l.trim().is_empty()) {
            let v: Value = serde_json::from_str(l).unwrap_or_else(|e| panic!("fixture line {}: {e}", n + 1));
            if let Some(a) = v.get("agent") {
                p.line(&a.to_string());
            } else if let Some(o) = v.get("omnex") {
                want_out.push(o.clone());
                let out = sink.lines();
                assert!(out.len() >= want_out.len(), "line {}: Omnex hasn't written {o} yet; wrote {out:#?}", n + 1);
                let i = want_out.len() - 1;
                assert!(has(&out[i], o), "line {}: wrote\n{}\nexpected\n{o}", n + 1, out[i]);
            } else if let Some(e) = v.get("event") {
                want_ev.push(e.clone());
            } else if let Some(d) = v.get("do").and_then(Value::as_str) {
                match d {
                    "send" => p.send(v["text"].as_str().unwrap()).unwrap(),
                    "answer" => {
                        let rid = got.lock().unwrap().iter().rev().find(|e| e["t"] == "ask").and_then(|e| e["rid"].as_str().map(str::to_string)).expect("a card to answer");
                        p.answer(&rid, v["allow"].as_bool().unwrap(), None).unwrap();
                    }
                    "cancel" => p.interrupt(),
                    "eof" => p.eof(v["code"].as_i64().map(|c| c as i32), v["tail"].as_str().unwrap_or("").to_string()),
                    other => panic!("unknown action {other}"),
                }
            }
        }
        let out = sink.lines();
        assert_eq!(out.len(), want_out.len(), "Omnex wrote more than the transcript shows: {out:#?}");
        let evs = got.lock().unwrap().clone();
        // The expected events appear in order (others, like more deltas, may sit between them).
        let mut i = 0;
        for w in &want_ev {
            match evs[i..].iter().position(|e| has(e, w)) {
                Some(k) => i += k + 1,
                None => panic!("event {w} not reported (in order); got {evs:#?}"),
            }
        }
        (p, out, evs)
    }

    #[test]
    fn replays_pi_asking_to_edit_and_continuing_after_allow() {
        let (p, _, evs) = replay(include_str!("acp_fixtures/pi-edit-approved.jsonl"), "ask");
        assert!(p.waiting().is_empty());
        assert_eq!(p.window(), Some(128_000), "the context window comes from usage_update");
        let ask = evs.iter().find(|e| e["t"] == "ask").unwrap();
        assert_eq!(ask["rid"], "atk-0", "card ids carry the process token");
        let res = evs.iter().find(|e| e["t"] == "result").unwrap();
        assert!(res["ms"].is_u64(), "the turn's time is reported like Claude's");
        assert!(!evs.iter().any(|e| e.get("delta").is_some_and(|d| d.as_str() == Some("The user wants one new file."))), "thoughts aren't shown as the answer");
    }

    #[test]
    fn replays_opencode_cancel_while_a_card_waits() {
        let (p, _, evs) = replay(include_str!("acp_fixtures/opencode-cancel.jsonl"), "ask");
        assert!(p.waiting().is_empty(), "Stop withdraws the card");
        let withdrawn = evs.iter().find(|e| e["t"] == "answer").unwrap();
        assert_eq!(withdrawn["rid"], "atk-7");
        assert_eq!(withdrawn["withdrawn"], true);
        assert!(p.answer("atk-7", true, None).is_err(), "a withdrawn card can't be answered from the phone later");
    }

    #[test]
    fn replays_gemini_dying_mid_answer() {
        let (p, _, evs) = replay(include_str!("acp_fixtures/gemini-dies.jsonl"), "ask");
        let err = evs.iter().find(|e| e["t"] == "error").unwrap();
        let text = err["text"].as_str().unwrap();
        assert!(text.contains("stopped in the middle of its answer") && text.contains("socket hang up"), "{text}");
        assert!(p.send("again").is_ok() || !p.alive(), "no panic after the end");
    }

    #[test]
    fn deny_answers_reject_and_the_note_follows_as_the_next_message() {
        let (p, sink, got) = conn("ask", None);
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentCapabilities":{}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s1"}}"#);
        p.send("go").unwrap();
        p.line(r#"{"jsonrpc":"2.0","id":"perm-1","method":"session/request_permission","params":{"sessionId":"s1","toolCall":{"toolCallId":"c","title":"rm -rf build","kind":"execute","rawInput":{"command":"rm -rf build"}},"options":[{"optionId":"y","name":"Yes","kind":"allow_once"},{"optionId":"n","name":"No","kind":"reject_once"}]}}"#);
        assert_eq!(p.waiting(), vec!["atk-perm-1".to_string()], "string ids work too");
        p.answer("atk-perm-1", false, Some("use cargo clean")).unwrap();
        let out = sink.lines();
        assert_eq!(out.last().unwrap()["result"]["outcome"], json!({"outcome": "selected", "optionId": "n"}));
        assert_eq!(out.last().unwrap()["id"], "perm-1");
        p.line(r#"{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}"#);
        let out = sink.lines();
        let next = out.last().unwrap();
        assert_eq!(next["method"], "session/prompt");
        assert_eq!(next["params"]["prompt"][0]["text"], "I said no to that step: use cargo clean");
        assert!(got.lock().unwrap().iter().any(|e| e["turn"] == true));
    }

    #[test]
    fn modes_decide_what_asks() {
        let perm = |kind: &str, id: u64| format!(r#"{{"jsonrpc":"2.0","id":{id},"method":"session/request_permission","params":{{"sessionId":"s","toolCall":{{"toolCallId":"c{id}","kind":"{kind}","title":"x"}},"options":[{{"optionId":"ok","kind":"allow_once"}},{{"optionId":"no","kind":"reject_once"}}]}}}}"#);
        let ready = |p: &AcpProc| {
            p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{}}}"#);
            p.line(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s"}}"#);
        };
        // Accept edits: edits go through by themselves, commands still ask.
        let (p, sink, _) = conn("acceptEdits", None);
        ready(&p);
        p.line(&perm("edit", 50));
        assert!(p.waiting().is_empty());
        assert_eq!(sink.lines().last().unwrap()["result"]["outcome"]["optionId"], "ok");
        p.line(&perm("execute", 51));
        assert_eq!(p.waiting().len(), 1);
        // A kind known only from the earlier tool_call counts too.
        p.line(r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"tool_call","toolCallId":"k1","title":"write a","kind":"edit"}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":52,"method":"session/request_permission","params":{"sessionId":"s","toolCall":{"toolCallId":"k1"},"options":[{"optionId":"ok","kind":"allow_once"}]}}"#);
        assert_eq!(p.waiting().len(), 1);
        // Auto: nothing asks. Ask: everything asks.
        let (p, _, _) = conn("auto", None);
        ready(&p);
        p.line(&perm("execute", 60));
        assert!(p.waiting().is_empty());
        let (p, _, _) = conn("ask", None);
        ready(&p);
        p.line(&perm("read", 70));
        assert_eq!(p.waiting().len(), 1);
    }

    #[test]
    fn plan_mode_uses_the_agents_plan_mode_or_the_plan_prompt() {
        // OpenCode has a plan mode: Omnex switches to it, and back to build on approval.
        let (p, sink, _) = conn("plan", None);
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s","modes":{"currentModeId":"build","availableModes":[{"id":"build","name":"build"},{"id":"plan","name":"plan"}]}}}"#);
        assert_eq!(sink.lines().last().unwrap()["params"], json!({"sessionId": "s", "modeId": "plan"}));
        p.send("think").unwrap();
        assert_eq!(sink.lines().last().unwrap()["params"]["prompt"][0]["text"], "think", "no prompt prefix with a real plan mode");
        p.set_mode("ask");
        assert_eq!(sink.lines().last().unwrap()["params"]["modeId"], "build");
        // Pi has no modes: the plan request goes in the prompt (like Codex).
        let (p, sink, _) = conn("plan", None);
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s"}}"#);
        p.send("think").unwrap();
        assert!(sink.lines().last().unwrap()["params"]["prompt"][0]["text"].as_str().unwrap().starts_with("Plan only for now"));
    }

    #[test]
    fn continuing_uses_session_load_when_the_agent_can() {
        let (p, sink, got) = conn("ask", Some("old-1"));
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{"loadSession":true}}}"#);
        assert_eq!(sink.lines()[1]["method"], "session/load");
        assert_eq!(sink.lines()[1]["params"]["sessionId"], "old-1");
        // History replay while loading isn't shown again as new.
        p.line(r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"old-1","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"earlier"}}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"result":null}"#);
        assert!(got.lock().unwrap().iter().any(|e| e["session"] == "old-1"));
        // Can't load: a new session, with a note.
        let (p, sink, got) = conn("ask", Some("old-1"));
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{"loadSession":true}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"error":{"code":-32002,"message":"Session not found"}}"#);
        assert_eq!(sink.lines()[2]["method"], "session/new");
        assert!(got.lock().unwrap().iter().any(|e| e["t"] == "note"));
        // No loadSession: straight to a new one.
        let (p, sink, _) = conn("ask", Some("old-1"));
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{"loadSession":false}}}"#);
        assert_eq!(sink.lines()[1]["method"], "session/new");
    }

    #[test]
    fn a_failed_start_ends_the_turn_with_a_sign_in_hint() {
        let (p, _, got) = conn("ask", None);
        p.send("hi").unwrap();
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{},"authMethods":[{"id":"login","name":"Login"}]}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"Authentication required"}}"#);
        let g = got.lock().unwrap();
        assert!(g.iter().any(|e| e["t"] == "error" && e["text"].as_str().unwrap().contains("sign in")));
        assert!(g.iter().any(|e| e["turn"] == false));
        assert!(!p.alive(), "a session that couldn't open ends its process");
    }

    #[test]
    fn unsupported_agent_requests_get_an_error_reply() {
        let (p, sink, _) = conn("ask", None);
        p.line(r#"{"jsonrpc":"2.0","id":9,"method":"fs/read_text_file","params":{"sessionId":"s","path":"/etc/passwd"}}"#);
        let r = sink.lines().last().unwrap().clone();
        assert_eq!(r["id"], 9);
        assert_eq!(r["error"]["code"], -32601);
        // Notifications and garbage are ignored without a reply.
        let n = sink.lines().len();
        p.line("not json");
        p.line(r#"{"jsonrpc":"2.0","method":"something/else","params":{}}"#);
        assert_eq!(sink.lines().len(), n);
    }

    #[test]
    fn omnex_ending_the_process_is_not_a_failed_turn() {
        let (p, _, got) = conn("ask", None);
        p.line(r#"{"jsonrpc":"2.0","id":1,"result":{"agentCapabilities":{}}}"#);
        p.line(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s"}}"#);
        p.send("go").unwrap();
        p.kill();
        p.eof(None, String::new());
        let g = got.lock().unwrap();
        assert!(!g.iter().any(|e| e.get("turn").is_some()), "Finish / Delete kill it: no failure");
        assert!(g.iter().any(|e| e.get("exit").is_some()));
    }

    #[test]
    fn the_agent_list_has_pi_opencode_and_gemini_and_merges_yours() {
        let s = shipped();
        let ids: Vec<&str> = s.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["pi", "opencode", "gemini"]);
        let pi = &s[0];
        assert_eq!(pi.name, "Pi");
        assert!(!pi.command.is_empty());
        assert!(pi.files.iter().any(|f| f.from == "pi/ask-first.ts"), "Pi ships with the kit's ask-first.ts");
        for f in s.iter().flat_map(|p| &p.files) {
            assert!(shipped_file(&f.from).is_some(), "{} is bundled", f.from);
        }
        assert_eq!(s[1].args, ["acp"]);
        let mine = vec![
            Preset { id: "pi".into(), name: "My Pi".into(), command: "C:/tools/pi-acp.cmd".into(), ..Default::default() },
            Preset { id: "gemini".into(), off: true, command: "gemini".into(), ..Default::default() },
            Preset { id: "goose".into(), command: "goose".into(), args: vec!["acp".into()], ..Default::default() },
            Preset { id: "bad id!".into(), command: "x".into(), ..Default::default() },
            Preset { id: "nocmd".into(), ..Default::default() },
        ];
        let m = merge(s, mine);
        let ids: Vec<&str> = m.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["pi", "opencode", "goose"]);
        assert_eq!(m[0].name, "My Pi");
        assert_eq!(m[2].name, "goose", "a missing name falls back to the id");
    }

    #[test]
    fn ask_mode_adds_the_ask_variables() {
        let pi = shipped().remove(0);
        let l = |mode: &str| Launch { preset: pi.clone(), bin: "pi-acp".into(), cwd: ".".into(), vars: vec![("FOO".into(), "1".into()), (" ".into(), "x".into())], mode: mode.into(), resume: None };
        let (_, env) = command_for(&l("ask"));
        assert!(env.contains(&("OMNEX_ASK_EDITS".into(), "1".into())));
        assert!(env.contains(&("OMNEX_MODE".into(), "ask".into())));
        assert!(env.contains(&("FOO".into(), "1".into())));
        assert!(!env.iter().any(|(k, _)| k.trim().is_empty()));
        let (_, env) = command_for(&l("acceptEdits"));
        assert!(!env.iter().any(|(k, _)| k == "OMNEX_ASK_EDITS"));
    }

    #[test]
    fn pi_files_land_in_the_session_folder_and_stay_out_of_git() {
        let dir = std::env::temp_dir().join(format!("omnex-acp-files-{}", super::super::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let has_git = super::super::git::git(&dir, &["init", "-q"]).is_ok();
        let pi = shipped().remove(0);
        let wrote = install_files(&pi, &dir);
        assert_eq!(wrote.len(), 2);
        let ask_first = std::fs::read_to_string(dir.join(".pi/extensions/omnex-ask-first.ts")).unwrap();
        assert_eq!(ask_first, include_str!("acp_files/pi/ask-first.ts"), "the kit's file, unchanged");
        assert!(install_files(&pi, &dir).is_empty(), "already there");
        if has_git {
            let status = super::super::git::git(&dir, &["status", "--porcelain", "--untracked-files=all"]).unwrap();
            assert!(!status.contains(".pi"), "excluded from Git: {status}");
        }
        // A file you put there yourself under another name is never replaced; paths can't escape.
        let mine = Preset { files: vec![FileCopy { from: "pi/ask-first.ts".into(), to: "../escape.ts".into() }, FileCopy { from: "pi/ask-first.ts".into(), to: "C:/x.ts".into() }], ..pi.clone() };
        assert!(install_files(&mine, &dir).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---------------------------------------------------------------- a real agent process (node)

    /// Pi can't run here, so a small node script speaks ACP like it (acp_fixtures/fake-agent.mjs).
    fn fake_launch(dir: &Path, mode: &str, die: bool) -> Option<Launch> {
        let Some(node) = find_command("node") else {
            eprintln!("node isn't installed: skipping the live ACP agent test");
            return None;
        };
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/code/acp_fixtures/fake-agent.mjs");
        let preset = Preset { id: "fake".into(), name: "Fake Pi".into(), command: node.display().to_string(), args: vec![script.display().to_string()], ..Default::default() };
        let vars = if die { vec![("FAKE_ACP_DIE".to_string(), "1".to_string())] } else { vec![] };
        Some(Launch { preset, bin: node, cwd: dir.to_path_buf(), vars, mode: mode.into(), resume: None })
    }

    /// A Code session driven by the real session code (on_out), as the app would run it.
    fn live_session(mode: &str, die: bool) -> Option<(String, PathBuf, Arc<AcpProc>)> {
        let c = super::super::test_init();
        let dir = std::env::temp_dir().join(format!("omnex-acp-live-{}", super::super::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let launch = fake_launch(&dir, mode, die)?;
        let id = super::super::new_id();
        let s = super::super::Session { id: id.clone(), env_id: "none".into(), title: "Fake task".into(), agent: "acp:fake".into(), mode: mode.into(), effort: "high".into(), status: "running".into(), cwd: dir.display().to_string(), ..Default::default() };
        c.state.lock().unwrap().sessions.push(s);
        let sid = id.clone();
        let p = AcpProc::spawn(launch, Arc::new(move |o| super::super::session::on_out(&sid, o))).unwrap();
        let r: Arc<dyn super::super::session::Runner> = p.clone();
        c.procs.lock().unwrap().insert(id.clone(), r);
        Some((id, dir, p))
    }

    fn wait_for(what: &str, f: impl Fn(&super::super::Session) -> bool, id: &str) -> super::super::Session {
        let c = super::super::test_init();
        // 60 s (was 20 s): the proof check after a turn ran past 20 s on a busy CI runner (PR #1, ubuntu).
        for _ in 0..1200 {
            let s = c.session(id).unwrap();
            if f(&s) {
                return s;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        panic!("timed out waiting for {what}: {:#?} log {:#?}", c.session(id).unwrap(), c.log(id));
    }

    #[test]
    fn live_agent_edits_a_file_only_after_the_phone_allows_it() {
        let Some((id, dir, p)) = live_session("ask", false) else { return };
        let c = super::super::test_init();
        super::super::session::send(&id, "Write hello.txt").unwrap();
        let s = wait_for("the permission card", |s| !s.pending.is_empty(), &id);
        assert_eq!(s.status, "waiting");
        assert_eq!(s.pending[0]["summary"], "Edit: hello.txt");
        assert!(!dir.join("hello.txt").exists(), "nothing is written before you allow it");
        // The phone's route: POST /v1/code {type: decide} → dispatch(remote = true).
        let rid = s.pending[0]["rid"].as_str().unwrap().to_string();
        super::super::dispatch(json!({"type": "decide", "id": id, "rid": rid, "allow": true}), true).unwrap();
        let s = wait_for("the turn to end and the proof check to run", |s| s.status == "idle" && s.proof.is_some(), &id);
        assert_eq!(std::fs::read_to_string(dir.join("hello.txt")).unwrap(), "hi from the fake agent\n");
        assert!(s.pending.is_empty());
        assert_eq!(s.agent_session.as_deref(), Some("fake-1"));
        assert_eq!(s.proof.as_ref().unwrap().state, "none", "N183: no check set, so it says No check instead of Done");
        assert!((s.context_pct.unwrap() - 1.2).abs() < 1e-9, "context from the agent's own window: {:?}", s.context_pct);
        assert!((s.cost_usd - 0.01).abs() < 1e-9);
        let log = c.log(&id);
        assert!(log.iter().any(|e| e["t"] == "answer" && e["allow"] == true));
        assert!(log.iter().any(|e| e["t"] == "toolResult" && e["ok"] == true));
        assert!(log.iter().any(|e| e["t"] == "result" && e["ok"] == true && e["ms"].is_u64()), "time shows like Claude's");
        assert!(log.iter().any(|e| e["t"] == "text" && e["text"] == "Wrote hello.txt."));
        p.kill();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn live_agent_that_dies_mid_answer_fails_the_session() {
        let Some((id, dir, _p)) = live_session("ask", true) else { return };
        let c = super::super::test_init();
        super::super::session::send(&id, "Write hello.txt").unwrap();
        let s = wait_for("the failure", |s| s.status == "failed", &id);
        assert!(s.pending.is_empty());
        wait_for("the process to be gone", |_| c.procs.lock().unwrap().get(&id).is_none_or(|p| !p.alive()), &id);
        let log = c.log(&id);
        let err = log.iter().find(|e| e["t"] == "error").expect("an error line").clone();
        let text = err["text"].as_str().unwrap();
        assert!(text.contains("Fake Pi stopped in the middle of its answer"), "{text}");
        assert!(log.iter().any(|e| e["t"] == "text" && e["text"].as_str().unwrap().contains("Halfway")), "the partial answer is kept");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn live_stop_withdraws_the_card_and_keeps_the_session() {
        let Some((id, dir, p)) = live_session("ask", false) else { return };
        super::super::session::send(&id, "Write hello.txt").unwrap();
        let s = wait_for("the permission card", |s| !s.pending.is_empty(), &id);
        let rid = s.pending[0]["rid"].as_str().unwrap().to_string();
        super::super::session::stop(&id).unwrap();
        let s = wait_for("stopped", |s| s.status == "stopped" && s.pending.is_empty(), &id);
        assert!(s.waiting.is_none());
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(!dir.join("hello.txt").exists(), "a stopped request never writes");
        assert!(p.alive(), "Stop ends the turn, not the agent");
        assert!(super::super::dispatch(json!({"type": "decide", "id": id, "rid": rid, "allow": true}), true).is_err(), "the old card can't be answered later");
        p.kill();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_commands_by_full_path_only_when_they_exist() {
        assert!(find_command("").is_none());
        assert!(find_command("/definitely/not/here/pi-acp").is_none());
        let exe = std::env::current_exe().unwrap();
        assert_eq!(find_command(&exe.display().to_string()), Some(exe));
    }
}
