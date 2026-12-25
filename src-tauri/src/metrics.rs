//! 5.7 (N69 usage history, N70 freshness and data health, N76 event bus and push updates).
//!
//! Every source (plan usage, session logs, telemetry, hooks, local AI) reports readings here:
//! `add` for counters (tokens used since the last reading), `gauge` for levels (percent used, context).
//! Once a second the backend loop polls the sources that cannot push, writes pending readings to
//! SQLite and pushes them, plus the latest plan and live usage, to the window (`omnex://usage-live`).
//! Raw readings are kept for two hours, one-minute roll-ups for eight days and one-hour roll-ups for
//! about a year, so every chart, forecast and report reads from the same place.
use crate::{
    error::{AppError, AppResult},
    storage::{now_ms, Db},
};
use rusqlite::params;
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub ts: i64,
    /// "claude-cli", "codex-cli", "ollama", …
    pub ai: String,
    /// The account id, or "default" for this computer's own sign-in.
    pub account: String,
    /// e.g. "plan.five_hour", "tokens.output", "context.pct".
    pub metric: String,
    pub value: f64,
    pub source: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SourceHealth {
    pub id: String,
    pub label: String,
    pub ai: String,
    /// Last time the source answered (with or without new numbers).
    pub last_ok: Option<i64>,
    /// Last time it produced a reading.
    pub last_reading: Option<i64>,
    pub readings: u64,
    pub last_error: Option<String>,
    pub error_at: Option<i64>,
    /// How often it should answer; older than twice this counts as stale.
    pub expected_ms: i64,
    pub detail: Option<String>,
    /// "live", "stale", "error" or "waiting" (computed when listed).
    pub status: String,
}

#[derive(Default)]
struct Bus {
    pending: Vec<Reading>,
    gauges: HashMap<(String, String, String), (f64, i64)>,
    sources: HashMap<String, SourceHealth>,
}

static BUS: LazyLock<Mutex<Bus>> = LazyLock::new(|| Mutex::new(Bus::default()));

// ---------- N202: speed budgets ----------
// Omnex stays fast while it grows. Settings → About compares every start and page change with these, and
// the tests hold the database to the page budget with 50,000 messages (a slower build fails the check).

/// The window draws its first screen within 1.5 s of launch (release builds).
pub const BUDGET_WINDOW_MS: i64 = 1_500;
/// A page change draws within 100 ms.
pub const BUDGET_PAGE_MS: i64 = 100;
/// Omnex uses under 400 MB of memory when idle.
pub const BUDGET_IDLE_MEMORY_MB: f64 = 400.0;

/// Registers (or renames) a source so it shows in Data health even before its first reading.
pub fn source(id: &str, label: &str, ai: &str, expected_ms: i64) {
    if let Ok(mut b) = BUS.lock() {
        let s = b.sources.entry(id.to_string()).or_default();
        s.id = id.into();
        s.label = label.into();
        s.ai = ai.into();
        s.expected_ms = expected_ms;
    }
}

/// The source answered (detail: a short "what it read" note, e.g. a CLI version).
pub fn ok(id: &str, detail: Option<String>) {
    if let Ok(mut b) = BUS.lock() && let Some(s) = b.sources.get_mut(id) {
        s.last_ok = Some(now_ms());
        if detail.is_some() { s.detail = detail; }
        s.last_error = None;
    }
}

/// The source failed; the message is shown in Data health in plain words.
pub fn fail(id: &str, msg: &str) {
    if let Ok(mut b) = BUS.lock() && let Some(s) = b.sources.get_mut(id) {
        s.last_error = Some(msg.into());
        s.error_at = Some(now_ms());
    }
}

fn push(b: &mut Bus, r: Reading) {
    if let Some(s) = b.sources.get_mut(&r.source) {
        s.last_reading = Some(r.ts.max(s.last_reading.unwrap_or(0)));
        s.last_ok = Some(now_ms());
        s.readings += 1;
    }
    b.pending.push(r);
}

/// A counter: something used since the last reading (tokens, lines, commits). Always recorded.
pub fn add(ts: i64, ai: &str, account: &str, metric: &str, value: f64, source: &str) {
    if value == 0.0 { return; }
    if let Ok(mut b) = BUS.lock() {
        push(&mut b, Reading { ts, ai: ai.into(), account: account.into(), metric: metric.into(), value, source: source.into() });
    }
}

/// A level (percent used, context in use). Recorded when it changes, and at least once a minute.
pub fn gauge(ts: i64, ai: &str, account: &str, metric: &str, value: f64, source: &str) {
    if let Ok(mut b) = BUS.lock() {
        let key = (ai.to_string(), account.to_string(), metric.to_string());
        if let Some((v, at)) = b.gauges.get(&key) && (*v - value).abs() < 1e-9 && ts - at < 60_000 { return; }
        b.gauges.insert(key, (value, ts));
        push(&mut b, Reading { ts, ai: ai.into(), account: account.into(), metric: metric.into(), value, source: source.into() });
    }
}

fn status_of(s: &SourceHealth, now: i64) -> String {
    let fresh = s.last_ok.or(s.last_reading);
    if s.error_at.is_some() && s.last_error.is_some() && s.error_at >= fresh { return "error".into(); }
    match fresh {
        None => "waiting".into(),
        Some(t) if now - t <= s.expected_ms * 2 + 2_000 => "live".into(),
        Some(_) => "stale".into(),
    }
}

/// Every source Omnex reads, its last reading, errors and freshness (Data health).
#[tauri::command]
pub fn metrics_sources() -> AppResult<Vec<SourceHealth>> {
    let now = now_ms();
    let b = BUS.lock().map_err(|_| AppError::Invalid("metrics".into()))?;
    let mut v: Vec<SourceHealth> = b.sources.values().cloned().map(|mut s| { s.status = status_of(&s, now); s }).collect();
    v.sort_by(|a, b| a.ai.cmp(&b.ai).then(a.label.cmp(&b.label)));
    Ok(v)
}

// ---------- storage ----------

/// 5.12 (USE-13): a reading stamped before the minutes already rolled up (OTLP event time, a Codex
/// reading's `as_of`, a session log's last activity) is stored at the first minute not yet rolled
/// up, so the roll-up still counts it instead of it vanishing after two hours.
pub fn stored_ts(ts: i64, rolled_until: i64, now: i64) -> i64 {
    ts.max(rolled_until.max(now - 3_600_000).min(now))
}

fn flush(db: &Db) -> Vec<Reading> {
    let batch = match BUS.lock() { Ok(mut b) => std::mem::take(&mut b.pending), Err(_) => return vec![] };
    if batch.is_empty() { return batch; }
    let _ = db.with_conn(|c| {
        let tx = c.transaction()?;
        {
            // Same thread as rollup(), so no reading can land behind the watermark after this.
            let rolled = watermark(&tx, "metrics.rolledMin");
            let now = now_ms();
            let mut st = tx.prepare_cached("INSERT INTO metric_raw(ts,ai,account,metric,value,source) VALUES(?1,?2,?3,?4,?5,?6)")?;
            for r in &batch { st.execute(params![stored_ts(r.ts, rolled, now), r.ai, r.account, r.metric, r.value, r.source])?; }
        }
        tx.commit()?;
        Ok(())
    });
    batch
}

#[derive(Default, Clone, Copy, Debug, PartialEq)]
pub struct Roll { pub sum: f64, pub max: f64, pub last: f64, pub last_ts: i64, pub n: i64 }
impl Roll {
    fn take(&mut self, ts: i64, v: f64, sum: f64, max: f64, n: i64) {
        if self.n == 0 { self.max = max; } else { self.max = self.max.max(max); }
        self.sum += sum;
        self.n += n;
        if ts >= self.last_ts { self.last = v; self.last_ts = ts; }
    }
}

type Key = (i64, String, String, String);
/// (ts or bucket, ai, account, metric, last value, sum, max, count)
pub type RollRow = (i64, String, String, String, f64, f64, f64, i64);
type Buckets = std::collections::BTreeMap<i64, (Roll, HashMap<String, (i64, f64)>)>;

/// Folds rows (ts, ai, account, metric, last value, sum, max, n) into buckets of `size` ms.
pub fn fold(rows: &[RollRow], size: i64) -> HashMap<Key, Roll> {
    let mut out: HashMap<Key, Roll> = HashMap::new();
    for (ts, ai, acct, m, v, sum, max, n) in rows {
        out.entry((ts - ts.rem_euclid(size), ai.clone(), acct.clone(), m.clone())).or_default().take(*ts, *v, *sum, *max, *n);
    }
    out
}

fn watermark(c: &rusqlite::Connection, key: &str) -> i64 {
    c.query_row("SELECT value FROM metric_state WHERE key=?1", [key], |r| r.get::<_, i64>(0)).unwrap_or(0)
}
fn set_watermark(c: &rusqlite::Connection, key: &str, v: i64) -> rusqlite::Result<usize> {
    c.execute("INSERT INTO metric_state(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, v])
}

/// Rolls finished minutes into metric_min and finished hours into metric_hour, then prunes old rows.
fn rollup(db: &Db, now: i64) -> AppResult<()> {
    db.with_conn(|c| {
        let tx = c.transaction()?;
        let minute = now - now.rem_euclid(60_000);
        let from = watermark(&tx, "metrics.rolledMin").max(minute - 2 * 3_600_000);
        if minute > from {
            let rows: Vec<RollRow> = tx
                .prepare("SELECT ts,ai,account,metric,value FROM metric_raw WHERE ts>=?1 AND ts<?2 ORDER BY ts")?
                .query_map(params![from, minute], |r| { let v: f64 = r.get(4)?; Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, v, v, v, 1)) })?
                .collect::<Result<_, _>>()?;
            upsert(&tx, "metric_min", &fold(&rows, 60_000))?;
            set_watermark(&tx, "metrics.rolledMin", minute)?;
        }
        let hour = now - now.rem_euclid(3_600_000);
        let from = watermark(&tx, "metrics.rolledHour").max(hour - 8 * 86_400_000);
        if hour > from {
            let rows: Vec<RollRow> = tx
                .prepare("SELECT bucket,ai,account,metric,last,sum,max,n FROM metric_min WHERE bucket>=?1 AND bucket<?2 ORDER BY bucket")?
                .query_map(params![from, hour], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))?
                .collect::<Result<_, _>>()?;
            upsert(&tx, "metric_hour", &fold(&rows, 3_600_000))?;
            set_watermark(&tx, "metrics.rolledHour", hour)?;
        }
        tx.execute("DELETE FROM metric_raw WHERE ts<?1", [now - 2 * 3_600_000])?;
        tx.execute("DELETE FROM metric_min WHERE bucket<?1", [now - 8 * 86_400_000])?;
        tx.execute("DELETE FROM metric_hour WHERE bucket<?1", [now - 400 * 86_400_000])?;
        tx.commit()?;
        Ok(())
    })
}

fn upsert(tx: &rusqlite::Transaction, table: &str, rolls: &HashMap<Key, Roll>) -> rusqlite::Result<()> {
    let sql = format!(
        "INSERT INTO {table}(bucket,ai,account,metric,sum,max,last,last_ts,n) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
         ON CONFLICT(bucket,ai,account,metric) DO UPDATE SET sum=sum+excluded.sum, max=MAX(max,excluded.max),
         last=CASE WHEN excluded.last_ts>=last_ts THEN excluded.last ELSE last END, last_ts=MAX(last_ts,excluded.last_ts), n=n+excluded.n"
    );
    let mut st = tx.prepare_cached(&sql)?;
    for ((b, ai, acct, m), r) in rolls { st.execute(params![b, ai, acct, m, r.sum, r.max, r.last, r.last_ts, r.n])?; }
    Ok(())
}

// ---------- reading history ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Point { pub ts: i64, pub value: f64 }

/// Buckets readings into points `step` ms apart. agg: "sum" (counters), "max", "avg" or "last" (levels;
/// the last value per account, added across accounts).
pub fn series_points(rows: &[(i64, String, f64, f64, f64, i64)], from: i64, step: i64, agg: &str) -> Vec<Point> {
    // rows: (ts, account, last, sum, max, n)
    let mut buckets: Buckets = Default::default();
    for (ts, acct, last, sum, max, n) in rows {
        let b = from + (ts - from).div_euclid(step) * step;
        let e = buckets.entry(b).or_default();
        e.0.take(*ts, *last, *sum, *max, *n);
        let l = e.1.entry(acct.clone()).or_insert((i64::MIN, 0.0));
        if *ts >= l.0 { *l = (*ts, *last); }
    }
    buckets
        .into_iter()
        .map(|(ts, (r, per))| Point {
            ts,
            value: match agg {
                "max" => r.max,
                "avg" => if r.n > 0 { r.sum / r.n as f64 } else { 0.0 },
                "last" => per.values().map(|(_, v)| v).sum(),
                _ => r.sum,
            },
        })
        .collect()
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesQuery { pub metric: String, pub ai: Option<String>, pub account: Option<String>, pub from: i64, pub to: i64, pub step_ms: i64, pub agg: String }

/// A metric over time, from the finest table that still covers `from`.
#[tauri::command]
pub fn metrics_series(db: State<'_, Db>, q: SeriesQuery) -> AppResult<Vec<Point>> {
    let SeriesQuery { metric, ai, account, from, to, step_ms, agg } = q;
    let now = now_ms();
    let step = step_ms.max(1_000);
    let (sql, col_ts) = if from >= now - 2 * 3_600_000 {
        ("SELECT ts,account,value,value,value,1 FROM metric_raw WHERE metric=?1 AND ts>=?2 AND ts<?3 AND (?4 IS NULL OR ai=?4) AND (?5 IS NULL OR account=?5) ORDER BY ts", "ts")
    } else if from >= now - 8 * 86_400_000 {
        ("SELECT bucket,account,last,sum,max,n FROM metric_min WHERE metric=?1 AND bucket>=?2 AND bucket<?3 AND (?4 IS NULL OR ai=?4) AND (?5 IS NULL OR account=?5) ORDER BY bucket", "bucket")
    } else {
        ("SELECT bucket,account,last,sum,max,n FROM metric_hour WHERE metric=?1 AND bucket>=?2 AND bucket<?3 AND (?4 IS NULL OR ai=?4) AND (?5 IS NULL OR account=?5) ORDER BY bucket", "bucket")
    };
    let _ = col_ts;
    let rows: Vec<(i64, String, f64, f64, f64, i64)> = db.with_conn(|c| {
        Ok(c.prepare(sql)?
            .query_map(params![metric, from, to, ai, account], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
            .collect::<Result<_, _>>()?)
    })?;
    Ok(series_points(&rows, from, step, &agg))
}

/// Totals of counter metrics (e.g. "tokens.total") since `from`, per AI and account.
#[tauri::command]
pub fn metrics_totals(db: State<'_, Db>, prefix: String, from: i64) -> AppResult<Vec<(String, String, String, f64)>> {
    let like = format!("{prefix}%");
    db.with_conn(|c| {
        let raw_from = from.max(now_ms() - 2 * 3_600_000);
        // Finished minutes come from metric_min, the current partial minute from metric_raw.
        let rolled = watermark(c, "metrics.rolledMin");
        let mut out: HashMap<(String, String, String), f64> = HashMap::new();
        for (sql, a, b) in [
            ("SELECT ai,account,metric,SUM(sum) FROM metric_min WHERE metric LIKE ?1 AND bucket>=?2 AND bucket<?3 GROUP BY ai,account,metric", from, rolled),
            ("SELECT ai,account,metric,SUM(value) FROM metric_raw WHERE metric LIKE ?1 AND ts>=?2 AND ts<?3 GROUP BY ai,account,metric", raw_from.max(rolled), i64::MAX),
        ] {
            let rows: Vec<(String, String, String, f64)> = c.prepare(sql)?.query_map(params![like, a, b], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<Result<_, _>>()?;
            for (ai, acct, m, v) in rows { *out.entry((ai, acct, m)).or_default() += v; }
        }
        Ok(out.into_iter().map(|((a, b, c), v)| (a, b, c, v)).collect())
    })
}

// ---------- backend loop ----------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LivePush {
    plans: Vec<crate::plan_usage::PlanUsage>,
    live: Vec<crate::live_usage::LiveUsage>,
    readings: Vec<Reading>,
    at: i64,
}

/// Starts the once-a-second loop: poll, record, store, push. Roll-ups run once a minute.
pub fn start(app: AppHandle) {
    source("claude-plan", "Claude plan usage (Anthropic)", "claude-cli", 15_000);
    source("codex-plan", "ChatGPT plan usage (Codex logs)", "codex-cli", 60_000);
    source("claude-logs", "Claude Code session logs", "claude-cli", 10_000);
    source("codex-logs", "Codex session logs", "codex-cli", 10_000);
    crate::insights::register_sources();
    std::thread::spawn(move || {
        let mut last_roll = 0i64;
        loop {
            let started = std::time::Instant::now();
            let plans = tauri::async_runtime::block_on(crate::plan_usage::plan_usage(app.clone(), false)).unwrap_or_default();
            let db = app.state::<Db>();
            let live = crate::live_usage::poll_all(&db);
            crate::status_line::remember(&plans);
            crate::insights::tick(&app, &plans, &live);
            crate::guards::tick(&app, &plans, &live);
            let readings = flush(&db);
            let now = now_ms();
            if now - last_roll >= 60_000 {
                let _ = rollup(&db, now);
                last_roll = now;
            }
            let _ = app.emit("omnex://usage-live", LivePush { plans, live, readings, at: now });
            let spent = started.elapsed();
            std::thread::sleep(std::time::Duration::from_millis(1_000).saturating_sub(spent));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(ts: i64, acct: &str, v: f64) -> RollRow {
        (ts, "claude-cli".into(), acct.into(), "tokens.total".into(), v, v, v, 1)
    }

    #[test]
    fn folds_readings_into_minutes() {
        let rows = vec![row(60_000, "a", 5.0), row(90_000, "a", 7.0), row(125_000, "a", 1.0)];
        let f = fold(&rows, 60_000);
        let m1 = f[&(60_000, "claude-cli".into(), "a".into(), "tokens.total".into())];
        assert_eq!((m1.sum, m1.max, m1.last, m1.n), (12.0, 7.0, 7.0, 2));
        assert_eq!(f[&(120_000, "claude-cli".into(), "a".into(), "tokens.total".into())].sum, 1.0);
    }

    #[test]
    fn series_sums_counters_and_adds_last_levels_across_accounts() {
        // (ts, account, last, sum, max, n)
        let rows = vec![
            (0, "a".to_string(), 10.0, 10.0, 10.0, 1),
            (500, "b".to_string(), 30.0, 30.0, 30.0, 1),
            (900, "a".to_string(), 20.0, 20.0, 20.0, 1),
            (1_500, "a".to_string(), 40.0, 40.0, 40.0, 1),
        ];
        let sum = series_points(&rows, 0, 1_000, "sum");
        assert_eq!(sum, vec![Point { ts: 0, value: 60.0 }, Point { ts: 1_000, value: 40.0 }]);
        let last = series_points(&rows, 0, 1_000, "last");
        assert_eq!(last[0].value, 50.0, "a's last (20) + b's last (30)");
        assert_eq!(series_points(&rows, 0, 1_000, "max")[0].value, 30.0);
        assert_eq!(series_points(&rows, 0, 1_000, "avg")[0].value, 20.0);
    }

    #[test]
    fn gauges_are_recorded_on_change_or_once_a_minute() {
        let before = BUS.lock().unwrap().pending.len();
        gauge(1_000, "t-ai", "x", "context.pct", 40.0, "t");
        gauge(2_000, "t-ai", "x", "context.pct", 40.0, "t");
        gauge(3_000, "t-ai", "x", "context.pct", 41.0, "t");
        gauge(70_000, "t-ai", "x", "context.pct", 41.0, "t");
        let b = BUS.lock().unwrap();
        let mine = b.pending[before..].iter().filter(|r| r.ai == "t-ai").count();
        assert_eq!(mine, 3);
    }

    #[test]
    fn late_readings_land_after_the_rolled_minutes() {
        let now = 10 * 3_600_000;
        let rolled = now - 30_000;
        assert_eq!(stored_ts(now - 5_000, rolled, now), now - 5_000, "not yet rolled: unchanged");
        assert_eq!(stored_ts(now - 3 * 3_600_000, rolled, now), rolled, "hours-old reading still counted");
        // Before the first roll-up (watermark 0) an old reading moves into the last hour, inside what roll-up reads.
        assert_eq!(stored_ts(0, 0, now), now - 3_600_000);
    }

    #[test]
    fn source_status() {
        let mut s = SourceHealth { expected_ms: 10_000, ..Default::default() };
        assert_eq!(status_of(&s, 100_000), "waiting");
        s.last_ok = Some(95_000);
        assert_eq!(status_of(&s, 100_000), "live");
        assert_eq!(status_of(&s, 200_000), "stale");
        s.last_error = Some("boom".into());
        s.error_at = Some(96_000);
        assert_eq!(status_of(&s, 100_000), "error");
    }

    #[test]
    fn budgets_are_the_n202_targets() {
        assert_eq!(BUDGET_WINDOW_MS, 1_500);
        assert_eq!(BUDGET_PAGE_MS, 100);
        assert_eq!(BUDGET_IDLE_MEMORY_MB, 400.0);
        assert_eq!(crate::channels::BUDGET_START_MS, BUDGET_WINDOW_MS, "Settings → About shows the same budgets");
        assert_eq!(crate::channels::BUDGET_MEMORY_MB, BUDGET_IDLE_MEMORY_MB);
    }

    /// The fastest of three tries, so one busy moment on the test machine doesn't count.
    fn fastest<T>(mut f: impl FnMut() -> T) -> (u128, T) {
        let mut best = (u128::MAX, None);
        for _ in 0..3 {
            let t = std::time::Instant::now();
            let v = f();
            let ms = t.elapsed().as_millis();
            if ms < best.0 { best = (ms, Some(v)); }
        }
        (best.0, best.1.unwrap())
    }

    #[test]
    fn fifty_thousand_messages_stay_within_the_page_budget() {
        // N202: 500 chats of 100 messages each, written the way an import writes them, in a database file.
        let dir = std::env::temp_dir().join(format!("omnex-speed-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::open(&dir).unwrap();
        let convs: Vec<crate::portability::ImportedConversation> = (0..500)
            .map(|c| crate::portability::ImportedConversation {
                source: format!("speed:{c}"),
                title: format!("Chat {c}"),
                created_at: 1_700_000_000_000 + c as i64 * 1_000,
                messages: (0..100)
                    .map(|m| crate::portability::ImportedMessage {
                        role: if m % 2 == 0 { "user".into() } else { "assistant".into() },
                        text: format!("Message {m} of chat {c}: the quick brown fox number {} jumps over the lazy dog.", c * 100 + m),
                        created_at: 1_700_000_000_000 + c as i64 * 1_000 + m as i64,
                        model: None,
                    })
                    .collect(),
            })
            .collect();
        let r = db.import_conversations("default", "Speed", &convs).unwrap();
        assert_eq!(r.messages, 50_000);
        let budget = BUDGET_PAGE_MS as u128;
        // Opening Chat: the chat list with message counts, then the newest chat.
        let (ms, list) = fastest(|| db.conversations().unwrap());
        assert_eq!(list.len(), 500);
        eprintln!("N202 speed: chat list {ms} ms");
        assert!(ms <= budget, "chat list took {ms} ms (budget {budget} ms)");
        let newest = list[0].id.clone();
        let (ms, msgs) = fastest(|| db.messages(&newest).unwrap());
        assert_eq!(msgs.len(), 100);
        eprintln!("N202 speed: open chat {ms} ms");
        assert!(ms <= budget, "opening a chat took {ms} ms (budget {budget} ms)");
        // Searching every message.
        let (ms, hits) = fastest(|| db.search_messages("fox 4242", None, 50).unwrap());
        assert!(!hits.is_empty());
        eprintln!("N202 speed: search {ms} ms");
        assert!(ms <= budget, "search took {ms} ms (budget {budget} ms)");
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rollup_moves_minutes_and_hours_and_prunes() {
        let dir = std::env::temp_dir().join(format!("omnex-metrics-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::open(&dir).unwrap();
        let now = 10 * 3_600_000 + 5 * 60_000; // 10:05
        db.with_conn(|c| {
            for (ts, v) in [(now - 4 * 60_000, 3.0), (now - 4 * 60_000 + 10_000, 4.0), (now - 2 * 60_000, 5.0)] {
                c.execute("INSERT INTO metric_raw(ts,ai,account,metric,value,source) VALUES(?1,'claude-cli','default','tokens.total',?2,'t')", params![ts, v])?;
            }
            Ok(())
        }).unwrap();
        rollup(&db, now).unwrap();
        let total: f64 = db.with_conn(|c| Ok(c.query_row("SELECT SUM(sum) FROM metric_min", [], |r| r.get(0))?)).unwrap();
        assert_eq!(total, 12.0);
        // Running again doesn't count the same minutes twice.
        rollup(&db, now + 1_000).unwrap();
        let again: f64 = db.with_conn(|c| Ok(c.query_row("SELECT SUM(sum) FROM metric_min", [], |r| r.get(0))?)).unwrap();
        assert_eq!(again, 12.0);
        // An hour later the minutes roll into the 10:00 hour.
        rollup(&db, now + 3_600_000).unwrap();
        let hour: f64 = db.with_conn(|c| Ok(c.query_row("SELECT sum FROM metric_hour WHERE bucket=?1", [10 * 3_600_000i64], |r| r.get(0))?)).unwrap();
        assert_eq!(hour, 12.0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
