//! Once a week: is there a better model for a slot? Compares the rankings (curated list, what LM Studio
//! and Ollama have, and Hugging Face's trending models) and leaves a quiet note. Never downloads.

use std::collections::BTreeMap;

use super::Slot;
use super::rank::Rec;
use super::state::Note;

pub const WEEK_MS: i64 = 7 * 24 * 3600 * 1000;
/// A model must score at least this much better (share) to be worth a note.
pub const BETTER_BY: f32 = 0.05;

pub fn due(last_check: i64, now: i64) -> bool {
    now - last_check >= WEEK_MS
}

/// "A better Hearing model is available: X, +12% est." for each slot where one scores clearly higher.
pub fn better_notes(ranked: &BTreeMap<Slot, Vec<Rec>>, dismissed: &[String], now: i64) -> Vec<Note> {
    let mut out = Vec::new();
    for (slot, recs) in ranked {
        let Some(cur) = recs.iter().find(|r| r.current) else { continue };
        let Some(best) = recs.iter().find(|r| !r.current && r.fit.color != "red") else { continue };
        if cur.score <= 0.0 || best.score < cur.score * (1.0 + BETTER_BY) {
            continue;
        }
        let id = format!("{}:{}", slot.key(), best.model.id);
        if dismissed.contains(&id) {
            continue;
        }
        let pct = ((best.score - cur.score) / cur.score * 100.0).round() as i32;
        out.push(Note {
            id,
            slot: Some(*slot),
            text: format!("A better {} model is available: {}, +{pct}% est. ({}).", slot.label(), best.model.name, best.reason),
            model: Some(best.model.id.clone()),
            at: now,
        });
    }
    out
}

/// Hugging Face's trending models for a slot that Omnex doesn't know yet: one quiet "worth a look" note.
pub fn hub_note(slot: Slot, trending: &[String], known: &[String], dismissed: &[String], now: i64) -> Option<Note> {
    let pick = trending.iter().find(|t| !known.iter().filter(|k| !k.trim().is_empty()).any(|k| t.to_lowercase().contains(&k.to_lowercase())))?;
    let id = format!("{}:hf:{pick}", slot.key());
    if dismissed.contains(&id) {
        return None;
    }
    Some(Note { id, slot: Some(slot), text: format!("New on Hugging Face for {}: {pick} (not rated yet).", slot.label()), model: None, at: now })
}

/// The Hugging Face task to search for each slot.
pub fn hub_task(slot: Slot) -> Option<&'static str> {
    match slot {
        Slot::Hearing => Some("automatic-speech-recognition"),
        Slot::Speaking => Some("text-to-speech"),
        Slot::Thinking => Some("text-generation"),
        Slot::Eyes => Some("image-text-to-text"),
        _ => None,
    }
}
