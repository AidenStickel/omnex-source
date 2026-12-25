//! ComfyUI images and the "one job on the card" switch.
//!
//! ComfyUI runs workflows, not single prompts. You export a workflow once (Workflow > Export (API)) and
//! Omnex fills in the placeholders: `{{prompt}}`, `{{width}}`, `{{height}}` and `{{seed}}`.
//!
//! A chat model and an image model rarely fit on one card together. `with_free_card` asks a Strata-style
//! engine to unload, runs the picture, frees ComfyUI's memory, then loads the chat model again. The chat
//! model comes back even when the picture fails. Engines without `/v1/unload` are left alone.

use std::time::Duration;

use base64::Engine;
use serde_json::{Value, json};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const URL_SETTING: &str = "images.comfyUrl";
pub const WORKFLOW_SETTING: &str = "images.comfyWorkflow";
pub const SWAP_SETTING: &str = "images.freeCard";
const DEFAULT_URL: &str = "http://127.0.0.1:8188";
const POLL: Duration = Duration::from_millis(500);
const MAX_IMAGE_BYTES: usize = 64 * 1024 * 1024;

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// ComfyUI has no sign-in, so it must stay on this computer.
pub fn url(db: &Db) -> AppResult<String> {
    let u = db.setting_get(URL_SETTING)?.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_URL.into());
    if !crate::providers::is_loopback(&u) {
        return Err(err("ComfyUI must be on this computer (localhost). It has no sign-in of its own."));
    }
    Ok(u.trim_end_matches('/').to_string())
}

/// Checks a pasted workflow: API format, with a place for the prompt.
pub fn parse_workflow(text: &str) -> AppResult<Value> {
    let v: Value = serde_json::from_str(text).map_err(|_| err("That isn't a ComfyUI workflow file (JSON)."))?;
    let nodes = v.as_object().filter(|o| !o.is_empty()).ok_or_else(|| err("The workflow is empty."))?;
    if v.get("nodes").is_some() || !nodes.values().all(|n| n.get("class_type").is_some_and(Value::is_string)) {
        return Err(err("Export the workflow in API format: in ComfyUI choose Workflow > Export (API)."));
    }
    if !text.contains("{{prompt}}") {
        return Err(err("Put {{prompt}} in the workflow's prompt box before you export it."));
    }
    Ok(v)
}

/// Fills the placeholders. Values go in as JSON values, so quotes in a prompt can't break the workflow.
pub fn fill(v: &Value, prompt: &str, w: u32, h: u32, seed: u64) -> Value {
    match v {
        Value::String(s) => match s.trim() {
            "{{width}}" => json!(w),
            "{{height}}" => json!(h),
            "{{seed}}" => json!(seed),
            _ => json!(s.replace("{{prompt}}", prompt)),
        },
        Value::Array(a) => Value::Array(a.iter().map(|x| fill(x, prompt, w, h, seed)).collect()),
        Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), fill(x, prompt, w, h, seed))).collect()),
        other => other.clone(),
    }
}

/// The first picture in a finished job: (filename, subfolder, type).
pub fn first_image(job: &Value) -> Option<(String, String, String)> {
    let s = |i: &Value, k: &str| i.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    job.get("outputs")?.as_object()?.values().find_map(|o| {
        let i = o.get("images")?.as_array()?.iter().find(|i| i.get("type").and_then(Value::as_str) != Some("temp"))?;
        Some((s(i, "filename"), s(i, "subfolder"), s(i, "type")))
    })
}

async fn post(url: String, body: Value, key: Option<&str>) -> Result<reqwest::Response, reqwest::Error> {
    let mut r = crate::providers::http().post(url).json(&body).timeout(Duration::from_secs(120));
    if let Some(k) = key {
        r = r.bearer_auth(k);
    }
    r.send().await
}

/// Runs a filled workflow and returns the picture's bytes.
pub async fn generate(base: &str, workflow: &Value, limit: Duration) -> AppResult<Vec<u8>> {
    let r = post(format!("{base}/prompt"), json!({ "prompt": workflow }), None)
        .await
        .map_err(|_| err(format!("ComfyUI didn't answer at {base}. Open ComfyUI and try again.")))?;
    let status = r.status();
    let v: Value = r.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let why = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("the workflow was refused");
        return Err(err(format!("ComfyUI: {why}")));
    }
    let id = v.get("prompt_id").and_then(Value::as_str).ok_or_else(|| err("ComfyUI returned no job number."))?.to_string();
    let end = tokio::time::Instant::now() + limit;
    while tokio::time::Instant::now() < end {
        let h: Value = match crate::providers::http().get(format!("{base}/history/{id}")).timeout(Duration::from_secs(15)).send().await {
            Ok(r) => r.json().await.unwrap_or(Value::Null),
            Err(_) => return Err(err("ComfyUI closed while making the picture.")),
        };
        if let Some(job) = h.get(&id) {
            if job.pointer("/status/status_str").and_then(Value::as_str) == Some("error") {
                return Err(err("ComfyUI couldn't finish this picture. Open ComfyUI to see which step failed."));
            }
            let (file, sub, kind) = first_image(job).ok_or_else(|| err("The workflow finished without a picture. Add a Save Image step."))?;
            let r = crate::providers::http()
                .get(format!("{base}/view"))
                .query(&[("filename", &file), ("subfolder", &sub), ("type", &kind)])
                .timeout(Duration::from_secs(60))
                .send()
                .await
                .map_err(|e| err(e.to_string()))?;
            if !r.status().is_success() {
                return Err(err("ComfyUI made the picture but couldn't send it."));
            }
            let b = r.bytes().await.map_err(|e| err(e.to_string()))?;
            if b.len() > MAX_IMAGE_BYTES {
                return Err(err("The picture is too large."));
            }
            return Ok(b.to_vec());
        }
        tokio::time::sleep(POLL).await;
    }
    // Stop the job, so it doesn't keep the card busy after Omnex gives up.
    let _ = post(format!("{base}/interrupt"), json!({}), None).await;
    Err(err("The picture took too long, so Omnex stopped it."))
}

/// Unloads the chat model (when the engine supports it), runs `job`, then loads the model again.
pub async fn with_free_card<T>(engine: Option<&str>, key: Option<&str>, comfy: &str, job: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    let mut unloaded = false;
    if let Some(e) = engine {
        match post(format!("{e}/v1/unload"), json!({}), key).await {
            Ok(r) if r.status().is_success() => unloaded = true,
            Ok(r) if r.status().as_u16() == 409 => return Err(err("The chat model is still answering. Try the picture again when it finishes.")),
            _ => {} // no such feature, or the engine is off: carry on without swapping
        }
    }
    let out = job.await;
    if unloaded && let Some(e) = engine {
        let _ = post(format!("{comfy}/free"), json!({ "unload_models": true, "free_memory": true }), None).await;
        let _ = post(format!("{e}/v1/load"), json!({}), key).await;
    }
    out
}

/// The home AI that shares the card with ComfyUI: the llama.cpp / Strata connection, when it is on
/// this computer. Returns its address without `/v1`, and its key.
pub fn text_engine(db: &Db) -> Option<(String, Option<String>)> {
    let d = crate::providers::def("llamacpp")?;
    let e = crate::gateway::endpoint(db, d);
    if !crate::providers::is_loopback(&e) {
        return None;
    }
    let key = crate::gateway::key_for(db, d).ok().flatten();
    Some((e.trim_end_matches('/').trim_end_matches("/v1").to_string(), key))
}

/// N176: what ComfyUI is doing right now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Activity {
    /// Nothing answers (ComfyUI is closed).
    Off,
    Idle,
    /// A picture is being made or waits in the queue.
    Busy,
}

/// N176: reads ComfyUI's queue. A job running or waiting counts as busy.
pub async fn activity(client: &reqwest::Client, base: &str, limit: Duration) -> Activity {
    let Ok(r) = client.get(format!("{base}/queue")).timeout(limit).send().await else { return Activity::Off };
    if !r.status().is_success() {
        return Activity::Off;
    }
    let v: Value = r.json().await.unwrap_or(Value::Null);
    let busy = ["queue_running", "queue_pending"].iter().any(|k| v.get(*k).and_then(Value::as_array).is_some_and(|a| !a.is_empty()));
    if busy { Activity::Busy } else { Activity::Idle }
}

/// N176: asks ComfyUI to unload its models and give the memory back.
pub async fn free(client: &reqwest::Client, base: &str, limit: Duration) -> AppResult<()> {
    let r = client
        .post(format!("{base}/free"))
        .json(&json!({ "unload_models": true, "free_memory": true }))
        .timeout(limit)
        .send()
        .await
        .map_err(|_| err("ComfyUI didn't answer."))?;
    if r.status().is_success() { Ok(()) } else { Err(err(format!("ComfyUI refused to free its memory ({}).", r.status().as_u16()))) }
}

/// Makes one picture with the saved workflow; returns it as base64.
pub async fn picture(db: &Db, prompt: &str, w: u32, h: u32) -> AppResult<String> {
    let base = url(db)?;
    let text = db.setting_get(WORKFLOW_SETTING)?.filter(|s| !s.trim().is_empty()).ok_or_else(|| err("Add a ComfyUI workflow first (Images > ComfyUI > Workflow)."))?;
    let seed = (uuid::Uuid::new_v4().as_u128() & 0xFFFF_FFFF_FFFF) as u64;
    let wf = fill(&parse_workflow(&text)?, prompt, w, h, seed);
    let swap = db.setting_get(SWAP_SETTING)?.as_deref() != Some("0");
    let engine = text_engine(db).filter(|_| swap);
    let (root, key) = engine.map_or((None, None), |(r, k)| (Some(r), k));
    let bytes = with_free_card(root.as_deref(), key.as_deref(), &base, generate(&base, &wf, Duration::from_secs(900))).await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Saves the workflow after checking it. An empty text removes it.
#[tauri::command]
pub fn comfy_workflow_set(db: tauri::State<'_, Db>, workflow: String) -> AppResult<()> {
    if !workflow.trim().is_empty() {
        parse_workflow(&workflow)?;
    }
    db.setting_set(WORKFLOW_SETTING, workflow.trim())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, extract::State, http::StatusCode, routing::{get, post}};
    use std::sync::{Arc, Mutex};

    const WF: &str = r#"{"1":{"class_type":"Text","inputs":{"text":"{{prompt}}, photo"}},"2":{"class_type":"Size","inputs":{"width":"{{width}}","height":"{{height}}","seed":"{{seed}}","link":["1",0]}}}"#;

    #[test]
    fn only_api_workflows_with_a_prompt_are_accepted() {
        assert!(parse_workflow(WF).is_ok());
        assert!(parse_workflow(r#"{"nodes":[],"links":[]}"#).unwrap_err().to_string().contains("API format"));
        assert!(parse_workflow(r#"{"1":{"class_type":"Text","inputs":{}}}"#).unwrap_err().to_string().contains("{{prompt}}"));
        assert!(parse_workflow("[]").is_err());
        assert!(parse_workflow("nope").is_err());
    }

    #[test]
    fn placeholders_become_typed_values_and_quotes_are_safe() {
        let f = fill(&parse_workflow(WF).unwrap(), r#"a "red" fox {{seed}}"#, 832, 1216, 7);
        assert_eq!(f["1"]["inputs"]["text"], r#"a "red" fox {{seed}}, photo"#);
        assert_eq!((f["2"]["inputs"]["width"].clone(), f["2"]["inputs"]["seed"].clone()), (json!(832), json!(7)));
        assert_eq!(f["2"]["inputs"]["link"], json!(["1", 0]));
    }

    #[test]
    fn previews_are_skipped() {
        let j = json!({"outputs":{"3":{"images":[{"filename":"p.png","subfolder":"","type":"temp"}]},"9":{"images":[{"filename":"x.png","subfolder":"a","type":"output"}]}}});
        assert_eq!(first_image(&j), Some(("x.png".into(), "a".into(), "output".into())));
        assert_eq!(first_image(&json!({"outputs":{}})), None);
    }

    #[derive(Clone)]
    struct Fake { log: Arc<Mutex<Vec<String>>>, fail: bool, busy: bool }

    async fn serve(fail: bool, busy: bool) -> (String, Arc<Mutex<Vec<String>>>) {
        let log = Arc::new(Mutex::new(Vec::new()));
        let st = Fake { log: log.clone(), fail, busy };
        async fn note(State(s): State<Fake>, uri: axum::http::Uri) -> (StatusCode, Json<Value>) {
            let p = uri.path().to_string();
            let code = if s.busy && p == "/v1/unload" { StatusCode::CONFLICT } else { StatusCode::OK };
            s.log.lock().unwrap().push(p.clone());
            (code, Json(if p == "/prompt" { json!({"prompt_id":"j1"}) } else { json!({}) }))
        }
        async fn history(State(s): State<Fake>) -> Json<Value> {
            Json(json!({"j1":{"status":{"status_str": if s.fail { "error" } else { "success" }},"outputs":{"9":{"images":[{"filename":"x.png","subfolder":"","type":"output"}]}}}}))
        }
        let app = Router::new()
            .route("/prompt", post(note)).route("/free", post(note)).route("/interrupt", post(note))
            .route("/v1/unload", post(note)).route("/v1/load", post(note))
            .route("/history/{id}", get(history)).route("/view", get(|| async { "PNGDATA" }))
            .with_state(st);
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        (base, log)
    }

    #[tokio::test(flavor = "current_thread")]
    async fn the_card_is_freed_then_given_back() {
        let (b, log) = serve(false, false).await;
        let wf = json!({"1":{"class_type":"X"}});
        let out = with_free_card(Some(&b), None, &b, generate(&b, &wf, Duration::from_secs(5))).await.unwrap();
        assert_eq!(out, b"PNGDATA");
        assert_eq!(*log.lock().unwrap(), ["/v1/unload", "/prompt", "/free", "/v1/load"]);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn the_chat_model_returns_after_a_failed_picture() {
        let (b, log) = serve(true, false).await;
        let r = with_free_card(Some(&b), None, &b, generate(&b, &json!({}), Duration::from_secs(5))).await;
        assert!(r.unwrap_err().to_string().contains("couldn't finish"));
        assert_eq!(log.lock().unwrap().last().unwrap(), "/v1/load");
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_busy_chat_model_is_never_interrupted() {
        let (b, log) = serve(false, true).await;
        let r = with_free_card(Some(&b), None, &b, generate(&b, &json!({}), Duration::from_secs(5))).await;
        assert!(r.unwrap_err().to_string().contains("still answering"));
        assert_eq!(*log.lock().unwrap(), ["/v1/unload"]);
    }

    #[test]
    fn comfyui_must_be_on_this_computer() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(url(&db).unwrap(), DEFAULT_URL);
        db.setting_set(URL_SETTING, "http://192.168.1.9:8188").unwrap();
        assert!(url(&db).is_err());
    }
}
