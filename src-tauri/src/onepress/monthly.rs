//! The monthly check (owner's answer 5): about every 30 days, when it's on and Omnex isn't offline, it reruns the
//! scan with the online check and compares the picks with what each feature uses. When something is clearly better
//! it leaves one notice (it shows in the Inbox) saying what and by how much, and waits: upgrades run only on a yes.

use super::pick::{Item, KEEP_MARGIN, Plan};
use super::store::Upgrade;

pub const MONTH_MS: i64 = 30 * 24 * 3600 * 1000;

/// Time for the check: on, not offline, a month since the last one, and no answer still waiting.
pub fn due(on: bool, offline: bool, last_check: i64, pending: usize, now: i64) -> bool {
    on && !offline && pending == 0 && now - last_check >= MONTH_MS
}

fn upgrade_of(i: &Item) -> Option<Upgrade> {
    if !i.enabled || !matches!(i.action.as_str(), "install" | "switch") {
        return None;
    }
    let p = i.pick.as_ref()?;
    let f = i.feature?;
    // The current model's score from the ranking (it's there when it still fits); unknown models count as 0.
    let cur = i.current.as_deref()?;
    let cur_score = i.ranked.iter().find(|r| r.id == cur).map(|r| r.score).unwrap_or(0.0);
    if cur_score > 0.0 && p.score - cur_score < KEEP_MARGIN {
        return None;
    }
    let pct = if cur_score > 0.0 { ((p.score - cur_score) / cur_score * 100.0).round() as i32 } else { 100 };
    let from = i.current_name.clone().unwrap_or_else(|| cur.to_string());
    let speed = p.fit.tok_s.map(|t| format!(", ~{t:.0} tok/s")).unwrap_or_default();
    Some(Upgrade {
        feature: Some(f),
        from: cur.to_string(),
        to: p.id.clone(),
        to_name: p.name.clone(),
        better_pct: pct,
        text: format!("{}: {} → {} (+{pct}% score{speed})", f.label(), from, p.name),
    })
}

/// The upgrades a fresh plan offers over what each feature uses now.
pub fn upgrades(plan: &Plan) -> Vec<Upgrade> {
    plan.items.iter().filter_map(upgrade_of).collect()
}

/// The notice: title and body (one line per upgrade).
pub fn notice(ups: &[Upgrade]) -> (String, String) {
    let title = if ups.len() == 1 { "A better local AI model is available".to_string() } else { format!("{} better local AI models are available", ups.len()) };
    let mut body = ups.iter().map(|u| u.text.clone()).collect::<Vec<_>>().join("\n");
    body.push_str("\nOpen Local AI Center → Best models for this PC to upgrade. Nothing changes until you say yes.");
    (title, body)
}
