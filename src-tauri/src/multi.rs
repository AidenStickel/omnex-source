//! Multi-AI (release 4.9): one prompt to several models.
//!
//! Modes: Compare (43) and Blind (F54) side by side, Debate (45), Consensus
//! (46), Review chain (55), Structured output (F56) and Long-input splitting
//! (F59). Every request goes through `gateway::one_shot_detailed`, so each
//! cloud send passes the same policy as chat: offline switch, project
//! offline-only, API key, monthly budget and privacy firewall. Before a run,
//! the whole run's estimated cost is checked against the budget (54), and
//! Local-First (53) refuses cloud targets the user has not confirmed.
//! Provider failures can retry once on the user's fallback list (52).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use futures_util::stream::{FuturesUnordered, StreamExt};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::gateway::{self, CallError};
use crate::pricing::{self, BudgetStatus};
use crate::providers::{self, Kind};
use crate::router;
use crate::scoring::{self, RunRecord};
use crate::storage::{new_id, Db};
use crate::structured;

const MAX_PROMPT_CHARS: usize = 100_000;
const MAX_LONG_INPUT_CHARS: usize = 2_000_000;
const MAX_CHUNKS: usize = 40;
/// Assumed answer length for estimates (tokens).
const EST_OUTPUT: u64 = 500;

pub const DEFAULT_REVIEW_PROMPT: &str = "Check the answer below for errors, gaps and unclear parts. List the problems you found, then give the improved answer.";

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub provider_id: String,
    pub model: String,
}

impl Target {
    fn key(&self) -> String {
        router::key(&self.provider_id, &self.model)
    }
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Compare,
    Blind,
    Debate,
    Consensus,
    Review,
    Structured,
    Chunked,
}

impl Mode {
    fn label(self) -> &'static str {
        match self {
            Mode::Compare => "compare",
            Mode::Blind => "blind",
            Mode::Debate => "debate",
            Mode::Consensus => "consensus",
            Mode::Review => "review",
            Mode::Structured => "structured",
            Mode::Chunked => "chunked",
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MultiRequest {
    #[serde(default)]
    pub run_id: String,
    pub mode: Mode,
    pub prompt: String,
    pub targets: Vec<Target>,
    /// Debate judge / consensus merger.
    #[serde(default)]
    pub judge: Option<Target>,
    #[serde(default)]
    pub rounds: Option<u32>,
    #[serde(default)]
    pub review_prompt: Option<String>,
    #[serde(default)]
    pub schema: Option<String>,
    #[serde(default)]
    pub long_input: Option<String>,
    #[serde(default)]
    pub persona_id: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub allow_sensitive: bool,
    #[serde(default)]
    pub use_fallback: bool,
    /// The user confirmed cloud use while Local-First is on.
    #[serde(default)]
    pub confirmed_cloud: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub index: usize,
    /// answer, debate, judge, merge, review, structured, chunk
    pub role: String,
    pub label: String,
    pub round: Option<u32>,
    pub provider_id: String,
    pub model: String,
    pub text: String,
    pub error: Option<String>,
    pub latency_ms: i64,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
    /// `model_runs` id for votes.
    pub run_id: Option<String>,
    pub note: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MultiResult {
    pub run_id: String,
    pub steps: Vec<Step>,
    pub total_cost_usd: f64,
    pub final_text: Option<String>,
}

// ---------- pure helpers (tested) ----------

/// Splits `text` into pieces of at most `max_chars` characters: whole
/// paragraphs when they fit, else sentences, else hard cuts. Pieces are
/// packed greedily so the order and wording are preserved.
pub fn split_text(text: &str, max_chars: usize) -> Vec<String> {
    let max = max_chars.max(50);
    let len = |s: &str| s.chars().count();
    // (piece, separator to put before it when packed)
    let mut pieces: Vec<(String, &str)> = Vec::new();
    for para in text.split("\n\n").map(str::trim).filter(|p| !p.is_empty()) {
        if len(para) <= max {
            pieces.push((para.to_string(), "\n\n"));
            continue;
        }
        let mut first = true;
        for sentence in sentences(para) {
            let sep = if first { "\n\n" } else { " " };
            first = false;
            if len(&sentence) <= max {
                pieces.push((sentence, sep));
            } else {
                let chars: Vec<char> = sentence.chars().collect();
                for (i, part) in chars.chunks(max).enumerate() {
                    pieces.push((part.iter().collect(), if i == 0 { sep } else { "" }));
                }
            }
        }
    }
    let mut out: Vec<String> = Vec::new();
    let mut cur = String::new();
    for (p, sep) in pieces {
        if !cur.is_empty() && len(&cur) + len(sep) + len(&p) > max {
            out.push(std::mem::take(&mut cur));
        }
        if !cur.is_empty() {
            cur.push_str(sep);
        }
        cur.push_str(&p);
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

fn sentences(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut out = Vec::new();
    let mut cur = String::new();
    for (i, &c) in chars.iter().enumerate() {
        cur.push(c);
        let end = c == '\n' || (matches!(c, '.' | '!' | '?') && chars.get(i + 1).is_none_or(|n| n.is_whitespace()));
        if end {
            let s = cur.trim().to_string();
            if !s.is_empty() {
                out.push(s);
            }
            cur.clear();
        }
    }
    let s = cur.trim().to_string();
    if !s.is_empty() {
        out.push(s);
    }
    out
}

/// Characters per chunk for a model with `context_tokens`, leaving room for
/// the instruction, the system prompt and the answer.
pub fn chunk_chars(context_tokens: u64, instruction_tokens: u64) -> usize {
    let usable = context_tokens.saturating_sub(4_096 + instruction_tokens);
    ((usable * 3 / 5).max(256) * 4) as usize
}

pub fn debate_prompt(question: &str, me: &str, other: &str, other_prev: Option<&str>, round: u32, rounds: u32) -> String {
    match other_prev {
        None => format!(
            "You are {me} in a structured debate with {other} (round {round} of {rounds}).\n\nQuestion:\n{question}\n\nGive your answer with your key reasoning. Be concise."
        ),
        Some(prev) => format!(
            "You are {me} in a structured debate with {other} (round {round} of {rounds}).\n\nQuestion:\n{question}\n\n{other}'s latest answer:\n<answer>\n{prev}\n</answer>\n\nRespond: say where you disagree and why, concede points that are right, and give your improved answer. Be concise."
        ),
    }
}

pub fn judge_prompt(question: &str, transcript: &[(String, String)]) -> String {
    let t: Vec<String> = transcript.iter().map(|(who, text)| format!("[{who}]\n{text}")).collect();
    format!(
        "You are the judge of a debate between two AI models.\n\nQuestion:\n{question}\n\nDebate transcript:\n{}\n\nWrite: 1) points both agree on, 2) remaining disagreements, 3) which side is better supported and why, 4) the best final answer.",
        t.join("\n\n")
    )
}

pub fn merge_prompt(question: &str, answers: &[(String, String)]) -> String {
    let a: Vec<String> = answers.iter().enumerate().map(|(i, (who, text))| format!("Answer {} ({who}):\n{text}", i + 1)).collect();
    format!(
        "Several AI models answered the same question. Merge them into one best answer.\n\nQuestion:\n{question}\n\n{}\n\nOutput the merged answer first. Then a section \"Agreements:\" with bullet points the answers share, and a section \"Disagreements:\" with bullet points where they differ (name the answers). Do not invent facts none of them gave.",
        a.join("\n\n")
    )
}

pub fn review_prompt(question: &str, answer: &str, author: &str, instruction: &str) -> String {
    format!("{instruction}\n\nOriginal question:\n{question}\n\nAnswer from {author}:\n<answer>\n{answer}\n</answer>")
}

pub fn chunk_prompt(instruction: &str, part: &str, i: usize, n: usize) -> String {
    format!("This is part {i} of {n} of a longer text. Apply the instruction to this part only.\n\nInstruction:\n{instruction}\n\nPart {i} of {n}:\n<text>\n{part}\n</text>")
}

pub fn chunk_merge_prompt(instruction: &str, results: &[String]) -> String {
    let r: Vec<String> = results.iter().enumerate().map(|(i, t)| format!("Result for part {}:\n{t}", i + 1)).collect();
    format!(
        "A long text was split into {} parts and the instruction below was applied to each part. Combine the partial results, in order, into one coherent result for the whole text. Remove repetition; keep every distinct point.\n\nInstruction:\n{instruction}\n\n{}",
        results.len(),
        r.join("\n\n")
    )
}

/// Validates a request's shape (counts, lengths) for its mode.
pub fn check_request(r: &MultiRequest) -> Result<(), String> {
    let n = r.targets.len();
    if r.prompt.trim().is_empty() {
        return Err("Enter a prompt.".into());
    }
    if r.prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err("The prompt is too long.".into());
    }
    match r.mode {
        Mode::Compare | Mode::Review if !(2..=4).contains(&n) => Err("Choose 2 to 4 models.".into()),
        Mode::Consensus if !(2..=4).contains(&n) => Err("Choose 2 to 4 models.".into()),
        Mode::Consensus if r.judge.is_none() => Err("Choose the model that merges the answers.".into()),
        Mode::Blind | Mode::Debate if n != 2 => Err("Choose exactly 2 models.".into()),
        Mode::Debate if !(1..=5).contains(&r.rounds.unwrap_or(2)) => Err("Rounds must be 1 to 5.".into()),
        Mode::Structured | Mode::Chunked if n != 1 => Err("Choose one model.".into()),
        Mode::Structured if r.schema.as_deref().is_none_or(|s| s.trim().is_empty()) => Err("Paste a JSON Schema.".into()),
        Mode::Chunked if r.long_input.as_deref().is_none_or(|s| s.trim().is_empty()) => Err("Paste the long text.".into()),
        Mode::Chunked if r.long_input.as_deref().is_some_and(|s| s.chars().count() > MAX_LONG_INPUT_CHARS) => {
            Err("The long text is over 2 million characters.".into())
        }
        _ => Ok(()),
    }
}

/// Planned calls (target, estimated input tokens) for a request.
pub fn plan_calls(r: &MultiRequest, system_tokens: u64, context_of: &dyn Fn(&Target) -> u64) -> Vec<(Target, u64)> {
    let p = pricing::estimate_tokens(&r.prompt) + system_tokens;
    let mut calls = Vec::new();
    match r.mode {
        Mode::Compare | Mode::Blind => calls.extend(r.targets.iter().map(|t| (t.clone(), p))),
        Mode::Consensus => {
            calls.extend(r.targets.iter().map(|t| (t.clone(), p)));
            if let Some(j) = &r.judge {
                calls.push((j.clone(), p + r.targets.len() as u64 * EST_OUTPUT));
            }
        }
        Mode::Debate => {
            let rounds = r.rounds.unwrap_or(2).clamp(1, 5);
            for round in 1..=rounds {
                for (i, t) in r.targets.iter().enumerate() {
                    let seen = if round == 1 && i == 0 { 0 } else { EST_OUTPUT };
                    calls.push((t.clone(), p + seen));
                }
            }
            if let Some(j) = &r.judge {
                calls.push((j.clone(), p + 2 * rounds as u64 * EST_OUTPUT));
            }
        }
        Mode::Review => calls.extend(r.targets.iter().enumerate().map(|(i, t)| (t.clone(), p + if i == 0 { 0 } else { EST_OUTPUT }))),
        Mode::Structured => {
            let s = pricing::estimate_tokens(r.schema.as_deref().unwrap_or(""));
            calls.extend(r.targets.iter().map(|t| (t.clone(), p + s)));
        }
        Mode::Chunked => {
            if let Some(t) = r.targets.first() {
                let text = r.long_input.as_deref().unwrap_or("");
                let parts = split_text(text, chunk_chars(context_of(t), p));
                for part in &parts {
                    calls.push((t.clone(), p + pricing::estimate_tokens(part)));
                }
                if parts.len() > 1 {
                    calls.push((t.clone(), p + parts.len() as u64 * EST_OUTPUT));
                }
            }
        }
    }
    calls
}

// ---------- estimate (54) ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EstRow {
    pub provider_id: String,
    pub model: String,
    pub kind: Option<Kind>,
    pub calls: usize,
    pub est_input_tokens: u64,
    pub est_output_tokens: u64,
    pub est_cost_usd: Option<f64>,
    pub price_known: bool,
    pub context_tokens: u64,
    pub fits: bool,
    pub blocked: Option<String>,
    pub needs_confirm: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub provider_id: String,
    pub model: String,
    pub est_cost_usd: Option<f64>,
    pub reason: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate {
    pub rows: Vec<EstRow>,
    pub calls: usize,
    pub total_est_cost_usd: f64,
    pub unpriced_calls: usize,
    pub budget: BudgetStatus,
    pub over_budget: bool,
    pub needs_consent: bool,
    pub local_first: bool,
    pub cheapest: Option<Suggestion>,
    pub chunks: Option<usize>,
}

fn system_for(db: &Db, r: &MultiRequest) -> AppResult<Option<String>> {
    let persona = match r.persona_id.as_deref().filter(|s| !s.is_empty()) {
        Some(id) => db.persona(id)?.map(|p| crate::personas::block(&p)),
        None => None,
    };
    Ok(persona)
}

fn estimate_inner(app: &AppHandle, r: &MultiRequest) -> AppResult<Estimate> {
    let db = app.state::<Db>();
    let conv = r.conversation_id.clone().unwrap_or_default();
    let system = system_for(&db, r)?;
    let sys_tokens = pricing::estimate_tokens(system.as_deref().unwrap_or(""));
    let context_of = |t: &Target| providers::def(&t.provider_id).map(|d| gateway::cached_context(app, d, &t.model)).unwrap_or(8_192);
    let calls = plan_calls(r, sys_tokens, &context_of);
    let local_first = router::on(&db, "localFirst.enabled");
    let cloud_ok = router::cloud_allowed(&db, &conv);
    let offline_only = crate::context::project_offline_only(&db, &conv).unwrap_or(false);
    let mut rows: Vec<EstRow> = Vec::new();
    let mut total = 0.0;
    let mut unpriced = 0;
    for (t, input) in &calls {
        let kind = router::kind_of(&db, &t.key());
        let d = providers::def(&t.provider_id);
        let price = match (d, kind) {
            (Some(d), Some(k)) => pricing::price(&db, d.id, &t.model, k),
            _ => None,
        };
        let subscription = d.is_some_and(providers::is_subscription);
        let cost = price.map(|p| pricing::cost(p, *input, EST_OUTPUT));
        match cost {
            Some(c) => total += c,
            None if kind == Some(Kind::Cloud) && !subscription => unpriced += 1,
            None => {}
        }
        let ctx = context_of(t);
        let row = match rows.iter_mut().find(|x| x.provider_id == t.provider_id && x.model == t.model) {
            Some(x) => x,
            None => {
                let blocked = match (d, kind) {
                    (None, _) | (_, None) => Some("Unknown provider.".to_string()),
                    (Some(_), Some(Kind::Cloud)) if gateway::offline(&db) => Some("Offline mode is on.".into()),
                    (Some(_), Some(Kind::Cloud)) if offline_only => Some("This project is offline only.".into()),
                    (Some(d), _) if d.needs_key && !crate::security::status(d.id).map(|s| s.stored).unwrap_or(false) => {
                        Some(format!("No API key saved for {}.", d.label))
                    }
                    _ => None,
                };
                rows.push(EstRow {
                    provider_id: t.provider_id.clone(),
                    model: t.model.clone(),
                    kind,
                    calls: 0,
                    est_input_tokens: 0,
                    est_output_tokens: 0,
                    est_cost_usd: Some(0.0),
                    price_known: price.is_some() || subscription,
                    context_tokens: ctx,
                    fits: true,
                    blocked,
                    needs_confirm: local_first && kind == Some(Kind::Cloud),
                });
                rows.last_mut().expect("just pushed")
            }
        };
        row.calls += 1;
        row.est_input_tokens += input;
        row.est_output_tokens += EST_OUTPUT;
        row.est_cost_usd = match (row.est_cost_usd, cost) {
            (Some(a), Some(b)) => Some(a + b),
            _ => None,
        };
        if ctx < router::needed_context(*input) {
            row.fits = false;
        }
    }
    let budget = pricing::budget_status(&db)?;
    let over_budget = budget.limit_usd.is_some_and(|l| budget.spent_usd + total > l);
    let scan_text = format!("{}\n{}\n{}", system.as_deref().unwrap_or(""), r.prompt, r.long_input.as_deref().unwrap_or(""));
    let any_cloud = rows.iter().any(|x| x.kind == Some(Kind::Cloud));
    let needs_consent = any_cloud && gateway::firewall_on(&db) && !crate::firewall::scan(&scan_text).is_empty();
    // Cheapest capable model for one answer of this size (54).
    let single = pricing::estimate_tokens(&r.prompt) + sys_tokens;
    let cands = router::candidates(app);
    let cheapest = router::cheapest(&cands, single, cloud_ok && !local_first).map(|(c, cost)| Suggestion {
        provider_id: c.provider_id.clone(),
        model: c.model.clone(),
        est_cost_usd: cost,
        reason: format!(
            "Cheapest known model whose context fits ~{single} tokens{}",
            if local_first { " (Local-First: local models only)" } else { "" }
        ),
    });
    let chunks = (r.mode == Mode::Chunked).then(|| calls.len().saturating_sub(1).max(1));
    Ok(Estimate {
        calls: calls.len(),
        rows,
        total_est_cost_usd: total,
        unpriced_calls: unpriced,
        budget,
        over_budget,
        needs_consent,
        local_first,
        cheapest,
        chunks,
    })
}

#[tauri::command]
pub fn multi_estimate(app: AppHandle, request: MultiRequest) -> AppResult<Estimate> {
    check_request(&request).map_err(AppError::Invalid)?;
    estimate_inner(&app, &request)
}

// ---------- running ----------

fn runs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static RUNS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    RUNS.get_or_init(Default::default)
}

#[tauri::command]
pub fn multi_cancel(run_id: String) -> bool {
    match runs().lock().unwrap_or_else(|e| e.into_inner()).get(&run_id) {
        Some(f) => {
            f.store(true, Ordering::SeqCst);
            true
        }
        None => false,
    }
}

struct Ctx<'a> {
    app: &'a AppHandle,
    conv: String,
    system: Option<String>,
    allow_sensitive: bool,
    use_fallback: bool,
    confirmed_cloud: bool,
    local_first: bool,
    mode: &'static str,
    cancel: Arc<AtomicBool>,
    events: Channel<Step>,
}

impl Ctx<'_> {
    fn emit(&self, s: &Step) {
        let _ = self.events.send(s.clone());
    }
    fn stopped(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }
}

/// One request (no fallback), recorded for scoring.
async fn attempt(ctx: &Ctx<'_>, t: &Target, user: &str, system: Option<&str>) -> (Step, Option<CallError>) {
    let run_id = new_id();
    let r = gateway::one_shot_detailed(ctx.app, &ctx.conv, &t.provider_id, &t.model, system, user, ctx.allow_sensitive).await;
    let mut step = Step { provider_id: t.provider_id.clone(), model: t.model.clone(), ..Default::default() };
    let db = ctx.app.state::<Db>();
    match r {
        Ok(o) => {
            step.text = o.text.trim().to_string();
            step.latency_ms = o.latency_ms;
            step.input_tokens = o.usage.input_tokens;
            step.output_tokens = o.usage.output_tokens;
            step.cost_usd = o.cost_usd;
            scoring::record_quiet(
                &db,
                &RunRecord {
                    id: run_id.clone(),
                    provider_id: t.provider_id.clone(),
                    model: t.model.clone(),
                    mode: ctx.mode.into(),
                    latency_ms: o.latency_ms,
                    input_tokens: o.usage.input_tokens,
                    output_tokens: o.usage.output_tokens,
                    cost_usd: o.cost_usd,
                    ok: true,
                    error: None,
                },
            );
            step.run_id = Some(run_id);
            (step, None)
        }
        Err(e) => {
            step.error = Some(e.message().replace("PRIVACY_CONSENT_REQUIRED: ", ""));
            // Policy refusals never reached a provider: they are not model errors.
            if matches!(e, CallError::Provider(_)) {
                scoring::record_quiet(
                    &db,
                    &RunRecord {
                        id: run_id,
                        provider_id: t.provider_id.clone(),
                        model: t.model.clone(),
                        mode: ctx.mode.into(),
                        latency_ms: 0,
                        input_tokens: None,
                        output_tokens: None,
                        cost_usd: None,
                        ok: false,
                        error: step.error.clone(),
                    },
                );
            }
            (step, Some(e))
        }
    }
}

/// One request with the Local-First gate and one fallback retry.
async fn call(ctx: &Ctx<'_>, t: &Target, user: &str, system: Option<&str>) -> Step {
    let sys = system.or(ctx.system.as_deref());
    let mut base = Step { provider_id: t.provider_id.clone(), model: t.model.clone(), ..Default::default() };
    if ctx.stopped() {
        base.error = Some("Stopped.".into());
        return base;
    }
    let (kind, order, cloud_ok, cross) = {
        let db = ctx.app.state::<Db>();
        (
            router::kind_of(&db, &t.key()),
            router::fallback_order(&db),
            router::cloud_allowed(&db, &ctx.conv),
            router::on(&db, "fallback.crossKind"),
        )
    };
    if ctx.local_first && !ctx.confirmed_cloud && kind == Some(Kind::Cloud) {
        base.error = Some("Local-First mode is on: confirm cloud use before sending to a cloud model.".into());
        return base;
    }
    let (step, err) = attempt(ctx, t, user, sys).await;
    let Some(CallError::Provider(pe)) = err else { return step };
    if !ctx.use_fallback || !router::fallback_worthy(&pe) || ctx.stopped() {
        return step;
    }
    let next = {
        let db = ctx.app.state::<Db>();
        router::next_fallback(
            &order,
            &t.key(),
            kind.unwrap_or(Kind::Cloud),
            &|k| router::kind_of(&db, k),
            cloud_ok && (!ctx.local_first || ctx.confirmed_cloud),
            cross,
            &[],
        )
    };
    let Some((p, m)) = next.as_deref().and_then(router::split_key).map(|(p, m)| (p.to_string(), m.to_string())) else {
        return step;
    };
    let alt = Target { provider_id: p, model: m.clone() };
    let (mut second, err2) = attempt(ctx, &alt, user, sys).await;
    if err2.is_none() {
        second.note = Some(format!("Answered by {m} after {} failed ({})", t.model, step.error.clone().unwrap_or_default()));
        second
    } else {
        let mut s = step;
        s.note = Some(format!("Fallback {m} also failed: {}", second.error.unwrap_or_default()));
        s
    }
}

fn label_of(t: &Target) -> String {
    t.model.clone()
}

/// Runs targets in parallel; emits each answer as it arrives.
async fn parallel(ctx: &Ctx<'_>, targets: &[Target], prompt: &str, role: &str, steps: &mut Vec<Step>) -> Vec<Step> {
    let mut futs = FuturesUnordered::new();
    for (i, t) in targets.iter().enumerate() {
        futs.push(async move { (i, call(ctx, t, prompt, None).await) });
    }
    let mut got: Vec<(usize, Step)> = Vec::new();
    while let Some((i, mut s)) = futs.next().await {
        s.index = steps.len() + got.len();
        s.role = role.into();
        s.label = format!("Answer {}", i + 1);
        ctx.emit(&s);
        got.push((i, s));
    }
    got.sort_by_key(|(i, _)| *i);
    let ordered: Vec<Step> = got.into_iter().map(|(_, s)| s).collect();
    steps.extend(ordered.iter().cloned());
    ordered
}

fn push(ctx: &Ctx<'_>, steps: &mut Vec<Step>, mut s: Step, role: &str, label: String, round: Option<u32>) -> Step {
    s.index = steps.len();
    s.role = role.into();
    s.label = label;
    s.round = round;
    ctx.emit(&s);
    steps.push(s.clone());
    s
}

async fn execute(ctx: &Ctx<'_>, r: &MultiRequest) -> AppResult<(Vec<Step>, Option<String>)> {
    let mut steps: Vec<Step> = Vec::new();
    let mut final_text = None;
    match r.mode {
        Mode::Compare | Mode::Blind => {
            parallel(ctx, &r.targets, &r.prompt, "answer", &mut steps).await;
        }
        Mode::Consensus => {
            let answers = parallel(ctx, &r.targets, &r.prompt, "answer", &mut steps).await;
            let ok: Vec<(String, String)> = answers.iter().filter(|s| s.error.is_none()).map(|s| (s.model.clone(), s.text.clone())).collect();
            if ok.len() < 2 {
                return Err(AppError::Invalid("Consensus needs at least 2 successful answers.".into()));
            }
            let judge = r.judge.clone().expect("checked");
            let s = call(ctx, &judge, &merge_prompt(&r.prompt, &ok), None).await;
            let s = push(ctx, &mut steps, s, "merge", format!("Merged by {}", judge.model), None);
            final_text = s.error.is_none().then(|| s.text.clone());
        }
        Mode::Debate => {
            let rounds = r.rounds.unwrap_or(2).clamp(1, 5);
            let names = ["Model A", "Model B"];
            let mut last: [Option<String>; 2] = [None, None];
            let mut transcript: Vec<(String, String)> = Vec::new();
            'outer: for round in 1..=rounds {
                for side in 0..2 {
                    if ctx.stopped() {
                        break 'outer;
                    }
                    let other = 1 - side;
                    let prompt = debate_prompt(&r.prompt, names[side], names[other], last[other].as_deref(), round, rounds);
                    let s = call(ctx, &r.targets[side], &prompt, None).await;
                    let s = push(ctx, &mut steps, s, "debate", format!("{} · {}", names[side], label_of(&r.targets[side])), Some(round));
                    if s.error.is_some() {
                        break 'outer;
                    }
                    transcript.push((format!("{} (round {round})", names[side]), s.text.clone()));
                    last[side] = Some(s.text);
                }
            }
            if let Some(j) = &r.judge
                && !transcript.is_empty()
                && !ctx.stopped()
            {
                let s = call(ctx, j, &judge_prompt(&r.prompt, &transcript), None).await;
                let s = push(ctx, &mut steps, s, "judge", format!("Judge · {}", j.model), None);
                final_text = s.error.is_none().then(|| s.text.clone());
            }
        }
        Mode::Review => {
            let instruction = r.review_prompt.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or(DEFAULT_REVIEW_PROMPT).to_string();
            let mut prev: Option<(String, String)> = None;
            for (i, t) in r.targets.iter().enumerate() {
                let prompt = match &prev {
                    None => r.prompt.clone(),
                    Some((author, answer)) => review_prompt(&r.prompt, answer, author, &instruction),
                };
                let s = call(ctx, t, &prompt, None).await;
                let label = if i == 0 { format!("Answer · {}", t.model) } else { format!("Review {i} · {}", t.model) };
                let s = push(ctx, &mut steps, s, if i == 0 { "answer" } else { "review" }, label, None);
                if s.error.is_some() || ctx.stopped() {
                    break;
                }
                prev = Some((s.model.clone(), s.text.clone()));
            }
            final_text = prev.map(|(_, t)| t);
        }
        Mode::Structured => {
            let schema: serde_json::Value = serde_json::from_str(r.schema.as_deref().unwrap_or(""))
                .map_err(|e| AppError::Invalid(format!("The schema is not valid JSON: {e}")))?;
            let mut sys = structured::system_prompt(&schema);
            if let Some(p) = &ctx.system {
                sys = format!("{p}\n\n{sys}");
            }
            let t = &r.targets[0];
            let mut prompt = r.prompt.clone();
            for attempt_no in 1..=2 {
                let mut s = call(ctx, t, &prompt, Some(&sys)).await;
                let mut errors: Vec<String> = Vec::new();
                if s.error.is_none() {
                    match structured::extract_json(&s.text) {
                        Some(v) => {
                            errors = structured::validate(&schema, &v);
                            if errors.is_empty() {
                                let pretty = serde_json::to_string_pretty(&v).unwrap_or_default();
                                s.note = Some(join_note(s.note.take(), "Valid JSON that matches the schema."));
                                s.text = pretty.clone();
                                final_text = Some(pretty);
                            }
                        }
                        None => errors.push("The reply contains no JSON.".into()),
                    }
                    if !errors.is_empty() {
                        s.note = Some(join_note(s.note.take(), &format!("Validation failed: {}", errors.join("; "))));
                    }
                }
                let failed_call = s.error.is_some();
                let previous = s.text.clone();
                push(ctx, &mut steps, s, "structured", format!("Attempt {attempt_no} · {}", t.model), None);
                if final_text.is_some() || failed_call || ctx.stopped() {
                    break;
                }
                prompt = structured::retry_prompt(&r.prompt, &previous, &errors);
            }
        }
        Mode::Chunked => {
            let t = &r.targets[0];
            let d = providers::def(&t.provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
            let ctx_tokens = gateway::cached_context(ctx.app, d, &t.model);
            let inst_tokens = pricing::estimate_tokens(&r.prompt) + pricing::estimate_tokens(ctx.system.as_deref().unwrap_or(""));
            let parts = split_text(r.long_input.as_deref().unwrap_or(""), chunk_chars(ctx_tokens, inst_tokens));
            if parts.len() > MAX_CHUNKS {
                return Err(AppError::Invalid(format!(
                    "The text needs {} parts for {} (limit {MAX_CHUNKS}). Use a model with a larger context.",
                    parts.len(),
                    t.model
                )));
            }
            if parts.len() == 1 {
                let s = call(ctx, t, &format!("{}\n\n<text>\n{}\n</text>", r.prompt, parts[0]), None).await;
                let s = push(ctx, &mut steps, s, "answer", format!("Whole text · {}", t.model), None);
                final_text = s.error.is_none().then(|| s.text.clone());
            } else {
                let n = parts.len();
                let mut results = Vec::new();
                for (i, part) in parts.iter().enumerate() {
                    if ctx.stopped() {
                        break;
                    }
                    let s = call(ctx, t, &chunk_prompt(&r.prompt, part, i + 1, n), None).await;
                    let s = push(ctx, &mut steps, s, "chunk", format!("Part {} of {n}", i + 1), None);
                    if s.error.is_some() {
                        return Ok((steps, None));
                    }
                    results.push(s.text);
                }
                if results.len() == n && !ctx.stopped() {
                    let merge = chunk_merge_prompt(&r.prompt, &results);
                    let note = format!("Chunked: {n} parts processed separately; links between parts can be missed.");
                    if pricing::estimate_tokens(&merge) + 4_096 > ctx_tokens {
                        let joined: Vec<String> = results.iter().enumerate().map(|(i, t)| format!("Part {}:\n{t}", i + 1)).collect();
                        let text = joined.join("\n\n");
                        let s = Step {
                            provider_id: t.provider_id.clone(),
                            model: t.model.clone(),
                            text: text.clone(),
                            note: Some(format!("{note} The partial results were too long to merge with this model, so they are listed in order.")),
                            ..Default::default()
                        };
                        push(ctx, &mut steps, s, "merge", "Combined (not merged)".into(), None);
                        final_text = Some(text);
                    } else {
                        let mut s = call(ctx, t, &merge, None).await;
                        s.note = Some(join_note(s.note.take(), &note));
                        let s = push(ctx, &mut steps, s, "merge", format!("Merged · {}", t.model), None);
                        final_text = s.error.is_none().then(|| s.text.clone());
                    }
                }
            }
        }
    }
    Ok((steps, final_text))
}

fn join_note(a: Option<String>, b: &str) -> String {
    match a {
        Some(a) if !a.is_empty() => format!("{a} · {b}"),
        _ => b.to_string(),
    }
}

#[tauri::command]
pub async fn multi_run(app: AppHandle, request: MultiRequest, on_event: Channel<Step>) -> AppResult<MultiResult> {
    check_request(&request).map_err(AppError::Invalid)?;
    let est = estimate_inner(&app, &request)?;
    if est.over_budget {
        return Err(AppError::Invalid(format!(
            "This run (~${:.4}) would exceed the monthly budget (${:.2} spent of ${:.2}).",
            est.total_est_cost_usd,
            est.budget.spent_usd,
            est.budget.limit_usd.unwrap_or(0.0)
        )));
    }
    let (system, local_first) = {
        let db = app.state::<Db>();
        (system_for(&db, &request)?, router::on(&db, "localFirst.enabled"))
    };
    let run_id = if request.run_id.is_empty() { new_id() } else { request.run_id.clone() };
    let cancel = Arc::new(AtomicBool::new(false));
    runs().lock().unwrap_or_else(|e| e.into_inner()).insert(run_id.clone(), cancel.clone());
    let ctx = Ctx {
        app: &app,
        conv: request.conversation_id.clone().unwrap_or_default(),
        system,
        allow_sensitive: request.allow_sensitive,
        use_fallback: request.use_fallback,
        confirmed_cloud: request.confirmed_cloud,
        local_first,
        mode: request.mode.label(),
        cancel,
        events: on_event,
    };
    let result = execute(&ctx, &request).await;
    runs().lock().unwrap_or_else(|e| e.into_inner()).remove(&run_id);
    let (steps, final_text) = result?;
    let total = steps.iter().filter_map(|s| s.cost_usd).sum();
    let _ = app.state::<Db>().audit("multi.run", &format!("{} · {} steps · ${total:.4}", request.mode.label(), steps.len()));
    Ok(MultiResult { run_id, steps, total_cost_usd: total, final_text })
}

// ---------- Local Prompt Improver (F55) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Improved {
    pub text: String,
    pub provider_id: String,
    pub model: String,
    pub note: Option<String>,
}

pub const IMPROVER_SYSTEM: &str = "You improve prompts before they are sent to another AI model. Rewrite the user's draft so it is clear, specific and complete: state the goal, the context given, constraints and the desired output format. Keep the user's intent, facts and language. Do not answer the prompt. Output only the rewritten prompt.";

/// Rewrites a draft prompt with a local model. Cloud models are refused, so
/// improving a prompt never spends cloud tokens or sends the draft out.
#[tauri::command]
pub async fn prompt_improve(app: AppHandle, text: String, provider_id: Option<String>, model: Option<String>) -> AppResult<Improved> {
    let draft = text.trim();
    if draft.is_empty() {
        return Err(AppError::Invalid("Write a draft first.".into()));
    }
    if draft.chars().count() > 20_000 {
        return Err(AppError::Invalid("The draft is too long to improve (20,000 characters max).".into()));
    }
    let target = match (provider_id, model) {
        (Some(p), Some(m)) if !p.is_empty() && !m.is_empty() => Target { provider_id: p, model: m },
        _ => {
            let c = router::candidates(&app)
                .into_iter()
                .find(|c| c.kind == Kind::Local && c.available)
                .ok_or_else(|| AppError::Invalid("No local model found. Start Ollama or LM Studio, then open the model picker once.".into()))?;
            Target { provider_id: c.provider_id, model: c.model }
        }
    };
    let kind = router::kind_of(&app.state::<Db>(), &target.key());
    if kind != Some(Kind::Local) && kind != Some(Kind::Mock) {
        return Err(AppError::Invalid("The Prompt Improver runs on local models only.".into()));
    }
    let o = gateway::one_shot_detailed(&app, "", &target.provider_id, &target.model, Some(IMPROVER_SYSTEM), draft, false)
        .await
        .map_err(|e| AppError::Invalid(e.message()))?;
    scoring::record_quiet(
        &app.state::<Db>(),
        &RunRecord {
            id: new_id(),
            provider_id: target.provider_id.clone(),
            model: target.model.clone(),
            mode: "improve".into(),
            latency_ms: o.latency_ms,
            input_tokens: o.usage.input_tokens,
            output_tokens: o.usage.output_tokens,
            cost_usd: o.cost_usd,
            ok: true,
            error: None,
        },
    );
    let out = o.text.trim().trim_matches('"').trim().to_string();
    if out.is_empty() {
        return Err(AppError::Invalid("The model returned nothing.".into()));
    }
    Ok(Improved {
        text: out,
        note: (kind == Some(Kind::Mock)).then(|| "Test adapter: the mock does not really rewrite prompts.".to_string()),
        provider_id: target.provider_id,
        model: target.model,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(mode: Mode, n: usize) -> MultiRequest {
        MultiRequest {
            run_id: String::new(),
            mode,
            prompt: "question".into(),
            targets: (0..n).map(|i| Target { provider_id: "mock".into(), model: format!("m{i}") }).collect(),
            judge: None,
            rounds: None,
            review_prompt: None,
            schema: None,
            long_input: None,
            persona_id: None,
            conversation_id: None,
            allow_sensitive: false,
            use_fallback: false,
            confirmed_cloud: false,
        }
    }

    #[test]
    fn split_respects_limit_and_keeps_text() {
        let text = "Para one is short.\n\nPara two has two sentences. Second sentence here!\n\n".to_string() + &"x".repeat(250);
        let parts = split_text(&text, 60);
        assert!(parts.iter().all(|p| p.chars().count() <= 60), "{parts:?}");
        let joined: String = parts.concat().chars().filter(|c| !c.is_whitespace()).collect();
        let original: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        assert_eq!(joined, original, "no characters lost or reordered");
        // Everything fits: one part.
        assert_eq!(split_text("a\n\nb", 1000), vec!["a\n\nb".to_string()]);
        assert!(split_text("   ", 100).is_empty());
        // Multi-byte text is cut on character boundaries.
        let parts = split_text(&"é".repeat(120), 50);
        assert_eq!(parts.len(), 3);
    }

    #[test]
    fn sentences_split_on_terminators() {
        assert_eq!(sentences("A b. C d? E!"), vec!["A b.", "C d?", "E!"]);
        assert_eq!(sentences("v1.2 is out. Yes"), vec!["v1.2 is out.", "Yes"]);
    }

    #[test]
    fn chunk_size_scales_with_context() {
        assert_eq!(chunk_chars(8_192, 0), (4_096 * 3 / 5) * 4);
        assert_eq!(chunk_chars(1_000, 0), 256 * 4, "never below the floor");
        assert!(chunk_chars(200_000, 100) > chunk_chars(8_192, 100));
    }

    #[test]
    fn request_shapes() {
        assert!(check_request(&req(Mode::Compare, 2)).is_ok());
        assert!(check_request(&req(Mode::Compare, 5)).is_err());
        assert!(check_request(&req(Mode::Blind, 3)).is_err());
        assert!(check_request(&req(Mode::Consensus, 3)).is_err(), "needs a merger");
        let mut c = req(Mode::Consensus, 3);
        c.judge = Some(c.targets[0].clone());
        assert!(check_request(&c).is_ok());
        let mut d = req(Mode::Debate, 2);
        d.rounds = Some(9);
        assert!(check_request(&d).is_err());
        assert!(check_request(&req(Mode::Structured, 1)).is_err(), "needs a schema");
        let mut e = req(Mode::Compare, 2);
        e.prompt = "  ".into();
        assert!(check_request(&e).is_err());
    }

    #[test]
    fn planned_call_counts() {
        let ctx = |_: &Target| 32_000;
        assert_eq!(plan_calls(&req(Mode::Compare, 3), 0, &ctx).len(), 3);
        let mut d = req(Mode::Debate, 2);
        d.rounds = Some(3);
        d.judge = Some(d.targets[0].clone());
        assert_eq!(plan_calls(&d, 0, &ctx).len(), 7);
        let mut c = req(Mode::Consensus, 2);
        c.judge = Some(c.targets[1].clone());
        assert_eq!(plan_calls(&c, 0, &ctx).len(), 3);
        let mut k = req(Mode::Chunked, 1);
        k.long_input = Some("word. ".repeat(60_000));
        let calls = plan_calls(&k, 0, &ctx);
        assert!(calls.len() > 2, "several parts plus a merge");
        k.long_input = Some("short".into());
        assert_eq!(plan_calls(&k, 0, &ctx).len(), 1);
    }

    #[test]
    fn prompts_include_context() {
        let p = debate_prompt("Q?", "Model A", "Model B", Some("B said this"), 2, 3);
        assert!(p.contains("B said this") && p.contains("round 2 of 3"));
        let m = merge_prompt("Q?", &[("x".into(), "one".into()), ("y".into(), "two".into())]);
        assert!(m.contains("Answer 2 (y)") && m.contains("Disagreements:"));
        assert!(review_prompt("Q", "ans", "x", DEFAULT_REVIEW_PROMPT).contains("<answer>\nans\n</answer>"));
        assert!(chunk_prompt("Summarize", "body", 2, 5).contains("part 2 of 5"));
    }
}
