//! 5.6 Images: generate pictures locally or in the cloud (you pick per image),
//! and accept photos from the phone as chat attachments.
//! - Local: Stable Diffusion WebUI / Forge API on this computer
//!   (default http://127.0.0.1:7860, loopback only). Free, private.
//! - Cloud: OpenAI image generation with your OpenAI key. Blocked by the
//!   offline switch; the prompt passes the privacy firewall first.
//!   Images are saved under app data /images.

use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

pub const LOCAL_URL_SETTING: &str = "images.localUrl";
const DEFAULT_LOCAL: &str = "http://127.0.0.1:7860";
const SIZES: &[&str] = &["1024x1024", "1024x1536", "1536x1024"];

pub(crate) fn dir(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("images");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

pub(crate) fn local_url(db: &Db) -> AppResult<String> {
    let u = db.setting_get(LOCAL_URL_SETTING)?.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_LOCAL.into());
    if !crate::providers::is_loopback(&u) {
        return Err(AppError::Invalid("The local image server must be on this computer (localhost).".into()));
    }
    Ok(u.trim_end_matches('/').to_string())
}

pub fn slug(prompt: &str) -> String {
    let s: String = prompt.chars().filter(|c| c.is_alphanumeric() || *c == ' ').take(40).collect::<String>().trim().replace(' ', "-").to_lowercase();
    if s.is_empty() { "image".into() } else { s }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Generated {
    pub path: String,
    pub data_url: String,
    pub engine: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Engines {
    pub cloud_ready: bool,
    pub local_ready: bool,
    pub local_url: String,
    /// 5.9: the free online engine (no key, no install); off in offline mode or when turned off.
    pub free_ready: bool,
    /// 5.13: ComfyUI answers on this computer, and whether a workflow is saved.
    pub comfy_ready: bool,
    pub comfy_workflow: bool,
}

/// 5.9: the free online engine (Pollinations): no key, no install. The prompt goes to that service.
pub const FREE_URL: &str = "https://image.pollinations.ai/prompt/";

/// The free engine's request URL (pure, for tests).
pub fn free_url(prompt: &str, w: u32, h: u32) -> String {
    let enc: String = prompt.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("{FREE_URL}{enc}?width={}&height={}&nologo=true&safe=true", w.min(1536), h.min(1536))
}

#[tauri::command]
pub async fn image_engines(app: AppHandle) -> AppResult<Engines> {
    let db = app.state::<Db>();
    let cloud = crate::providers::def("openai").and_then(|d| crate::gateway::key_for(&db, d).ok().flatten()).is_some();
    let url = local_url(&db).unwrap_or_else(|_| DEFAULT_LOCAL.into());
    let port = reqwest::Url::parse(&url).ok().and_then(|u| u.port_or_known_default()).unwrap_or(7860);
    let free = !crate::gateway::offline(&db) && db.setting_get("images.freeEngine").ok().flatten().as_deref() != Some("0");
    let comfy_port = crate::comfy::url(&db).ok().and_then(|u| reqwest::Url::parse(&u).ok()).and_then(|u| u.port_or_known_default()).unwrap_or(8188);
    let comfy_workflow = db.setting_get(crate::comfy::WORKFLOW_SETTING).ok().flatten().is_some_and(|s| !s.trim().is_empty());
    Ok(Engines {
        cloud_ready: cloud,
        local_ready: crate::installs::port_open(port).await,
        local_url: url,
        free_ready: free,
        comfy_ready: crate::installs::port_open(comfy_port).await,
        comfy_workflow,
    })
}

/// Generates one image. `engine` is "local" or "cloud"; `size` like "1024x1024".
#[tauri::command]
pub async fn image_generate(app: AppHandle, engine: String, prompt: String, size: String, allow_sensitive: Option<bool>) -> AppResult<Generated> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() || prompt.chars().count() > 4000 {
        return Err(AppError::Invalid("Describe the image (up to 4,000 characters).".into()));
    }
    let size = if SIZES.contains(&size.as_str()) { size } else { "1024x1024".into() };
    let (w, h) = size.split_once('x').map(|(a, b)| (a.parse::<u32>().unwrap_or(1024), b.parse::<u32>().unwrap_or(1024))).unwrap_or((1024, 1024));
    let db = app.state::<Db>();
    let b64 = match engine.as_str() {
        // 5.13: ComfyUI on this computer, with your own workflow.
        "comfy" => crate::comfy::picture(&db, &prompt, w, h).await?,
        "local" => {
            let url = local_url(&db)?;
            let r = crate::providers::http()
                .post(format!("{url}/sdapi/v1/txt2img"))
                .json(&json!({ "prompt": prompt, "steps": 25, "width": w.min(1024), "height": h.min(1024) }))
                .timeout(Duration::from_secs(600))
                .send()
                .await
                .map_err(|_| AppError::Invalid(format!("No local image server answered at {url}. Start Stable Diffusion WebUI or Forge with the --api option.")))?;
            if !r.status().is_success() {
                return Err(AppError::Invalid(format!("The local image server answered {}. Make sure it was started with --api.", r.status())));
            }
            let v: Value = r.json().await.map_err(|e| AppError::Invalid(e.to_string()))?;
            v["images"][0].as_str().ok_or_else(|| AppError::Invalid("The local image server returned no image.".into()))?.to_string()
        }
        "cloud" => {
            if crate::gateway::offline(&db) {
                return Err(AppError::Invalid("Cloud image generation is off while offline mode is on. Use Local.".into()));
            }
            if !allow_sensitive.unwrap_or(false) && !crate::firewall::scan(&prompt).is_empty() {
                return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: The prompt contains sensitive data. Remove it or confirm to send it anyway.".into()));
            }
            let def = crate::providers::def("openai").ok_or_else(|| AppError::Invalid("OpenAI isn't available.".into()))?;
            let key = crate::gateway::key_for(&db, def)?.ok_or_else(|| AppError::Invalid("Add an OpenAI API key in AI & Setup → Connections to generate images in the cloud.".into()))?;
            let r = crate::providers::http()
                .post("https://api.openai.com/v1/images/generations")
                .bearer_auth(key)
                .json(&json!({ "model": "gpt-image-1", "prompt": prompt, "size": size, "n": 1 }))
                .timeout(Duration::from_secs(300))
                .send()
                .await
                .map_err(|e| AppError::Invalid(format!("Couldn't reach OpenAI: {e}")))?;
            let status = r.status();
            let v: Value = r.json().await.unwrap_or(json!({}));
            if !status.is_success() {
                return Err(AppError::Invalid(v["error"]["message"].as_str().map(String::from).unwrap_or_else(|| format!("OpenAI answered {status}."))));
            }
            v["data"][0]["b64_json"].as_str().ok_or_else(|| AppError::Invalid("OpenAI returned no image.".into()))?.to_string()
        }
        "free" => {
            if crate::gateway::offline(&db) {
                return Err(AppError::Invalid("The free online engine is off while offline mode is on. Use Local.".into()));
            }
            if !allow_sensitive.unwrap_or(false) && !crate::firewall::scan(&prompt).is_empty() {
                return Err(AppError::Invalid("PRIVACY_CONSENT_REQUIRED: The prompt contains sensitive data. Remove it or confirm to send it anyway.".into()));
            }
            let r = crate::providers::http()
                .get(free_url(&prompt, w, h))
                .timeout(Duration::from_secs(180))
                .send()
                .await
                .map_err(|e| AppError::Invalid(format!("The free image service didn't answer ({e}). Try again in a minute.")))?;
            let ok_type = r.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|t| t.starts_with("image/"));
            if !r.status().is_success() || !ok_type {
                return Err(AppError::Invalid(format!("The free image service answered {}. Try again in a minute, or use Local or OpenAI.", r.status())));
            }
            let bytes = r.bytes().await.map_err(|e| AppError::Invalid(e.to_string()))?;
            base64::engine::general_purpose::STANDARD.encode(&bytes)
        }
        _ => return Err(AppError::Invalid("Choose ComfyUI, Local, Cloud or Free.".into())),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("The image data was damaged.".into()))?;
    let jpeg = bytes.starts_with(&[0xFF, 0xD8]);
    let path = dir(&app)?.join(format!("{}-{}.{}", now_ms(), slug(&prompt), if jpeg { "jpg" } else { "png" }));
    std::fs::write(&path, &bytes)?;
    let _ = db.audit("image.generate", &format!("{engine}: {}", prompt.chars().take(80).collect::<String>()));
    Ok(Generated { path: path.display().to_string(), data_url: format!("data:image/{};base64,{}", if jpeg { "jpeg" } else { "png" }, b64.trim()), engine })
}

/// The newest generated images (as data URLs for display).
#[tauri::command]
pub fn image_recent(app: AppHandle, limit: Option<usize>) -> AppResult<Vec<Generated>> {
    let mut files: Vec<_> = std::fs::read_dir(dir(&app)?)?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "png" || x == "jpg")).collect();
    files.sort();
    files.reverse();
    Ok(files
        .into_iter()
        .take(limit.unwrap_or(12).min(24))
        .filter_map(|p| {
            let b = std::fs::read(&p).ok()?;
            // 5.13: the free engine saves JPEGs, which were missing from this list.
            let mime = if b.starts_with(&[0xFF, 0xD8]) { "jpeg" } else { "png" };
            Some(Generated { path: p.display().to_string(), data_url: format!("data:image/{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(b)), engine: String::new() })
        })
        .collect())
}

#[tauri::command]
pub fn image_open_folder(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_path(dir(&app)?.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Stores an image sent from the phone as a pending chat attachment.
pub fn attach_from_phone(app: &AppHandle, name: &str, b64: &str) -> AppResult<String> {
    let db = app.state::<Db>();
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("The photo data was damaged.".into()))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::Invalid("Photos must be under 20 MB.".into()));
    }
    let name = if crate::attachments::classify(name).is_some_and(|(k, _)| k == "image") { name.to_string() } else { "photo.jpg".to_string() };
    let tmp = std::env::temp_dir().join(format!("omnex-phone-{}-{}", new_id(), name.replace(['/', '\\'], "_")));
    std::fs::write(&tmp, &bytes)?;
    let r = crate::attachments::import_file(app, &db, &tmp);
    let _ = std::fs::remove_file(&tmp);
    Ok(r?.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_engine_url() {
        let u = free_url("a ripe banana & co", 2000, 512);
        assert_eq!(u, "https://image.pollinations.ai/prompt/a%20ripe%20banana%20%26%20co?width=1536&height=512&nologo=true&safe=true");
    }

    #[test]
    fn image_types_for_chat() {
        assert_eq!(image_mime("C:/x/pic.PNG"), Some("image/png"));
        assert_eq!(image_mime("https://a.b/c.jpg?w=200"), Some("image/jpeg"));
        assert_eq!(image_mime("evil.svg"), None, "SVG can carry scripts");
        assert_eq!(image_mime("notes.txt"), None);
    }

    #[test]
    fn file_names_are_safe_slugs() {
        assert_eq!(slug("A cat, on the MOON!"), "a-cat-on-the-moon");
        assert_eq!(slug("../../etc"), "etc");
        assert_eq!(slug("   "), "image");
    }

    #[test]
    fn local_image_server_must_be_on_this_computer() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(local_url(&db).unwrap(), DEFAULT_LOCAL);
        db.setting_set(LOCAL_URL_SETTING, "http://192.168.1.5:7860").unwrap();
        assert!(local_url(&db).is_err());
        db.setting_set(LOCAL_URL_SETTING, "http://localhost:7861/").unwrap();
        assert_eq!(local_url(&db).unwrap(), "http://localhost:7861");
    }
}

/// 5.8 (N61): makes an image inside a chat. Your prompt and the picture are saved as a turn of that chat
/// (local engine first, then the cloud one if you set it up), and the picture shows inline.
#[tauri::command]
pub async fn chat_image(app: AppHandle, conversation_id: String, prompt: String) -> AppResult<()> {
    let e = image_engines(app.clone()).await?;
    // 5.12 (CHAT-11): an offline-only project keeps the prompt on this PC (local engine only).
    if !e.local_ready && crate::context::project_offline_only(&app.state::<Db>(), &conversation_id)? {
        return Err(AppError::Invalid("This project is offline only, so pictures are made on this PC only. Start a local Stable Diffusion (WebUI or Forge with --api).".into()));
    }
    // 5.9: local first (free, private), then OpenAI with your key, then the free online engine.
    let engine = if e.local_ready { "local" } else if e.cloud_ready { "cloud" } else if e.free_ready { "free" } else {
        return Err(AppError::Invalid("No image engine is ready. Offline mode is on and no local Stable Diffusion is running: start one, or turn offline mode off to use the free online engine.".into()));
    };
    let g = image_generate(app.clone(), engine.into(), prompt.clone(), "1024x1024".into(), None).await?;
    let db = app.state::<Db>();
    // 5.9: a picture never changes which AI the chat uses.
    let keep = db.conversation(&conversation_id).ok().map(|c| (c.provider_id, c.model));
    let label = match engine { "local" => "Stable Diffusion (this PC)", "cloud" => "OpenAI gpt-image-1", _ => "Free online images" };
    let ex = db.begin_exchange(&conversation_id, Some(&format!("Image: {}", prompt.trim())), &[], "images", label)?;
    if let Some((p, m)) = keep.filter(|(p, _)| p != "images") {
        let _ = db.conversation_set_model(&conversation_id, &p, &m);
    }
    let alt: String = prompt.chars().filter(|c| *c != ']' && *c != '[').take(120).collect();
    db.finish_message(&ex.assistant.id, &format!("![{alt}]({})", g.path), "complete", None)?;
    Ok(())
}

/// 5.8 (N61) / 5.9: an image Omnex keeps (images, chat attachments, note files) or one in this
/// project's chat folder, as a data URL. Any other path is refused.
#[tauri::command]
pub fn image_read(app: AppHandle, path: String) -> AppResult<String> {
    use base64::Engine;
    let raw = path.trim().trim_start_matches("file:///").trim_start_matches("file://");
    let p = std::path::Path::new(raw).canonicalize().map_err(|_| AppError::Invalid("That image is gone.".into()))?;
    let db = app.state::<Db>();
    let data = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    let mut roots: Vec<std::path::PathBuf> = ["images", "attachments", "note-files", "outputs"].iter().filter_map(|d| data.join(d).canonicalize().ok()).collect();
    roots.extend(crate::actions::grants(&db).into_iter().filter_map(|g| std::path::PathBuf::from(g).canonicalize().ok()));
    if !roots.iter().any(|r| p.starts_with(r)) {
        return Err(AppError::Invalid("Only images in Omnex's own folders or folders you allowed can be shown here.".into()));
    }
    // The file name only: Windows canonical paths start with a verbatim prefix that holds a '?',
    // which image_mime treats as the start of a URL query.
    let fname = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mime = image_mime(&fname).ok_or_else(|| AppError::Invalid("That file isn't an image.".into()))?;
    let meta = std::fs::metadata(&p)?;
    if meta.len() > 25 * 1024 * 1024 {
        return Err(AppError::Invalid("That image is too large to show (25 MB limit).".into()));
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(std::fs::read(&p)?)))
}

/// Image type from a file name or URL path (pure, for tests).
pub fn image_mime(name: &str) -> Option<&'static str> {
    let n = name.split(['?', '#']).next().unwrap_or("").to_ascii_lowercase();
    let ext = n.rsplit('.').next().unwrap_or("");
    Some(match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => return None, // SVG can carry scripts; shown through the artifact preview instead
        _ => return None,
    })
}

/// 5.9: a web image in an AI answer, fetched by Omnex (the window itself never loads remote images).
/// Respects the offline switch and Settings → Chat → "Show web images"; 15 MB limit; images only.
#[tauri::command]
pub async fn image_fetch(app: AppHandle, url: String) -> AppResult<String> {
    use base64::Engine;
    let db = app.state::<Db>();
    if crate::gateway::offline(&db) {
        return Err(AppError::Invalid("Offline mode is on, so web images aren't loaded.".into()));
    }
    if db.setting_get("chat.webImages")?.as_deref() == Some("0") {
        return Err(AppError::Invalid("Web images are off (Settings → Chat).".into()));
    }
    let u = reqwest::Url::parse(&url).map_err(|_| AppError::Invalid("That isn't a web address.".into()))?;
    if u.scheme() != "https" && u.scheme() != "http" {
        return Err(AppError::Invalid("Only web images can be loaded.".into()));
    }
    // 5.12 (CHAT-05): public hosts only (resolved and checked, redirects checked per hop), so an answer
    // can't make Omnex reach this PC, the LAN or the cloud metadata address.
    let resp = crate::research::public_get(u.as_str(), std::time::Duration::from_secs(20)).await.map_err(|e| AppError::Invalid(format!("Couldn't load the image: {e}")))?;
    if !resp.status().is_success() {
        return Err(AppError::Invalid(format!("The image didn't load ({}).", resp.status())));
    }
    let ctype = resp.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
    let mime = match ctype.split(';').next().unwrap_or("").trim() {
        m @ ("image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/bmp") => m.to_string(),
        _ => return Err(AppError::Invalid("That link isn't a picture.".into())),
    };
    if resp.content_length().is_some_and(|n| n > 15 * 1024 * 1024) {
        return Err(AppError::Invalid("That image is too large (15 MB limit).".into()));
    }
    let bytes = resp.bytes().await.map_err(|e| AppError::Invalid(e.to_string()))?;
    if bytes.len() > 15 * 1024 * 1024 {
        return Err(AppError::Invalid("That image is too large (15 MB limit).".into()));
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}
