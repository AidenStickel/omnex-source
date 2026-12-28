//! How a model fits this PC, in plain deterministic math (no AI):
//! - Memory: the card's free memory (less what other programs hold and a reserve), then RAM with room left for
//!   Windows and apps. Text models split their layers between the card and RAM like Ollama does.
//! - Speed: generating a token reads the active weights once, so tok/s ≈ 1 / (bytes on the card / card bandwidth +
//!   bytes in RAM / RAM bandwidth + 1 ms). Bandwidths come from a table of cards (or a guess from the card's
//!   memory) and the RAM generation.
//!
//! Calibrated with the Dec 27 bench (Ryzen 7 5800X, RX 6600 8 GB, 64 GB DDR4-3200, voice server holding 2.6 GB of
//! the card): qwen4:35b-a3b 14.2 tok/s (estimate 14.3), qwen3:1.7b 131.8 (130.9), qwen3.5:9b 8.1 (7.9). qwen3:8b
//! measured 5.2 against an estimate near 15: the real test after install exists for cases like that.

use serde::{Deserialize, Serialize};

use super::Feature;
use super::curated::Candidate;
use super::specs::Specs;

/// Card memory kept free for the screen when nothing else could be read (as model_slots' plan does).
pub const RESERVE_MB: u32 = 600;
/// Share of the card's bandwidth a runtime reaches when generating.
pub const GPU_EFF: f32 = 0.8;
/// Effective RAM bandwidth (GB/s) of dual-channel DDR4-3200 on an 8-core desktop (calibrated).
pub const DDR4_BW: f32 = 36.8;
/// The same for DDR5 desktops and laptops (rough).
pub const DDR5_BW: f32 = 55.0;
pub const LAPTOP_BW: f32 = 25.0;
/// Share of a model file read for each token (embedding tables and metadata are mostly skipped).
pub const READ_SHARE: f32 = 0.85;
/// Fixed time per token (ms): kernel launches and sampling.
pub const TOKEN_MS: f32 = 1.0;

/// Card bandwidth in GB/s by name (longest match wins).
const CARDS: &[(&str, f32)] = &[
    ("rtx 5090", 1792.0), ("rtx 5080", 960.0), ("rtx 5070 ti", 896.0), ("rtx 5070", 672.0), ("rtx 5060 ti", 448.0), ("rtx 5060", 448.0),
    ("rtx 4090", 1008.0), ("rtx 4080", 717.0), ("rtx 4070 ti", 504.0), ("rtx 4070", 504.0), ("rtx 4060 ti", 288.0), ("rtx 4060", 272.0),
    ("rtx 3090", 936.0), ("rtx 3080", 760.0), ("rtx 3070", 448.0), ("rtx 3060 ti", 448.0), ("rtx 3060", 360.0), ("rtx 3050", 224.0),
    ("rtx 2080 ti", 616.0), ("rtx 2080", 448.0), ("rtx 2070", 448.0), ("rtx 2060", 336.0), ("gtx 1660", 192.0), ("gtx 1650", 128.0),
    ("gtx 1080 ti", 484.0), ("gtx 1080", 320.0), ("gtx 1070", 256.0),
    ("rx 9070 xt", 640.0), ("rx 9070", 640.0), ("rx 9060 xt", 320.0), ("rx 7900 xtx", 960.0), ("rx 7900 xt", 800.0), ("rx 7800 xt", 624.0),
    ("rx 7700 xt", 432.0), ("rx 7600", 288.0), ("rx 6950 xt", 576.0), ("rx 6900 xt", 512.0), ("rx 6800 xt", 512.0), ("rx 6800", 512.0),
    ("rx 6750 xt", 432.0), ("rx 6700 xt", 384.0), ("rx 6650 xt", 280.0), ("rx 6600 xt", 256.0), ("rx 6600", 224.0), ("rx 6500 xt", 144.0),
    ("rx 580", 256.0), ("rx 570", 224.0), ("arc a770", 560.0), ("arc a750", 512.0), ("arc a380", 186.0), ("arc b580", 456.0),
    ("m1 ultra", 800.0), ("m1 max", 400.0), ("m1 pro", 200.0), ("m1", 68.0), ("m2 ultra", 800.0), ("m2 max", 400.0), ("m2 pro", 200.0), ("m2", 100.0),
    ("m3 ultra", 800.0), ("m3 max", 400.0), ("m3 pro", 150.0), ("m3", 100.0), ("m4 max", 546.0), ("m4 pro", 273.0), ("m4", 120.0),
];

/// The card's memory bandwidth (GB/s): the table, else a guess from its memory size.
pub fn card_bw(s: &Specs) -> f32 {
    let name = s.gpu.to_ascii_lowercase();
    let hit = CARDS.iter().filter(|(k, _)| contains_word(&name, k)).max_by_key(|(k, _)| k.len());
    if let Some((_, bw)) = hit {
        return *bw;
    }
    if s.unified {
        return 100.0;
    }
    // (card memory up to MB, bandwidth GB/s)
    const BY_SIZE: [(u32, f32); 6] = [(4096, 128.0), (6144, 192.0), (8192, 256.0), (12288, 360.0), (16384, 450.0), (24576, 800.0)];
    if s.vram_mb == 0 {
        return 0.0;
    }
    BY_SIZE.iter().find(|(mb, _)| s.vram_mb <= *mb).map(|(_, bw)| *bw).unwrap_or(900.0)
}

/// `key` appears in `name` and isn't followed by more of a model number ("m1" in "m1 pro" yes, in "m10" no).
fn contains_word(name: &str, key: &str) -> bool {
    name.match_indices(key).any(|(i, _)| {
        let after = name[i + key.len()..].chars().next();
        let before = name[..i].chars().last();
        !after.is_some_and(|c| c.is_ascii_alphanumeric()) && !before.is_some_and(|c| c.is_ascii_alphanumeric())
    })
}

/// RAM bandwidth for the processor's share (GB/s).
pub fn ram_bw(s: &Specs) -> f32 {
    if s.unified {
        return card_bw(s) * 0.6;
    }
    let cpu = s.cpu.to_ascii_lowercase();
    if s.cores > 0 && s.cores <= 8 {
        return LAPTOP_BW;
    }
    let ddr5 = cpu.contains("core ultra")
        || ["ryzen 5 7", "ryzen 7 7", "ryzen 9 7", "ryzen 5 9", "ryzen 7 9", "ryzen 9 9"].iter().any(|p| cpu.contains(p))
        || ["i5-12", "i7-12", "i9-12", "i5-13", "i7-13", "i9-13", "i5-14", "i7-14", "i9-14"].iter().any(|p| cpu.contains(p));
    if ddr5 { DDR5_BW } else { DDR4_BW }
}

/// The card can run models at all.
pub fn has_card(s: &Specs) -> bool {
    s.unified || (s.vram_mb >= 2048 && s.backend != "CPU only")
}

/// Card memory a model may use right now: the card less what others hold (or the reserve). Shared memory on
/// Apple silicon: about 65% of the RAM.
pub fn card_free_mb(s: &Specs) -> u32 {
    if !has_card(s) {
        return 0;
    }
    if s.unified {
        return s.ram_mb * 65 / 100;
    }
    s.vram_mb.saturating_sub(RESERVE_MB.max(s.vram_others_mb + if s.vram_others_mb > 0 { 200 } else { 0 }))
}

/// The whole card less the reserve (an image engine has it to itself while it draws).
pub fn card_whole_mb(s: &Specs) -> u32 {
    if !has_card(s) {
        0
    } else if s.unified {
        s.ram_mb * 65 / 100
    } else {
        s.vram_mb.saturating_sub(RESERVE_MB)
    }
}

/// RAM a model may use: the RAM less room for Windows, apps and Omnex (6 GB or a quarter, the larger).
pub fn ram_free_mb(s: &Specs) -> u32 {
    s.ram_mb.saturating_sub(6000.max(s.ram_mb / 4))
}

/// Card memory a text model needs on top of its file: the context cache and working space.
pub fn overhead_mb(c: &Candidate) -> u32 {
    (1000.0 + 120.0 * c.active_b.max(0.1) + 0.02 * c.size_mb as f32) as u32
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Fit {
    pub fits: bool,
    /// "card", "split", "ram", "shared", "processor", "disk", "guide" or "none".
    pub place: String,
    pub gpu_pct: u8,
    /// Card memory it takes (MB).
    pub card_mb: u32,
    pub tok_s: Option<f32>,
    pub ms: Option<u32>,
    /// The speed came from a real test on this PC.
    pub measured: bool,
    pub text: String,
}

fn gb(mb: u32) -> String {
    format!("{:.0} GB", (mb as f32 / 1024.0).round().max(1.0))
}

/// A text model with `card_left` MB of card memory still free. `measured` replaces the speed estimate.
pub fn llm(c: &Candidate, s: &Specs, card_left: u32, measured: Option<f32>) -> Fit {
    let weights = c.size_mb;
    let over = overhead_mb(c);
    let need = weights + over;
    let usable_ram = ram_free_mb(s);
    let card = has_card(s) && card_left > 0;
    let (f, card_mb) = if card && need <= card_left {
        (1.0, need)
    } else if card && card_left > over + 512 {
        let on = card_left - over;
        ((on as f32 / weights.max(1) as f32).min(0.99), card_left)
    } else {
        (0.0, 0)
    };
    let in_ram = need.saturating_sub(card_mb);
    let fits = if s.unified { need <= usable_ram.max(card_free_mb(s)) } else { in_ram <= usable_ram };
    if !fits {
        return Fit { fits: false, place: "none".into(), text: format!("Too big for this PC (needs about {} of memory)", gb(need)), ..Default::default() };
    }
    let read_gb = weights as f32 * c.active_share() * READ_SHARE / 1000.0;
    let card_rate = card_bw(s) * GPU_EFF;
    let ram_rate = ram_bw(s);
    let secs = read_gb * (if f > 0.0 && card_rate > 0.0 { f / card_rate } else { 0.0 } + (1.0 - f) / ram_rate.max(1.0)) + TOKEN_MS / 1000.0;
    let est = (1.0 / secs * 10.0).round() / 10.0;
    let tok = measured.unwrap_or(est);
    let speed = if measured.is_some() { format!("{tok:.0} tok/s measured here") } else { format!("~{tok:.0} tok/s") };
    let pct = (f * 100.0).round() as u8;
    let (place, text) = if f >= 1.0 && s.unified {
        ("shared", format!("Fits in your {} of shared memory: {speed}", gb(s.ram_mb)))
    } else if f >= 1.0 {
        ("card", format!("Fits fully on your {} card: {speed}", gb(s.vram_mb)))
    } else if f > 0.0 && s.unified {
        ("split", format!("Mostly fits your {} of shared memory ({}% on the graphics side): {speed}", gb(s.ram_mb), pct.max(1)))
    } else if f > 0.0 {
        ("split", format!("Runs partly in RAM ({}% on the card): {speed}", pct.max(1)))
    } else {
        ("ram", format!("Runs in RAM on the processor: {speed}"))
    };
    Fit { fits: true, place: place.into(), gpu_pct: pct, card_mb, tok_s: Some(tok), ms: None, measured: measured.is_some(), text }
}

/// Task time that feels quick (ms) for the non-text features.
pub fn target_ms(f: Feature) -> u32 {
    match f {
        Feature::Hearing => 600,
        Feature::Voice => 1200,
        _ => 0,
    }
}

/// Speech and voice models: the card when it can run them and they fit, else the processor.
pub fn task(c: &Candidate, s: &Specs, card_left: u32) -> Fit {
    if c.ram_mb > ram_free_mb(s) && ram_free_mb(s) > 0 {
        return Fit { fits: false, place: "none".into(), text: format!("Needs about {} of RAM", gb(c.ram_mb)), ..Default::default() };
    }
    let accel = s.backend.to_ascii_lowercase();
    let card_ok = c.vram_mb > 0 && c.gpu_ms > 0 && has_card(s) && (c.gpu_accel.is_empty() || c.gpu_accel.contains(&accel)) && c.vram_mb <= card_left;
    let scale = (8.0 / s.cores.max(1) as f32).clamp(0.5, 3.0);
    if card_ok {
        return Fit { fits: true, place: "card".into(), gpu_pct: 100, card_mb: c.vram_mb, ms: Some(c.gpu_ms), text: format!("On your card: about {}", ms_text(c.gpu_ms)), ..Default::default() };
    }
    let ms = (c.cpu_ms as f32 * scale) as u32;
    Fit { fits: true, place: "processor".into(), ms: Some(ms), text: format!("On the processor: about {}{}", ms_text(ms), if c.vram_mb == 0 { ", keeps the card free" } else { "" }), ..Default::default() }
}

/// Image models need the card (or shared memory): the processor is far too slow.
pub fn image(c: &Candidate, s: &Specs, card_left: u32) -> Fit {
    if has_card(s) && c.vram_mb <= card_left {
        return Fit { fits: true, place: "guide".into(), card_mb: c.vram_mb, text: format!("Fits your card ({} needed)", gb(c.vram_mb)), ..Default::default() };
    }
    Fit { fits: false, place: "none".into(), text: format!("Needs a card with about {} free", gb(c.vram_mb)), ..Default::default() }
}

pub fn ms_text(ms: u32) -> String {
    if ms < 1000 { format!("{ms} ms") } else { format!("{:.1} s", ms as f32 / 1000.0) }
}

/// The fit for any candidate and feature.
pub fn fit_for(c: &Candidate, f: Feature, s: &Specs, card_left: u32, measured: Option<f32>) -> Fit {
    match c.runtime.as_str() {
        "ollama" if f == Feature::Embed => {
            // Embedding models answer with vectors, not words: speed in tok/s means nothing to the owner.
            let mut fit = llm(c, s, card_left, measured);
            if fit.fits {
                fit.text = if fit.place == "card" || fit.place == "shared" { "Small: fits on your card beside the others".into() } else { "Small: runs on the processor".into() };
            }
            fit
        }
        "ollama" => llm(c, s, card_left, measured),
        "slot" => task(c, s, card_left),
        "image" => image(c, s, card_left),
        "library" => Fit { fits: true, place: "disk".into(), text: "Offline: only needs disk space".into(), ..Default::default() },
        _ => Fit { fits: false, place: "none".into(), text: format!("Omnex can't run this for {}", f.label()), ..Default::default() },
    }
}

/// "instant", "fast", "ok" or "slow".
pub fn speed_class(fit: &Fit, f: Feature) -> &'static str {
    if let Some(t) = fit.tok_s {
        return if t >= 60.0 { "instant" } else if t >= 25.0 { "fast" } else if t >= 8.0 { "ok" } else { "slow" };
    }
    match (fit.ms, target_ms(f)) {
        (Some(ms), t) if t > 0 && ms <= t / 2 => "instant",
        (Some(ms), t) if t > 0 && ms <= t => "fast",
        (Some(_), t) if t > 0 => "slow",
        _ => "ok",
    }
}
