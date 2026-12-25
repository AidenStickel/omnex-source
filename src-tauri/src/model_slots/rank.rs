//! Ranking "balanced for this PC" with a one-line reason, expected speed here (estimate first, measured
//! once tested), and the presets: Fastest, Best quality, Balanced, Gaming plus the owner's own.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::Model;
use super::detect::System;
use super::plan::{Fit, Place, fit_of, plan};

/// A result measured on this PC (test or 30 s benchmark): typical task time and share of tasks right.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Measured {
    pub ms: u32,
    pub score: f32,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Rec {
    pub model: Model,
    pub fit: Fit,
    pub est_ms: u32,
    /// est_ms was measured here, not estimated.
    pub measured: bool,
    pub score: f32,
    pub reason: String,
    pub current: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Preset {
    pub name: String,
    pub builtin: bool,
    pub about: String,
    pub picks: BTreeMap<Slot, String>,
}

/// Time that feels quick for each task, in ms.
pub fn target_ms(slot: Slot) -> u32 {
    match slot {
        Slot::Hearing => 600,
        Slot::LiveWords => 200,
        Slot::Wake => 150,
        Slot::Thinking => 2500,
        Slot::Speaking => 1200,
        Slot::FastVoice => 400,
        Slot::Eyes => 6000,
    }
}

/// Expected task time on this PC for a placement (processor times scale with the number of cores).
pub fn est_ms(m: &Model, place: Place, gpu_pct: u8, sys: &System) -> u32 {
    let scale = (8.0 / sys.cores.max(1) as f32).clamp(0.5, 3.0);
    let cpu = (m.est.cpu_ms as f32 * scale) as u32;
    let gpu = if m.est.gpu_ms > 0 { m.est.gpu_ms } else { cpu };
    match place {
        Place::Gpu => gpu,
        Place::Partial => cpu - ((cpu.saturating_sub(gpu)) as f32 * gpu_pct as f32 / 100.0 * 0.7) as u32,
        Place::Cpu => cpu,
        Place::None => 0,
    }
}

fn secs(ms: u32) -> String {
    if ms < 1000 { format!("{ms} ms") } else { format!("{:.1} s", ms as f32 / 1000.0) }
}

/// The score (0–10) and its one-line reason.
pub fn score(slot: Slot, m: &Model, fit: &Fit, ms: u32, measured: Option<&Measured>) -> (f32, String) {
    let target = target_ms(slot) as f32;
    let mut s = m.ratings.overall;
    if let Some(me) = measured.filter(|me| me.score > 0.0) {
        s = s * 0.5 + me.score * 10.0 * 0.5;
    }
    let slow = ms as f32 > target;
    if slow {
        s -= ((ms as f32 / target).log2() * 1.2).min(3.0);
    } else if (ms as f32) <= target / 2.0 {
        s += 0.3;
    }
    match fit.color.as_str() {
        "yellow" => s -= 0.8,
        "red" => s -= 6.0,
        _ => {}
    }
    if m.installed {
        s += 0.3;
    }
    let best = [("accuracy", m.ratings.accuracy), ("quality", m.ratings.quality), ("speed", m.ratings.speed)]
        .into_iter()
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(k, v)| format!("{k} {v}/10"))
        .unwrap_or_default();
    let mut reason = match (fit.color.as_str(), fit.place) {
        ("red", _) => "Too big for this PC".to_string(),
        (_, Place::Cpu) if m.vram_mb == 0 => format!("Fast on the processor ({}) and keeps the card free", secs(ms)),
        (_, Place::Partial) => format!("Smarter, but only part fits on the card, so about {} per task", secs(ms)),
        (_, Place::Cpu) => format!("Runs on the processor, about {} per task", secs(ms)),
        ("yellow", _) => format!("Best {best}, but the card gets tight"),
        _ if slow => format!("Best {best}; about {} per task here", secs(ms)),
        _ => format!("Best {best} and fits on your card ({})", secs(ms)),
    };
    if measured.is_some() {
        reason.push_str(" · measured here");
    }
    if m.installed {
        reason.push_str(" · already on this PC");
    }
    (s.clamp(0.0, 10.0), reason)
}

/// Every model for a slot, best first, judged as if it replaced the current pick there.
pub fn rank(slot: Slot, models: &[Model], picks: &[(Slot, &Model)], priority: &[Slot], sys: &System, game: bool, measured: &BTreeMap<String, Measured>) -> Vec<Rec> {
    let current = picks.iter().find(|p| p.0 == slot).map(|p| p.1.id.clone());
    let mut out: Vec<Rec> = models
        .iter()
        .filter(|m| m.slot == Some(slot))
        .map(|m| {
            let fit = fit_of(m, slot, picks, priority, sys, game);
            let mut with: Vec<(Slot, &Model)> = picks.iter().filter(|p| p.0 != slot).cloned().collect();
            with.push((slot, m));
            let row = plan(&with, priority, sys, game).rows.into_iter().find(|r| r.slot == Some(slot)).unwrap_or_default();
            let me = measured.get(&m.id).filter(|me| me.ms > 0);
            let ms = me.map(|me| me.ms).unwrap_or_else(|| est_ms(m, row.place, row.gpu_pct, sys));
            let (score, reason) = score(slot, m, &fit, ms, me);
            Rec { model: m.clone(), fit, est_ms: ms, measured: me.is_some(), score, reason, current: current.as_deref() == Some(&m.id) }
        })
        .collect();
    out.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| a.model.id.cmp(&b.model.id)));
    out
}

/// The built-in presets from the rankings (normal, and in Game mode for Gaming). Red picks are skipped.
pub fn builtin_presets(ranked: &BTreeMap<Slot, Vec<Rec>>, game_ranked: &BTreeMap<Slot, Vec<Rec>>) -> Vec<Preset> {
    let ok = |r: &&Rec| r.fit.color != "red";
    let pick = |by: &dyn Fn(&[Rec]) -> Option<String>, from: &BTreeMap<Slot, Vec<Rec>>| -> BTreeMap<Slot, String> { from.iter().filter_map(|(s, recs)| by(recs).map(|id| (*s, id))).collect() };
    let balanced = |r: &[Rec]| r.iter().find(ok).map(|r| r.model.id.clone());
    let fastest = |r: &[Rec]| r.iter().filter(ok).min_by(|a, b| a.est_ms.cmp(&b.est_ms).then(b.score.total_cmp(&a.score))).map(|r| r.model.id.clone());
    let quality = |r: &[Rec]| {
        r.iter()
            .filter(ok)
            .max_by(|a, b| (a.model.ratings.accuracy + a.model.ratings.quality).total_cmp(&(b.model.ratings.accuracy + b.model.ratings.quality)).then(b.est_ms.cmp(&a.est_ms)))
            .map(|r| r.model.id.clone())
    };
    let p = |name: &str, about: &str, picks| Preset { name: name.into(), builtin: true, about: about.into(), picks };
    vec![
        p("Balanced", "The best mix of smarts and speed for this PC.", pick(&balanced, ranked)),
        p("Fastest", "The quickest model for every task.", pick(&fastest, ranked)),
        p("Best quality", "The most accurate models that still run here.", pick(&quality, ranked)),
        p("Gaming", "Everything on the processor, so games keep the card.", pick(&balanced, game_ranked)),
    ]
}

/// "fast", "the fastest preset", "gaming mode", "my evening" → a preset.
pub fn match_preset<'a>(said: &str, presets: &'a [Preset]) -> Option<&'a Preset> {
    let words: Vec<String> = said.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && !["the", "preset", "mode", "use", "my", "models", "setup", "a"].contains(w)).map(str::to_string).collect();
    let q = words.join(" ");
    if q.is_empty() {
        return None;
    }
    if let Some(p) = presets.iter().find(|p| p.name.to_lowercase() == q) {
        return Some(p);
    }
    if let Some(p) = presets.iter().filter(|p| !p.builtin).find(|p| p.name.to_lowercase().contains(&q)) {
        return Some(p);
    }
    let builtin = if ["fast", "faster", "fastest", "speed", "quick", "quickest"].contains(&q.as_str()) {
        "Fastest"
    } else if q.contains("quality") || q == "best" || q == "smartest" {
        "Best quality"
    } else if ["balanced", "balance", "normal", "default"].contains(&q.as_str()) {
        "Balanced"
    } else if q.starts_with("gam") || q == "game" {
        "Gaming"
    } else {
        return None;
    };
    presets.iter().find(|p| p.builtin && p.name == builtin)
}
