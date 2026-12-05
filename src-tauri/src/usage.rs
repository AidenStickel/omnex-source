//! Usage and cost (release 4.9): price catalog (F50) with live OpenRouter
//! prices, usage report (35, 92, 94, 95, 99), forecast (F51), savings report
//! (98), price comparison (96), subscriptions (91) with renewal reminders,
//! pre-send cost preview (F52), per-task cost caps (F53) and CSV export (100).
//! Deterministic SQL and arithmetic only; no AI calls.

use std::collections::BTreeMap;

use chrono::{Datelike, Local, TimeZone, Timelike};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::pricing::{self, Price};
use crate::providers::Kind;
use crate::storage::{Db, new_id, now_ms};

// ---------- price catalog (F50) ----------

#[derive(Deserialize, Default)]
struct CatalogProvider {
    #[serde(default)]
    source: String,
    #[serde(default)]
    models: BTreeMap<String, [f64; 2]>,
    /// 5.12: announced price changes, (YYYY-MM-DD, input, output) per model; each applies from its date.
    #[serde(default)]
    steps: BTreeMap<String, Vec<(String, f64, f64)>>,
}

impl CatalogProvider {
    /// The price in effect on `today` (YYYY-MM-DD): the base price, or the latest step on or before it.
    fn price_on(&self, model: &str, today: &str) -> Option<[f64; 2]> {
        let base = *self.models.get(model)?;
        let stepped = self.steps.get(model).and_then(|s| s.iter().filter(|(d, _, _)| d.as_str() <= today).max_by(|a, b| a.0.cmp(&b.0)).map(|&(_, i, o)| [i, o]));
        Some(stepped.unwrap_or(base))
    }
}

fn today_ymd() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

#[derive(Deserialize, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionPreset {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub monthly_usd: f64,
    #[serde(default)]
    pub source: String,
}

#[derive(Deserialize, Default)]
struct Catalog {
    #[serde(default)]
    checked: String,
    #[serde(default)]
    providers: BTreeMap<String, CatalogProvider>,
    #[serde(default)]
    subscriptions: Vec<SubscriptionPreset>,
}

fn catalog() -> &'static Catalog {
    static C: std::sync::OnceLock<Catalog> = std::sync::OnceLock::new();
    C.get_or_init(|| serde_json::from_str(include_str!("price_catalog.json")).unwrap_or_default())
}

/// 5.12 (CORE-34): the catalog's models for a provider, newest-looking names first (empty if none).
pub fn catalog_models(provider_id: &str) -> Vec<String> {
    let mut v: Vec<String> = catalog().providers.get(provider_id).map(|p| p.models.keys().cloned().collect()).unwrap_or_default();
    v.sort_by(|a, b| b.cmp(a));
    v
}

/// Built-in catalog price for a non-Anthropic provider model.
pub fn catalog_price(provider_id: &str, model: &str) -> Option<Price> {
    catalog().providers.get(provider_id)?.price_on(model, &today_ymd()).map(|p| Price { input_per_m: p[0], output_per_m: p[1] })
}

const OPENROUTER_CACHE: &str = "pricing.openrouter";

/// Live OpenRouter price cached by `price_refresh_openrouter` (per 1M tokens).
pub fn openrouter_price(db: &Db, model: &str) -> Option<Price> {
    let raw = db.setting_get(OPENROUTER_CACHE).ok().flatten()?;
    let m: BTreeMap<String, [f64; 2]> = serde_json::from_str(&raw).ok()?;
    m.get(model).map(|p| Price { input_per_m: p[0], output_per_m: p[1] })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceRow {
    pub provider_id: String,
    pub model: String,
    pub input_per_m: f64,
    pub output_per_m: f64,
    /// "built-in" | "override" | "openrouter" | "claude"
    pub source: String,
    pub checked: String,
    /// Official pricing page the built-in price came from.
    pub source_url: String,
}

/// Model Price Comparison (96): every known price, cheapest first.
#[tauri::command]
pub fn price_catalog(db: State<'_, Db>) -> AppResult<Vec<PriceRow>> {
    let mut rows: Vec<PriceRow> = Vec::new();
    let checked = catalog().checked.clone();
    let today = today_ymd();
    for (pid, p) in &catalog().providers {
        for model in p.models.keys() {
            let Some(v) = p.price_on(model, &today) else { continue };
            rows.push(PriceRow { provider_id: pid.clone(), model: model.clone(), input_per_m: v[0], output_per_m: v[1], source: "built-in".into(), checked: checked.clone(), source_url: p.source.clone() });
        }
    }
    for (model, (i, o)) in pricing::claude_prices() {
        if !rows.iter().any(|r| r.provider_id == "anthropic" && r.model == model) {
            rows.push(PriceRow { provider_id: "anthropic".into(), model: model.into(), input_per_m: i, output_per_m: o, source: "claude".into(), checked: "2026-11-03".into(), source_url: "https://docs.claude.com/en/docs/about-claude/pricing".into() });
        }
    }
    // User overrides win and are shown as such.
    for (k, v) in db.settings_with_prefix("price.")? {
        let rest = &k["price.".len()..];
        let Some((pid, model)) = rest.split_once('.') else { continue };
        let Some((a, b)) = v.split_once(',') else { continue };
        let (Ok(i), Ok(o)) = (a.trim().parse::<f64>(), b.trim().parse::<f64>()) else { continue };
        rows.retain(|r| !(r.provider_id == pid && r.model == model));
        rows.push(PriceRow { provider_id: pid.into(), model: model.into(), input_per_m: i, output_per_m: o, source: "override".into(), checked: String::new(), source_url: String::new() });
    }
    if let Some(raw) = db.setting_get(OPENROUTER_CACHE)?
        && let Ok(m) = serde_json::from_str::<BTreeMap<String, [f64; 2]>>(&raw)
    {
        for (model, v) in m.into_iter().take(400) {
            rows.push(PriceRow { provider_id: "openrouter".into(), model, input_per_m: v[0], output_per_m: v[1], source: "openrouter".into(), checked: String::new(), source_url: "https://openrouter.ai/models".into() });
        }
    }
    rows.sort_by(|a, b| (a.input_per_m + a.output_per_m).partial_cmp(&(b.input_per_m + b.output_per_m)).unwrap_or(std::cmp::Ordering::Equal));
    Ok(rows)
}

/// Parses OpenRouter's public models list into per-1M prices.
pub fn parse_openrouter(json: &serde_json::Value) -> BTreeMap<String, [f64; 2]> {
    let mut out = BTreeMap::new();
    for m in json.get("data").and_then(|d| d.as_array()).into_iter().flatten() {
        let id = m.get("id").and_then(|v| v.as_str());
        let pr = m.get("pricing");
        let num = |k: &str| pr.and_then(|p| p.get(k)).and_then(|v| v.as_str().map(String::from).or_else(|| v.as_f64().map(|f| f.to_string()))).and_then(|s| s.parse::<f64>().ok());
        if let (Some(id), Some(i), Some(o)) = (id, num("prompt"), num("completion"))
            && i >= 0.0
            && o >= 0.0
        {
            out.insert(id.to_string(), [round6(i * 1_000_000.0), round6(o * 1_000_000.0)]);
        }
    }
    out
}

fn round6(v: f64) -> f64 {
    (v * 1_000_000.0).round() / 1_000_000.0
}

/// Refreshes OpenRouter prices from its public models API (no key needed).
#[tauri::command]
pub async fn price_refresh_openrouter(app: AppHandle) -> AppResult<usize> {
    let db = app.state::<Db>();
    if crate::gateway::offline(&db) {
        return Err(AppError::Invalid("Offline mode is on.".into()));
    }
    let resp = crate::providers::http()
        .get("https://openrouter.ai/api/v1/models")
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| AppError::Invalid(format!("Couldn't reach OpenRouter: {e}")))?;
    let v: serde_json::Value = resp.json().await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let m = parse_openrouter(&v);
    if m.is_empty() {
        return Err(AppError::Invalid("OpenRouter returned no prices.".into()));
    }
    db.setting_set(OPENROUTER_CACHE, &serde_json::to_string(&m).unwrap_or_default())?;
    db.setting_set("pricing.openrouterAt", &now_ms().to_string())?;
    Ok(m.len())
}

// ---------- usage report ----------

/// (conversation, provider, model, kind, input, output, cost, priced, time).
type EventRow = (Option<String>, String, String, String, i64, i64, f64, bool, i64);

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ModelRow {
    pub provider_id: String,
    pub model: String,
    pub kind: String,
    pub requests: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
    pub unpriced: i64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NamedCost {
    pub id: String,
    pub name: String,
    pub requests: i64,
    pub tokens: i64,
    pub cost_usd: f64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DayPoint {
    pub day: String,
    pub requests: i64,
    pub tokens: i64,
    pub cost_usd: f64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Forecast {
    pub month_spent_usd: f64,
    pub projected_usd: f64,
    pub budget_usd: Option<f64>,
    pub over_budget: bool,
    pub days_elapsed: u32,
    pub days_in_month: u32,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Savings {
    pub local_input_tokens: i64,
    pub local_output_tokens: i64,
    pub reference: Option<String>,
    pub saved_usd: f64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageReport {
    pub from: i64,
    pub to: i64,
    pub requests: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
    pub unpriced: i64,
    pub models: Vec<ModelRow>,
    pub projects: Vec<NamedCost>,
    pub conversations: Vec<NamedCost>,
    pub daily: Vec<DayPoint>,
    /// heatmap[weekday 0=Mon..6=Sun][hour 0..23] = requests
    pub heatmap: Vec<Vec<i64>>,
    pub forecast: Forecast,
    pub savings: Savings,
    pub subscriptions_monthly_usd: f64,
}

fn local_day(ms: i64) -> String {
    Local.timestamp_millis_opt(ms).single().map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

fn days_in_month(y: i32, m: u32) -> u32 {
    let (ny, nm) = if m == 12 { (y + 1, 1) } else { (y, m + 1) };
    let first = chrono::NaiveDate::from_ymd_opt(y, m, 1).expect("date");
    let next = chrono::NaiveDate::from_ymd_opt(ny, nm, 1).expect("date");
    (next - first).num_days() as u32
}

/// Projected month-end spend from the month-to-date trend (F51), without last month's numbers.
#[cfg(test)]
pub fn project_month(spent: f64, now: chrono::DateTime<Local>) -> (f64, u32, u32) {
    project_month_with(spent, now, None)
}

/// 5.12 (USE-37): for the first three days the trend is blended with last month's daily average
/// (when there is one), so a few dollars in the first hours don't project to 60 times that.
/// Without last month's numbers the trend counts at least two days.
pub fn project_month_with(spent: f64, now: chrono::DateTime<Local>, last_month_daily: Option<f64>) -> (f64, u32, u32) {
    let dim = days_in_month(now.year(), now.month());
    let elapsed_days = (now.day() as f64 - 1.0) + (now.hour() as f64 + now.minute() as f64 / 60.0) / 24.0;
    let projected = match last_month_daily {
        Some(daily) if elapsed_days < 3.0 => {
            let w = (elapsed_days / 3.0).clamp(0.0, 1.0);
            let trend = spent / elapsed_days.max(0.5) * dim as f64;
            let history = spent + daily * (dim as f64 - elapsed_days).max(0.0);
            w * trend + (1.0 - w) * history
        }
        Some(_) => spent / elapsed_days * dim as f64,
        None => spent / elapsed_days.max(2.0) * dim as f64,
    };
    (projected.max(spent), now.day(), dim)
}

impl Db {
    pub fn settings_with_prefix(&self, prefix: &str) -> AppResult<Vec<(String, String)>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT key, value FROM settings WHERE key LIKE ?1 || '%'")?;
            let rows = st.query_map([prefix], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn usage_report(&self, from: i64, to: i64) -> AppResult<UsageReport> {
        let mut rep = UsageReport { from, to, heatmap: vec![vec![0; 24]; 7], ..Default::default() };
        let events: Vec<EventRow> = self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT conversation_id, provider_id, model, kind, COALESCE(input_tokens,0), COALESCE(output_tokens,0), COALESCE(cost_usd,0), priced, created_at
                 FROM usage_events WHERE created_at >= ?1 AND created_at < ?2",
            )?;
            let rows = st
                .query_map(params![from, to], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get::<_, i64>(7)? != 0, r.get(8)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;
        let conv_info: BTreeMap<String, (String, String, String)> = self.with_conn(|c| {
            let mut st = c.prepare("SELECT c.id, c.title, p.id, p.name FROM conversations c JOIN projects p ON p.id = c.project_id")?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?))))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows.into_iter().collect())
        })?;
        let mut models: BTreeMap<(String, String), ModelRow> = BTreeMap::new();
        let mut projects: BTreeMap<String, NamedCost> = BTreeMap::new();
        let mut convs: BTreeMap<String, NamedCost> = BTreeMap::new();
        let mut daily: BTreeMap<String, DayPoint> = BTreeMap::new();
        for (conv, pid, model, kind, inp, out, cost, priced, at) in &events {
            rep.requests += 1;
            rep.input_tokens += inp;
            rep.output_tokens += out;
            rep.cost_usd += cost;
            if !priced {
                rep.unpriced += 1;
            }
            let m = models.entry((pid.clone(), model.clone())).or_insert_with(|| ModelRow { provider_id: pid.clone(), model: model.clone(), kind: kind.clone(), ..Default::default() });
            m.requests += 1;
            m.input_tokens += inp;
            m.output_tokens += out;
            m.cost_usd += cost;
            if !priced {
                m.unpriced += 1;
            }
            if let Some(cid) = conv
                && let Some((title, proj_id, proj_name)) = conv_info.get(cid)
            {
                let p = projects.entry(proj_id.clone()).or_insert_with(|| NamedCost { id: proj_id.clone(), name: proj_name.clone(), ..Default::default() });
                p.requests += 1;
                p.tokens += inp + out;
                p.cost_usd += cost;
                let cv = convs.entry(cid.clone()).or_insert_with(|| NamedCost { id: cid.clone(), name: title.clone(), ..Default::default() });
                cv.requests += 1;
                cv.tokens += inp + out;
                cv.cost_usd += cost;
            }
            let d = daily.entry(local_day(*at)).or_insert_with(|| DayPoint { day: local_day(*at), ..Default::default() });
            d.requests += 1;
            d.tokens += inp + out;
            d.cost_usd += cost;
            if let Some(t) = Local.timestamp_millis_opt(*at).single() {
                rep.heatmap[t.weekday().num_days_from_monday() as usize][t.hour() as usize] += 1;
            }
        }
        rep.models = models.into_values().collect();
        rep.models.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal).then(b.requests.cmp(&a.requests)));
        rep.projects = projects.into_values().collect();
        rep.projects.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal).then(b.tokens.cmp(&a.tokens)));
        rep.conversations = convs.into_values().collect();
        rep.conversations.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal).then(b.tokens.cmp(&a.tokens)));
        rep.conversations.truncate(20);
        rep.daily = daily.into_values().collect();

        // Forecast (F51): month to date, regardless of the selected range.
        let month = pricing::month_start_ms();
        let spent: f64 = self.with_conn(|c| Ok(c.query_row("SELECT COALESCE(SUM(cost_usd),0) FROM usage_events WHERE created_at >= ?1", [month], |r| r.get(0))?))?;
        // 5.12 (USE-37): last month's daily average steadies the first days' forecast.
        let now = Local::now();
        let (py, pm) = if now.month() == 1 { (now.year() - 1, 12) } else { (now.year(), now.month() - 1) };
        let prev_start = Local.with_ymd_and_hms(py, pm, 1, 0, 0, 0).single().map(|d| d.timestamp_millis()).unwrap_or(month);
        let (prev_spent, prev_n): (f64, i64) = self.with_conn(|c| Ok(c.query_row("SELECT COALESCE(SUM(cost_usd),0), COUNT(*) FROM usage_events WHERE created_at >= ?1 AND created_at < ?2", [prev_start, month], |r| Ok((r.get(0)?, r.get(1)?)))?))?;
        let last_daily = (prev_n > 0).then(|| prev_spent / days_in_month(py, pm) as f64);
        let (projected, elapsed, dim) = project_month_with(spent, now, last_daily);
        let budget = pricing::budget_limit(self);
        rep.forecast = Forecast { month_spent_usd: spent, projected_usd: projected, budget_usd: budget, over_budget: budget.is_some_and(|b| projected > b), days_elapsed: elapsed, days_in_month: dim };

        // Savings (98): local tokens priced at the most-used cloud model.
        let reference = rep.models.iter().filter(|m| m.kind == "cloud").max_by_key(|m| m.input_tokens + m.output_tokens).map(|m| (m.provider_id.clone(), m.model.clone()));
        let (li, lo) = rep.models.iter().filter(|m| m.kind == "local").fold((0, 0), |a, m| (a.0 + m.input_tokens, a.1 + m.output_tokens));
        let mut sv = Savings { local_input_tokens: li, local_output_tokens: lo, ..Default::default() };
        if let Some((pid, model)) = reference
            && let Some(p) = pricing::price(self, &pid, &model, Kind::Cloud)
        {
            sv.saved_usd = pricing::cost(p, li as u64, lo as u64);
            sv.reference = Some(format!("{pid}/{model}"));
        }
        rep.savings = sv;
        rep.subscriptions_monthly_usd = self.subscriptions()?.iter().filter(|s| s.active).map(|s| s.monthly_usd).sum();
        Ok(rep)
    }

    /// Cost Per Conversation (94).
    pub fn conversation_cost(&self, id: &str) -> AppResult<(f64, i64, i64)> {
        self.with_conn(|c| {
            Ok(c.query_row(
                "SELECT COALESCE(SUM(cost_usd),0), COALESCE(SUM(COALESCE(input_tokens,0)+COALESCE(output_tokens,0)),0), COUNT(*) FROM usage_events WHERE conversation_id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?)
        })
    }
}

/// Range: "month" (this month), "30d", "7d", "all", or "custom" with from/to ms.
pub(crate) fn range(kind: &str, from: Option<i64>, to: Option<i64>) -> (i64, i64) {
    let now = now_ms();
    match kind {
        "7d" => (now - 7 * 86_400_000, now + 1),
        "30d" => (now - 30 * 86_400_000, now + 1),
        "all" => (0, now + 1),
        "custom" => (from.unwrap_or(0), to.unwrap_or(now + 1)),
        _ => (pricing::month_start_ms(), now + 1),
    }
}

#[tauri::command]
pub fn usage_report(db: State<'_, Db>, range_kind: String, from: Option<i64>, to: Option<i64>) -> AppResult<UsageReport> {
    let (f, t) = range(&range_kind, from, to);
    db.usage_report(f, t)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvCost {
    pub cost_usd: f64,
    pub tokens: i64,
    pub requests: i64,
}

#[tauri::command]
pub fn conversation_cost(db: State<'_, Db>, conversation_id: String) -> AppResult<ConvCost> {
    let (cost_usd, tokens, requests) = db.conversation_cost(&conversation_id)?;
    Ok(ConvCost { cost_usd, tokens, requests })
}

// ---------- pre-send cost preview (F52) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CostPreview {
    pub input_tokens: u64,
    pub cost_usd: Option<f64>,
    pub cheaper: Option<(String, String, f64)>,
}

/// Estimated cost of sending `chars` characters of context to a model
/// (~4 chars/token, plus 500 output tokens), and a cheaper same-provider model.
#[tauri::command]
pub fn cost_preview(db: State<'_, Db>, provider_id: String, model: String, chars: u64) -> CostPreview {
    let tokens = chars.div_ceil(4);
    let kind = crate::providers::def(&provider_id).map(|d| d.kind).unwrap_or(Kind::Cloud);
    let price = pricing::price(&db, &provider_id, &model, kind);
    let cost = price.map(|p| pricing::cost(p, tokens, 500));
    let mut cheaper = None;
    if let (Some(c), Some(p)) = (cost, catalog().providers.get(&provider_id).map(|p| &p.models)) {
        let best = p
            .iter()
            .filter(|(m, _)| *m != &model)
            .map(|(m, v)| (m.clone(), pricing::cost(Price { input_per_m: v[0], output_per_m: v[1] }, tokens, 500)))
            .filter(|(_, x)| *x < c * 0.6)
            .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        cheaper = best.map(|(m, x)| (provider_id.clone(), m, x));
    }
    CostPreview { input_tokens: tokens, cost_usd: cost, cheaper }
}

// ---------- subscriptions (91) ----------

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub monthly_usd: f64,
    /// Day of the month it renews (1–31), if known.
    pub renews_day: Option<u32>,
    pub active: bool,
    pub notes: String,
}

impl Db {
    pub fn subscriptions(&self) -> AppResult<Vec<Subscription>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, name, provider, monthly_usd, renews_day, active, notes FROM subscriptions ORDER BY monthly_usd DESC, name")?;
            let rows = st
                .query_map([], |r| {
                    Ok(Subscription {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        provider: r.get(2)?,
                        monthly_usd: r.get(3)?,
                        renews_day: r.get::<_, Option<i64>>(4)?.map(|d| d as u32),
                        active: r.get::<_, i64>(5)? != 0,
                        notes: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn subscription_save(&self, s: &Subscription) -> AppResult<Subscription> {
        let name: String = s.name.trim().chars().take(60).collect();
        if name.is_empty() || !(0.0..=100_000.0).contains(&s.monthly_usd) {
            return Err(AppError::Invalid("Give the subscription a name and a monthly price.".into()));
        }
        let id = if s.id.is_empty() { new_id() } else { s.id.clone() };
        let day = s.renews_day.filter(|d| (1..=31).contains(d)).map(|d| d as i64);
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO subscriptions (id, name, provider, monthly_usd, renews_day, active, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, provider=excluded.provider, monthly_usd=excluded.monthly_usd,
                   renews_day=excluded.renews_day, active=excluded.active, notes=excluded.notes, updated_at=excluded.updated_at",
                params![id, name, s.provider, s.monthly_usd, day, s.active as i64, s.notes.chars().take(300).collect::<String>(), now_ms()],
            )?;
            Ok(())
        })?;
        Ok(Subscription { id, name, renews_day: day.map(|d| d as u32), ..s.clone() })
    }
}

#[tauri::command]
pub fn subscription_list(db: State<'_, Db>) -> AppResult<Vec<Subscription>> {
    db.subscriptions()
}

#[tauri::command]
pub fn subscription_save(db: State<'_, Db>, sub: Subscription) -> AppResult<Subscription> {
    db.subscription_save(&sub)
}

#[tauri::command]
pub fn subscription_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    db.with_conn(|c| {
        c.execute("DELETE FROM subscriptions WHERE id = ?1", [id])?;
        Ok(())
    })
}

/// Presets from the price catalog (Claude, ChatGPT, Gemini plans).
#[tauri::command]
pub fn subscription_presets() -> Vec<SubscriptionPreset> {
    catalog().subscriptions.clone()
}

/// Daily: "X renews tomorrow" reminder, once per subscription per renewal.
pub fn tick(db: &Db) {
    let tomorrow = Local::now() + chrono::Duration::days(1);
    let stamp = tomorrow.format("%Y-%m-%d").to_string();
    let dim = days_in_month(tomorrow.year(), tomorrow.month());
    let Ok(subs) = db.subscriptions() else { return };
    for s in subs.into_iter().filter(|s| s.active) {
        let Some(d) = s.renews_day else { continue };
        // A renewal day past the month's end renews on its last day.
        if d.min(dim) != tomorrow.day() {
            continue;
        }
        let key = format!("subs.reminded.{}", s.id);
        if db.setting_get(&key).ok().flatten().as_deref() == Some(stamp.as_str()) {
            continue;
        }
        let _ = db.setting_set(&key, &stamp);
        crate::notify::push("info", &format!("{} renews tomorrow", s.name), &format!("${:.2} will be charged ({}).", s.monthly_usd, s.provider), None, None);
    }
}

// ---------- per-task cost cap (F53) ----------

impl Db {
    pub fn task_cost_cap(&self, task_id: &str) -> AppResult<Option<f64>> {
        self.with_conn(|c| Ok(c.query_row("SELECT cost_cap_usd FROM tasks WHERE id = ?1", [task_id], |r| r.get::<_, Option<f64>>(0)).optional()?.flatten()))
    }

    /// What a task has cost so far (its attempts' tokens at its model's price).
    pub fn task_spent(&self, task_id: &str, provider_id: &str, model: &str) -> AppResult<f64> {
        let (i, o): (i64, i64) = self.with_conn(|c| {
            Ok(c.query_row(
                "SELECT COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0) FROM task_attempts WHERE task_id = ?1",
                [task_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?)
        })?;
        let kind = crate::providers::def(provider_id).map(|d| d.kind).unwrap_or(Kind::Cloud);
        Ok(pricing::price(self, provider_id, model, kind).map(|p| pricing::cost(p, i as u64, o as u64)).unwrap_or(0.0))
    }
}

/// True when this send would push the task past its cap (needs approval).
pub fn over_cap(cap: Option<f64>, spent: f64, next_estimate: Option<f64>) -> bool {
    matches!(cap, Some(c) if spent + next_estimate.unwrap_or(0.0) > c)
}

#[tauri::command]
pub fn task_set_cost_cap(db: State<'_, Db>, task_id: String, cap_usd: Option<f64>) -> AppResult<()> {
    if cap_usd.is_some_and(|c| !(0.0..=10_000.0).contains(&c)) {
        return Err(AppError::Invalid("Use a cap between $0 and $10,000.".into()));
    }
    db.with_conn(|c| {
        c.execute("UPDATE tasks SET cost_cap_usd = ?2 WHERE id = ?1", params![task_id, cap_usd])?;
        Ok(())
    })
}

#[tauri::command]
pub fn task_cost(db: State<'_, Db>, task_id: String) -> AppResult<(f64, Option<f64>)> {
    let (pid, model): (String, String) = db.with_conn(|c| Ok(c.query_row("SELECT provider_id, model FROM tasks WHERE id = ?1", [&task_id], |r| Ok((r.get(0)?, r.get(1)?)))?))?;
    Ok((db.task_spent(&task_id, &pid, &model)?, db.task_cost_cap(&task_id)?))
}

// ---------- export (100) ----------

pub fn report_csv(rep: &UsageReport) -> String {
    let q = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let mut out = String::from("section,name,provider,model,requests,input_tokens,output_tokens,cost_usd\n");
    for m in &rep.models {
        out.push_str(&format!("model,{},{},{},{},{},{},{:.6}\n", q(&format!("{}/{}", m.provider_id, m.model)), q(&m.provider_id), q(&m.model), m.requests, m.input_tokens, m.output_tokens, m.cost_usd));
    }
    for p in &rep.projects {
        out.push_str(&format!("project,{},,,{},{},,{:.6}\n", q(&p.name), p.requests, p.tokens, p.cost_usd));
    }
    for c in &rep.conversations {
        out.push_str(&format!("conversation,{},,,{},{},,{:.6}\n", q(&c.name), c.requests, c.tokens, c.cost_usd));
    }
    for d in &rep.daily {
        out.push_str(&format!("day,{},,,{},{},,{:.6}\n", d.day, d.requests, d.tokens, d.cost_usd));
    }
    out.push_str(&format!("total,,,,{},{},{},{:.6}\n", rep.requests, rep.input_tokens, rep.output_tokens, rep.cost_usd));
    out
}

/// Saves the report as CSV where the user chooses. Returns the path.
#[tauri::command]
pub async fn usage_export_csv(app: AppHandle, range_kind: String, from: Option<i64>, to: Option<i64>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let (f, t) = range(&range_kind, from, to);
    let csv = report_csv(&app.state::<Db>().usage_report(f, t)?);
    let name = format!("omnex-usage-{}.csv", Local::now().format("%Y-%m-%d"));
    let Some(path) = app.dialog().file().set_file_name(&name).add_filter("CSV", &["csv"]).blocking_save_file() else { return Ok(None) };
    let p = path.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    std::fs::write(&p, csv)?;
    Ok(Some(p.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[allow(clippy::too_many_arguments)]
    fn event(db: &Db, conv: Option<&str>, pid: &str, model: &str, kind: &str, i: i64, o: i64, cost: f64, at: i64) {
        db.with_conn(|c| {
            c.execute(
                "INSERT INTO usage_events (conversation_id, provider_id, model, kind, input_tokens, output_tokens, cost_usd, priced, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,1,?8)",
                params![conv, pid, model, kind, i, o, cost, at],
            )?;
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn catalog_price_steps_apply_from_their_date() {
        // 5.12 (CHAT-15): gemini-4-carbon rose to $4/$20 on 2026-12-01.
        let g = &catalog().providers["gemini"];
        assert_eq!(g.price_on("gemini-4-carbon", "2026-12-05"), Some([4.0, 20.0]));
        assert_eq!(g.price_on("gemini-4-argon", "2026-12-05"), Some([4.0, 20.0]));
        // gemini-3.8-flash steps up on 2027-01-01.
        assert_eq!(g.price_on("gemini-3.8-flash", "2026-12-31"), Some([0.75, 3.75]));
        assert_eq!(g.price_on("gemini-3.8-flash", "2027-01-01"), Some([1.50, 7.50]));
        assert_eq!(g.price_on("no-such-model", "2027-01-01"), None);
    }

    #[test]
    fn report_aggregates_models_projects_days_and_savings() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Client A").unwrap();
        let c = db.conversation_create_in(&p.id, "anthropic", "claude-sonnet-5-5").unwrap();
        let now = now_ms();
        event(&db, Some(&c.id), "anthropic", "claude-sonnet-5-5", "cloud", 1_000_000, 100_000, 3.0, now - 1000);
        event(&db, Some(&c.id), "anthropic", "claude-sonnet-5-5", "cloud", 500_000, 0, 1.0, now - 500);
        event(&db, None, "ollama", "llama3", "local", 1_000_000, 1_000_000, 0.0, now - 100);
        let r = db.usage_report(0, now + 1).unwrap();
        assert_eq!(r.requests, 3);
        assert!((r.cost_usd - 4.0).abs() < 1e-9);
        assert_eq!(r.models[0].model, "claude-sonnet-5-5");
        assert_eq!(r.projects[0].name, "Client A");
        assert!((r.projects[0].cost_usd - 4.0).abs() < 1e-9);
        assert_eq!(r.conversations.len(), 1);
        assert_eq!(r.heatmap.iter().flatten().sum::<i64>(), 3);
        // 1M local in + 1M local out at Sonnet 5.5 ($2/$10) = $12 saved.
        assert_eq!(r.savings.reference.as_deref(), Some("anthropic/claude-sonnet-5-5"));
        assert!((r.savings.saved_usd - 12.0).abs() < 1e-9);
        let csv = report_csv(&r);
        assert!(csv.starts_with("section,") && csv.contains("project,\"Client A\"") && csv.contains("total,,,,3,"));
    }

    #[test]
    fn forecast_and_caps() {
        let t = Local.with_ymd_and_hms(2026, 11, 16, 0, 0, 0).single().unwrap();
        let (proj, day, dim) = project_month(15.0, t);
        assert_eq!((day, dim), (16, 30));
        assert!((proj - 30.0).abs() < 1e-6, "15 days in, $15 → $30 for 30 days");
        // USE-37: $2 in the first two hours no longer projects to $360.
        let early = Local.with_ymd_and_hms(2026, 12, 1, 2, 0, 0).single().unwrap();
        let (p0, _, _) = project_month(2.0, early);
        assert!((p0 - 31.0).abs() < 1e-6, "counts at least two days (31-day month): {p0}");
        let (p1, _, _) = project_month_with(2.0, early, Some(1.0));
        assert!(p1 > 25.0 && p1 < 40.0, "close to last month's $1 a day: {p1}");
        let (p2, _, _) = project_month_with(15.0, t, Some(100.0));
        assert!((p2 - 30.0).abs() < 1e-6, "after three days only the trend counts");
        assert!(over_cap(Some(1.0), 0.8, Some(0.3)));
        assert!(!over_cap(Some(1.0), 0.5, Some(0.3)));
        assert!(!over_cap(None, 99.0, Some(1.0)));
    }

    #[test]
    fn openrouter_parse_and_subscriptions() {
        let v = serde_json::json!({"data":[{"id":"x/model-a","pricing":{"prompt":"0.000003","completion":"0.000015"}},{"id":"bad"}]});
        let m = parse_openrouter(&v);
        assert_eq!(m.get("x/model-a"), Some(&[3.0, 15.0]));
        assert_eq!(m.len(), 1);
        let db = Db::open_in_memory().unwrap();
        let s = db
            .subscription_save(&Subscription { id: String::new(), name: "Claude Max".into(), provider: "anthropic".into(), monthly_usd: 100.0, renews_day: Some(40), active: true, notes: String::new() })
            .unwrap();
        assert_eq!(s.renews_day, None, "invalid day dropped");
        assert_eq!(db.subscriptions().unwrap().len(), 1);
        assert!(db.subscription_save(&Subscription { id: String::new(), name: " ".into(), provider: String::new(), monthly_usd: 5.0, renews_day: None, active: true, notes: String::new() }).is_err());
    }
}
