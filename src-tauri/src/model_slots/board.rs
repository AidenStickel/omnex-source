//! The board the Models section shows: every slot with its main, backup, placement, settings and ranked
//! recommendations, plus the card plan, presets and quiet notes. Pure: built from the catalog, what
//! this PC has and the saved state (tests feed all three).

use std::collections::BTreeMap;

use serde::Serialize;

use super::Slot;
use super::adapter::model_for;
use super::catalog::{Catalog, Model, Source, merged};
use super::detect::System;
use super::download::Job;
use super::plan::{Plan, Row, plan};
use super::rank::{Preset, Rec, builtin_presets, rank};
use super::settings::{self, ModelSettings};
use super::state::{Auto, Note, State};
use super::switch::SwitchReport;

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SlotView {
    pub slot: Option<Slot>,
    pub label: String,
    pub main: Option<Model>,
    pub backup: Option<Model>,
    pub previous: Option<Model>,
    pub on_backup: bool,
    pub note: Option<String>,
    pub row: Row,
    pub auto_settings: ModelSettings,
    pub settings: ModelSettings,
    pub last: Option<SwitchReport>,
    pub recs: Vec<Rec>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub system: System,
    pub slots: Vec<SlotView>,
    pub plan: Plan,
    pub priority: Vec<Slot>,
    pub presets: Vec<Preset>,
    pub active_preset: Option<String>,
    pub notes: Vec<Note>,
    pub auto: Auto,
    pub game: bool,
    pub catalog_version: u32,
    pub catalog_updated: String,
    pub basis: String,
    pub jobs: Vec<Job>,
}

/// Port of a local server URL ("http://127.0.0.1:8095" → 8095).
pub fn port_of(url: &str) -> Option<u16> {
    let rest = url.split("://").nth(1)?;
    let host_port = rest.split('/').next()?;
    host_port.rsplit(':').next()?.parse().ok()
}

/// Every model with what is on this PC marked.
pub fn models(c: &Catalog, sys: &System) -> Vec<Model> {
    let mut all = merged(c, &sys.installed);
    for m in all.iter_mut().filter(|m| m.source == Source::Omnex) {
        let have = [&m.download, &m.install].into_iter().flatten().any(|id| sys.omnex_installed.contains(id));
        let up = m.endpoint.as_deref().and_then(port_of).is_some_and(|p| sys.ports_up.contains(&p));
        m.installed = have || up;
        m.loaded = up;
    }
    all
}

/// The models each slot uses now (the backup while the main is failing).
pub fn picks<'a>(st: &State, all: &'a [Model]) -> Vec<(Slot, &'a Model)> {
    Slot::ALL.into_iter().filter_map(|s| st.active(s).and_then(|id| all.iter().find(|m| m.id == id)).map(|m| (s, m))).collect()
}

pub fn build(c: &Catalog, sys: &System, st: &State, jobs: Vec<Job>) -> Board {
    let mut all = models(c, sys);
    for s in Slot::ALL {
        let p = st.pick(s);
        for id in [Some(p.main.clone()), p.backup.clone(), p.previous.clone()].into_iter().flatten() {
            if !all.iter().any(|m| m.id == id)
                && let Some(m) = model_for(&id, c)
            {
                all.push(m);
            }
        }
    }
    let game = sys.game_mode && st.auto.game_mode;
    let picks = picks(st, &all);
    let card = plan(&picks, &st.priority, sys, game);
    let ranked: BTreeMap<Slot, Vec<Rec>> = Slot::ALL.into_iter().map(|s| (s, rank(s, &all, &picks, &st.priority, sys, game, &st.measured))).collect();
    let game_ranked: BTreeMap<Slot, Vec<Rec>> = Slot::ALL.into_iter().map(|s| (s, rank(s, &all, &picks, &st.priority, sys, true, &st.measured))).collect();
    let mut presets = builtin_presets(&ranked, &game_ranked);
    presets.extend(st.presets.iter().cloned());
    let find = |id: &Option<String>| id.as_ref().and_then(|id| all.iter().find(|m| &m.id == id).cloned());
    let slots = Slot::ALL
        .into_iter()
        .map(|s| {
            let p = st.pick(s);
            let row = card.rows.iter().find(|r| r.slot == Some(s)).cloned().unwrap_or_default();
            let active = picks.iter().find(|x| x.0 == s).map(|x| x.1);
            let auto = active.map(|m| settings::auto(s, m, &row, sys)).unwrap_or_default();
            SlotView {
                slot: Some(s),
                label: s.label().into(),
                main: find(&Some(p.main.clone())),
                backup: find(&p.backup),
                previous: find(&p.previous),
                on_backup: p.on_backup,
                note: p.note.clone(),
                settings: settings::merged(&auto, &p.settings),
                auto_settings: auto,
                row,
                last: st.reports.get(&s).cloned(),
                recs: ranked.get(&s).cloned().unwrap_or_default(),
            }
        })
        .collect();
    Board {
        system: sys.clone(),
        slots,
        plan: card,
        priority: st.priority.clone(),
        presets,
        active_preset: st.active_preset.clone(),
        notes: st.weekly.notes.iter().filter(|n| !st.weekly.dismissed.contains(&n.id)).cloned().collect(),
        auto: st.auto.clone(),
        game,
        catalog_version: c.version,
        catalog_updated: c.updated.clone(),
        basis: c.basis.clone(),
        jobs,
    }
}
