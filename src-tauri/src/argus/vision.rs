//! Argus brain part 2, Task 2: looking at the screen with the local vision model (qwen2.5vl:3b by default, pulled
//! with Ollama). Used only when UI Automation can't answer (controls without names, pictures, games' menus).
//! - The picture is the window in front (or its whole monitor), taken in memory, never saved or sent anywhere else.
//! - Never while a game or a full-screen program is in front.
//! - The model loads on demand with a short keep_alive, so the voice brain (kept loaded) keeps its place: when the
//!   graphics card hasn't room for both, the vision model runs on the processor instead (`num_gpu` 0). Measured on
//!   the owner's 8 GB card (2026-12-28): loading it on the card pushed qwen3:4b off; on the processor both stay.

use std::time::{Duration, Instant};

use base64::Engine;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::storage::Db;

pub const MODEL_KEY: &str = "device.argus.brain.visionModel";
pub const PLACE_KEY: &str = "device.argus.brain.visionPlace";
pub const DEFAULT_MODEL: &str = "qwen2.5vl:3b";
/// Unloaded half a minute after the last look.
pub const KEEP_ALIVE: &str = "30s";
pub const VISION_CTX: u32 = 6144;
/// The longest side of the picture on the card, and on the processor (fewer picture tokens: measured on the owner's
/// PC 2026-12-28, a 1024 px picture took 1.4 s warm on the card but 30 s on the processor).
pub const MAX_SIDE: u32 = 1024;
pub const MAX_SIDE_CPU: u32 = 768;
/// Room the vision model needs on the card (weights ~3.2 GB + context), in MB.
pub const NEED_MB: f64 = 4300.0;

const ASK_SYSTEM: &str = "You look at a screenshot of the owner's Windows PC and answer the question about it in one to three short sentences. Read text exactly as shown. If you can't tell, say so.";
const FIND_SYSTEM: &str = "You find things in screenshots of a Windows PC. Reply with only JSON, no other words.";

/// On the graphics card only when it has room beside what's loaded ("auto"); "card" and "processor" force it.
pub fn on_card(place: &str, free_mb: Option<f64>) -> bool {
    match place {
        "card" => true,
        "processor" => false,
        _ => free_mb.is_some_and(|f| f >= NEED_MB),
    }
}

/// Ollama's /api/chat body for one look.
pub fn body(model: &str, system: &str, question: &str, image_b64: &str, card: bool) -> Value {
    let mut options = json!({ "temperature": 0.1, "num_predict": 220, "num_ctx": VISION_CTX });
    if !card {
        options["num_gpu"] = json!(0);
    }
    json!({
        "model": model,
        "messages": [{ "role": "system", "content": system }, { "role": "user", "content": question, "images": [image_b64] }],
        "stream": false,
        "think": false,
        "keep_alive": KEEP_ALIVE,
        "options": options,
    })
}

pub fn find_question(what: &str) -> String {
    format!("Where is \"{what}\" in this picture? Reply {{\"x\": X, \"y\": Y}} for its center, with X and Y from 0 to 1000 (0,0 = top left, 1000,1000 = bottom right). If it isn't there, reply {{\"none\": true}}.")
}

/// A picture in memory: PNG base64, its size, and the screen box it shows.
type Shot = (String, (u32, u32), [i32; 4]);

fn shot(whole: bool, max_side: u32) -> Result<Shot, String> {
    let (_, _, _, r) = super::hands_uia::front();
    let (cx, cy) = (r[0] + r[2] / 2, r[1] + r[3] / 2);
    let m = xcap::Monitor::from_point(cx, cy).map_err(|e| e.to_string())?;
    let mon = [m.x().unwrap_or(0), m.y().unwrap_or(0), m.width().unwrap_or(0) as i32, m.height().unwrap_or(0) as i32];
    let area = if whole { mon } else { super::hands::clip(r, mon).ok_or("The window isn't on a screen.")? };
    let img = m.capture_image().map_err(|e| format!("Couldn't take a screenshot: {e}"))?;
    let (iw, ih) = img.dimensions();
    let (x, y, w, h) = crate::companion::screen_look::crop_box([area[0] as f64, area[1] as f64, (area[0] + area[2]) as f64, (area[1] + area[3]) as f64], [mon[0] as f64, mon[1] as f64, (mon[0] + mon[2]) as f64, (mon[1] + mon[3]) as f64], iw, ih).ok_or("The window isn't on a screen.")?;
    let mut pic = image::DynamicImage::ImageRgba8(img).crop_imm(x, y, w, h);
    let (fw, fh) = crate::companion::screen_look::fit(pic.width(), pic.height(), max_side);
    if fw != pic.width() {
        pic = pic.resize_exact(fw, fh, image::imageops::FilterType::Triangle);
    }
    let mut out = std::io::Cursor::new(Vec::new());
    pic.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok((base64::engine::general_purpose::STANDARD.encode(out.into_inner()), (fw, fh), area))
}

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    app.state::<Db>().setting_get(key).ok().flatten().filter(|v| !v.trim().is_empty())
}

/// One look: `find` = a point for `text`, else an answer to the question `text`. `whole` = the whole monitor.
pub async fn look(app: &AppHandle, text: &str, find: bool, whole: bool) -> Result<Value, String> {
    let sense = crate::companion::companion_sense().await.map_err(|e| e.to_string())?;
    if sense.game || sense.fullscreen {
        return Err("A game or full-screen program is in front, so I won't look at the screen now.".into());
    }
    let model = setting(app, MODEL_KEY).unwrap_or_else(|| DEFAULT_MODEL.into());
    if !crate::argus_talk::model_ok(&model) {
        return Err("The vision model's name isn't an Ollama model name.".into());
    }
    let base = {
        let db = app.state::<Db>();
        let _ = db.audit("argus.vision", &model);
        crate::local_center::base(&db, "ollama").map_err(|e| e.to_string())?
    };
    let free = tauri::async_runtime::spawn_blocking(|| crate::gpu::read().main().and_then(|g| Some(g.total_mb? - g.used_mb?))).await.ok().flatten();
    let card = on_card(setting(app, PLACE_KEY).as_deref().unwrap_or("auto"), free);
    let side = if card { MAX_SIDE } else { MAX_SIDE_CPU };
    let (b64, size, area) = tauri::async_runtime::spawn_blocking(move || shot(whole, side)).await.map_err(|e| e.to_string())??;
    let q = if find { find_question(text) } else { text.to_string() };
    let t = Instant::now();
    let r = crate::providers::http()
        .post(format!("{base}/api/chat"))
        .json(&body(&model, if find { FIND_SYSTEM } else { ASK_SYSTEM }, &q, &b64, card))
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("Ollama isn't answering: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("The vision model isn't ready (Ollama answered {}). Is {model} downloaded?", r.status()));
    }
    let v: Value = r.json().await.map_err(|e| e.to_string())?;
    let answer = v.pointer("/message/content").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
    let ms = t.elapsed().as_millis() as u64;
    let place = if card { "card" } else { "processor" };
    if !find {
        return Ok(json!({ "answer": answer, "ms": ms, "model": model, "place": place }));
    }
    Ok(match super::hands::parse_point(&answer, size) {
        Some((nx, ny)) => json!({ "found": true, "x": area[0] + (nx * area[2] as f64).round() as i32, "y": area[1] + (ny * area[3] as f64).round() as i32, "rect": area, "ms": ms, "model": model, "place": place }),
        None => json!({ "found": false, "x": 0, "y": 0, "rect": area, "ms": ms, "model": model, "place": place }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_card_only_when_it_has_room() {
        assert!(on_card("auto", Some(5000.0)));
        assert!(!on_card("auto", Some(2500.0)), "the voice brain keeps its place");
        assert!(!on_card("auto", None), "unknown: the processor, to be safe");
        assert!(on_card("card", Some(100.0)));
        assert!(!on_card("processor", Some(8000.0)));
    }

    #[test]
    fn one_look_is_short_lived_and_small() {
        let b = body("qwen2.5vl:3b", "sys", "what's this?", "AAAA", false);
        assert_eq!(b["keep_alive"], "30s");
        assert_eq!(b["options"]["num_ctx"], VISION_CTX);
        assert_eq!(b["options"]["num_gpu"], 0);
        assert_eq!(b["messages"][1]["images"][0], "AAAA");
        assert_eq!(b["stream"], false);
        assert!(body("m", "s", "q", "i", true)["options"].get("num_gpu").is_none());
        assert!(find_question("the Save button").contains("\"the Save button\""));
    }
}
