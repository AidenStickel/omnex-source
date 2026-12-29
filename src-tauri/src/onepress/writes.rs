//! The settings each feature's pick writes, so every local AI feature uses its new model:
//! - Quick brain: Argus Talk's quick model, Argus Mind's quick model, and voice control's Thinking slot.
//! - Smart brain: Talk's hard model, Mind's local model, and Hands' model when it sees pictures.
//! - Coding: a Smart Router rule (like Local tools → Best model per task) that sends coding chats to it.
//! - Hearing, Speaking voice, Vision: the model slots (download, test and switch in model_slots), plus the hearing
//!   engine.
//! - Memory search: Knowledge's embedding model (its vectors are rebuilt, never mixed), and the voice meaning ladder
//!   on Ollama's nomic model when LM Studio's copy isn't on this PC.
//! - Image generation and offline knowledge have no setting: the Images page and the Library find them.

use serde::{Deserialize, Serialize};

use super::Feature;
use super::curated::Candidate;
use super::specs::Specs;

pub const TALK_QUICK: &str = "argus.quickModel";
pub const TALK_HARD: &str = "argus.hardModel";
pub const MIND_QUICK: &str = "argus.mind.quickModel";
pub const MIND_LOCAL: &str = "argus.mind.localModel";
pub const HANDS_MODEL: &str = "argus.handsModel";
pub const KB_EMBED: &str = "kb.embedModel";
/// Voice meaning ladder: "ollama::nomic-embed-text" moves it from LM Studio to Ollama (same nomic v1.5 vectors).
pub const MEANING_MODEL: &str = "device.voice.meaningModel";
pub const HEARING_ENGINE: &str = crate::voice3::hearing::ENGINE_SETTING;
pub const ROUTER_RULE: &str = "Best for Coding";

/// What the features use when nothing was saved (the code's own defaults).
/// Quick brain bench 2026-12-27: qwen3:4b, 10/10 logic at 66.7 tok/s next to the voice server (route.ts QUICK_LADDER
/// falls back to qwen3:1.7b until it is pulled). Kept in step with src/lib/argus/talk/settings.ts.
pub const DEFAULT_TALK_QUICK: &str = "qwen3:4b";
pub const DEFAULT_TALK_HARD: &str = "qwen4:35b-a3b";
pub const DEFAULT_EMBED: &str = crate::knowledge::DEFAULT_EMBED_MODEL;

/// One change: a setting, a model slot (tested and switched through model_slots) or the coding router rule.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Write {
    /// "setting", "slot" or "router".
    pub kind: String,
    pub key: String,
    pub value: String,
    /// Plain words for the plan.
    pub about: String,
}

fn setting(key: &str, value: impl Into<String>, about: &str) -> Write {
    Write { kind: "setting".into(), key: key.into(), value: value.into(), about: about.into() }
}

fn slot(key: &str, value: impl Into<String>, about: &str) -> Write {
    Write { kind: "slot".into(), key: key.into(), value: value.into(), about: about.into() }
}

pub fn writes(f: Feature, c: &Candidate, s: &Specs) -> Vec<Write> {
    let tag = c.reference.as_str();
    let ollama = c.runtime == "ollama";
    match f {
        Feature::Quick if ollama => vec![
            setting(TALK_QUICK, tag, "Argus Talk: quick questions"),
            setting(MIND_QUICK, format!("ollama::{tag}"), "Argus Mind: quick sorting"),
            slot("thinking", format!("ollama:{tag}"), "Voice control: understanding commands"),
        ],
        Feature::Smart if ollama => {
            let mut w = vec![setting(TALK_HARD, tag, "Argus Talk: hard questions"), setting(MIND_LOCAL, format!("ollama::{tag}"), "Argus Mind: reasoning, summaries and drafts")];
            if c.vision {
                w.push(setting(HANDS_MODEL, format!("ollama::{tag}"), "Argus Hands: doing things on screen"));
            }
            w
        }
        Feature::Coding if ollama => vec![Write { kind: "router".into(), key: ROUTER_RULE.into(), value: format!("ollama::{tag}"), about: "Smart Router: coding chats".into() }],
        Feature::Vision if ollama => vec![slot("eyes", format!("ollama:{tag}:eyes"), "Eyes: screenshots and pictures")],
        Feature::Hearing => vec![
            slot("hearing", c.reference.clone(), "Voice control: hearing"),
            setting(HEARING_ENGINE, if c.reference.starts_with("whisper") { "whisper" } else { "parakeet" }, "Hearing engine"),
        ],
        Feature::Voice => vec![slot("speaking", c.reference.clone(), "Voice: speaking")],
        Feature::Embed if ollama => {
            let mut w = vec![setting(KB_EMBED, tag, "Knowledge and Argus memory: meaning search")];
            if !s.lmstudio_embed {
                w.push(setting(MEANING_MODEL, "ollama::nomic-embed-text", "Voice meaning ladder (nomic, through Ollama)"));
            }
            w
        }
        _ => vec![],
    }
}

/// The current model of each feature, in candidate-id form, from the saved settings (and their defaults).
/// `slot` gives a model slot's active model id; `coding` the router rule's target; `library` the owned archives.
pub fn current_of(get: &dyn Fn(&str) -> Option<String>, slot: &dyn Fn(&str) -> Option<String>, coding: Option<String>, library: &[String]) -> std::collections::BTreeMap<Feature, String> {
    let mut m = std::collections::BTreeMap::new();
    let ollama = |v: String| format!("ollama:{}", super::curated::normalize_tag(&v));
    let val = |k: &str, d: &str| get(k).filter(|v| !v.trim().is_empty()).unwrap_or_else(|| d.to_string());
    m.insert(Feature::Quick, ollama(val(TALK_QUICK, DEFAULT_TALK_QUICK)));
    m.insert(Feature::Smart, ollama(val(TALK_HARD, DEFAULT_TALK_HARD)));
    if let Some(t) = coding.filter(|t| t.starts_with("ollama::")) {
        m.insert(Feature::Coding, ollama(t));
    }
    if let Some(h) = slot("hearing") {
        m.insert(Feature::Hearing, format!("slot:{h}"));
    }
    if let Some(v) = slot("speaking") {
        m.insert(Feature::Voice, format!("slot:{v}"));
    }
    if let Some(e) = slot("eyes") {
        let id = match e.strip_prefix("ollama:").and_then(|r| r.strip_suffix(":eyes")) {
            Some(tag) => ollama(tag.to_string()),
            None => e,
        };
        m.insert(Feature::Vision, id);
    }
    m.insert(Feature::Embed, ollama(val(KB_EMBED, DEFAULT_EMBED)));
    // "wikipedia_en_all_maxi_2026-05.zim" → "library:wikipedia_en_all|maxi".
    if let Some(id) = library.iter().filter_map(|f| library_id(f)).max_by_key(|id| library_rank(id)) {
        m.insert(Feature::Knowledge, id);
    }
    m
}

/// The candidate id of an owned archive file, when it is one of the curated Wikipedia sets.
pub fn library_id(file: &str) -> Option<String> {
    let stem = file.strip_suffix(".zim")?;
    for flavour in ["maxi", "nopic", "mini"] {
        if let Some(i) = stem.find(&format!("_{flavour}")) {
            let name = &stem[..i];
            if name.starts_with("wikipedia_") {
                return Some(format!("library:{name}|{flavour}"));
            }
        }
    }
    None
}

fn library_rank(id: &str) -> u32 {
    match id {
        "library:wikipedia_en_all|maxi" => 4,
        "library:wikipedia_en_all|nopic" => 3,
        "library:wikipedia_en_simple_all|maxi" => 2,
        _ => 1,
    }
}

/// The coding router rule's target from `router.rules`, if Omnex made one.
pub fn router_target(rules_json: Option<&str>) -> Option<String> {
    let rules: Vec<serde_json::Value> = serde_json::from_str(rules_json?).ok()?;
    rules.iter().find(|r| r["name"].as_str() == Some(ROUTER_RULE)).and_then(|r| r["target"].as_str().map(str::to_string))
}

/// `router.rules` with the coding rule set to `target` (other rules untouched; keywords from Local tools' task list).
pub fn router_with(rules_json: Option<&str>, target: &str) -> String {
    let mut rules: Vec<serde_json::Value> = rules_json.and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    rules.retain(|r| r["name"].as_str() != Some(ROUTER_RULE));
    let keywords: Vec<&str> = crate::localtools::TASKS.iter().find(|t| t.0 == "coding").map(|t| t.3.to_vec()).unwrap_or_default();
    rules.push(serde_json::json!({ "name": ROUTER_RULE, "keywords": keywords, "target": target, "enabled": true }));
    serde_json::to_string(&rules).unwrap_or_else(|_| "[]".into())
}

/// Setting key → the Ollama tag it uses, for every place a model is named (deletion safety). Router rules other
/// than the coding one appear as "router:<name>".
pub fn refs_of(get: &dyn Fn(&str) -> Option<String>) -> std::collections::BTreeMap<String, String> {
    let mut out = std::collections::BTreeMap::new();
    let defaults = [(TALK_QUICK, DEFAULT_TALK_QUICK), (TALK_HARD, DEFAULT_TALK_HARD), (KB_EMBED, DEFAULT_EMBED)];
    for k in ["device.voice.localModel", HANDS_MODEL, MIND_QUICK, MIND_LOCAL, TALK_QUICK, TALK_HARD, KB_EMBED] {
        let v = get(k).filter(|v| !v.trim().is_empty()).or_else(|| defaults.iter().find(|d| d.0 == k).map(|d| d.1.to_string()));
        if let Some(v) = v {
            let t = v.strip_prefix("ollama::").unwrap_or(&v).to_string();
            if !t.contains("::") {
                out.insert(k.to_string(), t);
            }
        }
    }
    if let Some(rules) = get("router.rules").and_then(|r| serde_json::from_str::<Vec<serde_json::Value>>(&r).ok()) {
        for r in rules.iter().filter(|r| r["name"].as_str() != Some(ROUTER_RULE)) {
            if let Some(t) = r["target"].as_str().and_then(|t| t.strip_prefix("ollama::")) {
                out.insert(format!("router:{}", r["name"].as_str().unwrap_or("")), t.to_string());
            }
        }
    }
    out
}

/// The setting key a write changes (slots write voice settings; the Thinking slot names the model).
pub fn key_of(w: &Write) -> String {
    match (w.kind.as_str(), w.key.as_str()) {
        ("slot", "thinking") => "device.voice.localModel".into(),
        ("router", _) => format!("router:{}", w.key),
        _ => w.key.clone(),
    }
}
