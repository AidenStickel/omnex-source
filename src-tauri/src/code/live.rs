//! 5.11 live sync: Claude Code and Codex sessions written outside Omnex show on the Code page and keep
//! updating while the CLI or desktop app writes them.
//!
//! - Following: a session file in an environment kept in sync that was written in the last few minutes
//!   is brought in by itself (`extras::adopt_with`), with its whole history: messages, tool calls, results
//!   and file edits.
//! - Tailing: every few seconds each brought-in session's file is read from where Omnex stopped (complete
//!   lines only; a line the CLI is still writing waits for the next read) and new activity is added to the
//!   session's log, marked `ext` with where it happened.
//! - While Omnex itself runs a turn of the session, the file grows with Omnex's own turn (already in the
//!   log), so those bytes are skipped.
//!
//! Session files are only read, never written. Off per tool in Settings → Live sync
//! (`device.chatsync.claude-code` / `device.chatsync.codex` = "0").
use super::{agent, code, extras, same_path, Session};
use crate::storage::now_ms;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Mutex,
};

const TICK_MS: u64 = 3_000;
/// Looking for new live sessions every 5 ticks (15 seconds).
const FOLLOW_EVERY: u64 = 5;
/// "Live": the session file changed this recently.
pub const LIVE_WINDOW_MS: i64 = 5 * 60_000;
/// A brand-new file waits this long before it's followed (Omnex's own new sessions report their id first).
const MIN_AGE_MS: i64 = 30_000;
/// The most read from one file per tick.
const READ_CAP: u64 = 8 * 1024 * 1024;
/// The most history brought in when a session is adopted (the log keeps up to 6000 events).
pub const MAX_IMPORT_EVENTS: usize = 3_000;
const MAX_IMPORT_BYTES: u64 = 60 * 1024 * 1024;

/// Per session (Omnex id): the file followed, how far it has been read, and whether Omnex was running a turn.
struct Tail {
    path: PathBuf,
    offset: u64,
    busy: bool,
}

static TAILS: Mutex<Option<HashMap<String, Tail>>> = Mutex::new(None);

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        return s.to_string();
    }
    let mut t: String = s.chars().take(n).collect();
    t.push('…');
    t
}

/// Where `.claude` and `.codex` are: your home folder. A test copy can point OMNEX_AGENT_HOME at a
/// folder of sample sessions instead (like OMNEX_DATA_DIR for its data).
fn home() -> Option<PathBuf> {
    std::env::var_os("OMNEX_AGENT_HOME").or_else(|| std::env::var_os("USERPROFILE")).or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

fn ts(v: &Value) -> Option<i64> {
    v.as_str().and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.timestamp_millis())
}

fn mtime(m: &std::fs::Metadata) -> i64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn ctime(m: &std::fs::Metadata) -> i64 {
    m.created().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or_else(|| mtime(m))
}

fn on(tool: &str) -> bool {
    super::setting(if tool == "codex" { "device.chatsync.codex" } else { "device.chatsync.claude-code" }).as_deref() != Some("0")
}

// ------------------------------------------------------------------ reading a growing file

/// Complete lines appended to `path` since byte `offset`: (lines, new offset). A last line without its
/// newline yet is left for the next read. A file that got shorter was rewritten: reading restarts at its end.
pub fn read_new(path: &Path, offset: u64) -> std::io::Result<(Vec<String>, u64)> {
    let len = std::fs::metadata(path)?.len();
    if len < offset {
        return Ok((vec![], len));
    }
    if len == offset {
        return Ok((vec![], offset));
    }
    let mut f = std::fs::File::open(path)?;
    f.seek(SeekFrom::Start(offset))?;
    let want = (len - offset).min(READ_CAP);
    let mut buf = vec![0u8; want as usize];
    f.read_exact(&mut buf)?;
    let Some(end) = buf.iter().rposition(|b| *b == b'\n') else {
        // No complete line yet; one giant line (over the cap) is skipped.
        return Ok((vec![], if want == READ_CAP { offset + want } else { offset }));
    };
    let lines = String::from_utf8_lossy(&buf[..=end]).lines().map(|l| l.trim_end_matches('\r').to_string()).filter(|l| !l.trim().is_empty()).collect();
    Ok((lines, offset + end as u64 + 1))
}

/// The whole file (up to 60 MB) as complete lines, and the offset after the last one.
pub fn read_all(path: &Path) -> (Vec<String>, u64) {
    if std::fs::metadata(path).map(|m| m.len()).unwrap_or(u64::MAX) > MAX_IMPORT_BYTES {
        // Too big to show it all: follow it from its end.
        return (vec![], std::fs::metadata(path).map(|m| m.len()).unwrap_or(0));
    }
    let mut out = vec![];
    let mut off = 0;
    while let Ok((lines, next)) = read_new(path, off) {
        if next == off {
            break;
        }
        out.extend(lines);
        off = next;
    }
    (out, off)
}

// ------------------------------------------------------------------ session lines → Code page events

/// Claude Code wraps some things it adds as user messages; they aren't your prompts.
fn is_prompt(t: &str) -> bool {
    let t = t.trim();
    !t.is_empty()
        && !["<command-", "<local-command", "<bash-", "<system-reminder>", "<user-prompt-submit-hook>", "Caveat:", "[Request interrupted"].iter().any(|p| t.starts_with(p))
}

fn text_of(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|p| p.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// Code page events for one line of a Claude Code session file: your prompts, answers, tool calls (file
/// edits included) and their results. Subagent and meta lines are left out.
pub fn claude_events(v: &Value) -> Vec<Value> {
    let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
    if (ty != "user" && ty != "assistant") || v.get("isSidechain").and_then(Value::as_bool) == Some(true) || v.get("isMeta").and_then(Value::as_bool) == Some(true) {
        return vec![];
    }
    let mut out = vec![];
    match &v["message"]["content"] {
        Value::String(s) => {
            if ty == "user" && is_prompt(s) {
                out.push(json!({"t": "user", "text": s.trim()}));
            } else if ty == "assistant" && !s.trim().is_empty() {
                out.push(json!({"t": "text", "text": s}));
            }
        }
        Value::Array(parts) => {
            for p in parts {
                match p.get("type").and_then(Value::as_str) {
                    Some("text") => {
                        let t = p.get("text").and_then(Value::as_str).unwrap_or("");
                        if ty == "user" && is_prompt(t) {
                            out.push(json!({"t": "user", "text": t.trim()}));
                        } else if ty == "assistant" && !t.trim().is_empty() {
                            out.push(json!({"t": "text", "text": t}));
                        }
                    }
                    Some("tool_use") if ty == "assistant" => {
                        let name = p.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let input = p.get("input").cloned().unwrap_or(Value::Null);
                        let mut ev = json!({"t": "tool", "id": p.get("id"), "name": name, "summary": clip(&agent::tool_summary(name, &input), 300)});
                        if name == "TodoWrite" {
                            ev["todos"] = input.get("todos").cloned().unwrap_or(Value::Null);
                        }
                        out.push(ev);
                    }
                    Some("tool_result") => {
                        let err = p.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                        out.push(json!({"t": "toolResult", "id": p.get("tool_use_id"), "ok": !err, "text": clip(&text_of(p.get("content").unwrap_or(&Value::Null)), 2000)}));
                    }
                    _ => {}
                }
            }
        }
        _ => {}
    }
    stamp(out, ts(&v["timestamp"]), "claude")
}

/// Files an apply_patch touches ("*** Update File: x", Add, Delete).
pub fn patch_files(patch: &str) -> Vec<String> {
    patch
        .lines()
        .filter_map(|l| ["*** Update File: ", "*** Add File: ", "*** Delete File: "].iter().find_map(|p| l.strip_prefix(p)))
        .map(|f| f.trim().to_string())
        .filter(|f| !f.is_empty())
        .collect()
}

fn command_text(v: &Value) -> String {
    let parts: Vec<String> = match v {
        Value::Array(a) => a.iter().filter_map(Value::as_str).map(str::to_string).collect(),
        Value::String(s) => return agent::tidy_command(s),
        _ => vec![],
    };
    // ["bash", "-lc", "npm test"] → npm test
    let shell = parts.first().map(|s| s.rsplit(['/', '\\']).next().unwrap_or(s).to_lowercase()).unwrap_or_default();
    if parts.len() == 3 && ["bash", "sh", "zsh", "bash.exe", "pwsh", "pwsh.exe", "powershell", "powershell.exe", "cmd", "cmd.exe"].contains(&shell.as_str()) {
        return agent::tidy_command(&parts[2]);
    }
    agent::tidy_command(&parts.join(" "))
}

/// Code page events for one line of a Codex session ("rollout") file.
pub fn codex_events(v: &Value) -> Vec<Value> {
    let p = if v.get("type").and_then(Value::as_str) == Some("response_item") { &v["payload"] } else { v };
    let mut out = vec![];
    match p.get("type").and_then(Value::as_str).unwrap_or("") {
        "message" => {
            let role = p.get("role").and_then(Value::as_str).unwrap_or("");
            let t = text_of(&p["content"]);
            let t = t.trim();
            if role == "user" && !t.is_empty() && !t.starts_with('<') && !t.starts_with("# AGENTS.md instructions") {
                out.push(json!({"t": "user", "text": t}));
            } else if role == "assistant" && !t.is_empty() {
                out.push(json!({"t": "text", "text": t}));
            }
        }
        "function_call" => {
            let name = p.get("name").and_then(Value::as_str).unwrap_or("tool");
            let args: Value = p.get("arguments").and_then(Value::as_str).and_then(|a| serde_json::from_str(a).ok()).unwrap_or_else(|| p.get("arguments").cloned().unwrap_or(Value::Null));
            let id = p.get("call_id").cloned().unwrap_or(Value::Null);
            let ev = match name {
                "shell" | "container.exec" | "exec_command" | "shell_command" => {
                    let cmd = command_text(args.get("command").or_else(|| args.get("cmd")).unwrap_or(&Value::Null));
                    json!({"t": "tool", "id": id, "name": "Bash", "summary": clip(&format!("Bash: {cmd}"), 300)})
                }
                "apply_patch" => {
                    let files = patch_files(args.get("input").and_then(Value::as_str).unwrap_or(""));
                    json!({"t": "tool", "id": id, "name": "Edit", "summary": clip(&format!("Edit: {}", files.join(", ")), 300)})
                }
                "update_plan" => {
                    let todos: Vec<Value> = args["plan"].as_array().into_iter().flatten().map(|s| json!({"content": s["step"], "status": s["status"]})).collect();
                    json!({"t": "tool", "id": id, "name": "TodoWrite", "summary": "Plan", "todos": todos})
                }
                _ => json!({"t": "tool", "id": id, "name": name, "summary": clip(&format!("{name}: {}", if args.is_null() { String::new() } else { args.to_string() }), 300)}),
            };
            out.push(ev);
        }
        "local_shell_call" => {
            let cmd = command_text(&p["action"]["command"]);
            out.push(json!({"t": "tool", "id": p.get("call_id"), "name": "Bash", "summary": clip(&format!("Bash: {cmd}"), 300)}));
        }
        "custom_tool_call" => {
            let name = p.get("name").and_then(Value::as_str).unwrap_or("tool");
            let input = p.get("input").and_then(Value::as_str).unwrap_or("");
            let ev = if name == "apply_patch" {
                json!({"t": "tool", "id": p.get("call_id"), "name": "Edit", "summary": clip(&format!("Edit: {}", patch_files(input).join(", ")), 300)})
            } else {
                json!({"t": "tool", "id": p.get("call_id"), "name": name, "summary": clip(&format!("{name}: {input}"), 300)})
            };
            out.push(ev);
        }
        "web_search_call" => {
            let q = p["action"]["query"].as_str().unwrap_or("");
            out.push(json!({"t": "tool", "id": p.get("id"), "name": "WebSearch", "summary": clip(&format!("WebSearch: {q}"), 300)}));
        }
        "function_call_output" | "custom_tool_call_output" | "local_shell_call_output" => {
            let raw = p.get("output").map(|o| o.as_str().map(str::to_string).unwrap_or_else(|| o.to_string())).unwrap_or_default();
            // Often {"output": "...", "metadata": {"exit_code": 0}} as text.
            let (text, ok) = match serde_json::from_str::<Value>(&raw) {
                Ok(j) if j.get("output").is_some() => (text_of(&j["output"]), j["metadata"]["exit_code"].as_i64().is_none_or(|c| c == 0)),
                _ => (raw, true),
            };
            out.push(json!({"t": "toolResult", "id": p.get("call_id"), "ok": ok, "text": clip(&text, 2000)}));
        }
        _ => {}
    }
    stamp(out, ts(&v["timestamp"]), "codex")
}

fn stamp(mut out: Vec<Value>, at: Option<i64>, tool: &str) -> Vec<Value> {
    for e in out.iter_mut() {
        if let Some(a) = at {
            e["at"] = json!(a);
        }
        e["ext"] = json!(tool);
    }
    out
}

/// Code page events for lines of a session file ("claude" or "codex").
pub fn events_of(tool: &str, lines: &[String]) -> Vec<Value> {
    lines
        .iter()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .flat_map(|v| if tool == "codex" { codex_events(&v) } else { claude_events(&v) })
        .collect()
}

// ------------------------------------------------------------------ finding session files

/// A session's file: `~/.claude/projects/*/<id>.jsonl`, or the Codex rollout whose name ends with the id.
pub fn locate(tool: &str, id: &str) -> Option<PathBuf> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let h = home()?;
    if tool == "codex" {
        let mut files = vec![];
        walk(&h.join(".codex").join("sessions"), 4, &mut files);
        return files.into_iter().filter(|p| p.file_stem().and_then(|s| s.to_str()).is_some_and(|s| s.ends_with(id))).max_by_key(|p| std::fs::metadata(p).map(|m| mtime(&m)).unwrap_or(0));
    }
    std::fs::read_dir(h.join(".claude").join("projects")).ok()?.flatten().map(|d| d.path().join(format!("{id}.jsonl"))).find(|p| p.is_file())
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if ft.is_dir() && depth > 0 {
            walk(&p, depth - 1, out);
        } else if ft.is_file() && p.extension().and_then(|x| x.to_str()) == Some("jsonl") {
            out.push(p);
        }
    }
}

fn read_head(p: &Path, max: u64) -> String {
    let mut s = String::new();
    if let Ok(f) = std::fs::File::open(p) {
        let _ = f.take(max).read_to_string(&mut s);
    }
    s
}

/// Session files written in the last few minutes (file times first; only those files are opened).
fn recent(now: i64) -> Vec<super::Found> {
    let Some(h) = home() else { return vec![] };
    let sandbox = std::env::temp_dir().join("omnex-cli-sandbox").display().to_string().to_lowercase();
    let fresh = |p: &Path| -> Option<i64> {
        let m = std::fs::metadata(p).ok()?;
        let at = mtime(&m);
        (now - at < LIVE_WINDOW_MS && now - ctime(&m) > MIN_AGE_MS).then_some(at)
    };
    let mut out = vec![];
    for d in std::fs::read_dir(h.join(".claude").join("projects")).into_iter().flatten().flatten() {
        let mut files = vec![];
        walk(&d.path(), 0, &mut files);
        for p in files {
            let Some(at) = fresh(&p) else { continue };
            let Some(cwd) = crate::session_sync::parse_claude(&read_head(&p, 256 * 1024)).0 else { continue };
            let id = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            out.push(super::Found { tool: "claude", id, folder: cwd, path: p, at });
        }
    }
    let mut files = vec![];
    walk(&h.join(".codex").join("sessions"), 4, &mut files);
    for p in files {
        let Some(at) = fresh(&p) else { continue };
        let Some(cwd) = crate::session_sync::parse_codex(&read_head(&p, 32 * 1024)).0 else { continue };
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        out.push(super::Found { tool: "codex", id: extras::codex_thread_id(&stem), folder: cwd, path: p, at });
    }
    out.retain(|f| !f.folder.to_lowercase().starts_with(&sandbox) && !super::norm(&f.folder).contains("/.omnex/worktrees/"));
    out
}

// ------------------------------------------------------------------ following and tailing

/// Brings in sessions being written right now in environments kept in sync. Returns how many.
pub fn follow() -> usize {
    let Ok(c) = code() else { return 0 };
    if !on("claude") && !on("codex") {
        return 0;
    }
    let (envs, known, ignored): (Vec<super::Environment>, HashSet<String>, HashSet<String>) = {
        let st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        (
            st.envs.iter().filter(|e| e.keep_sync).cloned().collect(),
            st.sessions.iter().filter_map(|s| s.agent_session.clone()).collect(),
            st.ignored_sessions.iter().cloned().collect(),
        )
    };
    if envs.is_empty() {
        return 0;
    }
    let mut n = 0;
    for f in recent(now_ms()) {
        if !on(f.tool) || known.contains(&f.id) || ignored.contains(&f.id) {
            continue;
        }
        let Some(env) = envs.iter().find(|e| e.folders.iter().any(|d| same_path(d, &f.folder))) else { continue };
        let head = read_head(&f.path, 96 * 1024);
        let (_, msgs) = if f.tool == "codex" { crate::session_sync::parse_codex(&head) } else { crate::session_sync::parse_claude(&head) };
        if extras::adopt_with(&env.id, f.tool, &f.id, &extras::first_prompt(&msgs), true).is_ok() {
            n += 1;
            mark(if f.tool == "codex" { "codex" } else { "claude-code" });
        }
    }
    n
}

/// "Last sync" for Settings → Live sync.
fn mark(source: &str) {
    if let Some(app) = super::app() {
        use tauri::Manager;
        crate::chatsync::mark_synced(&app.state::<crate::storage::Db>(), source);
    }
}

fn busy_status(s: &Session) -> bool {
    ["running", "starting", "waiting"].contains(&s.status.as_str())
}

fn proc_alive(id: &str) -> bool {
    code().ok().and_then(|c| c.procs.lock().unwrap_or_else(|e| e.into_inner()).get(id).map(|p| p.alive())).unwrap_or(false)
}

/// Reads what was added to every followed session's file and shows it. Returns events added.
pub fn tick() -> usize {
    let Ok(c) = code() else { return 0 };
    let list: Vec<Session> = c
        .state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .sessions
        .iter()
        .filter(|s| matches!(s.origin.as_deref(), Some("claude") | Some("codex")) && s.agent_session.is_some() && s.finished.is_none())
        .cloned()
        .collect();
    let mut guard = TAILS.lock().unwrap_or_else(|e| e.into_inner());
    let tails = guard.get_or_insert_with(HashMap::new);
    tails.retain(|id, _| list.iter().any(|s| &s.id == id));
    let now = now_ms();
    let mut added = 0;
    let mut touched: HashSet<&'static str> = HashSet::new();
    for s in &list {
        let tool: &'static str = if s.agent == "codex" { "codex" } else { "claude" };
        if !on(tool) {
            continue;
        }
        let sid = s.agent_session.clone().unwrap_or_default();
        let matches = |p: &Path| p.file_stem().and_then(|x| x.to_str()).is_some_and(|x| x.ends_with(&sid));
        if !tails.get(&s.id).is_some_and(|t| matches(&t.path) && t.path.is_file()) {
            // The agent moved the session to a new id: the old file must not be followed in as another session.
            if let Some(old) = tails.get(&s.id).map(|t| t.path.clone()).or_else(|| s.ext_file.as_deref().map(PathBuf::from)).filter(|p| !matches(p)) {
                let stem = old.file_stem().and_then(|x| x.to_str()).unwrap_or("").to_string();
                let old_id = if tool == "codex" { extras::codex_thread_id(&stem) } else { stem };
                if !old_id.is_empty() {
                    {
                        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
                        if !st.ignored_sessions.contains(&old_id) {
                            st.ignored_sessions.push(old_id);
                        }
                    }
                    c.save();
                }
            }
            // First look (or the agent session changed): the saved place, else the file's end.
            let saved = s.ext_file.as_deref().map(PathBuf::from).filter(|p| matches(p) && p.is_file());
            let (path, offset) = match saved {
                Some(p) => (p, s.ext_offset),
                None => {
                    let Some(p) = locate(tool, &sid) else { continue };
                    let len = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                    (p, len)
                }
            };
            tails.insert(s.id.clone(), Tail { path, offset, busy: false });
        }
        let Some(t) = tails.get_mut(&s.id) else { continue };
        // Omnex is running a turn of this session: the new lines are that turn (already in the log).
        let running = busy_status(s) && proc_alive(&s.id);
        if running || t.busy {
            let len = std::fs::metadata(&t.path).map(|m| m.len()).unwrap_or(t.offset);
            t.offset = len;
            let was = t.busy;
            t.busy = running;
            if was && !running {
                let (p, o) = (t.path.display().to_string(), t.offset);
                c.update(&s.id, |x| {
                    x.ext_file = Some(p);
                    x.ext_offset = o;
                });
            }
            continue;
        }
        let Ok((lines, next)) = read_new(&t.path, t.offset) else { continue };
        if next == t.offset {
            continue;
        }
        t.offset = next;
        let evs = events_of(tool, &lines);
        if evs.is_empty() {
            continue;
        }
        let last = evs.iter().rev().find(|e| e["t"] == "text").and_then(|e| e["text"].as_str()).map(|x| x.chars().take(300).collect::<String>());
        added += evs.len();
        c.push_many(&s.id, evs);
        let p = t.path.display().to_string();
        c.update(&s.id, |x| {
            x.ext_file = Some(p);
            x.ext_offset = next;
            x.live_at = Some(now);
            if last.is_some() {
                x.last_text = last;
            }
        });
        touched.insert(if tool == "codex" { "codex" } else { "claude-code" });
    }
    drop(guard);
    for t in touched {
        mark(t);
    }
    added
}

/// Saves how far each followed file was read (app exit), so Omnex's own last turn isn't shown again.
pub fn persist() {
    let Ok(c) = code() else { return };
    let guard = TAILS.lock().unwrap_or_else(|e| e.into_inner());
    let Some(tails) = guard.as_ref() else { return };
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        for s in st.sessions.iter_mut() {
            if let Some(t) = tails.get(&s.id) {
                let len = if t.busy { std::fs::metadata(&t.path).map(|m| m.len()).unwrap_or(t.offset) } else { t.offset };
                s.ext_file = Some(t.path.display().to_string());
                s.ext_offset = len;
            }
        }
    }
    c.save();
}

/// "Sync now": look for live sessions and read every followed file right away.
pub fn sync_now() -> usize {
    follow() + tick()
}

/// Sessions brought in from (Claude Code, Codex).
pub fn counts() -> (usize, usize) {
    let Ok(c) = code() else { return (0, 0) };
    let st = c.state.lock().unwrap_or_else(|e| e.into_inner());
    let n = |o: &str| st.sessions.iter().filter(|s| s.origin.as_deref() == Some(o)).count();
    (n("claude"), n("codex"))
}

/// Background loop (started by `code::init`).
pub fn start() {
    std::thread::spawn(|| {
        let mut n: u64 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(TICK_MS));
            n += 1;
            if n % FOLLOW_EVERY == 1 {
                follow();
            }
            tick();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const CLAUDE: &str = r#"{"type":"summary","summary":"Fix login"}
{"type":"user","cwd":"C:\\repo","sessionId":"s1","timestamp":"2026-12-05T10:00:00Z","message":{"role":"user","content":"Fix the login bug"}}
{"type":"assistant","timestamp":"2026-12-05T10:00:03Z","message":{"role":"assistant","content":[{"type":"thinking","thinking":"hmm"},{"type":"text","text":"Looking at auth.ts."}]}}
{"type":"assistant","timestamp":"2026-12-05T10:00:04Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Edit","input":{"file_path":"C:\\repo\\auth.ts","old_string":"a","new_string":"b"}}]}}
{"type":"user","timestamp":"2026-12-05T10:00:05Z","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"The file was updated."}]}}
{"type":"user","isMeta":true,"message":{"role":"user","content":"Caveat: local commands"}}
{"type":"user","message":{"role":"user","content":"<command-name>/clear</command-name>"}}
{"type":"assistant","isSidechain":true,"message":{"role":"assistant","content":[{"type":"text","text":"subagent"}]}}
{"type":"assistant","timestamp":"2026-12-05T10:00:09Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"npm test"}}]}}
{"type":"user","timestamp":"2026-12-05T10:00:20Z","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t2","is_error":true,"content":[{"type":"text","text":"1 failing"}]}]}}
"#;

    const CODEX: &str = r#"{"timestamp":"2026-12-05T11:00:00Z","type":"session_meta","payload":{"id":"019a","cwd":"C:\\proj"}}
{"timestamp":"2026-12-05T11:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>cwd</environment_context>"}]}}
{"timestamp":"2026-12-05T11:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Add a health check"}]}}
{"timestamp":"2026-12-05T11:00:01Z","type":"event_msg","payload":{"type":"user_message","message":"Add a health check"}}
{"timestamp":"2026-12-05T11:00:02Z","type":"response_item","payload":{"type":"reasoning","summary":[]}}
{"timestamp":"2026-12-05T11:00:03Z","type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"{\"command\":[\"bash\",\"-lc\",\"ls src\"]}","call_id":"c1"}}
{"timestamp":"2026-12-05T11:00:04Z","type":"response_item","payload":{"type":"function_call_output","call_id":"c1","output":"{\"output\":\"main.rs\\n\",\"metadata\":{\"exit_code\":0}}"}}
{"timestamp":"2026-12-05T11:00:05Z","type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","call_id":"c2","input":"*** Begin Patch\n*** Update File: src/main.rs\n@@\n-a\n+b\n*** Add File: src/health.rs\n+x\n*** End Patch"}}
{"timestamp":"2026-12-05T11:00:06Z","type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"c2","output":"Success"}}
{"timestamp":"2026-12-05T11:00:07Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Added /health."}]}}
"#;

    fn lines(s: &str) -> Vec<String> {
        s.lines().map(str::to_string).collect()
    }

    #[test]
    fn claude_lines_become_messages_tools_and_edits() {
        let ev = events_of("claude", &lines(CLAUDE));
        let kinds: Vec<&str> = ev.iter().map(|e| e["t"].as_str().unwrap()).collect();
        assert_eq!(kinds, vec!["user", "text", "tool", "toolResult", "tool", "toolResult"]);
        assert_eq!(ev[0]["text"], "Fix the login bug");
        assert_eq!(ev[1]["text"], "Looking at auth.ts.");
        assert_eq!(ev[2]["name"], "Edit");
        assert!(ev[2]["summary"].as_str().unwrap().contains("auth.ts"), "{}", ev[2]["summary"]);
        assert_eq!(ev[3]["id"], "t1");
        assert_eq!(ev[3]["ok"], true);
        assert_eq!(ev[5]["ok"], false);
        assert_eq!(ev[5]["text"], "1 failing");
        assert!(ev.iter().all(|e| e["ext"] == "claude"));
        assert_eq!(ev[0]["at"], 1_796_464_800_000i64);
    }

    #[test]
    fn codex_lines_become_messages_commands_and_patches() {
        let ev = events_of("codex", &lines(CODEX));
        let kinds: Vec<&str> = ev.iter().map(|e| e["t"].as_str().unwrap()).collect();
        assert_eq!(kinds, vec!["user", "tool", "toolResult", "tool", "toolResult", "text"]);
        assert_eq!(ev[0]["text"], "Add a health check", "environment blocks and event duplicates are left out");
        assert_eq!(ev[1]["summary"], "Bash: ls src");
        assert_eq!(ev[2]["text"], "main.rs\n");
        assert_eq!(ev[2]["ok"], true);
        assert_eq!(ev[3]["name"], "Edit");
        assert_eq!(ev[3]["summary"], "Edit: src/main.rs, src/health.rs");
        assert_eq!(ev[4]["id"], "c2");
        assert_eq!(ev[5]["text"], "Added /health.");
        assert!(ev.iter().all(|e| e["ext"] == "codex"));
    }

    #[test]
    fn tailing_reads_only_complete_new_lines() {
        let p = std::env::temp_dir().join(format!("omnex-live-{}.jsonl", super::super::new_id()));
        let mut all = lines(CLAUDE);
        let first: String = all.drain(..3).map(|l| l + "\n").collect();
        std::fs::write(&p, &first).unwrap();
        let (l1, off1) = read_new(&p, 0).unwrap();
        assert_eq!(l1.len(), 3);
        assert_eq!(events_of("claude", &l1).len(), 2, "user + text");
        // The CLI writes one more line in two pieces: nothing until the newline arrives.
        let next = format!("{}\n", all[0]);
        let (a, b) = next.split_at(25);
        let mut f = std::fs::OpenOptions::new().append(true).open(&p).unwrap();
        f.write_all(a.as_bytes()).unwrap();
        f.flush().unwrap();
        let (l2, off2) = read_new(&p, off1).unwrap();
        assert!(l2.is_empty());
        assert_eq!(off2, off1, "a half-written line waits");
        f.write_all(b.as_bytes()).unwrap();
        f.flush().unwrap();
        let (l3, off3) = read_new(&p, off2).unwrap();
        assert_eq!(l3.len(), 1);
        let ev = events_of("claude", &l3);
        assert_eq!(ev[0]["t"], "tool");
        // Nothing new: nothing read twice.
        let (l4, off4) = read_new(&p, off3).unwrap();
        assert!(l4.is_empty() && off4 == off3);
        // The rest at once, then a rewrite (shorter file) starts over at its end.
        let rest: String = all[1..].iter().map(|l| format!("{l}\r\n")).collect();
        f.write_all(rest.as_bytes()).unwrap();
        f.flush().unwrap();
        drop(f);
        let (l5, off5) = read_new(&p, off4).unwrap();
        assert_eq!(l5.len(), all.len() - 1);
        assert!(!l5[0].ends_with('\r'));
        assert_eq!(read_all(&p).1, off5, "the whole file ends where tailing did");
        std::fs::write(&p, "{}\n").unwrap();
        let (l6, off6) = read_new(&p, off5).unwrap();
        assert!(l6.is_empty());
        assert_eq!(off6, 3);
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn commands_and_patches_read_cleanly() {
        assert_eq!(command_text(&json!(["bash", "-lc", "cargo test"])), "cargo test");
        assert_eq!(command_text(&json!(["/bin/zsh", "-c", "ls"])), "ls");
        assert_eq!(command_text(&json!(["git", "status"])), "git status");
        assert_eq!(command_text(&json!("npm run build")), "npm run build");
        assert_eq!(patch_files("*** Begin Patch\n*** Delete File: old.txt\n*** End Patch"), vec!["old.txt"]);
        assert!(is_prompt("Fix it") && !is_prompt("<command-name>/model</command-name>") && !is_prompt("   "));
    }
}
