//! The best fit per feature and the plan (owner's answers 3 and 4): every feature ticked by default, the total
//! download, where files go, the budget, and which models each pick replaces. Deterministic: a score from the
//! curated quality, the expected speed here and the fit; picks claim the card and the budget in a fixed order.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::Feature;
use super::curated::Candidate;
use super::fit::{self, Fit};
use super::specs::Specs;
use super::writes::{self, Write};

/// A current model is kept unless the best pick scores at least this much higher (no churn for tiny gains).
pub const KEEP_MARGIN: f32 = 1.0;
/// Room kept free on a drive after downloads (MB); the Library keeps 5 GB like library.rs.
pub const HEADROOM_MB: u64 = 2_000;
pub const LIBRARY_HEADROOM_MB: u64 = 5_120;

/// Speed that feels right for each text feature (tok/s).
pub fn min_tok_s(f: Feature) -> f32 {
    match f {
        Feature::Quick => 40.0,
        Feature::Smart => 8.0,
        Feature::Coding => 10.0,
        Feature::Vision => 6.0,
        _ => 0.0,
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Choice {
    pub id: String,
    pub name: String,
    pub runtime: String,
    pub reference: String,
    pub size_mb: u32,
    pub quant: String,
    pub license: String,
    pub quality: f32,
    pub score: f32,
    pub fit: Fit,
    pub speed_class: String,
    pub strengths: Vec<String>,
    pub weaknesses: Vec<String>,
    pub installed: bool,
    pub discovered: bool,
    /// Already picked for another feature in this plan: no extra download or card memory.
    pub reused_from: Option<Feature>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Item {
    pub feature: Option<Feature>,
    pub label: String,
    /// Ticked in the checklist (owner's answer 3: all by default).
    pub enabled: bool,
    /// "keep", "install", "switch" (on this PC, settings change), "reuse", "guide", "skip".
    pub action: String,
    pub pick: Option<Choice>,
    /// The other fitting candidates, best first (the swap rule tries these).
    pub ranked: Vec<Choice>,
    /// The model the feature uses now (candidate id or a name).
    pub current: Option<String>,
    pub current_name: Option<String>,
    pub download_mb: u32,
    /// "ollama", "omnex", "library" or "".
    pub dest: String,
    /// Extra Ollama tags this feature needs (the voice meaning ladder's nomic model).
    pub extra: Vec<String>,
    pub writes: Vec<Write>,
    pub note: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Dest {
    pub key: String,
    pub what: String,
    pub folder: String,
    pub drive: String,
    pub free_mb: u64,
    pub need_mb: u64,
    pub ok: bool,
}

/// An installed Ollama model the plan stops using: deleted only after its own yes.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Deletable {
    pub tag: String,
    pub size_mb: u32,
    pub was: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    pub items: Vec<Item>,
    pub total_mb: u64,
    pub budget_mb: u64,
    pub drive: String,
    pub dests: Vec<Dest>,
    pub deletable: Vec<Deletable>,
    pub card: String,
    pub notes: Vec<String>,
}

/// Where each kind of file goes and how much room it has.
#[derive(Clone, Debug, Default)]
pub struct Places {
    pub ollama: (String, String, u64),
    pub omnex: (String, String, u64),
    pub library: (String, String, u64),
}

pub struct Inputs<'a> {
    pub specs: &'a Specs,
    pub candidates: &'a [Candidate],
    /// Feature → what it uses now (candidate id like "ollama:qwen3:1.7b" or a name).
    pub current: &'a BTreeMap<Feature, String>,
    /// Candidate ids on this PC.
    pub installed: &'a BTreeSet<String>,
    /// Candidate id → tok/s measured on this PC.
    pub measured: &'a BTreeMap<String, f32>,
    pub off: &'a BTreeSet<Feature>,
    pub budget_mb: u64,
    pub drive: String,
    pub places: Places,
    /// Setting key → Ollama tag it names now (writes.rs refs_of): what stays in use is never offered for deletion.
    pub refs: &'a BTreeMap<String, String>,
    /// Candidates to leave out (they failed the real test).
    pub exclude: &'a BTreeSet<String>,
}

/// The default budget: 60% of the free space on the picked drive.
pub fn default_budget(free_mb: u64) -> u64 {
    free_mb * 60 / 100
}

/// The score of a candidate for a feature with its fit here (higher is better).
pub fn score(c: &Candidate, f: Feature, fit: &Fit, installed: bool, reused: bool) -> f32 {
    let mut s = c.quality_for(f) - if c.discovered { 0.3 } else { 0.0 };
    if let Some(t) = fit.tok_s {
        let min = min_tok_s(f);
        if min > 0.0 {
            if t < min {
                s -= 2.5 * (min / t.max(0.1)).log2();
            } else if f == Feature::Quick {
                s += (t / min).log2().min(1.5);
            } else {
                s += (0.5 * (t / min).log2()).min(1.0);
            }
        }
    }
    if let (Some(ms), t) = (fit.ms, fit::target_ms(f))
        && t > 0
    {
        if ms > t {
            s -= 2.0 * (ms as f32 / t as f32).log2();
        } else if ms <= t / 2 {
            s += 0.3;
        }
    }
    if f == Feature::Embed && c.params_b > 0.5 {
        s -= 0.5 * (c.params_b / 0.5).log2();
    }
    if reused {
        s += 0.5;
    }
    if installed {
        s += 0.3;
    }
    (s * 100.0).round() / 100.0
}

fn choice(c: &Candidate, f: Feature, fit: Fit, installed: bool, reused_from: Option<Feature>) -> Choice {
    let score = score(c, f, &fit, installed, reused_from.is_some());
    Choice {
        id: c.id.clone(),
        name: c.name.clone(),
        runtime: c.runtime.clone(),
        reference: c.reference.clone(),
        size_mb: c.size_mb,
        quant: c.quant.clone(),
        license: c.license.clone(),
        quality: c.quality_for(f),
        score,
        speed_class: fit::speed_class(&fit, f).into(),
        fit,
        strengths: c.strengths.clone(),
        weaknesses: c.weaknesses.clone(),
        installed,
        discovered: c.discovered,
        reused_from,
    }
}

/// Every fitting candidate for a feature, best first. `picked` are earlier features' picks (shared, free here).
pub fn rank(f: Feature, inp: &Inputs, card_left: u32, picked: &BTreeMap<String, Feature>) -> Vec<Choice> {
    let mut out: Vec<Choice> = inp
        .candidates
        .iter()
        .filter(|c| c.serves(f) && !inp.exclude.contains(&c.id))
        .filter(|c| c.auto_ok() || inp.installed.contains(&c.id) || c.runtime == "image")
        .filter_map(|c| {
            let reused = picked.get(&c.id).copied();
            let installed = inp.installed.contains(&c.id);
            // The feature's current speech/voice model may already sit on the card (counted with other programs).
            let running = installed && c.runtime == "slot" && c.vram_mb > 0 && inp.current.get(&f) == Some(&c.id) && inp.specs.vram_others_mb >= c.vram_mb;
            // A model already loaded for another feature costs no more card memory; an image engine loads on demand
            // (other models leave the card while it draws).
            let left = if inp.specs.unified && c.runtime == "ollama" {
                // Shared memory: Ollama loads one big model at a time and swaps on demand.
                fit::card_free_mb(inp.specs)
            } else if reused.is_some() {
                card_left.max(fit::card_free_mb(inp.specs))
            } else if c.runtime == "image" {
                fit::card_whole_mb(inp.specs)
            } else if running {
                card_left + c.vram_mb
            } else {
                card_left
            };
            let mut fit = fit::fit_for(c, f, inp.specs, left, inp.measured.get(&c.id).copied());
            if running || c.runtime == "image" {
                fit.card_mb = 0;
            }
            fit.fits.then(|| choice(c, f, fit, installed, reused))
        })
        .collect();
    out.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| a.size_mb.cmp(&b.size_mb)).then_with(|| a.id.cmp(&b.id)));
    out
}

/// The plan: picks in budget order, then the checklist in display order.
pub fn plan(inp: &Inputs) -> Plan {
    let s = inp.specs;
    let mut card_left = fit::card_free_mb(s);
    let mut budget_left = inp.budget_mb;
    let mut room: BTreeMap<&str, u64> = BTreeMap::new();
    room.insert("ollama", inp.places.ollama.2.saturating_sub(HEADROOM_MB));
    room.insert("omnex", inp.places.omnex.2.saturating_sub(HEADROOM_MB));
    room.insert("library", inp.places.library.2.saturating_sub(LIBRARY_HEADROOM_MB));
    // When two places are on one drive they share its room.
    let same = |a: &(String, String, u64), b: &(String, String, u64)| !a.1.is_empty() && a.1.eq_ignore_ascii_case(&b.1);
    let mut picked: BTreeMap<String, Feature> = BTreeMap::new();
    let mut items: BTreeMap<Feature, Item> = BTreeMap::new();
    let order: Vec<Feature> = Feature::BUDGET_ORDER.iter().copied().filter(|f| !inp.off.contains(f)).chain(Feature::BUDGET_ORDER.iter().copied().filter(|f| inp.off.contains(f))).collect();
    for f in order {
        let enabled = !inp.off.contains(&f);
        let ranked = rank(f, inp, card_left, &picked);
        let current = inp.current.get(&f).cloned();
        let current_c = current.as_deref().and_then(|id| inp.candidates.iter().find(|c| c.id == id));
        let current_rank = current.as_deref().and_then(|id| ranked.iter().find(|r| r.id == id)).cloned();
        // Memory search without LM Studio's nomic also needs Ollama's nomic for the voice meaning ladder.
        let ladder = |c: &Choice| f == Feature::Embed && !s.lmstudio_embed && c.reference != "nomic-embed-text" && !inp.installed.contains("ollama:nomic-embed-text");
        let cost = |c: &Choice| -> u64 { (if c.installed || c.reused_from.is_some() || c.runtime == "image" { 0 } else { u64::from(c.size_mb) }) + if ladder(c) { 274 } else { 0 } };
        let fits_room = |c: &Choice, room: &BTreeMap<&str, u64>, budget: u64| {
            let need = cost(c);
            need == 0 || (need <= budget && room.get(dest_of_choice(c)).is_some_and(|r| need <= *r))
        };
        let best = ranked.iter().find(|c| fits_room(c, &room, budget_left)).cloned();
        let over_budget = best.as_ref().map(|b| b.id.as_str()) != ranked.first().map(|r| r.id.as_str());
        let (action, pick) = match (&best, &current_rank) {
            (Some(b), Some(cur)) if cur.installed && (b.id == cur.id || b.score - cur.score < KEEP_MARGIN) => ("keep", Some(cur.clone())),
            (None, Some(cur)) if cur.installed => ("keep", Some(cur.clone())),
            (Some(b), _) if b.runtime == "image" && !b.installed => ("guide", Some(b.clone())),
            (Some(b), _) if b.reused_from.is_some() => ("reuse", Some(b.clone())),
            (Some(b), _) if b.installed => ("switch", Some(b.clone())),
            (Some(b), _) => ("install", Some(b.clone())),
            (None, _) => ("skip", None),
        };
        let mut item = Item { feature: Some(f), label: f.label().into(), enabled, action: action.into(), current: current.clone(), current_name: current_c.map(|c| c.name.clone()).or(current.clone()), ..Default::default() };
        if let Some(p) = &pick {
            let c = inp.candidates.iter().find(|c| c.id == p.id);
            item.dest = if action == "install" { dest_of_choice(p).into() } else { String::new() };
            item.download_mb = if action == "install" { p.size_mb } else { 0 };
            if let Some(c) = c {
                item.writes = writes::writes(f, c, s);
                if ladder(p) {
                    item.extra.push("nomic-embed-text".into());
                    item.download_mb += 274;
                    item.dest = "ollama".into();
                }
            }
            item.note = match action {
                "keep" if current_c.is_some() => "Already the best fit here, so it stays.".into(),
                "keep" => "Kept: nothing clearly better fits.".into(),
                "reuse" => format!("Uses the {} model: no extra download.", p.reused_from.map(Feature::label).unwrap_or("same")),
                "guide" => "Omnex can't install an image engine by itself yet: it checks for Forge or ComfyUI and shows the steps.".into(),
                "switch" => "Already on this PC: Omnex switches the setting and tests it.".into(),
                _ if over_budget => format!("The best fit ({}) doesn't fit the budget or drive, so this is the best that does.", ranked.first().map(|r| r.name.as_str()).unwrap_or("")),
                _ => String::new(),
            };
            if enabled {
                let need = u64::from(item.download_mb);
                budget_left = budget_left.saturating_sub(need);
                if need > 0 {
                    let key = dest_of_choice(p);
                    let mut take = |k: &str| {
                        if let Some(r) = room.get_mut(k) {
                            *r = r.saturating_sub(need);
                        }
                    };
                    take(key);
                    for (k, place) in [("ollama", &inp.places.ollama), ("omnex", &inp.places.omnex), ("library", &inp.places.library)] {
                        let this = match key { "ollama" => &inp.places.ollama, "omnex" => &inp.places.omnex, _ => &inp.places.library };
                        if k != key && same(this, place) {
                            take(k);
                        }
                    }
                }
                if p.reused_from.is_none() && !s.unified {
                    card_left = card_left.saturating_sub(p.fit.card_mb);
                }
                picked.entry(p.id.clone()).or_insert(f);
            }
        } else {
            item.note = if ranked.is_empty() { "Nothing fits this PC for this feature.".into() } else { "Nothing fits the budget or the free space.".into() };
        }
        item.ranked = ranked.into_iter().filter(|r| pick.as_ref().is_none_or(|p| p.id != r.id)).take(4).collect();
        item.pick = pick;
        items.insert(f, item);
    }
    let items: Vec<Item> = Feature::ALL.iter().filter_map(|f| items.remove(f)).collect();
    finish(inp, items)
}

fn dest_of_choice(c: &Choice) -> &'static str {
    match c.runtime.as_str() {
        "ollama" => "ollama",
        "slot" => "omnex",
        "library" => "library",
        _ => "",
    }
}

fn finish(inp: &Inputs, items: Vec<Item>) -> Plan {
    let total_mb: u64 = items.iter().filter(|i| i.enabled).map(|i| u64::from(i.download_mb)).sum();
    let need = |key: &str| items.iter().filter(|i| i.enabled && i.dest == key).map(|i| u64::from(i.download_mb)).sum::<u64>();
    let dests: Vec<Dest> = [("ollama", "Ollama models (Ollama's own folder, never moved)", &inp.places.ollama), ("omnex", "Speech and voice files", &inp.places.omnex), ("library", "Offline Library", &inp.places.library)]
        .into_iter()
        .map(|(key, what, p)| {
            let n = need(key);
            Dest { key: key.into(), what: what.into(), folder: p.0.clone(), drive: p.1.clone(), free_mb: p.2, need_mb: n, ok: n == 0 || n + HEADROOM_MB <= p.2 }
        })
        .collect();
    // Models the plan stops using: offered for deletion one by one (never deleted without a yes).
    let written: BTreeSet<String> = items.iter().filter(|i| i.enabled && i.pick.is_some()).flat_map(|i| i.writes.iter().map(writes::key_of)).collect();
    let mut used: BTreeSet<String> = inp.refs.iter().filter(|(k, _)| !written.contains(*k)).map(|(_, t)| t.clone()).collect();
    for i in items.iter() {
        let keep_current = !i.enabled || i.action == "keep" || i.action == "skip";
        if let Some(p) = &i.pick
            && p.runtime == "ollama"
            && !keep_current
        {
            used.insert(p.reference.clone());
        }
        if keep_current && let Some(cur) = i.current.as_deref().and_then(|c| c.strip_prefix("ollama:")) {
            used.insert(cur.to_string());
        }
        used.extend(i.extra.iter().cloned());
    }
    let mut deletable: Vec<Deletable> = Vec::new();
    for i in items.iter().filter(|i| i.enabled && matches!(i.action.as_str(), "install" | "switch" | "reuse")) {
        let Some(tag) = i.current.as_deref().and_then(|c| c.strip_prefix("ollama:")) else { continue };
        let norm = super::curated::normalize_tag(tag);
        if used.iter().any(|u| super::curated::normalize_tag(u) == norm) || deletable.iter().any(|d| d.tag == tag) {
            continue;
        }
        let Some((_, mb)) = inp.specs.ollama_models.iter().find(|(t, _)| super::curated::normalize_tag(t) == norm) else { continue };
        deletable.push(Deletable { tag: tag.into(), size_mb: *mb, was: i.label.clone() });
    }
    let s = inp.specs;
    let card = if s.unified {
        format!("{} with {} of shared memory ({})", if s.gpu.is_empty() { "Apple silicon" } else { &s.gpu }, gb(s.ram_mb), s.backend)
    } else if fit::has_card(s) {
        format!("{} with {} ({}); {} free for models now", s.gpu, gb(s.vram_mb), s.backend, gb(fit::card_free_mb(s)))
    } else {
        "No usable graphics card: models run on the processor".into()
    };
    let mut notes = Vec::new();
    if total_mb > inp.budget_mb {
        notes.push("The picks are over the budget.".into());
    }
    for d in dests.iter().filter(|d| !d.ok) {
        notes.push(format!("{} needs {} but {} has {} free.", d.what, gb_u64(d.need_mb), d.drive, gb_u64(d.free_mb)));
    }
    Plan { items, total_mb, budget_mb: inp.budget_mb, drive: inp.drive.clone(), dests, deletable, card, notes }
}

fn gb(mb: u32) -> String {
    gb_u64(u64::from(mb))
}

pub fn gb_u64(mb: u64) -> String {
    if mb >= 10_240 { format!("{:.0} GB", mb as f64 / 1024.0) } else if mb >= 1024 { format!("{:.1} GB", mb as f64 / 1024.0) } else { format!("{mb} MB") }
}

/// The next candidate to try after `failed` for a feature (the swap rule): the best ranked one not tried yet.
pub fn next_best<'a>(item: &'a Item, tried: &BTreeSet<String>) -> Option<&'a Choice> {
    item.ranked.iter().find(|c| !tried.contains(&c.id) && c.runtime == "ollama")
}
