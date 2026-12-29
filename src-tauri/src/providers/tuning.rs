//! Local AI speed and resource control (4.7.0). One global setting applied to
//! Ollama and LM Studio requests: Speed (how long/deep answers are) and
//! Computer use (how many CPU threads and how long the model stays loaded).
//! N179: Ollama's context (num_ctx) can be set to 8K, 16K, 32K or 64K, up to each model's own limit.

use std::sync::RwLock;
use std::sync::atomic::{AtomicU64, Ordering};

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
    set_ollama_ctx(get("local.ollamaCtx", "0").parse().unwrap_or(0));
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

// ---------- N179: Ollama context ----------

/// Context sizes offered for Ollama models, up to the model's own limit.
pub const OLLAMA_CTX_CHOICES: [u64; 4] = [8_192, 16_384, 32_768, 65_536];

/// The chosen Ollama context; 0 = follow the Speed preset.
static OLLAMA_CTX: AtomicU64 = AtomicU64::new(0);

pub fn ollama_ctx_chosen() -> u64 {
    OLLAMA_CTX.load(Ordering::Relaxed)
}

fn set_ollama_ctx(n: u64) {
    OLLAMA_CTX.store(if OLLAMA_CTX_CHOICES.contains(&n) { n } else { 0 }, Ordering::Relaxed);
}

/// The sizes to offer for a model: every choice up to its limit. A model without a stated limit
/// gets all of them; a model smaller than 8K gets only its own limit.
pub fn ollama_choices(limit: Option<u64>) -> Vec<u64> {
    match limit.filter(|l| *l > 0) {
        None => OLLAMA_CTX_CHOICES.to_vec(),
        Some(l) => {
            let v: Vec<u64> = OLLAMA_CTX_CHOICES.iter().copied().filter(|c| *c <= l).collect();
            if v.is_empty() { vec![l] } else { v }
        }
    }
}

/// The num_ctx sent: the chosen size (or the Speed preset's), never above the model's own limit.
pub fn ollama_num_ctx(speed: &str, chosen: u64, limit: Option<u64>) -> u64 {
    let want = if chosen > 0 { chosen } else { speed_params(speed).0 };
    limit.filter(|l| *l > 0).map_or(want, |l| want.min(l))
}

/// The num_ctx a request to this model gets now (limit from the last /api/show).
pub fn ollama_ctx_for(model: &str) -> u64 {
    ollama_num_ctx(&current().speed, ollama_ctx_chosen(), super::ollama::cached_limit(model))
}

/// The memory shape of a model, from Ollama's /api/show.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelShape {
    pub layers: u64,
    pub kv_heads: u64,
    pub key_dim: u64,
    pub value_dim: u64,
}

const MB: f64 = 1_048_576.0;

/// Bytes of context memory (KV cache, 16-bit) per token. Without a shape: 128 KB, a typical 8B model.
pub fn kv_bytes_per_token(shape: Option<&ModelShape>) -> f64 {
    match shape {
        Some(s) if s.layers > 0 && s.kv_heads > 0 && s.key_dim + s.value_dim > 0 => (s.layers * s.kv_heads * (s.key_dim + s.value_dim) * 2) as f64,
        _ => 131_072.0,
    }
}

/// Estimated graphics memory in MB for a model at a context size: weights plus 10%, the context
/// memory, and 256 MB of working space. A rough guide, not a promise.
pub fn estimate_mb(weights_bytes: u64, per_token: f64, ctx: u64) -> f64 {
    (weights_bytes as f64 * 1.1 + per_token * ctx as f64) / MB + 256.0
}

/// Ollama: `options` + `keep_alive`. An explicit `max_tokens` from the caller wins.
/// N179: num_ctx is the chosen context, at most `limit` (the model's own, from /api/show).
pub fn apply_ollama(body: &mut Value, max_tokens: u32, limit: Option<u64>) {
    let t = current();
    let (_, predict, temp) = speed_params(&t.speed);
    let ctx = ollama_num_ctx(&t.speed, ollama_ctx_chosen(), limit);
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CtxChoice {
    pub ctx: u64,
    /// Estimated graphics memory at this size, MB.
    pub mb: f64,
    /// false when the estimate passes the free graphics memory; None when that is unknown.
    pub fits: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaCtxInfo {
    /// The model's own limit; None when it doesn't state one.
    pub limit: Option<u64>,
    /// The saved choice; 0 = from Speed.
    pub chosen: u64,
    /// What this model gets now.
    pub using: u64,
    pub choices: Vec<CtxChoice>,
    pub free_mb: Option<f64>,
    pub gpu: Option<String>,
    /// Why the limit couldn't be read.
    pub note: Option<String>,
}

/// Graphics memory this model may use: free memory, plus what the model already holds if loaded.
pub fn room_mb(free_mb: Option<f64>, loaded_bytes: Option<u64>) -> Option<f64> {
    free_mb.map(|f| f + loaded_bytes.unwrap_or(0) as f64 / MB)
}

pub fn build_info(limit: Option<u64>, shape: Option<&ModelShape>, weights_bytes: u64, room: Option<f64>, speed: &str, chosen: u64) -> Vec<CtxChoice> {
    let per = kv_bytes_per_token(shape);
    let mut sizes = ollama_choices(limit);
    let using = ollama_num_ctx(speed, chosen, limit);
    if !sizes.contains(&using) {
        sizes.push(using);
        sizes.sort_unstable();
    }
    sizes
        .into_iter()
        .map(|ctx| {
            let mb = estimate_mb(weights_bytes, per, ctx);
            CtxChoice { ctx, mb, fits: room.map(|r| mb <= r) }
        })
        .collect()
}

/// N179: the model's limit, the sizes to offer and their memory estimates against free graphics memory.
#[tauri::command]
pub async fn ollama_ctx_info(db: tauri::State<'_, Db>, model: String, weights_bytes: u64, loaded_bytes: Option<u64>) -> crate::error::AppResult<OllamaCtxInfo> {
    let ep = crate::local_center::base(&db, "ollama")?;
    let (show, note) = match super::ollama::show(&ep, &model).await {
        Ok(s) => (s, None),
        Err(e) => (super::ollama::ShowInfo::default(), Some(format!("Couldn't read this model's limit: {}", e.message()))),
    };
    let gpu = tauri::async_runtime::spawn_blocking(crate::gpu::read).await.ok().and_then(|r| r.main().cloned());
    let free = gpu.as_ref().and_then(|g| g.total_mb.zip(g.used_mb).map(|(t, u)| (t - u).max(0.0)));
    let speed = current().speed;
    let chosen = ollama_ctx_chosen();
    let choices = build_info(show.limit, show.shape.as_ref(), weights_bytes, room_mb(free, loaded_bytes), &speed, chosen);
    Ok(OllamaCtxInfo { limit: show.limit, chosen, using: ollama_num_ctx(&speed, chosen, show.limit), choices, free_mb: free, gpu: gpu.map(|g| g.name), note })
}

/// N179: saves the Ollama context (0 = from Speed). Applies to every Ollama model, up to its own limit.
#[tauri::command]
pub fn ollama_ctx_set(db: tauri::State<'_, Db>, ctx: u64) -> crate::error::AppResult<u64> {
    if ctx != 0 && !OLLAMA_CTX_CHOICES.contains(&ctx) {
        return Err(crate::error::AppError::Invalid("Choose 8K, 16K, 32K or 64K.".into()));
    }
    db.setting_set("local.ollamaCtx", &ctx.to_string())?;
    set_ollama_ctx(ctx);
    Ok(ctx)
}

#[cfg(test)]
pub(crate) fn ollama_ctx_set_for_test(n: u64) {
    set_ollama_ctx(n);
}

/// Tests that change the global settings above take this lock.
#[cfg(test)]
pub(crate) static TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_shape_requests() {
        let _g = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set(LocalTuning { speed: "fast".into(), usage: "light".into() });
        let mut b = json!({});
        apply_ollama(&mut b, 0, None);
        assert_eq!(b["options"]["num_ctx"], 2048);
        assert_eq!(b["options"]["num_predict"], 512);
        assert_eq!(b["keep_alive"], "1m");
        assert!(b["options"]["num_thread"].as_u64().unwrap() >= 1);
        let mut c = json!({});
        apply_ollama(&mut c, 99, None);
        assert_eq!(c["options"]["num_predict"], 99, "explicit max_tokens wins");
        let mut o = json!({});
        apply_openai_local(&mut o, 0);
        assert_eq!(o["max_tokens"], 4_096, "room for thinking and the answer");
        assert!(o.get("temperature").is_none(), "the server's own sampling is kept");
        set(LocalTuning::default());
    }

    #[test]
    fn model_without_a_stated_limit() {
        assert_eq!(ollama_choices(None), vec![8_192, 16_384, 32_768, 65_536]);
        assert_eq!(ollama_num_ctx("balanced", 32_768, None), 32_768, "the choice is sent as is");
        assert_eq!(ollama_num_ctx("fast", 0, None), 2_048, "no choice: the Speed preset");
    }

    #[test]
    fn limit_smaller_than_the_setting() {
        assert_eq!(ollama_num_ctx("balanced", 65_536, Some(40_960)), 40_960);
        assert_eq!(ollama_choices(Some(40_960)), vec![8_192, 16_384, 32_768]);
        assert_eq!(ollama_choices(Some(131_072)).len(), 4);
        assert_eq!(ollama_choices(Some(4_096)), vec![4_096], "a small model offers its own size");
        assert_eq!(ollama_num_ctx("quality", 0, Some(2_000)), 2_000);
    }

    #[test]
    fn memory_estimate_warns_before_free_memory_runs_out() {
        // Llama 3.1 8B: 32 layers, 8 KV heads, 128 + 128 dims -> 128 KB per token.
        let shape = ModelShape { layers: 32, kv_heads: 8, key_dim: 128, value_dim: 128 };
        assert_eq!(kv_bytes_per_token(Some(&shape)), 131_072.0);
        assert_eq!(kv_bytes_per_token(None), 131_072.0);
        let weights = 4_920_000_000; // about 4.6 GB on disk
        let room = room_mb(Some(8_000.0), None);
        let c = build_info(Some(131_072), Some(&shape), weights, room, "balanced", 0);
        let sizes: Vec<u64> = c.iter().map(|x| x.ctx).collect();
        assert_eq!(sizes, vec![4_096, 8_192, 16_384, 32_768, 65_536], "the size in use is listed too");
        let fits: Vec<Option<bool>> = c.iter().map(|x| x.fits).collect();
        assert_eq!(fits, vec![Some(true), Some(true), Some(true), Some(false), Some(false)]);
        assert!(c[4].mb > c[3].mb && c[3].mb - c[2].mb > 2_000.0, "16K more tokens = 2 GB more");
        // A loaded model's own memory counts as room.
        assert_eq!(room_mb(Some(1_000.0), Some(2 * 1_048_576 * 1_024)), Some(3_048.0));
        // Unknown free memory: no warning either way.
        assert!(build_info(None, None, weights, None, "fast", 0).iter().all(|x| x.fits.is_none()));
    }

    #[test]
    fn chosen_context_goes_into_num_ctx() {
        let _g = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_ollama_ctx(16_384);
        let mut b = json!({});
        apply_ollama(&mut b, 0, Some(131_072));
        assert_eq!(b["options"]["num_ctx"], 16_384);
        apply_ollama(&mut b, 0, Some(8_192));
        assert_eq!(b["options"]["num_ctx"], 8_192, "never above the model's limit");
        set_ollama_ctx(12_345);
        assert_eq!(ollama_ctx_chosen(), 0, "only the offered sizes are kept");
    }
}
