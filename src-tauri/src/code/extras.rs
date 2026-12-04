//! 5.10: the Code page's helpers — sessions from Claude Code / Codex (N155), run, preview and test
//! (N149), @-mentions and the one editor for CLAUDE.md and AGENTS.md (N152).
use super::{agent, code, emit, invalid, new_id, run, same_path, Environment, RunState, Session};
use crate::{error::AppResult, storage::now_ms};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
};

fn read_head(p: &Path, max: u64) -> String {
    use std::io::Read;
    let mut s = String::new();
    if let Ok(f) = std::fs::File::open(p) {
        let _ = f.take(max).read_to_string(&mut s);
    }
    s
}

/// A Codex rollout file name ends with the thread id (a UUID).
pub fn codex_thread_id(stem: &str) -> String {
    if stem.len() >= 36 {
        let tail = &stem[stem.len() - 36..];
        if tail.chars().filter(|c| *c == '-').count() == 4 && tail.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return tail.to_string();
        }
    }
    stem.to_string()
}

fn first_prompt(msgs: &[crate::session_sync::SyncedMessage]) -> String {
    msgs.iter()
        .filter(|m| m.role == "user")
        .map(|m| m.text.trim())
        .find(|t| !t.is_empty() && !t.starts_with('<') && !t.starts_with("Caveat:"))
        .map(|t| t.lines().next().unwrap_or(t).chars().take(90).collect())
        .unwrap_or_else(|| "Untitled session".into())
}

/// Sessions Claude Code and Codex ran in this environment's folders outside Omnex (kept in sync).
pub fn external(env_id: &str) -> AppResult<Value> {
    let c = code()?;
    let e = c.env(env_id)?;
    let ours: Vec<String> = c.state.lock().unwrap_or_else(|x| x.into_inner()).sessions.iter().filter_map(|s| s.agent_session.clone()).collect();
    let mut found: Vec<super::Found> = super::scan().into_iter().filter(|f| e.folders.iter().any(|d| same_path(d, &f.folder)) && !ours.iter().any(|o| o == &f.id)).collect();
    found.sort_by(|a, b| b.at.cmp(&a.at));
    found.truncate(40);
    let out: Vec<Value> = found
        .into_iter()
        .map(|f| {
            let head = read_head(&f.path, 96 * 1024);
            let (_, msgs) = if f.tool == "codex" { crate::session_sync::parse_codex(&head) } else { crate::session_sync::parse_claude(&head) };
            json!({"tool": f.tool, "sessionId": f.id, "title": first_prompt(&msgs), "at": f.at})
        })
        .collect();
    Ok(json!(out))
}

/// Brings a Claude Code / Codex session into Omnex: its recent messages show, and sending continues it.
pub fn adopt(env_id: &str, tool: &str, session_id: &str, title: &str) -> AppResult<Session> {
    let c = code()?;
    let e = c.env(env_id)?;
    if session_id.is_empty() || !session_id.chars().all(|x| x.is_ascii_alphanumeric() || x == '-') {
        return Err(invalid("Invalid session id."));
    }
    if let Some(s) = c.state.lock().unwrap_or_else(|x| x.into_inner()).sessions.iter().find(|s| s.agent_session.as_deref() == Some(session_id)) {
        return Ok(s.clone());
    }
    let folder = e.folders.first().cloned().ok_or_else(|| invalid("This environment has no folder."))?;
    let ag = agent::Agent::parse(tool);
    let file = super::scan().into_iter().find(|f| f.id == session_id && (f.tool == "codex") == (ag == agent::Agent::Codex));
    let now = now_ms();
    let s = Session {
        id: new_id(),
        env_id: e.id.clone(),
        title: if title.trim().is_empty() { "Imported session".into() } else { title.trim().chars().take(120).collect() },
        agent: ag.id().into(),
        effort: "high".into(),
        mode: "ask".into(),
        status: "idle".into(),
        cwd: file.as_ref().map(|f| f.folder.clone()).filter(|f| Path::new(f).is_dir()).unwrap_or(folder),
        agent_session: Some(session_id.to_string()),
        origin: Some(ag.id().into()),
        created_at: now,
        updated_at: now,
        ..Default::default()
    };
    c.state.lock().unwrap_or_else(|x| x.into_inner()).sessions.push(s.clone());
    c.save();
    if let Some(f) = file {
        if std::fs::metadata(&f.path).map(|m| m.len()).unwrap_or(u64::MAX) < 30 * 1024 * 1024 {
            let text = std::fs::read_to_string(&f.path).unwrap_or_default();
            let (_, msgs) = if f.tool == "codex" { crate::session_sync::parse_codex(&text) } else { crate::session_sync::parse_claude(&text) };
            let keep: Vec<_> = msgs.iter().filter(|m| !m.text.trim().is_empty() && !m.text.trim_start().starts_with('<')).collect();
            let skip = keep.len().saturating_sub(30);
            if skip > 0 {
                c.push(&s.id, json!({"t": "note", "text": format!("{skip} earlier messages are in {}.", ag.name())}));
            }
            for m in keep.into_iter().skip(skip) {
                c.push(&s.id, json!({"t": if m.role == "user" { "user" } else { "text" }, "text": m.text.chars().take(8000).collect::<String>(), "at": m.at}));
            }
        }
    }
    c.push(&s.id, json!({"t": "note", "text": format!("Imported from {}. Send a message to continue it here.", ag.name())}));
    emit(json!({"kind": "envs"}));
    Ok(s)
}

/// Use in Claude Code / Codex: the instruction files are written, then the CLI opens in the folder.
pub fn use_in(e: &Environment, agent_id: &str) -> AppResult<()> {
    let folder = e.folders.first().ok_or_else(|| invalid("This environment has no folder."))?;
    let ins = instructions(&e.id)?;
    let shared = ins["shared"].as_str().unwrap_or("");
    if !shared.trim().is_empty() {
        instructions_save(&e.id, shared, ins["claude"].as_str().unwrap_or(""), ins["codex"].as_str().unwrap_or(""))?;
    }
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let ag = agent::Agent::parse(agent_id);
    let bin = super::session::binary(app, ag).ok_or_else(|| invalid(format!("{} isn't installed.", ag.name())))?;
    let line = crate::providers::cli::term_line(&bin, &[]);
    let vars: Vec<(String, String)> = e.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect();
    let _ = vars; // variables are for Omnex sessions; the terminal uses your own shell's
    crate::providers::cli::open_console_in(Path::new(folder), &line, ag.tool().strip_env(), None).map_err(invalid)
}

// ------------------------------------------------------------------ run, preview and test

fn root_for(env_id: Option<&str>, session_id: Option<&str>) -> AppResult<(PathBuf, Option<Environment>, Option<Session>)> {
    let c = code()?;
    if let Some(sid) = session_id {
        let s = c.session(sid)?;
        let e = c.env(&s.env_id).ok();
        return Ok((PathBuf::from(&s.cwd), e, Some(s)));
    }
    let e = c.env(env_id.unwrap_or(""))?;
    let f = e.folders.first().cloned().ok_or_else(|| invalid("This environment has no folder."))?;
    Ok((PathBuf::from(f), Some(e), None))
}

pub fn commands(env_id: &str) -> AppResult<Value> {
    let (root, e, _) = root_for(Some(env_id), None)?;
    let d = run::detect(&root);
    let e = e.unwrap_or_default();
    Ok(json!({
        "run": e.run_cmd.clone().or_else(|| d.run.clone()),
        "test": e.test_cmd.clone().or_else(|| d.test.clone()),
        "saved": {"run": e.run_cmd, "test": e.test_cmd},
        "detected": {"run": d.run, "test": d.test, "kind": d.kind, "notes": d.notes},
    }))
}

pub fn commands_save(env_id: &str, run_cmd: Option<String>, test_cmd: Option<String>) -> AppResult<()> {
    let c = code()?;
    {
        let mut st = c.state.lock().unwrap_or_else(|x| x.into_inner());
        let e = st.envs.iter_mut().find(|e| e.id == env_id).ok_or_else(|| invalid("Environment not found."))?;
        e.run_cmd = run_cmd.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        e.test_cmd = test_cmd.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    }
    c.save();
    emit(json!({"kind": "envs"}));
    Ok(())
}

/// Starts the project's dev server ("run") or tests ("test") in the session's worktree or the folder.
pub fn run_start(env_id: Option<String>, session_id: Option<String>, kind: &str, command: Option<String>) -> AppResult<Value> {
    let c = code()?;
    let kind = if kind == "test" { "test" } else { "run" };
    let (root, e, s) = root_for(env_id.as_deref(), session_id.as_deref())?;
    let saved = e.as_ref().and_then(|e| if kind == "test" { e.test_cmd.clone() } else { e.run_cmd.clone() });
    let cmd = command.filter(|c| !c.trim().is_empty()).or(saved).or_else(|| {
        let d = run::detect(&root);
        if kind == "test" { d.test } else { d.run }
    });
    let cmd = cmd.ok_or_else(|| invalid(if kind == "test" { "Omnex couldn't find a test command. Add one in Run settings." } else { "Omnex couldn't find a start command. Add one in Run settings." }))?;
    let key = format!("{}:{kind}", s.as_ref().map(|s| s.id.clone()).or_else(|| e.as_ref().map(|e| e.id.clone())).unwrap_or_default());
    let _ = run_stop(&key);
    let vars: Vec<(String, String)> = e.as_ref().map(|e| e.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect()).unwrap_or_default();
    let k1 = key.clone();
    let k2 = key.clone();
    let sid = s.as_ref().map(|s| s.id.clone());
    let kind_s = kind.to_string();
    c.runs.lock().unwrap_or_else(|x| x.into_inner()).insert(key.clone(), RunState { lines: VecDeque::new(), url: None, exit: None, command: cmd.clone(), cwd: root.display().to_string(), kind: kind.into(), session: sid.clone(), started: now_ms(), handle: None });
    let h = run::spawn(
        &root,
        &cmd,
        &vars,
        move |line, err| {
            let Ok(c) = code() else { return };
            let mut found = None;
            if let Some(r) = c.runs.lock().unwrap_or_else(|x| x.into_inner()).get_mut(&k1) {
                r.lines.push_back((err, line.to_string()));
                while r.lines.len() > 3000 {
                    r.lines.pop_front();
                }
                if r.url.is_none() {
                    if let Some(u) = run::find_url(line) {
                        r.url = Some(u.clone());
                        found = Some(u);
                    }
                }
            }
            emit(json!({"kind": "run", "key": k1, "line": line, "err": err, "url": found}));
        },
        move |code_| {
            let Ok(c) = code() else { return };
            let lines: Vec<String> = {
                let mut g = c.runs.lock().unwrap_or_else(|x| x.into_inner());
                match g.get_mut(&k2) {
                    Some(r) => {
                        r.exit = Some(code_);
                        r.handle = None;
                        r.lines.iter().map(|(_, l)| l.clone()).collect()
                    }
                    None => vec![],
                }
            };
            let summary = run::summarize_test_output(&lines, code_);
            if kind_s == "test" {
                if let Some(sid) = &sid {
                    c.push(sid, json!({"t": "test", "ok": code_ == Some(0), "summary": summary}));
                }
            }
            emit(json!({"kind": "run", "key": k2, "exit": code_, "summary": summary}));
        },
    )?;
    if let Some(r) = c.runs.lock().unwrap_or_else(|x| x.into_inner()).get_mut(&key) {
        if r.exit.is_none() {
            r.handle = Some(h);
        }
    }
    Ok(json!({"key": key, "command": cmd, "cwd": root.display().to_string()}))
}

pub fn run_stop(key: &str) -> AppResult<()> {
    let c = code()?;
    if let Some(r) = c.runs.lock().unwrap_or_else(|x| x.into_inner()).get_mut(key) {
        if let Some(h) = r.handle.take() {
            h.stop();
        }
    }
    Ok(())
}

pub fn run_log(key: &str) -> AppResult<Value> {
    let c = code()?;
    let g = c.runs.lock().unwrap_or_else(|x| x.into_inner());
    let Some(r) = g.get(key) else { return Ok(json!({"lines": [], "running": false})) };
    let lines: Vec<String> = r.lines.iter().map(|(_, l)| l.clone()).collect();
    Ok(json!({
        "lines": r.lines.iter().map(|(e, l)| json!([e, l])).collect::<Vec<_>>(),
        "url": r.url,
        "exit": r.exit.flatten(),
        "running": r.handle.is_some(),
        "command": r.command,
        "cwd": r.cwd,
        "kind": r.kind,
        "summary": r.exit.map(|e| run::summarize_test_output(&lines, e)),
    }))
}

pub fn runs() -> Value {
    let Ok(c) = code() else { return json!([]) };
    let g = c.runs.lock().unwrap_or_else(|x| x.into_inner());
    json!(g.iter().map(|(k, r)| json!({"key": k, "kind": r.kind, "running": r.handle.is_some(), "url": r.url, "session": r.session, "command": r.command, "started": r.started})).collect::<Vec<_>>())
}

// ------------------------------------------------------------------ @-mentions

const SKIP: &[&str] = &[".git", "node_modules", "target", ".omnex", "dist", "build", ".next", ".venv", "venv", "__pycache__", ".dart_tool", ".gradle", ".idea", ".vscode", "coverage"];

/// Files and folders for @-mentions, best matches first.
pub fn files(env_id: Option<String>, session_id: Option<String>, q: &str) -> AppResult<Value> {
    let (root, _, _) = root_for(env_id.as_deref(), session_id.as_deref())?;
    let q = q.trim().to_lowercase().replace('\\', "/");
    let mut found: Vec<(i32, String, bool)> = Vec::new();
    let mut stack = vec![root.clone()];
    let mut seen = 0usize;
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for ent in rd.flatten() {
            seen += 1;
            if seen > 30_000 {
                break;
            }
            let name = ent.file_name().to_string_lossy().to_string();
            let is_dir = ent.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir && SKIP.contains(&name.as_str()) {
                continue;
            }
            let rel = ent.path().strip_prefix(&root).map(|p| p.display().to_string().replace('\\', "/")).unwrap_or_default();
            let low = rel.to_lowercase();
            let score = if q.is_empty() {
                -(rel.matches('/').count() as i32)
            } else if name.to_lowercase() == q {
                100
            } else if name.to_lowercase().starts_with(&q) {
                80
            } else if name.to_lowercase().contains(&q) {
                60
            } else if low.contains(&q) {
                40
            } else {
                i32::MIN
            };
            if score > i32::MIN {
                found.push((score, rel, is_dir));
            }
            if is_dir {
                stack.push(ent.path());
            }
        }
    }
    found.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.len().cmp(&b.1.len())));
    found.truncate(40);
    Ok(json!({"root": root.display().to_string(), "items": found.into_iter().map(|(_, p, d)| json!({"path": p, "dir": d})).collect::<Vec<_>>()}))
}

/// Strips a web page to readable text (for @-mentioning a page).
pub fn html_text(html: &str) -> (String, String) {
    let title = regex::Regex::new(r"(?is)<title[^>]*>(.*?)</title>").ok().and_then(|r| r.captures(html)).map(|c| c[1].trim().to_string()).unwrap_or_default();
    let mut s = html.to_string();
    for pat in [r"(?is)<script.*?</script>", r"(?is)<style.*?</style>", r"(?is)<noscript.*?</noscript>", r"(?is)<svg.*?</svg>"] {
        if let Ok(r) = regex::Regex::new(pat) {
            s = r.replace_all(&s, " ").into_owned();
        }
    }
    if let Ok(r) = regex::Regex::new(r"(?i)<br\s*/?>|</p>|</div>|</li>|</h[1-6]>|</tr>") {
        s = r.replace_all(&s, "\n").into_owned();
    }
    if let Ok(r) = regex::Regex::new(r"(?s)<[^>]+>") {
        s = r.replace_all(&s, " ").into_owned();
    }
    let s = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'");
    let text: Vec<String> = s.lines().map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|l| !l.is_empty()).collect();
    (title, text.join("\n"))
}

pub fn fetch_page(url: &str) -> AppResult<Value> {
    let u = reqwest::Url::parse(url.trim()).map_err(|_| invalid("That isn't a web address."))?;
    if !["http", "https"].contains(&u.scheme()) {
        return Err(invalid("Only http and https pages can be mentioned."));
    }
    let body = tauri::async_runtime::block_on(async move {
        let r = crate::providers::http().get(u).timeout(std::time::Duration::from_secs(15)).send().await.map_err(|e| invalid(format!("Couldn't open the page: {e}")))?;
        if !r.status().is_success() {
            return Err(invalid(format!("The page answered {}.", r.status())));
        }
        let b = r.bytes().await.map_err(|e| invalid(e.to_string()))?;
        Ok::<_, crate::error::AppError>(String::from_utf8_lossy(&b[..b.len().min(3_000_000)]).into_owned())
    })?;
    let (title, text) = html_text(&body);
    Ok(json!({"title": title, "text": text.chars().take(20_000).collect::<String>()}))
}

// ------------------------------------------------------------------ CLAUDE.md and AGENTS.md

pub const ONLY_MARK: &str = "<!-- omnex: agent-only below -->";

/// Splits an instruction file into the shared part and the agent-only part.
pub fn split_instructions(text: &str) -> (String, String, bool) {
    match text.find(ONLY_MARK) {
        Some(i) => (text[..i].trim_end().to_string(), text[i + ONLY_MARK.len()..].trim().to_string(), true),
        None => (text.trim_end().to_string(), String::new(), false),
    }
}

pub fn join_instructions(shared: &str, only: &str) -> String {
    let mut out = shared.trim_end().to_string();
    if !only.trim().is_empty() {
        out.push_str(&format!("\n\n{ONLY_MARK}\n\n{}", only.trim()));
    }
    out.push('\n');
    out
}

pub fn instructions(env_id: &str) -> AppResult<Value> {
    let c = code()?;
    let e = c.env(env_id)?;
    let folder = PathBuf::from(e.folders.first().ok_or_else(|| invalid("This environment has no folder."))?);
    let cl = std::fs::read_to_string(folder.join("CLAUDE.md")).ok();
    let ag = std::fs::read_to_string(folder.join("AGENTS.md")).ok();
    let (cs, conly, cm) = split_instructions(cl.as_deref().unwrap_or(""));
    let (xs, xonly, xm) = split_instructions(ag.as_deref().unwrap_or(""));
    let (shared, codex, note) = match (&cl, &ag) {
        (Some(_), Some(_)) if !cm && !xm && cs.trim() != xs.trim() => (cs.clone(), xs.clone(), Some("CLAUDE.md and AGENTS.md were different, so AGENTS.md's text is under Codex only. Move what both should read into Shared.")),
        (Some(_), _) => (cs.clone(), xonly.clone(), None),
        (None, Some(_)) => (xs.clone(), xonly.clone(), None),
        (None, None) => (String::new(), String::new(), None),
    };
    Ok(json!({"folder": folder.display().to_string(), "shared": shared, "claude": conly, "codex": codex, "hasClaude": cl.is_some(), "hasAgents": ag.is_some(), "note": note}))
}

/// One editor, both files: CLAUDE.md = shared + Claude-only, AGENTS.md = shared + Codex-only.
pub fn instructions_save(env_id: &str, shared: &str, claude: &str, codex: &str) -> AppResult<()> {
    let c = code()?;
    let e = c.env(env_id)?;
    let folder = PathBuf::from(e.folders.first().ok_or_else(|| invalid("This environment has no folder."))?);
    std::fs::write(folder.join("CLAUDE.md"), join_instructions(shared, claude))?;
    std::fs::write(folder.join("AGENTS.md"), join_instructions(shared, codex))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_ids_come_from_rollout_names() {
        assert_eq!(codex_thread_id("rollout-2026-12-04T10-00-00-01a24254-a2e9-7d23-972f-8c7ce22efd29"), "01a24254-a2e9-7d23-972f-8c7ce22efd29");
        assert_eq!(codex_thread_id("abc"), "abc");
    }

    #[test]
    fn instructions_round_trip_with_agent_only_parts() {
        let t = join_instructions("# Project\nUse tabs.", "Run cargo test before done.");
        let (shared, only, marked) = split_instructions(&t);
        assert!(marked);
        assert_eq!(shared, "# Project\nUse tabs.");
        assert_eq!(only, "Run cargo test before done.");
        assert_eq!(join_instructions("x", ""), "x\n");
        let (s2, o2, m2) = split_instructions("plain");
        assert_eq!((s2.as_str(), o2.as_str(), m2), ("plain", "", false));
    }

    #[test]
    fn pages_become_text() {
        let (t, x) = html_text("<html><title> Docs </title><style>a{}</style><p>Hello&nbsp;<b>there</b></p><script>bad()</script><div>Two</div></html>");
        assert_eq!(t, "Docs");
        assert!(x.contains("Hello there") && x.contains("Two") && !x.contains("bad"));
    }
}
