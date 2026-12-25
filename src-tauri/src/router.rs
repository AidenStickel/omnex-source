//! Smart AI Router (4.9, feature 51), Automatic Fallback (52) and Local-First
//! Mode (53). Every decision is made by fixed rules — no model is asked:
//!
//! 1. User rules (Settings → Multi-AI), in order: the first rule whose keyword
//!    appears in the prompt and whose target is usable wins.
//! 2. Otherwise: models whose context fits the prompt, allowed by policy
//!    (offline switch, project offline-only), local-only when Local-First is
//!    on and a local model exists, cheapest estimated cost first, then the
//!    larger context. The mock adapter is used only when nothing else is.
//!
//! Settings: `router.rules` (JSON list of rules), `fallback.order` (JSON list
//! of "provider::model"), `fallback.enabled`, `fallback.crossKind`,
//! `localFirst.enabled` ("1" = on).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::gateway::{self, ModelCache};
use crate::pricing::{self, Price};
use crate::providers::{self, Kind, ProviderError};
use crate::storage::Db;

fn yes() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub name: String,
    /// Words or phrases; a trailing `*` matches any ending ("summar*").
    pub keywords: Vec<String>,
    /// "provider::model"
    pub target: String,
    #[serde(default = "yes")]
    pub enabled: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub provider_id: String,
    pub provider_label: String,
    pub model: String,
    pub kind: Kind,
    pub context_tokens: u64,
    pub price: Option<Price>,
    pub available: bool,
}

impl Candidate {
    pub fn key(&self) -> String {
        key(&self.provider_id, &self.model)
    }
}

pub fn key(provider_id: &str, model: &str) -> String {
    format!("{provider_id}::{model}")
}

pub fn split_key(k: &str) -> Option<(&str, &str)> {
    k.split_once("::").filter(|(p, m)| !p.is_empty() && !m.is_empty())
}

#[derive(Clone, Copy, Debug)]
pub struct RouteOpts {
    pub local_first: bool,
    pub cloud_allowed: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RouteChoice {
    pub provider_id: String,
    pub model: String,
    pub kind: Kind,
    pub reason: String,
    pub rule: Option<String>,
    /// Local-First is on and only a cloud model fits: ask the user first.
    pub needs_confirm: bool,
    pub est_cost_usd: Option<f64>,
}

/// Rough task class from keywords (shown in the reason; "summarize" prefers
/// larger contexts on ties).
pub fn classify(prompt: &str) -> &'static str {
    let p = prompt.to_lowercase();
    let any = |ws: &[&str]| ws.iter().any(|w| keyword_hit(&p, w));
    if p.contains("```") || any(&["code", "function", "bug", "compile", "stack trace", "regex", "sql", "python", "rust", "javascript", "typescript"]) {
        "code"
    } else if any(&["translate", "translation"]) {
        "translate"
    } else if any(&["summarize", "summarise", "summary", "tl;dr", "tldr"]) {
        "summarize"
    } else {
        "general"
    }
}

/// Whole-word (or prefix with `*`) match of `kw` in already-lowercased text.
pub fn keyword_hit(text_lower: &str, kw: &str) -> bool {
    let k = kw.trim().to_lowercase();
    let (k, prefix) = match k.strip_suffix('*') {
        Some(s) => (s.to_string(), true),
        None => (k, false),
    };
    if k.is_empty() {
        return false;
    }
    let word = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_');
    let mut from = 0;
    while let Some(pos) = text_lower[from..].find(&k) {
        let start = from + pos;
        let end = start + k.len();
        let before = text_lower[..start].chars().next_back();
        let after = text_lower[end..].chars().next();
        let left_ok = !word(before) || !word(k.chars().next());
        let right_ok = prefix || !word(after) || !word(k.chars().next_back());
        if left_ok && right_ok {
            return true;
        }
        from = start + k.chars().next().map_or(1, char::len_utf8);
    }
    false
}

/// Context a model needs for `est` input tokens (20% margin + room to answer).
pub fn needed_context(est: u64) -> u64 {
    est + est / 5 + 1_024
}

fn est_cost(c: &Candidate, est: u64) -> Option<f64> {
    c.price.map(|p| pricing::cost(p, est, 500))
}

/// Picks a model for `prompt`. Pure function of its inputs (without learned results).
#[cfg(test)]
pub fn route(prompt: &str, cands: &[Candidate], rules: &[Rule], opts: RouteOpts) -> Result<RouteChoice, String> {
    route_with(prompt, cands, rules, opts, None)
}

fn by_cost(a: &Candidate, b: &Candidate, est: u64, summarize: bool) -> std::cmp::Ordering {
    let ca = est_cost(a, est).unwrap_or(f64::INFINITY);
    let cb = est_cost(b, est).unwrap_or(f64::INFINITY);
    let by_cost = ca.partial_cmp(&cb).unwrap_or(std::cmp::Ordering::Equal);
    let by_ctx = b.context_tokens.cmp(&a.context_tokens);
    if summarize { by_ctx.then(by_cost) } else { by_cost.then(by_ctx) }
}

/// N185: `route` with what the router learned from results (`learned` = the results and the target
/// pass rate). Your rules still win first. Among the models that fit, cheapest first, the first one
/// that hasn't failed its last two checks for this job type and isn't trusted-but-below-target wins.
/// With Local-First on, a cloud model is reached only after every local one failed, and needs your OK.
pub fn route_with(prompt: &str, cands: &[Candidate], rules: &[Rule], opts: RouteOpts, learned: Option<(&crate::route_learn::Stats, f64)>) -> Result<RouteChoice, String> {
    let est = pricing::estimate_tokens(prompt);
    let lower = prompt.to_lowercase();
    let task = classify(prompt);
    let fits = |c: &Candidate| c.available && c.context_tokens >= needed_context(est);
    let allowed = |c: &Candidate| c.kind != Kind::Cloud || opts.cloud_allowed;
    let mut skipped: Vec<String> = Vec::new();

    for r in rules.iter().filter(|r| r.enabled) {
        let Some(hit) = r.keywords.iter().find(|k| keyword_hit(&lower, k)) else { continue };
        match cands.iter().find(|c| c.key() == r.target) {
            Some(c) if fits(c) && allowed(c) => {
                return Ok(RouteChoice {
                    provider_id: c.provider_id.clone(),
                    model: c.model.clone(),
                    kind: c.kind,
                    reason: format!("Rule \"{}\" matched \"{}\"", r.name, hit.trim()),
                    rule: Some(r.name.clone()),
                    needs_confirm: false,
                    est_cost_usd: est_cost(c, est),
                });
            }
            Some(c) if !allowed(c) => skipped.push(format!("rule \"{}\" skipped: cloud is blocked", r.name)),
            Some(_) => skipped.push(format!("rule \"{}\" skipped: model unavailable or too small", r.name)),
            None => skipped.push(format!("rule \"{}\" skipped: model not found", r.name)),
        }
    }

    let pool: Vec<&Candidate> = cands.iter().filter(|c| fits(c) && allowed(c)).collect();
    let real: Vec<&Candidate> = pool.iter().copied().filter(|c| c.kind != Kind::Mock).collect();
    let (mut list, mut why, mut needs_confirm) = if real.is_empty() {
        (pool.clone(), "only the test adapter is available".to_string(), false)
    } else if opts.local_first {
        let local: Vec<&Candidate> = real.iter().copied().filter(|c| c.kind == Kind::Local).collect();
        if local.is_empty() {
            (real.clone(), "Local-First: no local model fits, so a cloud model needs your OK".to_string(), true)
        } else {
            (local, "Local-First".to_string(), false)
        }
    } else {
        (real.clone(), "cheapest model that fits".to_string(), false)
    };
    if list.is_empty() {
        return Err(if cands.is_empty() {
            "No models known yet. Open Connections or the model picker once so Omnex can list them.".to_string()
        } else {
            format!("No usable model fits this prompt (~{est} tokens).")
        });
    }
    let summarize = task == "summarize";
    list.sort_by(|a, b| by_cost(a, b, est, summarize));
    let mut c = list[0];
    if let Some((stats, target)) = learned
        && c.kind != Kind::Mock
    {
        let mut order: Vec<&Candidate> = list.clone();
        if opts.local_first && !needs_confirm {
            let mut cloud: Vec<&Candidate> = real.iter().copied().filter(|c| c.kind == Kind::Cloud).collect();
            cloud.sort_by(|a, b| by_cost(a, b, est, summarize));
            order.extend(cloud);
        }
        let keys: Vec<(String, String)> = order.iter().map(|c| (c.key(), c.model.clone())).collect();
        if let Some((i, line)) = crate::route_learn::pick(&keys, task, stats, target) {
            c = order[i];
            why = line;
            needs_confirm = opts.local_first && c.kind == Kind::Cloud;
        }
    }
    if c.kind != Kind::Cloud {
        needs_confirm = false;
    }
    if !skipped.is_empty() {
        why = format!("{why}; {}", skipped.join("; "));
    }
    Ok(RouteChoice {
        provider_id: c.provider_id.clone(),
        model: c.model.clone(),
        kind: c.kind,
        reason: format!("Auto ({task}): {why}"),
        rule: None,
        needs_confirm,
        est_cost_usd: est_cost(c, est),
    })
}

/// The cheapest candidate whose context fits `est_tokens` (Cost Optimization, 54).
/// The mock adapter is skipped unless it is the only option.
pub fn cheapest(cands: &[Candidate], est_tokens: u64, cloud_allowed: bool) -> Option<(&Candidate, Option<f64>)> {
    let ok: Vec<&Candidate> = cands
        .iter()
        .filter(|c| c.available && c.context_tokens >= needed_context(est_tokens) && (c.kind != Kind::Cloud || cloud_allowed))
        .collect();
    let real: Vec<&Candidate> = ok.iter().copied().filter(|c| c.kind != Kind::Mock).collect();
    let pool = if real.is_empty() { ok } else { real };
    pool.into_iter()
        .map(|c| (c, est_cost(c, est_tokens)))
        .min_by(|a, b| a.1.unwrap_or(f64::INFINITY).partial_cmp(&b.1.unwrap_or(f64::INFINITY)).unwrap_or(std::cmp::Ordering::Equal))
}

// ---------- fallback (52) ----------

/// True for failures a different model may get past: rate limits, usage
/// limits and outages. Auth and bad-request errors are not retried.
pub fn fallback_worthy(e: &ProviderError) -> bool {
    matches!(e, ProviderError::RateLimited { .. } | ProviderError::Transient(_))
}

/// Same test on an error message as shown in chat (`ProviderError::message`).
pub fn fallback_worthy_text(msg: &str) -> bool {
    let m = msg.trim_start();
    m.starts_with("Rate limited") || m.starts_with("Temporary provider error") || m.to_lowercase().contains("usage limit")
}

fn class(k: Kind) -> u8 {
    if k == Kind::Cloud { 1 } else { 0 }
}

/// Next model to try after `failed` failed. Walks the user's order starting
/// after the failed entry (wrapping), skipping models already tried, models
/// of unknown kind, cloud models when cloud is not allowed, and — unless
/// `cross_kind` — any switch between local and cloud.
pub fn next_fallback(
    order: &[String],
    failed: &str,
    failed_kind: Kind,
    kind_of: &dyn Fn(&str) -> Option<Kind>,
    cloud_allowed: bool,
    cross_kind: bool,
    tried: &[String],
) -> Option<String> {
    let n = order.len();
    if n == 0 {
        return None;
    }
    let start = order.iter().position(|k| k == failed).map(|i| i + 1).unwrap_or(0);
    (0..n).map(|i| &order[(start + i) % n]).find(|k| {
        if *k == failed || tried.contains(k) {
            return false;
        }
        let Some(kind) = kind_of(k) else { return false };
        if kind == Kind::Cloud && !cloud_allowed {
            return false;
        }
        cross_kind || class(kind) == class(failed_kind)
    }).cloned()
}

// ---------- settings + app state ----------

pub fn on(db: &Db, key: &str) -> bool {
    db.setting_get(key).ok().flatten().as_deref() == Some("1")
}

pub fn rules(db: &Db) -> Vec<Rule> {
    db.setting_get("router.rules").ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

pub fn fallback_order(db: &Db) -> Vec<String> {
    db.setting_get("fallback.order").ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

/// Cloud allowed for this conversation (offline switch, project offline-only).
pub fn cloud_allowed(db: &Db, conversation_id: &str) -> bool {
    !gateway::offline(db) && !crate::context::project_offline_only(db, conversation_id).unwrap_or(true)
}

/// Kind of a "provider::model" key, using the configured endpoint.
pub fn kind_of(db: &Db, k: &str) -> Option<Kind> {
    let (p, m) = split_key(k)?;
    let d = providers::def(p)?;
    Some(providers::effective_kind(d, &gateway::endpoint(db, d), m))
}

/// Models Omnex knows about: listed models (cached from the pickers), the
/// mock models, and any model named in router rules or the fallback order.
pub fn candidates(app: &AppHandle) -> Vec<Candidate> {
    let db = app.state::<Db>();
    let cache: Vec<(String, Vec<providers::ModelInfo>)> = app
        .state::<ModelCache>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        // 5.12 (CHAT-31): a model list older than the cache lifetime no longer proves the server is up.
        .filter(|(_, (at, _))| at.elapsed() < gateway::MODEL_CACHE_TTL)
        .map(|(k, (_, m))| (k.clone(), m.clone()))
        .collect();
    // 5.12 (CHAT-31): keys saved under accounts count (gateway::key_for), and a provider the last status
    // check found not running or signed out (CLI bridges, local servers) is not available.
    let has_key = |d: &providers::ProviderDef| {
        (!d.needs_key || gateway::key_for(&db, d).map(|k| k.is_some()).unwrap_or(false)) && gateway::last_available(d.id) != Some(false)
    };
    let mut out: Vec<Candidate> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for d in providers::active() {
        let ep = gateway::endpoint(&db, d);
        let models = if d.kind == Kind::Mock {
            providers::mock_models()
        } else {
            cache.iter().find(|(id, _)| id == d.id).map(|(_, m)| m.clone()).unwrap_or_default()
        };
        for m in models {
            let kind = providers::effective_kind(d, &ep, &m.id);
            if seen.insert(key(d.id, &m.id)) {
                out.push(Candidate {
                    provider_id: d.id.into(),
                    provider_label: d.label.into(),
                    price: pricing::price(&db, d.id, &m.id, kind),
                    context_tokens: m.context_tokens.unwrap_or(d.default_context),
                    model: m.id,
                    kind,
                    available: has_key(d),
                });
            }
        }
    }
    let configured: Vec<String> = rules(&db).into_iter().map(|r| r.target).chain(fallback_order(&db)).collect();
    for k in configured {
        let Some((p, m)) = split_key(&k) else { continue };
        let Some(d) = providers::def(p) else { continue };
        if d.kind == Kind::Mock || !seen.insert(k.clone()) {
            continue;
        }
        let kind = providers::effective_kind(d, &gateway::endpoint(&db, d), m);
        out.push(Candidate {
            provider_id: d.id.into(),
            provider_label: d.label.into(),
            model: m.into(),
            kind,
            context_tokens: gateway::cached_context(app, d, m),
            price: pricing::price(&db, d.id, m, kind),
            available: has_key(d),
        });
    }
    out
}

// ---------- commands ----------

#[tauri::command]
pub fn router_pick(app: AppHandle, prompt: String, conversation_id: Option<String>) -> AppResult<RouteChoice> {
    let db = app.state::<Db>();
    let conv = conversation_id.unwrap_or_default();
    let opts = RouteOpts { local_first: on(&db, "localFirst.enabled"), cloud_allowed: cloud_allowed(&db, &conv) };
    // N185: learn from results unless you turned it off.
    let learned = crate::route_learn::enabled(&db).then(|| (crate::route_learn::load(&db), crate::route_learn::target(&db)));
    let choice = route_with(&prompt, &candidates(&app), &rules(&db), opts, learned.as_ref().map(|(s, t)| (s, *t))).map_err(AppError::Invalid)?;
    let _ = db.audit("router.pick", &format!("{}::{} ({})", choice.provider_id, choice.model, choice.reason));
    Ok(choice)
}

#[tauri::command]
pub fn router_candidates(app: AppHandle) -> Vec<Candidate> {
    candidates(&app)
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FallbackTarget {
    pub provider_id: String,
    pub model: String,
    pub note: String,
}

/// Chat fallback: given a failed answer's error text, the model to retry on
/// (or None when fallback is off, the error is not retryable, or no model fits).
#[tauri::command]
pub fn fallback_next(
    app: AppHandle,
    provider_id: String,
    model: String,
    conversation_id: Option<String>,
    error: String,
    tried: Option<Vec<String>>,
) -> AppResult<Option<FallbackTarget>> {
    let db = app.state::<Db>();
    if !on(&db, "fallback.enabled") || !fallback_worthy_text(&error) {
        return Ok(None);
    }
    let failed = key(&provider_id, &model);
    let Some(failed_kind) = kind_of(&db, &failed) else { return Ok(None) };
    let conv = conversation_id.unwrap_or_default();
    let next = next_fallback(
        &fallback_order(&db),
        &failed,
        failed_kind,
        &|k| kind_of(&db, k),
        cloud_allowed(&db, &conv),
        on(&db, "fallback.crossKind"),
        &tried.unwrap_or_default(),
    );
    Ok(next.and_then(|k| {
        let (p, m) = split_key(&k)?;
        Some(FallbackTarget { provider_id: p.into(), model: m.into(), note: format!("Answered by {m} after {model} failed") })
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cand(p: &str, m: &str, kind: Kind, ctx: u64, price: Option<(f64, f64)>) -> Candidate {
        Candidate {
            provider_id: p.into(),
            provider_label: p.into(),
            model: m.into(),
            kind,
            context_tokens: ctx,
            price: price.map(|(i, o)| Price { input_per_m: i, output_per_m: o }),
            available: true,
        }
    }

    fn pool() -> Vec<Candidate> {
        vec![
            cand("mock", "mock-claude-style", Kind::Mock, 32_000, Some((0.0, 0.0))),
            cand("ollama", "llama3.2", Kind::Local, 8_192, Some((0.0, 0.0))),
            cand("anthropic", "claude-opus-5-5", Kind::Cloud, 200_000, Some((4.0, 20.0))),
            cand("anthropic", "claude-haiku-5-5", Kind::Cloud, 200_000, Some((0.1, 0.5))),
            cand("openai", "gpt-x", Kind::Cloud, 128_000, None),
        ]
    }

    const OPEN: RouteOpts = RouteOpts { local_first: false, cloud_allowed: true };

    #[test]
    fn keywords_match_whole_words_and_prefixes() {
        assert!(keyword_hit("please translate this", "translate"));
        assert!(!keyword_hit("untranslated text", "translate"));
        assert!(keyword_hit("summarizing now", "summar*"));
        assert!(!keyword_hit("barcode", "code"));
        assert!(keyword_hit("fix my c++ code.", "c++"));
        assert!(!keyword_hit("anything", "  "));
        assert_eq!(classify("```rust\nfn main(){}\n```"), "code");
        assert_eq!(classify("Please translate to French"), "translate");
        assert_eq!(classify("hello"), "general");
    }

    #[test]
    fn rule_wins_when_target_is_usable() {
        let rules = vec![Rule { name: "Code".into(), keywords: vec!["code".into()], target: "anthropic::claude-opus-5-5".into(), enabled: true }];
        let c = route("review this code", &pool(), &rules, OPEN).unwrap();
        assert_eq!(c.model, "claude-opus-5-5");
        assert_eq!(c.rule.as_deref(), Some("Code"));
        // Disabled rules are ignored.
        let off = vec![Rule { enabled: false, ..rules[0].clone() }];
        assert_eq!(route("review this code", &pool(), &off, OPEN).unwrap().model, "llama3.2");
        // Cloud blocked: rule skipped, falls through to local.
        let c = route("review this code", &pool(), &rules, RouteOpts { local_first: false, cloud_allowed: false }).unwrap();
        assert_eq!(c.model, "llama3.2");
        assert!(c.reason.contains("cloud is blocked"));
    }

    #[test]
    fn default_prefers_cheapest_fitting_and_skips_mock() {
        // Short prompt: free local model wins over cloud; mock is never picked when real models exist.
        assert_eq!(route("hi", &pool(), &[], OPEN).unwrap().model, "llama3.2");
        // Too long for the 8k local model: cheapest priced cloud model wins; unknown price ranks last.
        let long = "word ".repeat(9_000);
        let c = route(&long, &pool(), &[], OPEN).unwrap();
        assert_eq!(c.model, "claude-haiku-5-5");
        assert!(c.est_cost_usd.is_some());
        // Only mock available.
        let only_mock = vec![pool()[0].clone()];
        assert_eq!(route("hi", &only_mock, &[], OPEN).unwrap().provider_id, "mock");
        assert!(route("hi", &[], &[], OPEN).is_err());
    }

    #[test]
    fn local_first_needs_confirmation_for_cloud() {
        let lf = RouteOpts { local_first: true, cloud_allowed: true };
        let c = route("hi", &pool(), &[], lf).unwrap();
        assert_eq!((c.model.as_str(), c.needs_confirm), ("llama3.2", false));
        let long = "word ".repeat(9_000);
        let c = route(&long, &pool(), &[], lf).unwrap();
        assert_eq!(c.kind, Kind::Cloud);
        assert!(c.needs_confirm);
        // A rule naming a cloud model counts as allowed by the user.
        let rules = vec![Rule { name: "Opus".into(), keywords: vec!["deep".into()], target: "anthropic::claude-opus-5-5".into(), enabled: true }];
        let c = route("deep question", &pool(), &rules, lf).unwrap();
        assert!(!c.needs_confirm && c.kind == Kind::Cloud);
    }

    fn fails(key: &str, job: &str, n: i64) -> Vec<crate::route_learn::Evidence> {
        (0..n).map(|i| crate::route_learn::Evidence { key: key.into(), job: job.into(), pass: false, weight: 1.0, strong: true, at: i }).collect()
    }

    #[test]
    fn learned_results_no_data_changes_nothing() {
        let s = crate::route_learn::Stats::new();
        for p in ["hi", "fix this rust function", &"word ".repeat(9_000)] {
            assert_eq!(route_with(p, &pool(), &[], OPEN, Some((&s, 0.8))).unwrap().model, route(p, &pool(), &[], OPEN).unwrap().model);
        }
        let c = route_with("fix this rust function", &pool(), &[], OPEN, Some((&s, 0.8))).unwrap();
        assert_eq!(c.reason, "Auto (code): Learned: no code results for llama3.2 yet");
    }

    #[test]
    fn hard_jobs_stop_going_to_a_model_that_fails_them() {
        // The home model failed its code checks: code moves up one level; other jobs stay home.
        let s = crate::route_learn::stats(&fails("ollama::llama3.2", "code", 30));
        let c = route_with("fix this rust function", &pool(), &[], OPEN, Some((&s, 0.8))).unwrap();
        assert_eq!(c.model, "claude-haiku-5-5", "the next level up by price");
        assert!(c.reason.contains("llama3.2 failed its last 2 code checks"), "{}", c.reason);
        assert!(!c.reason.contains('\n'), "one line");
        assert_eq!(route_with("hello there", &pool(), &[], OPEN, Some((&s, 0.8))).unwrap().model, "llama3.2");
        // Local-First: the cloud model is reached only with your OK.
        let lf = RouteOpts { local_first: true, cloud_allowed: true };
        let c = route_with("fix this rust function", &pool(), &[], lf, Some((&s, 0.8))).unwrap();
        assert_eq!((c.kind, c.needs_confirm), (Kind::Cloud, true));
        // Cloud blocked: nothing else fits, so the failing home model is still the only real choice.
        let shut = RouteOpts { local_first: false, cloud_allowed: false };
        assert_eq!(route_with("fix this rust function", &pool(), &[], shut, Some((&s, 0.8))).unwrap().model, "llama3.2");
        // Your rules still win.
        let rules = vec![Rule { name: "Home".into(), keywords: vec!["rust".into()], target: "ollama::llama3.2".into(), enabled: true }];
        assert_eq!(route_with("fix this rust function", &pool(), &rules, OPEN, Some((&s, 0.8))).unwrap().model, "llama3.2");
    }

    #[test]
    fn cheapest_capable() {
        let p = pool();
        let (c, cost) = cheapest(&p, 100, true).unwrap();
        assert_eq!((c.model.as_str(), cost), ("llama3.2", Some(0.0)));
        let (c, _) = cheapest(&p, 20_000, true).unwrap();
        assert_eq!(c.model, "claude-haiku-5-5");
        let (c, _) = cheapest(&p, 20_000, false).unwrap();
        assert_eq!(c.provider_id, "mock", "cloud blocked: only the 32k mock fits");
    }

    #[test]
    fn fallback_order_rules() {
        let order: Vec<String> = ["anthropic::a", "openai::b", "ollama::c", "anthropic::d"].iter().map(|s| s.to_string()).collect();
        let kind = |k: &str| -> Option<Kind> {
            match k.split("::").next() {
                Some("ollama") => Some(Kind::Local),
                Some("anthropic") | Some("openai") => Some(Kind::Cloud),
                _ => None,
            }
        };
        // Next after the failed entry.
        assert_eq!(next_fallback(&order, "anthropic::a", Kind::Cloud, &kind, true, false, &[]).as_deref(), Some("openai::b"));
        // Skips local (no cross-kind) and wraps around.
        assert_eq!(next_fallback(&order, "openai::b", Kind::Cloud, &kind, true, false, &[]).as_deref(), Some("anthropic::d"));
        assert_eq!(next_fallback(&order, "anthropic::d", Kind::Cloud, &kind, true, false, &[]).as_deref(), Some("anthropic::a"));
        // Cross-kind allowed.
        assert_eq!(next_fallback(&order, "openai::b", Kind::Cloud, &kind, true, true, &[]).as_deref(), Some("ollama::c"));
        // A local failure never moves to cloud without cross-kind; cloud blocked even with it.
        assert_eq!(next_fallback(&order, "ollama::c", Kind::Local, &kind, true, false, &[]), None);
        assert_eq!(next_fallback(&order, "ollama::c", Kind::Local, &kind, false, true, &[]), None);
        // Failed model not in the list: start from the top; tried ones are skipped.
        assert_eq!(next_fallback(&order, "openai::zzz", Kind::Cloud, &kind, true, false, &["anthropic::a".into()]).as_deref(), Some("openai::b"));
        assert_eq!(next_fallback(&[], "x::y", Kind::Cloud, &kind, true, true, &[]), None);
    }

    #[test]
    fn fallback_error_classes() {
        assert!(fallback_worthy(&ProviderError::RateLimited { message: "x".into(), retry_after_secs: None }));
        assert!(fallback_worthy(&ProviderError::Transient("503".into())));
        assert!(!fallback_worthy(&ProviderError::Auth("401".into())));
        assert!(!fallback_worthy(&ProviderError::Invalid("400".into())));
        assert!(fallback_worthy_text("Temporary provider error: Simulated provider error"));
        assert!(fallback_worthy_text("Rate limited (retry in 3s): slow down"));
        assert!(!fallback_worthy_text("Authentication failed: bad key"));
    }
}
