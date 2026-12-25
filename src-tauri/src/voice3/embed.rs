//! Voice meaning ladder: phrase embeddings from the embedding model in LM Studio on this PC
//! (`text-embedding-nomic-embed-text-v1.5` through its OpenAI-style `/v1/embeddings`). Local only, batches of
//! 64. A phrase or two gets 3 s (the ladder waits 1.5 s anyway); bulk work (practice, building the index) gets
//! 30 s per batch, because a busy PC made 494 phrases fail as "not running" (2026-12-25). When LM Studio or the
//! model isn't there the caller gets one plain error and the ladder skips meaning-match quietly.

use std::time::Duration;

use crate::error::{AppError, AppResult};

pub const EMBED_URL: &str = "http://127.0.0.1:1234/v1/embeddings";
pub const EMBED_MODEL: &str = "text-embedding-nomic-embed-text-v1.5";
pub const BATCH: usize = 64;
pub const NOT_RUNNING: &str = "The meaning model isn't running";
pub const TOO_SLOW: &str = "The meaning model is busy right now";

/// How long one batch may take: short for a live phrase, long for bulk work.
pub fn batch_timeout(total_texts: usize) -> Duration {
    Duration::from_secs(if total_texts <= 4 { 3 } else { 30 })
}
/// Most phrases in one call, and the longest phrase (characters) sent.
pub const MAX_TEXTS: usize = 5000;
pub const MAX_CHARS: usize = 300;

/// The request body for one batch.
pub fn body(texts: &[String]) -> serde_json::Value {
    serde_json::json!({ "model": EMBED_MODEL, "input": texts.iter().map(|t| t.chars().take(MAX_CHARS).collect::<String>()).collect::<Vec<_>>() })
}

/// The vectors from an `/v1/embeddings` answer, in input order (`index` decides when given).
pub fn parse(v: &serde_json::Value, want: usize) -> Result<Vec<Vec<f32>>, String> {
    let data = v["data"].as_array().ok_or_else(|| NOT_RUNNING.to_string())?;
    let mut out: Vec<Option<Vec<f32>>> = vec![None; want];
    for (i, d) in data.iter().enumerate() {
        let at = d["index"].as_u64().map(|x| x as usize).unwrap_or(i);
        let vec: Vec<f32> = d["embedding"].as_array().ok_or("A vector is missing.")?.iter().map(|x| x.as_f64().unwrap_or(0.0) as f32).collect();
        if at < want && !vec.is_empty() {
            out[at] = Some(vec);
        }
    }
    out.into_iter().map(|v| v.ok_or_else(|| "The meaning model skipped a phrase.".to_string())).collect()
}

/// Embeds `texts` at `url` in batches.
pub async fn embed_at(url: &str, texts: &[String]) -> Result<Vec<Vec<f32>>, String> {
    if texts.len() > MAX_TEXTS {
        return Err("Too many phrases at once.".into());
    }
    let client = reqwest::Client::builder().no_proxy().timeout(batch_timeout(texts.len())).build().map_err(|e| e.to_string())?;
    let mut all = Vec::with_capacity(texts.len());
    for chunk in texts.chunks(BATCH) {
        let r = client.post(url).json(&body(chunk)).send().await.map_err(|e| if e.is_timeout() { TOO_SLOW.to_string() } else { NOT_RUNNING.to_string() })?;
        if !r.status().is_success() {
            return Err(NOT_RUNNING.into());
        }
        let v: serde_json::Value = r.json().await.map_err(|_| NOT_RUNNING.to_string())?;
        all.extend(parse(&v, chunk.len())?);
    }
    Ok(all)
}

/// Phrase vectors for the meaning ladder.
#[tauri::command]
pub async fn voice3_embed(texts: Vec<String>) -> AppResult<Vec<Vec<f32>>> {
    embed_at(EMBED_URL, &texts).await.map_err(AppError::Invalid)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_names_the_model_and_trims_long_phrases() {
        let b = body(&["hi".into(), "x".repeat(1000)]);
        assert_eq!(b["model"], EMBED_MODEL);
        assert_eq!(b["input"][0], "hi");
        assert_eq!(b["input"][1].as_str().unwrap().len(), MAX_CHARS);
    }

    #[test]
    fn parse_keeps_input_order() {
        let v = serde_json::json!({ "data": [{ "index": 1, "embedding": [0.5, 1.0] }, { "index": 0, "embedding": [1.0, 0.0] }] });
        assert_eq!(parse(&v, 2).unwrap(), vec![vec![1.0, 0.0], vec![0.5, 1.0]]);
        assert!(parse(&serde_json::json!({ "data": [{ "index": 0, "embedding": [1.0] }] }), 2).is_err());
        assert_eq!(parse(&serde_json::json!({ "error": "no model" }), 1).unwrap_err(), NOT_RUNNING);
    }

    #[test]
    fn bulk_work_gets_more_time_than_a_live_phrase() {
        assert_eq!(batch_timeout(1), Duration::from_secs(3));
        assert_eq!(batch_timeout(494), Duration::from_secs(30));
    }

    #[tokio::test]
    async fn nothing_listening_is_one_plain_error() {
        let e = embed_at("http://127.0.0.1:9/v1/embeddings", &["play".into()]).await.unwrap_err();
        assert_eq!(e, NOT_RUNNING);
        assert!(embed_at("http://127.0.0.1:9/v1/embeddings", &vec![String::new(); MAX_TEXTS + 1]).await.is_err());
        assert_eq!(embed_at("http://127.0.0.1:9/v1/embeddings", &[]).await.unwrap(), Vec::<Vec<f32>>::new());
    }
}
