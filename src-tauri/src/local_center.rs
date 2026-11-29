//! Local model management. Management endpoints must be loopback; no redirects.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, State};
fn err(s: &str) -> AppError {
    AppError::Invalid(s.into())
}
pub(crate) fn base(db: &Db, provider: &str) -> AppResult<String> {
    if !["ollama", "lmstudio"].contains(&provider) {
        return Err(err("Choose Ollama or LM Studio."));
    }
    let def = crate::providers::def(provider).unwrap();
    let endpoint = crate::gateway::endpoint(db, def);
    let url = reqwest::Url::parse(&endpoint).map_err(|_| err("Invalid local endpoint."))?;
    if !crate::providers::is_loopback(&endpoint)
        || !["http", "https"].contains(&url.scheme())
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(err(
            "Local AI management requires a localhost endpoint without embedded credentials. Set it in Connections.",
        ));
    }
    Ok(endpoint.trim_end_matches('/').trim_end_matches("/v1").to_string())
}
fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| err("Could not create local runtime connection."))
}
fn request(provider: &str, method: reqwest::Method, target: &str) -> AppResult<reqwest::RequestBuilder> {
    let mut r = client()?.request(method, target);
    if provider == "lmstudio"
        && let Ok(secret) = crate::security::misc_entry("integration:lmstudio")?.get_password()
    {
        r = r.bearer_auth(secret);
    }
    Ok(r)
}
async fn send(provider: &str, endpoint: &str, path: &str, body: Option<Value>) -> AppResult<Value> {
    let mut r = request(
        provider,
        if body.is_some() {
            reqwest::Method::POST
        } else {
            reqwest::Method::GET
        },
        &format!("{endpoint}{path}"),
    )?
    .timeout(Duration::from_secs(180));
    if let Some(body) = body {
        r = r.json(&body);
    }
    let res = r
        .send()
        .await
        .map_err(|_| err("Local runtime could not be reached or timed out. Start its server and check Connections."))?;
    if !res.status().is_success() {
        return Err(err(match res.status().as_u16() {
            401 | 403 => "Runtime authentication failed. Save its API token in Local AI Center.",
            404 => {
                "This model or management API is unavailable. Check the model name and update your runtime (LM Studio requires native API v1)."
            }
            _ => "The runtime rejected this operation. Check its logs and available memory.",
        }));
    }
    crate::github::bounded_json(res, 4 * 1024 * 1024).await
}
#[tauri::command]
pub fn local_runtime_token(secret: String) -> AppResult<()> {
    let entry = crate::security::misc_entry("integration:lmstudio")?;
    if secret.is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(err("Could not clear runtime token.")),
        }
    } else if secret.len() > 4096 || secret.chars().any(char::is_whitespace) {
        Err(err("Invalid runtime token."))
    } else {
        entry.set_password(&secret).map_err(|_| err("Could not save runtime token."))
    }
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    id: String,
    label: String,
    bytes: u64,
    quantization: String,
    parameters: String,
    instances: Vec<String>,
    gpu_bytes: Option<u64>,
    context: Option<u64>,
    model_type: String,
}
fn models(provider: &str, v: &Value, running: &Value) -> AppResult<Vec<LocalModel>> {
    let rows = v["models"]
        .as_array()
        .ok_or_else(|| err("Runtime returned an unsupported model list."))?;
    Ok(rows
        .iter()
        .filter_map(|m| {
            if provider == "ollama" {
                let id = m["name"].as_str()?;
                let live = running["models"].as_array().and_then(|r| r.iter().find(|r| r["name"] == id));
                Some(LocalModel {
                    id: id.into(),
                    label: id.into(),
                    bytes: m["size"].as_u64().unwrap_or(0),
                    quantization: m["details"]["quantization_level"].as_str().unwrap_or("Unknown").into(),
                    parameters: m["details"]["parameter_size"].as_str().unwrap_or("Unknown").into(),
                    instances: live.map(|_| vec![id.into()]).unwrap_or_default(),
                    gpu_bytes: live.and_then(|r| r["size_vram"].as_u64()),
                    context: live.and_then(|r| r["context_length"].as_u64()),
                    model_type: "llm".into(),
                })
            } else {
                let id = m["key"].as_str()?;
                Some(LocalModel {
                    id: id.into(),
                    label: m["display_name"].as_str().unwrap_or(id).into(),
                    bytes: m["size_bytes"].as_u64().unwrap_or(0),
                    quantization: m["quantization"]["name"].as_str().unwrap_or("Unknown").into(),
                    parameters: m["params_string"].as_str().unwrap_or("Unknown").into(),
                    instances: m["loaded_instances"]
                        .as_array()
                        .map(|r| r.iter().filter_map(|i| i["id"].as_str().map(str::to_string)).collect())
                        .unwrap_or_default(),
                    gpu_bytes: None,
                    context: m["max_context_length"].as_u64(),
                    model_type: m["type"].as_str().unwrap_or("llm").into(),
                })
            }
        })
        .collect())
}
#[tauri::command]
pub async fn local_models(db: State<'_, Db>, provider: String) -> AppResult<Vec<LocalModel>> {
    let ep = base(&db, &provider)?;
    if provider == "ollama" {
        let (all, running) = tokio::try_join!(send(&provider, &ep, "/api/tags", None), send(&provider, &ep, "/api/ps", None))?;
        models(&provider, &all, &running)
    } else {
        models(&provider, &send(&provider, &ep, "/api/v1/models", None).await?, &Value::Null)
    }
}
fn valid_model(model: &str) -> AppResult<()> {
    if model.trim().is_empty() || model.len() > 512 || model.chars().any(char::is_control) || crate::providers::is_cloud_model_name(model) {
        Err(err("Choose a local model identifier (cloud models are not managed here)."))
    } else {
        Ok(())
    }
}
#[tauri::command]
pub async fn local_model_action(db: State<'_, Db>, provider: String, model: String, action: String) -> AppResult<Value> {
    let ep = base(&db, &provider)?;
    valid_model(&model)?;
    let (ctx, _, _) = crate::providers::tuning::speed_params(&crate::providers::tuning::current().speed);
    match (provider.as_str(),action.as_str()) {
        ("ollama", "load" | "unload") => send(&provider,&ep,"/api/generate",Some(json!({"model":model,"stream":false,"keep_alive":if action == "load" {json!("10m")} else {json!(0)}, "options":{"num_ctx":ctx}}))).await,
        ("lmstudio","load") => send(&provider,&ep,"/api/v1/models/load",Some(json!({"model":model,"context_length":ctx}))).await,
        ("lmstudio","unload") => send(&provider,&ep,"/api/v1/models/unload",Some(json!({"instance_id":model}))).await,
        (_,"benchmark") => {
            let start = Instant::now();
            let prompt = "Explain in a short paragraph why the sky appears blue.";
            let result = if provider == "ollama" {
                send(&provider,&ep,"/api/generate",Some(json!({"model":model,"prompt":prompt,"stream":false,"options":{"num_predict":128,"temperature":0,"num_ctx":ctx}}))).await?
            } else { send(&provider,&ep,"/v1/chat/completions",Some(json!({"model":model,"messages":[{"role":"user","content":prompt}],"max_tokens":128,"temperature":0,"stream":false}))).await? };
            let elapsed = start.elapsed().as_secs_f64();
            let count = if provider == "ollama" { result["eval_count"].as_u64() } else { result["usage"]["completion_tokens"].as_u64() };
            let generation = result["eval_duration"].as_f64().map(|n|n / 1e9).filter(|n|*n > 0.0);
            Ok(json!({"seconds":elapsed,"tokens":count,"tokensPerSecond":count.map(|n|n as f64 / generation.unwrap_or(elapsed).max(0.001)),"rateBasis":if generation.is_some() {"generation only"} else {"end to end (includes loading and prompt)"}}))
        },
        _ => Err(err("Unknown local model action.")),
    }
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    id: String,
    provider: String,
    model: String,
    status: String,
    completed: u64,
    total: u64,
    detail: String,
}
struct Job {
    view: Download,
    abort: Option<tokio::task::AbortHandle>,
}
static DOWNLOADS: LazyLock<Mutex<HashMap<String, Job>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
pub fn cancel_downloads() {
    if let Ok(mut jobs) = DOWNLOADS.lock() {
        for job in jobs
            .values_mut()
            .filter(|j| ["starting", "downloading"].contains(&j.view.status.as_str()))
        {
            if let Some(abort) = job.abort.take() {
                abort.abort();
            }
            job.view.status = "cancelled".into();
            job.view.detail = if job.view.provider == "lmstudio" {
                "Monitoring stopped for Offline mode. The runtime owns the download; cancel it in LM Studio."
            } else {
                "Download connection cancelled for Offline mode."
            }
            .into();
        }
    }
}
fn update(id: &str, status: &str, completed: u64, total: u64, detail: &str) {
    if let Ok(mut jobs) = DOWNLOADS.lock()
        && let Some(job) = jobs.get_mut(id)
    {
        if job.view.status == "cancelled" {
            return;
        }
        job.view.status = status.into();
        job.view.completed = completed;
        job.view.total = total;
        job.view.detail = detail.into();
    }
}
fn pull_line(id: &str, line: &str) -> AppResult<bool> {
    let v: Value = serde_json::from_str(line).map_err(|_| err("Invalid download progress response."))?;
    if v.get("error").is_some() {
        return Err(err(
            "Runtime could not download this model. Check its name, disk space and runtime logs.",
        ));
    }
    let status = v["status"].as_str().unwrap_or("Downloading");
    update(
        id,
        if status == "success" { "completed" } else { "downloading" },
        v["completed"].as_u64().unwrap_or(0),
        v["total"].as_u64().unwrap_or(0),
        status,
    );
    Ok(status == "success")
}
async fn download(id: &str, provider: &str, ep: &str, model: &str) -> AppResult<()> {
    if provider == "ollama" {
        let res = request(provider, reqwest::Method::POST, &format!("{ep}/api/pull"))?
            .json(&json!({"model":model,"stream":true}))
            .send()
            .await
            .map_err(|_| err("Ollama download connection failed."))?;
        if !res.status().is_success() {
            return Err(err("Ollama rejected the download."));
        }
        let mut stream = res.bytes_stream();
        let mut buffer = Vec::new();
        let mut done = false;
        while let Some(chunk) = stream.next().await {
            buffer.extend_from_slice(&chunk.map_err(|_| err("Download connection interrupted."))?);
            if buffer.len() > 1024 * 1024 {
                return Err(err("Download response exceeded the line limit."));
            }
            while let Some(pos) = buffer.iter().position(|b| *b == b'\n') {
                let line: Vec<_> = buffer.drain(..=pos).collect();
                if !line.iter().all(u8::is_ascii_whitespace) {
                    done |= pull_line(id, &String::from_utf8_lossy(&line))?;
                }
            }
        }
        if !buffer.is_empty() {
            done |= pull_line(id, &String::from_utf8_lossy(&buffer))?;
        }
        if !done {
            return Err(err("Download stream ended before success. You can retry to resume."));
        }
    } else {
        let mut v = send(provider, ep, "/api/v1/models/download", Some(json!({"model":model}))).await?;
        let job = v["job_id"].as_str().unwrap_or("").to_string();
        for _ in 0..21600 {
            let state = v["status"].as_str().unwrap_or("unknown");
            update(
                id,
                state,
                v["downloaded_bytes"].as_u64().unwrap_or(0),
                v["total_size_bytes"].as_u64().unwrap_or(0),
                state,
            );
            match state {
                "completed" | "already_downloaded" => {
                    update(id, "completed", 0, 0, "Download complete");
                    return Ok(());
                }
                "failed" => return Err(err("LM Studio reported a failed download.")),
                "paused" => return Err(err("Download is paused. Resume it in LM Studio.")),
                "downloading" => {}
                _ => return Err(err("Unsupported LM Studio download status.")),
            }
            if job.is_empty() || !job.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
                return Err(err("Invalid runtime download job."));
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
            v = send(provider, ep, &format!("/api/v1/models/download/status/{job}"), None).await?;
        }
        return Err(err("Stopped monitoring after 12 hours. Check the download in LM Studio."));
    }
    Ok(())
}
#[tauri::command]
pub fn local_downloads(db: State<'_, Db>) -> Vec<Download> {
    if crate::gateway::offline(&db) {
        cancel_downloads();
    }
    DOWNLOADS
        .lock()
        .map(|jobs| jobs.values().map(|j| j.view.clone()).collect())
        .unwrap_or_default()
}
#[tauri::command]
pub fn local_download_start(app: tauri::AppHandle, provider: String, model: String) -> AppResult<String> {
    let db = app.state::<Db>();
    let ep = base(&db, &provider)?;
    valid_model(&model)?;
    if crate::gateway::offline(&db) {
        return Err(err("Downloads need internet. Turn off Offline mode first."));
    }
    let mut jobs = DOWNLOADS.lock().map_err(|_| err("Download manager unavailable."))?;
    if jobs
        .values()
        .any(|j| j.view.provider == provider && ["downloading", "starting"].contains(&j.view.status.as_str()))
    {
        return Err(err("Wait for this runtime’s active download first."));
    }
    if jobs.len() >= 20 {
        jobs.retain(|_, j| ["downloading", "starting"].contains(&j.view.status.as_str()));
    }
    let id = uuid::Uuid::new_v4().to_string();
    jobs.insert(
        id.clone(),
        Job {
            view: Download {
                id: id.clone(),
                provider: provider.clone(),
                model: model.clone(),
                status: "starting".into(),
                completed: 0,
                total: 0,
                detail: "Starting download".into(),
            },
            abort: None,
        },
    );
    let task_id = id.clone();
    let task = tauri::async_runtime::spawn(async move {
        let result = tokio::time::timeout(Duration::from_secs(12 * 3600), download(&task_id, &provider, &ep, &model)).await;
        match result {
            Ok(Ok(())) => {}
            Ok(Err(e)) => update(&task_id, "failed", 0, 0, &e.to_string()),
            Err(_) => update(&task_id, "failed", 0, 0, "Download timed out after 12 hours."),
        }
    });
    jobs.get_mut(&id).unwrap().abort = Some(task.inner().abort_handle());
    Ok(id)
}
#[tauri::command]
pub fn local_download_cancel(id: String) -> AppResult<()> {
    let mut jobs = DOWNLOADS.lock().map_err(|_| err("Download manager unavailable."))?;
    let job = jobs.get_mut(&id).ok_or_else(|| err("Download not found."))?;
    if job.view.provider != "ollama" {
        return Err(err("LM Studio does not expose download cancellation here. Cancel it in LM Studio."));
    }
    if let Some(abort) = job.abort.take() {
        abort.abort();
    }
    job.view.status = "cancelled".into();
    job.view.detail = "Download connection cancelled. Partial layers can resume on retry.".into();
    Ok(())
}
#[tauri::command]
pub fn local_hardware() -> AppResult<Value> {
    let mut sys = sysinfo::System::new().map_err(|e| err(&e.to_string()))?;
    sys.refresh_memory();
    sys.refresh_cpu_all();
    Ok(
        json!({"cpu":sys.cpus().first().map(|c|c.brand()).unwrap_or("Unknown"),"cores":sys.cpus().len(),"totalRam":sys.total_memory(),"availableRam":sys.available_memory(),"architecture":sysinfo::System::cpu_arch()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn management_rejects_remote_and_cloud() {
        let db = Db::open_in_memory().unwrap();
        assert!(base(&db, "ollama").unwrap().contains("11434"));
        db.provider_set_endpoint("ollama", Some("https://example.com")).unwrap();
        assert!(base(&db, "ollama").is_err());
        assert!(base(&db, "openai").is_err());
        assert!(valid_model("model:cloud").is_err());
    }
    #[test]
    fn both_runtime_model_formats() {
        let o = models(
            "ollama",
            &json!({"models":[{"name":"x","size":123,"details":{"quantization_level":"Q4"}}]}),
            &json!({"models":[{"name":"x","size_vram":100}]}),
        )
        .unwrap();
        assert_eq!(o[0].gpu_bytes, Some(100));
        assert_eq!(o[0].instances, vec!["x"]);
        let l = models(
            "lmstudio",
            &json!({"models":[{"key":"y","size_bytes":456,"loaded_instances":[{"id":"y-1"},{"id":"y-2"}]}]}),
            &Value::Null,
        )
        .unwrap();
        assert_eq!(l[0].instances.len(), 2);
        assert_eq!(l[0].gpu_bytes, None);
        assert!(models("lmstudio", &json!({"data":[]}), &Value::Null).is_err());
    }
    #[test]
    fn download_errors_and_terminal_status() {
        assert!(pull_line("test", r#"{"error":"failed"}"#).is_err());
        assert!(pull_line("test", r#"{"status":"success"}"#).unwrap());
        assert!(!pull_line("test", r#"{"status":"pulling","completed":1,"total":10}"#).unwrap());
    }
    #[tokio::test]
    async fn ollama_pull_over_http_and_cancel() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req = [0u8; 2048];
            let n = socket.read(&mut req).await.unwrap();
            assert!(String::from_utf8_lossy(&req[..n]).contains("POST /api/pull"));
            let body = "{\"status\":\"pulling\",\"completed\":5,\"total\":10}\n{\"status\":\"success\"}\n";
            socket
                .write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    )
                    .as_bytes(),
                )
                .await
                .unwrap();
        });
        let id = uuid::Uuid::new_v4().to_string();
        DOWNLOADS.lock().unwrap().insert(
            id.clone(),
            Job {
                view: Download {
                    id: id.clone(),
                    provider: "ollama".into(),
                    model: "test".into(),
                    status: "starting".into(),
                    completed: 0,
                    total: 0,
                    detail: String::new(),
                },
                abort: None,
            },
        );
        download(&id, "ollama", &format!("http://{addr}"), "test").await.unwrap();
        assert_eq!(DOWNLOADS.lock().unwrap().remove(&id).unwrap().view.status, "completed");
        server.await.unwrap();
        let task = tokio::spawn(async { std::future::pending::<()>().await });
        DOWNLOADS.lock().unwrap().insert(
            id.clone(),
            Job {
                view: Download {
                    id: id.clone(),
                    provider: "ollama".into(),
                    model: "test".into(),
                    status: "downloading".into(),
                    completed: 0,
                    total: 0,
                    detail: String::new(),
                },
                abort: Some(task.abort_handle()),
            },
        );
        local_download_cancel(id.clone()).unwrap();
        assert!(task.await.unwrap_err().is_cancelled());
        assert_eq!(DOWNLOADS.lock().unwrap().remove(&id).unwrap().view.status, "cancelled");
    }
}

// ---------- 5.2: browse downloadable models on Hugging Face ----------

/// Cleans a search query: 1–80 letters, digits, spaces, dots, dashes or underscores.
pub(crate) fn hub_query(q: &str) -> AppResult<String> {
    let q = q.trim();
    if q.is_empty() || q.chars().count() > 80 || !q.chars().all(|c| c.is_alphanumeric() || " .-_".contains(c)) {
        return Err(err("Search for 1–80 letters, numbers, spaces, dots or dashes."));
    }
    Ok(q.to_string())
}

/// One Hugging Face repository with GGUF files, plus the names each runtime downloads it by.
pub(crate) fn hub_entry(v: &Value) -> Option<Value> {
    let id = v["id"].as_str().or_else(|| v["modelId"].as_str())?;
    // owner/name only; anything else is not a model repository we can pull.
    let ok = id.split('/').count() == 2 && id.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c));
    if !ok {
        return None;
    }
    Some(json!({
        "id": id,
        "downloads": v["downloads"].as_u64().unwrap_or(0),
        "likes": v["likes"].as_u64().unwrap_or(0),
        "updated": v["lastModified"].as_str().or_else(|| v["createdAt"].as_str()),
        "task": v["pipeline_tag"].as_str(),
        "ollama": format!("hf.co/{id}"),
        "lmstudio": format!("https://huggingface.co/{id}"),
    }))
}

/// Searches the public Hugging Face model list for GGUF models (the format
/// Ollama and LM Studio run). Read-only, fixed origin, no redirects, no sign-in.
#[tauri::command]
pub async fn local_catalog_search(db: State<'_, Db>, query: String) -> AppResult<Vec<Value>> {
    if crate::gateway::offline(&db) {
        return Err(err("Model search needs internet. Turn off Offline mode first."));
    }
    let q = hub_query(&query)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| err("Could not start the search."))?;
    let res = client
        .get("https://huggingface.co/api/models")
        .query(&[("search", q.as_str()), ("filter", "gguf"), ("sort", "downloads"), ("direction", "-1"), ("limit", "30")])
        .send()
        .await
        .map_err(|_| err("Could not reach Hugging Face. Check your internet connection."))?;
    if !res.status().is_success() {
        return Err(err("Hugging Face search is unavailable right now. Try again later."));
    }
    let bytes = res.bytes().await.map_err(|_| err("Search response was interrupted."))?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err(err("Search response was too large."));
    }
    let list: Vec<Value> = serde_json::from_slice(&bytes).map_err(|_| err("Unexpected search response."))?;
    Ok(list.iter().filter_map(hub_entry).collect())
}

#[cfg(test)]
mod hub_tests {
    use super::*;

    #[test]
    fn queries_are_limited_to_safe_characters() {
        assert_eq!(hub_query("  qwen3 coder ").unwrap(), "qwen3 coder");
        for bad in ["", "a&b", "x/../y", "q?x=1", &"a".repeat(81)] {
            assert!(hub_query(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn entries_map_to_runtime_names_and_skip_odd_ids() {
        let v = json!({"id": "unsloth/Qwen3-8B-GGUF", "downloads": 10, "likes": 2, "lastModified": "2026-11-01T00:00:00.000Z"});
        let e = hub_entry(&v).unwrap();
        assert_eq!(e["ollama"], "hf.co/unsloth/Qwen3-8B-GGUF");
        assert_eq!(e["lmstudio"], "https://huggingface.co/unsloth/Qwen3-8B-GGUF");
        assert!(hub_entry(&json!({"id": "no-owner"})).is_none());
        assert!(hub_entry(&json!({"id": "a/b/c"})).is_none());
        assert!(hub_entry(&json!({"id": "a/b c"})).is_none());
    }
}
