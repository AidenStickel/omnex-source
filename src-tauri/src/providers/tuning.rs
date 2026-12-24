//! Local AI speed and resource control (4.7.0). One global setting applied to
//! Ollama and LM Studio requests: Speed (how long/deep answers are) and
//! Computer use (how many CPU threads and how long the model stays loaded).

use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::storage::Db;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTuning {
    /// "fast" | "balanced" | "quality"
    pub speed: String,
    /// "light" | "normal" | "max"
    pub usage: String,
}

impl Default for LocalTuning {
    fn default() -> Self {
        Self { speed: "balanced".into(), usage: "normal".into() }
    }
}

static TUNING: RwLock<Option<LocalTuning>> = RwLock::new(None);

pub fn current() -> LocalTuning {
    TUNING.read().ok().and_then(|g| g.clone()).unwrap_or_default()
}

pub fn load(db: &Db) {
    let get = |k: &str, d: &str| db.setting_get(k).ok().flatten().unwrap_or_else(|| d.to_string());
    set(LocalTuning { speed: get("local.speed", "balanced"), usage: get("local.usage", "normal") });
}

fn set(t: LocalTuning) {
    if let Ok(mut g) = TUNING.write() {
        *g = Some(t);
    }
}

fn cores() -> u64 {
    std::thread::available_parallelism().map(|n| n.get() as u64).unwrap_or(4)
}

/// (context window, max answer tokens, temperature) for a speed preset.
pub fn speed_params(speed: &str) -> (u64, u64, f64) {
    match speed {
        "fast" => (2048, 512, 0.7),
        "quality" => (8192, 2048, 0.6),
        _ => (4096, 1024, 0.7),
    }
}

/// (CPU threads, keep model loaded for) for a computer-use level.
pub fn usage_params(usage: &str) -> (u64, &'static str) {
    let n = cores();
    match usage {
        "light" => ((n / 4).max(1), "1m"),
        "max" => (n, "30m"),
        _ => ((n / 2).max(1), "5m"),
    }
}

/// Ollama: `options` + `keep_alive`. An explicit `max_tokens` from the caller wins.
pub fn apply_ollama(body: &mut Value, max_tokens: u32) {
    let t = current();
    let (ctx, predict, temp) = speed_params(&t.speed);
    let (threads, keep) = usage_params(&t.usage);
    let predict = if max_tokens > 0 { max_tokens as u64 } else { predict };
    body["options"] = json!({ "num_ctx": ctx, "num_predict": predict, "temperature": temp, "num_thread": threads });
    body["keep_alive"] = json!(keep);
}

/// 5.13: longest answer for OpenAI-compatible local servers, thinking included. The Ollama numbers above
/// (512 to 2,048) cut a thinking model off before it reached its answer.
pub fn openai_local_answer(speed: &str) -> u64 {
    match speed {
        "fast" => 4_096,
        "quality" => 16_384,
        _ => 8_192,
    }
}

/// OpenAI-compatible local servers (LM Studio, llama.cpp, Strata, Jan, GPT4All, others): answer length.
/// 5.13: no temperature is sent, so the server keeps the settings made for its model.
pub fn apply_openai_local(body: &mut Value, max_tokens: u32) {
    body["max_tokens"] = json!(if max_tokens > 0 { max_tokens as u64 } else { openai_local_answer(&current().speed) });
}

#[tauri::command]
pub fn local_tuning_get() -> LocalTuning {
    current()
}

#[tauri::command]
pub fn local_tuning_set(db: tauri::State<'_, Db>, speed: String, usage: String) -> crate::error::AppResult<LocalTuning> {
    if !["fast", "balanced", "quality"].contains(&speed.as_str()) || !["light", "normal", "max"].contains(&usage.as_str()) {
        return Err(crate::error::AppError::Invalid("Unknown speed or usage level.".into()));
    }
    db.setting_set("local.speed", &speed)?;
    db.setting_set("local.usage", &usage)?;
    let t = LocalTuning { speed, usage };
    set(t.clone());
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_shape_requests() {
        set(LocalTuning { speed: "fast".into(), usage: "light".into() });
        let mut b = json!({});
        apply_ollama(&mut b, 0);
        assert_eq!(b["options"]["num_ctx"], 2048);
        assert_eq!(b["options"]["num_predict"], 512);
        assert_eq!(b["keep_alive"], "1m");
        assert!(b["options"]["num_thread"].as_u64().unwrap() >= 1);
        let mut c = json!({});
        apply_ollama(&mut c, 99);
        assert_eq!(c["options"]["num_predict"], 99, "explicit max_tokens wins");
        let mut o = json!({});
        apply_openai_local(&mut o, 0);
        assert_eq!(o["max_tokens"], 4_096, "room for thinking and the answer");
        assert!(o.get("temperature").is_none(), "the server's own sampling is kept");
        set(LocalTuning::default());
    }
}
