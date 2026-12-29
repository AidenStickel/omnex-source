//! 5.10 (N143, N147): one live Claude Code or Codex process per Code session.
//!
//! Claude Code runs in print mode with stream-json in and out and `--permission-prompt-tool stdio`, so
//! every permission prompt (and the plan approval and its questions) arrives here as a `can_use_tool`
//! control request that Omnex answers. Codex runs as `codex app-server` (JSON-RPC over stdio) and asks
//! for approval with `item/commandExecution/requestApproval` and `item/fileChange/requestApproval`.
//! Both are turned into the same small event shapes (see `Out`) for the Code page, the phone and the
//! server PC link.
use crate::error::{AppError, AppResult};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Agent {
    Claude,
    Codex,
}

impl Agent {
    pub fn parse(s: &str) -> Agent {
        if s == "codex" { Agent::Codex } else { Agent::Claude }
    }
    pub fn id(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "Claude Code",
            Agent::Codex => "Codex",
        }
    }
    pub fn tool(self) -> crate::providers::cli::Tool {
        match self {
            Agent::Claude => crate::providers::cli::Tool::Claude,
            Agent::Codex => crate::providers::cli::Tool::Codex,
        }
    }
    pub fn provider(self) -> &'static str {
        match self {
            Agent::Claude => "claude-cli",
            Agent::Codex => "codex-cli",
        }
    }
}

/// How to start a session's process.
pub struct Spec {
    pub agent: Agent,
    pub bin: PathBuf,
    pub cwd: PathBuf,
    /// Environment variables from the Omnex environment.
    pub vars: Vec<(String, String)>,
    /// CLAUDE_CONFIG_DIR / CODEX_HOME for a chosen account (None = this computer's sign-in).
    pub home: Option<(String, String)>,
    /// plan | ask | acceptEdits | auto
    pub mode: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    /// Claude session id or Codex thread id to continue.
    pub resume: Option<String>,
    /// Side chat: a fork of `resume`.
    pub fork: bool,
    pub add_dirs: Vec<String>,
    /// 5.10.1: Claude Code `--disallowedTools` entries (skills and connectors off in this environment).
    pub deny: Vec<String>,
    /// 5.10.1: Codex `-c key=value` overrides.
    pub codex_config: Vec<String>,
    /// 5.10.1: extra Codex skills roots (the environment's own skills).
    pub skill_roots: Vec<String>,
    /// 5.11: Claude Code `--mcp-config` (the Omnex browser tools).
    pub mcp_config: Option<String>,
    /// 5.14 (N181): Home sessions: the Home AI preset (Claude Code only). None = Cloud.
    pub home_ai: Option<super::home::HomeAi>,
}

/// One change to the child process's environment, applied in order.
#[derive(Debug, Clone, PartialEq)]
pub enum EnvOp {
    Remove(String),
    Set(String, String),
}

/// The environment a session's process starts with, in order: Omnex removes the cloud settings it
/// always removes; a Home session also loses every other cloud sign-in or key; then the account
/// folder, the environment's variables (a Home session skips cloud ones), and last the Home AI preset.
pub fn env_ops(spec: &Spec) -> Vec<EnvOp> {
    let home = spec.home_ai.as_ref().filter(|_| spec.agent == Agent::Claude);
    let mut ops: Vec<EnvOp> = spec.agent.tool().strip_env().iter().map(|k| EnvOp::Remove(k.to_string())).collect();
    if home.is_some() {
        for (k, _) in std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v))) {
            if super::home::is_cloud_key(&k) {
                ops.push(EnvOp::Remove(k));
            }
        }
        for k in ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "ANTHROPIC_CUSTOM_HEADERS", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_SECURESTORAGE_CONFIG_DIR", "CLAUDE_CONFIG_DIR", "AWS_BEARER_TOKEN_BEDROCK", "OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"] {
            ops.push(EnvOp::Remove(k.into()));
        }
    }
    if let Some((k, v)) = &spec.home {
        ops.push(EnvOp::Set(k.clone(), v.clone()));
        if spec.agent == Agent::Claude {
            ops.push(EnvOp::Remove("CLAUDE_SECURESTORAGE_CONFIG_DIR".into()));
            ops.push(EnvOp::Remove("CLAUDE_CODE_OAUTH_TOKEN".into()));
        }
    }
    for (k, v) in &spec.vars {
        let k = k.trim();
        if k.is_empty() || (home.is_some() && super::home::is_cloud_key(k)) {
            continue;
        }
        ops.push(EnvOp::Set(k.to_string(), v.clone()));
    }
    if let Some(h) = home {
        ops.extend(h.vars().into_iter().map(|(k, v)| EnvOp::Set(k, v)));
    }
    ops
}

/// Applies `env_ops` to a command.
pub fn apply_env(c: &mut Command, spec: &Spec) {
    for op in env_ops(spec) {
        match op {
            EnvOp::Remove(k) => {
                c.env_remove(k);
            }
            EnvOp::Set(k, v) => {
                c.env(k, v);
            }
        }
    }
}

/// What the process reports. `Event` values are stored in the session's log.
pub enum Out {
    Event(Value),
    Delta(String),
    /// Characters of the model's thinking (the Code page's progress card counts them; never stored).
    Thinking(usize),
    /// The agent's own session id (Claude) or thread id (Codex).
    AgentSession(String),
    /// A turn ended (ok = no error).
    Turn { ok: bool, cost: Option<f64> },
    /// Tokens: context in use and output so far, plus the context window when known.
    Usage { context: u64, output: u64 },
    /// Plan usage percent (5-hour window) when the agent reports it.
    Plan(f64),
    /// The plan or account ran out mid-task.
    Limit(String),
    Exit(Option<i32>, String),
}

pub type OnOut = Arc<dyn Fn(Out) + Send + Sync>;

/// A permission prompt waiting for an answer.
#[derive(Clone)]
struct Ask {
    /// Claude: request id string. Codex: the JSON-RPC id as sent.
    rpc: Value,
    kind: String,
    input: Value,
}

pub struct Proc {
    agent: Agent,
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    alive: Arc<AtomicBool>,
    asks: Arc<Mutex<HashMap<String, Ask>>>,
    /// Codex: thread id, active turn id, next JSON-RPC id, turns waiting for the thread.
    codex: Arc<Mutex<CodexSt>>,
    next: AtomicU64,
    /// 5.12: per-process token in Codex prompt ids (Codex numbers requests from 0 in every process, so
    /// an id alone could match an older prompt from a previous process).
    token: String,
}

#[derive(Default)]
struct CodexSt {
    thread: Option<String>,
    turn: Option<String>,
    ready: bool,
    queue: Vec<String>,
    approval: String,
    effort: Option<String>,
    model: Option<String>,
    plan_mode: bool,
    /// Extra skills roots, sent once before the thread starts.
    skill_roots: Vec<String>,
    /// 5.12: Accept edits: Omnex accepts file-change approvals by itself.
    auto_edits: bool,
    /// 5.12: the sandbox the thread runs with, and the one the current mode wants.
    sandbox_now: String,
    sandbox_want: String,
}

fn hidden(c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let _ = c;
}

/// 5.12: lines of a pipe, decoded leniently: a line that isn't valid UTF-8 (a tool's cp1252 output)
/// no longer ends reading, which used to fill the pipe and freeze the agent.
pub fn lossy_lines<R: std::io::Read>(r: R) -> impl Iterator<Item = String> {
    let mut r = BufReader::new(r);
    std::iter::from_fn(move || {
        let mut buf = Vec::new();
        match r.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => None,
            Ok(_) => {
                while buf.last().is_some_and(|b| *b == b'\n' || *b == b'\r') {
                    buf.pop();
                }
                Some(String::from_utf8_lossy(&buf).into_owned())
            }
        }
    })
}

/// Claude Code's permission mode for an Omnex mode.
pub fn claude_mode(mode: &str) -> &'static str {
    match mode {
        "plan" => "plan",
        "acceptEdits" => "acceptEdits",
        "auto" => "bypassPermissions",
        _ => "manual",
    }
}

/// Codex approval policy for an Omnex mode. 5.12: Accept edits is "untrusted" too (Codex asks before
/// commands); Omnex itself accepts its file-change requests (see `CodexSt::auto_edits`). "on-request"
/// let Codex run commands without asking.
pub fn codex_approval(mode: &str) -> &'static str {
    match mode {
        "auto" => "never",
        _ => "untrusted",
    }
}

/// Codex sandbox for an Omnex mode, as thread/start names it.
pub fn codex_sandbox(mode: &str) -> &'static str {
    if mode == "auto" { "danger-full-access" } else { "workspace-write" }
}

/// 5.12: the same sandbox as a turn/start `sandboxPolicy` (sent when the mode changed mid-thread).
fn codex_sandbox_policy(sandbox: &str) -> Value {
    if sandbox == "danger-full-access" { json!({"type": "dangerFullAccess"}) } else { json!({"type": "workspaceWrite"}) }
}

/// The text a Codex turn starts with in Plan mode (Codex has no separate plan tool here).
pub const CODEX_PLAN_PREFIX: &str = "Plan only for now: do not change any files or run commands that change anything. Reply with a short numbered plan (one step per line) and wait for my approval.\n\n";

pub fn claude_args(s: &Spec) -> Vec<String> {
    let mut a: Vec<String> = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-prompt-tool",
        "stdio",
        "--permission-mode",
        claude_mode(&s.mode),
    ]
    .iter()
    .map(|x| x.to_string())
    .collect();
    if s.mode == "auto" {
        a.push("--allow-dangerously-skip-permissions".into());
    }
    // 5.14 (N181): a Home session gets its model and effort from the Home AI preset, never as flags.
    if let Some(m) = s.model.as_deref().filter(|m| !m.is_empty() && *m != "smart" && s.home_ai.is_none()) {
        a.extend(["--model".into(), m.to_string()]);
    }
    if let Some(e) = s.effort.as_deref().filter(|e| ["low", "medium", "high", "xhigh", "max"].contains(e) && s.home_ai.is_none()) {
        a.extend(["--effort".into(), e.to_string()]);
    }
    if let Some(r) = s.resume.as_deref().filter(|r| !r.is_empty()) {
        a.extend(["--resume".into(), r.to_string()]);
        if s.fork {
            a.push("--fork-session".into());
        }
    }
    for d in &s.add_dirs {
        a.extend(["--add-dir".into(), d.clone()]);
    }
    if let Some(m) = &s.mcp_config {
        a.extend(["--mcp-config".into(), m.clone()]);
    }
    if !s.deny.is_empty() {
        a.push("--disallowedTools".into());
        a.extend(s.deny.iter().cloned());
    }
    a
}

/// Codex's command line: `app-server` plus the environment's config overrides.
pub fn codex_args(s: &Spec) -> Vec<String> {
    let mut a = vec!["app-server".to_string()];
    for kv in &s.codex_config {
        a.extend(["-c".into(), kv.clone()]);
    }
    a
}

/// One readable line for a tool call.
pub fn tool_summary(name: &str, input: &Value) -> String {
    crate::approvals::summary(name, input)
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        return s.to_string();
    }
    let mut t: String = s.chars().take(n).collect();
    t.push('…');
    t
}

fn text_of(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|p| p.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// Words that mean the plan or account ran out.
pub fn looks_like_limit(s: &str) -> bool {
    let l = s.to_lowercase();
    ["usage limit", "rate limit reached", "limit reached", "out of usage", "you've hit your limit", "you have hit your", "quota exceeded", "insufficient_quota"].iter().any(|k| l.contains(k))
}

impl Proc {
    pub fn spawn(spec: Spec, on: OnOut) -> AppResult<Arc<Proc>> {
        if spec.home_ai.is_some() && spec.agent != Agent::Claude {
            return Err(AppError::Invalid("Home AI works with Claude Code.".into()));
        }
        let mut c = Command::new(&spec.bin);
        apply_env(&mut c, &spec);
        c.current_dir(&spec.cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        match spec.agent {
            Agent::Claude => {
                c.args(claude_args(&spec));
            }
            Agent::Codex => {
                c.args(codex_args(&spec));
            }
        }
        hidden(&mut c);
        let mut child = c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start {}: {e}", spec.agent.name())))?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().ok_or_else(|| AppError::Invalid("No output from the agent.".into()))?;
        let stderr = child.stderr.take();
        let p = Arc::new(Proc {
            agent: spec.agent,
            stdin: Mutex::new(stdin),
            child: Mutex::new(Some(child)),
            alive: Arc::new(AtomicBool::new(true)),
            asks: Arc::new(Mutex::new(HashMap::new())),
            codex: Arc::new(Mutex::new(CodexSt {
                approval: codex_approval(&spec.mode).into(),
                effort: spec.effort.clone(),
                model: spec.model.clone().filter(|m| !m.is_empty() && m != "smart"),
                plan_mode: spec.mode == "plan",
                skill_roots: spec.skill_roots.clone(),
                auto_edits: spec.mode == "acceptEdits",
                sandbox_now: codex_sandbox(&spec.mode).into(),
                sandbox_want: codex_sandbox(&spec.mode).into(),
                ..Default::default()
            })),
            next: AtomicU64::new(10),
            token: uuid::Uuid::new_v4().simple().to_string()[..6].to_string(),
        });
        // stderr: keep the tail for the exit report.
        let tail = Arc::new(Mutex::new(String::new()));
        if let Some(e) = stderr {
            let tail = tail.clone();
            std::thread::spawn(move || {
                for line in lossy_lines(e) {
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
        {
            let p2 = p.clone();
            let on2 = on.clone();
            std::thread::spawn(move || {
                let mut st = ReadSt::default();
                for line in lossy_lines(stdout) {
                    let line = line.trim();
                    if line.is_empty() {
                        continue;
                    }
                    let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
                    match p2.agent {
                        Agent::Claude => p2.claude_line(&v, &mut st, &on2),
                        Agent::Codex => p2.codex_line(&v, &mut st, &on2),
                    }
                }
                p2.alive.store(false, Ordering::SeqCst);
                let code = p2.wait_exit();
                let t = tail.lock().map(|t| t.clone()).unwrap_or_default();
                if looks_like_limit(&t) {
                    on2(Out::Limit(clip(t.trim(), 300)));
                }
                on2(Out::Exit(code, t));
            });
        }
        match spec.agent {
            Agent::Claude => {
                p.write(&json!({"type": "control_request", "request_id": "omnex-init", "request": {"subtype": "initialize", "hooks": null}}));
            }
            Agent::Codex => {
                p.write(&json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"clientInfo": {"name": "omnex", "title": "Omnex", "version": env!("CARGO_PKG_VERSION")}}}));
                let mut params = json!({
                    "cwd": spec.cwd.display().to_string(),
                    "approvalPolicy": codex_approval(&spec.mode),
                    "sandbox": codex_sandbox(&spec.mode),
                });
                if let Some(m) = spec.model.as_deref().filter(|m| !m.is_empty() && *m != "smart") {
                    params["model"] = json!(m);
                }
                let method = match spec.resume.as_deref().filter(|r| !r.is_empty()) {
                    Some(r) if spec.fork => {
                        params = json!({"threadId": r});
                        "thread/fork"
                    }
                    Some(r) => {
                        params["threadId"] = json!(r);
                        "thread/resume"
                    }
                    None => "thread/start",
                };
                // Sent after the initialize reply (see codex_line).
                p.codex.lock().unwrap_or_else(|e| e.into_inner()).queue.insert(0, format!("\u{0}{method}\u{0}{params}"));
            }
        }
        Ok(p)
    }

    pub fn alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    /// 5.12: waits for the process to end without holding the child lock while it waits, so Stop,
    /// Finish and Delete (which need that lock to kill it) never hang behind this.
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
        // Output closed a minute ago but it still runs: end it.
        if let Some(c) = self.child.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            kill_tree(c);
            return c.try_wait().ok().flatten().and_then(|s| s.code());
        }
        None
    }

    fn write(&self, v: &Value) -> bool {
        let mut g = self.stdin.lock().unwrap_or_else(|e| e.into_inner());
        let Some(w) = g.as_mut() else { return false };
        let mut line = v.to_string();
        line.push('\n');
        w.write_all(line.as_bytes()).and_then(|_| w.flush()).is_ok()
    }

    fn rpc_id(&self) -> u64 {
        self.next.fetch_add(1, Ordering::SeqCst)
    }

    /// Sends a message from you. Codex messages wait for the thread and any running turn.
    pub fn send(&self, text: &str) -> AppResult<()> {
        match self.agent {
            Agent::Claude => {
                let ok = self.write(&json!({"type": "user", "message": {"role": "user", "content": text}, "parent_tool_use_id": null}));
                if ok { Ok(()) } else { Err(AppError::Invalid("The session has stopped. Send again to restart it.".into())) }
            }
            Agent::Codex => {
                let mut st = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                if !st.ready || st.turn.is_some() {
                    st.queue.push(text.to_string());
                    return Ok(());
                }
                let msg = self.codex_turn(&mut st, text);
                drop(st);
                if self.write(&msg) { Ok(()) } else { Err(AppError::Invalid("The session has stopped. Send again to restart it.".into())) }
            }
        }
    }

    fn codex_turn(&self, st: &mut CodexSt, text: &str) -> Value {
        let thread = st.thread.clone().unwrap_or_default();
        let body = if st.plan_mode { format!("{CODEX_PLAN_PREFIX}{text}") } else { text.to_string() };
        let mut params = json!({"threadId": thread, "input": [{"type": "text", "text": body}], "approvalPolicy": st.approval});
        // 5.12: a mode switch mid-thread changes the sandbox too (it holds for later turns).
        if st.sandbox_want != st.sandbox_now {
            params["sandboxPolicy"] = codex_sandbox_policy(&st.sandbox_want);
            st.sandbox_now = st.sandbox_want.clone();
        }
        if let Some(e) = st.effort.as_deref().filter(|e| ["low", "medium", "high", "xhigh"].contains(e)) {
            params["effort"] = json!(e);
        }
        if let Some(m) = &st.model {
            params["model"] = json!(m);
        }
        st.turn = Some(String::new()); // busy until turn/started names it
        json!({"jsonrpc": "2.0", "id": self.rpc_id(), "method": "turn/start", "params": params})
    }

    /// Answers a waiting prompt. `input` replaces the tool input (an edited plan, or answers).
    pub fn answer(&self, rid: &str, allow: bool, input: Option<Value>, message: Option<&str>) -> AppResult<()> {
        let ask = self.asks.lock().unwrap_or_else(|e| e.into_inner()).remove(rid).ok_or_else(|| AppError::Invalid("That request already ended.".into()))?;
        let ok = match self.agent {
            Agent::Claude => {
                let response = if allow {
                    json!({"behavior": "allow", "updatedInput": input.unwrap_or(ask.input)})
                } else {
                    json!({"behavior": "deny", "message": message.unwrap_or("Denied from Omnex.")})
                };
                self.write(&json!({"type": "control_response", "response": {"subtype": "success", "request_id": ask.rpc, "response": response}}))
            }
            Agent::Codex => {
                let _ = ask.kind;
                let decision = if allow { "accept" } else { "decline" };
                self.write(&json!({"jsonrpc": "2.0", "id": ask.rpc, "result": {"decision": decision}}))
            }
        };
        if ok { Ok(()) } else { Err(AppError::Invalid("The session has stopped.".into())) }
    }

    /// Prompts still waiting (tests).
    #[cfg(test)]
    pub fn waiting(&self) -> usize {
        self.asks.lock().map(|a| a.len()).unwrap_or(0)
    }

    /// Changes the mode for the next steps.
    pub fn set_mode(&self, mode: &str) {
        match self.agent {
            Agent::Claude => {
                let id = format!("omnex-mode-{}", self.rpc_id());
                self.write(&json!({"type": "control_request", "request_id": id, "request": {"subtype": "set_permission_mode", "mode": claude_mode(mode)}}));
            }
            Agent::Codex => {
                let mut st = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                st.approval = codex_approval(mode).into();
                st.plan_mode = mode == "plan";
                st.auto_edits = mode == "acceptEdits";
                st.sandbox_want = codex_sandbox(mode).into();
            }
        }
    }

    /// Stops the current turn (the session stays open).
    pub fn interrupt(&self) {
        match self.agent {
            Agent::Claude => {
                let id = format!("omnex-int-{}", self.rpc_id());
                self.write(&json!({"type": "control_request", "request_id": id, "request": {"subtype": "interrupt"}}));
            }
            Agent::Codex => {
                let st = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                if let (Some(t), Some(turn)) = (st.thread.clone(), st.turn.clone().filter(|t| !t.is_empty())) {
                    drop(st);
                    let id = self.rpc_id();
                    self.write(&json!({"jsonrpc": "2.0", "id": id, "method": "turn/interrupt", "params": {"threadId": t, "turnId": turn}}));
                }
            }
        }
    }

    /// Ends the process and its children.
    pub fn kill(&self) {
        self.alive.store(false, Ordering::SeqCst);
        *self.stdin.lock().unwrap_or_else(|e| e.into_inner()) = None;
        if let Some(c) = self.child.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            kill_tree(c);
        }
    }

    fn ask(&self, rid: String, rpc: Value, kind: &str, input: Value, ev: Value, on: &OnOut) {
        self.asks.lock().unwrap_or_else(|e| e.into_inner()).insert(rid, Ask { rpc, kind: kind.into(), input });
        on(Out::Event(ev));
    }

    fn claude_line(&self, v: &Value, st: &mut ReadSt, on: &OnOut) {
        let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
        match ty {
            "system" => {
                if v.get("subtype").and_then(Value::as_str) == Some("init") {
                    if let Some(s) = v.get("session_id").and_then(Value::as_str) {
                        on(Out::AgentSession(s.to_string()));
                    }
                    if let Some(m) = v.get("model").and_then(Value::as_str) {
                        st.model = m.to_string();
                    }
                }
            }
            "stream_event" => {
                let e = &v["event"];
                if e.get("type").and_then(Value::as_str) == Some("content_block_delta") {
                    match e["delta"].get("type").and_then(Value::as_str) {
                        Some("text_delta") => {
                            if let Some(t) = e["delta"].get("text").and_then(Value::as_str) {
                                on(Out::Delta(t.to_string()));
                            }
                        }
                        Some("thinking_delta") => {
                            if let Some(t) = e["delta"].get("thinking").and_then(Value::as_str) {
                                on(Out::Thinking(t.chars().count()));
                            }
                        }
                        _ => {}
                    }
                }
            }
            "assistant" => {
                let m = &v["message"];
                if let Some(parts) = m.get("content").and_then(Value::as_array) {
                    for p in parts {
                        match p.get("type").and_then(Value::as_str) {
                            Some("text") => {
                                let t = p.get("text").and_then(Value::as_str).unwrap_or("").to_string();
                                if !t.trim().is_empty() {
                                    on(Out::Event(json!({"t": "text", "text": t})));
                                }
                            }
                            Some("tool_use") => {
                                let name = p.get("name").and_then(Value::as_str).unwrap_or("tool");
                                let input = p.get("input").cloned().unwrap_or(Value::Null);
                                let mut ev = json!({"t": "tool", "id": p.get("id"), "name": name, "summary": clip(&tool_summary(name, &input), 300)});
                                if name == "TodoWrite" {
                                    ev["todos"] = input.get("todos").cloned().unwrap_or(Value::Null);
                                }
                                on(Out::Event(ev));
                            }
                            _ => {}
                        }
                    }
                }
                if let Some(u) = m.get("usage") {
                    let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
                    let ctx = n("input_tokens") + n("cache_read_input_tokens") + n("cache_creation_input_tokens");
                    if ctx > 0 {
                        st.output += n("output_tokens");
                        on(Out::Usage { context: ctx, output: st.output });
                    }
                }
            }
            "user" => {
                if let Some(parts) = v["message"].get("content").and_then(Value::as_array) {
                    for p in parts {
                        if p.get("type").and_then(Value::as_str) == Some("tool_result") {
                            let out = text_of(p.get("content").unwrap_or(&Value::Null));
                            let err = p.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                            on(Out::Event(json!({"t": "toolResult", "id": p.get("tool_use_id"), "ok": !err, "text": clip(&out, 2000)})));
                        }
                    }
                }
            }
            "control_request" => {
                let r = &v["request"];
                if r.get("subtype").and_then(Value::as_str) != Some("can_use_tool") {
                    return;
                }
                let rid = v.get("request_id").and_then(Value::as_str).unwrap_or("").to_string();
                let tool = r.get("tool_name").and_then(Value::as_str).unwrap_or("tool").to_string();
                let input = r.get("input").cloned().unwrap_or(Value::Null);
                let (kind, ev) = match tool.as_str() {
                    "ExitPlanMode" => ("plan", json!({"t": "ask", "rid": rid, "kind": "plan", "tool": tool, "plan": input.get("plan").and_then(Value::as_str).unwrap_or("")})),
                    "AskUserQuestion" => ("question", json!({"t": "ask", "rid": rid, "kind": "question", "tool": tool, "questions": input.get("questions").cloned().unwrap_or(json!([]))})),
                    _ => ("permission", json!({"t": "ask", "rid": rid, "kind": "permission", "tool": tool, "summary": clip(&tool_summary(&tool, &input), 400)})),
                };
                self.ask(rid.clone(), json!(rid), kind, input, ev, on);
            }
            "rate_limit_event" => {
                let i = &v["rate_limit_info"];
                if let Some(u) = i["unifiedWindows"]["five_hour"].get("utilization").and_then(Value::as_f64) {
                    on(Out::Plan(u * 100.0));
                }
                if i.get("status").and_then(Value::as_str).is_some_and(|s| s != "allowed" && s != "allowed_warning") {
                    on(Out::Limit("Claude Code reached its usage limit.".into()));
                }
            }
            "result" => {
                let is_err = v.get("is_error").and_then(Value::as_bool).unwrap_or(false) || v.get("subtype").and_then(Value::as_str) != Some("success");
                let text = v.get("result").and_then(Value::as_str).unwrap_or("").to_string();
                let cost = v.get("total_cost_usd").and_then(Value::as_f64);
                if is_err && looks_like_limit(&text) {
                    on(Out::Limit(clip(&text, 300)));
                }
                on(Out::Event(json!({"t": "result", "ok": !is_err, "cost": cost, "ms": v.get("duration_ms"), "error": if is_err { json!(clip(&text, 600)) } else { Value::Null }})));
                on(Out::Turn { ok: !is_err, cost });
            }
            _ => {}
        }
    }

    fn codex_line(&self, v: &Value, st: &mut ReadSt, on: &OnOut) {
        let method = v.get("method").and_then(Value::as_str);
        let has_id = v.get("id").is_some_and(|i| !i.is_null());
        // Replies to our requests.
        if method.is_none() && has_id {
            let id = v["id"].as_u64().unwrap_or(0);
            if let Some(e) = v.get("error") {
                let msg = e.get("message").and_then(Value::as_str).unwrap_or("Codex reported an error.").to_string();
                if looks_like_limit(&msg) {
                    on(Out::Limit(clip(&msg, 300)));
                }
                on(Out::Event(json!({"t": "error", "text": clip(&msg, 600)})));
                // 5.12: a failed thread start/resume or turn start ends the turn (the session no longer
                // shows "working" forever or holds a parallel slot). A failed thread start can't take
                // messages, so its process ends; sending again starts a new one.
                if id == 1 || id == 2 {
                    {
                        let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                        c.queue.clear();
                        c.turn = None;
                    }
                    on(Out::Turn { ok: false, cost: None });
                    self.kill();
                } else if id >= 10 {
                    let was_starting = {
                        let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                        let starting = c.turn.as_deref() == Some("");
                        if starting {
                            c.turn = None;
                            // Messages behind the rejected turn would fail the same way.
                            c.queue.retain(|q| q.starts_with('\u{0}'));
                        }
                        starting
                    };
                    if was_starting {
                        on(Out::Turn { ok: false, cost: None });
                    }
                }
                return;
            }
            let r = &v["result"];
            if id == 1 {
                // initialize → initialized, then start or resume the thread.
                self.write(&json!({"jsonrpc": "2.0", "method": "initialized", "params": {}}));
                let (first, roots) = {
                    let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                    let first = if c.queue.first().is_some_and(|q| q.starts_with('\u{0}')) { Some(c.queue.remove(0)) } else { None };
                    (first, std::mem::take(&mut c.skill_roots))
                };
                // The environment's own skills, before the thread starts (id 3; its empty reply is ignored).
                if !roots.is_empty() {
                    self.write(&json!({"jsonrpc": "2.0", "id": 3, "method": "skills/extraRoots/set", "params": {"extraRoots": roots}}));
                }
                if let Some(f) = first {
                    let mut it = f.trim_start_matches('\u{0}').splitn(2, '\u{0}');
                    let m = it.next().unwrap_or("thread/start").to_string();
                    let params: Value = serde_json::from_str(it.next().unwrap_or("{}")).unwrap_or(json!({}));
                    self.write(&json!({"jsonrpc": "2.0", "id": 2, "method": m, "params": params}));
                }
                return;
            }
            if id == 2 {
                if let Some(t) = r["thread"].get("id").and_then(Value::as_str) {
                    on(Out::AgentSession(t.to_string()));
                    let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                    c.thread = Some(t.to_string());
                    c.ready = true;
                    if !c.queue.is_empty() && c.turn.is_none() {
                        let text = c.queue.remove(0);
                        let msg = self.codex_turn(&mut c, &text);
                        drop(c);
                        self.write(&msg);
                    }
                }
                return;
            }
            if let Some(t) = r["turn"].get("id").and_then(Value::as_str) {
                self.codex.lock().unwrap_or_else(|e| e.into_inner()).turn = Some(t.to_string());
            }
            return;
        }
        let Some(method) = method else { return };
        let p = &v["params"];
        // Requests from Codex (approvals).
        if has_id {
            let rpc = v["id"].clone();
            let rid = format!("x{}-{}", self.token, rpc.to_string().trim_matches('"'));
            match method {
                "item/commandExecution/requestApproval" | "execCommandApproval" => {
                    let cmd = p.get("command").map(|c| match c {
                        Value::Array(a) => a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "),
                        other => other.as_str().unwrap_or("").to_string(),
                    }).unwrap_or_default();
                    let ev = json!({"t": "ask", "rid": rid, "kind": "permission", "tool": "Bash", "summary": clip(&format!("Bash: {}", tidy_command(&cmd)), 400), "reason": p.get("reason")});
                    self.ask(rid.clone(), rpc, "permission", p.clone(), ev, on);
                }
                "item/fileChange/requestApproval" | "applyPatchApproval" => {
                    let mut files: Vec<String> = p.get("fileChanges").or_else(|| p.get("changes")).and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default();
                    if files.is_empty()
                        && let Some(f) = p.get("itemId").and_then(Value::as_str).and_then(|i| st.changes.get(i)) {
                            files = f.clone();
                        }
                    let what = if files.is_empty() { p.get("reason").and_then(Value::as_str).unwrap_or("change files").to_string() } else { files.join(", ") };
                    // 5.12: Accept edits: file changes are accepted without asking (commands still ask).
                    if self.codex.lock().unwrap_or_else(|e| e.into_inner()).auto_edits {
                        self.write(&json!({"jsonrpc": "2.0", "id": rpc, "result": {"decision": "accept"}}));
                        return;
                    }
                    let ev = json!({"t": "ask", "rid": rid, "kind": "permission", "tool": "Edit", "summary": clip(&format!("Edit: {what}"), 400)});
                    self.ask(rid.clone(), rpc, "permission", p.clone(), ev, on);
                }
                "item/permissions/requestApproval" => {
                    let ev = json!({"t": "ask", "rid": rid, "kind": "permission", "tool": "Permissions", "summary": clip(&format!("More access: {}", p.get("reason").and_then(Value::as_str).unwrap_or("wider sandbox")), 400)});
                    self.ask(rid.clone(), rpc, "permission", p.clone(), ev, on);
                }
                _ => {
                    // Anything else we can't answer: decline so the turn doesn't hang.
                    self.write(&json!({"jsonrpc": "2.0", "id": rpc, "error": {"code": -32601, "message": "Not supported by Omnex."}}));
                }
            }
            return;
        }
        match method {
            "item/started" => {
                let it = &p["item"];
                if it.get("type").and_then(Value::as_str) == Some("fileChange") {
                    let files: Vec<String> = it.get("changes").and_then(Value::as_array).map(|a| a.iter().filter_map(|c| c.get("path").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default();
                    if let Some(id) = it.get("id").and_then(Value::as_str) {
                        st.changes.insert(id.to_string(), files);
                    }
                }
            }
            "thread/started" => {
                if let Some(t) = p["thread"].get("id").and_then(Value::as_str) {
                    on(Out::AgentSession(t.to_string()));
                }
            }
            "turn/started" => {
                if let Some(t) = p["turn"].get("id").and_then(Value::as_str) {
                    self.codex.lock().unwrap_or_else(|e| e.into_inner()).turn = Some(t.to_string());
                }
            }
            "item/agentMessage/delta" => {
                if let Some(d) = p.get("delta").and_then(Value::as_str) {
                    on(Out::Delta(d.to_string()));
                }
            }
            "item/completed" => {
                let it = &p["item"];
                match it.get("type").and_then(Value::as_str) {
                    Some("agentMessage") => {
                        let t = it.get("text").and_then(Value::as_str).unwrap_or("");
                        if !t.trim().is_empty() {
                            on(Out::Event(json!({"t": "text", "text": t})));
                        }
                    }
                    Some("commandExecution") => {
                        let cmd = it.get("command").and_then(Value::as_str).unwrap_or("");
                        let id = it.get("id").cloned().unwrap_or(Value::Null);
                        on(Out::Event(json!({"t": "tool", "id": id, "name": "Bash", "summary": clip(&format!("Bash: {}", tidy_command(cmd)), 300)})));
                        let out = it.get("aggregatedOutput").and_then(Value::as_str).unwrap_or("");
                        let code = it.get("exitCode").and_then(Value::as_i64);
                        on(Out::Event(json!({"t": "toolResult", "id": id, "ok": code.unwrap_or(0) == 0, "text": clip(out, 2000)})));
                    }
                    Some("fileChange") => {
                        let files: Vec<String> = it.get("changes").and_then(Value::as_array).map(|a| a.iter().filter_map(|c| c.get("path").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default();
                        on(Out::Event(json!({"t": "tool", "id": it.get("id"), "name": "Edit", "summary": clip(&format!("Edit: {}", files.join(", ")), 300)})));
                    }
                    Some("webSearch") => {
                        on(Out::Event(json!({"t": "tool", "id": it.get("id"), "name": "WebSearch", "summary": clip(&format!("WebSearch: {}", it.get("query").and_then(Value::as_str).unwrap_or("")), 300)})));
                    }
                    Some("mcpToolCall") => {
                        on(Out::Event(json!({"t": "tool", "id": it.get("id"), "name": it.get("tool").and_then(Value::as_str).unwrap_or("MCP"), "summary": clip(&format!("{}: {}", it.get("server").and_then(Value::as_str).unwrap_or("mcp"), it.get("tool").and_then(Value::as_str).unwrap_or("")), 300)})));
                    }
                    _ => {}
                }
            }
            "turn/completed" => {
                let t = &p["turn"];
                let status = t.get("status").and_then(Value::as_str).unwrap_or("completed");
                let ok = status == "completed";
                let err = t["error"].get("message").and_then(Value::as_str).map(str::to_string);
                if let Some(e) = &err
                    && looks_like_limit(e) {
                        on(Out::Limit(clip(e, 300)));
                    }
                on(Out::Event(json!({"t": "result", "ok": ok, "cost": null, "ms": t.get("durationMs"), "error": err.map(|e| clip(&e, 600)), "status": status})));
                on(Out::Turn { ok, cost: None });
                let next = {
                    let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                    c.turn = None;
                    if c.queue.is_empty() { None } else {
                        let text = c.queue.remove(0);
                        Some(self.codex_turn(&mut c, &text))
                    }
                };
                if let Some(m) = next {
                    self.write(&m);
                }
            }
            "thread/tokenUsage/updated" => {
                let u = p.get("tokenUsage").or_else(|| p.get("usage")).cloned().unwrap_or(Value::Null);
                let last = u.get("last").or_else(|| u.get("total")).cloned().unwrap_or(Value::Null);
                let n = |v: &Value, k: &str| v.get(k).and_then(Value::as_u64).unwrap_or(0);
                let ctx = n(&last, "inputTokens") + n(&last, "cachedInputTokens");
                let out = n(&u.get("total").cloned().unwrap_or(Value::Null), "outputTokens");
                if ctx > 0 {
                    st.output = out;
                    on(Out::Usage { context: ctx, output: out });
                }
            }
            "account/rateLimits/updated" => {
                if let Some(pct) = p["rateLimits"]["primary"].get("usedPercent").and_then(Value::as_f64) {
                    on(Out::Plan(pct));
                    if pct >= 100.0 {
                        on(Out::Limit("Codex reached its usage limit.".into()));
                    }
                }
            }
            "error" => {
                let msg = p["error"].get("message").or_else(|| p.get("message")).and_then(Value::as_str).unwrap_or("Codex reported an error.");
                if looks_like_limit(msg) {
                    on(Out::Limit(clip(msg, 300)));
                }
                on(Out::Event(json!({"t": "error", "text": clip(msg, 600)})));
            }
            _ => {}
        }
    }
}

#[derive(Default)]
struct ReadSt {
    model: String,
    output: u64,
    /// Codex: the files each pending file change touches (item id → paths).
    changes: HashMap<String, Vec<String>>,
}

/// Codex on Windows wraps commands in `powershell.exe -Command '…'`; show the command itself.
pub fn tidy_command(cmd: &str) -> String {
    let c = cmd.trim();
    let low = c.to_lowercase();
    if let Some(i) = low.find("powershell.exe") {
        let rest = c[i + "powershell.exe".len()..].trim_start_matches(['"', '\'']).trim();
        if let Some(r) = rest.strip_prefix("-Command").or_else(|| rest.strip_prefix("-command")) {
            let r = r.trim();
            let r = r.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')).or_else(|| r.strip_prefix('"').and_then(|x| x.strip_suffix('"'))).unwrap_or(r);
            return r.to_string();
        }
    }
    c.to_string()
}

impl Drop for Proc {
    fn drop(&mut self) {
        if let Some(c) = self.child.get_mut().unwrap_or_else(|e| e.into_inner()).as_mut()
            && matches!(c.try_wait(), Ok(None)) {
                kill_tree(c);
            }
    }
}

/// Ends a process and everything it started (codex.cmd starts node, which starts the agent).
pub fn kill_tree(c: &mut Child) {
    #[cfg(windows)]
    {
        let mut k = Command::new("taskkill");
        k.args(["/T", "/F", "/PID", &c.id().to_string()]);
        hidden(&mut k);
        let _ = k.output();
    }
    let _ = c.kill();
    let _ = c.wait();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(mode: &str) -> Spec {
        Spec {
            agent: Agent::Claude,
            bin: PathBuf::from("claude"),
            cwd: PathBuf::from("."),
            vars: vec![],
            home: None,
            mode: mode.into(),
            model: Some("smart".into()),
            effort: Some("high".into()),
            resume: Some("abc".into()),
            fork: true,
            add_dirs: vec!["D:/x".into()],
            deny: vec![],
            codex_config: vec![],
            skill_roots: vec![],
            mcp_config: None,
            home_ai: None,
        }
    }

    /// What the child process ends up with: `inherited` (this PC's settings) after `ops`.
    fn effective(inherited: &[(&str, &str)], ops: &[EnvOp]) -> HashMap<String, String> {
        let mut m: HashMap<String, String> = inherited.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        for op in ops {
            match op {
                EnvOp::Remove(k) => {
                    m.remove(k);
                }
                EnvOp::Set(k, v) => {
                    m.insert(k.clone(), v.clone());
                }
            }
        }
        m
    }

    const PC: &[(&str, &str)] = &[
        ("ANTHROPIC_API_KEY", "sk-cloud-key"),
        ("ANTHROPIC_BASE_URL", "https://proxy.example"),
        ("CLAUDE_CODE_OAUTH_TOKEN", "oauth-cloud"),
        ("CLAUDE_SECURESTORAGE_CONFIG_DIR", "C:/cloud"),
        ("ANTHROPIC_MODEL", "claude-opus"),
        ("OPENAI_API_KEY", "sk-openai"),
        ("PATH", "C:/bin"),
    ];

    /// The Code page's Home choice: the preset plus Omnex's own config folder for home sessions.
    fn home_spec() -> Spec {
        let mut s = spec("ask");
        let p = crate::code::home::placed("home", Some(&crate::code::home::HomeAi::preset("qwen3-coder-30b")), Some(("CLAUDE_CONFIG_DIR".into(), "C:/accounts/work".into())), Some("opus".into()), Some("high".into()), std::path::Path::new("D:/omnex/code/home-ai"));
        s.home = p.home;
        s.home_ai = p.home_ai;
        s.model = p.model;
        s.effort = p.effort;
        s.vars = vec![("ANTHROPIC_API_KEY".into(), "sk-env-key".into()), ("ANTHROPIC_AUTH_TOKEN".into(), "env-token".into()), ("DATABASE_URL".into(), "postgres://local".into())];
        s
    }

    #[test]
    fn preset_on_adds_the_four_values_after_removing_cloud_settings() {
        let s = home_spec();
        let ops = env_ops(&s);
        let env = effective(PC, &ops);
        assert_eq!(env.get("ANTHROPIC_BASE_URL").map(String::as_str), Some("http://127.0.0.1:8080"));
        assert_eq!(env.get("ANTHROPIC_AUTH_TOKEN").map(String::as_str), Some("local"));
        assert_eq!(env.get("ANTHROPIC_MODEL").map(String::as_str), Some("qwen3-coder-30b"));
        assert_eq!(env.get("CLAUDE_CODE_EFFORT_LEVEL").map(String::as_str), Some("medium"));
        assert_eq!(env.get("CLAUDE_CONFIG_DIR").map(String::as_str), Some("D:/omnex/code/home-ai"), "never a cloud account's folder");
        assert_eq!(env.get("DATABASE_URL").map(String::as_str), Some("postgres://local"), "project settings still pass");
        for k in ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_SECURESTORAGE_CONFIG_DIR", "OPENAI_API_KEY"] {
            assert!(!env.contains_key(k), "cloud setting {k} leaked into a Home session");
        }
        assert!(!env.values().any(|v| v.contains("cloud") || v.starts_with("sk-") || v == "env-token"), "no cloud value survives: {env:?}");
        // The preset's values are the last thing set, so nothing can override them.
        let last: Vec<&EnvOp> = ops.iter().rev().take(4).collect();
        assert!(last.iter().all(|o| matches!(o, EnvOp::Set(k, _) if crate::code::home::PRESET_KEYS.contains(&k.as_str()))));
        let a = claude_args(&s).join(" ");
        assert!(!a.contains("--model") && !a.contains("--effort"), "the home server gets its model from the preset: {a}");
    }

    #[test]
    fn preset_off_keeps_cloud_sessions_as_before() {
        let mut s = spec("ask");
        s.vars = vec![("DATABASE_URL".into(), "postgres://local".into())];
        let env = effective(PC, &env_ops(&s));
        for k in ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"] {
            assert!(!env.contains_key(k), "Omnex still removes {k} before a start");
        }
        for k in ["ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CONFIG_DIR"] {
            assert!(!env.contains_key(k), "home setting {k} leaked into a Cloud session");
        }
        assert!(!env.values().any(|v| v == "local" || v.contains("127.0.0.1") || v.contains("home-ai")));
        assert_eq!(env.get("DATABASE_URL").map(String::as_str), Some("postgres://local"));
        assert_eq!(env.get("CLAUDE_CODE_OAUTH_TOKEN").map(String::as_str), Some("oauth-cloud"), "the cloud sign-in stays for Cloud");
        assert!(claude_args(&spec("ask")).join(" ").contains("--effort high"));
    }

    #[test]
    fn a_real_process_sees_only_the_home_settings() {
        // Runs a shell that prints its environment, with the same settings a Home start uses.
        let s = home_spec();
        let mut c = if cfg!(windows) {
            let mut c = Command::new("cmd");
            c.args(["/C", "set"]);
            c
        } else {
            Command::new("env")
        };
        for (k, v) in PC.iter().filter(|(k, _)| *k != "PATH") {
            c.env(k, v);
        }
        apply_env(&mut c, &s);
        let out = String::from_utf8_lossy(&c.output().expect("shell runs").stdout).to_string();
        let lines: Vec<&str> = out.lines().collect();
        assert!(lines.contains(&"ANTHROPIC_BASE_URL=http://127.0.0.1:8080"), "{out}");
        assert!(lines.contains(&"ANTHROPIC_AUTH_TOKEN=local"));
        assert!(lines.contains(&"ANTHROPIC_MODEL=qwen3-coder-30b"));
        assert!(lines.contains(&"CLAUDE_CODE_EFFORT_LEVEL=medium"));
        assert!(!out.contains("sk-cloud-key") && !out.contains("oauth-cloud") && !out.contains("sk-env-key") && !out.contains("env-token"), "{out}");
    }

    #[test]
    fn environment_switches_reach_both_command_lines() {
        let mut s = spec("acceptEdits");
        s.deny = vec!["Skill(pdf)".into(), "mcp__github".into()];
        s.codex_config = vec!["mcp_servers.github.enabled=false".into()];
        let a = claude_args(&s);
        let i = a.iter().position(|x| x == "--disallowedTools").expect("deny flag");
        assert_eq!(&a[i + 1..], &["Skill(pdf)".to_string(), "mcp__github".to_string()], "the deny list comes last so nothing follows it");
        assert!(!claude_args(&spec("ask")).iter().any(|x| x == "--disallowedTools"));
        assert_eq!(codex_args(&s), vec!["app-server", "-c", "mcp_servers.github.enabled=false"]);
        assert_eq!(codex_args(&spec("ask")), vec!["app-server"]);
    }

    #[test]
    fn claude_args_carry_mode_effort_resume_and_fork() {
        let a = claude_args(&spec("ask")).join(" ");
        assert!(a.contains("--permission-prompt-tool stdio"));
        assert!(a.contains("--permission-mode manual"));
        assert!(a.contains("--effort high"));
        assert!(a.contains("--resume abc --fork-session"));
        assert!(a.contains("--add-dir D:/x"));
        assert!(!a.contains("--model"), "smart pick leaves the model to the agent");
        let auto = claude_args(&spec("auto")).join(" ");
        assert!(auto.contains("--permission-mode bypassPermissions") && auto.contains("--allow-dangerously-skip-permissions"));
        assert_eq!(claude_mode("plan"), "plan");
        assert_eq!(codex_approval("ask"), "untrusted");
        assert_eq!(codex_approval("acceptEdits"), "untrusted");
        assert_eq!(codex_approval("auto"), "never");
    }

    #[test]
    fn codex_commands_lose_the_powershell_wrapper() {
        assert_eq!(tidy_command(r#""C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command 'git status --short'"#), "git status --short");
        assert_eq!(tidy_command("npm test"), "npm test");
    }

    #[test]
    fn limits_are_recognized() {
        assert!(looks_like_limit("Claude AI usage limit reached|1796409600"));
        assert!(looks_like_limit("You've hit your limit · resets 4pm"));
        assert!(!looks_like_limit("All tests passed"));
    }

    fn collect() -> (OnOut, Arc<Mutex<Vec<Value>>>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        let on: OnOut = Arc::new(move |o| {
            let v = match o {
                Out::Event(v) => v,
                Out::Delta(d) => json!({"delta": d}),
                Out::Thinking(n) => json!({"thinking": n}),
                Out::AgentSession(s) => json!({"session": s}),
                Out::Turn { ok, .. } => json!({"turn": ok}),
                Out::Usage { context, .. } => json!({"ctx": context}),
                Out::Plan(p) => json!({"plan": p}),
                Out::Limit(t) => json!({"limit": t}),
                Out::Exit(..) => json!({"exit": true}),
            };
            g.lock().unwrap().push(v);
        });
        (on, got)
    }

    fn proc(agent: Agent) -> Proc {
        Proc { agent, stdin: Mutex::new(None), child: Mutex::new(None), alive: Arc::new(AtomicBool::new(true)), asks: Arc::new(Mutex::new(HashMap::new())), codex: Arc::new(Mutex::new(CodexSt::default())), next: AtomicU64::new(10), token: "t1".into() }
    }

    #[test]
    fn claude_stream_becomes_events_and_prompts() {
        let p = proc(Agent::Claude);
        let (on, got) = collect();
        let mut st = ReadSt::default();
        for l in [
            r#"{"type":"system","subtype":"init","session_id":"s-1","model":"claude-opus-5-5"}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Let me plan"}}}"#,
            r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"npm test"}}],"usage":{"input_tokens":2,"cache_read_input_tokens":1000,"output_tokens":5}}}"#,
            r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok","is_error":false}]}}"#,
            r#"{"type":"control_request","request_id":"r9","request":{"subtype":"can_use_tool","tool_name":"Write","input":{"file_path":"a.txt","content":"hi"}}}"#,
            r#"{"type":"control_request","request_id":"r10","request":{"subtype":"can_use_tool","tool_name":"ExitPlanMode","input":{"plan":"1. Do it"}}}"#,
            r#"{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.25,"duration_ms":900}"#,
        ] {
            p.claude_line(&serde_json::from_str(l).unwrap(), &mut st, &on);
        }
        let g = got.lock().unwrap();
        assert_eq!(g[0]["session"], "s-1");
        assert_eq!(g[1]["delta"], "Hel");
        assert_eq!(g[2]["thinking"], 11, "thinking is counted for the progress card");
        assert_eq!(g[3]["summary"], "Bash: npm test");
        assert_eq!(g[4]["ctx"], 1002);
        assert_eq!(g[5]["t"], "toolResult");
        assert_eq!(g[6]["kind"], "permission");
        assert_eq!(g[7]["kind"], "plan");
        assert_eq!(g[7]["plan"], "1. Do it");
        assert_eq!(g[8]["cost"], 0.25);
        assert_eq!(g[9]["turn"], true);
        assert_eq!(p.waiting(), 2);
    }

    #[test]
    fn codex_notifications_become_events_and_approvals() {
        let p = proc(Agent::Codex);
        let (on, got) = collect();
        let mut st = ReadSt::default();
        for l in [
            r#"{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"th-1"}}}"#,
            r#"{"jsonrpc":"2.0","method":"item/agentMessage/delta","params":{"delta":"I'll"}}"#,
            r#"{"jsonrpc":"2.0","id":0,"method":"item/commandExecution/requestApproval","params":{"command":"git status","cwd":"C:/x"}}"#,
            r#"{"jsonrpc":"2.0","method":"item/completed","params":{"item":{"type":"commandExecution","id":"e1","command":"git status","aggregatedOutput":"clean","exitCode":0}}}"#,
            r#"{"jsonrpc":"2.0","method":"turn/completed","params":{"turn":{"status":"completed"}}}"#,
        ] {
            p.codex_line(&serde_json::from_str(l).unwrap(), &mut st, &on);
        }
        let g = got.lock().unwrap();
        assert_eq!(g[0]["session"], "th-1");
        assert_eq!(g[1]["delta"], "I'll");
        assert_eq!(g[2]["rid"], "xt1-0", "prompt ids carry the process token");
        assert_eq!(g[2]["summary"], "Bash: git status");
        assert_eq!(g[3]["name"], "Bash");
        assert_eq!(g[4]["text"], "clean");
        assert_eq!(g[5]["t"], "result");
        assert_eq!(p.waiting(), 1);
        assert!(p.codex.lock().unwrap().ready);
    }

    #[test]
    fn codex_error_replies_end_the_turn() {
        // thread/resume rejected: the turn ends (not ok) instead of "working" forever.
        let p = proc(Agent::Codex);
        let (on, got) = collect();
        let mut st = ReadSt::default();
        p.codex.lock().unwrap().queue.push("hello".into());
        p.codex_line(&serde_json::from_str(r#"{"jsonrpc":"2.0","id":2,"error":{"message":"no rollout found"}}"#).unwrap(), &mut st, &on);
        {
            let g = got.lock().unwrap();
            assert_eq!(g[0]["t"], "error");
            assert_eq!(g[1]["turn"], false);
        }
        assert!(p.codex.lock().unwrap().queue.is_empty());
        assert!(!p.alive());
        // turn/start rejected while starting: also ends the turn.
        let p = proc(Agent::Codex);
        let (on, got) = collect();
        p.codex.lock().unwrap().turn = Some(String::new());
        p.codex_line(&serde_json::from_str(r#"{"jsonrpc":"2.0","id":11,"error":{"message":"bad param"}}"#).unwrap(), &mut st, &on);
        assert_eq!(got.lock().unwrap()[1]["turn"], false);
        assert!(p.codex.lock().unwrap().turn.is_none());
        // An error for something else (an interrupt during a named turn) doesn't.
        let p = proc(Agent::Codex);
        let (on, got) = collect();
        p.codex.lock().unwrap().turn = Some("turn-1".into());
        p.codex_line(&serde_json::from_str(r#"{"jsonrpc":"2.0","id":12,"error":{"message":"x"}}"#).unwrap(), &mut st, &on);
        assert_eq!(got.lock().unwrap().len(), 1);
    }

    #[test]
    fn codex_accept_edits_asks_for_commands_only() {
        assert_eq!(codex_approval("acceptEdits"), "untrusted", "Codex must still ask before commands");
        let p = proc(Agent::Codex);
        let (on, got) = collect();
        let mut st = ReadSt::default();
        p.set_mode("acceptEdits");
        p.codex_line(&serde_json::from_str(r#"{"jsonrpc":"2.0","id":0,"method":"item/fileChange/requestApproval","params":{"fileChanges":{"a.txt":{}}}}"#).unwrap(), &mut st, &on);
        assert_eq!(p.waiting(), 0, "file changes are accepted by Omnex");
        p.codex_line(&serde_json::from_str(r#"{"jsonrpc":"2.0","id":1,"method":"item/commandExecution/requestApproval","params":{"command":"npm install"}}"#).unwrap(), &mut st, &on);
        assert_eq!(p.waiting(), 1, "commands still ask");
        assert_eq!(got.lock().unwrap()[0]["tool"], "Bash");
    }

    #[test]
    fn codex_mode_switch_sends_the_sandbox_once() {
        let p = proc(Agent::Codex);
        {
            let mut st = p.codex.lock().unwrap();
            st.sandbox_now = codex_sandbox("auto").into();
            st.sandbox_want = st.sandbox_now.clone();
        }
        let first = p.codex_turn(&mut p.codex.lock().unwrap(), "a");
        assert!(first["params"].get("sandboxPolicy").is_none());
        p.set_mode("ask");
        let t = p.codex_turn(&mut p.codex.lock().unwrap(), "b");
        assert_eq!(t["params"]["sandboxPolicy"]["type"], "workspaceWrite");
        assert_eq!(t["params"]["approvalPolicy"], "untrusted");
        let again = p.codex_turn(&mut p.codex.lock().unwrap(), "c");
        assert!(again["params"].get("sandboxPolicy").is_none());
        p.set_mode("auto");
        assert_eq!(p.codex_turn(&mut p.codex.lock().unwrap(), "d")["params"]["sandboxPolicy"]["type"], "dangerFullAccess");
    }

    #[test]
    fn unreadable_bytes_dont_stop_reading() {
        let data: &[u8] = b"one\r\ncaf\xe9 au lait\ntwo\n";
        let lines: Vec<String> = lossy_lines(data).collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0], "one");
        assert!(lines[1].starts_with("caf"));
        assert_eq!(lines[2], "two");
    }
}
