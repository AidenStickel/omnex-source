//! Usage limits (4.5: features 21, 22, N11). When a provider reports a usage
//! or rate limit, Omnex records when it resets — exactly when the provider
//! says so, otherwise a labeled estimate — shows a countdown, and the
//! automation queue waits until then.

use chrono::{DateTime, Duration as CDur, Local, NaiveTime, TimeZone};
use regex::Regex;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::error::AppResult;
use crate::providers::{self, ProviderError};
use crate::storage::{now_ms, Db};

/// Fallback when a limit is hit but no reset time is given.
pub const ESTIMATE_MINUTES: i64 = 60;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    pub provider_id: String,
    pub reset_at: i64,
    /// True when the provider stated the time; false = Omnex's estimate.
    pub exact: bool,
    pub reason: String,
}

/// Parses a reset time from provider text, relative to `now`.
/// Handles "resets at 5pm", "resets 3:30 AM", "reset at 14:00",
/// "try again in 2 hours", "in 45 minutes", "retry after 30 seconds", and
/// RFC 3339 timestamps.
pub fn parse_reset(text: &str, now: DateTime<Local>) -> Option<DateTime<Local>> {
    let t = text.to_lowercase();
    // RFC 3339 / ISO timestamp anywhere in the text.
    let iso = Regex::new(r"\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(:\d{2}(\.\d+)?)?(z|[+-]\d{2}:\d{2})").ok()?;
    if let Some(m) = iso.find(&t)
        && let Ok(dt) = DateTime::parse_from_rfc3339(&m.as_str().to_uppercase())
    {
        return Some(dt.with_timezone(&Local));
    }
    // Relative durations.
    let rel = Regex::new(r"(?:in|after)\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|hours?|hrs?|h\b|days?|d\b)").ok()?;
    if let Some(c) = rel.captures(&t) {
        let n: f64 = c[1].parse().ok()?;
        let unit = &c[2];
        let secs = if unit.starts_with('s') {
            n
        } else if unit.starts_with('m') {
            n * 60.0
        } else if unit.starts_with('h') {
            n * 3600.0
        } else {
            n * 86_400.0
        };
        return Some(now + CDur::seconds(secs.round() as i64));
    }
    // Clock time: "resets at 5pm", "reset 3:30 am", "until 14:00".
    let clock = Regex::new(r"(?:reset(?:s)?|until|available)\s*(?:at|on)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?").ok()?;
    if let Some(c) = clock.captures(&t) {
        let mut h: u32 = c[1].parse().ok()?;
        let m: u32 = c.get(2).map_or(Ok(0), |x| x.as_str().parse()).ok()?;
        match c.get(3).map(|x| x.as_str()) {
            Some("pm") if h < 12 => h += 12,
            Some("am") if h == 12 => h = 0,
            _ => {}
        }
        let time = NaiveTime::from_hms_opt(h, m, 0)?;
        let mut candidate = Local.from_local_datetime(&now.date_naive().and_time(time)).single()?;
        if candidate <= now {
            candidate += CDur::days(1);
        }
        return Some(candidate);
    }
    None
}

/// True for errors that mean "out of usage / rate limited".
pub fn is_limit(e: &ProviderError) -> bool {
    matches!(e, ProviderError::RateLimited { .. })
}

impl Db {
    pub fn limit_set(&self, provider_id: &str, reset_at: i64, exact: bool, reason: &str) -> AppResult<()> {
        self.with_conn(|c| {
            let account:Option<String>=c.query_row("SELECT id FROM connection_accounts WHERE provider=?1 AND active=1",[provider_id],|r|r.get(0)).optional()?;
            if let Some(account)=account {
                c.execute("INSERT INTO connection_limits(provider,account,reset_at,exact,reason,updated_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(provider,account) DO UPDATE SET reset_at=excluded.reset_at,exact=excluded.exact,reason=excluded.reason,updated_at=excluded.updated_at",params![provider_id,account,reset_at,exact as i64,reason,now_ms()])?;
            } else {
                c.execute("INSERT INTO provider_limits(provider_id,reset_at,exact,reason,updated_at) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(provider_id) DO UPDATE SET reset_at=excluded.reset_at,exact=excluded.exact,reason=excluded.reason,updated_at=excluded.updated_at",params![provider_id,reset_at,exact as i64,reason,now_ms()])?;
            }
            Ok(())
        })?;
        self.audit("usage.limit",&format!("{provider_id} until {reset_at} ({})",if exact {"stated"} else {"estimated"}))
    }
    /// 5.12 (USE-07): records a limit for a named account ("default" = this computer's own
    /// sign-in), not for whichever account is selected in Omnex.
    pub fn limit_set_for(&self, provider_id: &str, account: &str, reset_at: i64, exact: bool, reason: &str) -> AppResult<()> {
        self.with_conn(|c| {
            let known: bool = account != "default"
                && c.query_row("SELECT 1 FROM connection_accounts WHERE provider=?1 AND id=?2", [provider_id, account], |_| Ok(())).optional()?.is_some();
            if known {
                c.execute("INSERT INTO connection_limits(provider,account,reset_at,exact,reason,updated_at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(provider,account) DO UPDATE SET reset_at=excluded.reset_at,exact=excluded.exact,reason=excluded.reason,updated_at=excluded.updated_at",params![provider_id,account,reset_at,exact as i64,reason,now_ms()])?;
            } else {
                c.execute("INSERT INTO provider_limits(provider_id,reset_at,exact,reason,updated_at) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(provider_id) DO UPDATE SET reset_at=excluded.reset_at,exact=excluded.exact,reason=excluded.reason,updated_at=excluded.updated_at",params![provider_id,reset_at,exact as i64,reason,now_ms()])?;
            }
            Ok(())
        })?;
        self.audit("usage.limit",&format!("{provider_id} ({account}) until {reset_at} ({})",if exact {"stated"} else {"estimated"}))
    }
    /// The limit stored for a named account ("default" = this computer's own sign-in).
    pub fn limit_get_for(&self, provider_id: &str, account: &str) -> AppResult<Option<Limit>> {
        self.with_conn(|c| {
            Ok(c.query_row("SELECT l.provider,l.reset_at,l.exact,l.reason FROM connection_limits l WHERE l.provider=?1 AND l.account=?2
                UNION ALL SELECT provider_id,reset_at,exact,reason FROM provider_limits WHERE provider_id=?1 AND (?2='default' OR NOT EXISTS(SELECT 1 FROM connection_accounts WHERE provider=?1 AND id=?2))",[provider_id,account],
                |r|Ok(Limit{provider_id:r.get(0)?,reset_at:r.get(1)?,exact:r.get::<_,i64>(2)?!=0,reason:r.get(3)?})).optional()?)
        })
    }
    pub fn limit_get(&self, provider_id: &str) -> AppResult<Option<Limit>> {
        self.with_conn(|c| {
            Ok(c.query_row("SELECT provider_id,reset_at,exact,reason FROM provider_limits WHERE provider_id=?1 AND NOT EXISTS(SELECT 1 FROM connection_accounts WHERE provider=?1 AND active=1)
                UNION ALL SELECT l.provider,l.reset_at,l.exact,l.reason FROM connection_limits l JOIN connection_accounts a ON a.id=l.account AND a.provider=l.provider WHERE l.provider=?1 AND a.active=1",[provider_id],
                |r|Ok(Limit{provider_id:r.get(0)?,reset_at:r.get(1)?,exact:r.get::<_,i64>(2)?!=0,reason:r.get(3)?})).optional()?)
        })
    }
    pub fn limits_active(&self) -> AppResult<Vec<Limit>> {
        self.with_conn(|c| {
            let mut st=c.prepare("SELECT provider_id,reset_at,exact,reason FROM provider_limits WHERE reset_at>?1 AND NOT EXISTS(SELECT 1 FROM connection_accounts a WHERE a.provider=provider_limits.provider_id AND a.active=1)
                UNION ALL SELECT l.provider,l.reset_at,l.exact,l.reason FROM connection_limits l JOIN connection_accounts a ON a.id=l.account AND a.provider=l.provider WHERE l.reset_at>?1 AND a.active=1 ORDER BY reset_at")?;
            Ok(st.query_map([now_ms()],|r|Ok(Limit{provider_id:r.get(0)?,reset_at:r.get(1)?,exact:r.get::<_,i64>(2)?!=0,reason:r.get(3)?}))?.collect::<Result<Vec<_>,_>>()?)
        })
    }
    pub fn limits_expire(&self) -> AppResult<Vec<String>> {
        self.with_conn(|c| {
            let mut st=c.prepare("SELECT provider_id FROM provider_limits WHERE reset_at<=?1 AND NOT EXISTS(SELECT 1 FROM connection_accounts a WHERE a.provider=provider_limits.provider_id AND a.active=1)
                UNION SELECT l.provider FROM connection_limits l JOIN connection_accounts a ON a.id=l.account AND a.provider=l.provider WHERE l.reset_at<=?1 AND a.active=1")?;
            let ids=st.query_map([now_ms()],|r|r.get(0))?.collect::<Result<Vec<String>,_>>()?;
            c.execute("DELETE FROM provider_limits WHERE reset_at<=?1",[now_ms()])?;
            c.execute("DELETE FROM connection_limits WHERE reset_at<=?1",[now_ms()])?;
            Ok(ids)
        })
    }
    pub fn limit_clear(&self, provider_id: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM connection_limits WHERE provider=?1 AND account IN(SELECT id FROM connection_accounts WHERE provider=?1 AND active=1)",[provider_id])?;
            c.execute("DELETE FROM provider_limits WHERE provider_id=?1 AND NOT EXISTS(SELECT 1 FROM connection_accounts WHERE provider=?1 AND active=1)",[provider_id])?;
            Ok(())
        })
    }
}

/// Records a limit from a provider error. Returns the reset time (ms).
pub fn record(db: &Db, provider_id: &str, e: &ProviderError) -> i64 {
    let (msg, retry_after) = match e {
        ProviderError::RateLimited { message, retry_after_secs } => (message.clone(), *retry_after_secs),
        other => (other.message(), None),
    };
    record_text(db, provider_id, &msg, retry_after)
}

/// 4.7.1: true only for the short notices Claude Code / Codex print when a
/// plan runs out — never for an ordinary reply that merely mentions limits
/// (4.7.0 flagged a normal answer that talked about usage limits).
pub fn is_limit_text(text: &str) -> bool {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let t = text.trim();
    if t.is_empty() || t.chars().count() > 240 || t.contains('\n') && t.lines().count() > 3 {
        return false;
    }
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"(?i)^(",
            r"claude ai usage limit reached",
            r"|(5-hour|weekly|session|opus|sonnet|usage|daily) limit reached",
            r"|you've (hit|reached) your (usage |weekly |5-hour |daily )?limit",
            r"|you've hit your limit",
            r"|usage_limit_reached",
            r"|api error: 429",
            r")"
        ))
        .expect("regex")
    })
    .is_match(t)
}

/// Removes limits that 4.7.0 recorded from ordinary replies (self-healing).
pub fn clear_false_limits(db: &Db) {
    if let Ok(active) = db.limits_active() {
        for l in active {
            // 5.7.1: limits recorded from live plan usage ("… plan usage at 100% …") are real; clearing them made
            // Omnex set and clear the same limit every second.
            if (l.provider_id == "claude-cli" || l.provider_id == "codex-cli") && !is_limit_text(&l.reason) && !l.reason.to_lowercase().contains("rate") && !l.reason.contains("plan usage") {
                let _ = db.limit_clear(&l.provider_id);
            }
        }
    }
}

/// "Claude AI usage limit reached|1764331200" style epoch-seconds suffix.
pub fn parse_epoch_suffix(text: &str) -> Option<i64> {
    let re = Regex::new(r"\|(\d{10})\b").ok()?;
    re.captures(text).and_then(|c| c[1].parse::<i64>().ok()).map(|s| s * 1000)
}

/// Records a limit from a message; announces "out of usage" the first time.
pub fn record_text(db: &Db, provider_id: &str, msg: &str, retry_after: Option<u64>) -> i64 {
    let now = Local::now();
    let already = db.limit_get(provider_id).ok().flatten().is_some_and(|l| l.reset_at > now.timestamp_millis());
    let epoch = parse_epoch_suffix(msg).filter(|ms| *ms > now.timestamp_millis());
    let (reset, exact) = if let Some(ms) = epoch {
        (Local.timestamp_millis_opt(ms).single().unwrap_or(now + CDur::minutes(ESTIMATE_MINUTES)), true)
    } else if let Some(s) = retry_after {
        (now + CDur::seconds(s as i64), true)
    } else if let Some(t) = parse_reset(msg, now) {
        (t, true)
    } else {
        (now + CDur::minutes(ESTIMATE_MINUTES), false)
    };
    let ms = reset.timestamp_millis();
    let reason: String = msg.chars().take(200).collect();
    let _ = db.limit_set(provider_id, ms, exact, &reason);
    if !already {
        let label = providers::def(provider_id).map(|d| d.label).unwrap_or("Your AI");
        let when = reset.format("%-I:%M %p").to_string();
        crate::notify::push(
            "usage_out",
            "You're out of usage",
            &format!("{label} resets at {when}{}.", if exact { "" } else { " (estimated)" }),
            Some(provider_id),
            Some(ms),
        );
    }
    ms
}

// ---------- usage meter ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderUsage {
    pub provider_id: String,
    pub label: String,
    pub kind: String,
    pub requests_today: i64,
    pub tokens_today: i64,
    pub requests_month: i64,
    pub tokens_month: i64,
    pub cost_month: f64,
    pub limit: Option<Limit>,
}

fn day_start_ms() -> i64 {
    let now = Local::now();
    Local.from_local_datetime(&now.date_naive().and_hms_opt(0, 0, 0).expect("midnight")).single().map(|d| d.timestamp_millis()).unwrap_or(0)
}

/// Live Usage Meter (21) + Reset Countdown (22) data for every provider that
/// was used this month or is currently limited.
#[tauri::command]
pub fn usage_meter(db: State<'_, Db>) -> AppResult<Vec<ProviderUsage>> {
    let month = crate::pricing::month_start_ms();
    let today = day_start_ms();
    let active = db.limits_active()?;
    let rows: Vec<(String, i64, i64, i64, i64, f64)> = db.with_conn(|c| {
        let mut st = c.prepare(
            "SELECT provider_id,
                    SUM(CASE WHEN created_at >= ?2 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN created_at >= ?2 THEN COALESCE(input_tokens,0)+COALESCE(output_tokens,0) ELSE 0 END),
                    COUNT(*), SUM(COALESCE(input_tokens,0)+COALESCE(output_tokens,0)), COALESCE(SUM(cost_usd),0)
             FROM usage_events WHERE created_at >= ?1 GROUP BY provider_id",
        )?;
        let rows = st
            .query_map(params![month, today], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })?;
    let mut out = Vec::new();
    for d in providers::active() {
        let row = rows.iter().find(|r| r.0 == d.id);
        let limit = active.iter().find(|l| l.provider_id == d.id).cloned();
        if row.is_none() && limit.is_none() {
            continue;
        }
        let (rt, tt, rm, tm, cm) = row.map(|r| (r.1, r.2, r.3, r.4, r.5)).unwrap_or_default();
        out.push(ProviderUsage {
            provider_id: d.id.into(),
            label: d.label.into(),
            kind: if providers::is_subscription(d) { "plan".into() } else { format!("{:?}", d.kind).to_lowercase() },
            requests_today: rt,
            tokens_today: tt,
            requests_month: rm,
            tokens_month: tm,
            cost_month: cm,
            limit,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn usage_limit_clear(db: State<'_, Db>, provider_id: String) -> AppResult<()> {
    db.limit_clear(&provider_id)?;
    db.audit("usage.limit_cleared", &provider_id)
}

/// Background check (called from the automation tick): announces resets.
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    clear_false_limits(&db);
    if let Ok(reset) = db.limits_expire() {
        for p in reset {
            let label = providers::def(&p).map(|d| d.label).unwrap_or("Provider");
            let _ = db.audit("usage.reset", &p);
            // Per-provider opt-out: usage.notifyReset.<provider> = "0".
            if db.setting_get(&format!("usage.notifyReset.{p}")).ok().flatten().as_deref() != Some("0") {
                crate::notify::push(
                    "usage_reset",
                    "Your usage is back",
                    &format!("{label} can be used again. Queued tasks will resume."),
                    Some(&p),
                    None,
                );
            }
            let _ = app;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_limit_messages() {
        assert!(is_limit_text("Claude AI usage limit reached|1764331200"));
        assert!(is_limit_text("5-hour limit reached ∙ resets 3am"));
        assert!(is_limit_text("You've hit your usage limit. Try again later."));
        assert!(!is_limit_text("Here is the refactored function."));
        // The 4.7.0 false alarm: a normal reply that talks about usage limits.
        assert!(!is_limit_text("**Purpose:** Confirm 4.7.0 is published.\n\nOut of usage? When Claude Code runs out, Omnex pops up with a usage limit reached countdown…"));
        assert!(!is_limit_text("The detector looks for \"usage limit reached\" in Claude Code sessions."));
        assert_eq!(parse_epoch_suffix("Claude AI usage limit reached|1764331200"), Some(1_764_331_200_000));
        assert_eq!(parse_epoch_suffix("no epoch here"), None);
    }

    #[test]
    fn record_text_uses_epoch_and_dedupes() {
        let db = Db::open_in_memory().unwrap();
        let future = (Local::now().timestamp() + 3600).to_string();
        let ms = record_text(&db, "claude-cli", &format!("Claude AI usage limit reached|{future}"), None);
        assert_eq!(ms / 1000, future.parse::<i64>().unwrap());
        assert!(db.limit_get("claude-cli").unwrap().unwrap().exact);
    }

    fn at(h: u32, m: u32) -> DateTime<Local> {
        Local.from_local_datetime(&chrono::NaiveDate::from_ymd_opt(2026, 11, 27).unwrap().and_hms_opt(h, m, 0).unwrap()).single().unwrap()
    }

    #[test]
    fn parses_clock_times() {
        let now = at(13, 0);
        assert_eq!(parse_reset("Claude usage limit reached. Your limit resets at 5pm", now).unwrap(), at(17, 0));
        assert_eq!(parse_reset("limit will reset 3:30 PM", now).unwrap(), at(15, 30));
        // A time earlier than now means tomorrow.
        let t = parse_reset("resets at 2am", now).unwrap();
        assert_eq!(t, at(2, 0) + CDur::days(1));
        assert_eq!(parse_reset("available at 14:15", now).unwrap(), at(14, 15));
    }

    #[test]
    fn parses_relative_and_iso() {
        let now = at(13, 0);
        assert_eq!(parse_reset("Please try again in 2 hours.", now).unwrap(), at(15, 0));
        assert_eq!(parse_reset("retry after 90 seconds", now).unwrap(), now + CDur::seconds(90));
        assert_eq!(parse_reset("try again in 45 minutes", now).unwrap(), at(13, 45));
        let iso = parse_reset("limit resets at 2026-11-28T09:00:00Z", now).unwrap();
        assert_eq!(iso.timestamp(), chrono::DateTime::parse_from_rfc3339("2026-11-28T09:00:00Z").unwrap().timestamp());
        assert!(parse_reset("something unrelated", now).is_none());
    }

    #[test]
    fn limits_are_filed_under_the_account_that_was_read() {
        let db = Db::open_in_memory().unwrap();
        db.with_conn(|c| {
            c.execute("INSERT INTO connection_accounts(id,provider,label,active) VALUES('acc-a','claude-cli','A',1),('acc-b','claude-cli','B',0)", [])?;
            Ok(())
        })
        .unwrap();
        let later = now_ms() + 3_600_000;
        // Account B (not selected) is full: the selected account A isn't blocked.
        db.limit_set_for("claude-cli", "acc-b", later, true, "plan usage at 100%").unwrap();
        assert!(db.limit_get("claude-cli").unwrap().is_none());
        assert_eq!(db.limit_get_for("claude-cli", "acc-b").unwrap().unwrap().reset_at, later);
        db.limit_set_for("claude-cli", "acc-a", later, true, "plan usage at 100%").unwrap();
        assert!(db.limit_get("claude-cli").unwrap().is_some());
        assert!(db.limit_get_for("claude-cli", "default").unwrap().is_none());
    }

    #[test]
    fn records_and_expires() {
        let db = Db::open_in_memory().unwrap();
        let ms = record(&db, "claude-cli", &ProviderError::RateLimited { message: "Claude usage limit reached".into(), retry_after_secs: None });
        let l = db.limit_get("claude-cli").unwrap().unwrap();
        assert!(!l.exact && l.reset_at == ms);
        record(&db, "openai", &ProviderError::RateLimited { message: "slow down".into(), retry_after_secs: Some(30) });
        assert!(db.limit_get("openai").unwrap().unwrap().exact);
        assert_eq!(db.limits_active().unwrap().len(), 2);
        db.limit_set("openai", now_ms() - 1, true, "past").unwrap();
        assert_eq!(db.limits_expire().unwrap(), vec!["openai".to_string()]);
        assert_eq!(db.limits_active().unwrap().len(), 1);
    }
}
