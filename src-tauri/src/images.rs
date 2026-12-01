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

fn dir(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("images");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

fn local_url(db: &Db) -> AppResult<String> {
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
}

#[tauri::command]
pub async fn image_engines(app: AppHandle) -> AppResult<Engines> {
    let db = app.state::<Db>();
    let cloud = crate::providers::def("openai").and_then(|d| crate::gateway::key_for(&db, d).ok().flatten()).is_some();
    let url = local_url(&db).unwrap_or_else(|_| DEFAULT_LOCAL.into());
    let port = reqwest::Url::parse(&url).ok().and_then(|u| u.port_or_known_default()).unwrap_or(7860);
    Ok(Engines { cloud_ready: cloud, local_ready: crate::installs::port_open(port).await, local_url: url })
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
        _ => return Err(AppError::Invalid("Choose Local or Cloud.".into())),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("The image data was damaged.".into()))?;
    let path = dir(&app)?.join(format!("{}-{}.png", now_ms(), slug(&prompt)));
    std::fs::write(&path, &bytes)?;
    let _ = db.audit("image.generate", &format!("{engine}: {}", prompt.chars().take(80).collect::<String>()));
    Ok(Generated { path: path.display().to_string(), data_url: format!("data:image/png;base64,{}", b64.trim()), engine })
}

/// The newest generated images (as data URLs for display).
#[tauri::command]
pub fn image_recent(app: AppHandle, limit: Option<usize>) -> AppResult<Vec<Generated>> {
    let mut files: Vec<_> = std::fs::read_dir(dir(&app)?)?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "png")).collect();
    files.sort();
    files.reverse();
    Ok(files
        .into_iter()
        .take(limit.unwrap_or(12).min(24))
        .filter_map(|p| {
            let b = std::fs::read(&p).ok()?;
            Some(Generated { path: p.display().to_string(), data_url: format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)), engine: String::new() })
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
    let engine = if e.local_ready { "local" } else if e.cloud_ready { "cloud" } else {
        return Err(AppError::Invalid("No image engine is ready. Start Stable Diffusion WebUI (or Forge) on this PC, or add an OpenAI key, from the Images page.".into()));
    };
    let g = image_generate(app.clone(), engine.into(), prompt.clone(), "1024x1024".into(), None).await?;
    let db = app.state::<Db>();
    let ex = db.begin_exchange(&conversation_id, Some(&format!("Image: {}", prompt.trim())), &[], "images", engine)?;
    let alt: String = prompt.chars().filter(|c| *c != ']' && *c != '[').take(120).collect();
    db.finish_message(&ex.assistant.id, &format!("![{alt}]({})", g.path), "complete", None)?;
    Ok(())
}

/// 5.8 (N61): an image from Omnex's images folder as a data URL (any other path is refused).
#[tauri::command]
pub fn image_read(app: AppHandle, path: String) -> AppResult<String> {
    use base64::Engine;
    let root = dir(&app)?.canonicalize()?;
    let p = std::path::Path::new(&path).canonicalize().map_err(|_| AppError::Invalid("That image is gone.".into()))?;
    if !p.starts_with(&root) {
        return Err(AppError::Invalid("Only images Omnex made can be shown here.".into()));
    }
    let mime = if p.extension().is_some_and(|x| x == "jpg" || x == "jpeg") { "image/jpeg" } else { "image/png" };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(std::fs::read(&p)?)))
}
