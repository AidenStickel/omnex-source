//! What the owner picked, saved per computer (`device.modelSlots`, never synced): main and backup per
//! slot, the previous main (one click back), settings overrides, the card priority, their own presets,
//! measured results, the last switch reports, backup notes, the weekly check and the automatic rules.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::Catalog;
use super::plan::VOICE_PRIORITY;
use super::rank::{Measured, Preset};
use super::settings::ModelSettings;
use super::switch::SwitchReport;
use crate::error::AppResult;
use crate::storage::Db;

pub const SETTING: &str = "device.modelSlots";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Pick {
    pub main: String,
    pub backup: Option<String>,
    /// The main before the last switch (one click back).
    pub previous: Option<String>,
    /// Advanced override; empty fields use Omnex's automatic choice.
    pub settings: ModelSettings,
    /// The main failed and the backup is in use (see the note).
    pub on_backup: bool,
    pub note: Option<String>,
}

/// Automatic switching. Defaults: only when a model or its server fails.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Auto {
    pub on_failure: bool,
    /// Use the Gaming preset while Game mode is on.
    pub game_mode: bool,
    /// Send hard requests to a stronger Thinking model.
    pub by_difficulty: bool,
}

impl Default for Auto {
    fn default() -> Self {
        Auto { on_failure: true, game_mode: false, by_difficulty: false }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Note {
    pub id: String,
    pub slot: Option<Slot>,
    pub text: String,
    pub model: Option<String>,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Weekly {
    pub last_check: i64,
    pub notes: Vec<Note>,
    pub dismissed: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct State {
    pub version: u32,
    pub picks: BTreeMap<Slot, Pick>,
    pub priority: Vec<Slot>,
    pub presets: Vec<Preset>,
    pub active_preset: Option<String>,
    pub measured: BTreeMap<String, Measured>,
    pub reports: BTreeMap<Slot, SwitchReport>,
    pub weekly: Weekly,
    pub auto: Auto,
    /// Mains that Game mode swapped for the Gaming preset (empty = nothing swapped).
    pub before_game: BTreeMap<Slot, String>,
}

impl State {
    /// First run: the curated defaults (today's models where Omnex already uses them).
    pub fn fresh(c: &Catalog) -> State {
        let picks = c.defaults.iter().map(|(s, p)| (*s, Pick { main: p.main.clone(), backup: p.backup.clone(), ..Default::default() })).collect();
        State { version: 1, picks, priority: VOICE_PRIORITY.to_vec(), ..Default::default() }
    }

    /// Fills slots missing from an older save with the defaults.
    pub fn complete(mut self, c: &Catalog) -> State {
        for (s, p) in &c.defaults {
            self.picks.entry(*s).or_insert_with(|| Pick { main: p.main.clone(), backup: p.backup.clone(), ..Default::default() });
        }
        if self.priority.is_empty() {
            self.priority = VOICE_PRIORITY.to_vec();
        }
        self.version = self.version.max(1);
        self
    }

    pub fn pick(&self, slot: Slot) -> Pick {
        self.picks.get(&slot).cloned().unwrap_or_default()
    }

    /// The model in use for a slot: the main, or the backup while the main is failing.
    pub fn active(&self, slot: Slot) -> Option<String> {
        let p = self.picks.get(&slot)?;
        if p.on_backup { p.backup.clone().or(Some(p.main.clone())) } else { Some(p.main.clone()).filter(|m| !m.is_empty()) }
    }

    /// Makes `id` the main and keeps the old one a click away.
    pub fn set_main(&mut self, slot: Slot, id: &str) {
        let p = self.picks.entry(slot).or_default();
        if p.main != id {
            p.previous = Some(std::mem::replace(&mut p.main, id.to_string())).filter(|m| !m.is_empty());
        }
        if p.backup.as_deref() == Some(id) {
            p.backup = p.previous.clone();
        }
        p.on_backup = false;
        p.note = None;
    }
}

impl State {
    /// With Auto.game_mode on: Game mode starting swaps in the Gaming preset's models that are on this PC;
    /// Game mode ending puts the old ones back. Returns the slots that changed.
    pub fn game_swap(&mut self, game_on: bool, gaming: &BTreeMap<Slot, String>, installed: &dyn Fn(&str) -> bool) -> Vec<Slot> {
        let mut changed = Vec::new();
        if game_on && self.auto.game_mode && self.before_game.is_empty() {
            for (slot, id) in gaming {
                let p = self.picks.entry(*slot).or_default();
                if &p.main != id && installed(id) {
                    self.before_game.insert(*slot, std::mem::replace(&mut p.main, id.clone()));
                    changed.push(*slot);
                }
            }
        } else if !game_on && !self.before_game.is_empty() {
            for (slot, id) in std::mem::take(&mut self.before_game) {
                self.picks.entry(slot).or_default().main = id;
                changed.push(slot);
            }
        }
        changed
    }
}

impl State {
    /// Voice control's local model was changed elsewhere (the portable brain's "Switch with tests", or
    /// Settings): the Thinking slot follows it, keeping its old main one click away. True when it changed.
    pub fn adopt_thinking(&mut self, voice_key: &str) -> bool {
        let Some((provider, model)) = voice_key.trim().split_once("::") else { return false };
        if !matches!(provider, "lmstudio" | "ollama") || model.is_empty() {
            return false;
        }
        let id = format!("{provider}:{model}");
        let p = self.pick(Slot::Thinking);
        if p.on_backup || p.main == id {
            return false;
        }
        self.set_main(Slot::Thinking, &id);
        true
    }
}

pub fn load(db: &Db, c: &Catalog) -> State {
    db.setting_get(SETTING)
        .ok()
        .flatten()
        .and_then(|t| serde_json::from_str::<State>(&t).ok())
        .map(|s| s.complete(c))
        .unwrap_or_else(|| State::fresh(c))
}

pub fn save(db: &Db, s: &State) -> AppResult<()> {
    db.setting_set(SETTING, &serde_json::to_string(s).unwrap_or_default())
}
