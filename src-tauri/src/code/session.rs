//! 5.10: Code sessions — start, steer, review, pull requests, finish, and keep going on another AI.
use super::{agent, code, emit, git, invalid, new_id, notice, s as field, Pr, Session};
use crate::{error::AppResult, storage::{now_ms, Db}};
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, sync::Arc};
use tauri::{AppHandle, Manager};

/// The CLI for an agent (Connections → path first, then the usual places).
pub fn binary(app: &AppHandle, a: agent::Agent) -> Option<PathBuf> {
    let path = app.state::<Db>().provider_endpoint(a.provider()).ok().flatten().unwrap_or_default();
    crate::providers::cli::find_binary(a.tool(), &path)
}

fn account_home(app: &AppHandle, account: Option<&str>) -> Option<(String, String)> {
    let id = account?;
    let (acc, home) = crate::accounts::cli_profiles(&app.state::<Db>()).ok()?.into_iter().find(|(a, _)| a.id == id)?;
    let key = if acc.provider == "codex-cli" { "CODEX_HOME" } else { "CLAUDE_CONFIG_DIR" };
    Some((key.into(), home.display().to_string()))
}

fn account_label(app: &AppHandle, account: Option<&str>) -> Option<String> {
    let id = account?;
    crate::accounts::cli_profiles(&app.state::<Db>()).ok()?.into_iter().find(|(a, _)| a.id == id).map(|(a, _)| a.label)
}

/// Rough context window, for the "context left" figure.
fn window(agent: &str, model: Option<&str>) -> f64 {
    let m = model.unwrap_or("").to_lowercase();
    if m.contains("1m") {
        1_000_000.0
    } else if agent == "codex" {
        272_000.0
    } else {
        200_000.0
    }
}

fn running_count() -> usize {
    let Ok(c) = code() else { return 0 };
    c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|s| ["running", "starting"].contains(&s.status.as_str())).count()
}

fn slot_free() -> bool {
    let cap = super::max_parallel();
    cap == 0 || running_count() < cap
}

/// A session's name from its first message: the first line, at most 60 characters.
pub fn title_from(prompt: &str) -> String {
    let line = prompt.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("New session");
    let mut t: String = line.chars().take(60).collect();
    if line.chars().count() > 60 {
        if let Some(i) = t.rfind(' ').filter(|i| *i > 30) {
            t.truncate(i);
        }
        t.push('…');
    }
    t
}

/// Starts a session: worktree (when the folder is a git repository), process, first message.
pub fn start(a: &Value) -> AppResult<Session> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let env = c.env(&field(a, "envId"))?;
    let folder = a["folder"].as_str().map(str::to_string).filter(|f| env.folders.iter().any(|x| super::same_path(x, f))).or_else(|| env.folders.first().cloned()).ok_or_else(|| invalid("Add a folder to this environment first."))?;
    if !Path::new(&folder).is_dir() {
        return Err(invalid(format!("{folder} no longer exists. Edit the environment to pick its folder again.")));
    }
    let prompt = field(a, "prompt").trim().to_string();
    if prompt.is_empty() {
        return Err(invalid("Describe the task first."));
    }
    let ag = agent::Agent::parse(&field(a, "agent"));
    if binary(app, ag).is_none() {
        return Err(invalid(format!("{} isn't installed on this PC. Install it from AI & Setup → Connections.", ag.name())));
    }
    let mode = match field(a, "mode").as_str() {
        m @ ("plan" | "ask" | "acceptEdits" | "auto") => m.to_string(),
        _ => "ask".to_string(),
    };
    let title = a["title"].as_str().filter(|t| !t.trim().is_empty()).map(str::to_string).unwrap_or_else(|| title_from(&prompt));
    let want_tree = a["worktree"].as_bool().unwrap_or(env.worktrees);
    let repo = git::repo_root(Path::new(&folder));
    let tree = match (&repo, want_tree) {
        (Some(r), true) => Some(git::worktree_add(r, &title)?),
        _ => None,
    };
    if mode == "auto" && tree.is_none() {
        return Err(invalid("Auto runs only inside a worktree. Pick Ask or Accept edits, or turn worktrees on for this session (the folder must be a git repository)."));
    }
    let account = super::opt(a, "account");
    let now = now_ms();
    let s = Session {
        id: new_id(),
        env_id: env.id.clone(),
        title,
        agent: ag.id().into(),
        account_label: account_label(app, account.as_deref()),
        account,
        model: super::opt(a, "model").filter(|m| m != "smart"),
        effort: super::opt(a, "effort").unwrap_or_else(|| "high".into()),
        mode,
        status: "starting".into(),
        cwd: tree.as_ref().map(|t| t.path.clone()).unwrap_or_else(|| folder.clone()),
        repo: tree.as_ref().map(|t| t.repo.clone()).or_else(|| repo.map(|r| r.display().to_string())),
        worktree: tree.as_ref().map(|t| t.path.clone()),
        branch: tree.as_ref().map(|t| t.branch.clone()),
        base: tree.as_ref().map(|t| t.base.clone()),
        base_branch: tree.as_ref().and_then(|t| t.base_branch.clone()),
        created_at: now,
        updated_at: now,
        ..Default::default()
    };
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(e) = st.envs.iter_mut().find(|e| e.id == env.id) {
            e.last_used = now;
        }
        st.sessions.push(s.clone());
    }
    c.save();
    c.push(&s.id, json!({"t": "user", "text": prompt}));
    if let Some(t) = &tree {
        c.push(&s.id, json!({"t": "note", "text": format!("Working in its own worktree on branch {} (from {}).", t.branch, t.base_branch.clone().unwrap_or_else(|| t.base.chars().take(8).collect()))}));
    }
    if slot_free() {
        launch(&s.id, Some(&prompt))?;
    } else {
        c.update(&s.id, |x| {
            x.status = "queued".into();
            x.queued_prompt = Some(prompt.clone());
        });
        c.push(&s.id, json!({"t": "note", "text": format!("Queued: {} sessions are already running (Settings → Code changes the limit).", super::max_parallel())}));
    }
    emit(json!({"kind": "envs"}));
    c.session(&s.id)
}

/// Starts (or restarts) the process for a session and optionally sends a first message.
fn launch(id: &str, first: Option<&str>) -> AppResult<()> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    let env = c.env(&s.env_id).ok();
    let ag = agent::Agent::parse(&s.agent);
    let bin = binary(app, ag).ok_or_else(|| invalid(format!("{} isn't installed on this PC.", ag.name())))?;
    if !Path::new(&s.cwd).is_dir() {
        return Err(invalid("This session's folder is gone (the worktree was removed)."));
    }
    let (resume, fork) = match (&s.agent_session, &s.fork_from) {
        (Some(r), _) => (Some(r.clone()), false),
        (None, Some(f)) => (Some(f.clone()), true),
        _ => (None, false),
    };
    let home = account_home(app, s.account.as_deref());
    // Skills and connectors for this environment (5.10.1).
    let codex_home = home.as_ref().filter(|(k, _)| k == "CODEX_HOME").map(|(_, v)| v.as_str());
    let extra = env.as_ref().map(|e| super::tools::launch(e, codex_home)).unwrap_or_default();
    let mut add_dirs: Vec<String> = env.as_ref().map(|e| e.folders.iter().skip(1).cloned().collect()).unwrap_or_default();
    add_dirs.extend(extra.add_dir.clone());
    let spec = agent::Spec {
        agent: ag,
        bin,
        cwd: PathBuf::from(&s.cwd),
        vars: env.as_ref().map(|e| e.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect()).unwrap_or_default(),
        home,
        mode: s.mode.clone(),
        model: s.model.clone(),
        effort: Some(s.effort.clone()),
        resume,
        fork,
        add_dirs,
        deny: extra.deny,
        codex_config: extra.codex_config,
        skill_roots: extra.skill_roots,
        mcp_config: extra.mcp_config,
    };
    let sid = id.to_string();
    let on: agent::OnOut = Arc::new(move |o| on_out(&sid, o));
    let p = agent::Proc::spawn(spec, on)?;
    c.procs.lock().unwrap_or_else(|e| e.into_inner()).insert(id.to_string(), p.clone());
    c.update(id, |x| {
        x.status = "running".into();
        x.error = None;
        x.queued_prompt = None;
        x.limit = None;
    });
    if let Some(t) = first {
        p.send(t)?;
    }
    Ok(())
}

fn proc_of(id: &str) -> Option<Arc<agent::Proc>> {
    code().ok()?.procs.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned().filter(|p| p.alive())
}

/// Handles everything a session's process reports.
fn on_out(id: &str, o: agent::Out) {
    let Ok(c) = code() else { return };
    match o {
        agent::Out::Event(ev) => {
            let t = ev["t"].as_str().unwrap_or("").to_string();
            if t == "ask" {
                let summary = match ev["kind"].as_str() {
                    Some("plan") => "Plan ready for your review".to_string(),
                    Some("question") => "Has a question for you".to_string(),
                    _ => ev["summary"].as_str().unwrap_or("Wants permission").to_string(),
                };
                let s = c.update(id, |x| {
                    x.status = "waiting".into();
                    x.waiting = Some(summary.clone());
                    x.pending.push(ev.clone());
                    x.clone()
                });
                if let Some(s) = s {
                    notice("waiting", &format!("{} needs you", s.title), &format!("{} · {}", agent::Agent::parse(&s.agent).name(), summary));
                }
            } else if t == "text" {
                let txt = ev["text"].as_str().unwrap_or("").chars().take(300).collect::<String>();
                c.update(id, |x| x.last_text = Some(txt));
            } else if t == "tool"
                && super::notify_level() == "every"
                    && let Ok(s) = c.session(id) {
                        notice("step", &s.title, ev["summary"].as_str().unwrap_or(""));
                    }
            c.push(id, ev);
        }
        agent::Out::Delta(d) => c.delta(id, &d),
        agent::Out::AgentSession(a) => {
            c.update(id, |x| {
                x.agent_session = Some(a);
                x.fork_from = None;
            });
        }
        agent::Out::Turn { ok, cost } => {
            c.clear_delta(id);
            let stats = c.session(id).ok().and_then(|s| s.base.clone().map(|b| (s.cwd.clone(), b))).and_then(|(cwd, base)| git::diff_stat(Path::new(&cwd), &base).ok());
            let fixing = c.session(id).ok().and_then(|s| s.pr.and_then(|p| p.fixing));
            let s = c.update(id, |x| {
                if let Some(cst) = cost {
                    x.cost_usd += cst;
                }
                if let Some((f, a, d)) = stats {
                    x.files_changed = f;
                    x.adds = a;
                    x.dels = d;
                }
                if x.status != "limited" {
                    x.status = if !x.pending.is_empty() { "waiting".into() } else if ok { "idle".into() } else { "failed".into() };
                }
                if x.status != "waiting" {
                    x.waiting = None;
                }
                x.clone()
            });
            if let Some(s) = s {
                if let Some(check) = fixing {
                    finish_fix(&s, &check);
                } else if s.status == "idle" {
                    notice("done", &format!("{} is done", s.title), &s.last_text.clone().unwrap_or_else(|| "Ready for your review.".into()));
                } else if s.status == "failed" {
                    notice("failed", &format!("{} failed", s.title), "Open it in Code to see what went wrong.");
                }
            }
            pump_queue();
        }
        agent::Out::Usage { context, output } => {
            c.update(id, |x| {
                x.context_pct = Some((context as f64 / window(&x.agent, x.model.as_deref()) * 100.0).min(100.0));
                x.tokens_out = output;
            });
        }
        agent::Out::Plan(p) => {
            c.update(id, |x| x.plan_pct = Some(p));
        }
        agent::Out::Limit(text) => {
            let first = c.update(id, |x| {
                let first = x.status != "limited";
                x.status = "limited".into();
                x.limit = Some(text.clone());
                first
            });
            if first == Some(true) {
                c.push(id, json!({"t": "limit", "text": text}));
                if let Ok(s) = c.session(id) {
                    notice("limit", &format!("{} ran out of usage", s.title), "Keep going on another AI or account? Omnex asks before switching.");
                }
            }
        }
        agent::Out::Exit(code_, tail) => {
            c.procs.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
            c.clear_delta(id);
            c.update(id, |x| {
                x.pending.clear();
                x.waiting = None;
                if ["running", "starting", "waiting"].contains(&x.status.as_str()) {
                    let msg = tail.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").chars().take(400).collect::<String>();
                    if code_.unwrap_or(0) != 0 && !msg.is_empty() {
                        x.status = "failed".into();
                        x.error = Some(msg);
                    } else {
                        x.status = "stopped".into();
                    }
                }
            });
            pump_queue();
        }
    }
}

/// Starts queued sessions while there is room.
pub fn pump_queue() {
    let Ok(c) = code() else { return };
    loop {
        if !slot_free() {
            return;
        }
        let next = {
            let st = c.state.lock().unwrap_or_else(|e| e.into_inner());
            st.sessions.iter().filter(|s| s.status == "queued").min_by_key(|s| s.created_at).map(|s| (s.id.clone(), s.queued_prompt.clone()))
        };
        let Some((id, prompt)) = next else { return };
        if let Err(e) = launch(&id, prompt.as_deref()) {
            c.update(&id, |x| {
                x.status = "failed".into();
                x.error = Some(e.to_string());
            });
        }
    }
}

/// A message from you. Restarts the process (continuing the agent's session) when it isn't running.
pub fn send(id: &str, text: &str) -> AppResult<()> {
    let c = code()?;
    let text = text.trim();
    if text.is_empty() {
        return Err(invalid("Type a message first."));
    }
    let s = c.session(id)?;
    if s.finished.is_some() {
        return Err(invalid("This session is finished. Start a new one, or open a side chat."));
    }
    c.push(id, json!({"t": "user", "text": text}));
    match proc_of(id) {
        Some(p) => {
            p.send(text)?;
            c.update(id, |x| {
                if x.pending.is_empty() {
                    x.status = "running".into();
                }
            });
        }
        None => {
            if !slot_free() {
                c.update(id, |x| {
                    x.status = "queued".into();
                    x.queued_prompt = Some(text.to_string());
                });
                return Ok(());
            }
            launch(id, Some(text))?;
        }
    }
    Ok(())
}

pub fn stop(id: &str) -> AppResult<()> {
    let c = code()?;
    if let Some(p) = proc_of(id) {
        p.interrupt();
        // Codex keeps its process; Claude Code ends the turn. Either way the session stays open.
        std::thread::sleep(std::time::Duration::from_millis(300));
        if c.session(id)?.status == "waiting" {
            p.kill();
        }
    }
    c.update(id, |x| {
        if x.status == "queued" {
            x.queued_prompt = None;
        }
        x.status = "stopped".into();
        x.pending.clear();
        x.waiting = None;
    });
    c.push(id, json!({"t": "note", "text": "Stopped. Send a message to continue."}));
    Ok(())
}

/// Allow or deny a waiting prompt (permission, question).
pub fn decide(id: &str, rid: &str, allow: bool, input: Option<Value>, message: Option<String>) -> AppResult<()> {
    let c = code()?;
    let p = proc_of(id).ok_or_else(|| invalid("The session stopped before you answered. Send a message to continue."))?;
    p.answer(rid, allow, input, message.as_deref())?;
    c.update(id, |x| {
        x.pending.retain(|e| e["rid"].as_str() != Some(rid));
        if x.pending.is_empty() {
            x.status = "running".into();
            x.waiting = None;
        }
    });
    c.push(id, json!({"t": "answer", "rid": rid, "allow": allow}));
    Ok(())
}

/// Approve a plan (edited by you) and continue in the mode you pick (Ask or Accept edits).
pub fn plan_approve(id: &str, rid: Option<String>, plan: &str, mode: &str) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    let mode = if ["ask", "acceptEdits", "auto"].contains(&mode) { mode } else { "ask" };
    if mode == "auto" && s.worktree.is_none() {
        return Err(invalid("Auto runs only inside a worktree."));
    }
    c.update(id, |x| x.mode = mode.into());
    match (rid, agent::Agent::parse(&s.agent)) {
        (Some(rid), agent::Agent::Claude) => {
            let p = proc_of(id).ok_or_else(|| invalid("The session stopped. Send a message to continue."))?;
            p.answer(&rid, true, Some(json!({"plan": plan})), None)?;
            p.set_mode(mode);
            c.update(id, |x| {
                x.pending.retain(|e| e["rid"].as_str() != Some(rid.as_str()));
                if x.pending.is_empty() {
                    x.status = "running".into();
                    x.waiting = None;
                }
            });
            c.push(id, json!({"t": "answer", "rid": rid, "allow": true, "plan": plan}));
        }
        _ => {
            if let Some(p) = proc_of(id) {
                p.set_mode(mode);
            }
            send(id, &format!("The plan is approved. Carry it out now:\n\n{plan}"))?;
        }
    }
    Ok(())
}

pub fn set_mode(id: &str, mode: &str) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    if !["plan", "ask", "acceptEdits", "auto"].contains(&mode) {
        return Err(invalid("Unknown mode."));
    }
    if mode == "auto" && s.worktree.is_none() {
        return Err(invalid("Auto runs only inside a worktree."));
    }
    if let Some(p) = proc_of(id) {
        p.set_mode(mode);
    }
    c.update(id, |x| x.mode = mode.into());
    c.push(id, json!({"t": "note", "text": format!("Mode: {}", mode_name(mode))}));
    Ok(())
}

pub fn mode_name(m: &str) -> &'static str {
    match m {
        "plan" => "Plan",
        "acceptEdits" => "Accept edits",
        "auto" => "Auto",
        _ => "Ask",
    }
}

pub fn delete(id: &str) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    if s.worktree.is_some() && !s.shared && s.finished.is_none() && Path::new(&s.cwd).is_dir() {
        return Err(invalid("Finish it first (Merge, Keep as branch or Discard), so its worktree isn't left behind."));
    }
    if let Some(p) = proc_of(id) {
        p.kill();
    }
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        // 5.11: a Claude Code / Codex session you delete isn't followed back in by live sync.
        if let (Some("claude") | Some("codex"), Some(a)) = (s.origin.as_deref(), s.agent_session.clone()) {
            st.ignored_sessions.push(a);
            let n = st.ignored_sessions.len();
            if n > 2000 {
                st.ignored_sessions.drain(..n - 2000);
            }
        }
        st.sessions.retain(|x| x.id != id);
    }
    c.forget_log(id);
    c.save();
    emit(json!({"kind": "envs"}));
    Ok(())
}

/// A side chat: a fork of the same agent session in the same folder.
pub fn fork(id: &str) -> AppResult<Session> {
    let c = code()?;
    let s = c.session(id)?;
    let from = s.agent_session.clone().ok_or_else(|| invalid("Send the first message before opening a side chat."))?;
    let now = now_ms();
    let n = Session {
        id: new_id(),
        title: format!("Side chat: {}", s.title),
        status: "idle".into(),
        shared: true,
        agent_session: None,
        fork_from: Some(from),
        parent: Some(s.id.clone()),
        created_at: now,
        updated_at: now,
        pending: vec![],
        pr: None,
        cost_usd: 0.0,
        finished: None,
        handed_to: None,
        error: None,
        waiting: None,
        last_text: None,
        ..s.clone()
    };
    c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.push(n.clone());
    c.save();
    c.push(&n.id, json!({"t": "note", "text": format!("Side chat from \"{}\". It knows everything so far; nothing here changes the main session.", s.title)}));
    emit(json!({"kind": "envs"}));
    Ok(n)
}

fn base_of(s: &Session) -> AppResult<String> {
    if let Some(b) = &s.base {
        return Ok(b.clone());
    }
    let repo = git::repo_root(Path::new(&s.cwd)).ok_or_else(|| invalid("This folder isn't a git repository, so there is no diff to show."))?;
    git::head(&repo)
}

pub fn diff(id: &str) -> AppResult<Value> {
    let c = code()?;
    let s = c.session(id)?;
    let base = base_of(&s)?;
    let files = git::diff(Path::new(&s.cwd), &base)?;
    let (adds, dels) = files.iter().fold((0, 0), |a, f| (a.0 + f.adds, a.1 + f.dels));
    c.update(id, |x| {
        x.files_changed = files.len() as u32;
        x.adds = adds;
        x.dels = dels;
    });
    Ok(json!({"files": files, "base": base, "branch": s.branch, "worktree": s.worktree}))
}

pub fn revert_file(id: &str, path: &str) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    git::revert_file(Path::new(&s.cwd), &base_of(&s)?, path)?;
    c.push(id, json!({"t": "note", "text": format!("Undid your changes to {path}.")}));
    Ok(())
}

pub fn revert_hunk(id: &str, path: &str, hunk: usize) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    let files = git::diff(Path::new(&s.cwd), &base_of(&s)?)?;
    let f = files.iter().find(|f| f.path == path).ok_or_else(|| invalid("That file has no changes now."))?;
    git::revert_hunk(Path::new(&s.cwd), f, hunk)?;
    c.push(id, json!({"t": "note", "text": format!("Undid one change in {path}.")}));
    Ok(())
}

/// Review: your line comments go to the agent as one task.
pub fn send_comments(id: &str, comments: Vec<Value>, note: Option<String>) -> AppResult<()> {
    if comments.is_empty() && note.is_none() {
        return Err(invalid("Add a comment first."));
    }
    let mut msg = String::from("Review comments on your changes. Address each one, then tell me what you changed.\n");
    for (i, cm) in comments.iter().enumerate() {
        let path = cm["path"].as_str().unwrap_or("");
        let line = cm["line"].as_u64().map(|l| format!(":{l}")).unwrap_or_default();
        let code_line = cm["code"].as_str().filter(|c| !c.trim().is_empty()).map(|c| format!("\n   > {}", c.trim())).unwrap_or_default();
        msg.push_str(&format!("\n{}. {path}{line}{code_line}\n   {}\n", i + 1, cm["text"].as_str().unwrap_or("").trim()));
    }
    if let Some(n) = note.filter(|n| !n.trim().is_empty()) {
        msg.push_str(&format!("\nOverall: {}\n", n.trim()));
    }
    send(id, &msg)
}

/// A one-shot answer from Claude Code's smallest model (commit messages, PR text, summaries).
/// Returns None when Claude Code isn't installed or doesn't answer in time.
pub fn ai_text(prompt: &str, input: &str) -> Option<String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let app = super::app()?;
    let bin = binary(app, agent::Agent::Claude)?;
    let mut c = Command::new(bin);
    for k in crate::providers::cli::Tool::Claude.strip_env() {
        c.env_remove(k);
    }
    if let Some((k, v)) = crate::accounts::cli_env("claude-cli") {
        c.env(k, v);
        c.env_remove("CLAUDE_SECURESTORAGE_CONFIG_DIR");
        c.env_remove("CLAUDE_CODE_OAUTH_TOKEN");
    }
    let dir = std::env::temp_dir().join("omnex-cli-sandbox");
    let _ = std::fs::create_dir_all(&dir);
    c.args(["-p", "--model", "haiku", "--output-format", "text", "--tools", ""]).current_dir(dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c.spawn().ok()?;
    if let Some(mut w) = child.stdin.take() {
        let _ = w.write_all(format!("{prompt}

---

{input}").as_bytes());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let pid = child.id();
    std::thread::spawn(move || {
        let out = child.wait_with_output().ok();
        let _ = tx.send(out);
    });
    match rx.recv_timeout(std::time::Duration::from_secs(90)) {
        Ok(Some(o)) if o.status.success() => Some(String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|s| !s.is_empty()),
        Ok(_) => None,
        Err(_) => {
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let mut k = Command::new("taskkill");
                k.args(["/T", "/F", "/PID", &pid.to_string()]).creation_flags(0x0800_0000);
                let _ = k.output();
            }
            let _ = pid;
            None
        }
    }
}

fn diff_text(files: &[git::FileDiff], max: usize) -> String {
    let mut out = String::new();
    for f in files {
        out.push_str(&format!("--- {} ({}, +{} −{})\n", f.path, f.status, f.adds, f.dels));
        for h in &f.hunks {
            for l in &h.lines {
                if l.t == '+' || l.t == '-' {
                    out.push(l.t);
                    out.push_str(&l.s);
                    out.push('\n');
                }
            }
        }
        if out.len() > max {
            let cut = (0..=max).rev().find(|i| out.is_char_boundary(*i)).unwrap_or(0);
            out.truncate(cut);
            out.push_str("\n…");
            break;
        }
    }
    out
}

/// The AI suggests a commit message (one line); you edit it before committing.
pub fn commit_suggest(id: &str) -> AppResult<String> {
    let c = code()?;
    let s = c.session(id)?;
    let files = git::diff(Path::new(&s.cwd), &base_of(&s)?)?;
    if files.is_empty() {
        return Err(invalid("There is nothing to commit."));
    }
    let fallback = git::default_commit_message(&files);
    let ai = ai_text(
        "Write one git commit message line (imperative mood, at most 72 characters, no quotes, no trailing period) for the diff on stdin. Reply with the line only.",
        &format!("Task: {}\n\n{}", s.title, diff_text(&files, 12_000)),
    );
    Ok(ai.and_then(|m| m.lines().next().map(|l| l.trim().trim_matches('"').to_string())).filter(|l| !l.is_empty()).unwrap_or(fallback))
}

pub fn commit(id: &str, message: &str) -> AppResult<Option<String>> {
    let c = code()?;
    let s = c.session(id)?;
    let m = message.trim();
    if m.is_empty() {
        return Err(invalid("Write a commit message first."));
    }
    let r = git::commit_all(Path::new(&s.cwd), m)?;
    c.push(id, json!({"t": "note", "text": match &r { Some(sha) => format!("Committed {}: {m}", &sha[..sha.len().min(8)]), None => "Nothing to commit.".into() }}));
    Ok(r)
}

/// The AI drafts the pull request title and description; you edit them.
pub fn pr_draft(id: &str) -> AppResult<Value> {
    let c = code()?;
    let s = c.session(id)?;
    let files = git::diff(Path::new(&s.cwd), &base_of(&s)?)?;
    let task = c.log(id).iter().find(|e| e["t"] == "user").and_then(|e| e["text"].as_str().map(str::to_string)).unwrap_or_default();
    let list: Vec<String> = files.iter().take(20).map(|f| format!("- `{}` (+{} −{})", f.path, f.adds, f.dels)).collect();
    let fallback = json!({"title": s.title, "body": format!("## What\n{}\n\n## Files\n{}\n\nMade with Omnex ({}).", task.chars().take(600).collect::<String>(), list.join("\n"), agent::Agent::parse(&s.agent).name())});
    let ai = ai_text(
        "Write a GitHub pull request for the change on stdin. First line: the title (at most 70 characters). Then a blank line, then a short Markdown description with sections ## What and ## How to test. Reply with that only.",
        &format!("Task: {task}\n\n{}", diff_text(&files, 14_000)),
    );
    Ok(match ai {
        Some(t) => {
            let mut lines = t.lines();
            let title = lines.next().unwrap_or(&s.title).trim().trim_start_matches('#').trim().to_string();
            let body = lines.collect::<Vec<_>>().join("\n").trim().to_string();
            json!({"title": title, "body": format!("{body}\n\nMade with Omnex ({}).", agent::Agent::parse(&s.agent).name())})
        }
        None => fallback,
    })
}

/// Commit what's left, push the branch and open a draft pull request (ready once checks pass).
pub fn pr_create(id: &str, title: &str, body: &str, auto_merge: bool) -> AppResult<Pr> {
    let c = code()?;
    let s = c.session(id)?;
    let branch = s.branch.clone().ok_or_else(|| invalid("Pull requests need a worktree session (its own branch)."))?;
    if title.trim().is_empty() {
        return Err(invalid("Give the pull request a title."));
    }
    let cwd = Path::new(&s.cwd);
    git::commit_all(cwd, title.trim())?;
    git::push(cwd, &branch)?;
    let url = git::pr_create(cwd, title.trim(), body, s.base_branch.as_deref(), true)?;
    let info = git::pr_view(cwd, &url)?;
    let pr = Pr { number: info.number, url: info.url.clone(), state: info.state.clone(), draft: info.is_draft, auto_merge, checked_at: now_ms(), ..Default::default() };
    c.update(id, |x| x.pr = Some(pr.clone()));
    c.push(id, json!({"t": "pr", "text": format!("Opened draft pull request #{}", info.number), "url": info.url}));
    Ok(pr)
}

fn tally(p: &mut Pr, info: &git::PrInfo) {
    p.state = info.state.clone();
    p.draft = info.is_draft;
    p.pass = info.checks.iter().filter(|c| c.status == "pass").count() as u32;
    p.fail = info.checks.iter().filter(|c| c.status == "fail").count() as u32;
    p.pending = info.checks.iter().filter(|c| c.status == "pending").count() as u32;
    p.checked_at = now_ms();
}

/// Refreshes a pull request: marks it ready when checks pass, merges when you asked for that, and
/// hands a failing check's log to the same session to fix (three tries per check).
pub fn pr_status(id: &str) -> AppResult<Pr> {
    let c = code()?;
    let s = c.session(id)?;
    let mut pr = s.pr.clone().ok_or_else(|| invalid("No pull request yet."))?;
    let cwd = PathBuf::from(&s.cwd);
    let wd = if cwd.is_dir() { cwd } else { PathBuf::from(s.repo.clone().unwrap_or_default()) };
    let info = git::pr_view(&wd, &pr.number.to_string())?;
    tally(&mut pr, &info);
    let open = pr.state.eq_ignore_ascii_case("open");
    if open && pr.fixing.is_none() {
        if let Some(fail) = info.checks.iter().find(|c| c.status == "fail") {
            let tries = pr.fixes.get(&fail.name).copied().unwrap_or(0);
            if tries < 3 && wd.join(".git").exists() && s.finished.is_none() {
                let log = fail.run_id.and_then(|r| git::failed_log(&wd, r).ok()).unwrap_or_default();
                pr.fixes.insert(fail.name.clone(), tries + 1);
                pr.fixing = Some(fail.name.clone());
                c.update(id, |x| x.pr = Some(pr.clone()));
                let msg = format!(
                    "The pull request check \"{}\" failed (auto-fix try {} of 3). Find the cause and fix it in this worktree. Omnex commits and pushes when you finish.\n\nEnd of the failing log:\n```\n{}\n```",
                    fail.name,
                    tries + 1,
                    log.chars().rev().take(6000).collect::<String>().chars().rev().collect::<String>()
                );
                c.push(id, json!({"t": "note", "text": format!("Check \"{}\" failed. Asked {} to fix it (try {} of 3).", fail.name, agent::Agent::parse(&s.agent).name(), tries + 1)}));
                let _ = send(id, &msg);
                return Ok(pr);
            } else if tries >= 3 {
                notice("failed", &format!("{}: check still failing", s.title), &format!("\"{}\" failed after 3 fix tries. It needs you.", fail.name));
            }
        }
        if pr.fail == 0 && pr.pending == 0 && pr.draft
            && git::pr_ready(&wd, &pr.number.to_string()).is_ok() {
                pr.draft = false;
                c.push(id, json!({"t": "pr", "text": "All checks passed: the pull request is ready for review.", "url": pr.url}));
            }
        if pr.fail == 0 && pr.pending == 0 && pr.auto_merge && !pr.draft
            && git::pr_merge(&wd, &pr.number.to_string(), false).is_ok() {
                pr.state = "MERGED".into();
                c.push(id, json!({"t": "pr", "text": "Merged (auto-merge after checks passed).", "url": pr.url}));
                notice("done", &format!("{} merged", s.title), &pr.url);
            }
    }
    // New review comments: you decide whether the agent sees them.
    if let Ok(cms) = git::pr_review_comments(&wd, &pr.number.to_string()) {
        let fresh = cms.iter().filter(|c| !pr.seen_comments.contains(&c.id)).count() as u32;
        if fresh > pr.new_comments && fresh > 0 {
            notice("waiting", &format!("{}: {fresh} new review comment{}", s.title, if fresh == 1 { "" } else { "s" }), "Send them to the agent from the pull request panel?");
        }
        pr.new_comments = fresh;
    }
    c.update(id, |x| x.pr = Some(pr.clone()));
    Ok(pr)
}

/// After an auto-fix turn: commit and push, then let the next check run decide.
fn finish_fix(s: &Session, check: &str) {
    let Ok(c) = code() else { return };
    let cwd = Path::new(&s.cwd);
    let pushed = git::commit_all(cwd, &format!("Fix CI: {check}")).ok().flatten().is_some() && s.branch.as_deref().map(|b| git::push(cwd, b).is_ok()).unwrap_or(false);
    c.update(&s.id, |x| {
        if let Some(p) = x.pr.as_mut() {
            p.fixing = None;
        }
    });
    c.push(&s.id, json!({"t": "note", "text": if pushed { format!("Pushed the fix for \"{check}\". Watching the checks again.") } else { format!("No change to push for \"{check}\".") }}));
}

pub fn pr_merge(id: &str, auto: bool) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    let pr = s.pr.clone().ok_or_else(|| invalid("No pull request yet."))?;
    let wd = if Path::new(&s.cwd).is_dir() { PathBuf::from(&s.cwd) } else { PathBuf::from(s.repo.clone().unwrap_or_default()) };
    if auto {
        c.update(id, |x| {
            if let Some(p) = x.pr.as_mut() {
                p.auto_merge = true;
            }
        });
        c.push(id, json!({"t": "pr", "text": "Will merge when every check passes.", "url": pr.url}));
        return Ok(());
    }
    git::pr_merge(&wd, &pr.number.to_string(), false)?;
    c.update(id, |x| {
        if let Some(p) = x.pr.as_mut() {
            p.state = "MERGED".into();
        }
    });
    c.push(id, json!({"t": "pr", "text": format!("Merged pull request #{}.", pr.number), "url": pr.url}));
    Ok(())
}

pub fn pr_comments(id: &str) -> AppResult<Value> {
    let c = code()?;
    let s = c.session(id)?;
    let pr = s.pr.clone().ok_or_else(|| invalid("No pull request yet."))?;
    let wd = if Path::new(&s.cwd).is_dir() { PathBuf::from(&s.cwd) } else { PathBuf::from(s.repo.clone().unwrap_or_default()) };
    let cms = git::pr_review_comments(&wd, &pr.number.to_string())?;
    Ok(json!(cms.iter().map(|c| json!({"comment": c, "seen": pr.seen_comments.contains(&c.id)})).collect::<Vec<_>>()))
}

/// Sends the review comments you chose to the agent (asked first, per your choice).
pub fn pr_comments_send(id: &str, ids: Vec<u64>) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    let pr = s.pr.clone().ok_or_else(|| invalid("No pull request yet."))?;
    let wd = if Path::new(&s.cwd).is_dir() { PathBuf::from(&s.cwd) } else { PathBuf::from(s.repo.clone().unwrap_or_default()) };
    let cms = git::pr_review_comments(&wd, &pr.number.to_string())?;
    let chosen: Vec<Value> = cms.iter().filter(|c| ids.contains(&c.id)).map(|c| json!({"path": c.path, "line": c.line, "text": format!("{} (from {} on GitHub)", c.body, c.author)})).collect();
    c.update(id, |x| {
        if let Some(p) = x.pr.as_mut() {
            for i in &ids {
                if !p.seen_comments.contains(i) {
                    p.seen_comments.push(*i);
                }
            }
            p.new_comments = p.new_comments.saturating_sub(ids.len() as u32);
        }
    });
    send_comments(id, chosen, Some("These came from the pull request review. Push the fixes when done.".into()))
}

/// Merge / Keep as branch / Discard. The worktree is removed in every case (that's your delete).
pub fn finish(id: &str, how: &str, message: Option<String>) -> AppResult<String> {
    let c = code()?;
    let s = c.session(id)?;
    if s.shared {
        return Err(invalid("This session shares its folder with the session it came from. Finish that one instead."));
    }
    let (Some(wt), Some(branch), Some(repo)) = (s.worktree.clone(), s.branch.clone(), s.repo.clone()) else {
        return Err(invalid("This session works in the folder directly; there is no worktree to finish."));
    };
    if let Some(p) = proc_of(id) {
        p.kill();
    }
    let wtp = PathBuf::from(&wt);
    let repo_p = PathBuf::from(&repo);
    let summary = match how {
        "merge" | "keep" => {
            if wtp.is_dir() {
                let files = git::diff(&wtp, &base_of(&s)?).unwrap_or_default();
                let msg = message.filter(|m| !m.trim().is_empty()).unwrap_or_else(|| git::default_commit_message(&files));
                git::commit_all(&wtp, &msg)?;
            }
            let summary = if how == "merge" { git::merge_into(&repo_p, &branch)? } else { format!("Kept as branch {branch}.") };
            if wtp.is_dir() {
                git::worktree_remove(&repo_p, &wtp, if how == "merge" { Some(branch.as_str()) } else { None }, false)?;
            }
            summary
        }
        "discard" => {
            git::worktree_remove(&repo_p, &wtp, Some(&branch), true)?;
            "Discarded the worktree and its branch.".to_string()
        }
        _ => return Err(invalid("Choose Merge, Keep as branch or Discard.")),
    };
    let fin = match how {
        "merge" => "merged",
        "keep" => "kept",
        _ => "discarded",
    };
    c.update(id, |x| {
        x.finished = Some(fin.into());
        x.status = "finished".into();
        x.pending.clear();
    });
    c.push(id, json!({"t": "note", "text": summary.clone()}));
    // Side chats on this worktree end with it.
    let kids: Vec<String> = c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|x| x.shared && x.cwd == s.cwd).map(|x| x.id.clone()).collect();
    for k in kids {
        if let Some(p) = proc_of(&k) {
            p.kill();
        }
        c.update(&k, |x| {
            x.finished = Some(fin.into());
            x.status = "finished".into();
        });
    }
    Ok(summary)
}

/// What was done so far, built by Omnex from the log and the diff (no AI).
pub fn summary_text(id: &str) -> AppResult<String> {
    let c = code()?;
    let s = c.session(id)?;
    let log = c.log(id);
    let task = log.iter().find(|e| e["t"] == "user").and_then(|e| e["text"].as_str()).unwrap_or("").to_string();
    let mut out = format!("Task: {}\n", task.trim());
    if let Some(b) = &s.branch {
        out.push_str(&format!("Branch: {b} (worktree {})\n", s.cwd));
    } else {
        out.push_str(&format!("Folder: {}\n", s.cwd));
    }
    if let Ok(base) = base_of(&s)
        && let Ok(files) = git::diff(Path::new(&s.cwd), &base)
            && !files.is_empty() {
                out.push_str(&format!("Changed so far ({} files):\n", files.len()));
                for f in files.iter().take(15) {
                    out.push_str(&format!("- {} ({}, +{} −{})\n", f.path, f.status, f.adds, f.dels));
                }
            }
    if let Some(todos) = log.iter().rev().find(|e| e["t"] == "tool" && e.get("todos").is_some_and(|t| t.is_array())).and_then(|e| e["todos"].as_array()) {
        out.push_str("Checklist:\n");
        for t in todos.iter().take(20) {
            let done = t["status"].as_str() == Some("completed");
            out.push_str(&format!("- [{}] {}\n", if done { "x" } else { " " }, t["content"].as_str().unwrap_or("")));
        }
    } else if let Some(plan) = log.iter().rev().find(|e| e["kind"] == "plan").and_then(|e| e["plan"].as_str()) {
        out.push_str(&format!("Plan:\n{}\n", plan.trim()));
    }
    let notes: Vec<String> = log.iter().rev().filter(|e| e["t"] == "text").take(2).filter_map(|e| e["text"].as_str().map(|t| t.chars().take(700).collect())).collect();
    for n in notes.iter().rev() {
        out.push_str(&format!("Last note from {}: {}\n", agent::Agent::parse(&s.agent).name(), n.trim()));
    }
    if let Some(w) = &s.waiting {
        out.push_str(&format!("It was waiting for: {w}\n"));
    }
    Ok(out)
}

/// Keep going: the same task in the other agent or on another account, in the same worktree.
pub fn keep_going(id: &str, agent_id: &str, account: Option<String>, summary: &str, edited: Option<String>) -> AppResult<Session> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    let ag = agent::Agent::parse(agent_id);
    if binary(app, ag).is_none() {
        return Err(invalid(format!("{} isn't installed on this PC.", ag.name())));
    }
    let built = summary_text(id)?;
    let text = match (edited, summary) {
        (Some(t), _) if !t.trim().is_empty() => t,
        (_, "ai") => ai_text("Summarize this coding task's progress for another AI that will continue it: what was asked, what is done, what is left, and anything to watch out for. Use short bullet points.", &built).unwrap_or(built),
        _ => built,
    };
    if let Some(p) = proc_of(id) {
        p.kill();
    }
    let now = now_ms();
    let n = Session {
        id: new_id(),
        title: s.title.clone(),
        agent: ag.id().into(),
        account_label: account_label(app, account.as_deref()),
        account,
        model: None,
        status: "starting".into(),
        agent_session: None,
        fork_from: None,
        parent: Some(s.id.clone()),
        handed_to: None,
        created_at: now,
        updated_at: now,
        cost_usd: 0.0,
        tokens_out: 0,
        context_pct: None,
        plan_pct: None,
        pending: vec![],
        error: None,
        waiting: None,
        limit: None,
        last_text: None,
        queued_prompt: None,
        ..s.clone()
    };
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(o) = st.sessions.iter_mut().find(|x| x.id == s.id) {
            o.status = "finished".into();
            o.finished = Some("handedOff".into());
            o.handed_to = Some(n.id.clone());
            o.shared = true; // the new session owns the worktree now
            o.pending.clear();
        }
        st.sessions.push(n.clone());
    }
    c.save();
    c.push(&s.id, json!({"t": "note", "text": format!("Continued in {} (new session).", ag.name())}));
    let first = format!("You are continuing a coding task another AI started in this folder; it ran out of usage. Here is where it stands:\n\n{}\n\nCheck the current state of the files, then continue the task.", text.trim());
    c.push(&n.id, json!({"t": "user", "text": first}));
    launch(&n.id, Some(&first))?;
    emit(json!({"kind": "envs"}));
    c.session(&n.id)
}

/// Opens the session's folder in a terminal with the agent resumed (the fallback when you want the CLI).
pub fn open_terminal(id: &str) -> AppResult<()> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    let ag = agent::Agent::parse(&s.agent);
    let bin = binary(app, ag).ok_or_else(|| invalid(format!("{} isn't installed.", ag.name())))?;
    let args: Vec<&str> = match (&s.agent_session, ag) {
        (Some(r), agent::Agent::Claude) => vec!["--resume", r.as_str()],
        (Some(r), agent::Agent::Codex) => vec!["resume", r.as_str()],
        _ => vec![],
    };
    if let Some(p) = proc_of(id) {
        p.kill(); // one process per session
    }
    let line = crate::providers::cli::term_line(&bin, &args);
    let home = account_home(app, s.account.as_deref());
    crate::providers::cli::open_console_in(Path::new(&s.cwd), &line, ag.tool().strip_env(), home.as_ref().map(|(k, v)| (k.as_str(), v.clone()))).map_err(invalid)?;
    c.push(id, json!({"t": "note", "text": "Opened in a terminal. Come back and send a message here to continue in Omnex."}));
    Ok(())
}

/// Every minute: open pull requests (checks, auto-fix, ready, auto-merge, review comments).
pub fn watch_prs() {
    let Ok(c) = code() else { return };
    let ids: Vec<String> = c
        .state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .sessions
        .iter()
        .filter(|s| s.pr.as_ref().is_some_and(|p| p.state.eq_ignore_ascii_case("open") && p.fixing.is_none() && now_ms() - p.checked_at > 55_000))
        .map(|s| s.id.clone())
        .collect();
    for id in ids {
        let _ = pr_status(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_come_from_the_first_line() {
        assert_eq!(title_from("Fix the login bug\nmore"), "Fix the login bug");
        let long = title_from("Add a function shout(name) to greet.js that returns greet(name) in upper case");
        assert!(long.ends_with('…') && long.chars().count() <= 61, "{long}");
        assert_eq!(title_from("  "), "New session");
    }

    #[test]
    fn modes_have_names_and_windows_are_sane() {
        assert_eq!(mode_name("acceptEdits"), "Accept edits");
        assert_eq!(mode_name("whatever"), "Ask");
        assert_eq!(window("codex", None), 272_000.0);
        assert_eq!(window("claude", Some("claude-opus-5-5[1m]")), 1_000_000.0);
    }

    #[test]
    fn diff_text_keeps_only_changes_and_stops_at_the_cap() {
        let f = git::FileDiff {
            path: "a.rs".into(),
            old_path: None,
            status: "modified".into(),
            binary: false,
            adds: 1,
            dels: 1,
            hunks: vec![git::Hunk { header: "@@".into(), old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, lines: vec![git::DiffLine { t: ' ', old: Some(1), new: Some(1), s: "same".into() }, git::DiffLine { t: '+', old: None, new: Some(2), s: "new".into() }] }],
        };
        let t = diff_text(std::slice::from_ref(&f), 10_000);
        assert!(t.contains("+new") && !t.contains("same"));
        let many: Vec<git::FileDiff> = (0..50).map(|_| f.clone()).collect();
        assert!(diff_text(&many, 200).len() < 260);
    }
}
