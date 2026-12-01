//! 5.6.9 (N51): live plan usage for the Claude and ChatGPT subscriptions, as the real apps show it.
//! - Claude: asks Anthropic for the plan usage Claude Code's /usage screen shows (5-hour session, weekly,
//!   extra usage), using the Claude Code sign-in already on this computer. Read-only; Omnex never
//!   refreshes or changes that sign-in (refreshing would rotate Claude Code's tokens and could sign it out).
//! - ChatGPT (Codex): Codex writes the plan's 5-hour and weekly percentages into its session files;
//!   Omnex reads the newest record. Nothing leaves the computer.
//!
//! A window at 100 % with a reset time is recorded as an exact usage limit, so countdowns and the
//! automation queue use the real reset time.
use crate::{error::{AppError, AppResult}, storage::{now_ms, Db}};
use serde::Serialize;
use serde_json::Value;
use std::{io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanWindow {
    pub kind: String,
    pub label: String,
    pub percent: f64,
    pub resets_at: Option<i64>,
    pub severity: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExtraUsage { pub used: f64, pub limit: f64, pub percent: f64, pub currency: String }

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlanUsage {
    pub provider_id: String,
    pub label: String,
    /// "live" (asked just now), "files" (Codex's newest saved reading) or "unavailable".
    pub source: String,
    pub plan: Option<String>,
    pub windows: Vec<PlanWindow>,
    pub extra: Option<ExtraUsage>,
    /// When these numbers were measured (ms).
    pub as_of: Option<i64>,
    pub note: Option<String>,
}

fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default()
}
fn severity(p: f64) -> String { (if p >= 100.0 { "critical" } else if p >= 80.0 { "warning" } else { "normal" }).into() }
fn ms_from_rfc3339(s: &str) -> Option<i64> { chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis()) }

// ---------- Claude ----------

fn claude_label(kind: &str) -> String {
    match kind {
        "session" | "five_hour" => "5-hour session".into(),
        "weekly_all" | "seven_day" => "Weekly (all models)".into(),
        "weekly_opus" | "seven_day_opus" => "Weekly (Opus)".into(),
        "weekly_sonnet" | "seven_day_sonnet" => "Weekly (Sonnet)".into(),
        k => k.replace(['_', '-'], " "),
    }
}

/// Parses Anthropic's plan-usage reply. Prefers the generic `limits` list; falls back to the named windows.
pub fn parse_claude(v: &Value) -> (Vec<PlanWindow>, Option<ExtraUsage>) {
    let mut out = Vec::new();
    if let Some(list) = v.get("limits").and_then(Value::as_array) {
        for l in list {
            let Some(p) = l.get("percent").and_then(Value::as_f64) else { continue };
            let kind = l.get("kind").and_then(Value::as_str).unwrap_or("limit").to_string();
            out.push(PlanWindow {
                label: claude_label(&kind),
                percent: p,
                resets_at: l.get("resets_at").and_then(Value::as_str).and_then(ms_from_rfc3339),
                severity: l.get("severity").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| severity(p)),
                kind,
            });
        }
    }
    if out.is_empty() {
        for key in ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet"] {
            let Some(w) = v.get(key).filter(|w| w.is_object()) else { continue };
            let Some(p) = w.get("utilization").and_then(Value::as_f64) else { continue };
            out.push(PlanWindow { kind: key.into(), label: claude_label(key), percent: p, resets_at: w.get("resets_at").and_then(Value::as_str).and_then(ms_from_rfc3339), severity: severity(p) });
        }
    }
    let extra = v.get("extra_usage").filter(|e| e.get("is_enabled").and_then(Value::as_bool) == Some(true)).and_then(|e| {
        let scale = 10f64.powi(e.get("decimal_places").and_then(Value::as_i64).unwrap_or(2) as i32);
        let limit = e.get("monthly_limit").and_then(Value::as_f64)? / scale;
        let used = e.get("used_credits").and_then(Value::as_f64).unwrap_or(0.0) / scale;
        Some(ExtraUsage { used, limit, percent: e.get("utilization").and_then(Value::as_f64).unwrap_or(if limit > 0.0 { used / limit * 100.0 } else { 0.0 }), currency: e.get("currency").and_then(Value::as_str).unwrap_or("USD").into() })
    });
    (out, extra)
}

/// Where a Claude Code profile keeps its sign-in and account details. None = this computer's
/// own Claude Code sign-in; Some(dir) = an Omnex account profile (CLAUDE_CONFIG_DIR).
fn claude_files(profile: Option<&Path>) -> (PathBuf, PathBuf) {
    match profile {
        Some(d) => (d.join(".credentials.json"), d.join(".claude.json")),
        None => (home().join(".claude").join(".credentials.json"), home().join(".claude.json")),
    }
}

/// Claude Code's sign-in: the credentials file (Windows/Linux) or, for the default profile, the macOS keychain item.
fn claude_login(profile: Option<&Path>) -> Option<Value> {
    let file = claude_files(profile).0;
    if let Ok(text) = std::fs::read_to_string(&file) { return serde_json::from_str::<Value>(&text).ok()?.get("claudeAiOauth").cloned(); }
    if cfg!(target_os = "macos") && profile.is_none() {
        let out = std::process::Command::new("security").args(["find-generic-password", "-s", "Claude Code-credentials", "-w"]).output().ok()?;
        if out.status.success() { return serde_json::from_slice::<Value>(&out.stdout).ok()?.get("claudeAiOauth").cloned(); }
    }
    None
}

async fn claude(profile: Option<&Path>) -> PlanUsage {
    let mut u = PlanUsage { provider_id: "claude-cli".into(), label: "Claude (your subscription)".into(), source: "unavailable".into(), plan: None, windows: vec![], extra: None, as_of: None, note: None };
    let Some(login) = claude_login(profile) else { u.note = Some("Sign in to Claude Code on this computer (run `claude` once) to see your plan usage.".into()); return u };
    u.plan = login.get("subscriptionType").and_then(Value::as_str).map(str::to_string);
    let Some(token) = login.get("accessToken").and_then(Value::as_str) else { u.note = Some("Claude Code's sign-in is incomplete. Sign in again in Claude Code.".into()); return u };
    if login.get("expiresAt").and_then(Value::as_i64).is_some_and(|e| e < now_ms()) {
        u.note = Some("Claude Code's sign-in needs a refresh. Open Claude Code once and usage shows here again.".into());
        return u;
    }
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(15)).build() { Ok(c) => c, Err(_) => return u };
    let res = client
        .get("https://api.anthropic.com/api/oauth/usage")
        .bearer_auth(token)
        .header("anthropic-beta", "oauth-2025-04-20")
        .header("User-Agent", concat!("omnex/", env!("CARGO_PKG_VERSION")))
        .send()
        .await;
    match res {
        Ok(r) if r.status().is_success() => match r.json::<Value>().await {
            Ok(v) => {
                let (w, e) = parse_claude(&v);
                u.windows = w;
                u.extra = e;
                u.source = "live".into();
                u.as_of = Some(now_ms());
            }
            Err(_) => u.note = Some("Anthropic's usage reply changed shape; Omnex needs an update to read it.".into()),
        },
        Ok(r) if r.status().as_u16() == 401 => u.note = Some("Claude Code's sign-in needs a refresh. Open Claude Code once and usage shows here again.".into()),
        Ok(r) => u.note = Some(format!("Anthropic didn't return usage right now ({}).", r.status().as_u16())),
        Err(_) => u.note = Some("Couldn't reach Anthropic to check usage (offline?).".into()),
    }
    u
}

// ---------- Codex (ChatGPT) ----------

fn codex_label(minutes: i64) -> String {
    match minutes {
        300 => "5-hour".into(),
        10080 => "Weekly".into(),
        m if m % 1440 == 0 => format!("{}-day", m / 1440),
        m if m % 60 == 0 => format!("{}-hour", m / 60),
        m => format!("{m}-minute"),
    }
}

/// Last `n` bytes of a file (Codex session files can be large; the newest readings are at the end).
fn tail(path: &Path, n: u64) -> Option<String> {
    let mut f = std::fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    f.seek(SeekFrom::Start(len.saturating_sub(n))).ok()?;
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/// (timestamp ms, rate_limits object) for every rate-limit record in the text.
pub fn codex_records(text: &str) -> Vec<(i64, Value)> {
    text.lines()
        .filter(|l| l.contains("\"rate_limits\""))
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter_map(|v| {
            let ts = v.get("timestamp").and_then(Value::as_str).and_then(ms_from_rfc3339).unwrap_or(0);
            let rl = v.pointer("/payload/rate_limits").or_else(|| v.get("rate_limits"))?.clone();
            Some((ts, rl))
        })
        .collect()
}

pub fn codex_windows(rl: &Value) -> Vec<PlanWindow> {
    ["primary", "secondary"]
        .iter()
        .filter_map(|k| {
            let w = rl.get(*k).filter(|w| w.is_object())?;
            let p = w.get("used_percent").and_then(Value::as_f64)?;
            let mins = w.get("window_minutes").and_then(Value::as_i64).unwrap_or(0);
            Some(PlanWindow { kind: (*k).into(), label: codex_label(mins), percent: p, resets_at: w.get("resets_at").and_then(Value::as_i64).map(|s| s * 1000), severity: severity(p) })
        })
        .collect()
}

/// None = this computer's own Codex (~/.codex); Some(dir) = an Omnex account profile (CODEX_HOME).
fn codex_home(profile: Option<&Path>) -> PathBuf { profile.map(Path::to_path_buf).unwrap_or_else(|| home().join(".codex")) }

fn codex(profile: Option<&Path>) -> PlanUsage {
    let mut u = PlanUsage { provider_id: "codex-cli".into(), label: "ChatGPT (your subscription)".into(), source: "unavailable".into(), plan: None, windows: vec![], extra: None, as_of: None, note: None };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    fn walk(dir: &Path, depth: u8, out: &mut Vec<(std::time::SystemTime, PathBuf)>) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() && depth > 0 { walk(&p, depth - 1, out); } else if p.extension().is_some_and(|x| x == "jsonl") && let Ok(m) = e.metadata().and_then(|m| m.modified()) {
                out.push((m, p));
            }
        }
    }
    walk(&codex_home(profile).join("sessions"), 4, &mut files);
    if files.is_empty() { u.note = Some("Use Codex once on this computer and your ChatGPT plan usage shows here.".into()); return u; }
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    let mut latest_any: Option<(i64, Value)> = None;
    let mut latest_pct: Option<(i64, Value)> = None;
    for (_, f) in files.iter().take(25) {
        let Some(text) = tail(f, 512 * 1024) else { continue };
        for (ts, rl) in codex_records(&text) {
            if latest_any.as_ref().is_none_or(|(t, _)| ts > *t) { latest_any = Some((ts, rl.clone())); }
            if !codex_windows(&rl).is_empty() && latest_pct.as_ref().is_none_or(|(t, _)| ts > *t) { latest_pct = Some((ts, rl)); }
        }
        if latest_pct.is_some() && latest_any.is_some() { break; } // newest file with a reading is enough
    }
    if let Some((ts, rl)) = &latest_pct {
        u.windows = codex_windows(rl);
        u.as_of = Some(*ts);
        u.source = "files".into();
        // A window whose reset time has passed is back to 0 %.
        for w in &mut u.windows { if w.resets_at.is_some_and(|r| r < now_ms()) { w.percent = 0.0; w.severity = severity(0.0); } }
    }
    if let Some((ts, rl)) = &latest_any {
        u.plan = rl.get("plan_type").and_then(Value::as_str).map(str::to_string);
        if let Some(why) = rl.get("rate_limit_reached_type").and_then(Value::as_str).filter(|s| !s.is_empty())
            && latest_pct.as_ref().is_none_or(|(t, _)| ts >= t) {
                u.note = Some(match why {
                    "workspace_member_credits_depleted" => "Your workspace's Codex credits are used up.".into(),
                    w => format!("Codex reported: {}.", w.replace('_', " ")),
                });
            }
    }
    if u.windows.is_empty() && u.note.is_none() { u.note = Some("Codex hasn't saved a usage reading yet; it appears after your next Codex message.".into()); }
    u
}

// ---------- command ----------

static CACHE: Mutex<Option<(i64, Vec<PlanUsage>)>> = Mutex::new(None);

/// Records full windows as exact usage limits so countdowns and the queue use the real reset time.
fn record_limits(db: &Db, all: &[PlanUsage]) {
    for u in all {
        if let Some(w) = u.windows.iter().filter(|w| w.percent >= 100.0 && w.resets_at.is_some_and(|r| r > now_ms())).max_by_key(|w| w.resets_at) {
            let reset = w.resets_at.unwrap_or_default();
            let known = db.limit_get(&u.provider_id).ok().flatten().is_some_and(|l| l.exact && (l.reset_at - reset).abs() < 60_000);
            if !known { let _ = db.limit_set(&u.provider_id, reset, true, &format!("{} plan usage at {:.0}% ({})", u.label, w.percent, w.label)); }
        }
    }
}

#[tauri::command]
pub async fn plan_usage(app: AppHandle, force: bool) -> AppResult<Vec<PlanUsage>> {
    if !force
        && let Some((at, v)) = CACHE.lock().map_err(|_| AppError::Invalid("cache".into()))?.clone()
            && now_ms() - at < 60_000 { return Ok(v); }
    // The account that's active for each AI, or this computer's own sign-in.
    let claude_home = crate::accounts::cli_env("claude-cli").map(|(_, h)| PathBuf::from(h));
    let codex_profile = crate::accounts::cli_env("codex-cli").map(|(_, h)| PathBuf::from(h));
    let codex = tauri::async_runtime::spawn_blocking(move || codex(codex_profile.as_deref())).await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let all = vec![claude(claude_home.as_deref()).await, codex];
    record_limits(&app.state::<Db>(), &all);
    *CACHE.lock().map_err(|_| AppError::Invalid("cache".into()))? = Some((now_ms(), all.clone()));
    Ok(all)
}

// ---------- every Claude / ChatGPT account on this computer ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AiAccount {
    pub provider_id: String,
    /// None = this computer's own sign-in (the default account).
    pub id: Option<String>,
    pub label: String,
    pub active: bool,
    pub signed_in: bool,
    pub email: Option<String>,
    pub name: Option<String>,
    pub org: Option<String>,
    pub plan: Option<String>,
    pub usage: PlanUsage,
}

type Identity = (bool, Option<String>, Option<String>, Option<String>, Option<String>);

fn jwt_claims(token: &str) -> Option<Value> {
    use base64::Engine;
    let part = token.split('.').nth(1)?;
    serde_json::from_slice(&base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(part.trim_end_matches('=')).ok()?).ok()
}

/// Who a Claude profile is signed in as (local files only): (signed in, email, name, organization, plan).
fn claude_identity(profile: Option<&Path>) -> Identity {
    let login = claude_login(profile);
    let signed_in = login.as_ref().and_then(|l| l.get("accessToken")).and_then(Value::as_str).is_some_and(|t| !t.is_empty());
    let plan = login.as_ref().and_then(|l| l.get("subscriptionType")).and_then(Value::as_str).map(str::to_string);
    let acct = std::fs::read_to_string(claude_files(profile).1).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v.get("oauthAccount").cloned());
    let get = |k: &str| acct.as_ref().and_then(|a| a.get(k)).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
    (signed_in, get("emailAddress"), get("displayName").or_else(|| get("fullName")), get("organizationName"), plan)
}

/// Who a Codex profile is signed in as (its auth.json; local only).
fn codex_identity(profile: Option<&Path>) -> Identity {
    let Some(auth) = std::fs::read_to_string(codex_home(profile).join("auth.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { return (false, None, None, None, None) };
    let tokens = auth.get("tokens");
    let signed_in = tokens.and_then(|t| t.get("access_token")).and_then(Value::as_str).is_some_and(|t| !t.is_empty())
        || auth.get("OPENAI_API_KEY").and_then(Value::as_str).is_some_and(|k| !k.is_empty());
    let claims = tokens.and_then(|t| t.get("id_token")).and_then(Value::as_str).and_then(jwt_claims);
    let c = |k: &str| claims.as_ref().and_then(|c| c.get(k)).and_then(Value::as_str).map(str::to_string);
    let plan = claims.as_ref().and_then(|c| c.pointer("/https:~1~1api.openai.com~1auth/chatgpt_plan_type")).and_then(Value::as_str).map(str::to_string);
    (signed_in, c("email"), c("name"), None, plan)
}

type AccountsCache = Option<(i64, Vec<AiAccount>)>;
static ACCOUNTS_CACHE: Mutex<AccountsCache> = Mutex::new(None);

/// Every Claude and ChatGPT account Omnex can use here: this computer's own sign-in plus each saved
/// account profile, with who it is, its plan and its live plan usage. Full windows on accounts that
/// aren't active are recorded against that account, so "switch to your other account" knows which
/// ones still have usage.
#[tauri::command]
pub async fn ai_accounts(app: AppHandle, force: bool) -> AppResult<Vec<AiAccount>> {
    if !force
        && let Some((at, v)) = ACCOUNTS_CACHE.lock().map_err(|_| AppError::Invalid("cache".into()))?.clone()
        && now_ms() - at < 60_000 { return Ok(v); }
    let profiles = crate::accounts::cli_profiles(&app.state::<Db>())?;
    let mut out = Vec::new();
    for provider in ["claude-cli", "codex-cli"] {
        let mine: Vec<_> = profiles.iter().filter(|(a, _)| a.provider == provider).collect();
        let default_active = !mine.iter().any(|(a, _)| a.active);
        let mut entries: Vec<(Option<String>, String, bool, Option<PathBuf>)> = vec![(None, "This computer's sign-in".into(), default_active, None)];
        entries.extend(mine.iter().map(|(a, home)| (Some(a.id.clone()), a.label.clone(), a.active, Some(home.clone()))));
        for (id, label, active, home) in entries {
            let (signed_in, email, name, org, plan) = if provider == "claude-cli" { claude_identity(home.as_deref()) } else { codex_identity(home.as_deref()) };
            let usage = if !signed_in {
                PlanUsage { provider_id: provider.into(), label: label.clone(), source: "unavailable".into(), plan: None, windows: vec![], extra: None, as_of: None, note: Some("Not signed in yet.".into()) }
            } else if provider == "claude-cli" {
                claude(home.as_deref()).await
            } else {
                let h = home.clone();
                tauri::async_runtime::spawn_blocking(move || codex(h.as_deref())).await.map_err(|e| AppError::Invalid(e.to_string()))?
            };
            if !active
                && let Some(id) = &id
                && let Some(w) = usage.windows.iter().filter(|w| w.percent >= 100.0 && w.resets_at.is_some_and(|r| r > now_ms())).max_by_key(|w| w.resets_at)
            {
                let reset = w.resets_at.unwrap_or_default();
                let reason = format!("{} plan usage at {:.0}%", w.label, w.percent);
                let _ = app.state::<Db>().with_conn(|c| {
                    c.execute(
                        "INSERT INTO connection_limits(provider,account,reset_at,exact,reason,updated_at) VALUES(?1,?2,?3,1,?4,?5) ON CONFLICT(provider,account) DO UPDATE SET reset_at=excluded.reset_at,exact=1,reason=excluded.reason,updated_at=excluded.updated_at",
                        rusqlite::params![provider, id, reset, reason, now_ms()],
                    )?;
                    Ok(())
                });
            }
            let plan = plan.or_else(|| usage.plan.clone());
            out.push(AiAccount { provider_id: provider.into(), id, label, active, signed_in, email, name, org, plan, usage });
        }
    }
    *ACCOUNTS_CACHE.lock().map_err(|_| AppError::Invalid("cache".into()))? = Some((now_ms(), out.clone()));
    Ok(out)
}

/// Forget cached readings after an account is added, switched or removed.
pub fn clear_caches() {
    if let Ok(mut c) = CACHE.lock() { *c = None; }
    if let Ok(mut c) = ACCOUNTS_CACHE.lock() { *c = None; }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    #[ignore = "reads this computer's real Claude Code sign-in and Codex files"]
    async fn live_plan_usage_on_this_computer() {
        for (name, id) in [("claude", claude_identity(None)), ("codex", codex_identity(None))] { println!("{name}: signed_in={} email_found={} name_found={} org={:?} plan={:?}", id.0, id.1.is_some(), id.2.is_some(), id.3.is_some(), id.4); }
        for u in [claude(None).await, codex(None)] { println!("{} [{}] plan={:?} as_of={:?} note={:?}", u.label, u.source, u.plan, u.as_of, u.note); for w in &u.windows { println!("  {}: {:.0}% resets {:?} ({})", w.label, w.percent, w.resets_at, w.severity); } if let Some(e) = &u.extra { println!("  extra: {:.2}/{:.2} {} ({:.0}%)", e.used, e.limit, e.currency, e.percent); } }
    }

    #[test]
    fn reads_claude_limits_list_and_extra_usage() {
        let v = json!({
            "five_hour": {"utilization": 3, "resets_at": null},
            "limits": [
                {"kind": "session", "group": "session", "percent": 0, "severity": "normal", "resets_at": null},
                {"kind": "weekly_all", "group": "weekly", "percent": 100, "severity": "critical", "resets_at": "2026-12-03T01:59:59.601699+00:00"}
            ],
            "extra_usage": {"is_enabled": true, "monthly_limit": 15000, "used_credits": 5019, "utilization": 33.46, "currency": "USD", "decimal_places": 2}
        });
        let (w, e) = parse_claude(&v);
        assert_eq!(w.len(), 2);
        assert_eq!(w[0].label, "5-hour session");
        assert_eq!(w[1].label, "Weekly (all models)");
        assert_eq!(w[1].percent, 100.0);
        assert!(w[1].resets_at.unwrap() > 1_790_000_000_000);
        let e = e.unwrap();
        assert!((e.limit - 150.0).abs() < 1e-9 && (e.used - 50.19).abs() < 1e-9);
    }

    #[test]
    fn falls_back_to_named_claude_windows() {
        let (w, e) = parse_claude(&json!({"five_hour": {"utilization": 42.0, "resets_at": "2026-12-01T05:00:00Z"}, "seven_day": {"utilization": 10}}));
        assert_eq!(w.iter().map(|x| x.label.as_str()).collect::<Vec<_>>(), ["5-hour session", "Weekly (all models)"]);
        assert_eq!(w[0].severity, "normal");
        assert!(e.is_none());
    }

    #[test]
    fn reads_codex_windows_from_session_lines() {
        let text = [
            r#"{"timestamp":"2026-11-30T10:00:00Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":26.0,"window_minutes":300,"resets_at":1795964560},"secondary":{"used_percent":97.0,"window_minutes":10080,"resets_at":1796281619},"plan_type":"team"}}}"#,
            r#"{"timestamp":"2026-11-30T11:00:00Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":null,"secondary":null,"plan_type":"team","rate_limit_reached_type":"workspace_member_credits_depleted"}}}"#,
            "not json",
        ]
        .join("\n");
        let recs = codex_records(&text);
        assert_eq!(recs.len(), 2);
        let w = codex_windows(&recs[0].1);
        assert_eq!(w.len(), 2);
        assert_eq!((w[0].label.as_str(), w[0].percent), ("5-hour", 26.0));
        assert_eq!((w[1].label.as_str(), w[1].severity.as_str()), ("Weekly", "warning"));
        assert_eq!(w[1].resets_at, Some(1_796_281_619_000));
        assert!(codex_windows(&recs[1].1).is_empty());
    }
}
