//! The brain pack: one ranked, model-free list of what Omnex knows, cut to fit a model's context window.
//!
//! - Every item has a part (memory, voice, behavior, skills), a weight and a date. Ranking is plain math:
//!   weight, a slow fade with age, and a boost for words the current request shares with the item
//!   (keyword retrieval, so items that don't fit come back when they matter).
//! - Each part gets its best item first, then the rest fill by score until the budget is used.
//! - Cloud models never get items marked local only (memories set to "local", offline-only projects,
//!   learned web pages). EverBetter items are dropped twice: when collected and again here.

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;

/// The four parts of the brain, in the order the pack shows them.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    Memory,
    Voice,
    Behavior,
    Skills,
}

impl Part {
    pub const ALL: [Part; 4] = [Part::Memory, Part::Voice, Part::Behavior, Part::Skills];
    pub fn heading(self) -> &'static str {
        match self {
            Part::Memory => "Memory and facts",
            Part::Voice => "Voice commands and fixes",
            Part::Behavior => "How to behave",
            Part::Skills => "Skills learned",
        }
    }
}

/// One thing the brain knows.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub part: Part,
    /// What it is inside its part: memory, voice-command, voice-fix, about, style, persona, router-rule,
    /// tuned, skill, pages, settings, proven.
    pub kind: String,
    /// Stable id, like "memory:<id>".
    pub key: String,
    pub text: String,
    /// Importance before age and the request are counted (about 1-5).
    pub weight: f64,
    pub updated_at: i64,
    /// Never sent to a cloud model.
    pub local_only: bool,
    /// Only for chats in this project (None = everywhere).
    pub project_id: Option<String>,
}

/// Who receives a pack.
#[derive(Clone, Debug, Default)]
pub struct Audience {
    pub cloud: bool,
    pub project_id: Option<String>,
}

/// A built pack.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pack {
    pub text: String,
    pub tokens: u64,
    pub budget: u64,
    /// Keys of the items sent, in the order shown.
    pub included: Vec<String>,
    /// Items that could go but didn't fit (they come back when a request mentions them).
    pub left_out: usize,
    /// Tokens used by each part.
    pub per_part: BTreeMap<String, u64>,
}

pub fn tokens(s: &str) -> u64 {
    crate::pricing::estimate_tokens(s)
}

/// EverBetter work in any spelling ("Ever Better", "ever-better"): never in the brain.
pub fn everbetter(text: &str) -> bool {
    crate::voice_scan::names::is_excluded(text, &[])
}

/// The brain's share of a context window: one eighth, at least 256 and at most 4,000 tokens.
/// Unknown windows (0) get 1,024.
pub fn budget_for(context_tokens: u64) -> u64 {
    if context_tokens == 0 {
        return 1_024;
    }
    (context_tokens / 8).clamp(256, 4_000)
}

const STOP: &[&str] = &["the", "and", "for", "you", "with", "that", "this", "what", "how", "are", "was", "can", "please", "about", "from", "have", "has", "my", "me", "is"];

fn words(s: &str) -> HashSet<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 3 && !STOP.contains(w))
        .map(str::to_string)
        .collect()
}

/// The ranking score of one item at `now` for this request.
pub fn score(item: &Item, now: i64, query: &HashSet<String>) -> f64 {
    let age_days = ((now - item.updated_at).max(0) as f64) / 86_400_000.0;
    let fade = 1.0 / (1.0 + age_days / 180.0);
    let hits = if query.is_empty() { 0 } else { words(&item.text).intersection(query).count() };
    item.weight * (0.5 + 0.5 * fade) + 2.0 * hits as f64
}

fn line(item: &Item) -> String {
    format!("- {}\n", item.text.replace('\n', " ").trim())
}

const HEADER: &str = "Omnex brain: what the owner taught Omnex (facts, preferences, voice commands and proven skills). \
Use it when it helps; it is background, not a task.\n";

/// Ranks, filters and cuts `items` to `budget` tokens for `who`.
pub fn build(items: &[Item], who: &Audience, budget: u64, query: &str, now: i64) -> Pack {
    let q = words(query);
    let allowed: Vec<&Item> = items
        .iter()
        .filter(|i| !(who.cloud && i.local_only))
        .filter(|i| i.project_id.is_none() || i.project_id == who.project_id)
        .filter(|i| !everbetter(&i.text) && !i.text.trim().is_empty())
        .collect();
    let mut ranked: Vec<(&Item, f64)> = allowed.iter().map(|i| (*i, score(i, now, &q))).collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.key.cmp(&b.0.key)));
    let mut used = tokens(HEADER) + 8;
    let mut chosen: Vec<&Item> = Vec::new();
    let take = |i: &Item, used: &mut u64, chosen: &mut Vec<&Item>| -> bool {
        let headed = chosen.iter().any(|c| c.part == i.part);
        let cost = tokens(&line(i)) + if headed { 0 } else { tokens(i.part.heading()) + 2 };
        if *used + cost > budget {
            return false;
        }
        *used += cost;
        true
    };
    // The best item of each part first, so no part is crowded out.
    for part in Part::ALL {
        if let Some((i, _)) = ranked.iter().find(|(i, _)| i.part == part)
            && take(i, &mut used, &mut chosen)
        {
            chosen.push(*i);
        }
    }
    for (i, _) in &ranked {
        if !chosen.iter().any(|c| c.key == i.key) && take(i, &mut used, &mut chosen) {
            chosen.push(*i);
        }
    }
    let left_out = allowed.len() - chosen.len();
    if chosen.is_empty() {
        return Pack { budget, left_out, ..Default::default() };
    }
    let mut text = String::from(HEADER);
    let mut included = Vec::new();
    let mut per_part = BTreeMap::new();
    for part in Part::ALL {
        let mut mine: Vec<&&Item> = chosen.iter().filter(|c| c.part == part).collect();
        if mine.is_empty() {
            continue;
        }
        mine.sort_by(|a, b| score(b, now, &q).total_cmp(&score(a, now, &q)).then_with(|| a.key.cmp(&b.key)));
        let mut block = format!("## {}\n", part.heading());
        for i in mine {
            block.push_str(&line(i));
            included.push(i.key.clone());
        }
        per_part.insert(format!("{part:?}").to_lowercase(), tokens(&block));
        text.push_str(&block);
    }
    if left_out > 0 {
        text.push_str(&format!("({left_out} more items are kept in Omnex and are added when a request mentions them.)\n"));
    }
    Pack { tokens: tokens(&text), text, budget, included, left_out, per_part }
}

/// Size of every part (all items, before any cut), for the Brain page.
pub fn sizes(items: &[Item]) -> BTreeMap<String, (usize, u64)> {
    let mut out: BTreeMap<String, (usize, u64)> = Part::ALL.iter().map(|p| (format!("{p:?}").to_lowercase(), (0, 0))).collect();
    for i in items {
        let e = out.entry(format!("{:?}", i.part).to_lowercase()).or_default();
        e.0 += 1;
        e.1 += tokens(&line(i));
    }
    out
}
