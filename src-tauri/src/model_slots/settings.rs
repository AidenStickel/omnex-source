//! Model settings (context size, card layers, threads, quantization), chosen per task and PC by Omnex;
//! the owner can override any of them under Advanced.

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::Model;
use super::detect::System;
use super::plan::{Place, Row, splits};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelSettings {
    pub context: Option<u32>,
    /// -1 = every layer on the card, 0 = none.
    pub gpu_layers: Option<i32>,
    /// Share on the card when a text model is split.
    pub gpu_pct: Option<u8>,
    pub threads: Option<u32>,
    pub quant: Option<String>,
}

/// Omnex's choice for this model, task and placement.
pub fn auto(slot: Slot, m: &Model, row: &Row, sys: &System) -> ModelSettings {
    let cores = sys.cores.max(1);
    let threads = if row.place == Place::Gpu { cores.min(4) } else { cores.saturating_sub(2).clamp(2, 12) };
    if !splits(m) {
        return ModelSettings { threads: Some(threads), ..Default::default() };
    }
    let roomy = sys.ram_mb >= 16_000;
    // Voice commands are short; more context only costs memory and time.
    let context = if slot == Slot::Thinking && roomy { 8192 } else { 4096 };
    let (layers, pct) = match row.place {
        Place::Gpu => (Some(-1), None),
        Place::Partial => (None, Some(row.gpu_pct)),
        _ => (Some(0), None),
    };
    let quant = if sys.ram_mb > 0 && sys.ram_mb < 12_000 { "Q3_K_M" } else { "Q4_K_M" };
    ModelSettings { context: Some(context), gpu_layers: layers, gpu_pct: pct, threads: Some(threads), quant: Some(quant.into()) }
}

/// The owner's overrides win field by field.
pub fn merged(auto: &ModelSettings, over: &ModelSettings) -> ModelSettings {
    ModelSettings {
        context: over.context.or(auto.context),
        gpu_layers: over.gpu_layers.or(auto.gpu_layers),
        gpu_pct: over.gpu_pct.or(auto.gpu_pct),
        threads: over.threads.or(auto.threads),
        quant: over.quant.clone().filter(|q| !q.trim().is_empty()).or_else(|| auto.quant.clone()),
    }
}

/// Ollama request options from the settings (num_ctx, num_gpu, num_thread).
pub fn ollama_options(s: &ModelSettings) -> serde_json::Value {
    let mut o = serde_json::Map::new();
    if let Some(c) = s.context {
        o.insert("num_ctx".into(), c.into());
    }
    match s.gpu_layers {
        Some(0) => {
            o.insert("num_gpu".into(), 0.into());
        }
        Some(n) if n > 0 => {
            o.insert("num_gpu".into(), n.into());
        }
        _ => {}
    }
    if let Some(t) = s.threads {
        o.insert("num_thread".into(), t.into());
    }
    serde_json::Value::Object(o)
}
