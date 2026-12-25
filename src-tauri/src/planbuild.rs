//! N184 Plan in the cloud, build at home. The strong AI writes the plan; the free AI does the typing.
//!
//! - A task gets two choices: **Plan with** (usually a cloud AI) and **Build with** (usually a home AI).
//! - The planner writes steps. Each step names its files, the change and a check Omnex can run by
//!   itself: `exists: <file>`, `contains: <file> :: <text>` or `project` (the Code environment's check
//!   command, only when you approved it on this PC, N183). No AI judges a step.
//! - A plan that names a file the folder doesn't have (and doesn't mark it `new:`) goes back to the
//!   planner once. A plan that is still wrong stops before anything is built.
//! - The builder gets one step at a time with only that step's files. After two failed checks the
//!   step's files are put back and that one step goes to the planner's AI.
//! - Every call is counted: tokens, dollars, home or cloud. The card shows what was saved against the
//!   same run made entirely by the planner, in dollars and in cloud plan use (tokens).
//! - A local-only project (or the offline switch) never sends anything to the cloud, not even the plan:
//!   the run is refused before the first call.
//! - Real runs edit a new git worktree of the environment's folder, never the folder itself.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::pricing::{self, Price};
use crate::providers::Kind;
use crate::storage::{now_ms, Db};

/// Most steps a plan may have.
pub const MAX_STEPS: usize = 12;
/// Failed checks before a step goes to the planner's AI.
pub const BUILD_TRIES: u32 = 2;
/// Tries the planner's AI gets on a step the builder couldn't finish.
pub const RESCUE_TRIES: u32 = 1;
/// Times a wrong plan goes back to the planner.
pub const PLAN_FIXES: u32 = 1;
/// Longest file the builder is shown (characters).
pub const MAX_FILE_CHARS: usize = 40_000;
/// Most file names listed for the planner.
const MAX_LISTED: usize = 400;

// ------------------------------------------------------------------ types

/// One AI: who plans or builds.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Who {
    pub provider_id: String,
    pub model: String,
    pub kind: Kind,
    pub price: Option<Price>,
}

impl Who {
    pub fn key(&self) -> String {
        crate::router::key(&self.provider_id, &self.model)
    }
    pub fn cloud(&self) -> bool {
        self.kind == Kind::Cloud
    }
}

/// The check that proves one step.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Check {
    Exists { file: String },
    Contains { file: String, text: String },
    /// The Code environment's approved check command (N183).
    Project,
}

/// One step of a plan.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// Files that exist now.
    pub files: Vec<String>,
    /// Files the step makes (`new:` in the plan).
    pub new_files: Vec<String>,
    pub change: String,
    /// The check as the planner wrote it.
    pub check_text: String,
    /// None when Omnex can't run the check.
    pub check: Option<Check>,
}

impl Step {
    fn all_files(&self) -> Vec<String> {
        self.files.iter().chain(self.new_files.iter()).cloned().collect()
    }
}

/// What an AI answered, with what it cost when the provider said.
#[derive(Clone, Debug, Default)]
pub struct Answer {
    pub text: String,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
}

/// Asks an AI. Real runs use the gateway; tests use fakes.
pub trait Ai {
    fn ask(&mut self, who: &Who, system: &str, prompt: &str) -> Result<Answer, String>;
}

/// The folder a run edits. Real runs use a git worktree; tests use memory.
pub trait Workspace {
    fn files(&self) -> Vec<String>;
    fn read(&self, path: &str) -> Option<String>;
    fn write(&mut self, path: &str, text: &str) -> Result<(), String>;
    fn remove(&mut self, path: &str) -> Result<(), String>;
    /// True when the project check is set and approved.
    fn has_project_check(&self) -> bool;
    /// Runs the project check: (passed, last lines of output).
    fn run_project_check(&mut self) -> Result<(bool, String), String>;
}

/// What the project allows.
#[derive(Clone, Copy, Debug, Default)]
pub struct Policy {
    /// The project is set to offline only (local only).
    pub local_only: bool,
    /// The offline switch is on.
    pub offline: bool,
}

/// One AI call, for the savings line.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    /// plan | fix | build | rescue
    pub role: String,
    pub step: Option<usize>,
    pub provider_id: String,
    pub model: String,
    pub cloud: bool,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_usd: f64,
}

/// One try at a step.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    /// home (the builder) | planner
    pub by: String,
    pub provider_id: String,
    pub model: String,
    pub pass: bool,
    pub note: String,
    /// N185: the check ran (false when the AI didn't answer), so the result teaches the router.
    pub checked: bool,
}

/// A step and how it went.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StepRun {
    pub n: usize,
    pub step: Step,
    /// waiting | building | done | failed
    pub state: String,
    /// builder | planner (who finished it)
    pub done_by: String,
    pub attempts: Vec<Attempt>,
}

/// Saved money and cloud use against the same run made only by the planner.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Savings {
    pub spent_usd: f64,
    /// What the same calls would cost on the planner's AI (None: its price is unknown).
    pub all_planner_usd: Option<f64>,
    pub saved_usd: Option<f64>,
    pub cloud_tokens: u64,
    /// Tokens an all-planner run would send to the cloud (0 when the planner is a home AI).
    pub all_planner_cloud_tokens: u64,
    pub cloud_calls: usize,
    pub home_calls: usize,
    pub steps: usize,
    pub built_by_builder: usize,
    pub built_by_planner: usize,
}

/// A whole run.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub task: String,
    pub planner: Who,
    pub builder: Who,
    /// planning | building | done | failed | stopped | refused
    pub state: String,
    pub note: String,
    pub steps: Vec<StepRun>,
    pub calls: Vec<Call>,
    pub savings: Savings,
    pub folder: String,
    pub branch: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
}

// ------------------------------------------------------------------ rules (plain code)

/// Refuses a run that would send anything from a local-only project to the cloud.
pub fn policy_problem(p: &Policy, planner: &Who, builder: &Who) -> Option<String> {
    for (who, role) in [(planner, "plan"), (builder, "build")] {
        if !who.cloud() {
            continue;
        }
        if p.local_only {
            return Some(format!("This project is local only, so nothing can go to {} in the cloud, not even the plan. Choose a home AI to {role} with.", who.model));
        }
        if p.offline {
            return Some(format!("Offline mode is on, so nothing can go to {} in the cloud. Choose a home AI to {role} with.", who.model));
        }
    }
    None
}

/// A path inside the folder, with forward slashes. None for absolute paths, `..` and `.git`.
pub fn clean_path(p: &str) -> Option<String> {
    let s = p.trim().trim_matches('`').trim_matches('"').replace('\\', "/");
    let s = s.trim_start_matches("./").to_string();
    if s.is_empty() || s.starts_with('/') || s.chars().nth(1) == Some(':') {
        return None;
    }
    if s.split('/').any(|c| c == "..") || s == ".git" || s.starts_with(".git/") {
        return None;
    }
    Some(s)
}

/// Reads a check: `exists: <file>`, `contains: <file> :: <text>` or `project`.
pub fn parse_check(text: &str) -> Option<Check> {
    let t = text.trim();
    let lower = t.to_lowercase();
    if ["project", "project check", "tests", "run tests", "the project check"].contains(&lower.trim_end_matches('.')) {
        return Some(Check::Project);
    }
    if let Some(rest) = strip_prefix_ci(t, "exists:") {
        return clean_path(rest).map(|file| Check::Exists { file });
    }
    if let Some(rest) = strip_prefix_ci(t, "contains:") {
        let (file, needle) = rest.split_once("::")?;
        let needle = needle.trim();
        if needle.is_empty() {
            return None;
        }
        return clean_path(file).map(|file| Check::Contains { file, text: needle.to_string() });
    }
    None
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    if s.len() >= prefix.len() && s.is_char_boundary(prefix.len()) && s[..prefix.len()].eq_ignore_ascii_case(prefix) {
        Some(&s[prefix.len()..])
    } else {
        None
    }
}

/// The JSON inside an answer (a fenced block, or from the first `{`/`[` to the last `}`/`]`).
fn json_in(text: &str) -> Option<Value> {
    if let Ok(v) = serde_json::from_str::<Value>(text.trim()) {
        return Some(v);
    }
    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(a), Some(b)) = (text.find(open), text.rfind(close))
            && a < b
            && let Ok(v) = serde_json::from_str::<Value>(&text[a..=b])
        {
            return Some(v);
        }
    }
    None
}

/// Reads the planner's steps. Paths that leave the folder are reported as problems by `problems`.
pub fn parse_steps(text: &str) -> Result<Vec<(Step, Vec<String>)>, String> {
    let v = json_in(text).ok_or("The plan wasn't JSON with a \"steps\" list.")?;
    let list = v.get("steps").and_then(Value::as_array).or_else(|| v.as_array()).ok_or("The plan has no \"steps\" list.")?;
    Ok(list
        .iter()
        .map(|s| {
            let mut bad = Vec::new();
            let (mut files, mut new_files) = (Vec::new(), Vec::new());
            for f in s.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
                let (raw, is_new) = match strip_prefix_ci(f.trim(), "new:") {
                    Some(r) => (r, true),
                    None => (f, false),
                };
                match clean_path(raw) {
                    Some(p) if is_new => new_files.push(p),
                    Some(p) => files.push(p),
                    None => bad.push(f.trim().to_string()),
                }
            }
            files.dedup();
            new_files.dedup();
            let check_text = s.get("check").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let step = Step {
                files,
                new_files,
                change: s.get("change").and_then(Value::as_str).unwrap_or("").trim().to_string(),
                check: parse_check(&check_text),
                check_text,
            };
            (step, bad)
        })
        .collect())
}

/// What's wrong with a plan, one line each (empty = good).
pub fn problems(parsed: &[(Step, Vec<String>)], ws: &dyn Workspace) -> Vec<String> {
    let mut out = Vec::new();
    if parsed.is_empty() {
        out.push("The plan has no steps.".to_string());
    }
    if parsed.len() > MAX_STEPS {
        out.push(format!("The plan has {} steps; the most is {MAX_STEPS}.", parsed.len()));
    }
    let mut made: Vec<String> = Vec::new();
    for (i, (s, bad)) in parsed.iter().enumerate() {
        let n = i + 1;
        for b in bad {
            out.push(format!("Step {n} names {b}, which is outside the folder."));
        }
        if s.files.is_empty() && s.new_files.is_empty() {
            out.push(format!("Step {n} names no files."));
        }
        for f in &s.files {
            if ws.read(f).is_none() && !made.contains(f) {
                out.push(format!("Step {n} names {f}, which isn't in the folder. Mark new files with new:."));
            }
        }
        if s.change.is_empty() {
            out.push(format!("Step {n} doesn't say what to change."));
        }
        match &s.check {
            None => out.push(format!("Step {n} has no check Omnex can run. Use exists:, contains: or project.")),
            Some(Check::Project) if !ws.has_project_check() => out.push(format!("Step {n} uses the project check, which isn't set or approved yet. Use exists: or contains:.")),
            Some(Check::Exists { file }) | Some(Check::Contains { file, .. }) if !s.all_files().contains(file) && ws.read(file).is_none() && !made.contains(file) => {
                out.push(format!("Step {n} checks {file}, which the step doesn't make or change."))
            }
            _ => {}
        }
        made.extend(s.new_files.iter().cloned());
    }
    out
}

/// File changes in a builder answer: `=== FILE: path ===` … `=== END ===`.
pub fn parse_edits(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut cur: Option<(String, Vec<&str>)> = None;
    for line in text.lines() {
        let t = line.trim();
        if let Some(path) = t.strip_prefix("=== FILE:").and_then(|r| r.strip_suffix("===")) {
            if let Some((p, body)) = cur.take() {
                out.push((p, unfence(&body)));
            }
            cur = Some((path.trim().to_string(), Vec::new()));
        } else if t == "=== END ===" {
            if let Some((p, body)) = cur.take() {
                out.push((p, unfence(&body)));
            }
        } else if let Some((_, body)) = cur.as_mut() {
            body.push(line);
        }
    }
    if let Some((p, body)) = cur.take() {
        out.push((p, unfence(&body)));
    }
    out
}

/// Removes one code fence around a whole file (small models add them).
fn unfence(lines: &[&str]) -> String {
    let mut l: Vec<&str> = lines.to_vec();
    while l.first().is_some_and(|x| x.trim().is_empty()) {
        l.remove(0);
    }
    while l.last().is_some_and(|x| x.trim().is_empty()) {
        l.pop();
    }
    if l.len() >= 2 && l[0].trim_start().starts_with("```") && l[l.len() - 1].trim() == "```" {
        l = l[1..l.len() - 1].to_vec();
    }
    let mut s = l.join("\n");
    s.push('\n');
    s
}

/// The savings line's numbers.
pub fn savings(calls: &[Call], planner: &Who, steps: &[StepRun]) -> Savings {
    let tokens = |c: &Call| c.input_tokens + c.output_tokens;
    let spent: f64 = calls.iter().map(|c| c.cost_usd).sum();
    let all_planner = planner.price.map(|p| calls.iter().map(|c| pricing::cost(p, c.input_tokens, c.output_tokens)).sum::<f64>());
    Savings {
        spent_usd: spent,
        all_planner_usd: all_planner,
        saved_usd: all_planner.map(|a| (a - spent).max(0.0)),
        cloud_tokens: calls.iter().filter(|c| c.cloud).map(tokens).sum(),
        all_planner_cloud_tokens: if planner.cloud() { calls.iter().map(tokens).sum() } else { 0 },
        cloud_calls: calls.iter().filter(|c| c.cloud).count(),
        home_calls: calls.iter().filter(|c| !c.cloud).count(),
        steps: steps.len(),
        built_by_builder: steps.iter().filter(|s| s.state == "done" && s.done_by == "builder").count(),
        built_by_planner: steps.iter().filter(|s| s.state == "done" && s.done_by == "planner").count(),
    }
}

// ------------------------------------------------------------------ prompts

const PLAN_SYSTEM: &str = "You plan code changes for a smaller AI that edits files. Answer with JSON only.";
const BUILD_SYSTEM: &str = "You edit files. Make exactly the change asked for, nothing else. Answer only with the files in the format given.";

fn plan_prompt(task: &str, files: &[String], project_check: bool) -> String {
    let listed: Vec<&str> = files.iter().take(MAX_LISTED).map(String::as_str).collect();
    let more = if files.len() > MAX_LISTED { format!("\n… and {} more", files.len() - MAX_LISTED) } else { String::new() };
    format!(
        "Task:\n{task}\n\nFiles in the folder:\n{}{more}\n\n\
         Split the task into small steps (at most {MAX_STEPS}). A smaller AI does each step alone and sees only that step's files.\n\
         Answer with JSON only: {{\"steps\":[{{\"files\":[\"path\", \"new:path/of/new/file\"],\"change\":\"what to change, exactly\",\"check\":\"...\"}}]}}\n\
         Rules:\n- files: only paths from the list above, or new files marked new:.\n- change: one clear change a beginner can make.\n\
         - check: one of exists: <file> | contains: <file> :: <exact text the file must contain>{}.",
        listed.join("\n"),
        if project_check { " | project (runs the project's tests)" } else { "" }
    )
}

fn fix_prompt(task: &str, files: &[String], project_check: bool, old: &str, problems: &[String]) -> String {
    format!(
        "{}\n\nYour last plan had these problems:\n- {}\n\nYour last plan:\n{}\n\nWrite the whole plan again without these problems.",
        plan_prompt(task, files, project_check),
        problems.join("\n- "),
        old.chars().take(8_000).collect::<String>()
    )
}

fn build_prompt(task: &str, n: usize, total: usize, step: &Step, contents: &[(String, Option<String>)], failure: Option<&str>) -> String {
    let mut s = format!("Overall task (for context only): {task}\n\nStep {n} of {total}. Change to make:\n{}\n\nIt must pass this check: {}\n\n", step.change, step.check_text);
    for (path, text) in contents {
        match text {
            Some(t) => {
                let shown: String = t.chars().take(MAX_FILE_CHARS).collect();
                s.push_str(&format!("=== FILE: {path} ===\n{shown}\n=== END ===\n\n"));
            }
            None => s.push_str(&format!("{path} is a new file.\n\n")),
        }
    }
    if let Some(f) = failure {
        s.push_str(&format!("Your last try failed the check:\n{}\n\n", f.chars().take(3_000).collect::<String>()));
    }
    s.push_str("Answer with the complete new text of every file you change, each as:\n=== FILE: path ===\n<whole file>\n=== END ===\nOnly these files may change: ");
    s.push_str(&step.all_files().join(", "));
    s
}

// ------------------------------------------------------------------ the run

fn ask_counted(ai: &mut dyn Ai, who: &Who, system: &str, prompt: &str, role: &str, step: Option<usize>, calls: &mut Vec<Call>) -> Result<String, String> {
    let r = ai.ask(who, system, prompt);
    let (text, ok) = match &r {
        Ok(a) => (a.text.clone(), true),
        Err(_) => (String::new(), false),
    };
    let a = r.as_ref().ok();
    let input = a.and_then(|a| a.input_tokens).unwrap_or_else(|| pricing::estimate_tokens(&format!("{system}\n{prompt}")));
    let output = a.and_then(|a| a.output_tokens).unwrap_or_else(|| pricing::estimate_tokens(&text));
    let cost = if who.cloud() { a.and_then(|a| a.cost_usd).or(who.price.map(|p| pricing::cost(p, input, output))).unwrap_or(0.0) } else { 0.0 };
    // A refused call (policy) cost nothing; a provider failure still counts the prompt.
    calls.push(Call { role: role.into(), step, provider_id: who.provider_id.clone(), model: who.model.clone(), cloud: who.cloud(), input_tokens: input, output_tokens: if ok { output } else { 0 }, cost_usd: if ok { cost } else { 0.0 } });
    r.map(|a| a.text)
}

fn check_step(step: &Step, ws: &mut dyn Workspace) -> (bool, String) {
    match &step.check {
        Some(Check::Exists { file }) => {
            if ws.read(file).is_some() { (true, format!("{file} exists.")) } else { (false, format!("{file} doesn't exist.")) }
        }
        Some(Check::Contains { file, text }) => match ws.read(file) {
            Some(t) if t.contains(text.as_str()) => (true, format!("{file} contains the text.")),
            Some(_) => (false, format!("{file} doesn't contain: {text}")),
            None => (false, format!("{file} doesn't exist.")),
        },
        Some(Check::Project) => match ws.run_project_check() {
            Ok((ok, out)) => (ok, if ok { "The project check passed.".into() } else { format!("The project check failed:\n{out}") }),
            Err(e) => (false, format!("The project check couldn't run: {e}")),
        },
        None => (false, "No check Omnex can run.".into()),
    }
}

/// The step's check, then the earlier steps' file checks again: a step that undoes an earlier one fails.
fn check_with_earlier(earlier: &[Step], step: &Step, ws: &mut dyn Workspace) -> (bool, String) {
    let (ok, note) = check_step(step, ws);
    if !ok {
        return (ok, note);
    }
    for (k, e) in earlier.iter().enumerate() {
        if matches!(e.check, Some(Check::Project)) {
            continue; // the same command; it runs when a step asks for it
        }
        let (ok, why) = check_step(e, ws);
        if !ok {
            return (false, format!("This change undid step {}: {why}", k + 1));
        }
    }
    (true, note)
}

fn restore(ws: &mut dyn Workspace, snap: &[(String, Option<String>)]) {
    for (p, before) in snap {
        let _ = match before {
            Some(t) => ws.write(p, t),
            None => ws.remove(p),
        };
    }
}

/// Runs a whole task: plan, then build each step (home first, the planner after two failed checks).
#[allow(clippy::too_many_arguments)]
pub fn run(id: &str, task: &str, planner: &Who, builder: &Who, policy: &Policy, ai: &mut dyn Ai, ws: &mut dyn Workspace, stop: &AtomicBool, on: &mut dyn FnMut(&Run)) -> Run {
    let mut r = Run {
        id: id.into(),
        task: task.into(),
        planner: planner.clone(),
        builder: builder.clone(),
        state: "planning".into(),
        note: String::new(),
        steps: vec![],
        calls: vec![],
        savings: Savings::default(),
        folder: String::new(),
        branch: String::new(),
        started_at: now_ms(),
        ended_at: None,
    };
    let finish = |r: &mut Run, state: &str, note: String, on: &mut dyn FnMut(&Run)| {
        r.state = state.into();
        r.note = note;
        r.ended_at = Some(now_ms());
        r.savings = savings(&r.calls, &r.planner, &r.steps);
        on(r);
    };
    if task.trim().is_empty() {
        finish(&mut r, "refused", "Write the task first.".into(), on);
        return r;
    }
    if let Some(p) = policy_problem(policy, planner, builder) {
        finish(&mut r, "refused", p, on);
        return r;
    }
    on(&r);

    // 1. The plan (one fix allowed).
    let files = ws.files();
    let project_check = ws.has_project_check();
    let mut prompt = plan_prompt(task, &files, project_check);
    let mut steps: Vec<Step> = Vec::new();
    for round in 0..=PLAN_FIXES {
        if stop.load(Ordering::SeqCst) {
            finish(&mut r, "stopped", "Stopped before the plan was ready.".into(), on);
            return r;
        }
        let role = if round == 0 { "plan" } else { "fix" };
        let text = match ask_counted(ai, planner, PLAN_SYSTEM, &prompt, role, None, &mut r.calls) {
            Ok(t) => t,
            Err(e) => {
                finish(&mut r, "failed", format!("The planner ({}) didn't answer: {e}", planner.model), on);
                return r;
            }
        };
        let probs = match parse_steps(&text) {
            Ok(parsed) => {
                let p = problems(&parsed, ws);
                if p.is_empty() {
                    steps = parsed.into_iter().map(|(s, _)| s).collect();
                    break;
                }
                p
            }
            Err(e) => vec![e],
        };
        if round == PLAN_FIXES {
            finish(&mut r, "failed", format!("The plan was still wrong after {} fix: {}", PLAN_FIXES, probs.join(" ")), on);
            return r;
        }
        prompt = fix_prompt(task, &files, project_check, &text, &probs);
    }
    r.steps = steps.iter().enumerate().map(|(i, s)| StepRun { n: i + 1, step: s.clone(), state: "waiting".into(), done_by: String::new(), attempts: vec![] }).collect();
    r.state = "building".into();
    on(&r);

    // 2. The steps.
    let total = steps.len();
    for (i, step) in steps.iter().enumerate() {
        let n = i + 1;
        let allowed = step.all_files();
        let snap: Vec<(String, Option<String>)> = allowed.iter().map(|p| (p.clone(), ws.read(p))).collect();
        r.steps[i].state = "building".into();
        on(&r);
        let mut failure: Option<String> = None;
        let mut passed = false;
        let tries: Vec<(&Who, &str, &str)> = (0..BUILD_TRIES).map(|_| (builder, "builder", "build")).chain((0..RESCUE_TRIES).map(|_| (planner, "planner", "rescue"))).collect();
        for (k, (who, by, role)) in tries.into_iter().enumerate() {
            if stop.load(Ordering::SeqCst) {
                restore(ws, &snap);
                r.steps[i].state = "waiting".into();
                finish(&mut r, "stopped", format!("Stopped at step {n} of {total}."), on);
                return r;
            }
            if k > 0 {
                restore(ws, &snap);
            }
            let contents: Vec<(String, Option<String>)> = allowed.iter().map(|p| (p.clone(), ws.read(p))).collect();
            let prompt = build_prompt(task, n, total, step, &contents, failure.as_deref());
            let mut checked = true;
            let (pass, note) = match ask_counted(ai, who, BUILD_SYSTEM, &prompt, role, Some(n), &mut r.calls) {
                Err(e) => {
                    checked = false;
                    (false, format!("{} didn't answer: {e}", who.model))
                }
                Ok(text) => {
                    let edits = parse_edits(&text);
                    let mut skipped = Vec::new();
                    let mut wrote = 0;
                    for (p, body) in &edits {
                        match clean_path(p).filter(|c| allowed.contains(c)) {
                            Some(c) => {
                                if ws.write(&c, body).is_ok() {
                                    wrote += 1;
                                }
                            }
                            None => skipped.push(p.clone()),
                        }
                    }
                    if wrote == 0 {
                        (false, if skipped.is_empty() { "The answer had no file changes.".into() } else { format!("The answer changed only files outside this step: {}", skipped.join(", ")) })
                    } else {
                        let (ok, mut note) = check_with_earlier(&steps[..i], step, ws);
                        if !skipped.is_empty() {
                            note.push_str(&format!(" Ignored files outside this step: {}.", skipped.join(", ")));
                        }
                        (ok, note)
                    }
                }
            };
            r.steps[i].attempts.push(Attempt { by: by.into(), provider_id: who.provider_id.clone(), model: who.model.clone(), pass, note: note.clone(), checked });
            if pass {
                r.steps[i].state = "done".into();
                r.steps[i].done_by = by.into();
                passed = true;
                break;
            }
            failure = Some(note);
            r.savings = savings(&r.calls, &r.planner, &r.steps);
            on(&r);
        }
        if !passed {
            restore(ws, &snap);
            r.steps[i].state = "failed".into();
            let last = failure.unwrap_or_default();
            finish(&mut r, "failed", format!("Step {n} still failed after {BUILD_TRIES} tries at home and {RESCUE_TRIES} by the planner, so its files were put back. Last check: {last}"), on);
            return r;
        }
        r.savings = savings(&r.calls, &r.planner, &r.steps);
        on(&r);
    }
    let s = savings(&r.calls, &r.planner, &r.steps);
    let note = format!("Finished: {} of {} steps built at home.", s.built_by_builder, s.steps);
    finish(&mut r, "done", note, on);
    r
}

// ------------------------------------------------------------------ real runs

/// A folder on disk (a git worktree). Paths are checked by `clean_path` before they get here.
pub struct DirWs {
    pub root: PathBuf,
    /// The approved project check: (command, environment variables).
    pub check: Option<(String, Vec<(String, String)>)>,
    pub cancel: Arc<AtomicBool>,
}

impl DirWs {
    fn path(&self, p: &str) -> Option<PathBuf> {
        clean_path(p).map(|c| self.root.join(c))
    }
}

impl Workspace for DirWs {
    fn files(&self) -> Vec<String> {
        crate::code::git::git(&self.root, &["ls-files", "--cached", "--others", "--exclude-standard"])
            .map(|s| s.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect())
            .unwrap_or_default()
    }
    fn read(&self, p: &str) -> Option<String> {
        let path = self.path(p)?;
        if !path.is_file() {
            return None;
        }
        std::fs::read_to_string(path).ok()
    }
    fn write(&mut self, p: &str, text: &str) -> Result<(), String> {
        let path = self.path(p).ok_or("bad path")?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(path, text).map_err(|e| e.to_string())
    }
    fn remove(&mut self, p: &str) -> Result<(), String> {
        let path = self.path(p).ok_or("bad path")?;
        if path.is_file() {
            std::fs::remove_file(path).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    fn has_project_check(&self) -> bool {
        self.check.is_some()
    }
    fn run_project_check(&mut self) -> Result<(bool, String), String> {
        let (cmd, vars) = self.check.clone().ok_or("No approved project check.")?;
        let r = crate::code::proof::run_check(&self.root, &cmd, &vars, crate::code::proof::TIMEOUT, &self.cancel).map_err(|e| e.to_string())?;
        let tail: Vec<String> = r.tail.iter().rev().take(20).rev().cloned().collect();
        Ok((r.exit == Some(0) && !r.timed_out && !r.cancelled, tail.join("\n")))
    }
}

/// Asks through the gateway, with the same rules as chat (offline, budget, privacy, keys).
struct GatewayAi {
    app: AppHandle,
}

impl Ai for GatewayAi {
    fn ask(&mut self, who: &Who, system: &str, prompt: &str) -> Result<Answer, String> {
        let r = tauri::async_runtime::block_on(crate::gateway::one_shot_detailed(&self.app, "", &who.provider_id, &who.model, Some(system), prompt, false)).map_err(|e| e.message())?;
        Ok(Answer { text: r.text, input_tokens: r.usage.input_tokens, output_tokens: r.usage.output_tokens, cost_usd: r.cost_usd })
    }
}

struct Live {
    runs: Vec<Run>,
    stops: HashMap<String, Arc<AtomicBool>>,
}

fn live() -> &'static Mutex<Live> {
    static L: OnceLock<Mutex<Live>> = OnceLock::new();
    L.get_or_init(|| Mutex::new(Live { runs: vec![], stops: HashMap::new() }))
}

fn lock() -> std::sync::MutexGuard<'static, Live> {
    live().lock().unwrap_or_else(|e| e.into_inner())
}

fn publish(r: &Run) {
    let mut g = lock();
    match g.runs.iter_mut().find(|x| x.id == r.id) {
        Some(x) => *x = r.clone(),
        None => g.runs.insert(0, r.clone()),
    }
    g.runs.truncate(20);
}

/// Who an AI key is, using the configured endpoint and price list.
pub fn who(db: &Db, key: &str) -> AppResult<Who> {
    let (p, m) = crate::router::split_key(key).ok_or_else(|| AppError::Invalid("Choose a model to plan with and one to build with.".into()))?;
    let kind = crate::router::kind_of(db, key).ok_or_else(|| AppError::Invalid(format!("Unknown AI: {key}")))?;
    Ok(Who { provider_id: p.into(), model: m.into(), kind, price: pricing::price(db, p, m, kind) })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartIn {
    pub task: String,
    pub env_id: String,
    pub project_id: String,
    /// "provider::model"
    pub plan_with: String,
    pub build_with: String,
}

#[tauri::command]
pub fn planbuild_start(app: AppHandle, input: StartIn) -> AppResult<Run> {
    let db = app.state::<Db>();
    let planner = who(&db, &input.plan_with)?;
    let builder = who(&db, &input.build_with)?;
    let local_only = db.project(&input.project_id).map(|p| p.offline_only).unwrap_or(true);
    let policy = Policy { local_only, offline: crate::gateway::offline(&db) };
    // Refused before a worktree is made or any AI is asked.
    if let Some(p) = policy_problem(&policy, &planner, &builder) {
        return Err(AppError::Invalid(p));
    }
    if input.task.trim().is_empty() {
        return Err(AppError::Invalid("Write the task first.".into()));
    }
    let env = crate::code::code()?.env(&input.env_id)?;
    let folder = env.folders.first().cloned().ok_or_else(|| AppError::Invalid("This environment has no folder.".into()))?;
    if crate::code::git::repo_root(Path::new(&folder)).is_none() {
        return Err(AppError::Invalid("Plan and build needs a git folder: it works in a new worktree, never in your folder.".into()));
    }
    let title: String = format!("plan-build {}", input.task.chars().take(40).collect::<String>());
    let wt = crate::code::git::worktree_add(Path::new(&folder), &title)?;
    let check = match (&env.check_cmd, &env.check_ok) {
        (Some(c), Some(ok)) if c == ok => Some((c.clone(), env.vars.iter().map(|v| (v.key.clone(), v.value.clone())).collect())),
        _ => None,
    };
    let id = crate::storage::new_id();
    let stop = Arc::new(AtomicBool::new(false));
    lock().stops.insert(id.clone(), stop.clone());
    let mut first = run_stub(&id, &input.task, &planner, &builder);
    first.folder = wt.path.clone();
    first.branch = wt.branch.clone();
    publish(&first);
    let _ = db.audit("planbuild.start", &format!("plan {} · build {} · {}", planner.key(), builder.key(), wt.branch));
    let (task, folder_s, branch) = (input.task.clone(), wt.path.clone(), wt.branch.clone());
    let app2 = app.clone();
    let id2 = id.clone();
    std::thread::Builder::new()
        .name("omnex-planbuild".into())
        .spawn(move || {
            let mut ws = DirWs { root: PathBuf::from(&folder_s), check, cancel: stop.clone() };
            let mut ai = GatewayAi { app: app2.clone() };
            let mut on = |r: &Run| {
                let mut x = r.clone();
                x.folder = folder_s.clone();
                x.branch = branch.clone();
                publish(&x);
            };
            let r = run(&id2, &task, &planner, &builder, &policy, &mut ai, &mut ws, &stop, &mut on);
            lock().stops.remove(&id2);
            let db = app2.state::<Db>();
            record_results(&db, &r);
            let _ = db.audit("planbuild.end", &format!("{}: {}", r.state, r.note));
        })
        .map_err(AppError::Io)?;
    Ok(first)
}

/// N185: every checked try teaches the router (job type "code").
pub fn record_results(db: &Db, r: &Run) {
    for a in r.steps.iter().flat_map(|s| s.attempts.iter()).filter(|a| a.checked) {
        crate::route_learn::record(db, &a.provider_id, &a.model, "code", "planbuild", a.pass);
    }
}

fn run_stub(id: &str, task: &str, planner: &Who, builder: &Who) -> Run {
    Run {
        id: id.into(),
        task: task.into(),
        planner: planner.clone(),
        builder: builder.clone(),
        state: "planning".into(),
        note: String::new(),
        steps: vec![],
        calls: vec![],
        savings: Savings::default(),
        folder: String::new(),
        branch: String::new(),
        started_at: now_ms(),
        ended_at: None,
    }
}

#[tauri::command]
pub fn planbuild_list() -> Vec<Run> {
    lock().runs.clone()
}

#[tauri::command]
pub fn planbuild_stop(id: String) -> bool {
    match lock().stops.get(&id) {
        Some(f) => {
            f.store(true, Ordering::SeqCst);
            true
        }
        None => false,
    }
}

// ------------------------------------------------------------------ tests

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{BTreeMap, VecDeque};

    fn home() -> Who {
        Who { provider_id: "lmstudio".into(), model: "qwen3.5-4b".into(), kind: Kind::Local, price: Some(Price { input_per_m: 0.0, output_per_m: 0.0 }) }
    }
    fn cloud() -> Who {
        Who { provider_id: "anthropic".into(), model: "claude-opus-5-5".into(), kind: Kind::Cloud, price: Some(Price { input_per_m: 5.0, output_per_m: 25.0 }) }
    }

    /// A folder in memory. `check` decides the project check.
    #[derive(Default)]
    struct MemWs {
        files: BTreeMap<String, String>,
        project_check: Option<bool>,
    }
    impl MemWs {
        fn with(files: &[(&str, &str)]) -> MemWs {
            MemWs { files: files.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(), project_check: None }
        }
    }
    impl Workspace for MemWs {
        fn files(&self) -> Vec<String> {
            self.files.keys().cloned().collect()
        }
        fn read(&self, p: &str) -> Option<String> {
            self.files.get(p).cloned()
        }
        fn write(&mut self, p: &str, t: &str) -> Result<(), String> {
            self.files.insert(p.into(), t.into());
            Ok(())
        }
        fn remove(&mut self, p: &str) -> Result<(), String> {
            self.files.remove(p);
            Ok(())
        }
        fn has_project_check(&self) -> bool {
            self.project_check.is_some()
        }
        fn run_project_check(&mut self) -> Result<(bool, String), String> {
            self.project_check.map(|ok| (ok, "1 failed".to_string())).ok_or_else(|| "none".into())
        }
    }

    /// A fake AI: the planner answers from a queue of plans; the builder and the planner's rescue
    /// answer with a function of the prompt. Every call is logged as (model, role).
    type BuildFn = Box<dyn FnMut(&Who, &str) -> String>;
    struct Fake {
        plans: VecDeque<String>,
        build: BuildFn,
        log: Vec<(String, String)>,
    }
    impl Ai for Fake {
        fn ask(&mut self, who: &Who, system: &str, prompt: &str) -> Result<Answer, String> {
            let role = if system == PLAN_SYSTEM { "plan" } else { "build" };
            self.log.push((who.model.clone(), role.into()));
            let text = if role == "plan" { self.plans.pop_front().ok_or("no plan")? } else { (self.build)(who, prompt) };
            Ok(Answer { text, input_tokens: Some(1_000), output_tokens: Some(500), cost_usd: None })
        }
    }

    fn step_json(files: &[&str], change: &str, check: &str) -> Value {
        serde_json::json!({"files": files, "change": change, "check": check})
    }

    fn plan(steps: Vec<Value>) -> String {
        format!("Here is the plan:\n```json\n{}\n```", serde_json::json!({ "steps": steps }))
    }

    /// The step number in a build prompt.
    fn step_no(prompt: &str) -> usize {
        let i = prompt.find("Step ").unwrap() + 5;
        prompt[i..].split_whitespace().next().unwrap().parse().unwrap()
    }

    fn edit(path: &str, body: &str) -> String {
        format!("=== FILE: {path} ===\n{body}\n=== END ===")
    }

    fn five_step_plan() -> String {
        plan((1..=5).map(|i| step_json(&[&format!("new:src/f{i}.rs")], &format!("Add fn f{i}"), &format!("contains: src/f{i}.rs :: fn f{i}"))).collect())
    }

    fn go(f: &mut Fake, ws: &mut MemWs, p: &Policy, planner: &Who, builder: &Who) -> Run {
        let stop = AtomicBool::new(false);
        run("t", "Add five functions", planner, builder, p, f, ws, &stop, &mut |_| {})
    }

    #[test]
    fn five_step_task_finishes_with_most_steps_built_at_home() {
        // The builder gets steps 1, 2, 4 and 5 right; step 3 fails twice at home and goes to the planner.
        let mut f = Fake {
            plans: VecDeque::from([five_step_plan()]),
            build: Box::new(|who, prompt| {
                let n = step_no(prompt);
                if n == 3 && who.kind == Kind::Local { edit("src/f3.rs", "// not yet") } else { edit(&format!("src/f{n}.rs"), &format!("pub fn f{n}() {{}}")) }
            }),
            log: vec![],
        };
        let mut ws = MemWs::default();
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "done", "{}", r.note);
        assert_eq!(r.savings.steps, 5);
        assert_eq!(r.savings.built_by_builder, 4, "most steps built at home");
        assert_eq!(r.savings.built_by_planner, 1);
        assert!(r.note.contains("4 of 5 steps built at home"));
        for i in 1..=5 {
            assert!(ws.files[&format!("src/f{i}.rs")].contains(&format!("fn f{i}")));
        }
        // Calls: 1 plan + 4 home builds + 2 failed home tries + 1 rescue on the planner.
        assert_eq!(r.calls.len(), 8);
        assert_eq!((r.savings.cloud_calls, r.savings.home_calls), (2, 6));
        // Savings: every home call would have cost the planner's price.
        let per_call = pricing::cost(cloud().price.unwrap(), 1_000, 500);
        assert!((r.savings.spent_usd - 2.0 * per_call).abs() < 1e-9);
        assert!((r.savings.saved_usd.unwrap() - 6.0 * per_call).abs() < 1e-9);
        assert_eq!(r.savings.all_planner_cloud_tokens, 8 * 1_500);
        assert_eq!(r.savings.cloud_tokens, 2 * 1_500);
    }

    #[test]
    fn a_step_that_fails_twice_goes_to_the_planner_with_its_files_put_back() {
        let mut f = Fake {
            plans: VecDeque::from([plan(vec![step_json(&["src/lib.rs"], "Add fn two", "contains: src/lib.rs :: fn two")])]),
            build: Box::new(|who, prompt| {
                // The rescue must see the original file, not the builder's broken try.
                if who.kind == Kind::Cloud {
                    assert!(prompt.contains("fn one() {}") && !prompt.contains("BROKEN"), "{prompt}");
                    assert!(prompt.contains("Your last try failed the check"));
                    edit("src/lib.rs", "fn one() {}\nfn two() {}")
                } else {
                    edit("src/lib.rs", "BROKEN")
                }
            }),
            log: vec![],
        };
        let mut ws = MemWs::with(&[("src/lib.rs", "fn one() {}")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "done");
        let s = &r.steps[0];
        assert_eq!(s.done_by, "planner");
        assert_eq!(s.attempts.iter().map(|a| (a.by.as_str(), a.pass)).collect::<Vec<_>>(), [("builder", false), ("builder", false), ("planner", true)]);
        assert_eq!(f.log.iter().filter(|(_, r)| r == "build").count(), 3);
        // N185: the three checked tries teach the router.
        let db = Db::open_in_memory().unwrap();
        record_results(&db, &r);
        let st = crate::route_learn::stats(&db.route_evidence().unwrap());
        let home_code = &st[&("lmstudio::qwen3.5-4b".to_string(), "code".to_string())];
        assert_eq!((home_code.checks, home_code.failing), (2, true));
        assert_eq!(st[&("anthropic::claude-opus-5-5".to_string(), "code".to_string())].passes, 1.0);
    }

    #[test]
    fn a_step_that_fails_everywhere_stops_the_run_and_puts_files_back() {
        let mut f = Fake {
            plans: VecDeque::from([plan(vec![
                step_json(&["src/lib.rs"], "Add fn two", "contains: src/lib.rs :: fn two"),
                step_json(&["src/lib.rs"], "Add fn three", "contains: src/lib.rs :: fn three"),
            ])]),
            build: Box::new(|_, _| edit("src/lib.rs", "BROKEN")),
            log: vec![],
        };
        let mut ws = MemWs::with(&[("src/lib.rs", "fn one() {}")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "failed");
        assert_eq!(r.steps[0].state, "failed");
        assert_eq!(r.steps[1].state, "waiting", "later steps never start");
        assert_eq!(ws.files["src/lib.rs"], "fn one() {}", "the failed step's files are put back");
        assert!(r.note.contains("Step 1 still failed"));
    }

    #[test]
    fn a_plan_with_a_missing_file_goes_back_to_the_planner_once() {
        let bad = plan(vec![step_json(&["src/missing.rs"], "Fix it", "contains: src/missing.rs :: ok")]);
        let good = plan(vec![step_json(&["src/lib.rs"], "Fix it", "contains: src/lib.rs :: ok")]);
        let mut f = Fake { plans: VecDeque::from([bad.clone(), good]), build: Box::new(|_, _| edit("src/lib.rs", "ok")), log: vec![] };
        let mut ws = MemWs::with(&[("src/lib.rs", "old")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "done", "{}", r.note);
        assert_eq!(r.calls.iter().map(|c| c.role.as_str()).collect::<Vec<_>>(), ["plan", "fix", "build"]);

        // Still wrong after the fix: nothing is built and no file changes.
        let mut f = Fake { plans: VecDeque::from([bad.clone(), bad]), build: Box::new(|_, _| panic!("must not build")), log: vec![] };
        let mut ws = MemWs::with(&[("src/lib.rs", "old")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "failed");
        assert!(r.note.contains("src/missing.rs, which isn't in the folder"), "{}", r.note);
        assert!(r.steps.is_empty());
        assert_eq!(ws.files["src/lib.rs"], "old");
    }

    #[test]
    fn plan_problems_are_found_by_plain_code() {
        let ws = MemWs::with(&[("a.rs", "x")]);
        let parsed = parse_steps(&plan(vec![
            step_json(&["../secret.txt"], "x", "exists: a.rs"),
            step_json(&[], "x", "exists: a.rs"),
            step_json(&["a.rs"], "", "exists: a.rs"),
            step_json(&["a.rs"], "x", "looks good"),
            step_json(&["a.rs"], "x", "project"),
            step_json(&["new:b.rs"], "x", "contains: b.rs :: y"),
            step_json(&["b.rs"], "use b", "contains: zzz.rs :: y"),
        ]))
        .unwrap();
        let p = problems(&parsed, &ws).join("\n");
        assert!(p.contains("Step 1 names ../secret.txt, which is outside the folder"));
        assert!(p.contains("Step 2 names no files"));
        assert!(p.contains("Step 3 doesn't say what to change"));
        assert!(p.contains("Step 4 has no check"));
        assert!(p.contains("Step 5 uses the project check, which isn't set or approved"));
        assert!(!p.contains("Step 6"), "a new file is fine");
        assert!(!p.contains("Step 7 names b.rs"), "a file made by an earlier step counts");
        assert!(p.contains("Step 7 checks zzz.rs"));
        assert!(parse_steps("no json here").is_err());
        assert_eq!(clean_path("C:\\x\\y"), None);
        assert_eq!(clean_path(".git/config"), None);
        assert_eq!(clean_path("./src\\a.rs").as_deref(), Some("src/a.rs"));
        assert_eq!(parse_check("contains: a.rs :: fn x"), Some(Check::Contains { file: "a.rs".into(), text: "fn x".into() }));
        assert_eq!(parse_check("Exists: a.rs"), Some(Check::Exists { file: "a.rs".into() }));
        assert_eq!(parse_check("project"), Some(Check::Project));
        assert_eq!(parse_check("contains: a.rs ::  "), None);
    }

    #[test]
    fn a_local_only_project_never_goes_to_the_cloud_even_for_the_plan() {
        let mut f = Fake { plans: VecDeque::from([five_step_plan()]), build: Box::new(|_, _| panic!("must not build")), log: vec![] };
        let mut ws = MemWs::default();
        let lo = Policy { local_only: true, offline: false };
        let r = go(&mut f, &mut ws, &lo, &cloud(), &home());
        assert_eq!(r.state, "refused");
        assert!(r.note.contains("local only") && r.note.contains("not even the plan"), "{}", r.note);
        assert!(f.log.is_empty(), "no AI was asked");
        assert!(r.calls.is_empty());
        // A cloud builder is refused too, and so is the offline switch.
        assert!(policy_problem(&lo, &home(), &cloud()).is_some());
        assert!(policy_problem(&Policy { local_only: false, offline: true }, &cloud(), &home()).is_some());
        // Home for both is fine: the rescue goes to the (home) planner, never the cloud.
        let mut f = Fake {
            plans: VecDeque::from([plan(vec![step_json(&["new:a.rs"], "x", "exists: a.rs")])]),
            build: Box::new(|who, _| {
                assert_ne!(who.kind, Kind::Cloud);
                edit("a.rs", "x")
            }),
            log: vec![],
        };
        let big_home = Who { model: "qwen-32b".into(), ..home() };
        let r = go(&mut f, &mut MemWs::default(), &lo, &big_home, &home());
        assert_eq!(r.state, "done");
        assert_eq!(r.savings.cloud_calls, 0);
        assert_eq!(r.savings.all_planner_cloud_tokens, 0);
    }

    #[test]
    fn the_builder_sees_only_its_steps_files_and_cannot_write_others() {
        let mut f = Fake {
            plans: VecDeque::from([plan(vec![step_json(&["a.rs"], "Add y", "contains: a.rs :: y")])]),
            build: Box::new(|_, prompt| {
                assert!(prompt.contains("=== FILE: a.rs ==="));
                assert!(!prompt.contains("SECRET"), "other files are not sent");
                format!("{}\n{}", edit("a.rs", "```rust\ny\n```"), edit("b.rs", "hacked"))
            }),
            log: vec![],
        };
        let mut ws = MemWs::with(&[("a.rs", "x"), ("b.rs", "SECRET")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "done");
        assert_eq!(ws.files["a.rs"], "y\n", "the code fence is removed");
        assert_eq!(ws.files["b.rs"], "SECRET");
        assert!(r.steps[0].attempts[0].note.contains("Ignored files outside this step: b.rs"));
    }

    #[test]
    fn a_step_that_undoes_an_earlier_step_fails_its_check() {
        let mut f = Fake {
            plans: VecDeque::from([plan(vec![
                step_json(&["calc.js"], "Add add", "contains: calc.js :: function add"),
                step_json(&["calc.js"], "Add sub", "contains: calc.js :: function sub"),
            ])]),
            build: Box::new(|_, prompt| {
                let n = step_no(prompt);
                if n == 1 {
                    edit("calc.js", "function add() {}")
                } else if prompt.contains("This change undid step 1") {
                    edit("calc.js", "function add() {}\nfunction sub() {}")
                } else {
                    edit("calc.js", "function sub() {}") // forgot add
                }
            }),
            log: vec![],
        };
        let mut ws = MemWs::with(&[("calc.js", "")]);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "done", "{}", r.note);
        assert_eq!(r.steps[1].attempts.len(), 2);
        assert!(r.steps[1].attempts[0].note.starts_with("This change undid step 1"));
        assert_eq!(r.steps[1].done_by, "builder");
        assert!(ws.files["calc.js"].contains("function add") && ws.files["calc.js"].contains("function sub"));
    }

    #[test]
    fn project_check_and_stop() {
        let mut f = Fake { plans: VecDeque::from([plan(vec![step_json(&["a.rs"], "x", "project")])]), build: Box::new(|_, _| edit("a.rs", "y")), log: vec![] };
        let mut ws = MemWs::with(&[("a.rs", "x")]);
        ws.project_check = Some(false);
        let r = go(&mut f, &mut ws, &Policy::default(), &cloud(), &home());
        assert_eq!(r.state, "failed");
        assert!(r.steps[0].attempts[0].note.contains("1 failed"));
        // Stop before anything: no call is made.
        let stop = AtomicBool::new(true);
        let mut f = Fake { plans: VecDeque::new(), build: Box::new(|_, _| String::new()), log: vec![] };
        let r = run("t", "x", &cloud(), &home(), &Policy::default(), &mut f, &mut MemWs::default(), &stop, &mut |_| {});
        assert_eq!(r.state, "stopped");
        assert!(f.log.is_empty());
    }

    #[test]
    fn a_real_folder_is_edited_only_inside_it() {
        let dir = std::env::temp_dir().join(format!("omnex-planbuild-{}", crate::storage::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut ws = DirWs { root: dir.clone(), check: None, cancel: Arc::new(AtomicBool::new(false)) };
        ws.write("src/a.rs", "x").unwrap();
        assert_eq!(ws.read("src/a.rs").as_deref(), Some("x"));
        assert!(ws.write("../escape.txt", "no").is_err());
        assert!(!dir.parent().unwrap().join("escape.txt").exists());
        ws.remove("src/a.rs").unwrap();
        assert!(ws.read("src/a.rs").is_none());
        let _ = std::fs::remove_dir_all(dir);
    }
}
