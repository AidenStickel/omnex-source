//! 5.9: AI status. One report per AI: speed, errors, rate-limit headroom,
//! today's usage, plus each vendor's public status page.
//!
//! Speed and errors come from `model_runs` (one row per answer, written by the
//! gateway). Headroom comes from the rate-limit headers of the last API reply
//! (`notify::observe_rate_headers` calls `remember_headroom`). Public status
//! pages are Statuspage-style `/api/v2/status.json` documents, fetched at most
//! every five minutes and never in offline mode.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use rusqlite::params;
use serde::Serialize;
use tauri::State;

use crate::error::AppResult;
use crate::providers::{self, Kind};
use crate::storage::{now_ms, Db};

static HEADROOM: OnceLock<Mutex<HashMap<String, (f64, i64)>>> = OnceLock::new();

/// Remembers the latest remaining/limit fraction a provider reported.
pub fn remember_headroom(provider_id: &str, fraction: f64) {
    let m = HEADROOM.get_or_init(|| Mutex::new(HashMap::new()));
    m.lock().unwrap_or_else(|e| e.into_inner()).insert(provider_id.to_string(), (fraction.clamp(0.0, 1.0), now_ms()));
}

/// Latest remaining fraction for a provider (0-1), if it reported one in the last few minutes.
pub fn headroom_of(provider_id: &str) -> Option<f64> {
    fresh_headroom(headroom(provider_id), now_ms())
}

/// 5.12 (USE-36): headroom older than five minutes says nothing about now.
pub fn fresh_headroom(h: Option<(f64, i64)>, now: i64) -> Option<f64> {
    h.filter(|(_, at)| now - at < 5 * 60_000).map(|(f, _)| f)
}

fn headroom(provider_id: &str) -> Option<(f64, i64)> {
    HEADROOM.get()?.lock().unwrap_or_else(|e| e.into_inner()).get(provider_id).copied()
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    pub id: String,
    pub label: String,
    pub kind: String,
    /// "ok", "slow", "failing", "limited" or "unused" (no answers in the last 24 hours).
    pub state: String,
    pub runs: i64,
    pub errors: i64,
    pub error_rate: f64,
    pub avg_latency_ms: Option<i64>,
    /// Output tokens per second, averaged over answers that reported tokens.
    pub tokens_per_sec: Option<f64>,
    pub last_error: Option<String>,
    pub last_error_at: Option<i64>,
    pub last_ok_at: Option<i64>,
    /// Smallest remaining/limit fraction from the last reply's rate-limit headers.
    pub headroom: Option<f64>,
    pub headroom_at: Option<i64>,
    pub tokens_today: i64,
    pub cost_today: f64,
}

/// Raw per-provider numbers from the database, before the state is decided.
#[derive(Default, Debug, Clone)]
pub struct Counts {
    pub runs: i64,
    pub errors: i64,
    pub latency_sum: i64,
    pub tok_out: i64,
    pub tok_ms: i64,
    pub last_error: Option<(String, i64)>,
    pub last_ok_at: Option<i64>,
    pub tokens_today: i64,
    pub cost_today: f64,
}

/// Decides how an AI is doing from its last day of answers.
pub fn judge(c: &Counts, headroom: Option<f64>, kind: Kind) -> (&'static str, f64, Option<i64>, Option<f64>) {
    let rate = if c.runs > 0 { c.errors as f64 / c.runs as f64 } else { 0.0 };
    let ok_runs = c.runs - c.errors;
    let avg = (ok_runs > 0).then(|| c.latency_sum / ok_runs.max(1));
    let tps = (c.tok_ms > 0 && c.tok_out > 0).then_some((c.tok_out as f64) / (c.tok_ms as f64 / 1000.0));
    // Local models are slower by nature: only cloud answers count as "slow".
    let slow_ms = if kind == Kind::Local { 120_000 } else { 45_000 };
    let state = if c.runs == 0 {
        "unused"
    } else if headroom.is_some_and(|h| h < 0.1) {
        "limited"
    } else if c.runs >= 2 && rate >= 0.5 {
        "failing"
    } else if avg.is_some_and(|a| a > slow_ms) || (c.runs >= 4 && rate >= 0.2) {
        "slow"
    } else {
        "ok"
    };
    (state, rate, avg, tps)
}

fn counts(db: &Db) -> AppResult<HashMap<String, Counts>> {
    let day_ago = now_ms() - 24 * 3_600_000;
    let midnight = {
        let now = chrono::Local::now();
        now.date_naive().and_hms_opt(0, 0, 0).and_then(|d| d.and_local_timezone(chrono::Local).single()).map(|d| d.timestamp_millis()).unwrap_or(day_ago)
    };
    db.with_conn(|c| {
        let mut out: HashMap<String, Counts> = HashMap::new();
        let mut st = c.prepare(
            "SELECT provider_id, COUNT(*), SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN ok = 1 THEN latency_ms ELSE 0 END),
                    SUM(CASE WHEN ok = 1 AND output_tokens > 0 THEN output_tokens ELSE 0 END),
                    SUM(CASE WHEN ok = 1 AND output_tokens > 0 THEN latency_ms ELSE 0 END),
                    MAX(CASE WHEN ok = 1 THEN created_at END)
             FROM model_runs WHERE created_at >= ?1 GROUP BY provider_id",
        )?;
        let rows = st.query_map(params![day_ago], |r| {
            Ok((
                r.get::<_, String>(0)?,
                Counts {
                    runs: r.get(1)?,
                    errors: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                    latency_sum: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
                    tok_out: r.get::<_, Option<i64>>(4)?.unwrap_or(0),
                    tok_ms: r.get::<_, Option<i64>>(5)?.unwrap_or(0),
                    last_ok_at: r.get(6)?,
                    ..Default::default()
                },
            ))
        })?;
        for r in rows {
            let (id, c) = r?;
            out.insert(id, c);
        }
        let mut st = c.prepare(
            "SELECT provider_id, error, created_at FROM model_runs m
             WHERE ok = 0 AND error IS NOT NULL AND created_at = (SELECT MAX(created_at) FROM model_runs WHERE provider_id = m.provider_id AND ok = 0)",
        )?;
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))? {
            let (id, e, at) = r?;
            out.entry(id).or_default().last_error = Some((e, at));
        }
        let mut st = c.prepare(
            "SELECT provider_id, SUM(COALESCE(input_tokens,0) + COALESCE(output_tokens,0)), SUM(COALESCE(cost_usd,0))
             FROM usage_events WHERE created_at >= ?1 GROUP BY provider_id",
        )?;
        for r in st.query_map(params![midnight], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?, r.get::<_, Option<f64>>(2)?)))? {
            let (id, t, cost) = r?;
            let e = out.entry(id).or_default();
            e.tokens_today = t.unwrap_or(0);
            e.cost_today = cost.unwrap_or(0.0);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn ai_status(db: State<'_, Db>) -> AppResult<Vec<AiStatus>> {
    let all = counts(&db)?;
    let mut out: Vec<AiStatus> = providers::active()
        .filter(|d| d.kind != Kind::Mock)
        .map(|d| {
            let c = all.get(d.id).cloned().unwrap_or_default();
            let h = headroom(d.id);
            // 5.12 (USE-36): API rate-limit windows reset within minutes, so old headroom is ignored.
            let (state, rate, avg, tps) = judge(&c, fresh_headroom(h, now_ms()), d.kind);
            let kind = if providers::is_subscription(d) { "subscription" } else if d.kind == Kind::Local { "local" } else { "cloud" };
            AiStatus {
                id: d.id.into(),
                label: d.label.into(),
                kind: kind.into(),
                state: state.into(),
                runs: c.runs,
                errors: c.errors,
                error_rate: rate,
                avg_latency_ms: avg,
                tokens_per_sec: tps.map(|t| (t * 10.0).round() / 10.0),
                last_error: c.last_error.as_ref().map(|e| e.0.clone()),
                last_error_at: c.last_error.as_ref().map(|e| e.1),
                last_ok_at: c.last_ok_at,
                headroom: h.map(|x| x.0),
                headroom_at: h.map(|x| x.1),
                tokens_today: c.tokens_today,
                cost_today: c.cost_today,
            }
        })
        .collect();
    // Used AIs first, then by name.
    out.sort_by(|a, b| (a.runs == 0).cmp(&(b.runs == 0)).then(a.label.cmp(&b.label)));
    Ok(out)
}

// ---------- public status pages ----------

/// (provider ids, vendor name, Statuspage base URL).
pub const STATUS_PAGES: &[(&[&str], &str, &str)] = &[
    (&["anthropic", "claude-cli"], "Anthropic (Claude)", "https://status.anthropic.com"),
    (&["openai", "codex-cli"], "OpenAI (ChatGPT)", "https://status.openai.com"),
    (&["openrouter"], "OpenRouter", "https://status.openrouter.ai"),
    (&["groq"], "Groq", "https://groqstatus.com"),
    (&["xai"], "xAI", "https://status.x.ai"),
    (&["mistral"], "Mistral", "https://status.mistral.ai"),
    (&["deepseek"], "DeepSeek", "https://status.deepseek.com"),
    (&["github"], "GitHub", "https://www.githubstatus.com"),
    (&["slack"], "Slack", "https://slack-status.com"),
];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VendorStatus {
    pub vendor: String,
    pub providers: Vec<String>,
    pub url: String,
    /// "none", "minor", "major", "critical", "maintenance" or "unknown".
    pub indicator: String,
    pub description: String,
    pub checked_at: i64,
}

static PUBLIC: OnceLock<Mutex<(i64, Vec<VendorStatus>)>> = OnceLock::new();

/// Reads a Statuspage `status.json` body; anything unexpected is "unknown".
pub fn parse_status(body: &str) -> (String, String) {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let ind = v["status"]["indicator"].as_str().unwrap_or("unknown");
    let ind = if ["none", "minor", "major", "critical", "maintenance"].contains(&ind) { ind } else { "unknown" };
    let desc = v["status"]["description"].as_str().unwrap_or("Status not available").chars().take(120).collect();
    (ind.to_string(), desc)
}

async fn fetch_one(client: &reqwest::Client, base: &str) -> (String, String) {
    let url = format!("{base}/api/v2/status.json");
    match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => match r.text().await {
            Ok(t) => parse_status(&t),
            Err(_) => ("unknown".into(), "Status not available".into()),
        },
        _ => ("unknown".into(), "Status page did not answer".into()),
    }
}

/// Vendor status pages. Cached for five minutes; `force` skips the cache.
#[tauri::command]
pub async fn ai_status_public(db: State<'_, Db>, force: Option<bool>) -> AppResult<Vec<VendorStatus>> {
    let cache = PUBLIC.get_or_init(|| Mutex::new((0, Vec::new())));
    {
        let c = cache.lock().unwrap_or_else(|e| e.into_inner());
        if !force.unwrap_or(false) && now_ms() - c.0 < 5 * 60_000 && !c.1.is_empty() {
            return Ok(c.1.clone());
        }
    }
    if crate::gateway::offline(&db) {
        return Ok(STATUS_PAGES
            .iter()
            .map(|(ids, name, url)| VendorStatus {
                vendor: (*name).into(),
                providers: ids.iter().map(|s| s.to_string()).collect(),
                url: (*url).into(),
                indicator: "unknown".into(),
                description: "Offline mode is on".into(),
                checked_at: now_ms(),
            })
            .collect());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent("Omnex")
        .build()
        .map_err(|e| crate::error::AppError::Invalid(e.to_string()))?;
    let futs = STATUS_PAGES.iter().map(|(_, _, url)| fetch_one(&client, url));
    let results = futures_util::future::join_all(futs).await;
    let now = now_ms();
    let out: Vec<VendorStatus> = STATUS_PAGES
        .iter()
        .zip(results)
        .map(|((ids, name, url), (indicator, description))| VendorStatus {
            vendor: (*name).into(),
            providers: ids.iter().map(|s| s.to_string()).collect(),
            url: (*url).into(),
            indicator,
            description,
            checked_at: now,
        })
        .collect();
    *cache.lock().unwrap_or_else(|e| e.into_inner()) = (now, out.clone());
    Ok(out)
}

// ---------- smart model picker (5.9) ----------

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ModelHint {
    /// "provider::model"
    pub key: String,
    pub tokens_per_sec: Option<f64>,
    pub avg_latency_ms: Option<i64>,
    pub input_per_m: Option<f64>,
    pub output_per_m: Option<f64>,
    /// Percent of the plan or rate limit still left (None = unknown or no limit).
    pub usage_left: Option<f64>,
    pub subscription: bool,
    pub local: bool,
    /// The smart pick: usable, then fastest measured, then cheapest.
    pub best: bool,
}

/// Picks the best model index: enough usage left, fastest measured speed, then lowest price.
pub fn smart_pick(h: &[ModelHint]) -> Option<usize> {
    let usable = |x: &ModelHint| x.usage_left.is_none_or(|u| u >= 15.0);
    let cost = |x: &ModelHint| if x.subscription || x.local { 0.0 } else { x.input_per_m.unwrap_or(1e9) + x.output_per_m.unwrap_or(1e9) };
    h.iter()
        .enumerate()
        .filter(|(_, x)| usable(x) && x.tokens_per_sec.is_some())
        .max_by(|(_, a), (_, b)| a.tokens_per_sec.unwrap_or(0.0).total_cmp(&b.tokens_per_sec.unwrap_or(0.0)).then(cost(b).total_cmp(&cost(a))))
        .map(|(i, _)| i)
}

#[tauri::command]
pub async fn model_hints(app: tauri::AppHandle) -> AppResult<Vec<ModelHint>> {
    use tauri::Manager;
    let plans = crate::plan_usage::plan_usage(app.clone(), false).await.unwrap_or_default();
    let db = app.state::<Db>();
    let week = now_ms() - 7 * 86_400_000;
    let speeds: HashMap<String, (f64, i64)> = db.with_conn(|c| {
        let mut st = c.prepare(
            "SELECT provider_id, model, SUM(output_tokens), SUM(latency_ms), AVG(latency_ms) FROM model_runs
             WHERE ok = 1 AND created_at >= ?1 AND output_tokens > 0 AND latency_ms > 0 GROUP BY provider_id, model",
        )?;
        let rows = st.query_map(params![week], |r| Ok((format!("{}::{}", r.get::<_, String>(0)?, r.get::<_, String>(1)?), r.get::<_, i64>(2)?, r.get::<_, i64>(3)?, r.get::<_, f64>(4)?)))?;
        let mut m = HashMap::new();
        for r in rows {
            let (k, toks, ms, avg) = r?;
            m.insert(k, ((toks as f64) / (ms as f64 / 1000.0), avg as i64));
        }
        Ok(m)
    })?;
    let mut out: Vec<ModelHint> = crate::router::candidates(&app)
        .into_iter()
        .filter(|c| c.available && c.kind != Kind::Mock)
        .map(|c| {
            let key = c.key();
            let d = providers::def(&c.provider_id);
            let sub = d.is_some_and(providers::is_subscription);
            let usage_left = plans
                .iter()
                .find(|p| p.provider_id == c.provider_id)
                .and_then(|p| p.windows.iter().map(|w| w.percent).reduce(f64::max))
                .map(|p| (100.0 - p).max(0.0))
                .or_else(|| headroom_of(&c.provider_id).map(|h| h * 100.0));
            let sp = speeds.get(&key).copied();
            ModelHint {
                tokens_per_sec: sp.map(|s| (s.0 * 10.0).round() / 10.0),
                avg_latency_ms: sp.map(|s| s.1),
                input_per_m: c.price.map(|p| p.input_per_m),
                output_per_m: c.price.map(|p| p.output_per_m),
                usage_left,
                subscription: sub,
                local: c.kind == Kind::Local,
                best: false,
                key,
            }
        })
        .collect();
    if let Some(i) = smart_pick(&out) {
        out[i].best = true;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn judges_each_ai() {
        let none = Counts::default();
        assert_eq!(judge(&none, None, Kind::Cloud).0, "unused");
        let good = Counts { runs: 10, errors: 0, latency_sum: 30_000, tok_out: 2_000, tok_ms: 20_000, ..Default::default() };
        let (s, rate, avg, tps) = judge(&good, Some(0.8), Kind::Cloud);
        assert_eq!((s, rate, avg), ("ok", 0.0, Some(3_000)));
        assert_eq!(tps, Some(100.0));
        assert_eq!(judge(&good, Some(0.05), Kind::Cloud).0, "limited");
        let bad = Counts { runs: 4, errors: 3, latency_sum: 1_000, ..Default::default() };
        assert_eq!(judge(&bad, None, Kind::Cloud).0, "failing");
        let slow = Counts { runs: 2, errors: 0, latency_sum: 120_000, ..Default::default() };
        assert_eq!(judge(&slow, None, Kind::Cloud).0, "slow");
        assert_eq!(judge(&slow, None, Kind::Local).0, "ok");
        // USE-36: low headroom from an old reply no longer marks the AI limited.
        assert_eq!(fresh_headroom(Some((0.05, 1_000)), 1_000 + 60_000), Some(0.05));
        assert_eq!(fresh_headroom(Some((0.05, 1_000)), 1_000 + 10 * 60_000), None);
        assert_eq!(judge(&good, fresh_headroom(Some((0.05, 0)), 3_600_000), Kind::Cloud).0, "ok");
    }

    #[test]
    fn reads_status_pages() {
        let (i, d) = parse_status(r#"{"status":{"indicator":"minor","description":"Partially Degraded Service"}}"#);
        assert_eq!((i.as_str(), d.as_str()), ("minor", "Partially Degraded Service"));
        assert_eq!(parse_status("<html>").0, "unknown");
        assert_eq!(parse_status(r#"{"status":{"indicator":"weird"}}"#).0, "unknown");
    }

    #[test]
    fn smart_pick_prefers_usable_fast_cheap() {
        let h = |k: &str, tps: Option<f64>, left: Option<f64>, price: f64| ModelHint { key: k.into(), tokens_per_sec: tps, usage_left: left, input_per_m: Some(price), output_per_m: Some(price), ..Default::default() };
        let list = vec![h("a", Some(200.0), Some(5.0), 1.0), h("b", Some(90.0), Some(60.0), 3.0), h("c", Some(90.0), None, 1.0), h("d", None, None, 0.1)];
        assert_eq!(smart_pick(&list), Some(2), "a is nearly out, b and c tie on speed and c is cheaper");
        assert_eq!(smart_pick(&[h("x", None, None, 1.0)]), None);
    }

    #[test]
    fn remembers_headroom() {
        remember_headroom("test-ai", 1.4);
        assert_eq!(headroom("test-ai").map(|h| h.0), Some(1.0));
    }
}
