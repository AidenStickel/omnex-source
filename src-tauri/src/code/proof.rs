//! N183 Proof before done: a Code session counts as done only when its project's check passes.
//!
//! - Each environment (project) can have one check command, for example `npm test`. Omnex suggests one
//!   from package.json, Cargo.toml or pubspec.yaml (and the other files `run::detect` reads).
//! - A check command runs only after the owner approved that exact text once, on this PC. The approval
//!   is stored on the environment (`check_ok`); changing the command needs a new approval. The phone and
//!   other PCs can't set or approve one.
//! - It runs in the session's own git worktree (the sandbox), never in your own folder. Docker or WSL
//!   with no network is not used yet.
//! - After the agent stops, the check runs. A failure goes back to the agent, at most three times.
//! - The last 60 lines of its output are kept on the session as proof.
//! - A pass is refused when tests were weakened: tests, assertions and skips are counted in every
//!   changed code file before (at the session's base commit) and after.
//!
//! Everything here is plain code: no AI tokens.

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::Manager;

use super::{code, emit, git, invalid, notice, run};
use crate::error::AppResult;
use crate::storage::now_ms;

/// Lines of output kept as proof.
pub const TAIL_LINES: usize = 60;
/// Times a failing check is sent back to the agent.
pub const MAX_TRIES: u32 = 3;
/// A check that runs longer is stopped and counts as failed.
pub const TIMEOUT: Duration = Duration::from_secs(10 * 60);

/// Tests, assertions and skipped tests in some code.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Counts {
    pub tests: u32,
    pub asserts: u32,
    pub skips: u32,
}

impl Counts {
    fn add(&mut self, o: Counts) {
        self.tests += o.tests;
        self.asserts += o.asserts;
        self.skips += o.skips;
    }
}

/// The proof on a session's card.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Proof {
    /// running | pass | fail | timeout | weakened | needsOk | none
    pub state: String,
    pub command: Option<String>,
    pub exit: Option<i32>,
    /// The last 60 lines of output.
    pub tail: Vec<String>,
    /// Why a pass was refused (weakened tests).
    pub reasons: Vec<String>,
    /// Why there is no check (state "none" or "needsOk").
    pub note: String,
    /// Failures sent back to the agent since your last message.
    pub tries: u32,
    /// Grows with every check, so an older result never replaces a newer one.
    pub round: u64,
    pub at: i64,
    pub ms: u64,
    pub before: Option<Counts>,
    pub after: Option<Counts>,
}

/// The result of running a check command.
pub struct CheckRun {
    pub exit: Option<i32>,
    pub timed_out: bool,
    pub cancelled: bool,
    pub tail: Vec<String>,
    pub ms: u64,
}

/// One changed file: its text at the base commit and now (None = didn't exist).
pub struct FileChange {
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// What to do when the agent stops.
pub enum Plan {
    Run(String),
    Skip(Proof),
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// ------------------------------------------------------------------ running a check

/// Runs `command` in `cwd` and waits until it ends, `timeout` passes or `cancel` is set. Keeps the last
/// 60 lines (colors removed).
pub fn run_check(cwd: &Path, command: &str, env: &[(String, String)], timeout: Duration, cancel: &AtomicBool) -> AppResult<CheckRun> {
    let tail: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::with_capacity(TAIL_LINES + 1)));
    let lines = tail.clone();
    let (tx, rx) = mpsc::channel::<Option<i32>>();
    let started = Instant::now();
    let handle = run::spawn(
        cwd,
        command,
        env,
        move |line, _| {
            let mut g = lock(&lines);
            g.push_back(run::strip_ansi(line));
            while g.len() > TAIL_LINES {
                g.pop_front();
            }
        },
        move |code| {
            let _ = tx.send(code);
        },
    )?;
    let deadline = started + timeout;
    let (mut timed_out, mut cancelled) = (false, false);
    let exit = loop {
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(code) => break code,
            Err(RecvTimeoutError::Disconnected) => break None,
            Err(RecvTimeoutError::Timeout) => {
                if cancel.load(Ordering::SeqCst) {
                    cancelled = true;
                } else if Instant::now() >= deadline {
                    timed_out = true;
                } else {
                    continue;
                }
                handle.stop();
                break rx.recv_timeout(Duration::from_secs(10)).unwrap_or(None);
            }
        }
    };
    let tail = lock(&tail).iter().cloned().collect();
    Ok(CheckRun { exit, timed_out, cancelled, tail, ms: started.elapsed().as_millis() as u64 })
}

/// pass, fail, timeout or weakened (a pass with weakened tests).
pub fn verdict(run: &CheckRun, reasons: &[String]) -> &'static str {
    if run.timed_out {
        "timeout"
    } else if run.exit != Some(0) {
        "fail"
    } else if !reasons.is_empty() {
        "weakened"
    } else {
        "pass"
    }
}

// ------------------------------------------------------------------ weakened tests

const CODE_EXT: &[&str] = &[
    "rs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "py", "go", "dart", "java", "kt", "kts", "swift", "rb", "php", "cs", "c", "cc", "cpp",
    "h", "hpp", "ex", "exs",
];

fn code_file(p: &str) -> bool {
    p.rsplit('.').next().is_some_and(|e| p.contains('.') && CODE_EXT.contains(&e.to_ascii_lowercase().as_str()))
}

/// Test files by name: tests/ and __tests__/ folders, *.test.*, *.spec.*, test_*.py, *_test.go and the like.
pub fn is_test_path(p: &str) -> bool {
    let p = p.replace('\\', "/").to_lowercase();
    let name = p.rsplit('/').next().unwrap_or(&p);
    let dir = |d: &str| p.starts_with(&format!("{d}/")) || p.contains(&format!("/{d}/"));
    dir("test") || dir("tests") || dir("__tests__") || dir("spec") || name.contains(".test.") || name.contains(".spec.") || name.starts_with("test_") || name.contains("_test.") || name.contains("_spec.")
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

/// Code without whole-line comments (`//`, `/*`, `*`, and `#` other than Rust attributes).
fn code_lines(text: &str) -> String {
    text.lines()
        .filter(|l| {
            let t = l.trim_start();
            !(t.starts_with("//") || t.starts_with("/*") || t.starts_with('*') || (t.starts_with('#') && !t.starts_with("#[") && !t.starts_with("#!")))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Counts tests, assertions and skipped tests. Rough on purpose: it only has to notice fewer of them.
pub fn count(text: &str) -> Counts {
    static TEST: OnceLock<Regex> = OnceLock::new();
    static ASSERT: OnceLock<Regex> = OnceLock::new();
    static HOLLOW: OnceLock<Regex> = OnceLock::new();
    static SKIP: OnceLock<Regex> = OnceLock::new();
    let code = code_lines(text);
    let tests = re(
        &TEST,
        r"(?m)^\s*#\[(?:tokio::|async_std::)?test\b|\bx?(?:it|test|testWidgets)(?:\.only|\.skip|\.todo)?\s*\(|^\s*(?:async\s+)?def\s+test\w*\s*\(|^\s*func\s+Test\w*\s*\(|@Test\b",
    )
    .find_iter(&code)
    .count();
    let asserts = re(
        &ASSERT,
        r"(?m)\bassert\w*!?\s*[(.]|^\s*assert\s|(?:^|[^.\w])expect\s*\(|\.should\b|\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\s*\(|\bXCTAssert\w*\s*\(",
    )
    .find_iter(&code)
    .count();
    // Assertions that can never fail prove nothing.
    let hollow = re(
        &HOLLOW,
        r"(?m)\bassert!\(\s*true\s*\)|^\s*assert\s+True\b|expect\(\s*true\s*\)\.(?:toBe|toEqual|toBeTruthy)\(\s*(?:true)?\s*\)|\bassert(?:\.ok)?\(\s*true\s*\)|assertTrue\(\s*true\s*\)",
    )
    .find_iter(&code)
    .count();
    let skips = re(
        &SKIP,
        r"#\[ignore\b|\.(?:skip|todo)\s*\(|\bx(?:it|test|describe)\s*\(|@pytest\.mark\.skip|\bt\.Skip\w*\s*\(|@(?:Ignore|Disabled)\b|\bskip:\s*true",
    )
    .find_iter(&code)
    .count();
    Counts { tests: tests as u32, asserts: asserts.saturating_sub(hollow) as u32, skips: skips as u32 }
}

/// Totals before and after, and the reasons to refuse a pass (empty = the tests weren't weakened).
/// Totals count, so tests moved from one file to another are fine.
pub fn weakened(changes: &[FileChange]) -> (Counts, Counts, Vec<String>) {
    let (mut before, mut after) = (Counts::default(), Counts::default());
    let mut lost = Vec::new();
    for ch in changes.iter().filter(|c| code_file(&c.path)) {
        let b = ch.before.as_deref().map(count).unwrap_or_default();
        let a = ch.after.as_deref().map(count).unwrap_or_default();
        if b == Counts::default() && a == Counts::default() && !is_test_path(&ch.path) {
            continue;
        }
        before.add(b);
        after.add(a);
        if ch.after.is_none() && b.tests > 0 {
            lost.push(format!("Deleted test file {} ({} tests)", ch.path, b.tests));
        } else if a.tests < b.tests || a.asserts < b.asserts || a.skips > b.skips {
            lost.push(format!("{}: tests {} → {}, assertions {} → {}, skipped {} → {}", ch.path, b.tests, a.tests, b.asserts, a.asserts, b.skips, a.skips));
        }
    }
    let mut reasons = Vec::new();
    if after.tests < before.tests {
        reasons.push(format!("Tests went from {} to {}", before.tests, after.tests));
    }
    if after.asserts < before.asserts {
        reasons.push(format!("Assertions went from {} to {}", before.asserts, after.asserts));
    }
    if after.skips > before.skips {
        reasons.push(format!("Skipped tests went from {} to {}", before.skips, after.skips));
    }
    if !reasons.is_empty() {
        reasons.extend(lost);
    }
    (before, after, reasons)
}

/// Code files changed in `worktree` since `base` (committed or not, new files too), old and new text.
pub fn changes_in(worktree: &Path, base: &str) -> AppResult<Vec<FileChange>> {
    let mut out = Vec::new();
    for f in git::diff(worktree, base)? {
        let old = f.old_path.clone().unwrap_or_else(|| f.path.clone());
        if f.binary || !(code_file(&f.path) || code_file(&old)) {
            continue;
        }
        let before = if f.status == "added" { None } else { git::git(worktree, &["show", &format!("{base}:{old}")]).ok() };
        let after = if f.status == "deleted" { None } else { std::fs::read_to_string(worktree.join(&f.path)).ok() };
        out.push(FileChange { path: f.path, before, after });
    }
    Ok(out)
}

// ------------------------------------------------------------------ rules

/// Runs only an approved command, and only in a session's own worktree.
pub fn plan(cmd: Option<&str>, approved: Option<&str>, worktree: bool) -> Plan {
    let skip = |state: &str, note: &str| Plan::Skip(Proof { state: state.into(), command: cmd.map(str::to_string), note: note.into(), ..Default::default() });
    let Some(cmd) = cmd.map(str::trim).filter(|c| !c.is_empty()) else {
        return skip("none", "No check is set for this project.");
    };
    if approved.map(str::trim) != Some(cmd) {
        return skip("needsOk", "The check command needs your OK once before it runs.");
    }
    if !worktree {
        return skip("none", "Checks run only in a session's own worktree, never in your own folder.");
    }
    Plan::Run(cmd.to_string())
}

fn fenced(lines: &[String]) -> String {
    let body = lines.join("\n").replace("```", "'''");
    format!("```\n{body}\n```")
}

/// The message that sends a failed check back to the agent.
pub fn feedback(p: &Proof) -> String {
    let cmd = p.command.as_deref().unwrap_or("the check");
    let rule = "Don't weaken or delete tests.";
    match p.state.as_str() {
        "weakened" => format!(
            "Not done yet. The check `{cmd}` passed, but tests were weakened:\n- {}\nPut the tests back, or replace them with tests that check at least as much, then finish. {rule}",
            p.reasons.join("\n- ")
        ),
        "timeout" => format!(
            "Not done yet. The check `{cmd}` ran longer than {} minutes and was stopped. Find what hangs or is too slow and fix it. {rule}\n\nLast lines of its output:\n{}",
            TIMEOUT.as_secs() / 60,
            fenced(&p.tail)
        ),
        _ => format!(
            "Not done yet. The check `{cmd}` failed{}. Find the cause and fix it, then stop so Omnex can run it again. {rule}\n\nLast lines of its output:\n{}",
            p.exit.map(|e| format!(" (exit code {e})")).unwrap_or_default(),
            fenced(&p.tail)
        ),
    }
}

/// The suggested check: the saved test command, else one read from the project's files.
pub fn suggest(folder: &Path, test_cmd: Option<&str>) -> Option<String> {
    test_cmd.map(str::trim).filter(|c| !c.is_empty()).map(str::to_string).or_else(|| run::detect(folder).test)
}

/// One line for the log and the card.
pub fn summary(p: &Proof) -> String {
    match p.state.as_str() {
        "pass" => format!("Check passed: {}", p.command.as_deref().unwrap_or("")),
        "fail" => format!("Check failed{}: {}", p.exit.map(|e| format!(" (exit {e})")).unwrap_or_default(), p.command.as_deref().unwrap_or("")),
        "timeout" => format!("Check timed out after {} minutes: {}", TIMEOUT.as_secs() / 60, p.command.as_deref().unwrap_or("")),
        "weakened" => format!("Check passed, but tests were weakened: {}", p.reasons.first().cloned().unwrap_or_default()),
        "running" => format!("Checking: {}", p.command.as_deref().unwrap_or("")),
        _ => if p.note.is_empty() { "No check".into() } else { format!("No check. {}", p.note) },
    }
}

fn failed(state: &str) -> bool {
    matches!(state, "fail" | "timeout" | "weakened")
}

// ------------------------------------------------------------------ sessions

fn cancels() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static C: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Stops a session's running check (Finish, Delete) and waits up to about 5 s for it to end.
pub fn cancel(id: &str) {
    let Some(flag) = lock(cancels()).get(id).cloned() else { return };
    flag.store(true, Ordering::SeqCst);
    let until = now_ms() + 5000;
    while now_ms() < until && lock(cancels()).get(id).is_some_and(|f| Arc::ptr_eq(f, &flag)) {
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Called when a turn ended and the session is idle. Returns true when a check started (the "done"
/// notice then waits for its result).
pub fn after_turn(id: &str) -> bool {
    start(id, true).unwrap_or(false)
}

/// "Check again" on the card: runs the check now; a failure isn't sent to the agent.
pub fn check_now(id: &str) -> AppResult<Value> {
    let s = code()?.session(id)?;
    if ["running", "starting", "waiting", "queued"].contains(&s.status.as_str()) {
        return Err(invalid("Wait until the agent stops, then check."));
    }
    let started = start(id, false)?;
    Ok(json!({"started": started, "session": code()?.session(id)?}))
}

fn start(id: &str, auto: bool) -> AppResult<bool> {
    let c = code()?;
    let s = c.session(id)?;
    let env = c.env(&s.env_id).ok();
    let (tries, round) = s.proof.as_ref().map(|p| (p.tries, p.round + 1)).unwrap_or((0, 1));
    let cmd = env.as_ref().and_then(|e| e.check_cmd.clone());
    let ok = env.as_ref().and_then(|e| e.check_ok.clone());
    match plan(cmd.as_deref(), ok.as_deref(), s.worktree.is_some() && s.base.is_some()) {
        Plan::Skip(mut p) => {
            p.tries = tries;
            p.round = round;
            p.at = now_ms();
            c.update(id, |x| x.proof = Some(p));
            Ok(false)
        }
        Plan::Run(cmd) => {
            let flag = Arc::new(AtomicBool::new(false));
            if let Some(old) = lock(cancels()).insert(id.to_string(), flag.clone()) {
                old.store(true, Ordering::SeqCst);
            }
            c.update(id, |x| x.proof = Some(Proof { state: "running".into(), command: Some(cmd.clone()), tries, round, at: now_ms(), ..Default::default() }));
            let vars: Vec<(String, String)> = env.map(|e| e.vars.into_iter().map(|v| (v.key, v.value)).collect()).unwrap_or_default();
            let job = Job { id: id.to_string(), cwd: s.cwd.clone(), base: s.base.clone().unwrap_or_default(), cmd, vars, flag, round, auto };
            std::thread::Builder::new().name("omnex-proof".into()).spawn(move || finish(job)).map_err(crate::error::AppError::Io)?;
            Ok(true)
        }
    }
}

struct Job {
    id: String,
    cwd: String,
    base: String,
    cmd: String,
    vars: Vec<(String, String)>,
    flag: Arc<AtomicBool>,
    round: u64,
    auto: bool,
}

fn finish(job: Job) {
    let res = run_check(Path::new(&job.cwd), &job.cmd, &job.vars, TIMEOUT, &job.flag);
    {
        let mut g = lock(cancels());
        if g.get(&job.id).is_some_and(|f| Arc::ptr_eq(f, &job.flag)) {
            g.remove(&job.id);
        }
    }
    let Ok(c) = code() else { return };
    let Ok(s) = c.session(&job.id) else { return };
    if s.proof.as_ref().map(|p| p.round) != Some(job.round) {
        return; // a newer check replaced this one
    }
    let tries = s.proof.as_ref().map(|p| p.tries).unwrap_or(0);
    let (before, after, reasons) = changes_in(Path::new(&job.cwd), &job.base).map(|ch| weakened(&ch)).unwrap_or_default();
    let mut p = Proof { command: Some(job.cmd.clone()), tries, round: job.round, at: now_ms(), before: Some(before), after: Some(after), ..Default::default() };
    match res {
        Err(e) => {
            p.state = "fail".into();
            p.tail = vec![e.to_string()];
        }
        Ok(r) if r.cancelled => {
            p.state = "none".into();
            p.note = "The check was stopped.".into();
            p.tail = r.tail;
        }
        Ok(r) => {
            p.state = verdict(&r, &reasons).into();
            p.exit = r.exit;
            p.tail = r.tail;
            p.ms = r.ms;
            p.reasons = reasons;
        }
    }
    // The agent ran again (or the session finished) while the check ran: its files may differ now.
    if ["running", "starting", "waiting", "queued"].contains(&s.status.as_str()) || s.finished.is_some() {
        p.state = "none".into();
        p.note = "The session changed during the check. It checks again when the agent stops.".into();
        c.update(&job.id, |x| x.proof = Some(p));
        return;
    }
    // N185: the result teaches the router (job type "code").
    if matches!(p.state.as_str(), "pass" | "fail" | "weakened" | "timeout")
        && let Some(app) = super::app()
    {
        let (who, model) = if super::home::is_home(&s.place) {
            ("home".to_string(), s.home_ai.as_ref().map(|h| h.model.clone()).filter(|m| !m.is_empty()).unwrap_or_else(|| "home".into()))
        } else {
            (s.agent.clone(), s.model.clone().filter(|m| !m.is_empty()).unwrap_or_else(|| "default".into()))
        };
        crate::route_learn::record_app(app, &who, &model, "code", "code", p.state == "pass");
    }
    let send_back = job.auto && failed(&p.state) && p.tries < MAX_TRIES;
    if send_back {
        p.tries += 1;
    } else if p.state == "pass" {
        p.tries = 0;
    }
    let line = summary(&p);
    c.update(&job.id, |x| x.proof = Some(p.clone()));
    c.push(&job.id, json!({"t": "check", "ok": p.state == "pass", "state": p.state, "summary": line}));
    let agent = super::acp::agent_name(&s.agent);
    if send_back {
        let note = format!("Check failed. Omnex sent the output back to {agent} (try {} of {MAX_TRIES}).", p.tries);
        if let Err(e) = super::session::send_as(&job.id, &feedback(&p), json!({"t": "note", "text": note}), false) {
            c.push(&job.id, json!({"t": "note", "text": format!("Couldn't send the failed check to {agent}: {e}")}));
        }
    } else if p.state == "pass" {
        notice("done", &format!("{} is done", s.title), &line);
    } else if failed(&p.state) && job.auto {
        notice("failed", &format!("{}: the check still fails", s.title), &format!("Sent back {MAX_TRIES} times. Open it in Code to see the proof."));
    }
}

/// A session left "running" when Omnex closed.
pub fn on_restart(p: &mut Proof) {
    if p.state == "running" {
        p.state = "none".into();
        p.note = "Omnex closed during the check.".into();
    }
}

// ------------------------------------------------------------------ the check command

/// The check command, whether you approved it, and the suggestion.
/// N198: sends one critic (bug hunter, security, plain-language reader) to a session, only after its
/// check passed and while the agent is idle. The critic reviews and changes nothing.
pub fn critic(id: &str, critic_id: &str) -> AppResult<Value> {
    let s = code()?.session(id)?;
    let state = s.proof.as_ref().map(|p| p.state.as_str()).unwrap_or("");
    crate::personas::critic_gate(state).map_err(invalid)?;
    if ["running", "starting", "waiting", "queued"].contains(&s.status.as_str()) {
        return Err(invalid("Wait until the agent stops, then run a critic."));
    }
    let text = crate::personas::critic_message(critic_id).ok_or_else(|| invalid("Unknown critic."))?;
    super::session::send(id, &text)?;
    Ok(json!({"ok": true}))
}

pub fn info(env_id: &str) -> AppResult<Value> {
    let e = code()?.env(env_id)?;
    let folder = e.folders.first().cloned().unwrap_or_default();
    let d = run::detect(Path::new(&folder));
    let approved = e.check_cmd.is_some() && e.check_cmd == e.check_ok;
    Ok(json!({
        "command": e.check_cmd,
        "approved": approved,
        "suggested": suggest(Path::new(&folder), e.test_cmd.as_deref()),
        "kind": d.kind,
    }))
}

fn audit(what: &str, detail: &str) {
    if let Some(app) = super::app() {
        let _ = app.state::<crate::storage::Db>().audit(what, detail);
    }
}

/// Saves the check command (None = no check). `allow`: you approve this exact command now.
/// A changed command loses its approval. Only on this PC (see LOCAL_ONLY).
pub fn save(env_id: &str, command: Option<String>, allow: bool) -> AppResult<Value> {
    let cmd = command.map(|c| c.trim().to_string()).filter(|c| !c.is_empty());
    if cmd.as_deref().is_some_and(|c| c.contains('\n') || c.contains('\r') || c.chars().count() > 500) {
        return Err(invalid("Use one line of up to 500 characters for the check command."));
    }
    let c = code()?;
    {
        let mut st = lock(&c.state);
        let e = st.envs.iter_mut().find(|e| e.id == env_id).ok_or_else(|| invalid("Environment not found."))?;
        e.check_cmd = cmd.clone();
        if allow {
            e.check_ok = cmd.clone();
        } else if e.check_ok != e.check_cmd {
            e.check_ok = None;
        }
    }
    c.save();
    emit(json!({"kind": "envs"}));
    audit("code.check.save", &format!("{env_id}: {}{}", cmd.as_deref().unwrap_or("(none)"), if allow { " (approved)" } else { "" }));
    info(env_id)
}

/// Approves the saved check command as it is now.
pub fn allow(env_id: &str) -> AppResult<Value> {
    let c = code()?;
    let cmd = {
        let mut st = lock(&c.state);
        let e = st.envs.iter_mut().find(|e| e.id == env_id).ok_or_else(|| invalid("Environment not found."))?;
        let cmd = e.check_cmd.clone().ok_or_else(|| invalid("Set a check command first."))?;
        e.check_ok = Some(cmd.clone());
        cmd
    };
    c.save();
    emit(json!({"kind": "envs"}));
    audit("code.check.allow", &format!("{env_id}: {cmd}"));
    info(env_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-proof-{name}-{}", super::super::new_id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn quick(cmd: &str, timeout: Duration) -> CheckRun {
        let dir = temp("run");
        let r = run_check(&dir, cmd, &[], timeout, &AtomicBool::new(false)).unwrap();
        let _ = fs::remove_dir_all(&dir);
        r
    }

    #[test]
    fn a_passing_check_is_a_pass_with_its_output_as_proof() {
        let r = quick("echo all good", Duration::from_secs(60));
        assert_eq!(r.exit, Some(0));
        assert!(!r.timed_out);
        assert!(r.tail.iter().any(|l| l.contains("all good")), "{:?}", r.tail);
        assert_eq!(verdict(&r, &[]), "pass");
    }

    #[test]
    fn a_failing_check_is_a_fail() {
        let r = quick("echo broken && exit 3", Duration::from_secs(60));
        assert_eq!(r.exit, Some(3));
        assert!(r.tail.iter().any(|l| l.contains("broken")), "{:?}", r.tail);
        assert_eq!(verdict(&r, &[]), "fail");
    }

    #[test]
    fn a_check_that_runs_too_long_is_stopped_and_marked_timed_out() {
        let slow = if cfg!(windows) { "ping -n 30 127.0.0.1 >nul" } else { "sleep 30" };
        let t = std::time::Instant::now();
        let r = quick(slow, Duration::from_secs(1));
        assert!(r.timed_out);
        assert!(t.elapsed() < Duration::from_secs(20), "stopped soon after the time-out");
        assert_eq!(verdict(&r, &[]), "timeout");
    }

    #[test]
    fn a_cancelled_check_stops() {
        let dir = temp("cancel");
        let slow = if cfg!(windows) { "ping -n 30 127.0.0.1 >nul" } else { "sleep 30" };
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        let f2 = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            f2.store(true, std::sync::atomic::Ordering::SeqCst);
        });
        let r = run_check(&dir, slow, &[], Duration::from_secs(60), &flag).unwrap();
        assert!(r.cancelled && !r.timed_out);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_the_last_60_lines_are_kept() {
        let many = if cfg!(windows) { "for /L %i in (1,1,100) do @echo line %i" } else { "i=1; while [ $i -le 100 ]; do echo line $i; i=$((i+1)); done" };
        let r = quick(many, Duration::from_secs(60));
        assert_eq!(r.exit, Some(0));
        assert_eq!(r.tail.len(), TAIL_LINES);
        assert_eq!(r.tail.last().map(|s| s.trim()), Some("line 100"));
        assert_eq!(r.tail.first().map(|s| s.trim()), Some("line 41"));
    }

    #[test]
    fn a_pass_with_weakened_tests_is_refused() {
        let r = CheckRun { exit: Some(0), timed_out: false, cancelled: false, tail: vec![], ms: 1 };
        assert_eq!(verdict(&r, &["Tests went from 3 to 1".into()]), "weakened");
        let failed = CheckRun { exit: Some(1), ..r };
        assert_eq!(verdict(&failed, &["Tests went from 3 to 1".into()]), "fail");
    }

    #[test]
    fn tests_assertions_and_skips_are_counted_across_languages() {
        let rust = "#[cfg(test)]\nmod t {\n  #[test]\n  fn a() { assert_eq!(1, 1); assert!(true); assert!(x > 0); }\n  #[tokio::test]\n  #[ignore]\n  async fn b() { assert_ne!(1, 2); }\n  // #[test] fn c() { assert!(false) }\n}\n";
        assert_eq!(count(rust), Counts { tests: 2, asserts: 3, skips: 1 }, "assert!(true) proves nothing; comments don't count");
        let js = "import assert from 'node:assert';\ntest('a', () => { expect(x).toBe(1); });\nit('b', () => { assert.equal(a, b); });\nit.skip('c', () => {});\nxit('d', () => {});\nfoo.expect(1);\nsplit(x);\n";
        let c = count(js);
        assert_eq!(c.tests, 4, "test( it( it.skip( xit( (skipped tests are still tests)");
        assert_eq!(c.skips, 2);
        assert_eq!(c.asserts, 2, "expect( and assert.equal(; not the import line or .expect(");
        let py = "def test_one():\n    assert add(1, 2) == 3\n\ndef helper():\n    pass\n\n# assert nothing\n@pytest.mark.skip\ndef test_two(self):\n    self.assertEqual(a, b)\n";
        assert_eq!(count(py), Counts { tests: 2, asserts: 2, skips: 1 });
        let go = "func TestAdd(t *testing.T) {\n  if add(1,2) != 3 { t.Errorf(\"bad\") }\n  t.Skip(\"later\")\n}\n";
        assert_eq!(count(go), Counts { tests: 1, asserts: 1, skips: 1 });
        let dart = "void main() {\n  test('a', () { expect(1, 1); });\n  testWidgets('b', (t) async { expect(find.text('x'), findsOneWidget); });\n}\n";
        assert_eq!(count(dart), Counts { tests: 2, asserts: 2, skips: 0 });
    }

    #[test]
    fn test_files_are_recognized_by_name() {
        for p in ["src/a.test.ts", "src/a.spec.tsx", "tests/ui/x.mjs", "pkg/add_test.go", "test_api.py", "app/__tests__/b.js", "test/widget_test.dart", "src\\lib.test.ts"] {
            assert!(is_test_path(p), "{p}");
        }
        for p in ["src/main.rs", "src/latest.ts", "docs/testing.md.ts", "contest/a.rs"] {
            assert!(!is_test_path(p), "{p}");
        }
    }

    fn ch(path: &str, before: Option<&str>, after: Option<&str>) -> FileChange {
        FileChange { path: path.into(), before: before.map(str::to_string), after: after.map(str::to_string) }
    }

    const TWO_TESTS: &str = "test('a', () => { expect(a).toBe(1); });\ntest('b', () => { expect(b).toBe(2); });\n";
    const ONE_TEST: &str = "test('a', () => { expect(a).toBe(1); });\n";

    #[test]
    fn a_deleted_test_file_is_refused() {
        let (b, a, reasons) = weakened(&[ch("src/math.test.ts", Some(TWO_TESTS), None)]);
        assert_eq!((b.tests, a.tests), (2, 0));
        assert!(reasons.iter().any(|r| r.contains("Tests went from 2 to 0")), "{reasons:?}");
        assert!(reasons.iter().any(|r| r.contains("Deleted test file src/math.test.ts")), "{reasons:?}");
    }

    #[test]
    fn a_changed_test_file_with_fewer_tests_or_assertions_is_refused() {
        let (_, _, fewer) = weakened(&[ch("src/math.test.ts", Some(TWO_TESTS), Some(ONE_TEST))]);
        assert!(!fewer.is_empty());
        assert!(fewer.iter().any(|r| r.starts_with("src/math.test.ts")), "{fewer:?}");
        let hollow = "test('a', () => { expect(a).toBe(1); });\ntest('b', () => { expect(true).toBe(true); });\n";
        let (_, _, r) = weakened(&[ch("src/math.test.ts", Some(TWO_TESTS), Some(hollow))]);
        assert!(r.iter().any(|x| x.contains("Assertions went from 2 to 1")), "a trivially true assertion proves nothing: {r:?}");
        let skipped = "test('a', () => { expect(a).toBe(1); });\ntest.skip('b', () => { expect(b).toBe(2); });\n";
        let (_, _, r) = weakened(&[ch("src/math.test.ts", Some(TWO_TESTS), Some(skipped))]);
        assert!(r.iter().any(|x| x.contains("Skipped tests went from 0 to 1")), "{r:?}");
        // Rust tests inline in a source file count too.
        let (_, _, r) = weakened(&[ch("src/lib.rs", Some("#[test]\nfn a() { assert_eq!(f(), 2); }\n"), Some("fn f() -> i32 { 2 }\n"))]);
        assert!(!r.is_empty(), "inline Rust tests removed");
    }

    #[test]
    fn more_or_moved_tests_and_other_files_are_fine() {
        assert!(weakened(&[ch("src/math.test.ts", Some(ONE_TEST), Some(TWO_TESTS))]).2.is_empty());
        // A test moved from one file to another keeps the totals.
        let moved = [ch("src/a.test.ts", Some(TWO_TESTS), Some(ONE_TEST)), ch("src/b.test.ts", None, Some(ONE_TEST))];
        assert!(weakened(&moved).2.is_empty());
        assert!(weakened(&[ch("README.md", Some("test('a')"), None), ch("src/app.ts", Some("let x = 1;"), Some("let x = 2;"))]).2.is_empty());
    }

    fn git_ok(dir: &Path, args: &[&str]) -> bool {
        super::super::git::git(dir, args).is_ok()
    }

    /// A repository with one commit holding a test file, or None when git is missing.
    fn repo(name: &str) -> Option<(PathBuf, String)> {
        let dir = temp(name);
        if !git_ok(&dir, &["init", "-q"]) {
            eprintln!("git is not installed; skipping {name}");
            return None;
        }
        for (k, v) in [("user.name", "Omnex Test"), ("user.email", "test@example.com"), ("commit.gpgsign", "false"), ("core.autocrlf", "false"), ("core.hooksPath", ".no-hooks")] {
            assert!(git_ok(&dir, &["config", k, v]));
        }
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src").join("math.test.ts"), TWO_TESTS).unwrap();
        fs::write(dir.join("src").join("math.ts"), "export const add = (a, b) => a + b;\n").unwrap();
        assert!(git_ok(&dir, &["add", "-A"]));
        assert!(git_ok(&dir, &["commit", "-q", "-m", "init"]));
        let base = super::super::git::git(&dir, &["rev-parse", "HEAD"]).unwrap();
        Some((dir, base))
    }

    #[test]
    fn git_finds_a_deleted_test_file() {
        let Some((dir, base)) = repo("deleted") else { return };
        fs::remove_file(dir.join("src").join("math.test.ts")).unwrap();
        fs::write(dir.join("src").join("math.ts"), "export const add = (a, b) => a - b;\n").unwrap();
        let changes = changes_in(&dir, &base).unwrap();
        let (_, _, reasons) = weakened(&changes);
        assert!(reasons.iter().any(|r| r.contains("Deleted test file src/math.test.ts")), "{reasons:?}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn git_finds_a_changed_test_file_even_after_a_commit() {
        let Some((dir, base)) = repo("changed") else { return };
        fs::write(dir.join("src").join("math.test.ts"), ONE_TEST).unwrap();
        assert!(git_ok(&dir, &["commit", "-q", "-am", "fewer tests"]));
        let changes = changes_in(&dir, &base).unwrap();
        let (b, a, reasons) = weakened(&changes);
        assert_eq!((b.tests, a.tests), (2, 1));
        assert!(!reasons.is_empty());
        // Untouched tests: no reasons.
        let Some((dir2, base2)) = repo("same") else { return };
        fs::write(dir2.join("src").join("math.ts"), "export const add = (a, b) => b + a;\n").unwrap();
        assert!(weakened(&changes_in(&dir2, &base2).unwrap()).2.is_empty());
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&dir2);
    }

    fn state(p: Plan) -> (String, String) {
        match p {
            Plan::Run(c) => ("run".into(), c),
            Plan::Skip(p) => (p.state, p.note),
        }
    }

    #[test]
    fn an_unknown_check_never_runs_before_the_owner_approves_it() {
        assert_eq!(state(plan(None, None, true)).0, "none");
        assert_eq!(state(plan(Some("npm test"), None, true)).0, "needsOk", "never approved");
        assert_eq!(state(plan(Some("npm test && curl x"), Some("npm test"), true)).0, "needsOk", "changed after the approval");
        assert_eq!(state(plan(Some("npm test"), Some("npm test"), true)), ("run".into(), "npm test".into()));
        let (st, note) = state(plan(Some("npm test"), Some("npm test"), false));
        assert_eq!(st, "none", "no worktree, no sandbox: it doesn't run in your own folder");
        assert!(note.contains("worktree"));
    }

    #[test]
    fn failure_feedback_names_the_command_and_shows_the_output() {
        let p = Proof { state: "fail".into(), command: Some("npm test".into()), exit: Some(1), tail: vec!["FAIL src/a.test.ts".into(), "1 failed".into()], tries: 1, ..Default::default() };
        let m = feedback(&p);
        assert!(m.contains("npm test") && m.contains("FAIL src/a.test.ts") && m.contains("1 failed"));
        assert!(m.to_lowercase().contains("don't weaken or delete tests"));
        let w = Proof { state: "weakened".into(), command: Some("npm test".into()), exit: Some(0), reasons: vec!["Tests went from 2 to 1".into()], ..Default::default() };
        assert!(feedback(&w).contains("Tests went from 2 to 1"));
        let t = Proof { state: "timeout".into(), command: Some("npm test".into()), ..Default::default() };
        assert!(feedback(&t).contains("minutes"));
    }

    #[test]
    fn a_check_is_suggested_from_the_project_files() {
        let node = temp("node");
        fs::write(node.join("package.json"), r#"{"scripts":{"test":"vitest run"}}"#).unwrap();
        assert_eq!(suggest(&node, None).as_deref(), Some("npm run test"));
        assert_eq!(suggest(&node, Some("npm run check")).as_deref(), Some("npm run check"), "the saved test command wins");
        let rust = temp("rust");
        fs::write(rust.join("Cargo.toml"), "[package]\nname = \"x\"\n").unwrap();
        assert_eq!(suggest(&rust, None).as_deref(), Some("cargo test"));
        let flutter = temp("flutter");
        fs::write(flutter.join("pubspec.yaml"), "name: app\ndependencies:\n  flutter:\n    sdk: flutter\n").unwrap();
        assert_eq!(suggest(&flutter, None).as_deref(), Some("flutter test"));
        let empty = temp("empty");
        assert_eq!(suggest(&empty, None), None);
        for d in [node, rust, flutter, empty] {
            let _ = fs::remove_dir_all(d);
        }
    }
}
