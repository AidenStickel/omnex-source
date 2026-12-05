//! 5.7: live Hugging Face model browser.
//!
//! Two halves:
//! - a native browser built on the public Hugging Face API (search with filters, full model
//!   details, model card, quantized files with sizes), read-only and fixed-origin;
//! - a docked window that shows the real huggingface.co site. huggingface.co refuses to be
//!   embedded in a page (X-Frame-Options: DENY), so it gets its own top-level window. That
//!   window has no Omnex capability (its label is not main or omnex-*), only ever shows
//!   huggingface.co (other links open in the system browser), and reports which model page
//!   it is on so the main window can offer details and a one-click download.

use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::storage::Db;
use crate::error::{AppError, AppResult};
use crate::local_center::{hub_entry, hub_query};

const API: &str = "https://huggingface.co/api/models";
const WINDOW: &str = "hf-browser";
const TASKS: &[&str] = &[
    "", "text-generation", "image-text-to-text", "feature-extraction", "sentence-similarity",
    "automatic-speech-recognition", "text-to-speech", "text-to-image", "translation", "summarization",
];
const SORTS: &[&str] = &["trendingScore", "downloads", "likes", "lastModified"];
/// First path segments on huggingface.co that are site pages, not model owners.
const RESERVED: &[&str] = &[
    "models", "datasets", "spaces", "docs", "blog", "settings", "login", "join", "pricing", "collections",
    "papers", "organizations", "api", "posts", "learn", "tasks", "enterprise", "new", "search", "notifications",
    "inference-endpoints", "chat", "terms-of-service", "privacy", "hardware", "changelog", "welcome", "huggingface",
];

fn err(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| err("Could not start the Hugging Face request."))
}

fn online(db: &Db) -> AppResult<()> {
    if crate::gateway::offline(db) {
        return Err(err("Hugging Face needs internet. Turn off Offline mode first."));
    }
    Ok(())
}

async fn get_limited(req: reqwest::RequestBuilder, max: usize) -> AppResult<Option<Vec<u8>>> {
    let res = req.send().await.map_err(|_| err("Could not reach Hugging Face. Check your internet connection."))?;
    if res.status() == reqwest::StatusCode::NOT_FOUND || res.status() == reqwest::StatusCode::UNAUTHORIZED || res.status() == reqwest::StatusCode::FORBIDDEN {
        return Ok(None);
    }
    if !res.status().is_success() {
        return Err(err("Hugging Face is unavailable right now. Try again later."));
    }
    let bytes = res.bytes().await.map_err(|_| err("The Hugging Face response was interrupted."))?;
    if bytes.len() > max {
        return Err(err("The Hugging Face response was too large."));
    }
    Ok(Some(bytes.to_vec()))
}

/// owner/name with safe characters only.
pub(crate) fn valid_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('/').collect();
    parts.len() == 2
        && parts.iter().all(|p| !p.is_empty() && p.len() <= 96 && !p.starts_with('.'))
        && id.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c))
}

fn license(tags: &Value) -> Option<String> {
    tags.as_array()?.iter().filter_map(|t| t.as_str()).find_map(|t| t.strip_prefix("license:").map(str::to_string))
}

/// One search result: the 5.2 runtime names plus the extra facts the browser shows.
pub(crate) fn browse_entry(v: &Value) -> Option<Value> {
    let mut e = hub_entry(v)?;
    let tags = &v["tags"];
    let has = |t: &str| tags.as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(t)));
    let id = e["id"].as_str().unwrap_or_default().to_string();
    e["author"] = json!(id.split('/').next());
    e["library"] = v["library_name"].clone();
    e["license"] = json!(license(tags));
    e["gated"] = json!(v["gated"].as_bool().unwrap_or_else(|| v["gated"].is_string()));
    e["trending"] = json!(v["trendingScore"].as_f64().unwrap_or(0.0));
    e["gguf"] = json!(has("gguf"));
    Some(e)
}

/// Live search. An empty query lists the whole catalog in the chosen order.
#[tauri::command]
pub async fn hf_browse(db: State<'_, Db>, query: String, task: String, sort: String, gguf_only: bool) -> AppResult<Vec<Value>> {
    online(&db)?;
    if !TASKS.contains(&task.as_str()) || !SORTS.contains(&sort.as_str()) {
        return Err(err("Unknown filter."));
    }
    let mut q: Vec<(&str, String)> = vec![("sort", sort.clone()), ("direction", "-1".into()), ("limit", "40".into())];
    if !query.trim().is_empty() {
        q.push(("search", hub_query(&query)?));
    }
    if !task.is_empty() {
        q.push(("pipeline_tag", task.clone()));
    }
    if gguf_only {
        q.push(("filter", "gguf".into()));
    }
    for f in ["downloads", "likes", "lastModified", "pipeline_tag", "library_name", "tags", "gated", "trendingScore"] {
        q.push(("expand[]", f.into()));
    }
    let Some(bytes) = get_limited(client()?.get(API).query(&q), 4 * 1024 * 1024).await? else {
        return Ok(vec![]);
    };
    let list: Vec<Value> = serde_json::from_slice(&bytes).map_err(|_| err("Unexpected search response."))?;
    Ok(list.iter().filter_map(browse_entry).collect())
}

/// Quantization label from a GGUF file name, e.g. Qwen3-8B-Q4_K_M.gguf → Q4_K_M.
pub(crate) fn quant_of(file: &str) -> Option<String> {
    let lower = file.to_ascii_lowercase();
    if !lower.ends_with(".gguf") || lower.contains("mmproj") {
        return None;
    }
    let stem = file.rsplit('/').next()?.trim_end_matches(".gguf").trim_end_matches(".GGUF");
    // Split files: name-Q4_K_M-00001-of-00003
    let mut stem = stem;
    if let Some(i) = stem.rfind("-of-")
        && let Some(j) = stem[..i].rfind('-')
        && stem[j + 1..i].chars().all(|c| c.is_ascii_digit())
    {
        stem = &stem[..j];
    }
    let token = stem.rsplit(['-', '.']).next()?.to_ascii_uppercase();
    let known = ["Q", "IQ", "F16", "F32", "BF16", "TQ", "UD"];
    known.iter().any(|k| token.starts_with(k)).then_some(token)
}

/// GGUF files grouped by quantization with total size (split files are summed).
pub(crate) fn quants(siblings: &Value) -> Vec<Value> {
    let mut out: Vec<(String, u64)> = vec![];
    for s in siblings.as_array().into_iter().flatten() {
        let name = s["rfilename"].as_str().unwrap_or_default();
        let Some(q) = quant_of(name) else { continue };
        let size = s["size"].as_u64().unwrap_or(0);
        match out.iter_mut().find(|(k, _)| *k == q) {
            Some(e) => e.1 += size,
            None => out.push((q, size)),
        }
    }
    out.sort_by_key(|(_, s)| *s);
    out.into_iter().map(|(q, s)| json!({"quant": q, "bytes": s})).collect()
}

/// Removes YAML front matter and caps the length of a model card.
pub(crate) fn card_text(raw: &str) -> String {
    let body = raw.strip_prefix("---").and_then(|r| r.find("\n---").map(|i| &r[i + 4..])).unwrap_or(raw);
    body.trim().chars().take(60_000).collect()
}

/// Full details for one model: facts, files, quantizations and the model card.
#[tauri::command]
pub async fn hf_model(db: State<'_, Db>, id: String) -> AppResult<Value> {
    online(&db)?;
    if !valid_id(&id) {
        return Err(err("That is not a Hugging Face model name."));
    }
    let c = client()?;
    let Some(bytes) = get_limited(c.get(format!("{API}/{id}")).query(&[("blobs", "true")]), 8 * 1024 * 1024).await? else {
        return Err(err("Hugging Face did not return that model. It may be private, removed or need sign-in."));
    };
    let v: Value = serde_json::from_slice(&bytes).map_err(|_| err("Unexpected model response."))?;
    let readme = get_limited(c.get(format!("https://huggingface.co/{id}/raw/main/README.md")), 512 * 1024)
        .await
        .ok()
        .flatten()
        .map(|b| card_text(&String::from_utf8_lossy(&b)))
        .unwrap_or_default();
    let files: Vec<Value> = v["siblings"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| s["size"].as_u64().unwrap_or(0) > 1024 * 1024)
        .map(|s| json!({"name": s["rfilename"], "bytes": s["size"]}))
        .collect();
    let tags: Vec<Value> = v["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|t| t.as_str().is_some_and(|t| !t.contains(':') && t != "region"))
        .take(24)
        .cloned()
        .collect();
    Ok(json!({
        "id": id,
        "author": v["author"],
        "task": v["pipeline_tag"],
        "library": v["library_name"],
        "license": license(&v["tags"]).or_else(|| v["cardData"]["license"].as_str().map(str::to_string)),
        "gated": v["gated"].as_bool().unwrap_or_else(|| v["gated"].is_string()),
        "downloads": v["downloads"],
        "likes": v["likes"],
        "updated": v["lastModified"],
        "created": v["createdAt"],
        "baseModel": v["cardData"]["base_model"],
        "languages": v["cardData"]["language"],
        "parameters": v["gguf"]["total"].as_u64().or_else(|| v["safetensors"]["total"].as_u64()),
        "contextLength": v["gguf"]["context_length"],
        "architecture": v["gguf"]["architecture"].as_str().or_else(|| v["config"]["model_type"].as_str()),
        "tags": tags,
        "quants": quants(&v["siblings"]),
        "files": files,
        "storage": v["usedStorage"],
        "ollama": format!("hf.co/{id}"),
        "lmstudio": format!("https://huggingface.co/{id}"),
        "readme": readme,
    }))
}

/// The model a huggingface.co address points at, if any (huggingface.co/owner/name/...).
pub(crate) fn model_from_url(url: &tauri::Url) -> Option<String> {
    if url.host_str() != Some("huggingface.co") {
        return None;
    }
    let mut seg = url.path_segments()?.filter(|s| !s.is_empty());
    let (owner, name) = (seg.next()?, seg.next()?);
    if RESERVED.contains(&owner) {
        return None;
    }
    let id = format!("{owner}/{name}");
    valid_id(&id).then_some(id)
}

fn hf_host(url: &tauri::Url) -> bool {
    url.scheme() == "https" && matches!(url.host_str(), Some(h) if h == "huggingface.co" || h == "hf.co" || h.ends_with(".huggingface.co") || h.ends_with(".hf.co"))
}

/// Opens (or focuses and navigates) the docked Hugging Face window.
#[tauri::command]
pub async fn hf_open_window(app: AppHandle, db: State<'_, Db>, url: Option<String>) -> AppResult<()> {
    online(&db)?;
    let target = url.unwrap_or_else(|| "https://huggingface.co/models".into());
    let parsed = tauri::Url::parse(&target).map_err(|_| err("That is not a Hugging Face address."))?;
    if !hf_host(&parsed) {
        return Err(err("Only huggingface.co pages open in this window."));
    }
    if let Some(w) = app.get_webview_window(WINDOW) {
        w.navigate(parsed).map_err(|e| err(&e.to_string()))?;
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let nav_app = app.clone();
    let (x, y, w, h) = dock_rect(&app);
    WebviewWindowBuilder::new(&app, WINDOW, WebviewUrl::External(parsed))
        .title("Hugging Face · Omnex")
        .inner_size(w, h)
        .position(x, y)
        .on_navigation(move |u| {
            if hf_host(u) {
                let _ = nav_app.emit_to("main", "omnex://hf-nav", json!({"url": u.as_str(), "model": model_from_url(u)}));
                true
            } else {
                // Links that leave Hugging Face open in the normal browser, never in this window.
                if (u.scheme() == "https" || u.scheme() == "http") && crate::gptweb::external_allowed(u.as_str()) {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = nav_app.opener().open_url(u.as_str(), None::<&str>);
                }
                false
            }
        })
        .build()
        .map_err(|e| err(&e.to_string()))?;
    Ok(())
}

/// Places the window beside the main window when there is room, else over it.
fn dock_rect(app: &AppHandle) -> (f64, f64, f64, f64) {
    let (w, h) = (1100.0, 820.0);
    let Some(main) = app.get_webview_window("main") else { return (80.0, 80.0, w, h) };
    let scale = main.scale_factor().unwrap_or(1.0);
    let pos = main.outer_position().map(|p| p.to_logical::<f64>(scale)).unwrap_or(tauri::LogicalPosition::new(80.0, 80.0));
    let size = main.outer_size().map(|s| s.to_logical::<f64>(scale)).unwrap_or(tauri::LogicalSize::new(1200.0, 800.0));
    let screen_w = main.current_monitor().ok().flatten().map(|m| m.size().to_logical::<f64>(m.scale_factor()).width).unwrap_or(1920.0);
    if pos.x + size.width + w <= screen_w {
        (pos.x + size.width, pos.y, w, size.height.max(600.0))
    } else {
        (pos.x + 60.0, pos.y + 60.0, w, h)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_and_urls() {
        assert!(valid_id("unsloth/Qwen3-8B-GGUF"));
        for bad in ["a", "a/b/c", "a/b c", "../x", "a/.x", "a/b?c"] {
            assert!(!valid_id(bad), "{bad}");
        }
        let u = |s: &str| tauri::Url::parse(s).unwrap();
        assert_eq!(model_from_url(&u("https://huggingface.co/unsloth/Qwen3-8B-GGUF/tree/main")).as_deref(), Some("unsloth/Qwen3-8B-GGUF"));
        assert_eq!(model_from_url(&u("https://huggingface.co/models?search=qwen")), None);
        assert_eq!(model_from_url(&u("https://huggingface.co/datasets/x/y")), None);
        assert_eq!(model_from_url(&u("https://huggingface.co/unsloth")), None);
        assert_eq!(model_from_url(&u("https://evil.example/unsloth/x")), None);
        assert!(hf_host(&u("https://huggingface.co/x")) && hf_host(&u("https://cdn-lfs.hf.co/x")));
        assert!(!hf_host(&u("http://huggingface.co/x")) && !hf_host(&u("https://huggingface.co.evil.com/x")));
    }

    #[test]
    fn quantizations_from_file_names() {
        assert_eq!(quant_of("Qwen3-8B-Q4_K_M.gguf").as_deref(), Some("Q4_K_M"));
        assert_eq!(quant_of("Qwen3-8B-IQ4_NL.gguf").as_deref(), Some("IQ4_NL"));
        assert_eq!(quant_of("Qwen3-8B-BF16.gguf").as_deref(), Some("BF16"));
        assert_eq!(quant_of("big/Model-Q8_0-00001-of-00002.gguf").as_deref(), Some("Q8_0"));
        assert_eq!(quant_of("mmproj-F16.gguf"), None);
        assert_eq!(quant_of("model.safetensors"), None);
        let s = json!([
            {"rfilename": "M-Q8_0-00001-of-00002.gguf", "size": 5},
            {"rfilename": "M-Q8_0-00002-of-00002.gguf", "size": 5},
            {"rfilename": "M-Q4_K_M.gguf", "size": 4},
            {"rfilename": "README.md", "size": 1}
        ]);
        assert_eq!(quants(&s), vec![json!({"quant": "Q4_K_M", "bytes": 4}), json!({"quant": "Q8_0", "bytes": 10})]);
    }

    #[test]
    fn cards_and_entries() {
        assert_eq!(card_text("---\nlicense: mit\n---\n# Hello\ntext"), "# Hello\ntext");
        assert_eq!(card_text("# No front matter"), "# No front matter");
        let e = browse_entry(&json!({"id": "a/b-GGUF", "tags": ["gguf", "license:apache-2.0"], "gated": "auto", "library_name": "llama.cpp"})).unwrap();
        assert_eq!(e["license"], "apache-2.0");
        assert_eq!(e["gguf"], true);
        assert_eq!(e["gated"], true);
        assert_eq!(e["author"], "a");
    }
}
