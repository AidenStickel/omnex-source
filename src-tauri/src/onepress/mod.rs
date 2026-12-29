//! One-press local AI setup (spec docs/superpowers/specs/2026-12-27-one-press-local-ai.md, the owner's 5 answers).
//! One button reads this PC, finds the best local models for every local AI feature, explains each pick and how it
//! fits, and on a yes installs and wires them up, tests the brains for real and swaps any that underperform. A
//! monthly check (asks first) offers upgrades. Every decision is plain code; no AI picks the models.
//!
//! - curated: the versioned built-in list (curated.json) per feature.
//! - specs: CPU, cores, RAM, card + memory + backend, free space per drive, OS, Ollama's models folder.
//! - fit: memory headroom, card offload and expected speed (calibrated with the Dec 27 bench).
//! - pick: the best fit per feature within the budget and drive, what it replaces, the plan.
//! - online: the Ollama library and Hugging Face check (only on press or the monthly check), merged with the list.
//! - logic: the real speed + 10-question logic test and the swap rule.
//! - store: settings (budget, drive, monthly), results and history on this PC (device.* keys never sync).
//! - writes: the settings each feature's pick writes. run: the automatic install. monthly: the ask-first check.
//! - service: the one command (`onepress_call`) and the background job.

pub mod curated;
pub mod fit;
pub mod logic;
pub mod monthly;
pub mod online;
pub mod pick;
mod real;
pub mod run;
pub mod service;
pub mod specs;
pub mod store;
pub mod writes;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_run;

use serde::{Deserialize, Serialize};

/// Every local AI feature the button sets up (owner's answer 3: all ticked by default).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Feature {
    Quick,
    Smart,
    Coding,
    Hearing,
    Voice,
    Vision,
    Embed,
    Image,
    Knowledge,
}

impl Feature {
    pub const ALL: [Feature; 9] = [Feature::Quick, Feature::Smart, Feature::Coding, Feature::Hearing, Feature::Voice, Feature::Vision, Feature::Embed, Feature::Image, Feature::Knowledge];
    /// The order picks claim the budget and the card: what you feel first, the huge Library last.
    pub const BUDGET_ORDER: [Feature; 9] = [Feature::Quick, Feature::Hearing, Feature::Voice, Feature::Smart, Feature::Embed, Feature::Vision, Feature::Coding, Feature::Image, Feature::Knowledge];

    #[cfg(test)]
    pub fn key(self) -> &'static str {
        match self {
            Feature::Quick => "quick",
            Feature::Smart => "smart",
            Feature::Coding => "coding",
            Feature::Hearing => "hearing",
            Feature::Voice => "voice",
            Feature::Vision => "vision",
            Feature::Embed => "embed",
            Feature::Image => "image",
            Feature::Knowledge => "knowledge",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Feature::Quick => "Quick brain",
            Feature::Smart => "Smart brain",
            Feature::Coding => "Coding",
            Feature::Hearing => "Hearing (speech to text)",
            Feature::Voice => "Speaking voice",
            Feature::Vision => "Vision (pictures and screen)",
            Feature::Embed => "Memory search",
            Feature::Image => "Image generation",
            Feature::Knowledge => "Offline knowledge",
        }
    }

    /// Text models that answer in tokens (speed in tok/s, the real logic test applies).
    pub fn is_brain(self) -> bool {
        matches!(self, Feature::Quick | Feature::Smart | Feature::Coding)
    }
}
