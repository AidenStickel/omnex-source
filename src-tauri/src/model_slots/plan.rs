//! Smart priority for the graphics card: slots get the card in priority order while they fit; the rest
//! run on the processor (text models can also run partly on the card). Fit colors for the popup come
//! from the same plan: green = on the card with the current plan (or made for the processor),
//! yellow = processor or tight, red = too big for this PC.

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::Model;
use super::detect::{System, others_mb};

/// Graphics memory kept free for Windows and the screen.
pub const RESERVE_MB: u32 = 600;
/// Less free memory than this after placing a model counts as tight.
pub const TIGHT_MB: u32 = 300;

/// The default order in Voice mode: what you hear first, then thinking and eyes.
pub const VOICE_PRIORITY: [Slot; 7] = [Slot::Speaking, Slot::Hearing, Slot::LiveWords, Slot::Wake, Slot::FastVoice, Slot::Thinking, Slot::Eyes];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Place {
    Gpu,
    Partial,
    #[default]
    Cpu,
    None,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Row {
    pub slot: Option<Slot>,
    pub model: String,
    pub place: Place,
    /// Share of a text model on the card when it runs partly there.
    pub gpu_pct: u8,
    pub vram_mb: u32,
    /// Card memory still free after this row was placed.
    pub left_mb: u32,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    pub card_mb: u32,
    pub others_mb: u32,
    pub budget_mb: u32,
    pub free_after_mb: u32,
    pub rows: Vec<Row>,
    pub summary: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Fit {
    /// "green", "yellow" or "red".
    pub color: String,
    pub label: String,
    pub place: Place,
}

/// Card memory: the card's own, or about two thirds of shared memory on Apple silicon.
pub fn card_mb(sys: &System) -> u32 {
    if sys.unified && sys.vram_mb == 0 { sys.ram_mb * 2 / 3 } else { sys.vram_mb }
}

/// Whether this PC's card can run the model at all.
pub fn can_gpu(m: &Model, sys: &System) -> bool {
    if m.vram_mb == 0 || card_mb(sys) == 0 {
        return false;
    }
    if m.gpu_accel.is_empty() { sys.accel.any() || sys.unified } else { m.gpu_accel.iter().any(|a| sys.accel.has(a)) }
}

/// Text models (LM Studio, Ollama) can put part of their layers on the card.
pub fn splits(m: &Model) -> bool {
    matches!(m.runtime.as_str(), "lmstudio" | "ollama" | "llama.cpp")
}

/// Fits in this PC's memory when it runs on the processor.
pub fn fits_ram(m: &Model, sys: &System) -> bool {
    sys.ram_mb == 0 || m.ram_mb <= sys.ram_mb * 85 / 100
}

/// Places every pick in priority order (slots missing from `priority` go last). In Game mode nothing
/// goes on the card.
pub fn plan(picks: &[(Slot, &Model)], priority: &[Slot], sys: &System, game: bool) -> Plan {
    let card = card_mb(sys);
    let ours: Vec<_> = sys.loaded.iter().filter(|l| l.model.as_ref().is_some_and(|id| picks.iter().any(|(_, m)| &m.id == id))).cloned().collect();
    let others = others_mb(sys.vram_used_mb, &ours).min(card);
    // What others hold already includes the desktop; the reserve covers it when nothing could be read.
    let budget = card.saturating_sub(RESERVE_MB.max(others + if others > 0 { 200 } else { 0 }));
    let mut free = budget;
    let mut order: Vec<Slot> = priority.to_vec();
    order.extend(picks.iter().map(|p| p.0).filter(|s| !priority.contains(s)));
    let mut rows = Vec::new();
    for slot in order {
        let Some((_, m)) = picks.iter().find(|p| p.0 == slot) else { continue };
        let (place, pct, vram, reason) = if m.vram_mb == 0 {
            (Place::Cpu, 0, 0, "made for the processor".to_string())
        } else if game {
            if fits_ram(m, sys) && m.cpu { (Place::Cpu, 0, 0, "Game mode: the card is left to the game".into()) } else { (Place::None, 0, 0, "Game mode: too big for the processor".into()) }
        } else if can_gpu(m, sys) && m.vram_mb <= free {
            free -= m.vram_mb;
            (Place::Gpu, 100, m.vram_mb, "on the card".into())
        } else if can_gpu(m, sys) && splits(m) && free >= 1024 && fits_ram(m, sys) {
            let pct = (free * 100 / m.vram_mb).min(95) as u8;
            let used = free;
            free = 0;
            (Place::Partial, pct, used, format!("{pct}% on the card, the rest in memory"))
        } else if m.cpu && fits_ram(m, sys) {
            let why = if !can_gpu(m, sys) { "this card can't run it, so the processor does" } else { "the card is full, so the processor runs it" };
            (Place::Cpu, 0, 0, why.into())
        } else {
            (Place::None, 0, 0, "too big for this PC".into())
        };
        rows.push(Row { slot: Some(slot), model: m.id.clone(), place, gpu_pct: pct, vram_mb: vram, left_mb: free, reason });
    }
    let on_card: Vec<String> = rows.iter().filter(|r| r.place == Place::Gpu).filter_map(|r| r.slot.map(|s| s.label().to_string())).collect();
    let summary = if game {
        "Game mode: everything on the processor.".into()
    } else if on_card.is_empty() {
        "Nothing on the card; everything on the processor.".into()
    } else {
        format!("{} on the card; {} MB left.", on_card.join(" + "), free)
    };
    Plan { card_mb: card, others_mb: others, budget_mb: budget, free_after_mb: free, rows, summary }
}

/// The fit color of `candidate` for `slot` if it replaced the current pick there.
pub fn fit_of(candidate: &Model, slot: Slot, picks: &[(Slot, &Model)], priority: &[Slot], sys: &System, game: bool) -> Fit {
    let mut with: Vec<(Slot, &Model)> = picks.iter().filter(|p| p.0 != slot).cloned().collect();
    with.push((slot, candidate));
    let base = plan(picks, priority, sys, game);
    let p = plan(&with, priority, sys, game);
    let row = p.rows.iter().find(|r| r.slot == Some(slot)).cloned().unwrap_or_default();
    // Slots that were on the card and wouldn't be any more.
    let moved: Vec<&str> = base
        .rows
        .iter()
        .filter(|b| b.slot != Some(slot) && b.place == Place::Gpu && p.rows.iter().any(|r| r.slot == b.slot && r.place != Place::Gpu))
        .filter_map(|b| b.slot.map(Slot::label))
        .collect();
    let (color, label) = match row.place {
        Place::Gpu if !moved.is_empty() => ("yellow", format!("Fits on the card, but moves {} off it", moved.join(" and "))),
        Place::Gpu if row.left_mb < TIGHT_MB => ("yellow", "Fits on the card, but tight".to_string()),
        Place::Gpu => ("green", format!("Fits on the card ({:.1} GB)", candidate.vram_mb as f32 / 1024.0)),
        Place::Cpu if candidate.vram_mb == 0 => ("green", "Runs on the processor (made for it)".to_string()),
        Place::Partial => ("yellow", format!("{}% on the card, slower", row.gpu_pct)),
        Place::Cpu => ("yellow", "Runs on the processor (slower)".to_string()),
        Place::None => ("red", format!("Too big for this PC ({:.1} GB needed)", candidate.ram_mb.max(candidate.vram_mb) as f32 / 1024.0)),
    };
    Fit { color: color.into(), label, place: row.place }
}

/// Moves one slot to the front of the priority list ("give Thinking the card").
pub fn promote(priority: &[Slot], slot: Slot) -> Vec<Slot> {
    let mut out = vec![slot];
    out.extend(priority.iter().copied().filter(|s| *s != slot));
    for s in Slot::ALL {
        if !out.contains(&s) {
            out.push(s);
        }
    }
    out
}
