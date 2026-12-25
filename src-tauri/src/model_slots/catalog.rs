//! The curated, versioned recommendations (recommendations.json) plus the models LM Studio and Ollama
//! report as installed. Each entry belongs to one slot; a model that serves two slots has two entries.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Slot;
use super::detect::Installed;

pub const FILE: &str = include_str!("recommendations.json");

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Ratings {
    pub accuracy: f32,
    pub speed: f32,
    pub quality: f32,
    pub overall: f32,
}

/// Typical task time in ms on the reference PC: on the graphics card and on the processor (0 = can't).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Est {
    pub gpu_ms: u32,
    pub cpu_ms: u32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// Omnex's own runtimes: whisper.cpp, sherpa-onnx, llama.cpp/Orpheus, Kokoro.
    #[default]
    Omnex,
    Lmstudio,
    Ollama,
    Huggingface,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Model {
    pub id: String,
    pub slot: Option<Slot>,
    pub name: String,
    pub source: Source,
    /// "sherpa-onnx", "whisper.cpp", "lmstudio", "ollama", "orpheus-server", "chatterbox-server", "kokoro".
    pub runtime: String,
    /// What the source calls it: an LM Studio key, an Ollama tag, a file or a voice.
    pub reference: String,
    pub size_mb: u32,
    /// Graphics memory it needs at Omnex's settings (0 = runs on the processor only).
    pub vram_mb: u32,
    pub ram_mb: u32,
    /// The card needs one of these to run it (empty = any card the runtime supports).
    pub gpu_accel: Vec<String>,
    /// Usable on the processor.
    pub cpu: bool,
    pub license: String,
    pub ratings: Ratings,
    pub est: Est,
    pub note: String,
    /// Omnex verified download (download.rs) or Installs item id.
    pub download: Option<String>,
    pub install: Option<String>,
    pub endpoint: Option<String>,
    pub voice: Option<String>,
    /// "llm" or "vlm" for LM Studio / Ollama models.
    pub kind: Option<String>,
    /// Filled in at run time.
    pub installed: bool,
    pub loaded: bool,
    /// Not in the curated list (found in LM Studio / Ollama or Hugging Face): ratings are estimates.
    pub discovered: bool,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Pair {
    pub main: String,
    pub backup: Option<String>,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Catalog {
    pub version: u32,
    pub updated: String,
    pub basis: String,
    pub models: Vec<Model>,
    pub defaults: BTreeMap<Slot, Pair>,
}

impl Catalog {
    pub fn builtin() -> Catalog {
        parse(FILE).expect("recommendations.json parses")
    }
    pub fn get(&self, id: &str) -> Option<&Model> {
        self.models.iter().find(|m| m.id == id)
    }
    #[cfg(test)]
    pub fn for_slot(&self, slot: Slot) -> impl Iterator<Item = &Model> {
        self.models.iter().filter(move |m| m.slot == Some(slot))
    }
}

pub fn parse(text: &str) -> Result<Catalog, String> {
    let c: Catalog = serde_json::from_str(text).map_err(|e| e.to_string())?;
    if c.version == 0 {
        return Err("The recommendations file has no version.".into());
    }
    Ok(c)
}

/// Rough size from a parameter string ("4B", "30B-A3B", "1.7B"): billions of parameters.
pub fn billions(params: &str) -> Option<f32> {
    let p = params.trim().to_ascii_uppercase();
    let head: String = p.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    let n: f32 = head.parse().ok()?;
    match p[head.len()..].chars().next() {
        Some('M') => Some(n / 1000.0),
        Some('B') | None => Some(n),
        _ => None,
    }
}

/// An installed LM Studio / Ollama model that the curated list doesn't name, as a candidate for
/// Thinking (text models) and Eyes (models that see). Ratings come from its size (an estimate).
pub fn discovered(i: &Installed) -> Vec<Model> {
    if i.kind == "embedding" {
        return vec![];
    }
    let b = billions(&i.params).unwrap_or(i.bytes as f32 / 1e9 * 1.8);
    let smart = (3.0 + b.max(0.1).log2() * 1.1).clamp(3.0, 9.0);
    let speed = (10.0 - b.max(0.1).log2() * 0.9).clamp(3.0, 10.0);
    let size_mb = (i.bytes / 1_000_000) as u32;
    let base = Model {
        source: i.source,
        runtime: if i.source == Source::Ollama { "ollama".into() } else { "lmstudio".into() },
        reference: i.key.clone(),
        name: i.name.clone(),
        size_mb,
        vram_mb: size_mb + 900,
        ram_mb: size_mb + 1400,
        cpu: true,
        license: "See the model card".into(),
        ratings: Ratings { accuracy: smart, speed, quality: smart, overall: (smart + speed) / 2.0 },
        est: Est { gpu_ms: (220.0 * b.max(0.5)) as u32, cpu_ms: (1200.0 * b.max(0.5)) as u32 },
        note: "Found on this PC; ratings estimated from its size.".into(),
        installed: true,
        loaded: i.loaded,
        discovered: true,
        ..Default::default()
    };
    let prefix = if i.source == Source::Ollama { "ollama" } else { "lmstudio" };
    let mut out = vec![Model { id: format!("{prefix}:{}", i.key), slot: Some(Slot::Thinking), kind: Some("llm".into()), ..base.clone() }];
    if i.vision {
        out.push(Model { id: format!("{prefix}:{}:eyes", i.key), slot: Some(Slot::Eyes), kind: Some("vlm".into()), ..base });
    }
    out
}

/// The catalog with what is installed or loaded marked, and installed models it doesn't name added.
pub fn merged(c: &Catalog, installed: &[Installed]) -> Vec<Model> {
    let mut out: Vec<Model> = c.models.clone();
    for i in installed {
        let mut named = false;
        for m in out.iter_mut().filter(|m| m.source == i.source && m.reference.eq_ignore_ascii_case(&i.key)) {
            m.installed = true;
            m.loaded = i.loaded;
            named = true;
        }
        if !named {
            out.extend(discovered(i).into_iter().filter(|d| !c.models.iter().any(|m| m.id == d.id)));
        }
    }
    out
}
