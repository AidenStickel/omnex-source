//! Prices and spending controls (backlog 36, 93).
//!
//! Claude prices: Anthropic first-party list prices per 1M tokens, from the
//! Claude API reference cached 2026-11-03. Other cloud providers: no built-in
//! prices (they change often); users enter them in Settings as
//! `price.<provider>.<model>` = "input,output" per 1M tokens. Local and mock
//! models cost $0.

use chrono::{Datelike, Local, TimeZone};
use serde::Serialize;

use crate::error::AppResult;
use crate::providers::Kind;
use crate::storage::Db;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Price {
    pub input_per_m: f64,
    pub output_per_m: f64,
}

const CLAUDE: &[(&str, f64, f64)] = &[
    ("claude-fable-5-2", 8.0, 40.0),
    ("claude-mythos-5-2", 8.0, 40.0),
    ("claude-fable-5-1", 10.0, 50.0),
    ("claude-fable-5", 10.0, 50.0),
    ("claude-opus-5-5", 4.0, 20.0),
    ("claude-opus-5", 5.0, 25.0),
    ("claude-opus-4-8", 5.0, 25.0),
    ("claude-opus-4-7", 5.0, 25.0),
    ("claude-opus-4-6", 5.0, 25.0),
    ("claude-sonnet-5-5", 2.0, 10.0),
    ("claude-sonnet-5", 2.0, 10.0),
    ("claude-sonnet-4-6", 3.0, 15.0),
    ("claude-haiku-5-5", 0.10, 0.50),
    ("claude-haiku-4-5", 1.0, 5.0),
    // 5.12 (CHAT-16): earlier models the API still serves (list prices).
    ("claude-opus-4-5", 5.0, 25.0),
    ("claude-opus-4-1", 15.0, 75.0),
    ("claude-opus-4-0", 15.0, 75.0),
    ("claude-opus-4", 15.0, 75.0),
    ("claude-sonnet-4-5", 3.0, 15.0),
    ("claude-sonnet-4-0", 3.0, 15.0),
    ("claude-sonnet-4", 3.0, 15.0),
    ("claude-3-7-sonnet", 3.0, 15.0),
    ("claude-3-5-haiku", 0.80, 4.0),
];

/// 5.12 (CHAT-16): a model id without its snapshot date (`claude-sonnet-4-5-20250929` -> `claude-sonnet-4-5`)
/// or `-latest` alias, so dated ids from /v1/models match the table.
pub fn base_model_id(model: &str) -> &str {
    let m = model.strip_suffix("-latest").unwrap_or(model);
    match m.rsplit_once('-') {
        Some((head, tail)) if tail.len() == 8 && tail.bytes().all(|b| b.is_ascii_digit()) => head,
        _ => m,
    }
}

fn claude_price(model: &str) -> Option<Price> {
    let id = base_model_id(model);
    CLAUDE.iter().find(|(m, _, _)| *m == model || *m == id).map(|&(_, i, o)| Price { input_per_m: i, output_per_m: o })
}

/// Built-in Claude prices (model, (input, output) per 1M tokens).
pub fn claude_prices() -> impl Iterator<Item = (&'static str, (f64, f64))> {
    CLAUDE.iter().map(|&(m, i, o)| (m, (i, o)))
}

pub fn price(db: &Db, provider_id: &str, model: &str, kind: Kind) -> Option<Price> {
    if kind != Kind::Cloud {
        return Some(Price { input_per_m: 0.0, output_per_m: 0.0 });
    }
    if let Ok(Some(v)) = db.setting_get(&format!("price.{provider_id}.{model}"))
        && let Some((a, b)) = v.split_once(',')
        && let (Ok(i), Ok(o)) = (a.trim().parse::<f64>(), b.trim().parse::<f64>())
    {
        return Some(Price { input_per_m: i, output_per_m: o });
    }
    // OmniRoute routes to free/low-cost upstreams; $0 unless the user sets prices.
    if provider_id == "omniroute" {
        return Some(Price { input_per_m: 0.0, output_per_m: 0.0 });
    }
    if provider_id == "anthropic" {
        return claude_price(model);
    }
    // 4.9: live OpenRouter prices, then the built-in catalog (F50).
    if provider_id == "openrouter" {
        return crate::usage::openrouter_price(db, model);
    }
    crate::usage::catalog_price(provider_id, model)
}

pub fn cost(p: Price, input_tokens: u64, output_tokens: u64) -> f64 {
    (input_tokens as f64 * p.input_per_m + output_tokens as f64 * p.output_per_m) / 1_000_000.0
}

/// Rough token estimate: ~4 characters per token (deterministic, no tokenizer).
pub fn estimate_tokens(text: &str) -> u64 {
    (text.chars().count() as u64).div_ceil(4)
}

pub fn month_start_ms() -> i64 {
    let now = Local::now();
    Local
        .with_ymd_and_hms(now.year(), now.month(), 1, 0, 0, 0)
        .single()
        .map(|d| d.timestamp_millis())
        .unwrap_or(0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetStatus {
    pub limit_usd: Option<f64>,
    pub spent_usd: f64,
    pub unpriced_requests: i64,
    pub month_start: i64,
}

pub const DEFAULT_BUDGET_USD: f64 = 5.0;

pub fn budget_limit(db: &Db) -> Option<f64> {
    match db.setting_get("budget.monthlyUsd").ok().flatten() {
        None => Some(DEFAULT_BUDGET_USD),
        Some(v) if v.trim().is_empty() || v.trim() == "none" => None,
        Some(v) => v.trim().parse::<f64>().ok().filter(|x| *x >= 0.0),
    }
}

pub fn budget_status(db: &Db) -> AppResult<BudgetStatus> {
    let start = month_start_ms();
    let (spent, unpriced) = db.month_spend(start)?;
    Ok(BudgetStatus { limit_usd: budget_limit(db), spent_usd: spent, unpriced_requests: unpriced, month_start: start })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_and_local_prices() {
        let db = Db::open_in_memory().unwrap();
        let p = price(&db, "anthropic", "claude-opus-5-5", Kind::Cloud).unwrap();
        assert_eq!((p.input_per_m, p.output_per_m), (4.0, 20.0));
        assert!((cost(p, 1_000_000, 100_000) - 6.0).abs() < 1e-9);
        assert_eq!(price(&db, "ollama", "llama3", Kind::Local).unwrap().input_per_m, 0.0);
        assert!(price(&db, "openai", "some-model", Kind::Cloud).is_none());
        db.setting_set("price.openai.some-model", "1.5, 6").unwrap();
        assert_eq!(price(&db, "openai", "some-model", Kind::Cloud).unwrap().output_per_m, 6.0);
    }

    #[test]
    fn dated_claude_ids_are_priced() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(base_model_id("claude-sonnet-4-5-20250929"), "claude-sonnet-4-5");
        assert_eq!(base_model_id("claude-3-5-haiku-latest"), "claude-3-5-haiku");
        assert_eq!(base_model_id("claude-opus-5-5"), "claude-opus-5-5");
        let p = price(&db, "anthropic", "claude-sonnet-4-5-20250929", Kind::Cloud).unwrap();
        assert_eq!((p.input_per_m, p.output_per_m), (3.0, 15.0));
        assert_eq!(price(&db, "anthropic", "claude-opus-4-1-20250805", Kind::Cloud).unwrap().output_per_m, 75.0);
        assert!(price(&db, "anthropic", "claude-unknown-9", Kind::Cloud).is_none());
    }

    #[test]
    fn budget_defaults_and_none() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(budget_limit(&db), Some(DEFAULT_BUDGET_USD));
        db.setting_set("budget.monthlyUsd", "none").unwrap();
        assert_eq!(budget_limit(&db), None);
        db.setting_set("budget.monthlyUsd", "12.5").unwrap();
        assert_eq!(budget_limit(&db), Some(12.5));
    }
}
