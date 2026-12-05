//! Model Capability Cards (4.9, F58) and Provider Presets Gallery (F60).
//!
//! Cards combine three sources: the provider's model list (context size when
//! it reports one), Omnex prices (`pricing.rs`, user-entered prices), and a
//! small static family table below for vision/tool support. Anything not in
//! the table is shown as "unknown" rather than guessed.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::providers::{self, Kind};
use crate::storage::Db;

/// (model-id prefix, vision, tools). Matched case-insensitively, longest
/// prefix first. Only families whose vendors document these features.
const FAMILIES: &[(&str, bool, bool)] = &[
    ("claude-", true, true),
    ("gpt-4o", true, true),
    ("gpt-4.1", true, true),
    ("gpt-5", true, true),
    ("o3", true, true),
    ("o4-mini", true, true),
    ("gemini-", true, true),
    ("llava", true, false),
    ("llama3.2-vision", true, false),
    ("qwen2.5vl", true, false),
    ("gemma3", true, false),
    ("mistral-large", false, true),
    ("deepseek-chat", false, true),
    ("deepseek-reasoner", false, false),
    ("grok-4", true, true),
    ("grok-3", false, true),
    ("llama-3.3", false, true),
    ("llama-4", true, true),
    ("openai/gpt-oss", false, true),
    ("gpt-oss", false, true),
    ("mock-", false, false),
];

fn family(model: &str) -> Option<(bool, bool)> {
    let m = model.to_ascii_lowercase();
    // OpenRouter-style ids ("anthropic/claude-...") match on the part after '/'.
    let m = m.rsplit('/').next().unwrap_or(&m).to_string();
    FAMILIES
        .iter()
        .filter(|(p, _, _)| m.starts_with(p))
        .max_by_key(|(p, _, _)| p.len())
        .map(|&(_, v, t)| (v, t))
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub provider_id: String,
    pub provider_label: String,
    pub model: String,
    pub kind: Kind,
    pub context_tokens: u64,
    /// "provider" when the provider reported it, else "default".
    pub context_source: String,
    pub vision: Option<bool>,
    pub tools: Option<bool>,
    pub input_per_m: Option<f64>,
    pub output_per_m: Option<f64>,
    pub subscription: bool,
    pub available: bool,
}

#[tauri::command]
pub fn model_cards(app: AppHandle) -> Vec<Card> {
    let reported: HashMap<String, bool> = app
        .state::<crate::gateway::ModelCache>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .flat_map(|(p, (_, ms))| ms.iter().map(move |m| (crate::router::key(p, &m.id), m.context_tokens.is_some())))
        .collect();
    crate::router::candidates(&app)
        .into_iter()
        .map(|c| {
            let fam = family(&c.model);
            let d = providers::def(&c.provider_id);
            let reported_ctx = c.provider_id == "mock" || reported.get(&c.key()).copied().unwrap_or(false);
            Card {
                provider_label: c.provider_label.clone(),
                kind: c.kind,
                context_tokens: c.context_tokens,
                context_source: if reported_ctx { "provider" } else { "default" }.into(),
                vision: fam.map(|f| f.0),
                tools: fam.map(|f| f.1),
                input_per_m: c.price.map(|p| p.input_per_m),
                output_per_m: c.price.map(|p| p.output_per_m),
                subscription: d.is_some_and(providers::is_subscription),
                available: c.available,
                model: c.model,
                provider_id: c.provider_id,
            }
        })
        .collect()
}

// ---------- presets (F60) ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    /// Built-in provider slot the preset configures.
    pub provider_id: &'static str,
    pub base_url: &'static str,
    /// Suggested models (refresh the list after adding the key for the live list).
    pub models: &'static [&'static str],
    pub key_url: &'static str,
    pub note: &'static str,
}

/// Presets for the OpenAI-compatible providers Omnex has slots for. Prices
/// are not built in (they change often): the gallery asks for them, and
/// stores them as `price.<provider>.<model>` like Settings → Spending.
pub const PRESETS: &[Preset] = &[
    Preset {
        id: "openai",
        label: "OpenAI",
        provider_id: "openai",
        base_url: "https://api.openai.com/v1",
        models: &["gpt-4o-mini", "gpt-4o"],
        key_url: "https://platform.openai.com/api-keys",
        note: "ChatGPT models billed per token.",
    },
    Preset {
        id: "gemini",
        label: "Google Gemini",
        provider_id: "gemini",
        base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
        models: &["gemini-2.5-flash", "gemini-2.5-pro"],
        key_url: "https://aistudio.google.com/apikey",
        note: "Gemini through Google's OpenAI-compatible endpoint.",
    },
    Preset {
        id: "openrouter",
        label: "OpenRouter",
        provider_id: "openrouter",
        base_url: "https://openrouter.ai/api/v1",
        models: &["openrouter/auto"],
        key_url: "https://openrouter.ai/keys",
        note: "One key for many vendors' models.",
    },
    Preset {
        id: "mistral",
        label: "Mistral",
        provider_id: "mistral",
        base_url: "https://api.mistral.ai/v1",
        models: &["mistral-small-latest", "mistral-large-latest"],
        key_url: "https://console.mistral.ai/api-keys",
        note: "Mistral's hosted models.",
    },
    Preset {
        id: "deepseek",
        label: "DeepSeek",
        provider_id: "deepseek",
        base_url: "https://api.deepseek.com/v1",
        models: &["deepseek-chat", "deepseek-reasoner"],
        key_url: "https://platform.deepseek.com/api_keys",
        note: "DeepSeek chat and reasoning models.",
    },
    Preset {
        id: "groq",
        label: "Groq",
        provider_id: "groq",
        base_url: "https://api.groq.com/openai/v1",
        models: &["llama-3.3-70b-versatile", "openai/gpt-oss-120b"],
        key_url: "https://console.groq.com/keys",
        note: "Very fast answers from open models.",
    },
    Preset {
        id: "xai",
        label: "xAI Grok",
        provider_id: "xai",
        base_url: "https://api.x.ai/v1",
        models: &["grok-4", "grok-3-mini"],
        key_url: "https://console.x.ai",
        note: "Grok models billed per token.",
    },
    Preset {
        id: "llamacpp",
        label: "llama.cpp (local)",
        provider_id: "llamacpp",
        base_url: "http://localhost:8080/v1",
        models: &[],
        key_url: "",
        note: "llama-server on this PC; no key and no cost.",
    },
    Preset {
        id: "jan",
        label: "Jan (local)",
        provider_id: "jan",
        base_url: "http://localhost:1337/v1",
        models: &[],
        key_url: "",
        note: "Turn on Jan's local API server first; no cost.",
    },
    Preset {
        id: "gpt4all",
        label: "GPT4All (local)",
        provider_id: "gpt4all",
        base_url: "http://localhost:4891/v1",
        models: &[],
        key_url: "",
        note: "Turn on GPT4All's local API server first; no cost.",
    },
    Preset {
        id: "local-openai",
        label: "Other local server",
        provider_id: "local-openai",
        base_url: "http://localhost:8000/v1",
        models: &[],
        key_url: "",
        note: "vLLM, LocalAI, KoboldCpp, text-generation-webui or any OpenAI-compatible server.",
    },
    Preset {
        id: "lmstudio",
        label: "LM Studio (local)",
        provider_id: "lmstudio",
        base_url: "http://localhost:1234/v1",
        models: &[],
        key_url: "",
        note: "Local server on this PC; no key and no cost.",
    },
];

/// 5.12 (CORE-34): model suggestions come from the built-in price catalog when it lists the provider,
/// so the gallery and Spending stay in step (the fixed lists are the fallback).
#[tauri::command]
pub fn preset_list() -> Vec<serde_json::Value> {
    PRESETS.iter().map(preset_view).collect()
}

fn preset_view(p: &Preset) -> serde_json::Value {
    let mut v = serde_json::to_value(p).unwrap_or_default();
    let models = crate::usage::catalog_models(p.provider_id);
    if !models.is_empty() {
        v["models"] = serde_json::json!(models.into_iter().take(3).collect::<Vec<_>>());
    }
    v
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetApplied {
    pub provider_id: String,
    pub needs_key: bool,
    pub has_key: bool,
    pub prices_saved: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetPrice {
    pub model: String,
    pub input_per_m: f64,
    pub output_per_m: f64,
}

/// Applies a preset: sets the provider's endpoint to the preset URL and saves
/// any prices given. The API key is added in Connections (Credential Manager).
#[tauri::command]
pub fn preset_apply(app: AppHandle, id: String, prices: Option<Vec<PresetPrice>>) -> AppResult<PresetApplied> {
    let p = PRESETS.iter().find(|p| p.id == id).ok_or_else(|| AppError::Invalid("Unknown preset.".into()))?;
    let d = providers::def(p.provider_id).ok_or_else(|| AppError::Invalid("Unknown provider.".into()))?;
    let db = app.state::<Db>();
    // The default endpoint is stored as "no override".
    let ep = if p.base_url == d.default_endpoint { None } else { Some(p.base_url) };
    db.provider_set_endpoint(d.id, ep)?;
    app.state::<crate::gateway::ModelCache>().0.lock().unwrap_or_else(|e| e.into_inner()).remove(d.id);
    let mut saved = 0;
    for pr in prices.unwrap_or_default() {
        let m = pr.model.trim();
        if m.is_empty() || m.len() > 40 || !(pr.input_per_m >= 0.0 && pr.output_per_m >= 0.0) {
            continue;
        }
        // Setting keys allow letters, digits, '.', '_' and '-' only; other model ids are skipped.
        if db.setting_set(&format!("price.{}.{m}", d.id), &format!("{},{}", pr.input_per_m, pr.output_per_m)).is_ok() {
            saved += 1;
        }
    }
    db.audit("preset.apply", &format!("{} ({saved} prices)", p.id))?;
    Ok(PresetApplied {
        provider_id: d.id.into(),
        needs_key: d.needs_key,
        has_key: d.needs_key && crate::security::status(d.id).map(|s| s.stored).unwrap_or(false),
        prices_saved: saved,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn families_and_presets() {
        assert_eq!(family("claude-opus-5-5"), Some((true, true)));
        assert_eq!(family("anthropic/claude-haiku-5-5"), Some((true, true)));
        assert_eq!(family("llama3.2-vision:11b"), Some((true, false)));
        assert_eq!(family("some-unknown-model"), None);
        for p in PRESETS {
            let d = providers::def(p.provider_id).expect("preset provider exists");
            assert_eq!(p.base_url, d.default_endpoint, "{}", p.id);
        }
        // CORE-34: suggested models are ones the price catalog knows.
        let openai = preset_list().into_iter().find(|v| v["id"] == "openai").unwrap();
        for m in openai["models"].as_array().unwrap() {
            assert!(crate::usage::catalog_price("openai", m.as_str().unwrap()).is_some(), "{m}");
        }
        assert!(!openai["models"].as_array().unwrap().iter().any(|m| m == "gpt-4o"));
    }
}
