//! 5.8.4 (N131): usage guards.
//! - Tray countdown: the tray tooltip and a line in the tray menu show each AI's
//!   tightest limit and when it resets, refreshed every 30 seconds.
//! - Heavy-use warning: when a plan limit climbs unusually fast (10+ points in
//!   15 minutes, or fast enough to run out within the hour), Omnex names the
//!   session doing the work and warns once per limit per hour.
//!
//! Deterministic: no AI is used for any of this.

use std::collections::{HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};

use tauri::AppHandle;

use crate::live_usage::LiveUsage;
use crate::plan_usage::PlanUsage;
use crate::storage::now_ms;

const WINDOW_MS: i64 = 15 * 60_000;
const FAST_POINTS: f64 = 10.0;
const QUIET_MS: i64 = 60 * 60_000;

#[derive(Default)]
struct State {
    /// (ai, "account/window kind") → recent (time, percent) readings.
    history: HashMap<(String, String), VecDeque<(i64, f64)>>,
    warned: HashMap<(String, String), i64>,
    tray_at: i64,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(State::default()));

fn brand(ai: &str) -> &str {
    match ai {
        "claude-cli" => "Claude",
        "codex-cli" => "ChatGPT",
        other => other,
    }
}

/// "2h 10m", "41m", "now".
pub fn until(ms: i64, now: i64) -> String {
    let m = (ms - now) / 60_000;
    if m <= 0 {
        "now".into()
    } else if m >= 24 * 60 {
        format!("{}d {}h", m / 1440, (m % 1440) / 60)
    } else if m >= 60 {
        format!("{}h {}m", m / 60, m % 60)
    } else {
        format!("{m}m")
    }
}

/// One line per AI: its fullest window, e.g. "Claude 64% · resets in 2h 10m".
pub fn tray_lines(plans: &[PlanUsage], now: i64) -> Vec<String> {
    plans
        .iter()
        .filter(|p| p.source != "unavailable")
        .filter_map(|p| {
            let w = p.windows.iter().max_by(|a, b| a.percent.partial_cmp(&b.percent).unwrap_or(std::cmp::Ordering::Equal))?;
            let reset = w.resets_at.map(|r| format!(" · resets in {}", until(r, now))).unwrap_or_default();
            Some(format!("{} {:.0}% ({}){reset}", brand(&p.provider_id), w.percent, w.label))
        })
        .collect()
}

/// Points gained over the readings (resets are ignored), and the minutes they span.
pub fn climb(readings: &VecDeque<(i64, f64)>) -> Option<(f64, f64)> {
    let (t0, p0) = *readings.front()?;
    let (t1, p1) = *readings.back()?;
    if t1 - t0 < 5 * 60_000 || p1 < p0 {
        return None;
    }
    Some((p1 - p0, (t1 - t0) as f64 / 60_000.0))
}

/// True when the climb is unusually fast: 10+ points in the window, or on course to hit 100% within an hour.
pub fn is_fast(gain: f64, minutes: f64, percent: f64) -> bool {
    if minutes <= 0.0 || percent >= 100.0 {
        return false;
    }
    let per_min = gain / minutes;
    gain >= FAST_POINTS || (gain >= 4.0 && per_min > 0.0 && (100.0 - percent) / per_min <= 60.0)
}

/// The busiest live session for an AI right now (its project name), to say who's using it.
fn busiest(live: &[LiveUsage], ai: &str, now: i64) -> Option<String> {
    live.iter()
        .filter(|l| l.provider_id == ai)
        .filter_map(|l| l.current.as_ref())
        .filter(|s| now - s.updated_at < 10 * 60_000)
        .max_by_key(|s| s.last_turn.input + s.last_turn.output)
        .map(|s| s.project.clone().unwrap_or_else(|| "a session".into()))
}

pub fn tick(app: &AppHandle, plans: &[PlanUsage], live: &[LiveUsage]) {
    let now = now_ms();
    let mut warnings = Vec::new();
    let tray_due;
    {
        let Ok(mut st) = STATE.lock() else { return };
        tray_due = now - st.tray_at >= 30_000;
        if tray_due {
            st.tray_at = now;
        }
        for p in plans.iter().filter(|p| p.source != "unavailable") {
            // 5.12 (USE-22): history per account, so switching accounts isn't a "climb";
            // the other accounts' readings are dropped when the account in use changes.
            let acct = crate::plan_usage::account_in_use(&p.provider_id).unwrap_or_else(|| "default".into());
            st.history.retain(|(ai, kind), _| ai != &p.provider_id || kind.starts_with(&format!("{acct}/")));
            for w in &p.windows {
                let key = (p.provider_id.clone(), format!("{acct}/{}", w.kind));
                let h = st.history.entry(key.clone()).or_default();
                if h.back().is_some_and(|(t, _)| now - t < 20_000) {
                    continue; // one reading every 20 s is plenty
                }
                h.push_back((now, w.percent));
                while h.front().is_some_and(|(t, _)| now - t > WINDOW_MS) {
                    h.pop_front();
                }
                if let Some((gain, minutes)) = climb(h)
                    && is_fast(gain, minutes, w.percent)
                    && st.warned.get(&key).is_none_or(|t| now - t > QUIET_MS)
                {
                    st.warned.insert(key.clone(), now);
                    let per_min = gain / minutes;
                    let full = if per_min > 0.0 { format!(" At this rate it's full in about {:.0} min.", (100.0 - w.percent) / per_min) } else { String::new() };
                    let who = busiest(live, &p.provider_id, now).map(|s| format!(" Most of it is {s}.")).unwrap_or_default();
                    warnings.push((
                        p.provider_id.clone(),
                        format!("{} is using your {} fast", brand(&p.provider_id), w.label),
                        format!("+{gain:.0}% in {minutes:.0} min (now {:.0}%).{full}{who}", w.percent),
                        w.resets_at,
                    ));
                }
            }
        }
    }
    for (ai, title, body, reset) in warnings {
        crate::notify::push("usage_fast", &title, &body, Some(&ai), reset);
    }
    if tray_due {
        crate::desktop::set_usage_line(app, &tray_lines(plans, now));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan_usage::PlanWindow;

    #[test]
    fn countdown_text() {
        assert_eq!(until(0, 10), "now");
        assert_eq!(until(41 * 60_000, 0), "41m");
        assert_eq!(until(130 * 60_000, 0), "2h 10m");
        assert_eq!(until(26 * 3_600_000, 0), "1d 2h");
    }

    #[test]
    fn tray_line_uses_the_fullest_window() {
        let p = PlanUsage {
            provider_id: "claude-cli".into(),
            label: "Claude".into(),
            source: "live".into(),
            plan: None,
            windows: vec![
                PlanWindow { kind: "five_hour".into(), label: "5-hour".into(), percent: 30.0, resets_at: Some(60 * 60_000), severity: "normal".into() },
                PlanWindow { kind: "seven_day".into(), label: "weekly".into(), percent: 64.0, resets_at: Some(130 * 60_000), severity: "normal".into() },
            ],
            extra: None,
            as_of: None,
            note: None,
        };
        assert_eq!(tray_lines(&[p], 0), vec!["Claude 64% (weekly) · resets in 2h 10m"]);
    }

    #[test]
    fn fast_climbs_are_spotted() {
        let mut h = VecDeque::new();
        h.push_back((0, 20.0));
        h.push_back((60_000, 22.0));
        assert_eq!(climb(&h), None, "needs five minutes of readings");
        h.push_back((10 * 60_000, 33.0));
        let (gain, mins) = climb(&h).unwrap();
        assert!(is_fast(gain, mins, 33.0));
        assert!(!is_fast(3.0, 10.0, 40.0), "slow and far from full");
        assert!(is_fast(5.0, 10.0, 80.0), "would be full within the hour");
        h.push_back((12 * 60_000, 2.0));
        assert_eq!(climb(&h), None, "a reset isn't a climb");
    }
}
