//! Argus "Talk" (owner's answers 2 and 4, 2026-12-27): the few things the companion's talking needs from Rust.
//! - `argus_ask`: a spoken answer from Ollama on this PC, streamed sentence by sentence, thinking off
//!   (`"think": false`), so the voice can start on the first sentence while the rest is written.
//! - `argus_models`: the models Ollama has (Argus picks qwen3:1.7b for quick questions, qwen4:35b-a3b for hard ones).
//! - `argus_weather` / `argus_geocode`: open-meteo's free forecast and place search (no key, no account), never in
//!   offline mode.
//! - `argus_voiceprint*` (voiceprint.rs): the owner's voiceprint with sherpa-onnx's speaker-embedding model.
//!
//! Audit entries name the model or the feature, never what was said.

use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub mod hud;
pub mod hud_layer;
pub mod intent;
pub mod know;
pub mod song;
pub mod tools;
pub mod voiceprint;

fn bad(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

const MAX_TEXT: usize = 2000;
const MAX_SYSTEM: usize = 4000;

/// A model name as Ollama writes it ("qwen3:1.7b", "library/llama3:latest"): letters, digits and . _ : / -.
pub fn model_ok(m: &str) -> bool {
    !m.is_empty() && m.len() <= 120 && m.chars().all(|c| c.is_ascii_alphanumeric() || "._:/-".contains(c))
}

/// Ollama's /api/chat request: streamed, thinking off. Fast Brain step 1: the fast brain (a small voice model) stays
/// loaded for good (`keep_alive: -1`) with its own 8192 context, so the 32k context set for the Code page never slows
/// or reloads it; the smart brain stays loaded for half an hour with Ollama's own context.
pub fn chat_body(model: &str, system: &str, text: &str, max_tokens: u32, fast: bool) -> Value {
    let mut b = json!({
        "model": model,
        "messages": [{ "role": "system", "content": system }, { "role": "user", "content": text }],
        "stream": true,
        "think": false,
        "keep_alive": "30m",
        "options": { "num_predict": max_tokens.clamp(16, 1024), "temperature": 0.6 }
    });
    if fast {
        b["keep_alive"] = json!(-1);
        b["options"]["num_ctx"] = json!(FAST_CTX);
    }
    b
}

/// The fast brain's context (tokens): enough for a spoken question and the JARVIS brain's ability list (tools.rs),
/// small enough to load and answer at once. One size for talking, understanding and acting, so Ollama never reloads
/// the model between them (JARVIS brain part 1 raised it from 4096).
pub const FAST_CTX: u32 = 8192;

/// The model names in Ollama's /api/ps answer (what is loaded now).
pub fn loaded_names(v: &Value) -> Vec<String> {
    v.get("models").and_then(Value::as_array).map(|a| a.iter().filter_map(|m| m.get("name").or_else(|| m.get("model")).and_then(Value::as_str).map(String::from)).collect()).unwrap_or_default()
}

/// The models Ollama has loaded now; an error when Ollama doesn't answer (the stall watch then waits).
#[tauri::command]
pub async fn argus_loaded(app: AppHandle) -> AppResult<Vec<String>> {
    let base = ollama(&app)?;
    let r = crate::providers::http().get(format!("{base}/api/ps")).timeout(Duration::from_secs(3)).send().await.map_err(|e| bad(&format!("Ollama isn't answering: {e}")))?;
    let v: Value = r.json().await.map_err(|_| bad("Ollama sent something odd."))?;
    Ok(loaded_names(&v))
}

/// One line of Ollama's streamed answer: the new text and whether it's the last line. None for a bad line.
pub fn chat_line(line: &str) -> Option<(String, bool)> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    if let Some(e) = v.get("error").and_then(Value::as_str) {
        return Some((format!("\u{0}{e}"), true));
    }
    let text = v.pointer("/message/content").and_then(Value::as_str).unwrap_or("").to_string();
    Some((text, v.get("done").and_then(Value::as_bool).unwrap_or(false)))
}

fn ollama(app: &AppHandle) -> AppResult<String> {
    let db = app.state::<Db>();
    crate::local_center::base(&db, "ollama")
}

/// The models Ollama has now (empty when it isn't running).
#[tauri::command]
pub async fn argus_models(app: AppHandle) -> AppResult<Vec<String>> {
    let base = ollama(&app)?;
    let r = crate::providers::http().get(format!("{base}/api/tags")).timeout(Duration::from_secs(4)).send().await;
    let Ok(r) = r else { return Ok(vec![]) };
    let v: Value = r.json().await.unwrap_or(Value::Null);
    Ok(v.get("models").and_then(Value::as_array).map(|a| a.iter().filter_map(|m| m.get("name").and_then(Value::as_str).map(String::from)).collect()).unwrap_or_default())
}

/// A spoken answer from Ollama: each piece of text goes to `on_event` as it's written; the whole answer is returned.
#[tauri::command]
pub async fn argus_ask(app: AppHandle, model: String, system: String, text: String, max_tokens: Option<u32>, fast: Option<bool>, on_event: Channel<String>) -> AppResult<String> {
    let text = text.trim().to_string();
    if text.is_empty() || text.chars().count() > MAX_TEXT || system.chars().count() > MAX_SYSTEM {
        return Err(bad("That question is too long for a spoken answer."));
    }
    if !model_ok(&model) {
        return Err(bad("That isn't an Ollama model name."));
    }
    let base = ollama(&app)?;
    {
        let db = app.state::<Db>();
        let _ = db.audit("argus.ask", &model);
    }
    let body = chat_body(&model, &system, &text, max_tokens.unwrap_or(260), fast.unwrap_or(false));
    let r = crate::providers::http().post(format!("{base}/api/chat")).json(&body).timeout(Duration::from_secs(120)).send().await.map_err(|e| bad(&format!("Ollama isn't answering: {e}")))?;
    if !r.status().is_success() {
        return Err(bad(&format!("Ollama answered {}.", r.status())));
    }
    let mut stream = r.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut all = String::new();
    while let Some(chunk) = stream.next().await {
        buf.extend_from_slice(&chunk.map_err(|e| bad(&format!("The answer stopped: {e}")))?);
        while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl).collect();
            let Some((piece, done)) = chat_line(&String::from_utf8_lossy(&line)) else { continue };
            if let Some(err) = piece.strip_prefix('\u{0}') {
                return Err(bad(&format!("Ollama: {err}")));
            }
            if !piece.is_empty() {
                all.push_str(&piece);
                let _ = on_event.send(piece);
            }
            if done {
                return Ok(all);
            }
        }
    }
    Ok(all)
}

/// open-meteo's forecast for one place: now, today's high and low, and the chance of rain.
pub fn weather_url(lat: f64, lon: f64, fahrenheit: bool) -> String {
    format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat:.3}&longitude={lon:.3}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1{}",
        if fahrenheit { "&temperature_unit=fahrenheit" } else { "" }
    )
}

fn online(app: &AppHandle) -> AppResult<()> {
    let db = app.state::<Db>();
    if crate::gateway::offline(&db) {
        return Err(bad("Offline mode is on, so there's no weather."));
    }
    Ok(())
}

#[tauri::command]
pub async fn argus_weather(app: AppHandle, lat: f64, lon: f64, fahrenheit: bool) -> AppResult<Value> {
    if !(lat.is_finite() && lon.is_finite() && lat.abs() <= 90.0 && lon.abs() <= 180.0) {
        return Err(bad("That isn't a place on Earth."));
    }
    online(&app)?;
    let r = crate::providers::http().get(weather_url(lat, lon, fahrenheit)).timeout(Duration::from_secs(8)).send().await.map_err(|e| bad(&format!("The weather service isn't answering: {e}")))?;
    if !r.status().is_success() {
        return Err(bad(&format!("The weather service answered {}.", r.status())));
    }
    r.json().await.map_err(|_| bad("The weather service sent something odd."))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Place {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
}

/// open-meteo's place search answer to "Denver, Colorado, United States" places.
pub fn places(v: &Value) -> Vec<Place> {
    let Some(list) = v.get("results").and_then(Value::as_array) else { return vec![] };
    list.iter()
        .filter_map(|p| {
            let name = p.get("name")?.as_str()?;
            let parts: Vec<&str> = [Some(name), p.get("admin1").and_then(Value::as_str), p.get("country").and_then(Value::as_str)].into_iter().flatten().collect();
            Some(Place { name: parts.join(", "), lat: p.get("latitude")?.as_f64()?, lon: p.get("longitude")?.as_f64()? })
        })
        .take(3)
        .collect()
}

/// Finds a city the owner named (only the name is sent).
#[tauri::command]
pub async fn argus_geocode(app: AppHandle, name: String) -> AppResult<Vec<Place>> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(bad("Say a city name."));
    }
    online(&app)?;
    let mut url = reqwest::Url::parse("https://geocoding-api.open-meteo.com/v1/search").map_err(|_| bad("Bad address."))?;
    url.query_pairs_mut().append_pair("name", name).append_pair("count", "3").append_pair("language", "en").append_pair("format", "json");
    let r = crate::providers::http().get(url).timeout(Duration::from_secs(8)).send().await.map_err(|e| bad(&format!("The place search isn't answering: {e}")))?;
    let v: Value = r.json().await.unwrap_or(Value::Null);
    Ok(places(&v))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_body_turns_thinking_off_and_streams() {
        let b = chat_body("qwen3:1.7b", "sys", "hi", 5000, false);
        assert_eq!(b["think"], false);
        assert_eq!(b["stream"], true);
        assert_eq!(b["options"]["num_predict"], 1024);
        assert_eq!(b["messages"][0]["role"], "system");
        assert_eq!(b["messages"][1]["content"], "hi");
        assert_eq!(b["keep_alive"], "30m", "the smart brain: half an hour");
        assert!(b["options"].get("num_ctx").is_none(), "the smart brain keeps Ollama's own context");
    }

    #[test]
    fn the_fast_brain_stays_loaded_with_a_small_context() {
        let b = chat_body("qwen3:4b", "sys", "hi", 160, true);
        assert_eq!(b["keep_alive"], -1);
        assert_eq!(b["options"]["num_ctx"], 8192);
        assert_eq!(b["options"]["num_predict"], 160);
    }

    #[test]
    fn loaded_models_parse() {
        let v = json!({ "models": [{ "name": "qwen3:4b", "model": "qwen3:4b" }, { "model": "nomic-embed-text:latest" }] });
        assert_eq!(loaded_names(&v), vec!["qwen3:4b".to_string(), "nomic-embed-text:latest".to_string()]);
        assert!(loaded_names(&json!({})).is_empty());
    }

    #[test]
    fn chat_lines_parse() {
        assert_eq!(chat_line(r#"{"message":{"role":"assistant","content":"It is"},"done":false}"#), Some(("It is".into(), false)));
        assert_eq!(chat_line(r#"{"message":{"content":""},"done":true}"#), Some(("".into(), true)));
        assert_eq!(chat_line("not json"), None);
        let (e, done) = chat_line(r#"{"error":"model not found"}"#).unwrap();
        assert!(done && e.starts_with('\u{0}') && e.ends_with("model not found"));
    }

    #[test]
    fn model_names() {
        assert!(model_ok("qwen3:1.7b"));
        assert!(model_ok("qwen4:35b-a3b"));
        assert!(!model_ok("a b"));
        assert!(!model_ok(""));
        assert!(!model_ok("x;rm"));
    }

    #[test]
    fn weather_address() {
        let u = weather_url(39.7392, -104.9903, true);
        assert!(u.starts_with("https://api.open-meteo.com/v1/forecast?latitude=39.739&longitude=-104.990"));
        assert!(u.ends_with("&temperature_unit=fahrenheit"));
        assert!(!weather_url(1.0, 2.0, false).contains("fahrenheit"));
    }

    #[test]
    fn place_results() {
        let v = json!({ "results": [{ "name": "Denver", "admin1": "Colorado", "country": "United States", "latitude": 39.74, "longitude": -104.99 }, { "name": "X" }] });
        assert_eq!(places(&v), vec![Place { name: "Denver, Colorado, United States".into(), lat: 39.74, lon: -104.99 }]);
        assert!(places(&json!({})).is_empty());
    }
}
