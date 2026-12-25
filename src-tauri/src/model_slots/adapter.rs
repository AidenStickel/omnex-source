//! What the rest of Omnex reads from the slots, and the voice settings a switch writes.
//!
//! - Voice control's recognizer (Hearing, Live words, Wake word) calls `current(db, Slot::Hearing)`
//!   and falls back to its own default when it gets None or a runtime it can't run.
//! - Local eyes (senses.rs) asks `eyes_key(db)` when no model was given.
//! - Thinking, Speaking and Fast voice switch the existing voice settings (device.voice.*), so voice
//!   control picks them up without changes.

use serde::Serialize;

use super::Slot;
use super::catalog::{Catalog, Model, Source};
use super::state;
use crate::error::AppResult;
use crate::storage::Db;

/// The model a slot uses now.
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Use {
    pub slot: Option<Slot>,
    pub model: String,
    pub name: String,
    /// "sherpa-onnx", "whisper.cpp", "lmstudio", "ollama", "kokoro", "orpheus-server"…
    pub runtime: String,
    pub reference: String,
    pub endpoint: Option<String>,
    pub on_backup: bool,
    pub note: Option<String>,
}

/// A model by id: from the catalog, or rebuilt from an "lmstudio:key" / "ollama:tag[:eyes]" id.
pub fn model_for(id: &str, c: &Catalog) -> Option<Model> {
    if let Some(m) = c.get(id) {
        return Some(m.clone());
    }
    let (source, rest) = match id.strip_prefix("lmstudio:") {
        Some(r) => (Source::Lmstudio, r),
        None => (Source::Ollama, id.strip_prefix("ollama:")?),
    };
    let (key, eyes) = match rest.strip_suffix(":eyes") {
        Some(k) => (k, true),
        None => (rest, false),
    };
    Some(Model {
        id: id.into(),
        slot: Some(if eyes { Slot::Eyes } else { Slot::Thinking }),
        name: key.into(),
        source,
        runtime: if source == Source::Ollama { "ollama" } else { "lmstudio" }.into(),
        reference: key.into(),
        cpu: true,
        discovered: true,
        ..Default::default()
    })
}

/// The model in use for a slot (the backup while the main is failing).
pub fn current(db: &Db, slot: Slot) -> Option<Use> {
    let c = Catalog::builtin();
    let st = state::load(db, &c);
    let id = st.active(slot)?;
    let m = model_for(&id, &c)?;
    let p = st.pick(slot);
    Some(Use { slot: Some(slot), model: m.id, name: m.name, runtime: m.runtime, reference: m.reference, endpoint: m.endpoint, on_backup: p.on_backup, note: p.note })
}

/// "provider::model" for local eyes, from the Eyes slot.
pub fn eyes_key(db: &Db) -> Option<String> {
    // Only once the owner has used the slots; before that local eyes keeps voice control's model.
    db.setting_get(state::SETTING).ok().flatten()?;
    let u = current(db, Slot::Eyes)?;
    matches!(u.runtime.as_str(), "lmstudio" | "ollama").then(|| format!("{}::{}", u.runtime, u.reference))
}

/// Kokoro speaker id for a voice name (sherpa-onnx's v1.0 table).
pub fn kokoro_sid(voice: Option<&str>) -> Option<usize> {
    crate::voice_tts::KOKORO_V1_VOICES.iter().position(|v| Some(*v) == voice)
}

/// The voice settings a slot's model needs (empty when the slot is read through `current`).
pub fn writes(slot: Slot, m: &Model) -> Vec<(&'static str, String)> {
    let llm = matches!(m.source, Source::Lmstudio | Source::Ollama);
    match (slot, m.runtime.as_str()) {
        (Slot::Thinking, _) if llm => vec![("device.voice.localModel", format!("{}::{}", m.runtime, m.reference))],
        (Slot::Speaking, "kokoro") => {
            let mut w = vec![("device.voice.speaking", "natural".to_string())];
            if let Some(sid) = kokoro_sid(m.voice.as_deref()) {
                w.push(("device.voice.naturalSid", sid.to_string()));
            }
            w
        }
        (Slot::Speaking, "orpheus-server" | "chatterbox-server") => vec![
            ("device.voice.speaking", "server".to_string()),
            ("device.voice.serverUrl", m.endpoint.clone().unwrap_or_default()),
            ("device.voice.serverVoice", m.voice.clone().unwrap_or_default()),
        ],
        (Slot::FastVoice, "kokoro") => {
            let mut w = vec![("device.voice.fastQuick", "1".to_string())];
            if let Some(sid) = kokoro_sid(m.voice.as_deref()) {
                w.push(("device.voice.naturalSid", sid.to_string()));
            }
            w
        }
        _ => vec![],
    }
}

/// Writes them; returns the keys changed.
pub fn apply(db: &Db, slot: Slot, m: &Model) -> AppResult<Vec<String>> {
    let mut out = Vec::new();
    for (k, v) in writes(slot, m) {
        if db.setting_get(k)?.as_deref() != Some(v.as_str()) {
            db.setting_set(k, &v)?;
            out.push(k.to_string());
        }
    }
    Ok(out)
}
