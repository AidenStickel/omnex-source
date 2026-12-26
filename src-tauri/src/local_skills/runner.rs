//! The skill runner: one skill (or an approved chain of skills) on one local model, with tools.
//!
//! Models that passed the tool test get real tool calls (OpenAI-compatible servers and Ollama); others get
//! a plain-text protocol (`TOOL name {json}` lines). Every step goes to the step log and to the window as a
//! `local-skills:event`; questions (script runs, files outside the work folder, mid-run questions, camera,
//! downloads, installs) wait for `local_skill_answer`. Stop works at any point (`local_skill_stop`).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use super::store::{RunRec, Step};
use super::{parse, store, tools, Skill};
use crate::error::{AppError, AppResult};
use crate::evals::{Wire, WireKind};

pub const EVENT: &str = "local-skills:event";
const MAX_ROUNDS: usize = 12;
const CALL_TIMEOUT: Duration = Duration::from_secs(240);
const ASK_TIMEOUT: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RunReq {
    /// Chosen by the window, so Stop works while the run is going.
    pub id: String,
    pub skill: String,
    pub task: String,
    pub provider_id: String,
    pub model: String,
    /// "chat" | "companion" | "voice" | "automation" | "test"
    pub source: String,
    /// The chat the result is written into (None = only returned).
    pub conversation_id: Option<String>,
    /// The user's message is already in the chat (the model answered `USE SKILL:`), so add only the answer.
    pub answer_only: bool,
    /// "full" | "short" | "steps" to override what was learned.
    pub variant: Option<String>,
    /// Run even though the skill is heavy for this model or a program is missing ("try anyway").
    pub force: bool,
    /// Skills that run after this one, approved once as a plan.
    pub chain: Vec<String>,
    /// A test run: scripts and anything that asks are skipped.
    pub dry: bool,
}

struct Live {
    stop: Arc<AtomicBool>,
}

fn live() -> &'static Mutex<HashMap<String, Live>> {
    static L: OnceLock<Mutex<HashMap<String, Live>>> = OnceLock::new();
    L.get_or_init(|| Mutex::new(HashMap::new()))
}

fn asks() -> &'static Mutex<HashMap<String, tokio::sync::oneshot::Sender<String>>> {
    static A: OnceLock<Mutex<HashMap<String, tokio::sync::oneshot::Sender<String>>>> = OnceLock::new();
    A.get_or_init(|| Mutex::new(HashMap::new()))
}

/// One run in progress: what it needs to log, ask and stop.
pub struct Ctx {
    pub app: AppHandle,
    pub id: String,
    pub skill: Skill,
    pub source: String,
    pub dry: bool,
    pub stop: Arc<AtomicBool>,
    pub start: Instant,
    pub steps: Mutex<Vec<Step>>,
    pub work: std::path::PathBuf,
    pub stamp: String,
    pub chain_ok: AtomicBool,
    pub extra_skills: Mutex<Vec<String>>,
}

impl Ctx {
    pub fn log(&self, kind: &str, text: &str) {
        let text: String = text.chars().take(2000).collect();
        let ms = self.start.elapsed().as_millis() as u64;
        if let Ok(mut s) = self.steps.lock() {
            s.push(Step { ms, kind: kind.into(), text: text.clone() });
        }
        let _ = self.app.emit(EVENT, json!({"runId": self.id, "t": "step", "kind": kind, "text": text, "ms": ms, "skill": self.skill.name}));
    }
    pub fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }
    /// Asks the owner in the window and waits. `kind`: "script" | "file" | "question" | "plan" | "camera"
    /// | "download" | "install". Returns the answer ("yes", "no", a choice or typed text); "no" when stopped.
    pub async fn ask(&self, kind: &str, text: &str, choices: &[&str], extra: Value) -> String {
        if self.dry {
            return "no".into();
        }
        let ask_id = uuid::Uuid::new_v4().to_string();
        let (tx, rx) = tokio::sync::oneshot::channel();
        asks().lock().unwrap_or_else(|e| e.into_inner()).insert(ask_id.clone(), tx);
        self.log("ask", text);
        let _ = self.app.emit(EVENT, json!({"runId": self.id, "t": "ask", "askId": ask_id, "kind": kind, "text": text, "choices": choices, "extra": extra, "source": self.source, "skill": self.skill.name}));
        let mut rx = rx;
        let deadline = Instant::now() + ASK_TIMEOUT;
        let answer = loop {
            tokio::select! {
                r = &mut rx => break r.unwrap_or_else(|_| "no".into()),
                _ = tokio::time::sleep(Duration::from_millis(250)) => {
                    if self.stopped() || Instant::now() > deadline { break "no".into(); }
                }
            }
        };
        asks().lock().unwrap_or_else(|e| e.into_inner()).remove(&ask_id);
        self.log("info", &format!("Answer: {answer}"));
        answer
    }
}

/// The window's answer to a question from a run.
#[tauri::command]
pub fn local_skill_answer(ask_id: String, answer: String) -> AppResult<()> {
    let tx = asks().lock().unwrap_or_else(|e| e.into_inner()).remove(&ask_id).ok_or_else(|| AppError::Invalid("That question has already been answered.".into()))?;
    let _ = tx.send(answer.chars().take(4000).collect());
    Ok(())
}

/// Stops a run (its current model call or script ends at the next check).
#[tauri::command]
pub fn local_skill_stop(run_id: String) {
    if let Some(l) = live().lock().unwrap_or_else(|e| e.into_inner()).get(&run_id) {
        l.stop.store(true, Ordering::SeqCst);
    }
}

// ------------------------------------------------------------------ talking to the model

pub struct Reply {
    pub message: Value,
    pub text: String,
    /// (id, name, arguments)
    pub calls: Vec<(String, String, Value)>,
    pub tokens: u64,
}

fn calls_of(v: &Value) -> Vec<(String, String, Value)> {
    v.as_array().into_iter().flatten().enumerate().filter_map(|(i, c)| {
        let f = &c["function"];
        let name = f["name"].as_str()?.to_string();
        let args = match &f["arguments"] {
            Value::String(s) => serde_json::from_str(s).unwrap_or(json!({})),
            Value::Null => json!({}),
            x => x.clone(),
        };
        Some((c["id"].as_str().map(str::to_string).unwrap_or_else(|| format!("call_{i}")), name, args))
    }).collect()
}

/// `TOOL name {json}` lines (models without tool calling).
pub fn text_calls(text: &str) -> Vec<(String, String, Value)> {
    text.lines().enumerate().filter_map(|(i, l)| {
        let rest = l.trim().strip_prefix("TOOL ")?;
        let (name, args) = rest.split_once(char::is_whitespace).unwrap_or((rest, "{}"));
        let name = name.trim().to_string();
        (!name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).then(|| (format!("text_{i}"), name, serde_json::from_str(args.trim()).unwrap_or(json!({}))))
    }).collect()
}

pub async fn call(wire: &Wire, model: &str, messages: &[Value], tools: Option<&Value>, stop: &AtomicBool) -> Result<Reply, String> {
    let base = wire.base.trim_end_matches('/');
    let (url, mut body) = match wire.kind {
        WireKind::OpenAi => (format!("{base}/chat/completions"), json!({"model": model, "messages": messages, "stream": false, "max_tokens": 4096})),
        WireKind::Ollama => (format!("{base}/api/chat"), json!({"model": model, "messages": messages, "stream": false})),
    };
    if let Some(t) = tools {
        body["tools"] = t.clone();
    }
    let mut req = crate::providers::http().post(url).json(&body).timeout(CALL_TIMEOUT);
    if let Some(k) = wire.key.as_deref().filter(|k| !k.is_empty()) {
        req = req.bearer_auth(k);
    }
    let send = async {
        let resp = req.send().await.map_err(|e| crate::security::redact(&e.to_string()))?;
        if !resp.status().is_success() {
            return Err(crate::providers::error_from_response(resp).await.message());
        }
        resp.json::<Value>().await.map_err(|e| format!("an unreadable reply ({e})"))
    };
    let mut send = std::pin::pin!(send);
    let v = loop {
        tokio::select! {
            r = &mut send => break r?,
            _ = tokio::time::sleep(Duration::from_millis(250)) => if stop.load(Ordering::SeqCst) { return Err("Stopped.".into()); }
        }
    };
    let (m, tokens) = match wire.kind {
        WireKind::OpenAi => (v["choices"][0]["message"].clone(), v["usage"]["total_tokens"].as_u64().unwrap_or(0)),
        WireKind::Ollama => (v["message"].clone(), v["prompt_eval_count"].as_u64().unwrap_or(0) + v["eval_count"].as_u64().unwrap_or(0)),
    };
    let text = crate::evals::visible(m["content"].as_str().unwrap_or(""));
    Ok(Reply { calls: calls_of(&m["tool_calls"]), message: m, text, tokens })
}

/// Tests once whether a model calls tools; the answer is kept per model.
pub async fn check_model(app: &AppHandle, provider_id: &str, model: &str) -> AppResult<store::ModelCap> {
    let key = format!("{provider_id}::{model}");
    if let Some(c) = super::state().models.get(&key) {
        return Ok(c.clone());
    }
    let wire = crate::evals::wire_for(&app.state::<crate::storage::Db>(), provider_id, model)?;
    let msgs = vec![json!({"role": "user", "content": "Load the skill named hello-check by calling the use_skill tool."})];
    let defs = json!([tools::def("use_skill", "Loads a skill's instructions by name.", json!({"name": {"type": "string"}}), &["name"])]);
    let never = AtomicBool::new(false);
    let cap = match call(&wire, model, &msgs, Some(&defs), &never).await {
        Ok(r) => {
            let ok = r.calls.iter().any(|(_, n, a)| n == "use_skill" && a["name"].as_str().unwrap_or("").contains("hello-check"));
            store::ModelCap { tools: ok, note: if ok { "Calls tools.".into() } else { "Didn't call the tool, so skills use the text protocol.".into() }, at: crate::storage::now_ms() }
        }
        Err(e) if e.contains("tool") => store::ModelCap { tools: false, note: format!("The server refused tools: {e}"), at: crate::storage::now_ms() },
        Err(e) => return Err(AppError::Invalid(format!("Couldn't test {model}: {e}"))),
    };
    super::update_state(|st| st.models.insert(key, cap.clone()));
    Ok(cap)
}

// ------------------------------------------------------------------ the loop

fn system_for(ctx: &Ctx, text: &str, short: bool, tools_ok: bool) -> String {
    let s = &ctx.skill;
    let mut p = format!(
        "You are a local assistant running the skill \"{}\". Follow its instructions for the user's task. Work in the work folder ({}); files you write there are kept for the user. Ask before touching anything else. Keep the skill's language as written. When the task is done, answer with a short summary and no tool call.\n\n",
        s.name, ctx.work.display()
    );
    p.push_str(&parse::skill_block(&s.name, text, &s.files, short));
    if !s.scripts.is_empty() {
        p.push_str(&format!("\nScripts in this skill (run with run_script): {}.", s.scripts.join(", ")));
    }
    if let Some(notes) = tools::read_memory(&ctx.app, &s.name).filter(|n| !n.trim().is_empty()) {
        let n: String = notes.chars().take(2000).collect();
        p.push_str(&format!("\n\nYour notes from earlier runs of this skill:\n{n}"));
    }
    if !tools_ok {
        p.push_str("\n\n");
        p.push_str(&tools::text_protocol());
    }
    p
}

/// Runs the model with tools until it answers without a tool call (or `MAX_ROUNDS`).
async fn converse(ctx: &Ctx, wire: &Wire, model: &str, messages: &mut Vec<Value>, tools_ok: bool, tokens: &mut u64) -> Result<String, String> {
    let defs = tools::defs();
    for _ in 0..MAX_ROUNDS {
        if ctx.stopped() {
            return Err("Stopped.".into());
        }
        let r = call(wire, model, messages, tools_ok.then_some(&defs), &ctx.stop).await?;
        *tokens += r.tokens;
        let calls = if tools_ok { r.calls.clone() } else { text_calls(&r.text) };
        if !r.text.trim().is_empty() {
            ctx.log("model", &r.text);
        }
        if calls.is_empty() {
            return Ok(r.text);
        }
        if tools_ok {
            messages.push(r.message.clone());
        } else {
            messages.push(json!({"role": "assistant", "content": r.text}));
        }
        for (id, name, args) in calls.into_iter().take(4) {
            ctx.log("tool", &format!("{name} {}", args.to_string().chars().take(300).collect::<String>()));
            let out = tools::handle(ctx, &name, &args).await;
            let out: String = out.chars().take(8000).collect();
            if tools_ok {
                messages.push(json!({"role": "tool", "tool_call_id": id, "name": name, "content": out}));
            } else {
                messages.push(json!({"role": "user", "content": format!("Result of {name}:\n{out}")}));
            }
        }
    }
    Err("The skill took too many steps and was stopped.".into())
}

/// Step-by-step: one step at a time, each checked (DONE / FAILED) and retried once.
async fn stepwise(ctx: &Ctx, wire: &Wire, model: &str, system: &str, task: &str, tools_ok: bool, tokens: &mut u64) -> Result<String, String> {
    let steps = parse::steps_of(&super::short_text(&ctx.skill));
    let mut messages = vec![json!({"role": "system", "content": system}), json!({"role": "user", "content": format!("Task: {task}\nWe'll do it one step at a time.")})];
    let mut last = String::new();
    for (i, step) in steps.iter().enumerate() {
        ctx.log("step", &format!("Step {} of {}: {step}", i + 1, steps.len()));
        let _ = ctx.app.emit(EVENT, json!({"runId": ctx.id, "t": "progress", "done": i, "total": steps.len()}));
        let mut ok = false;
        for attempt in 0..2 {
            let prompt = if attempt == 0 { format!("Do step {}: {step}\nEnd your reply with DONE, or FAILED: <why>.", i + 1) } else { "That step wasn't done. Try it once more, then end with DONE or FAILED: <why>.".to_string() };
            messages.push(json!({"role": "user", "content": prompt}));
            let reply = converse(ctx, wire, model, &mut messages, tools_ok, tokens).await?;
            messages.push(json!({"role": "assistant", "content": reply.clone()}));
            last = reply.clone();
            if step_done(&reply) {
                ok = true;
                break;
            }
        }
        if !ok {
            return Err(format!("Step {} didn't work: {step}", i + 1));
        }
    }
    Ok(last.trim_end().trim_end_matches("DONE").trim().to_string())
}

/// The check after each step.
pub fn step_done(reply: &str) -> bool {
    let r = reply.trim();
    !r.is_empty() && !r.contains("FAILED") && r.lines().last().is_some_and(|l| l.contains("DONE"))
}

/// Runs a skill (and its approved chain). Returns the answer, outputs and stats; heavy skills and missing
/// programs return a `status` with the choices instead, unless `force`.
#[tauri::command]
pub async fn local_skill_run(app: AppHandle, req: RunReq) -> AppResult<Value> {
    let skill = super::find(&req.skill).ok_or_else(|| AppError::Invalid(format!("There's no skill called {}.", req.skill)))?;
    if skill.blocked {
        return Err(AppError::Invalid(format!("{} looks risky, so it's blocked. Read its warnings on the AI skills page and allow it there first.", skill.name)));
    }
    if !skill.enabled {
        return Err(AppError::Invalid(format!("{} is turned off on the AI skills page.", skill.name)));
    }
    let key = format!("{}::{}", req.provider_id, req.model);
    let cap = check_model(&app, &req.provider_id, &req.model).await?;
    let (fit, why) = parse::fits(&skill.weight, Some(cap.tools), &req.model);
    if !fit && !req.force {
        return Ok(json!({"status": "heavy", "reason": why, "skill": skill.name}));
    }
    let missing = tools::missing(&skill.needs);
    if !missing.is_empty() && !req.force && !req.dry {
        return Ok(json!({"status": "missing", "programs": missing, "skill": skill.name}));
    }
    let id = if req.id.is_empty() { uuid::Uuid::new_v4().to_string() } else { req.id.clone() };
    let stop = Arc::new(AtomicBool::new(false));
    live().lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), Live { stop: stop.clone() });
    struct Gone(String);
    impl Drop for Gone {
        fn drop(&mut self) {
            live().lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0);
        }
    }
    let _gone = Gone(id.clone());
    // Per-skill setting: heavy runs started by Automation wait until the PC has been idle for 5 minutes.
    if skill.background == "idle" && req.source == "automation" && !req.dry && cfg!(windows) {
        let _ = app.emit(EVENT, json!({"runId": id, "t": "step", "kind": "info", "text": "Waiting until the PC is idle.", "ms": 0, "skill": skill.name}));
        let until = Instant::now() + Duration::from_secs(12 * 3600);
        while crate::voice3::extras::idle_secs() < 300 && Instant::now() < until {
            if stop.load(Ordering::SeqCst) {
                return Err(AppError::Invalid("Stopped.".into()));
            }
            tokio::time::sleep(Duration::from_secs(30)).await;
        }
    }
    let mut plan = vec![skill.name.clone()];
    plan.extend(req.chain.iter().cloned());
    let wire = crate::evals::wire_for(&app.state::<crate::storage::Db>(), &req.provider_id, &req.model)?;
    let mut task = req.task.clone();
    let mut answers = vec![];
    let mut outputs = vec![];
    let mut total_tokens = 0u64;
    let started = Instant::now();
    let mut error: Option<String> = None;
    let mut i = 0;
    while i < plan.len() {
        let Some(sk) = (if i == 0 { Some(skill.clone()) } else { super::find(&plan[i]).filter(|s| s.enabled && !s.blocked) }) else {
            error = Some(format!("{} isn't available.", plan[i]));
            break;
        };
        let stamp = super::plan::stamp(chrono::Local::now());
        let (out, work) = super::plan::folders(&super::docs_dir(), &sk.name, &stamp);
        let ctx = Ctx { app: app.clone(), id: id.clone(), skill: sk.clone(), source: req.source.clone(), dry: req.dry, stop: stop.clone(), start: Instant::now(), steps: Mutex::new(vec![]), work: work.clone(), stamp, chain_ok: AtomicBool::new(req.chain.len() > 1 || i > 0), extra_skills: Mutex::new(vec![]) };
        let _ = std::fs::create_dir_all(&work);
        let variant = req.variant.clone().filter(|v| ["full", "short", "steps"].contains(&v.as_str())).unwrap_or_else(|| store::choose(&super::runs(), &sk.name, &key, sk.weight.heavy, Some(cap.tools)));
        let short = variant != "full";
        ctx.log("info", &format!("Using skill {} ({} version{}) on {}", sk.name, if short { "short" } else { "full" }, if variant == "steps" { ", step by step" } else { "" }, req.model));
        let _ = app.emit(EVENT, json!({"runId": id, "t": "start", "skill": sk.name, "plan": plan, "index": i, "variant": variant}));
        let text = if short { super::short_text(&sk) } else { super::body(&sk) };
        let system = system_for(&ctx, &text, short, cap.tools);
        let mut tokens = 0u64;
        let res = if variant == "steps" {
            stepwise(&ctx, &wire, &req.model, &system, &task, cap.tools, &mut tokens).await
        } else {
            let mut messages = vec![json!({"role": "system", "content": system}), json!({"role": "user", "content": task.clone()})];
            converse(&ctx, &wire, &req.model, &mut messages, cap.tools, &mut tokens).await
        };
        let made = super::plan::collect(&work, &out);
        for m in &made {
            ctx.log("info", &format!("Made {m}"));
        }
        let ok = res.is_ok();
        if let Err(e) = &res {
            ctx.log("error", e);
        } else {
            ctx.log("done", "Finished.");
        }
        total_tokens += tokens;
        let rec = RunRec { id: format!("{id}-{i}"), skill: sk.name.clone(), model: key.clone(), source: req.source.clone(), variant: variant.clone(), ok, ms: ctx.start.elapsed().as_millis() as u64, tokens, at: crate::storage::now_ms(), error: res.as_ref().err().cloned(), outputs: made.clone(), steps: ctx.steps.lock().map(|s| s.clone()).unwrap_or_default() };
        if !req.dry {
            super::add_run(rec);
        }
        outputs.extend(made);
        for extra in ctx.extra_skills.lock().map(|v| v.clone()).unwrap_or_default() {
            if !plan.contains(&extra) {
                plan.push(extra);
            }
        }
        match res {
            Ok(a) => {
                answers.push((sk.name.clone(), a.clone()));
                task = format!("{}\n\nResult of the previous skill ({}):\n{}", req.task, sk.name, a);
            }
            Err(e) => {
                error = Some(e);
                break;
            }
        }
        i += 1;
    }
    let mut content = answers.iter().map(|(n, a)| if answers.len() > 1 { format!("**{n}**\n\n{a}") } else { a.clone() }).collect::<Vec<_>>().join("\n\n");
    if let Some(e) = &error {
        content.push_str(&format!("{}The skill stopped: {e}", if content.is_empty() { "" } else { "\n\n" }));
    }
    if !outputs.is_empty() {
        content.push_str("\n\n**Files made:**\n");
        for o in &outputs {
            content.push_str(&format!("- {o}\n"));
        }
    }
    if let Some(cid) = req.conversation_id.as_deref().filter(|c| !c.is_empty() && !req.dry) {
        let db = app.state::<crate::storage::Db>();
        let user = if req.answer_only { None } else { Some(format!("/{} {}", skill.name, req.task)) };
        if let Ok(ex) = db.begin_exchange(cid, user.as_deref(), &[], &req.provider_id, &req.model) {
            let _ = db.finish_message(&ex.assistant.id, &content, if error.is_some() { "error" } else { "complete" }, error.as_deref());
        }
    }
    let result = json!({"status": if error.is_none() { "done" } else { "failed" }, "runId": id, "plan": plan, "answer": content, "outputs": outputs, "ms": started.elapsed().as_millis() as u64, "tokens": total_tokens, "error": error, "skill": skill.name});
    let _ = app.emit(EVENT, json!({"runId": id, "t": "end", "result": result}));
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_protocol_calls() {
        let c = text_calls("Let me look.\nTOOL read_skill_file {\"path\": \"ref.md\"}\nTOOL bad-name {}\nTOOL speak");
        assert_eq!(c.len(), 2);
        assert_eq!((c[0].1.as_str(), c[0].2["path"].as_str()), ("read_skill_file", Some("ref.md")));
        assert_eq!(c[1].1, "speak");
        assert!(text_calls("no tools here").is_empty());
    }

    #[test]
    fn tool_calls_from_replies() {
        let v = json!([{"id": "a", "function": {"name": "speak", "arguments": "{\"text\":\"hi\"}"}}, {"function": {"name": "list_files", "arguments": {"path": "."}}}]);
        let c = calls_of(&v);
        assert_eq!(c[0], ("a".into(), "speak".into(), json!({"text": "hi"})));
        assert_eq!(c[1].0, "call_1");
        assert_eq!(c[1].2["path"], ".");
    }

    #[test]
    fn step_checks() {
        assert!(step_done("Wrote the file.\nDONE"));
        assert!(!step_done("FAILED: no file\nDONE"));
        assert!(!step_done("I think it's done"));
        assert!(!step_done(""));
    }
}
