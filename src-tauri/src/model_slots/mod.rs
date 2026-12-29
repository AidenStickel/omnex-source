//! Model slots: one model per voice task, switchable from the Voice page, the voice panel or by voice.
//! Slots: Thinking (commands and planning), Hearing (speech to text), Speaking (main voice), Wake word,
//! Live words (fast streaming speech to text), Fast voice (short replies) and Eyes (pictures).
//!
//! - catalog: the curated, versioned recommendations plus what LM Studio and Ollama have installed.
//! - detect / probe: what this PC can handle (card, memory, processor, disk, accelerators, loaded models).
//! - plan: smart priority for the graphics card and the fit colors.
//! - rank: balanced ranking with one-line reasons, expected speed here and the presets.
//! - switch: quick task test, before/after, rollback, backup on failure. testers: the real tests.
//! - download / fetch: ask → download → check → test → switch. weekly: better-model notes.
//! - adapter: what other parts of Omnex read (voice control's recognizer, eyes) and settings writes.
//! - service: the board the UI shows and the one command (`model_slots_call`) everything goes through.

pub mod adapter;
pub mod bench;
pub mod board;
pub mod catalog;
pub mod detect;
pub mod download;
mod fetch;
pub mod plan;
pub(crate) mod probe;
pub mod rank;
pub mod service;
pub mod settings;
pub mod state;
pub mod switch;
mod sysvoice;
mod testers;
pub mod weekly;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_flow;

use serde::{Deserialize, Serialize};


#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Slot {
    Thinking,
    Hearing,
    Speaking,
    Wake,
    LiveWords,
    FastVoice,
    Eyes,
}

impl Slot {
    pub const ALL: [Slot; 7] = [Slot::Thinking, Slot::Hearing, Slot::Speaking, Slot::Wake, Slot::LiveWords, Slot::FastVoice, Slot::Eyes];

    pub fn key(self) -> &'static str {
        match self {
            Slot::Thinking => "thinking",
            Slot::Hearing => "hearing",
            Slot::Speaking => "speaking",
            Slot::Wake => "wake",
            Slot::LiveWords => "liveWords",
            Slot::FastVoice => "fastVoice",
            Slot::Eyes => "eyes",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Slot::Thinking => "Thinking",
            Slot::Hearing => "Hearing",
            Slot::Speaking => "Speaking",
            Slot::Wake => "Wake word",
            Slot::LiveWords => "Live words",
            Slot::FastVoice => "Fast voice",
            Slot::Eyes => "Eyes",
        }
    }

    /// "hearing", "liveWords", "live words", "wake word", "fast voice" → a slot.
    pub fn parse(s: &str) -> Option<Slot> {
        let k: String = s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
        Slot::ALL.into_iter().find(|x| x.key().to_lowercase() == k || x.label().to_lowercase().replace(' ', "") == k)
    }
}
