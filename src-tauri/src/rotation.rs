//! 5.9 (N90): account rotation rules and soft budgets.
//!
//! Omnex never switches accounts by itself (owner, 2026-12-04: "ask first").
//! A rule only proposes a switch; the app shows a popup with the next account
//! and a Switch button. Rules are checked in this order: project rules, time
//! of day rules, then the plan-usage percent.
//!
//! Settings:
//! - `rotation.percent`: plan usage (0-100) at which to offer another account; "0" turns it off. Default 90.
//! - `rotation.rules`: JSON list of [`Rule`].
//! - `budget.provider.<id>`, `budget.project.<id>`, `budget.account.<id>`: soft monthly budgets in USD.
//!   Crossing 80% and 100% sends one notice per month; nothing is blocked.

use chrono::Timelike;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::accounts::{self, Alternative};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// Account id meaning "this computer's own sign-in".
pub const DEFAULT_ACCOUNT: &str = "default";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub provider: String,
    /// Account id, or "default" for this computer's own sign-in.
    pub account: String,
    /// "project" or "time".
    pub when: String,
    #[serde(default)]
    pub project: Option<String>,
    /// "HH:MM" local time; the window may cross midnight.
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub provider: String,
    pub provider_label: String,
    /// Account to switch to; None = this computer's own sign-in.
    pub to: Option<String>,
    pub to_label: String,
    /// "percent", "project" or "time".
    pub reason_kind: String,
    pub reason: String,
}

/// What the rules look at for one AI.
pub struct Ctx<'a> {
    pub provider: &'a str,
    pub provider_label: &'a str,
    /// Active account; None = this computer's own sign-in.
    pub active: Option<&'a str>,
    /// Highest plan or rate-limit usage reported for the active account (0-100).
    pub percent: Option<f64>,
    pub project: Option<&'a str>,
    /// Local minutes since midnight.
    pub minutes: u32,
    /// Other accounts for this AI (including "default" when another account is active).
    pub others: &'a [Alternative],
}

fn hhmm(s: &str) -> Option<u32> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m) = (h.parse::<u32>().ok()?, m.parse::<u32>().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// True when `minutes` falls in [from, to); windows may cross midnight.
pub fn in_window(minutes: u32, from: &str, to: &str) -> bool {
    match (hhmm(from), hhmm(to)) {
        (Some(f), Some(t)) if f < t => minutes >= f && minutes < t,
        (Some(f), Some(t)) if f > t => minutes >= f || minutes < t,
        _ => false,
    }
}

fn target<'a>(ctx: &'a Ctx, account: &str) -> Option<&'a Alternative> {
    let active = ctx.active.unwrap_or(DEFAULT_ACCOUNT);
    if account == active {
        return None;
    }
    ctx.others.iter().find(|a| a.id == account && a.out_until.is_none())
}

fn make(ctx: &Ctx, a: &Alternative, kind: &str, reason: String) -> Suggestion {
    Suggestion {
        provider: ctx.provider.into(),
        provider_label: ctx.provider_label.into(),
        to: (a.id != DEFAULT_ACCOUNT).then(|| a.id.clone()),
        to_label: a.label.clone(),
        reason_kind: kind.into(),
        reason,
    }
}

/// The one switch to offer for this AI, if any. Pure: no I/O.
pub fn suggest(ctx: &Ctx, threshold: f64, rules: &[Rule]) -> Option<Suggestion> {
    let mine = rules.iter().filter(|r| r.provider == ctx.provider);
    for r in mine.clone().filter(|r| r.when == "project") {
        if r.project.is_some() && r.project.as_deref() == ctx.project {
            if let Some(a) = target(ctx, &r.account) {
                return Some(make(ctx, a, "project", format!("Your rule uses {} for this project.", a.label)));
            }
        }
    }
    for r in mine.filter(|r| r.when == "time") {
        if in_window(ctx.minutes, r.from.as_deref().unwrap_or(""), r.to.as_deref().unwrap_or("")) {
            if let Some(a) = target(ctx, &r.account) {
                let (f, t) = (r.from.clone().unwrap_or_default(), r.to.clone().unwrap_or_default());
                return Some(make(ctx, a, "time", format!("Your rule uses {} from {f} to {t}.", a.label)));
            }
        }
    }
    if threshold > 0.0 {
        if let Some(p) = ctx.percent.filter(|p| *p >= threshold) {
            if let Some(a) = ctx.others.iter().find(|a| a.out_until.is_none()) {
                return Some(make(ctx, a, "percent", format!("The account in use is at {:.0}% of its usage.", p.min(100.0))));
            }
        }
    }
    None
}

fn rules(db: &Db) -> Vec<Rule> {
    db.setting_get("rotation.rules").ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn threshold(db: &Db) -> f64 {
    db.setting_get("rotation.percent").ok().flatten().and_then(|s| s.trim().parse::<f64>().ok()).unwrap_or(90.0).clamp(0.0, 100.0)
}

/// Other accounts for this AI, plus this computer's own sign-in when another one is active.
fn others(db: &Db, provider: &str, active: Option<&str>) -> Vec<Alternative> {
    let mut v = accounts::alternatives(db, provider).unwrap_or_default();
    if active.is_some() {
        v.push(Alternative { id: DEFAULT_ACCOUNT.into(), label: "This computer's sign-in".into(), out_until: None });
    }
    v
}

/// Switches to offer right now, one per AI at most.
#[tauri::command]
pub async fn rotation_check(app: AppHandle, project_id: Option<String>) -> AppResult<Vec<Suggestion>> {
    let plans = crate::plan_usage::plan_usage(app.clone(), false).await.unwrap_or_default();
    let db = app.state::<Db>();
    let (rs, th) = (rules(&db), threshold(&db));
    let now = chrono::Local::now();
    let minutes = now.hour() * 60 + now.minute();
    // AIs that have more than one account, or a rule.
    let mut ids: Vec<String> = db
        .with_conn(|c| {
            let mut st = c.prepare("SELECT DISTINCT provider FROM connection_accounts")?;
            let v = st.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })
        .unwrap_or_default();
    for r in &rs {
        if !ids.contains(&r.provider) {
            ids.push(r.provider.clone());
        }
    }
    let mut out = Vec::new();
    for id in ids {
        let Some(d) = crate::providers::def(&id) else { continue };
        let active = accounts::selected_id(&id);
        let percent = plans
            .iter()
            .find(|p| p.provider_id == id)
            .and_then(|p| p.windows.iter().map(|w| w.percent).reduce(f64::max))
            .or_else(|| crate::ai_status::headroom_of(&id).map(|h| (1.0 - h) * 100.0));
        let others = others(&db, &id, active.as_deref());
        let ctx = Ctx { provider: &id, provider_label: d.label, active: active.as_deref(), percent, project: project_id.as_deref(), minutes, others: &others };
        if let Some(s) = suggest(&ctx, th, &rs) {
            out.push(s);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn rotation_rules_save(db: State<'_, Db>, rules: Vec<Rule>) -> AppResult<()> {
    if rules.len() > 50 {
        return Err(AppError::Invalid("At most 50 rules.".into()));
    }
    for r in &rules {
        let ok_when = match r.when.as_str() {
            "project" => r.project.as_deref().is_some_and(|p| !p.is_empty()),
            "time" => r.from.as_deref().and_then(hhmm).is_some() && r.to.as_deref().and_then(hhmm).is_some(),
            _ => false,
        };
        if !ok_when || r.account.is_empty() || crate::providers::def(&r.provider).is_none() {
            return Err(AppError::Invalid("Each rule needs an AI, an account and a project or a time window.".into()));
        }
    }
    db.setting_set("rotation.rules", &serde_json::to_string(&rules).map_err(|e| AppError::Invalid(e.to_string()))?)
}

// ---------- soft budgets ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BudgetRow {
    /// "provider", "project" or "account".
    pub scope: String,
    pub id: String,
    pub label: String,
    pub budget: f64,
    pub spent: f64,
    pub percent: f64,
}

fn spent(db: &Db, scope: &str, id: &str, since: i64) -> f64 {
    let sql = match scope {
        "provider" => "SELECT COALESCE(SUM(cost_usd),0) FROM usage_events WHERE provider_id = ?1 AND created_at >= ?2",
        "project" => "SELECT COALESCE(SUM(u.cost_usd),0) FROM usage_events u JOIN conversations c ON c.id = u.conversation_id WHERE c.project_id = ?1 AND u.created_at >= ?2",
        _ => "SELECT COALESCE(SUM(cost_usd),0) FROM usage_events WHERE account = ?1 AND created_at >= ?2",
    };
    db.with_conn(|c| Ok(c.query_row(sql, params![id, since], |r| r.get::<_, f64>(0))?)).unwrap_or(0.0)
}

fn label(db: &Db, scope: &str, id: &str) -> String {
    let q = match scope {
        "provider" => return crate::providers::def(id).map(|d| d.label.to_string()).unwrap_or_else(|| id.into()),
        "project" => "SELECT name FROM projects WHERE id = ?1",
        _ => "SELECT label FROM connection_accounts WHERE id = ?1",
    };
    db.with_conn(|c| Ok(c.query_row(q, [id], |r| r.get::<_, String>(0)).ok())).ok().flatten().unwrap_or_else(|| id.into())
}

pub fn budgets(db: &Db) -> Vec<BudgetRow> {
    let since = crate::pricing::month_start_ms();
    let all = db.settings_all().unwrap_or_default();
    let mut out: Vec<BudgetRow> = all
        .iter()
        .filter_map(|(k, v)| {
            let rest = k.strip_prefix("budget.")?;
            let (scope, id) = rest.split_once('.')?;
            if !["provider", "project", "account"].contains(&scope) {
                return None;
            }
            let budget = v.trim().parse::<f64>().ok().filter(|b| *b > 0.0)?;
            let s = spent(db, scope, id, since);
            Some(BudgetRow { scope: scope.into(), id: id.into(), label: label(db, scope, id), budget, spent: s, percent: (s / budget * 100.0).min(999.0) })
        })
        .collect();
    out.sort_by(|a, b| b.percent.total_cmp(&a.percent));
    out
}

#[tauri::command]
pub fn budget_status(db: State<'_, Db>) -> Vec<BudgetRow> {
    budgets(&db)
}

#[tauri::command]
pub fn budget_set(db: State<'_, Db>, scope: String, id: String, usd: Option<f64>) -> AppResult<()> {
    let id_ok = !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !["provider", "project", "account"].contains(&scope.as_str()) || !id_ok {
        return Err(AppError::Invalid("Unknown budget.".into()));
    }
    let key = format!("budget.{scope}.{id}");
    match usd.filter(|u| *u > 0.0 && *u < 1_000_000.0) {
        Some(u) => db.setting_set(&key, &format!("{u}")),
        None => db.with_conn(|c| {
            c.execute("DELETE FROM settings WHERE key = ?1", [&key])?;
            Ok(())
        }),
    }
}

/// Which warning step (80 or 100) a budget has reached, if any.
pub fn step(percent: f64) -> Option<u32> {
    if percent >= 100.0 {
        Some(100)
    } else if percent >= 80.0 {
        Some(80)
    } else {
        None
    }
}

/// After each answer: one notice per budget per month at 80% and at 100%.
pub fn after_usage(db: &Db) {
    let month = chrono::Local::now().format("%Y-%m").to_string();
    for b in budgets(db) {
        let Some(st) = step(b.percent) else { continue };
        let key = format!("budgetWarned.{}.{}", b.scope, b.id);
        let mark = format!("{month}:{st}");
        let prev = db.setting_get(&key).ok().flatten().unwrap_or_default();
        if prev == mark || (st == 80 && prev == format!("{month}:100")) {
            continue;
        }
        let _ = db.setting_set(&key, &mark);
        let what = match b.scope.as_str() {
            "project" => format!("Project {}", b.label),
            "account" => format!("Account {}", b.label),
            _ => b.label.clone(),
        };
        crate::notify::push(
            "budget",
            if st == 100 { "Budget reached" } else { "Budget at 80%" },
            &format!("{what} has used ${:.2} of its ${:.2} monthly budget. Nothing is blocked; this is a soft budget.", b.spent, b.budget),
            None,
            None,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alt(id: &str, out: Option<i64>) -> Alternative {
        Alternative { id: id.into(), label: format!("Acct {id}"), out_until: out }
    }

    fn ctx<'a>(others: &'a [Alternative], percent: Option<f64>, project: Option<&'a str>, minutes: u32) -> Ctx<'a> {
        Ctx { provider: "claude-cli", provider_label: "Claude", active: Some("a1"), percent, project, minutes, others }
    }

    #[test]
    fn windows_cross_midnight() {
        assert!(in_window(9 * 60, "09:00", "17:00"));
        assert!(!in_window(17 * 60, "09:00", "17:00"));
        assert!(in_window(23 * 60, "22:00", "06:00"));
        assert!(in_window(60, "22:00", "06:00"));
        assert!(!in_window(12 * 60, "22:00", "06:00"));
        assert!(!in_window(60, "bad", "06:00"));
    }

    #[test]
    fn percent_offers_the_first_usable_account() {
        let o = [alt("a2", Some(1)), alt("a3", None)];
        let s = suggest(&ctx(&o, Some(93.0), None, 0), 90.0, &[]).unwrap();
        assert_eq!((s.to.as_deref(), s.reason_kind.as_str()), (Some("a3"), "percent"));
        assert!(suggest(&ctx(&o, Some(50.0), None, 0), 90.0, &[]).is_none());
        assert!(suggest(&ctx(&o, Some(99.0), None, 0), 0.0, &[]).is_none(), "0 turns it off");
        assert!(suggest(&ctx(&[alt("a2", Some(1))], Some(99.0), None, 0), 90.0, &[]).is_none(), "nobody usable");
    }

    #[test]
    fn rules_come_first_and_skip_the_active_account() {
        let o = [alt("a2", None), alt(DEFAULT_ACCOUNT, None)];
        let proj = Rule { provider: "claude-cli".into(), account: "a2".into(), when: "project".into(), project: Some("p1".into()), from: None, to: None };
        let time = Rule { provider: "claude-cli".into(), account: DEFAULT_ACCOUNT.into(), when: "time".into(), project: None, from: Some("09:00".into()), to: Some("17:00".into()) };
        let rules = [time.clone(), proj.clone()];
        let s = suggest(&ctx(&o, Some(99.0), Some("p1"), 10 * 60), 90.0, &rules).unwrap();
        assert_eq!((s.to.as_deref(), s.reason_kind.as_str()), (Some("a2"), "project"));
        let s = suggest(&ctx(&o, None, Some("p9"), 10 * 60), 90.0, &rules).unwrap();
        assert_eq!((s.to, s.reason_kind.as_str()), (None, "time"));
        // Already on the rule's account: no offer.
        let c = Ctx { active: Some("a2"), ..ctx(&o, None, Some("p1"), 20 * 60) };
        assert!(suggest(&c, 90.0, &[proj]).is_none());
        // Another AI's rules do not apply.
        let other = Rule { provider: "codex-cli".into(), ..time };
        assert!(suggest(&ctx(&o, None, None, 10 * 60), 90.0, &[other]).is_none());
    }

    #[test]
    fn budget_steps() {
        assert_eq!(step(79.9), None);
        assert_eq!(step(80.0), Some(80));
        assert_eq!(step(140.0), Some(100));
    }
}
