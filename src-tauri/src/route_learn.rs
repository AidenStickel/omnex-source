//! N185 Router that learns from results. Each job goes to the cheapest AI that has proved it can do it.
//!
//! - Results come from checks, not opinions: a Code session's check (N183), an Automation task's
//!   checks (N183), a Plan and build step's check (N184) and the graded benchmark (N178, read from
//!   `eval_results`). A thumbs up or down (`model_runs.vote`) counts too, at a quarter of the weight.
//! - Results are kept per AI ("provider::model") and job type (`router::classify`: code, translate,
//!   summarize, general; benchmark groups other than code count as general).
//! - A pair's numbers are trusted after 20 results (a thumbs vote counts as 0.25 of a result).
//! - The estimate is the lower end of a Wilson interval (one-sided 95%). The router picks the cheapest
//!   AI whose lower estimate is above the target (80% unless you change it). While a pair is still
//!   learning (fewer than 20 results) the cheapest AI keeps getting the job, so it can prove itself.
//! - Two failed checks in a row move that job up one level (the next AI by price). A thumbs down never
//!   does: it's weaker evidence than a failed test.
//! - The reason is one line, shown next to the answer.
//!
//! Plain code and SQL only: no AI decides where a job goes.

use std::collections::HashMap;

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::storage::{new_id, now_ms, Db};

/// Results a pair needs before its numbers are trusted.
pub const TRUST_AFTER: f64 = 20.0;
/// The pass rate a trusted AI must beat (lower estimate), unless you set another.
pub const DEFAULT_TARGET: f64 = 0.80;
/// One-sided 95%.
const Z: f64 = 1.645;
/// A passing or failing check.
pub const TEST_WEIGHT: f64 = 1.0;
/// A thumbs up or down: weaker evidence than a check.
pub const VOTE_WEIGHT: f64 = 0.25;
/// Failed checks in a row that move a job up one level.
pub const FAILS_TO_MOVE_UP: usize = 2;

/// One result.
#[derive(Clone, Debug, PartialEq)]
pub struct Evidence {
    /// "provider::model"
    pub key: String,
    pub job: String,
    pub pass: bool,
    pub weight: f64,
    /// A check or benchmark answer (a vote is not).
    pub strong: bool,
    pub at: i64,
}

/// What the router knows about one AI and job type.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
    pub key: String,
    pub job: String,
    /// Weighted passes and results (a vote counts 0.25).
    pub passes: f64,
    pub total: f64,
    pub checks: u32,
    pub votes: u32,
    /// Lower estimate of the pass rate (0–1).
    pub lower: f64,
    /// The last two checks failed.
    pub failing: bool,
}

impl Stat {
    pub fn trusted(&self) -> bool {
        self.total >= TRUST_AFTER
    }
}

pub type Stats = HashMap<(String, String), Stat>;

/// The lower end of the Wilson score interval.
pub fn wilson_lower(passes: f64, total: f64) -> f64 {
    if total <= 0.0 {
        return 0.0;
    }
    let p = (passes / total).clamp(0.0, 1.0);
    let z2 = Z * Z;
    let centre = p + z2 / (2.0 * total);
    let spread = Z * (p * (1.0 - p) / total + z2 / (4.0 * total * total)).sqrt();
    ((centre - spread) / (1.0 + z2 / total)).max(0.0)
}

/// Adds up the evidence per AI and job type.
pub fn stats(ev: &[Evidence]) -> Stats {
    let mut sorted: Vec<&Evidence> = ev.iter().collect();
    sorted.sort_by_key(|e| e.at);
    let mut out: Stats = HashMap::new();
    let mut recent: HashMap<(String, String), Vec<bool>> = HashMap::new();
    for e in sorted {
        let k = (e.key.clone(), e.job.clone());
        let s = out.entry(k.clone()).or_insert_with(|| Stat { key: e.key.clone(), job: e.job.clone(), ..Default::default() });
        s.total += e.weight;
        if e.pass {
            s.passes += e.weight;
        }
        if e.strong {
            s.checks += 1;
            recent.entry(k).or_default().push(e.pass);
        } else {
            s.votes += 1;
        }
    }
    for (k, s) in out.iter_mut() {
        s.lower = wilson_lower(s.passes, s.total);
        s.failing = recent.get(k).is_some_and(|r| r.len() >= FAILS_TO_MOVE_UP && r[r.len() - FAILS_TO_MOVE_UP..].iter().all(|p| !p));
    }
    out
}

/// Where an AI stands on a job.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Standing {
    /// Trusted and its lower estimate is above the target.
    Proven,
    /// Fewer than 20 results.
    Learning,
    /// Trusted and not above the target.
    Below,
    /// Its last two checks failed.
    Failing,
}

pub fn standing(s: Option<&Stat>, target: f64) -> Standing {
    match s {
        None => Standing::Learning,
        Some(s) if s.failing => Standing::Failing,
        Some(s) if !s.trusted() => Standing::Learning,
        Some(s) if s.lower > target => Standing::Proven,
        Some(_) => Standing::Below,
    }
}

fn pct(x: f64) -> String {
    format!("{}%", (x * 100.0).floor() as i64)
}

/// Picks from `order` (AI keys with their model names, cheapest first) for a job. Returns the index
/// and a one-line reason.
pub fn pick(order: &[(String, String)], job: &str, stats: &Stats, target: f64) -> Option<(usize, String)> {
    if order.is_empty() {
        return None;
    }
    let mut skipped: Vec<String> = Vec::new();
    for (i, (key, model)) in order.iter().enumerate() {
        let s = stats.get(&(key.clone(), job.to_string()));
        let why = match standing(s, target) {
            Standing::Failing => {
                skipped.push(format!("{model} failed its last {FAILS_TO_MOVE_UP} {job} checks"));
                continue;
            }
            Standing::Below => {
                let s = s.expect("stat");
                skipped.push(format!("{model} is below {} on {job} (at least {})", pct(target), pct(s.lower)));
                continue;
            }
            Standing::Proven => {
                let s = s.expect("stat");
                format!("{model} passed {} of {} {job} results (at least {})", s.passes.round() as i64, s.total.round() as i64, pct(s.lower))
            }
            Standing::Learning => match s {
                Some(s) if s.total > 0.0 => format!("{model} is still learning {job} ({} of {} results)", s.total.floor() as i64, TRUST_AFTER as i64),
                _ => format!("no {job} results for {model} yet"),
            },
        };
        let line = if skipped.is_empty() { format!("Learned: {why}") } else { format!("Moved up: {}; {why}", skipped.join("; ")) };
        return Some((i, line));
    }
    let last = order.len() - 1;
    Some((last, format!("Moved up: every cheaper AI failed {job} checks ({}); using the strongest, {}", skipped.join("; "), order[last].1)))
}

/// Benchmark groups as job types.
pub fn job_of_group(group: &str) -> &'static str {
    if group == "code" { "code" } else { "general" }
}

// ------------------------------------------------------------------ storage

impl Db {
    /// Results from checks (N183, N184). Benchmark answers and votes are read where they are saved.
    pub fn route_results_init(&self) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute_batch(
                "CREATE TABLE IF NOT EXISTS route_results (
                    id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, model TEXT NOT NULL, job TEXT NOT NULL,
                    source TEXT NOT NULL, pass INTEGER NOT NULL, created_at INTEGER NOT NULL);
                 CREATE INDEX IF NOT EXISTS route_results_pair ON route_results(provider_id, model, job);",
            )?;
            Ok(())
        })
    }

    pub fn route_result_add(&self, provider_id: &str, model: &str, job: &str, source: &str, pass: bool) -> AppResult<()> {
        self.route_results_init()?;
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO route_results (id, provider_id, model, job, source, pass, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![new_id(), provider_id, model, job, source, pass as i64, now_ms()],
            )?;
            Ok(())
        })
    }

    /// Every result: checks, benchmark answers (not skipped ones) and thumbs votes.
    pub fn route_evidence(&self) -> AppResult<Vec<Evidence>> {
        self.route_results_init()?;
        self.bench_init()?;
        self.with_conn(|c| {
            let key = |p: String, m: String| crate::router::key(&p, &m);
            let mut out = Vec::new();
            let mut st = c.prepare("SELECT provider_id, model, job, pass, created_at FROM route_results")?;
            for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?)))? {
                let (p, m, job, pass, at) = r?;
                out.push(Evidence { key: key(p, m), job, pass: pass != 0, weight: TEST_WEIGHT, strong: true, at });
            }
            let mut st = c.prepare("SELECT engine, model, grp, pass, created_at FROM eval_results WHERE side = 'bench' AND skipped = 0 AND engine <> '' AND model <> ''")?;
            for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?)))? {
                let (p, m, grp, pass, at) = r?;
                out.push(Evidence { key: key(p, m), job: job_of_group(&grp).into(), pass: pass != 0, weight: TEST_WEIGHT, strong: true, at });
            }
            let mut st = c.prepare("SELECT provider_id, model, vote, updated_at FROM model_runs WHERE vote <> 0")?;
            for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?)))? {
                let (p, m, vote, at) = r?;
                out.push(Evidence { key: key(p, m), job: "general".into(), pass: vote > 0, weight: VOTE_WEIGHT, strong: false, at });
            }
            Ok(out)
        })
    }
}

/// Saves a result; learning must never break the work it describes.
pub fn record(db: &Db, provider_id: &str, model: &str, job: &str, source: &str, pass: bool) {
    if provider_id.is_empty() || model.is_empty() {
        return;
    }
    if let Err(e) = db.route_result_add(provider_id, model, job, source, pass) {
        eprintln!("route_learn: {e}");
    }
}

pub fn record_app(app: &AppHandle, provider_id: &str, model: &str, job: &str, source: &str, pass: bool) {
    record(&app.state::<Db>(), provider_id, model, job, source, pass);
}

/// Learning is on unless you turned it off (`router.learn` = "0").
pub fn enabled(db: &Db) -> bool {
    db.setting_get("router.learn").ok().flatten().as_deref() != Some("0")
}

/// The target pass rate (`router.learnTarget`, in percent, 50–99).
pub fn target(db: &Db) -> f64 {
    db.setting_get("router.learnTarget").ok().flatten().and_then(|v| v.trim().parse::<f64>().ok()).map(|p| (p / 100.0).clamp(0.5, 0.99)).unwrap_or(DEFAULT_TARGET)
}

pub fn load(db: &Db) -> Stats {
    db.route_evidence().map(|e| stats(&e)).unwrap_or_default()
}

/// What the router has learned, for Settings: one row per AI and job type, most results first.
#[tauri::command]
pub fn router_learned(db: tauri::State<'_, Db>) -> AppResult<serde_json::Value> {
    let mut rows: Vec<Stat> = stats(&db.route_evidence()?).into_values().collect();
    rows.sort_by(|a, b| b.total.partial_cmp(&a.total).unwrap_or(std::cmp::Ordering::Equal).then(a.key.cmp(&b.key)).then(a.job.cmp(&b.job)));
    Ok(serde_json::json!({ "enabled": enabled(&db), "target": target(&db), "trustAfter": TRUST_AFTER, "rows": rows }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(key: &str, job: &str, pass: bool, at: i64) -> Evidence {
        Evidence { key: key.into(), job: job.into(), pass, weight: TEST_WEIGHT, strong: true, at }
    }
    fn vote(key: &str, up: bool, at: i64) -> Evidence {
        Evidence { key: key.into(), job: "general".into(), pass: up, weight: VOTE_WEIGHT, strong: false, at }
    }

    #[test]
    fn wilson_lower_needs_many_results_to_clear_80() {
        assert_eq!(wilson_lower(0.0, 0.0), 0.0);
        assert!(wilson_lower(5.0, 5.0) < 0.8, "5 of 5 is not enough");
        assert!(wilson_lower(20.0, 20.0) > 0.8);
        assert!(wilson_lower(19.0, 20.0) > 0.8);
        assert!(wilson_lower(18.0, 20.0) < 0.8);
        assert!(wilson_lower(0.0, 20.0) < 0.01);
    }

    #[test]
    fn a_thumbs_up_is_weaker_than_a_passing_test() {
        let mut e: Vec<Evidence> = (0..20).map(|i| vote("a::m", true, i)).collect();
        e.extend((0..20).map(|i| ev("b::m", "general", true, i)));
        let s = stats(&e);
        let a = &s[&("a::m".into(), "general".into())];
        let b = &s[&("b::m".into(), "general".into())];
        assert_eq!((a.votes, a.checks), (20, 0));
        assert!((a.total - 5.0).abs() < 1e-9, "20 votes weigh as much as 5 tests");
        assert!(!a.trusted() && b.trusted());
        assert!(a.lower < b.lower);
        // Thumbs down never moves a job up; failed checks do.
        let downs: Vec<Evidence> = (0..5).map(|i| vote("c::m", false, i)).collect();
        assert!(!stats(&downs)[&("c::m".into(), "general".into())].failing);
    }

    fn order() -> Vec<(String, String)> {
        vec![("ollama::small".into(), "small".into()), ("anthropic::haiku".into(), "haiku".into()), ("anthropic::opus".into(), "opus".into())]
    }

    #[test]
    fn no_data_picks_the_cheapest() {
        let (i, why) = pick(&order(), "code", &Stats::new(), DEFAULT_TARGET).unwrap();
        assert_eq!(i, 0);
        assert_eq!(why, "Learned: no code results for small yet");
        assert!(pick(&[], "code", &Stats::new(), DEFAULT_TARGET).is_none());
    }

    #[test]
    fn little_data_keeps_learning_unless_it_failed_twice() {
        // 5 passes: still learning, the cheapest keeps the job.
        let e: Vec<Evidence> = (0..5).map(|i| ev("ollama::small", "code", true, i)).collect();
        let (i, why) = pick(&order(), "code", &stats(&e), DEFAULT_TARGET).unwrap();
        assert_eq!(i, 0);
        assert!(why.contains("still learning code (5 of 20 results)"), "{why}");
        // Two failures in a row move the job up one level, even with little data.
        let mut e2 = e.clone();
        e2.push(ev("ollama::small", "code", false, 10));
        e2.push(ev("ollama::small", "code", false, 11));
        let (i, why) = pick(&order(), "code", &stats(&e2), DEFAULT_TARGET).unwrap();
        assert_eq!(i, 1, "one level up, not straight to the top");
        assert!(why.starts_with("Moved up: small failed its last 2 code checks"), "{why}");
        // A pass after them clears it.
        e2.push(ev("ollama::small", "code", true, 12));
        assert_eq!(pick(&order(), "code", &stats(&e2), DEFAULT_TARGET).unwrap().0, 0);
    }

    #[test]
    fn the_cheapest_proven_ai_wins_and_a_trusted_weak_one_is_skipped() {
        let mut e: Vec<Evidence> = (0..20).map(|i| ev("ollama::small", "code", i % 2 == 0, i)).collect(); // 50%: below
        e.push(ev("ollama::small", "code", true, 100)); // last two aren't both failures
        e.extend((0..20).map(|i| ev("anthropic::haiku", "code", true, i)));
        let (i, why) = pick(&order(), "code", &stats(&e), DEFAULT_TARGET).unwrap();
        assert_eq!(i, 1);
        assert!(why.contains("small is below 80% on code"), "{why}");
        assert!(why.contains("haiku passed 20 of 20 code results (at least 88%)"), "{why}");
        // Another job type is learned on its own: small still gets general jobs.
        assert_eq!(pick(&order(), "general", &stats(&e), DEFAULT_TARGET).unwrap().0, 0);
        // With a 30% target, small's lower estimate (about 35%) is enough.
        assert_eq!(pick(&order(), "code", &stats(&e), 0.3).unwrap().0, 0);
    }

    #[test]
    fn a_home_model_that_always_fails_one_job_type_stops_getting_it() {
        // The benchmark and Code checks: the home model fails every code job and passes general ones.
        let mut e = Vec::new();
        for i in 0..30 {
            e.push(ev("ollama::small", "code", false, i));
            e.push(ev("ollama::small", "general", true, i));
        }
        let s = stats(&e);
        let (i, why) = pick(&order(), "code", &s, DEFAULT_TARGET).unwrap();
        assert_ne!(i, 0, "hard jobs stop going to the model that fails them");
        assert!(why.contains("small failed its last 2 code checks"), "{why}");
        assert_eq!(pick(&order(), "general", &s, DEFAULT_TARGET).unwrap().0, 0, "it still does what it passes");
        // Every AI failing: the strongest is used.
        let mut all = e.clone();
        for k in ["anthropic::haiku", "anthropic::opus"] {
            all.push(ev(k, "code", false, 50));
            all.push(ev(k, "code", false, 51));
        }
        let (i, why) = pick(&order(), "code", &stats(&all), DEFAULT_TARGET).unwrap();
        assert_eq!(i, 2);
        assert!(why.contains("using the strongest, opus"), "{why}");
    }

    #[test]
    fn results_are_read_from_checks_benchmark_and_votes() {
        let db = Db::open_in_memory().unwrap();
        record(&db, "ollama", "small", "code", "code", false);
        record(&db, "ollama", "small", "code", "automation", false);
        record(&db, "", "x", "code", "code", true); // ignored
        db.bench_init().unwrap();
        db.with_conn(|c| {
            c.execute(
                "INSERT INTO eval_results (id, item_id, change_id, side, pass, ms, engine, model, created_at, grp, skipped) VALUES
                 ('r1','q','b','bench',1,1,'ollama','small',1,'facts',0), ('r2','q','b','bench',0,1,'ollama','small',2,'code',1)",
                [],
            )?;
            Ok(())
        })
        .unwrap();
        crate::scoring::record_quiet(&db, &crate::scoring::RunRecord { id: "run1".into(), provider_id: "ollama".into(), model: "small".into(), mode: "chat".into(), latency_ms: 1, input_tokens: None, output_tokens: None, cost_usd: None, ok: true, error: None });
        db.run_vote("run1", 1).unwrap();
        let s = stats(&db.route_evidence().unwrap());
        let code = &s[&("ollama::small".into(), "code".into())];
        assert_eq!(code.checks, 2, "the skipped benchmark answer doesn't count");
        assert!(code.failing);
        let general = &s[&("ollama::small".into(), "general".into())];
        assert_eq!((general.checks, general.votes), (1, 1));
        assert!((general.total - 1.25).abs() < 1e-9);
        assert_eq!(s.len(), 2);
        // Settings.
        assert!(enabled(&db));
        db.setting_set("router.learn", "0").unwrap();
        assert!(!enabled(&db));
        assert!((target(&db) - 0.8).abs() < 1e-9);
        db.setting_set("router.learnTarget", "90").unwrap();
        assert!((target(&db) - 0.9).abs() < 1e-9);
        db.setting_set("router.learnTarget", "5").unwrap();
        assert!((target(&db) - 0.5).abs() < 1e-9);
    }
}
