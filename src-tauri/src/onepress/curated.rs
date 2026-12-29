//! The built-in curated list (curated.json, versioned): per-feature quality, size, quantization, memory, strengths,
//! weaknesses and license. Parsed only when the button (or the monthly check) runs.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Feature;

pub const FILE: &str = include_str!("curated.json");

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Family {
    pub id: String,
    pub maker: String,
    /// Names the next generation would likely get on Ollama ("qwen4" → "qwen4.5", "qwen5"): the online check looks.
    pub next: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Candidate {
    pub id: String,
    pub name: String,
    pub family: String,
    /// "ollama" (pulled through Ollama), "slot" (a model slot: Omnex's verified speech/voice downloads), "library"
    /// (a Kiwix archive), "image" (needs an image engine: a manual step).
    pub runtime: String,
    /// The Ollama tag, the model slot id, "kiwix-name|flavour" or the image model name.
    #[serde(rename = "ref")]
    pub reference: String,
    pub size_mb: u32,
    pub quant: String,
    /// Billions of parameters, and the ones read for each token (mixture of experts reads fewer).
    pub params_b: f32,
    pub active_b: f32,
    pub vision: bool,
    /// Non-LLM models: memory needed, and typical task time in ms on the processor / the card.
    pub ram_mb: u32,
    pub vram_mb: u32,
    pub cpu_ms: u32,
    pub gpu_ms: u32,
    pub gpu_accel: Vec<String>,
    pub license: String,
    pub quality: BTreeMap<Feature, f32>,
    pub strengths: Vec<String>,
    pub weaknesses: Vec<String>,
    /// False: Omnex can't set it up by itself (kept when already set up, otherwise a guided step).
    pub auto: Option<bool>,
    /// Found by the online check, not in the curated list: quality is estimated from its family and size.
    pub discovered: bool,
}

impl Candidate {
    pub fn serves(&self, f: Feature) -> bool {
        self.quality.contains_key(&f)
    }
    pub fn quality_for(&self, f: Feature) -> f32 {
        self.quality.get(&f).copied().unwrap_or(0.0)
    }
    pub fn auto_ok(&self) -> bool {
        self.auto.unwrap_or(true)
    }
    /// Bytes read for each generated token (mixture of experts: the active share).
    pub fn active_share(&self) -> f32 {
        if self.params_b > 0.0 && self.active_b > 0.0 { (self.active_b / self.params_b).min(1.0) } else { 1.0 }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Measured {
    pub pc: String,
    pub model: String,
    pub tok_s: f32,
    pub logic: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Curated {
    pub version: u32,
    pub updated: String,
    pub basis: String,
    pub families: Vec<Family>,
    pub models: Vec<Candidate>,
    pub measured: Vec<Measured>,
}

impl Curated {
    pub fn builtin() -> Curated {
        parse(FILE).expect("curated.json parses")
    }
    #[cfg(test)]
    pub fn get(&self, id: &str) -> Option<&Candidate> {
        self.models.iter().find(|m| m.id == id)
    }
    pub fn family(&self, id: &str) -> Option<&Family> {
        self.families.iter().find(|f| f.id == id)
    }
    /// The Ollama model with this tag ("qwen3:1.7b"; a bare "bge-m3" also matches "bge-m3:latest").
    pub fn by_tag(&self, tag: &str) -> Option<&Candidate> {
        let t = normalize_tag(tag);
        self.models.iter().find(|m| m.runtime == "ollama" && normalize_tag(&m.reference) == t)
    }
}

/// "bge-m3" and "bge-m3:latest" are one model; "ollama::qwen3:1.7b" and "qwen3:1.7b" too.
pub fn normalize_tag(tag: &str) -> String {
    let t = tag.trim().to_ascii_lowercase();
    let t = t.strip_prefix("ollama::").or_else(|| t.strip_prefix("ollama:")).unwrap_or(&t).to_string();
    t.strip_suffix(":latest").map(str::to_string).unwrap_or(t)
}

pub fn parse(text: &str) -> Result<Curated, String> {
    let c: Curated = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if c.version == 0 {
        return Err("The curated list has no version.".into());
    }
    if let Some(m) = c.models.iter().find(|m| m.quality.is_empty()) {
        return Err(format!("{} serves no feature.", m.id));
    }
    Ok(c)
}
