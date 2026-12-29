//! The online check (owner's answer 1): only when the button is pressed or the monthly check runs, never in Offline
//! mode. It reads the public Ollama library pages of the curated families (and the names their next generation
//! would get) and Hugging Face's newest models from the same makers. Plain GET requests with no personal data.
//! New Ollama sizes become candidates with quality estimated from their family and size; Hugging Face finds are
//! notes only (not rated, not installed). Offline or failing, the curated list alone is used.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Feature;
use super::curated::{Candidate, Curated, normalize_tag};

pub const OLLAMA_TAGS: &str = "https://ollama.com/library/";
pub const HF_MODELS: &str = "https://huggingface.co/api/models";
/// Hugging Face makers whose new models are worth a note.
pub const HF_AUTHORS: [&str; 4] = ["Qwen", "google", "openai", "meta-llama"];
/// A newer generation starts a little above its predecessor at the same size.
pub const NEXT_GEN_BONUS: f32 = 0.4;

/// Where the online check reads from (tests pass canned pages).
pub(crate) trait Web {
    async fn text(&self, url: &str) -> Option<String>;
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Online {
    /// "skipped" (offline or not asked), "ok", "partly" or "failed".
    pub status: String,
    pub checked: Vec<String>,
    pub found: Vec<String>,
    pub notes: Vec<String>,
    pub at: i64,
}

/// One tag from an Ollama library page.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Tag {
    pub tag: String,
    pub size_mb: u32,
    pub vision: bool,
}

/// "8b" → (8, 8); "35b-a3b" → (35, 3); "0.6b" → (0.6, 0.6); "270m" → (0.27, 0.27). Quantized variants
/// ("8b-q8_0") and other names return None.
pub fn params_of(tag: &str) -> Option<(f32, f32)> {
    let num = |s: &str| -> Option<f32> {
        let (n, unit) = s.split_at(s.len().checked_sub(1)?);
        let v: f32 = n.parse().ok()?;
        match unit {
            "b" => Some(v),
            "m" => Some(v / 1000.0),
            _ => None,
        }
    };
    let t = tag.to_ascii_lowercase();
    match t.split_once('-') {
        Some((total, active)) => Some((num(total)?, num(active.strip_prefix('a')?)?)),
        None => num(&t).map(|v| (v, v)),
    }
}

/// The tags (with sizes) on an ollama.com/library/<family>/tags page.
pub fn parse_ollama_tags(family: &str, html: &str) -> Vec<Tag> {
    let mark = format!("href=\"/library/{family}:");
    let mut out: Vec<Tag> = Vec::new();
    for (at, _) in html.match_indices(&mark) {
        let rest = &html[at + mark.len()..];
        let Some(end) = rest.find('"') else { continue };
        let tag = &rest[..end];
        if params_of(tag).is_none() || out.iter().any(|t| t.tag == tag) {
            continue;
        }
        let window: String = rest.chars().take(1200).collect();
        let size_mb = size_in(&window);
        if size_mb == 0 {
            continue;
        }
        let vision = window.find("input").is_some_and(|i| window[..i].contains("Image"));
        out.push(Tag { tag: tag.into(), size_mb, vision });
    }
    out
}

/// The first "5.2GB" / "523MB" in a piece of page, in MB (0 when none).
fn size_in(s: &str) -> u32 {
    let (i, unit) = match (s.find("GB"), s.find("MB")) {
        (Some(g), Some(m)) if g < m => (g, 1000.0),
        (Some(_), Some(m)) => (m, 1.0),
        (Some(g), None) => (g, 1000.0),
        (None, Some(m)) => (m, 1.0),
        (None, None) => return 0,
    };
    let start = s[..i].rfind(|c: char| !(c.is_ascii_digit() || c == '.')).map(|p| p + 1).unwrap_or(0);
    s[start..i].parse::<f32>().map(|v| (v * unit) as u32).unwrap_or(0)
}

/// A discovered tag as a candidate: features and quality from the family's nearest curated size.
pub fn candidate_from(family: &str, base_family: &str, t: &Tag, c: &Curated, bonus: f32) -> Option<Candidate> {
    let (params, active) = params_of(&t.tag)?;
    let kin: Vec<&Candidate> = c.models.iter().filter(|m| m.family == base_family && m.runtime == "ollama").collect();
    let near = kin.iter().min_by(|a, b| (a.params_b.max(0.1).ln() - params.max(0.1).ln()).abs().total_cmp(&(b.params_b.max(0.1).ln() - params.max(0.1).ln()).abs()))?;
    let mut quality = BTreeMap::new();
    for (f, q) in &near.quality {
        let est = q + 1.1 * (params.max(0.1) / near.params_b.max(0.1)).log2() * if near.active_b < near.params_b { 0.6 } else { 1.0 } + bonus;
        quality.insert(*f, (est.clamp(1.0, 9.8) * 10.0).round() / 10.0);
    }
    if t.vision && kin.iter().any(|k| k.vision) && !quality.contains_key(&Feature::Vision) {
        quality.insert(Feature::Vision, (near.quality.values().cloned().fold(0.0, f32::max) - 0.5).max(1.0));
    }
    let reference = format!("{family}:{}", t.tag);
    Some(Candidate {
        id: format!("ollama:{reference}"),
        name: format!("{} {} (new)", family, t.tag.to_ascii_uppercase()),
        family: family.into(),
        runtime: "ollama".into(),
        reference,
        size_mb: t.size_mb,
        quant: "Ollama default".into(),
        params_b: params,
        active_b: active,
        vision: t.vision,
        license: "See the model page".into(),
        quality,
        strengths: vec!["Newer than Omnex's built-in list".into()],
        weaknesses: vec!["Not rated by Omnex yet: quality is estimated from its family and size".into()],
        discovered: true,
        ..Default::default()
    })
}

/// Hugging Face list → notes for repos named like a family's next generation (newer than the curated list).
pub fn hf_notes(json: &str, c: &Curated) -> Vec<String> {
    let Ok(list) = serde_json::from_str::<Vec<serde_json::Value>>(json) else { return vec![] };
    let names: Vec<String> = c.families.iter().flat_map(|f| f.next.iter().map(|n| n.replace('-', "").to_ascii_lowercase())).collect();
    list.iter()
        .filter_map(|m| {
            let id = m["id"].as_str()?;
            let modified = m["lastModified"].as_str().unwrap_or("");
            let flat = id.rsplit('/').next().unwrap_or(id).to_ascii_lowercase().replace('-', "");
            let hit = names.iter().any(|n| !n.is_empty() && flat.starts_with(n.as_str()));
            (hit && modified.get(..10).unwrap_or("") > c.updated.as_str()).then(|| format!("New on Hugging Face: {id} (not on Ollama's list yet, not rated)."))
        })
        .take(5)
        .collect()
}

/// Runs the check: the curated families' tag pages, their next-generation names, and Hugging Face. Returns the new
/// candidates and a summary.
pub(crate) async fn check<W: Web>(web: &W, c: &Curated, now: i64) -> (Vec<Candidate>, Online) {
    let mut found: Vec<Candidate> = Vec::new();
    let mut o = Online { status: "ok".into(), at: now, ..Default::default() };
    let mut failures = 0;
    let known = |tag: &str, found: &[Candidate]| c.by_tag(tag).is_some() || found.iter().any(|f| normalize_tag(&f.reference) == normalize_tag(tag));
    for fam in &c.families {
        o.checked.push(fam.id.clone());
        match web.text(&format!("{OLLAMA_TAGS}{}/tags", fam.id)).await {
            Some(html) => {
                for t in parse_ollama_tags(&fam.id, &html) {
                    if !known(&format!("{}:{}", fam.id, t.tag), &found)
                        && let Some(cand) = candidate_from(&fam.id, &fam.id, &t, c, 0.0)
                    {
                        found.push(cand);
                    }
                }
            }
            None => failures += 1,
        }
        for next in &fam.next {
            if c.family(next).is_some() || o.checked.contains(next) {
                continue;
            }
            o.checked.push(next.clone());
            if let Some(html) = web.text(&format!("{OLLAMA_TAGS}{next}/tags")).await {
                for t in parse_ollama_tags(next, &html) {
                    if !known(&format!("{next}:{}", t.tag), &found)
                        && let Some(cand) = candidate_from(next, &fam.id, &t, c, NEXT_GEN_BONUS)
                    {
                        found.push(cand);
                    }
                }
            }
        }
    }
    for author in HF_AUTHORS {
        if let Some(json) = web.text(&format!("{HF_MODELS}?author={author}&sort=lastModified&limit=20")).await {
            o.notes.extend(hf_notes(&json, c));
        }
    }
    o.found = found.iter().map(|f| f.reference.clone()).collect();
    if failures == c.families.len() {
        o.status = "failed".into();
    } else if failures > 0 {
        o.status = "partly".into();
    }
    (found, o)
}

/// The curated list plus the online finds (curated entries win on the same tag).
pub fn merge(c: &Curated, found: &[Candidate]) -> Vec<Candidate> {
    let mut out = c.models.clone();
    for f in found {
        if !out.iter().any(|m| m.runtime == "ollama" && normalize_tag(&m.reference) == normalize_tag(&f.reference)) {
            out.push(f.clone());
        }
    }
    out
}
