//! 5.10: Code sessions — start, steer, review, pull requests, finish, and keep going on another AI.
use super::{acp, agent, code, emit, git, home, invalid, new_id, notice, s as field, Pr, Session};
use crate::{error::AppResult, storage::{now_ms, Db}};
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, sync::Arc};
use tauri::{AppHandle, Manager};

/// N182: one running agent: Claude Code / Codex (agent.rs) or an ACP agent (acp.rs). Sessions, Stop,
/// the Allow / Deny cards (desktop, phone, other PCs) and the proof check use only this.
pub trait Runner: Send + Sync {
    fn alive(&self) -> bool;
    fn send(&self, text: &str) -> AppResult<()>;
    /// Answers a waiting prompt; `input` replaces the tool input (an edited plan, or answers).
    fn answer(&self, rid: &str, allow: bool, input: Option<Value>, message: Option<&str>) -> AppResult<()>;
    fn set_mode(&self, mode: &str);
    fn interrupt(&self);
    fn kill(&self);
    /// The context window when the agent reports it (ACP usage_update); None = Omnex's estimate.
    fn window(&self) -> Option<u64> {
        None
    }
}

impl Runner for agent::Proc {
    fn alive(&self) -> bool {
        agent::Proc::alive(self)
    }
    fn send(&self, text: &str) -> AppResult<()> {
        agent::Proc::send(self, text)
    }
    fn answer(&self, rid: &str, allow: bool, input: Option<Value>, message: Option<&str>) -> AppResult<()> {
        agent::Proc::answer(self, rid, allow, input, message)
    }
    fn set_mode(&self, mode: &str) {
        agent::Proc::set_mode(self, mode)
    }
    fn interrupt(&self) {
        agent::Proc::interrupt(self)
    }
    fn kill(&self) {
        agent::Proc::kill(self)
    }
}

impl Runner for acp::AcpProc {
    fn alive(&self) -> bool {
        acp::AcpProc::alive(self)
    }
    fn send(&self, text: &str) -> AppResult<()> {
        acp::AcpProc::send(self, text)
    }
    fn answer(&self, rid: &str, allow: bool, _input: Option<Value>, message: Option<&str>) -> AppResult<()> {
        acp::AcpProc::answer(self, rid, allow, message)
    }
    fn set_mode(&self, mode: &str) {
        acp::AcpProc::set_mode(self, mode)
    }
    fn interrupt(&self) {
        acp::AcpProc::interrupt(self)
    }
    fn kill(&self) {
        acp::AcpProc::kill(self)
    }
    fn window(&self) -> Option<u64> {
        acp::AcpProc::window(self)
    }
}

/// N182: the agent's name for messages ("Claude Code", "Codex", "Pi").
pub fn agent_name(agent: &str) -> String {
    acp::agent_name(agent)
}

/// N182: is this agent (claude, codex or acp:<id>) installed here?
fn installed(app: &AppHandle, agent_id: &str) -> AppResult<()> {
    if acp::is_acp(agent_id) {
        let p = acp::preset(agent_id).ok_or_else(|| invalid("That agent isn't in the agent list any more (Settings → General → Code sessions shows the list file)."))?;
        if acp::find_command(&p.command).is_none() {
            let how = if p.install.is_empty() { String::new() } else { format!(" Install it with: {}", p.install) };
            return Err(invalid(format!("{} isn't installed on this PC ({} wasn't found).{how}", p.name, p.command)));
        }
        return Ok(());
    }
    let ag = agent::Agent::parse(agent_id);
    if binary(app, ag).is_none() {
        return Err(invalid(format!("{} isn't installed on this PC. Install it from AI & Setup → Connections.", ag.name())));
    }
    Ok(())
}

/// N181 + N182: Home is Claude Code on the home AI's Anthropic-format server. An ACP agent brings its
/// own model settings, so it runs on the Cloud (like Codex).
fn acp_not_home(agent_id: &str) -> AppResult<()> {
    if acp::is_acp(agent_id) {
        return Err(invalid(format!("{} uses its own model settings, so it runs on the Cloud. Pick Claude Code to run at Home.", agent_name(agent_id))));
    }
    Ok(())
}

/// The id a session stores for an agent the caller named (unknown names mean Claude Code, as before).
fn agent_id_of(name: &str) -> String {
    if acp::is_acp(name) { name.to_string() } else { agent::Agent::parse(name).id().to_string() }
}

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

/// 5.12: takes a parallel slot for `id` under the state lock: if fewer than `cap` other sessions are
/// running or starting, marks it "starting" and returns true. Picking and marking happen in one lock,
/// so two threads can never launch the same session or overfill the limit.
fn claim(st: &mut super::State, id: &str, cap: usize) -> bool {
    let busy = st.sessions.iter().filter(|s| s.id != id && ["running", "starting"].contains(&s.status.as_str())).count();
    if cap != 0 && busy >= cap {
        return false;
    }
    match st.sessions.iter_mut().find(|s| s.id == id) {
        Some(s) => {
            s.status = "starting".into();
            true
        }
        None => false,
    }
}

/// Claims a slot for one session (see `claim`); otherwise queues it with its message.
fn claim_or_queue(id: &str, prompt: &str) -> bool {
    let Ok(c) = code() else { return false };
    let cap = super::max_parallel();
    let ok = {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        claim(&mut st, id, cap)
    };
    if !ok {
        c.update(id, |x| {
            x.status = "queued".into();
            x.queued_prompt = Some(prompt.to_string());
        });
    }
    ok
}

/// Launches a claimed session; a launch error marks it failed (5.12: it no longer stays "starting").
fn launch_or_fail(id: &str, first: Option<&str>) -> AppResult<()> {
    let r = launch(id, first);
    if let Err(e) = &r
        && let Ok(c) = code()
    {
        c.update(id, |x| {
            x.status = "failed".into();
            x.error = Some(e.to_string());
        });
    }
    r
}

/// 5.12: sessions where you pressed Stop: the turn end that the interrupt causes is "stopped", not
/// "failed" (and sends no failure notice).
static STOPPING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

fn stopping_take(id: &str) -> bool {
    let mut g = STOPPING.lock().unwrap_or_else(|e| e.into_inner());
    let had = g.iter().any(|x| x == id);
    g.retain(|x| x != id);
    had
}

/// 5.12: clears a pending auto-fix (the fix turn ended badly, was stopped or never started).
fn clear_fixing(id: &str) {
    let Ok(c) = code() else { return };
    let set = c.session(id).ok().and_then(|s| s.pr).is_some_and(|p| p.fixing.is_some());
    if set {
        c.update(id, |x| {
            if let Some(p) = x.pr.as_mut() {
                p.fixing = None;
            }
        });
    }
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
    let agent_id = agent_id_of(&field(a, "agent"));
    installed(app, &agent_id)?;
    let is_acp = acp::is_acp(&agent_id);
    let mode = match field(a, "mode").as_str() {
        m @ ("plan" | "ask" | "acceptEdits" | "auto") => m.to_string(),
        _ => "ask".to_string(),
    };
    // 5.14 (N181): Home sessions check the home AI server first (before any worktree is made).
    let place = if home::is_home(&field(a, "place")) { home::HOME.to_string() } else { String::new() };
    let home_ai = if place.is_empty() {
        None
    } else {
        acp_not_home(&agent_id)?;
        Some(home_ready(&agent_id, &a["homeAi"], a["force"].as_bool().unwrap_or(false))?)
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
    // N182: ACP agents use their own sign-in and model. N181: so does a Home session.
    let account = super::opt(a, "account").filter(|_| home_ai.is_none() && !is_acp);
    let now = now_ms();
    let s = Session {
        id: new_id(),
        env_id: env.id.clone(),
        title,
        agent: agent_id.clone(),
        account_label: account_label(app, account.as_deref()),
        account,
        model: super::opt(a, "model").filter(|m| m != "smart" && home_ai.is_none() && !is_acp),
        place,
        home_ai: home_ai.clone(),
        effort: super::opt(a, "effort").unwrap_or_else(|| "high".into()),
        mode,
        status: "queued".into(),
        queued_prompt: Some(prompt.clone()),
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
    let cap = super::max_parallel();
    let claimed = {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(e) = st.envs.iter_mut().find(|e| e.id == env.id) {
            e.last_used = now;
        }
        st.sessions.push(s.clone());
        claim(&mut st, &s.id, cap)
    };
    c.save();
    c.push(&s.id, json!({"t": "user", "text": prompt}));
    if let Some(h) = &home_ai {
        c.push(&s.id, json!({"t": "note", "text": format!("Runs at Home on {} ({}).", h.model, h.base_url)}));
    }
    if let Some(t) = &tree {
        c.push(&s.id, json!({"t": "note", "text": format!("Working in its own worktree on branch {} (from {}).", t.branch, t.base_branch.clone().unwrap_or_else(|| t.base.chars().take(8).collect()))}));
    }
    if claimed {
        launch_or_fail(&s.id, Some(&prompt))?;
    } else {
        c.push(&s.id, json!({"t": "note", "text": format!("Queued: {cap} sessions are already running (Settings → Code changes the limit).")}));
    }
    emit(json!({"kind": "envs"}));
    c.session(&s.id)
}

/// 5.14 (N181): Claude Code's config folder for Home sessions (`<data>/code/home-ai`), so no cloud
/// account's sign-in or settings reach the home server.
fn home_config_dir() -> AppResult<PathBuf> {
    let d = code()?.dir.join(home::CONFIG_DIR);
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// 5.14 (N181): the Home AI settings for a start, after asking the server: the model name comes from
/// the server's list when none was typed; a missing server stops the start, a loading one warns.
fn home_ready(agent: &str, v: &Value, force: bool) -> AppResult<home::HomeAi> {
    let mut h = home::HomeAi::from_value(v);
    let c = home::check(&h.base_url);
    if h.model.is_empty() {
        h.model = c.models.first().cloned().unwrap_or_default();
    }
    home::gate(agent, &c, &h.model, force).map_err(invalid)?;
    Ok(h)
}

/// Starts (or restarts) the process for a session and optionally sends a first message.
fn launch(id: &str, first: Option<&str>) -> AppResult<()> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    let env = c.env(&s.env_id).ok();
    if !Path::new(&s.cwd).is_dir() {
        return Err(invalid("This session's folder is gone (the worktree was removed)."));
    }
    let sid = id.to_string();
    let on: agent::OnOut = Arc::new(move |o| on_out(&sid, o));
    let p: Arc<dyn Runner> = if acp::is_acp(&s.agent) {
        launch_acp(&s, env.as_ref(), on)?
    } else {
        launch_cli(app, &s, env.as_ref(), on)?
    };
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

/// N182: starts an ACP agent from the agent list in the session's folder (with its preset's files,
/// such as Pi's ask-first.ts). It continues the agent's session when the agent can (`session/load`).
fn launch_acp(s: &Session, env: Option<&super::Environment>, on: agent::OnOut) -> AppResult<Arc<dyn Runner>> {
    if home::is_home(&s.place) {
        acp_not_home(&s.agent)?;
    }
    let preset = acp::preset(&s.agent).ok_or_else(|| invalid("That agent isn't in the agent list any more."))?;
    let bin = acp::find_command(&preset.command).ok_or_else(|| invalid(format!("{} isn't installed on this PC ({} wasn't found).", preset.name, preset.command)))?;
    let wrote = acp::install_files(&preset, Path::new(&s.cwd));
    if !wrote.is_empty()
        && let Ok(c) = code()
    {
        c.push(&s.id, json!({"t": "note", "text": format!("Added for {}: {} (kept out of Git).", preset.name, wrote.join(", "))}));
    }
    let launch = acp::Launch {
        preset,
        bin,
        cwd: PathBuf::from(&s.cwd),
        vars: env.map(|e| e.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect()).unwrap_or_default(),
        mode: s.mode.clone(),
        resume: s.agent_session.clone(),
    };
    let p: Arc<dyn Runner> = acp::AcpProc::spawn(launch, on)?;
    Ok(p)
}

/// Claude Code or Codex.
fn launch_cli(app: &AppHandle, s: &Session, env: Option<&super::Environment>, on: agent::OnOut) -> AppResult<Arc<dyn Runner>> {
    let ag = agent::Agent::parse(&s.agent);
    let bin = binary(app, ag).ok_or_else(|| invalid(format!("{} isn't installed on this PC.", ag.name())))?;
    let (resume, fork) = match (&s.agent_session, &s.fork_from) {
        (Some(r), _) => (Some(r.clone()), false),
        (None, Some(f)) => (Some(f.clone()), true),
        _ => (None, false),
    };
    // 5.14 (N181): Home sessions use Omnex's own Claude config folder and the Home AI preset.
    let placed = home::placed(&s.place, s.home_ai.as_ref(), account_home(app, s.account.as_deref()), s.model.clone(), Some(s.effort.clone()), &if home::is_home(&s.place) { home_config_dir()? } else { PathBuf::new() });
    if placed.home_ai.is_some() && ag != agent::Agent::Claude {
        return Err(invalid("Home AI works with Claude Code."));
    }
    let home = placed.home;
    // Local AI skills reach Home sessions through the Home config folder's skills/ (Claude Code reads it).
    if placed.home_ai.is_some()
        && let Ok(d) = home_config_dir()
    {
        crate::local_skills::sync_home_if_on(&app.state::<crate::storage::Db>(), &d);
    }
    // Skills and connectors for this environment (5.10.1).
    let codex_home = home.as_ref().filter(|(k, _)| k == "CODEX_HOME").map(|(_, v)| v.as_str());
    let extra = env.map(|e| super::tools::launch(e, codex_home)).unwrap_or_default();
    let mut add_dirs: Vec<String> = env.map(|e| e.folders.iter().skip(1).cloned().collect()).unwrap_or_default();
    add_dirs.extend(extra.add_dir.clone());
    let spec = agent::Spec {
        agent: ag,
        bin,
        cwd: PathBuf::from(&s.cwd),
        vars: env.map(|e| e.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect()).unwrap_or_default(),
        home,
        mode: s.mode.clone(),
        model: placed.model,
        effort: placed.effort,
        resume,
        fork,
        add_dirs,
        deny: extra.deny,
        codex_config: extra.codex_config,
        skill_roots: extra.skill_roots,
        mcp_config: extra.mcp_config,
        home_ai: placed.home_ai,
    };
    let p: Arc<dyn Runner> = agent::Proc::spawn(spec, on)?;
    Ok(p)
}

fn proc_of(id: &str) -> Option<Arc<dyn Runner>> {
    code().ok()?.procs.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned().filter(|p| p.alive())
}

/// Handles everything a session's process reports.
pub(super) fn on_out(id: &str, o: agent::Out) {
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
                    notice("waiting", &format!("{} needs you", s.title), &format!("{} · {}", agent_name(&s.agent), summary));
                }
            } else if t == "answer" && ev["withdrawn"] == true {
                // N182: the agent's turn ended or was cancelled while a card waited: the card goes away.
                let rid = ev["rid"].as_str().unwrap_or("").to_string();
                c.update(id, |x| {
                    x.pending.retain(|e| e["rid"].as_str() != Some(rid.as_str()));
                    if x.pending.is_empty() {
                        x.waiting = None;
                        if x.status == "waiting" {
                            x.status = "running".into();
                        }
                    }
                });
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
        agent::Out::Thinking(n) => c.think(id, n),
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
            let stopped = stopping_take(id);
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
                    x.status = if !x.pending.is_empty() {
                        "waiting".into()
                    } else if ok {
                        "idle".into()
                    } else if stopped {
                        "stopped".into()
                    } else {
                        "failed".into()
                    };
                }
                if x.status != "waiting" {
                    x.waiting = None;
                }
                x.clone()
            });
            if let Some(s) = s {
                if let Some(check) = fixing {
                    // 5.12: only a fix turn that ended normally is committed and pushed.
                    if ok && !stopped {
                        finish_fix(&s, &check);
                    } else {
                        clear_fixing(id);
                    }
                } else if s.status == "idle" {
                    // N183: with a check, "done" waits for it to pass (proof.rs sends that notice).
                    if !super::proof::after_turn(id) {
                        notice("done", &format!("{} is done · No check", s.title), &s.last_text.clone().unwrap_or_else(|| "Ready for your review.".into()));
                    }
                } else if s.status == "failed" {
                    notice("failed", &format!("{} failed", s.title), "Open it in Code to see what went wrong.");
                }
            }
            pump_queue();
        }
        agent::Out::Usage { context, output } => {
            // N182: an ACP agent reports its own context window.
            let reported = proc_of(id).and_then(|p| p.window());
            c.update(id, |x| {
                let win = reported.map(|w| w as f64).unwrap_or_else(|| window(&x.agent, x.model.as_deref()));
                x.context_pct = Some((context as f64 / win * 100.0).min(100.0));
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
            // Only forget the process if it is this one (a relaunch may already have replaced it).
            {
                let mut g = c.procs.lock().unwrap_or_else(|e| e.into_inner());
                if g.get(id).is_some_and(|p| !p.alive()) {
                    g.remove(id);
                }
            }
            c.clear_delta(id);
            stopping_take(id);
            clear_fixing(id);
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
    let cap = super::max_parallel();
    loop {
        // 5.12: pick and claim in one lock, so two pumps never launch the same session.
        let next = {
            let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
            let pick = st.sessions.iter().filter(|s| s.status == "queued").min_by_key(|s| s.created_at).map(|s| (s.id.clone(), s.queued_prompt.clone()));
            match pick {
                Some((id, prompt)) if claim(&mut st, &id, cap) => Some((id, prompt)),
                _ => None,
            }
        };
        let Some((id, prompt)) = next else { return };
        c.save();
        let _ = launch_or_fail(&id, prompt.as_deref());
    }
}

/// A message from you. Restarts the process (continuing the agent's session) when it isn't running.
pub fn send(id: &str, text: &str) -> AppResult<()> {
    send_as(id, text, json!({"t": "user", "text": text.trim()}), true)
}

/// Sends `text` to the agent and logs `shown` for it. N183: a failed check goes back this way
/// (`from_you` false); a message from you starts the check's three tries again.
pub fn send_as(id: &str, text: &str, shown: Value, from_you: bool) -> AppResult<()> {
    let c = code()?;
    let text = text.trim();
    if text.is_empty() {
        return Err(invalid("Type a message first."));
    }
    let s = c.session(id)?;
    if s.finished.is_some() {
        return Err(invalid("This session is finished. Start a new one, or open a side chat."));
    }
    c.push(id, shown);
    if from_you && s.proof.as_ref().is_some_and(|p| p.tries > 0) {
        c.update(id, |x| {
            if let Some(p) = x.proof.as_mut() {
                p.tries = 0;
            }
        });
    }
    stopping_take(id);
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
            if claim_or_queue(id, text) {
                launch_or_fail(id, Some(text))?;
            }
        }
    }
    Ok(())
}

pub fn stop(id: &str) -> AppResult<()> {
    let c = code()?;
    clear_fixing(id);
    if let Some(p) = proc_of(id) {
        {
            let mut g = STOPPING.lock().unwrap_or_else(|e| e.into_inner());
            if !g.iter().any(|x| x == id) {
                g.push(id.to_string());
            }
        }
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
    // 5.12: only a prompt this session is waiting on now can be answered (a stale card from the phone
    // or another PC can't approve a newer request that reuses its id).
    if !c.session(id)?.pending.iter().any(|e| e["rid"].as_str() == Some(rid)) {
        return Err(invalid("That request already ended."));
    }
    let p = proc_of(id).ok_or_else(|| invalid("The session stopped before you answered. Send a message to continue."))?;
    // Mark the card answered BEFORE the agent hears it: a fast agent can finish its turn (status "idle" and
    // the proof check) before answer() returns, and setting "running" after that left the session stuck
    // (PR #1 CI, ubuntu: the result landed 1 ms before the answer). On failure the card comes back.
    let undo = clear_pending(c, id, rid);
    if let Err(e) = p.answer(rid, allow, input, message.as_deref()) {
        if let Some((pending, status, waiting)) = undo {
            c.update(id, |x| {
                x.pending = pending;
                x.status = status;
                x.waiting = waiting;
            });
        }
        return Err(e);
    }
    c.push(id, json!({"t": "answer", "rid": rid, "allow": allow}));
    Ok(())
}

/// Removes an answered card; with none left the session is running again. Returns what to restore.
fn clear_pending(c: &super::Code, id: &str, rid: &str) -> Option<(Vec<Value>, String, Option<String>)> {
    c.update(id, |x| {
        let undo = (x.pending.clone(), x.status.clone(), x.waiting.clone());
        x.pending.retain(|e| e["rid"].as_str() != Some(rid));
        if x.pending.is_empty() {
            x.status = "running".into();
            x.waiting = None;
        }
        undo
    })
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
    let claude = !acp::is_acp(&s.agent) && agent::Agent::parse(&s.agent) == agent::Agent::Claude;
    match (rid, claude) {
        (Some(rid), true) => {
            let p = proc_of(id).ok_or_else(|| invalid("The session stopped. Send a message to continue."))?;
            // Same order as decide(): the card is cleared before the agent can finish its turn.
            let undo = clear_pending(c, id, &rid);
            if let Err(e) = p.answer(&rid, true, Some(json!({"plan": plan})), None) {
                if let Some((pending, status, waiting)) = undo {
                    c.update(id, |x| {
                        x.pending = pending;
                        x.status = status;
                        x.waiting = waiting;
                    });
                }
                return Err(e);
            }
            p.set_mode(mode);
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
    super::extras::stop_session_runs(id);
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

/// 5.12: deletes every finished session (of one environment, or all), keeping their worktree guard.
pub fn delete_finished(env_id: Option<&str>) -> AppResult<usize> {
    let c = code()?;
    let ids: Vec<String> = c
        .state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .sessions
        .iter()
        .filter(|s| s.finished.is_some() && env_id.is_none_or(|e| s.env_id == e))
        .map(|s| s.id.clone())
        .collect();
    let mut n = 0;
    for id in ids {
        if delete(&id).is_ok() {
            n += 1;
        }
    }
    Ok(n)
}

/// A side chat: a fork of the same agent session in the same folder.
pub fn fork(id: &str) -> AppResult<Session> {
    let c = code()?;
    let s = c.session(id)?;
    if acp::is_acp(&s.agent) {
        return Err(invalid(format!("Side chats work for Claude Code and Codex. {} can't copy a session yet.", agent_name(&s.agent))));
    }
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

/// 5.12: a hunk's identity for undo: its changed and context lines (the same text the Review panel
/// sends as `sig`: each line's marker followed by its text, joined with newlines).
pub fn hunk_sig(h: &git::Hunk) -> String {
    h.lines.iter().map(|l| format!("{}{}", l.t, l.s)).collect::<Vec<_>>().join("\n")
}

/// 5.12: which hunk of the fresh diff is the one you saw. The index is trusted only when its lines
/// still match; a hunk that moved (the agent added one above it) is found by its lines. Callers that
/// send no signature (older phones) keep the index.
pub fn pick_hunk(f: &git::FileDiff, index: usize, header: Option<&str>, sig: Option<&str>) -> Option<usize> {
    let Some(sig) = sig else { return Some(index) };
    let same = |h: &git::Hunk| hunk_sig(h) == sig;
    if f.hunks.get(index).is_some_and(|h| same(h) && header.is_none_or(|x| x == h.header)) {
        return Some(index);
    }
    let hits: Vec<usize> = f.hunks.iter().enumerate().filter(|(_, h)| same(h)).map(|(i, _)| i).collect();
    if hits.len() == 1 { Some(hits[0]) } else { None }
}

pub fn revert_hunk(id: &str, path: &str, hunk: usize, header: Option<String>, sig: Option<&str>) -> AppResult<()> {
    let c = code()?;
    let s = c.session(id)?;
    let files = git::diff(Path::new(&s.cwd), &base_of(&s)?)?;
    let f = files.iter().find(|f| f.path == path).ok_or_else(|| invalid("That file has no changes now."))?;
    let hunk = pick_hunk(f, hunk, header.as_deref(), sig).ok_or_else(|| invalid("That change is different now (the agent kept editing). Refresh the diff and try again."))?;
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
            // 5.12: macOS and Linux end the timed-out run too (the waiting thread hasn't reaped it,
            // so the pid is still this child's).
            #[cfg(not(windows))]
            {
                let _ = Command::new("kill").args(["-9", &pid.to_string()]).output();
            }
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
    let fallback = json!({"title": s.title, "body": format!("## What\n{}\n\n## Files\n{}\n\nMade with Omnex ({}).", task.chars().take(600).collect::<String>(), list.join("\n"), agent_name(&s.agent))});
    let ai = ai_text(
        "Write a GitHub pull request for the change on stdin. First line: the title (at most 70 characters). Then a blank line, then a short Markdown description with sections ## What and ## How to test. Reply with that only.",
        &format!("Task: {task}\n\n{}", diff_text(&files, 14_000)),
    );
    Ok(match ai {
        Some(t) => {
            let mut lines = t.lines();
            let title = lines.next().unwrap_or(&s.title).trim().trim_start_matches('#').trim().to_string();
            let body = lines.collect::<Vec<_>>().join("\n").trim().to_string();
            json!({"title": title, "body": format!("{body}\n\nMade with Omnex ({}).", agent_name(&s.agent))})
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
    // 5.12: a pull request that already exists for this branch (an earlier try that failed after
    // GitHub opened it) is picked up instead of failing again.
    let url = match git::pr_create(cwd, title.trim(), body, s.base_branch.as_deref(), true) {
        Ok(u) => u,
        Err(e) if e.to_string().contains("already exists") => git::pr_view(cwd, &branch).map(|i| i.url).map_err(|_| e)?,
        Err(e) => return Err(e),
    };
    // Saved right away, so a failed read-back doesn't make Omnex forget the pull request.
    let mut pr = Pr { number: git::pr_number(&url).unwrap_or(0), url: url.clone(), state: "OPEN".into(), draft: true, auto_merge, checked_at: 0, ..Default::default() };
    if let Ok(info) = git::pr_view(cwd, &url) {
        pr.number = info.number;
        pr.url = info.url.clone();
        pr.state = info.state.clone();
        pr.draft = info.is_draft;
        pr.checked_at = now_ms();
    }
    c.update(id, |x| x.pr = Some(pr.clone()));
    c.push(id, json!({"t": "pr", "text": format!("Opened draft pull request #{}", pr.number), "url": pr.url}));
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
    let info = git::pr_view(&wd, &if pr.number > 0 { pr.number.to_string() } else { pr.url.clone() })?;
    pr.number = info.number;
    tally(&mut pr, &info);
    let open = pr.state.eq_ignore_ascii_case("open");
    // 5.12: a finished (merged, kept or discarded) session never auto-fixes or auto-merges, and the
    // fix prompt goes only to a session between turns (finish_fix commits and pushes only that turn).
    let (live, idle) = pr_may(&s);
    if open && live && pr.fixing.is_none() {
        if let Some(fail) = info.checks.iter().find(|c| c.status == "fail") {
            let tries = pr.fixes.get(&fail.name).copied().unwrap_or(0);
            if tries < 3 && idle && wd.join(".git").exists() {
                let log = fail.run_id.and_then(|r| git::failed_log(&wd, r).ok()).unwrap_or_default();
                pr.fixes.insert(fail.name.clone(), tries + 1);
                pr.fixing = Some(fail.name.clone());
                pr.fixing_at = now_ms();
                c.update(id, |x| x.pr = Some(pr.clone()));
                let msg = format!(
                    "The pull request check \"{}\" failed (auto-fix try {} of 3). Find the cause and fix it in this worktree. Omnex commits and pushes when you finish.\n\nEnd of the failing log:\n```\n{}\n```",
                    fail.name,
                    tries + 1,
                    log.chars().rev().take(6000).collect::<String>().chars().rev().collect::<String>()
                );
                c.push(id, json!({"t": "note", "text": format!("Check \"{}\" failed. Asked {} to fix it (try {} of 3).", fail.name, agent_name(&s.agent), tries + 1)}));
                if send(id, &msg).is_err() {
                    clear_fixing(id);
                }
                return c.session(id)?.pr.ok_or_else(|| invalid("No pull request yet."));
            } else if tries >= 3 && !pr.notified.contains(&fail.name) {
                // 5.12: told once per check, not every minute.
                pr.notified.push(fail.name.clone());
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

/// 5.12: removes a worktree, trying once more after a moment (Windows keeps files locked briefly after
/// a dev server or agent ends).
fn remove_tree(repo: &Path, wt: &Path, branch: Option<&str>, force: bool) -> AppResult<()> {
    match git::worktree_remove(repo, wt, branch, force) {
        Ok(()) => Ok(()),
        Err(_) => {
            std::thread::sleep(std::time::Duration::from_millis(1500));
            git::worktree_remove(repo, wt, branch, force)
        }
    }
}

/// Merge / Keep as branch / Discard. The worktree is removed in every case (that's your delete).
/// 5.12: "cleanup" removes the local copy after the pull request was merged on GitHub (no local merge);
/// `close_pr` (Discard) also closes the open pull request and deletes its branch on GitHub.
pub fn finish(id: &str, how: &str, message: Option<String>, close_pr: bool) -> AppResult<String> {
    let c = code()?;
    let s = c.session(id)?;
    if s.shared {
        return Err(invalid("This session shares its folder with the session it came from. Finish that one instead."));
    }
    if s.finished.is_some() {
        return Err(invalid("This session is already finished."));
    }
    let (Some(wt), Some(branch), Some(repo)) = (s.worktree.clone(), s.branch.clone(), s.repo.clone()) else {
        return Err(invalid("This session works in the folder directly; there is no worktree to finish."));
    };
    let pr_merged = s.pr.as_ref().is_some_and(|p| p.state.eq_ignore_ascii_case("merged"));
    let wtp = PathBuf::from(&wt);
    let repo_p = PathBuf::from(&repo);
    // 5.12: check before anything changes.
    match how {
        "merge" if pr_merged => {
            return Err(invalid("The pull request is already merged on GitHub. Use Clean up to remove the local copy, so the changes don't land twice."));
        }
        "merge" => {
            if let (Some(want), Some(now)) = (s.base_branch.as_deref(), git::branch(&repo_p))
                && want != now
            {
                return Err(invalid(format!("The main folder is on {now} now, but this session started from {want}. Check out {want} in {repo} and merge again, or keep the work as a branch.")));
            }
        }
        "cleanup" if !pr_merged => return Err(invalid("Clean up is for a session whose pull request was merged on GitHub.")),
        "cleanup" => {
            if wtp.is_dir() && git::git(&wtp, &["status", "--porcelain"]).is_ok_and(|x| !x.is_empty()) {
                return Err(invalid("This worktree has changes that were never pushed. Commit and push them, or Discard."));
            }
        }
        "keep" | "discard" => {}
        _ => return Err(invalid("Choose Merge, Keep as branch or Discard.")),
    }
    if let Some(p) = proc_of(id) {
        p.kill();
    }
    // 5.12: dev servers and test runs in this worktree end first (they hold its files).
    super::extras::stop_session_runs(id);
    for k in c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|x| x.shared && x.cwd == s.cwd && x.id != s.id).map(|x| x.id.clone()).collect::<Vec<_>>() {
        if let Some(p) = proc_of(&k) {
            p.kill();
        }
        super::extras::stop_session_runs(&k);
    }
    let summary = match how {
        "merge" | "keep" => {
            if wtp.is_dir() {
                let files = git::diff(&wtp, &base_of(&s)?).unwrap_or_default();
                let msg = message.filter(|m| !m.trim().is_empty()).unwrap_or_else(|| git::default_commit_message(&files));
                git::commit_all(&wtp, &msg)?;
            }
            let summary = if how == "merge" { git::merge_into(&repo_p, &branch, s.base_branch.as_deref())? } else { format!("Kept as branch {branch}.") };
            if wtp.is_dir() {
                remove_tree(&repo_p, &wtp, if how == "merge" { Some(branch.as_str()) } else { None }, false)?;
            }
            summary
        }
        "cleanup" => {
            // The squash commit is on GitHub; the local branch is never merged locally, so it goes with force.
            remove_tree(&repo_p, &wtp, Some(&branch), true)?;
            "The pull request was merged on GitHub; removed the local worktree and branch. Pull to get the merge.".to_string()
        }
        _ => {
            remove_tree(&repo_p, &wtp, Some(&branch), true)?;
            let mut out = "Discarded the worktree and its branch.".to_string();
            if close_pr
                && let Some(pr) = s.pr.as_ref().filter(|p| p.state.eq_ignore_ascii_case("open"))
            {
                match git::pr_close(&repo_p, &pr.number.to_string()) {
                    Ok(()) => {
                        out.push_str(&format!(" Closed pull request #{} and deleted its branch on GitHub.", pr.number));
                        c.update(id, |x| {
                            if let Some(p) = x.pr.as_mut() {
                                p.state = "CLOSED".into();
                            }
                        });
                    }
                    Err(e) => out.push_str(&format!(" Couldn't close pull request #{}: {e}", pr.number)),
                }
            }
            out
        }
    };
    let fin = match how {
        "merge" | "cleanup" => "merged",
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
    // 5.12: sessions already finished (a handed-off one) keep their own result.
    let kids: Vec<String> = c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|x| x.shared && x.cwd == s.cwd && x.finished.is_none()).map(|x| x.id.clone()).collect();
    for k in kids {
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
        out.push_str(&format!("Last note from {}: {}\n", agent_name(&s.agent), n.trim()));
    }
    if let Some(w) = &s.waiting {
        out.push_str(&format!("It was waiting for: {w}\n"));
    }
    Ok(out)
}

/// 5.14 (N181): the short written handoff for a move between Cloud and Home (goal, files touched,
/// current state, next step), built by Omnex from the log and the diff (no AI).
pub fn handoff_text(id: &str) -> AppResult<String> {
    let c = code()?;
    let s = c.session(id)?;
    let files: Vec<String> = base_of(&s).ok().and_then(|b| git::diff(Path::new(&s.cwd), &b).ok()).unwrap_or_default().iter().map(|f| format!("{} ({})", f.path, f.status)).collect();
    Ok(home::handoff_from_log(&c.log(id), &files, &s.status, s.waiting.as_deref()))
}

/// 5.14 (N181): where a kept-going session runs (None = where the old one ran).
pub struct Carry {
    pub place: Option<String>,
    pub home_ai: Option<home::HomeAi>,
    pub force: bool,
}

impl Carry {
    pub fn from_action(a: &Value) -> Carry {
        Carry {
            place: a["place"].as_str().map(|p| if home::is_home(p) { home::HOME.to_string() } else { String::new() }),
            home_ai: a.get("homeAi").filter(|v| v.is_object()).map(home::HomeAi::from_value),
            force: a["force"].as_bool().unwrap_or(false),
        }
    }
}

/// Keep going: the same task in the other agent or on another account, in the same worktree. 5.14:
/// or on the other place (Cloud or Home), with a short written handoff.
pub fn keep_going(id: &str, agent_id: &str, account: Option<String>, summary: &str, edited: Option<String>, carry: Carry) -> AppResult<Session> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    if s.finished.is_some() {
        return Err(invalid("This session is finished, so there is nothing to keep going on."));
    }
    let new_agent = agent_id_of(agent_id);
    installed(app, &new_agent)?;
    let place = carry.place.clone().unwrap_or_else(|| s.place.clone());
    let moved = place != s.place;
    let home_ai = if home::is_home(&place) {
        acp_not_home(&new_agent)?;
        let v = carry.home_ai.clone().or_else(|| s.home_ai.clone()).map(|h| serde_json::to_value(h).unwrap_or_default()).unwrap_or_default();
        Some(home_ready(&new_agent, &v, carry.force)?)
    } else {
        None
    };
    let account = account.filter(|_| home_ai.is_none() && !acp::is_acp(&new_agent));
    let built = if moved { handoff_text(id)? } else { summary_text(id)? };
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
        agent: new_agent.clone(),
        account_label: account_label(app, account.as_deref()),
        account,
        model: None,
        place: place.clone(),
        home_ai: home_ai.clone(),
        status: "queued".into(),
        agent_session: None,
        // 5.12: the new session isn't the outside Claude Code / Codex session the old one followed.
        origin: None,
        ext_file: None,
        ext_offset: 0,
        live_at: None,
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
    let first = if moved {
        home::carry_prompt(&place, &text)
    } else {
        format!("You are continuing a coding task another AI started in this folder; it ran out of usage. Here is where it stands:\n\n{}\n\nCheck the current state of the files, then continue the task.", text.trim())
    };
    let cap = super::max_parallel();
    let claimed = {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(o) = st.sessions.iter_mut().find(|x| x.id == s.id) {
            o.status = "finished".into();
            o.finished = Some("handedOff".into());
            o.handed_to = Some(n.id.clone());
            o.shared = true; // the new session owns the worktree now
            o.pending.clear();
            // 5.12: the pull request moves with the work (it is watched once, not twice).
            o.pr = None;
        }
        let mut q = n.clone();
        q.queued_prompt = Some(first.clone());
        st.sessions.push(q);
        claim(&mut st, &n.id, cap)
    };
    c.save();
    let name = agent_name(&new_agent);
    let to = if moved { format!("{name} at {}", if home::is_home(&place) { "Home" } else { "the Cloud" }) } else { name };
    c.push(&s.id, json!({"t": "note", "text": format!("Continued in {to} (new session).")}));
    c.push(&n.id, json!({"t": "user", "text": first}));
    if claimed {
        launch_or_fail(&n.id, Some(&first))?;
    }
    emit(json!({"kind": "envs"}));
    c.session(&n.id)
}

/// Opens the session's folder in a terminal with the agent resumed (the fallback when you want the CLI).
pub fn open_terminal(id: &str) -> AppResult<()> {
    let c = code()?;
    let app = super::app().ok_or_else(|| invalid("Not ready."))?;
    let s = c.session(id)?;
    if acp::is_acp(&s.agent) {
        return Err(invalid(format!("Open in terminal works for Claude Code and Codex. Start {} in your own terminal in {} instead.", agent_name(&s.agent), s.cwd)));
    }
    if home::is_home(&s.place) {
        // 5.14 (N181): the terminal uses this PC's cloud sign-in, so a Home session stays in Omnex.
        return Err(invalid("A Home session runs only inside Omnex. Keep working here, or move it to the Cloud."));
    }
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

fn busy(s: &Session) -> bool {
    ["running", "starting", "waiting", "queued"].contains(&s.status.as_str())
}

/// 5.12: an auto-fix whose turn never ended normally (crash, Stop, failed send) is let go after an
/// hour, or two minutes after the session stopped working on it.
fn fix_stuck(s: &Session, now: i64) -> bool {
    s.pr.as_ref().is_some_and(|p| p.fixing.is_some() && (now - p.fixing_at > 3_600_000 || (now - p.fixing_at > 120_000 && !busy(s))))
}

/// 5.12: open pull requests of unfinished sessions are checked once a minute (a discarded session's
/// pull request is never auto-merged).
fn pr_due(s: &Session, now: i64) -> bool {
    s.finished.is_none() && s.pr.as_ref().is_some_and(|p| p.state.eq_ignore_ascii_case("open") && p.fixing.is_none() && now - p.checked_at > 55_000)
}

/// 5.12: what pr_status may do by itself: auto-merge and mark ready only for an unfinished session, and
/// start an auto-fix only when it is also between turns (so the next turn end is the fix turn).
fn pr_may(s: &Session) -> (bool, bool) {
    let live = s.finished.is_none();
    (live, live && !busy(s))
}

/// Every minute: open pull requests (checks, auto-fix, ready, auto-merge, review comments).
pub fn watch_prs() {
    let Ok(c) = code() else { return };
    let now = now_ms();
    let stuck: Vec<String> = c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|s| fix_stuck(s, now)).map(|s| s.id.clone()).collect();
    for id in stuck {
        clear_fixing(&id);
    }
    let ids: Vec<String> = c.state.lock().unwrap_or_else(|e| e.into_inner()).sessions.iter().filter(|s| pr_due(s, now)).map(|s| s.id.clone()).collect();
    for id in ids {
        let _ = pr_status(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acp_agents_are_refused_for_home() {
        let e = acp_not_home("acp:pi").unwrap_err().to_string();
        assert!(e.contains("Pi") && e.contains("runs on the Cloud") && e.contains("Claude Code"), "{e}");
        assert!(acp_not_home("claude").is_ok());
        assert!(acp_not_home("codex").is_ok(), "Codex keeps N181's own Home message");
    }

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

    fn sess(id: &str, status: &str) -> Session {
        Session { id: id.into(), status: status.into(), ..Default::default() }
    }

    #[test]
    fn claiming_a_slot_respects_the_limit_and_marks_starting() {
        let mut st = super::super::State { sessions: vec![sess("a", "running"), sess("b", "starting"), sess("q", "queued"), sess("r", "queued")], ..Default::default() };
        assert!(!claim(&mut st, "q", 2), "two are busy already");
        assert_eq!(st.sessions[2].status, "queued");
        assert!(claim(&mut st, "q", 3));
        assert_eq!(st.sessions[2].status, "starting");
        assert!(!claim(&mut st, "r", 3), "q now holds the last slot, so a second pump can't take it too");
        assert!(claim(&mut st, "r", 0), "0 = no limit");
        // A session's own status doesn't count against itself.
        let mut one = super::super::State { sessions: vec![sess("x", "starting")], ..Default::default() };
        assert!(claim(&mut one, "x", 1));
    }

    #[test]
    fn a_stop_is_remembered_for_one_turn_end() {
        STOPPING.lock().unwrap().push("stop-test".into());
        assert!(stopping_take("stop-test"), "the turn end the interrupt causes reads as stopped");
        assert!(!stopping_take("stop-test"), "a later failure is a real failure");
    }

    #[test]
    fn finished_sessions_never_auto_merge_and_fixes_wait_for_idle() {
        let now = 10_000_000;
        let pr = |fixing: Option<&str>, at: i64| Some(Pr { state: "OPEN".into(), fixing: fixing.map(str::to_string), fixing_at: at, checked_at: 0, ..Default::default() });
        let mut s = Session { pr: pr(None, 0), status: "idle".into(), ..Default::default() };
        assert!(pr_due(&s, now));
        assert_eq!(pr_may(&s), (true, true));
        // Discarded: not polled, nothing done by itself (CODE-07).
        s.finished = Some("discarded".into());
        assert!(!pr_due(&s, now));
        assert_eq!(pr_may(&s), (false, false));
        // Mid-turn: no fix prompt (CODE-10), auto-merge still allowed.
        let mut r = Session { pr: pr(None, 0), status: "running".into(), ..Default::default() };
        assert_eq!(pr_may(&r), (true, false));
        // A fix that never ended (CODE-09): let go once the session stopped working, or after an hour.
        r.pr = pr(Some("build"), now - 200_000);
        assert!(!fix_stuck(&r, now), "still running: give it time");
        r.status = "stopped".into();
        assert!(fix_stuck(&r, now));
        r.status = "running".into();
        r.pr = pr(Some("build"), now - 4_000_000);
        assert!(fix_stuck(&r, now));
        assert!(!pr_due(&r, now), "not polled while fixing");
    }

    #[test]
    fn hunk_undo_finds_the_hunk_you_saw() {
        let h = |head: &str, text: &str| git::Hunk { header: head.into(), old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, lines: vec![git::DiffLine { t: '+', old: None, new: Some(1), s: text.into() }] };
        let f = |hunks: Vec<git::Hunk>| git::FileDiff { path: "a".into(), old_path: None, status: "modified".into(), binary: false, adds: 0, dels: 0, hunks };
        let shown_b = h("@@ -5 +5 @@", "B");
        let sig = hunk_sig(&shown_b);
        assert_eq!(sig, "+B");
        // The agent added a hunk above: B moved from index 1 to 2.
        let now = f(vec![h("@@ -1 +1 @@", "NEW"), h("@@ -2 +2 @@", "A"), h("@@ -6 +6 @@", "B")]);
        assert_eq!(pick_hunk(&now, 1, Some(&shown_b.header), Some(&sig)), Some(2));
        // B is gone: refused instead of undoing something else.
        let gone = f(vec![h("@@ -1 +1 @@", "A")]);
        assert_eq!(pick_hunk(&gone, 0, Some(&shown_b.header), Some(&sig)), None);
        // Unchanged: the index is used. Old callers without a signature keep the index.
        let same = f(vec![h("@@ -1 +1 @@", "A"), shown_b.clone()]);
        assert_eq!(pick_hunk(&same, 1, Some(&shown_b.header), Some(&sig)), Some(1));
        assert_eq!(pick_hunk(&gone, 0, None, None), Some(0));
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
