//! 5.7: what the usage history turns into.
//! - N71 pace and forecasts: how fast each plan window fills and when it would run out; reset reminders.
//! - N72 smart alerts: pace, context nearly full, unusual usage, the Monday summary; quiet hours.
//! - N73 subscription value: subscription tokens priced at API list prices.
//! - N81 local AI and GPU: NVIDIA GPU load, memory, temperature and power; models loaded in Ollama.
//! - N82 voice credits: ElevenLabs characters used, limit and reset.
//! - N83 export: the whole history as CSV or JSON.
use crate::{
    error::{AppError, AppResult},
    plan_usage::PlanUsage,
    live_usage::LiveUsage,
    storage::{now_ms, Db},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Manager, State};

// ---------- pace (pure, tested) ----------

/// Percent per hour from (ts, percent) readings, using the last hour (needs at least 10 minutes of data).
pub fn pace_per_hour(points: &[(i64, f64)]) -> Option<f64> {
    let (&(t0, p0), &(t1, p1)) = (points.first()?, points.last()?);
    if t1 - t0 < 10 * 60_000 || p1 < p0 { return None; }
    Some((p1 - p0) / ((t1 - t0) as f64 / 3_600_000.0))
}

/// When a window reaches 100% at this pace, if that's before it resets.
pub fn full_at(now: i64, percent: f64, per_hour: f64, resets_at: Option<i64>) -> Option<i64> {
    if per_hour <= 0.01 || percent >= 100.0 { return None; }
    let at = now + ((100.0 - percent) / per_hour * 3_600_000.0) as i64;
    match resets_at { Some(r) if at >= r => None, _ => Some(at) }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pace { pub ai: String, pub account: String, pub kind: String, pub percent: f64, pub per_hour: Option<f64>, pub full_at: Option<i64>, pub resets_at: Option<i64> }

fn gauge_points(db: &Db, ai: &str, account: &str, metric: &str, from: i64) -> Vec<(i64, f64)> {
    db.with_conn(|c| {
        Ok(c.prepare_cached("SELECT ts,value FROM metric_raw WHERE metric=?1 AND ai=?2 AND account=?3 AND ts>=?4 ORDER BY ts")?
            .query_map(params![metric, ai, account, from], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?)
    })
    .unwrap_or_default()
}

/// 5.12 (USE-07): the accounts plan_usage actually read (by activity), so paces and step notices
/// use the same account the gauges were filed under.
fn accounts_now() -> [String; 2] {
    ["claude-cli", "codex-cli"].map(|p| {
        crate::plan_usage::account_in_use(p)
            .or_else(|| crate::accounts::cli_env(p).and_then(|(_, h)| std::path::Path::new(&h).file_name().map(|n| n.to_string_lossy().into_owned())))
            .unwrap_or_else(|| "default".into())
    })
}

fn paces(db: &Db, plans: &[PlanUsage]) -> Vec<Pace> {
    let now = now_ms();
    let accts = accounts_now();
    let mut out = Vec::new();
    for (u, acct) in plans.iter().zip(accts.iter()) {
        for w in &u.windows {
            let pts = gauge_points(db, &u.provider_id, acct, &format!("plan.{}", w.kind), now - 3_600_000);
            let per_hour = pace_per_hour(&pts);
            out.push(Pace { ai: u.provider_id.clone(), account: acct.clone(), kind: w.kind.clone(), percent: w.percent, per_hour, full_at: per_hour.and_then(|p| full_at(now, w.percent, p, w.resets_at)), resets_at: w.resets_at });
        }
    }
    out
}

static LAST_PLANS: LazyLock<Mutex<Vec<PlanUsage>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// 5.8.4 (N107): the newest plan meters (for the phone's status snapshot).
pub fn last_plans() -> Vec<PlanUsage> {
    LAST_PLANS.lock().map(|g| g.clone()).unwrap_or_default()
}

/// Pace and forecast for each plan window of the accounts in use.
#[tauri::command]
pub fn plan_pace(db: State<'_, Db>) -> Vec<Pace> {
    let plans = LAST_PLANS.lock().map(|g| g.clone()).unwrap_or_default();
    paces(&db, &plans)
}

// ---------- alerts ----------

#[derive(Default)]
struct AlertState { sent: HashSet<String>, last_context: i64, last_tick: i64, gpu_at: i64, ollama_at: i64, voice_at: i64 }
static ALERTS: LazyLock<Mutex<AlertState>> = LazyLock::new(|| Mutex::new(AlertState::default()));

fn on(db: &Db, key: &str) -> bool { db.setting_get(key).ok().flatten().as_deref() != Some("0") }

/// "22-7" style quiet hours (local time); alerts are still kept in the Inbox, just not popped up.
pub fn in_quiet_hours(spec: Option<&str>, hour: u32) -> bool {
    let Some((a, b)) = spec.and_then(|s| s.split_once('-')) else { return false };
    let (Ok(a), Ok(b)) = (a.trim().parse::<u32>(), b.trim().parse::<u32>()) else { return false };
    if a == b { return false; }
    if a < b { hour >= a && hour < b } else { hour >= a || hour < b }
}

fn alert(db: &Db, kind: &str, key: String, title: &str, body: &str, provider: Option<&str>) {
    let fresh = ALERTS.lock().map(|mut g| g.sent.insert(key)).unwrap_or(false);
    if !fresh || !on(db, &format!("alerts.{kind}")) { return; }
    use chrono::Timelike;
    let quiet = in_quiet_hours(db.setting_get("alerts.quiet").ok().flatten().as_deref(), chrono::Local::now().hour());
    crate::notify::push_with(kind, title, body, provider, None, !quiet);
}

/// 5.12 (USE-09): agent notices (Claude Code hooks, Codex notify, permission prompts) honor the
/// "An agent finished" / "An agent is waiting" switches and quiet hours. Off or quiet = Inbox only.
pub fn agent_notice(db: &Db, kind: &str, title: &str, body: &str, provider: Option<&str>) {
    use chrono::Timelike;
    let quiet = in_quiet_hours(db.setting_get("alerts.quiet").ok().flatten().as_deref(), chrono::Local::now().hour());
    crate::notify::push_with(kind, title, body, provider, None, on(db, &format!("alerts.{kind}")) && !quiet);
}

/// 5.7.1 (owner: "too many usage notices; once every 10-15% used"). Given the last notified step and the
/// window's reset (minutes), returns the step to announce now (if any) and the state to keep. The first
/// reading and each new window cycle only set the starting point; a notice comes when usage crosses into a
/// new step of `step` percent.
pub fn step_notice(prev: Option<(i64, i64)>, pct: f64, step: f64, reset_min: i64) -> (Option<i64>, (i64, i64)) {
    let band = (pct.clamp(0.0, 100.0) / step.max(1.0)).floor() as i64;
    match prev {
        None => (None, (band, reset_min)),
        Some((_, r)) if (r - reset_min).abs() > 30 => (None, (band, reset_min)),
        Some((b, _)) if band > b && band >= 1 => (Some(band), (band, reset_min)),
        Some((b, _)) => (None, (b.max(band), reset_min)),
    }
}

fn state_get(db: &Db, key: &str) -> Option<i64> {
    db.with_conn(|c| Ok(c.query_row("SELECT value FROM metric_state WHERE key=?1", [key], |r| r.get::<_, i64>(0))?)).ok()
}
fn state_set(db: &Db, key: &str, v: i64) {
    let _ = db.with_conn(|c| { c.execute("INSERT INTO metric_state(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, v])?; Ok(()) });
}
/// Notices that must survive a restart (once per week, once per step): true the first time `v` is seen.
fn once_persisted(db: &Db, key: &str, v: i64) -> bool {
    if state_get(db, key) == Some(v) { return false; }
    state_set(db, key, v);
    true
}

fn brand(ai: &str) -> &str { if ai == "claude-cli" { "Claude" } else { "ChatGPT" } }
fn when(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms).single().map(|d| d.format("%a %-I:%M %p").to_string()).unwrap_or_default()
}
fn span(ms: i64) -> String { let m = ms / 60_000; if m >= 120 { format!("{} h", m / 60) } else { format!("{m} min") } }

fn check_alerts(db: &Db, plans: &[PlanUsage], live: &[LiveUsage]) {
    let now = now_ms();
    // Plan usage: one notice each time a window crosses another step (15% by default), with the pace
    // forecast when it would run out before resetting.
    let step = db.setting_get("alerts.usageStep").ok().flatten().and_then(|v| v.parse::<f64>().ok()).filter(|v| (5.0..=50.0).contains(v)).unwrap_or(15.0);
    for p in paces(db, plans) {
        let base = format!("alert.step.{}.{}.{}", p.ai, p.account, p.kind);
        let prev = state_get(db, &format!("{base}.band")).zip(state_get(db, &format!("{base}.reset")));
        let reset_min = p.resets_at.map(|r| r / 60_000).unwrap_or(0);
        let (notify, (band, reset)) = step_notice(prev, p.percent, step, reset_min);
        state_set(db, &format!("{base}.band"), band);
        state_set(db, &format!("{base}.reset"), reset);
        if notify.is_none() || p.percent >= 100.0 { continue; } // 100% has its own "out of usage" notice
        let label = plans.iter().find(|u| u.provider_id == p.ai).and_then(|u| u.windows.iter().find(|w| w.kind == p.kind)).map(|w| w.label.clone()).unwrap_or(p.kind.clone());
        let resets = p.resets_at.map(|r| format!("Resets {}.", when(r))).unwrap_or_default();
        let pace = match (p.full_at, p.resets_at) { (Some(full), Some(r)) => format!(" At this pace it runs out {}, {} before it resets.", when(full), span(r - full)), (Some(full), None) => format!(" At this pace it runs out {}.", when(full)), _ => String::new() };
        alert(db, "pace", format!("{base}/{band}/{reset}"), &format!("{} {label} at {:.0}%", brand(&p.ai), p.percent), &format!("{resets}{pace}"), Some(&p.ai));
    }
    for l in live {
        if let Some(s) = &l.current && let Some(w) = s.context_window.filter(|w| *w > 0) {
            let pct = s.context_used as f64 / w as f64 * 100.0;
            let quiet_ctx = ALERTS.lock().map(|g| now - g.last_context < 30 * 60_000).unwrap_or(true);
            if pct >= 80.0 && now - s.updated_at < 10 * 60_000 && !quiet_ctx && !ALERTS.lock().map(|g| g.sent.contains(&format!("ctx/{}", s.id))).unwrap_or(true) {
                if let Ok(mut g) = ALERTS.lock() { g.last_context = now; }
                let place = s.project.clone().unwrap_or_else(|| "a session".into());
                alert(db, "context", format!("ctx/{}", s.id), &format!("Context {pct:.0}% full in {place}"),
                    &format!("{} will compact soon and may lose detail. Finish the step or start a fresh session.", if l.provider_id == "claude-cli" { "Claude Code" } else { "Codex" }), Some(&l.provider_id));
            }
        }
    }
    // Unusual usage: the last hour used over 3× the usual hour (last 7 days) and at least 300k tokens.
    let (last_hour, week): (f64, f64) = db.with_conn(|c| {
        let a: f64 = c.query_row("SELECT COALESCE(SUM(value),0) FROM metric_raw WHERE metric='tokens.total' AND ts>=?1", [now - 3_600_000], |r| r.get(0))?;
        let b: f64 = c.query_row("SELECT COALESCE(SUM(sum),0) FROM metric_hour WHERE metric='tokens.total' AND bucket>=?1", [now - 7 * 86_400_000], |r| r.get(0))?;
        Ok((a, b))
    }).unwrap_or((0.0, 0.0));
    let usual = week / (7.0 * 24.0);
    if last_hour >= 300_000.0 && usual > 0.0 && last_hour > usual * 3.0 {
        alert(db, "spike", format!("spike/{}", now / (6 * 3_600_000)), "Unusual AI usage", &format!("{:.1}M tokens in the last hour, about {:.0}× your usual hour.", last_hour / 1e6, last_hour / usual), None);
    }
    // Monday summary (from 9 AM), once a week.
    use chrono::{Datelike, Timelike};
    let t = chrono::Local::now();
    if t.weekday() == chrono::Weekday::Mon && t.hour() >= 9 {
        let totals: Vec<(String, f64)> = db.with_conn(|c| {
            Ok(c.prepare("SELECT ai, SUM(sum) FROM metric_hour WHERE metric='tokens.total' AND bucket>=?1 GROUP BY ai ORDER BY 2 DESC")?
                .query_map([now - 7 * 86_400_000], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?)
        }).unwrap_or_default();
        if !totals.is_empty() {
            let body = totals.iter().map(|(ai, n)| format!("{} {:.1}M tokens", brand(ai), n / 1e6)).collect::<Vec<_>>().join(", ");
            if once_persisted(db, "alert.weekly", t.iso_week().week() as i64) { alert(db, "weekly", format!("weekly/{}", t.iso_week().week()), "Your AI week", &format!("Last 7 days: {body}. Open Usage for the full picture."), None); }
        }
    }
}

// ---------- reset reminders ----------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Reminder { pub at: i64, pub title: String }

fn reminders_path(app: &AppHandle) -> Option<std::path::PathBuf> { crate::versions::data_dir(app.path()).ok().map(|d| d.join("reminders.json")) }
fn reminders(app: &AppHandle) -> Vec<Reminder> { reminders_path(app).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default() }
fn save_reminders(app: &AppHandle, v: &[Reminder]) { if let Some(p) = reminders_path(app) { let _ = std::fs::write(p, serde_json::to_string(v).unwrap_or_default()); } }

/// "Tell me when it resets": a notice at `at`.
#[tauri::command]
pub fn reset_remind(app: AppHandle, at: i64, title: String, on: bool) -> Vec<Reminder> {
    let mut v = reminders(&app);
    v.retain(|r| !(r.at == at && r.title == title));
    if on { v.push(Reminder { at, title }); }
    save_reminders(&app, &v);
    v
}
#[tauri::command]
pub fn reset_reminders(app: AppHandle) -> Vec<Reminder> { reminders(&app) }

fn fire_reminders(app: &AppHandle) {
    let now = now_ms();
    let v = reminders(app);
    let (due, keep): (Vec<_>, Vec<_>) = v.into_iter().partition(|r| r.at <= now);
    if due.is_empty() { return; }
    for r in &due { crate::notify::push("reset", &r.title, "It's ready to use again.", None, None); }
    save_reminders(app, &keep);
}

// ---------- local AI and GPU ----------

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gpu { pub name: String, pub util: f64, pub mem_used_mb: f64, pub mem_total_mb: f64, pub temp_c: f64, pub power_w: Option<f64> }

/// One line of `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits`.
pub fn parse_nvidia(line: &str) -> Option<Gpu> {
    let f: Vec<&str> = line.split(',').map(str::trim).collect();
    if f.len() < 5 { return None; }
    let n = |i: usize| f.get(i).and_then(|v| v.parse::<f64>().ok());
    Some(Gpu { name: f[0].to_string(), util: n(1)?, mem_used_mb: n(2)?, mem_total_mb: n(3)?, temp_c: n(4)?, power_w: n(5) })
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel { pub name: String, pub size_vram_mb: f64, pub expires_at: Option<String> }

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalLive { pub gpu: Option<Gpu>, pub ollama_running: bool, pub models: Vec<LocalModel>, pub tok_per_s: Option<f64>, pub as_of: i64 }

static LOCAL: LazyLock<Mutex<LocalLive>> = LazyLock::new(|| Mutex::new(LocalLive::default()));

fn run_quiet(cmd: &str, args: &[&str]) -> Option<String> {
    let mut c = std::process::Command::new(cmd);
    c.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no console window
    }
    let out = c.output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn sample_gpu() {
    let line = run_quiet("nvidia-smi", &["--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw", "--format=csv,noheader,nounits"]);
    let gpu = line.as_deref().and_then(|t| t.lines().next()).and_then(parse_nvidia);
    if let Some(g) = &gpu {
        let now = now_ms();
        crate::metrics::ok("gpu", Some(g.name.clone()));
        for (m, v) in [("gpu.util", g.util), ("gpu.mem_used_mb", g.mem_used_mb), ("gpu.temp_c", g.temp_c)] { crate::metrics::gauge(now, "local", "default", m, v, "gpu"); }
        if let Some(p) = g.power_w { crate::metrics::gauge(now, "local", "default", "gpu.power_w", p, "gpu"); }
    }
    if let Ok(mut l) = LOCAL.lock() { l.gpu = gpu; l.as_of = now_ms(); }
}

fn sample_ollama(db: &Db) {
    let base = crate::local_center::base(db, "ollama").unwrap_or_else(|_| "http://127.0.0.1:11434".into());
    let res = tauri::async_runtime::block_on(async {
        let c = reqwest::Client::builder().timeout(std::time::Duration::from_millis(1_500)).build().ok()?;
        c.get(format!("{}/api/ps", base.trim_end_matches('/'))).send().await.ok()?.json::<Value>().await.ok()
    });
    let models: Vec<LocalModel> = res.as_ref().and_then(|v| v.get("models")).and_then(Value::as_array).map(|a| a.iter().map(|m| LocalModel {
        name: m.get("name").and_then(Value::as_str).unwrap_or("?").into(),
        size_vram_mb: m.get("size_vram").and_then(Value::as_f64).unwrap_or(0.0) / 1_048_576.0,
        expires_at: m.get("expires_at").and_then(Value::as_str).map(str::to_string),
    }).collect()).unwrap_or_default();
    if res.is_some() {
        crate::metrics::ok("ollama", Some(format!("{} model(s) loaded", models.len())));
        crate::metrics::gauge(now_ms(), "ollama", "default", "local.loaded", models.len() as f64, "ollama");
    }
    if let Ok(mut l) = LOCAL.lock() { l.ollama_running = res.is_some(); l.models = models; }
}

/// GPU and local models right now.
#[tauri::command]
pub fn local_live(db: State<'_, Db>) -> LocalLive {
    let mut l = LOCAL.lock().map(|g| g.clone()).unwrap_or_default();
    l.tok_per_s = db.with_conn(|c| Ok(c.query_row("SELECT value FROM metric_raw WHERE metric='local.tok_per_s' ORDER BY ts DESC LIMIT 1", [], |r| r.get(0))?)).ok();
    l
}

// ---------- voice credits (ElevenLabs) ----------

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct VoiceCredits { pub connected: bool, pub tier: Option<String>, pub used: f64, pub limit: f64, pub resets_at: Option<i64>, pub note: Option<String>, pub as_of: i64 }
static VOICE: LazyLock<Mutex<VoiceCredits>> = LazyLock::new(|| Mutex::new(VoiceCredits::default()));

fn elevenlabs_key() -> Option<String> {
    crate::security::read("elevenlabs").ok().flatten().or_else(|| std::env::var("ELEVENLABS_API_KEY").ok()).filter(|k| !k.trim().is_empty())
}

fn sample_voice() {
    let Some(key) = elevenlabs_key() else { if let Ok(mut v) = VOICE.lock() { *v = VoiceCredits::default(); } return };
    let res = tauri::async_runtime::block_on(async {
        let c = reqwest::Client::builder().timeout(std::time::Duration::from_secs(10)).build().ok()?;
        let r = c.get("https://api.elevenlabs.io/v1/user/subscription").header("xi-api-key", key).send().await.ok()?;
        Some((r.status().as_u16(), r.json::<Value>().await.ok()))
    });
    let mut v = VoiceCredits { connected: true, as_of: now_ms(), ..Default::default() };
    match res {
        Some((200, Some(j))) => {
            v.tier = j.get("tier").and_then(Value::as_str).map(str::to_string);
            v.used = j.get("character_count").and_then(Value::as_f64).unwrap_or(0.0);
            v.limit = j.get("character_limit").and_then(Value::as_f64).unwrap_or(0.0);
            v.resets_at = j.get("next_character_count_reset_unix").and_then(Value::as_i64).map(|s| s * 1000);
            crate::metrics::ok("elevenlabs", v.tier.clone());
            crate::metrics::gauge(v.as_of, "elevenlabs", "default", "voice.chars_used", v.used, "elevenlabs");
            if v.limit > 0.0 { crate::metrics::gauge(v.as_of, "elevenlabs", "default", "voice.pct", v.used / v.limit * 100.0, "elevenlabs"); }
        }
        Some((401, _)) => { v.note = Some("ElevenLabs didn't accept the key.".into()); crate::metrics::fail("elevenlabs", "ElevenLabs didn't accept the key."); }
        _ => { v.note = Some("Couldn't reach ElevenLabs just now.".into()); crate::metrics::fail("elevenlabs", "Couldn't reach ElevenLabs."); }
    }
    if let Ok(mut g) = VOICE.lock() { *g = v; }
}

/// ElevenLabs characters used, limit and next reset (if a key is saved or ELEVENLABS_API_KEY is set).
#[tauri::command]
pub async fn voice_credits(force: bool) -> VoiceCredits {
    if force { let _ = tauri::async_runtime::spawn_blocking(sample_voice).await; }
    VOICE.lock().map(|g| g.clone()).unwrap_or_default()
}

// ---------- subscription value (N73) ----------

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ValueRow { pub ai: String, pub account: String, pub model: String, pub input: f64, pub output: f64, pub cache_read: f64, pub cache_write: f64, pub usd: Option<f64> }

/// API list price per 1M tokens (input, output) for a subscription model, or None if unknown.
pub fn list_price(ai: &str, model: &str) -> Option<(f64, f64)> {
    let m = model.split('[').next().unwrap_or(model).trim();
    if ai == "claude-cli" {
        // Longest built-in id that the model starts with ("claude-opus-5-5-20261101" → claude-opus-5-5).
        return crate::pricing::claude_prices().filter(|(id, _)| m.starts_with(id)).max_by_key(|(id, _)| id.len()).map(|(_, p)| p);
    }
    crate::usage::catalog_price("openai", m).map(|p| (p.input_per_m, p.output_per_m))
}

/// Value of the tokens at list prices: cache reads at 10% and cache writes at 125% of the input price.
pub fn value_of(r: &ValueRow) -> Option<f64> {
    let (i, o) = list_price(&r.ai, &r.model)?;
    Some((r.input * i + r.output * o + r.cache_read * i * 0.1 + r.cache_write * i * 1.25) / 1_000_000.0)
}

pub fn value_rows(totals: &[(String, String, String, f64)]) -> Vec<ValueRow> {
    let mut by: HashMap<(String, String, String), ValueRow> = HashMap::new();
    for (ai, acct, metric, n) in totals {
        let Some(rest) = metric.strip_prefix("model.") else { continue };
        let Some((model, kind)) = rest.rsplit_once('.') else { continue };
        let r = by.entry((ai.clone(), acct.clone(), model.to_string())).or_insert_with(|| ValueRow { ai: ai.clone(), account: acct.clone(), model: model.into(), ..Default::default() });
        match kind { "input" => r.input += n, "output" => r.output += n, "cache_read" => r.cache_read += n, "cache_write" => r.cache_write += n, _ => {} }
    }
    let mut v: Vec<ValueRow> = by.into_values().map(|mut r| { r.usd = value_of(&r); r }).collect();
    v.sort_by(|a, b| b.usd.unwrap_or(0.0).total_cmp(&a.usd.unwrap_or(0.0)));
    v
}

/// API list price per 1M tokens (input, output) for a subscription model, for the cost line under chat answers.
#[tauri::command]
pub fn model_list_price(ai: String, model: String) -> Option<(f64, f64)> { list_price(&ai, &model) }

/// What the subscription usage since `from` would have cost at API list prices, per account and model.
#[tauri::command]
pub fn plan_value(db: State<'_, Db>, from: i64) -> AppResult<Vec<ValueRow>> {
    let totals = crate::metrics::metrics_totals(db, "model.".into(), from)?;
    Ok(value_rows(&totals))
}

// ---------- export (N83) ----------

/// (resolution, time, ai, account, metric, sum, max, last, count)
type ExportRow = (String, i64, String, String, String, f64, f64, f64, i64);

/// Asks where to save, then writes the whole usage history as CSV or JSON. None if the person cancels.
#[tauri::command]
pub async fn metrics_export(app: AppHandle, format: String) -> AppResult<Option<(String, usize)>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let ext = if format == "json" { "json" } else { "csv" };
        let name = format!("omnex-usage-{}.{ext}", chrono::Local::now().format("%Y-%m-%d"));
        let Some(path) = app.dialog().file().set_title("Export usage history").set_file_name(&name).add_filter(ext.to_uppercase(), &[ext]).blocking_save_file() else { return Ok(None) };
        let path = path.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        let n = write_export(&app.state::<Db>(), &path.to_string_lossy(), &format)?;
        Ok(Some((path.to_string_lossy().into_owned(), n)))
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

fn write_export(db: &Db, path: &str, format: &str) -> AppResult<usize> {
    let rows: Vec<ExportRow> = db.with_conn(|c| {
        let mut out = Vec::new();
        for (table, sql) in [
            ("hour", "SELECT bucket,ai,account,metric,sum,max,last,n FROM metric_hour ORDER BY bucket"),
            ("minute", "SELECT bucket,ai,account,metric,sum,max,last,n FROM metric_min ORDER BY bucket"),
            ("raw", "SELECT ts,ai,account,metric,value,value,value,1 FROM metric_raw ORDER BY ts"),
        ] {
            let mut st = c.prepare(sql)?;
            let it = st.query_map([], |r| Ok((table.to_string(), r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))?;
            for x in it { out.push(x?); }
        }
        Ok(out)
    })?;
    let text = if format == "json" {
        serde_json::to_string_pretty(&rows.iter().map(|(t, ts, ai, acct, m, sum, max, last, n)| serde_json::json!({"resolution": t, "time": ts, "ai": ai, "account": acct, "metric": m, "sum": sum, "max": max, "last": last, "count": n})).collect::<Vec<_>>()).unwrap_or_default()
    } else {
        let mut s = String::from("resolution,time,iso_time,ai,account,metric,sum,max,last,count\n");
        for (t, ts, ai, acct, m, sum, max, last, n) in &rows {
            let iso = chrono::DateTime::from_timestamp_millis(*ts).map(|d| d.to_rfc3339()).unwrap_or_default();
            s.push_str(&format!("{t},{ts},{iso},{ai},{acct},{m},{sum},{max},{last},{n}\n"));
        }
        s
    };
    std::fs::write(path, text).map_err(|e| AppError::Invalid(format!("Couldn't save the file: {e}")))?;
    Ok(rows.len())
}

// ---------- loop ----------

/// Called by the usage loop every second; each part runs on its own schedule.
pub fn tick(app: &AppHandle, plans: &[PlanUsage], live: &[LiveUsage]) {
    if let Ok(mut g) = LAST_PLANS.lock() { *g = plans.to_vec(); }
    let now = now_ms();
    let (alerts_due, gpu_due, ollama_due, voice_due) = match ALERTS.lock() {
        Ok(mut s) => {
            let a = now - s.last_tick >= 5_000;
            let g = now - s.gpu_at >= 5_000;
            let o = now - s.ollama_at >= 10_000;
            let v = now - s.voice_at >= 300_000;
            if a { s.last_tick = now; }
            if g { s.gpu_at = now; }
            if o { s.ollama_at = now; }
            if v { s.voice_at = now; }
            (a, g, o, v)
        }
        Err(_) => return,
    };
    let db = app.state::<Db>();
    if alerts_due { check_alerts(&db, plans, live); fire_reminders(app); }
    if gpu_due { sample_gpu(); }
    if ollama_due { sample_ollama(&db); }
    if voice_due { std::thread::spawn(sample_voice); }
}

pub fn register_sources() {
    crate::metrics::source("gpu", "GPU (NVIDIA)", "local", 10_000);
    crate::metrics::source("ollama", "Ollama (local models)", "ollama", 20_000);
    crate::metrics::source("elevenlabs", "ElevenLabs voice credits", "elevenlabs", 600_000);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pace_and_forecast() {
        let h = 3_600_000;
        assert_eq!(pace_per_hour(&[(0, 40.0), (h / 2, 50.0)]), Some(20.0));
        assert_eq!(pace_per_hour(&[(0, 40.0), (60_000, 50.0)]), None, "under 10 minutes of data");
        assert_eq!(pace_per_hour(&[(0, 40.0), (h, 10.0)]), None, "it reset");
        assert_eq!(full_at(0, 80.0, 10.0, None), Some(2 * h));
        assert_eq!(full_at(0, 80.0, 10.0, Some(h)), None, "resets before it runs out");
        assert_eq!(full_at(0, 80.0, 0.0, None), None);
    }

    #[test]
    fn usage_notices_once_per_step() {
        // First reading only sets the starting point.
        assert_eq!(step_notice(None, 37.0, 15.0, 100), (None, (2, 100)));
        // Small rises inside the same step: nothing.
        assert_eq!(step_notice(Some((2, 100)), 44.0, 15.0, 100), (None, (2, 100)));
        // Crossing 45%: one notice.
        assert_eq!(step_notice(Some((2, 100)), 45.5, 15.0, 100), (Some(3), (3, 100)));
        // Wobbling back under doesn't re-arm it.
        assert_eq!(step_notice(Some((3, 100)), 44.9, 15.0, 100), (None, (3, 100)));
        assert_eq!(step_notice(Some((3, 100)), 46.0, 15.0, 100), (None, (3, 100)));
        // A new window (reset moved) starts over quietly.
        assert_eq!(step_notice(Some((5, 100)), 3.0, 15.0, 400), (None, (0, 400)));
        // Reset time jitter of a few minutes is the same window.
        assert_eq!(step_notice(Some((1, 100)), 31.0, 15.0, 102), (Some(2), (2, 102)));
        // A 10% step.
        assert_eq!(step_notice(Some((4, 9)), 50.0, 10.0, 9), (Some(5), (5, 9)));
    }

    #[test]
    fn quiet_hours() {
        assert!(in_quiet_hours(Some("22-7"), 23));
        assert!(in_quiet_hours(Some("22-7"), 3));
        assert!(!in_quiet_hours(Some("22-7"), 12));
        assert!(in_quiet_hours(Some("13-14"), 13));
        assert!(!in_quiet_hours(None, 3));
        assert!(!in_quiet_hours(Some("x"), 3));
    }

    #[test]
    fn reads_nvidia_smi() {
        let g = parse_nvidia("NVIDIA GeForce RTX 4070, 37, 5120, 12282, 61, 88.40").unwrap();
        assert_eq!((g.util, g.mem_used_mb, g.temp_c, g.power_w), (37.0, 5120.0, 61.0, Some(88.4)));
        assert_eq!(parse_nvidia("NVIDIA X, 5, 100, 200, 40, [N/A]").unwrap().power_w, None);
        assert!(parse_nvidia("garbage").is_none());
    }

    #[test]
    fn subscription_value_at_list_prices() {
        let totals = vec![
            ("claude-cli".to_string(), "default".to_string(), "model.claude-opus-5-5-20261101.input".to_string(), 1_000_000.0),
            ("claude-cli".to_string(), "default".to_string(), "model.claude-opus-5-5-20261101.output".to_string(), 100_000.0),
            ("claude-cli".to_string(), "default".to_string(), "model.claude-opus-5-5-20261101.cache_read".to_string(), 10_000_000.0),
            ("claude-cli".to_string(), "default".to_string(), "tokens.total".to_string(), 5.0),
            ("codex-cli".to_string(), "default".to_string(), "model.some-unknown-model.output".to_string(), 10.0),
        ];
        let v = value_rows(&totals);
        assert_eq!(v.len(), 2);
        // opus-5-5: $4 in, $20 out → 4 + 2 + (10 × 4 × 0.1) = 10
        assert!((v[0].usd.unwrap() - 10.0).abs() < 1e-9);
        assert_eq!(v[1].usd, None, "unknown model has no price");
        assert_eq!(list_price("claude-cli", "claude-opus-5-5[1m]"), Some((4.0, 20.0)));
    }
}
