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
}

/// What the process reports. `Event` values are stored in the session's log.
pub enum Out {
    Event(Value),
    Delta(String),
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
}

fn hidden(c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let _ = c;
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

/// Codex approval policy for an Omnex mode.
pub fn codex_approval(mode: &str) -> &'static str {
    match mode {
        "acceptEdits" => "on-request",
        "auto" => "never",
        _ => "untrusted",
    }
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
    if let Some(m) = s.model.as_deref().filter(|m| !m.is_empty() && *m != "smart") {
        a.extend(["--model".into(), m.to_string()]);
    }
    if let Some(e) = s.effort.as_deref().filter(|e| ["low", "medium", "high", "xhigh", "max"].contains(e)) {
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
        let mut c = Command::new(&spec.bin);
        for k in spec.agent.tool().strip_env() {
            c.env_remove(k);
        }
        if let Some((k, v)) = &spec.home {
            c.env(k, v);
            if spec.agent == Agent::Claude {
                c.env_remove("CLAUDE_SECURESTORAGE_CONFIG_DIR");
                c.env_remove("CLAUDE_CODE_OAUTH_TOKEN");
            }
        }
        for (k, v) in &spec.vars {
            if !k.trim().is_empty() {
                c.env(k.trim(), v);
            }
        }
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
                ..Default::default()
            })),
            next: AtomicU64::new(10),
        });
        // stderr: keep the tail for the exit report.
        let tail = Arc::new(Mutex::new(String::new()));
        if let Some(e) = stderr {
            let tail = tail.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(e).lines().map_while(Result::ok) {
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
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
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
                let code = p2.child.lock().ok().and_then(|mut c| c.as_mut().and_then(|c| c.wait().ok()).map(|s| s.code())).flatten();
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
                    "sandbox": if spec.mode == "auto" { "danger-full-access" } else { "workspace-write" },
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
                if e.get("type").and_then(Value::as_str) == Some("content_block_delta") && e["delta"].get("type").and_then(Value::as_str) == Some("text_delta")
                    && let Some(t) = e["delta"].get("text").and_then(Value::as_str) {
                        on(Out::Delta(t.to_string()));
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
                if id >= 10 {
                    let mut c = self.codex.lock().unwrap_or_else(|e| e.into_inner());
                    if c.turn.as_deref() == Some("") {
                        c.turn = None;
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
            let rid = format!("x{}", rpc.to_string().trim_matches('"'));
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
        }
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
        assert_eq!(codex_approval("acceptEdits"), "on-request");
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
        Proc { agent, stdin: Mutex::new(None), child: Mutex::new(None), alive: Arc::new(AtomicBool::new(true)), asks: Arc::new(Mutex::new(HashMap::new())), codex: Arc::new(Mutex::new(CodexSt::default())), next: AtomicU64::new(10) }
    }

    #[test]
    fn claude_stream_becomes_events_and_prompts() {
        let p = proc(Agent::Claude);
        let (on, got) = collect();
        let mut st = ReadSt::default();
        for l in [
            r#"{"type":"system","subtype":"init","session_id":"s-1","model":"claude-opus-5-5"}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}}"#,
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
        assert_eq!(g[2]["summary"], "Bash: npm test");
        assert_eq!(g[3]["ctx"], 1002);
        assert_eq!(g[4]["t"], "toolResult");
        assert_eq!(g[5]["kind"], "permission");
        assert_eq!(g[6]["kind"], "plan");
        assert_eq!(g[6]["plan"], "1. Do it");
        assert_eq!(g[7]["cost"], 0.25);
        assert_eq!(g[8]["turn"], true);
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
        assert_eq!(g[2]["rid"], "x0");
        assert_eq!(g[2]["summary"], "Bash: git status");
        assert_eq!(g[3]["name"], "Bash");
        assert_eq!(g[4]["text"], "clean");
        assert_eq!(g[5]["t"], "result");
        assert_eq!(p.waiting(), 1);
        assert!(p.codex.lock().unwrap().ready);
    }
}
