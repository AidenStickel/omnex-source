//! 5.8 (N106): Omnex's status line for Claude Code. Claude Code runs a command for its status line and
//! pipes the session's details (model, folder, context) to it; Omnex's command posts them here and prints
//! the reply: your plan meters and the session's context, e.g. "Omnex · 5h 38% · week 84% · ctx 44%".
//! Added only when you don't already have a status line, and removed again on Disconnect.
use crate::plan_usage::PlanUsage;
use serde_json::Value;
use std::sync::Mutex;

static LAST: Mutex<Vec<PlanUsage>> = Mutex::new(Vec::new());

/// The backend loop keeps the latest plan readings here (metrics.rs).
pub fn remember(plans: &[PlanUsage]) {
    if let Ok(mut g) = LAST.lock() {
        *g = plans.to_vec();
    }
}

/// One short line for the terminal.
pub fn line(plans: &[PlanUsage], session: &Value) -> String {
    let mut parts = vec!["Omnex".to_string()];
    if let Some(u) = plans.iter().find(|u| u.provider_id == "claude-cli") {
        for w in &u.windows {
            // 5.12 (USE-31): model-specific weekly windows get their own names.
            let kind = w.kind.to_lowercase();
            let name = match kind.as_str() {
                k if k.contains("five") || k.contains("5h") || w.label.contains("5-hour") => "5h",
                k if k.contains("opus") || w.label.to_lowercase().contains("opus") => "opus",
                k if k.contains("sonnet") || w.label.to_lowercase().contains("sonnet") => "sonnet",
                _ if w.label.to_lowercase().contains("week") => "week",
                _ => continue,
            };
            parts.push(format!("{name} {:.0}%", w.percent));
        }
    }
    let used = session.pointer("/context_window/used_percentage").and_then(Value::as_f64)
        .or_else(|| session.pointer("/context_window/current_usage_percentage").and_then(Value::as_f64));
    if let Some(p) = used {
        parts.push(format!("ctx {p:.0}%"));
    }
    if let Some(m) = session.pointer("/model/display_name").and_then(Value::as_str) {
        parts.push(m.to_string());
    }
    parts.join(" · ")
}

pub fn current(session: &Value) -> String {
    let plans = LAST.lock().map(|g| g.clone()).unwrap_or_default();
    line(&plans, session)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan_usage::PlanWindow;
    use serde_json::json;

    #[test]
    fn formats_meters_and_session() {
        let w = |kind: &str, label: &str, p: f64| PlanWindow { kind: kind.into(), label: label.into(), percent: p, resets_at: None, severity: "ok".into() };
        let plans = vec![PlanUsage { provider_id: "claude-cli".into(), label: "Claude".into(), source: "live".into(), plan: None, windows: vec![w("five_hour", "5-hour session", 38.2), w("seven_day", "Weekly (all models)", 84.0)], extra: None, as_of: None, note: None }];
        let s = json!({"model": {"display_name": "Opus"}, "context_window": {"used_percentage": 44.4}});
        assert_eq!(line(&plans, &s), "Omnex · 5h 38% · week 84% · ctx 44% · Opus");
        assert_eq!(line(&[], &json!({})), "Omnex");
        let mut more = plans.clone();
        more[0].windows.push(w("seven_day_opus", "Weekly (Opus)", 12.0));
        more[0].windows.push(w("weekly_sonnet", "Weekly (Sonnet)", 30.0));
        assert_eq!(line(&more, &json!({})), "Omnex · 5h 38% · week 84% · opus 12% · sonnet 30%");
    }
}
