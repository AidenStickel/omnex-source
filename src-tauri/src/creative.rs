//! 5.9: creative studio. Edit pictures with AI, upscale them, make music and make video.
//! - Edit: your local Stable Diffusion (img2img, free and private) or OpenAI image edit (your key).
//! - Upscale 2x/4x: your local Stable Diffusion's Real-ESRGAN upscaler (free, on this PC).
//! - Music: ElevenLabs Music with your ElevenLabs key (Voice Studio's account).
//! - Video: OpenAI Sora with your OpenAI key. It renders in the background; Omnex waits for it.
//!
//! Cloud tools are off in offline mode and their prompts pass the privacy firewall. Results land in
//! Omnex's images or voice folder, or `videos` for video.

use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    pub path: String,
    /// A data URL for pictures and short audio; empty for video (played from the file).
    pub data_url: String,
}

fn cloud_ok(db: &Db, prompt: &str, allow: bool) -> AppResult<()> {
    if crate::gateway::offline(db) {
        return Err(err("Offline mode is on. Use the local tools, or turn offline mode off."));
    }
    if !allow && !crate::firewall::scan(prompt).is_empty() {
        return Err(err("PRIVACY_CONSENT_REQUIRED: The prompt contains sensitive data. Remove it or confirm to send it anyway."));
    }
    Ok(())
}

fn openai_key(db: &Db) -> AppResult<String> {
    let def = crate::providers::def("openai").ok_or_else(|| err("OpenAI isn't available."))?;
    crate::gateway::key_for(db, def)?.ok_or_else(|| err("Add an OpenAI API key in AI & Setup → Connections first."))
}

/// A picture from Omnex's folders or a folder you allowed (same rule as showing images).
fn read_picture(app: &AppHandle, path: &str) -> AppResult<Vec<u8>> {
    let data_url = crate::images::image_read(app.clone(), path.to_string())?;
    let b64 = data_url.split_once(',').map(|x| x.1).unwrap_or("");
    base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| err("That picture couldn't be read."))
}

fn save_png(app: &AppHandle, label: &str, b64: &str) -> AppResult<Made> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| err("The picture data was damaged."))?;
    let path = crate::images::dir(app)?.join(format!("{}-{}.png", now_ms(), crate::images::slug(label)));
    std::fs::write(&path, &bytes)?;
    Ok(Made { path: path.display().to_string(), data_url: format!("data:image/png;base64,{}", b64.trim()) })
}

/// Edits a picture: "local" (Stable Diffusion img2img) or "cloud" (OpenAI image edit).
#[tauri::command]
pub async fn image_edit(app: AppHandle, path: String, prompt: String, engine: String, strength: Option<f64>, allow_sensitive: Option<bool>) -> AppResult<Made> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() || prompt.len() > 4000 {
        return Err(err("Say how to change the picture."));
    }
    let src = read_picture(&app, &path)?;
    let db = app.state::<Db>();
    let b64 = match engine.as_str() {
        "local" => {
            let url = crate::images::local_url(&db)?;
            let body = json!({
                "init_images": [base64::engine::general_purpose::STANDARD.encode(&src)],
                "prompt": prompt, "steps": 25, "denoising_strength": strength.unwrap_or(0.55).clamp(0.05, 0.95),
            });
            let r = crate::providers::http().post(format!("{url}/sdapi/v1/img2img")).json(&body).timeout(Duration::from_secs(600)).send().await.map_err(|_| err(format!("No local image server answered at {url}. Start Stable Diffusion WebUI or Forge with --api.")))?;
            if !r.status().is_success() {
                return Err(err(format!("The local image server answered {}.", r.status())));
            }
            let v: Value = r.json().await.map_err(|e| err(e.to_string()))?;
            v["images"][0].as_str().ok_or_else(|| err("The local image server returned no picture."))?.to_string()
        }
        "cloud" => {
            cloud_ok(&db, &prompt, allow_sensitive.unwrap_or(false))?;
            let key = openai_key(&db)?;
            let part = reqwest::multipart::Part::bytes(src).file_name("image.png").mime_str("image/png").map_err(|e| err(e.to_string()))?;
            let form = reqwest::multipart::Form::new().text("model", "gpt-image-1").text("prompt", prompt.clone()).part("image", part);
            let r = crate::providers::http().post("https://api.openai.com/v1/images/edits").bearer_auth(key).multipart(form).timeout(Duration::from_secs(300)).send().await.map_err(|e| err(format!("Couldn't reach OpenAI: {e}")))?;
            let status = r.status();
            let v: Value = r.json().await.unwrap_or(json!({}));
            if !status.is_success() {
                return Err(err(v["error"]["message"].as_str().map(String::from).unwrap_or_else(|| format!("OpenAI answered {status}."))));
            }
            v["data"][0]["b64_json"].as_str().ok_or_else(|| err("OpenAI returned no picture."))?.to_string()
        }
        _ => return Err(err("Choose Local or Cloud.")),
    };
    let _ = db.audit("image.edit", &format!("{engine}: {}", prompt.chars().take(80).collect::<String>()));
    save_png(&app, &format!("edit {prompt}"), &b64)
}

/// The local upscale request (pure, for tests).
pub fn upscale_body(png_b64: &str, scale: u32) -> Value {
    json!({ "image": png_b64, "upscaling_resize": scale.clamp(2, 4), "upscaler_1": "R-ESRGAN 4x+", "resize_mode": 0 })
}

/// Upscales a picture 2x or 4x with the local Stable Diffusion's Real-ESRGAN.
#[tauri::command]
pub async fn image_upscale(app: AppHandle, path: String, scale: u32) -> AppResult<Made> {
    let src = read_picture(&app, &path)?;
    let db = app.state::<Db>();
    let url = crate::images::local_url(&db)?;
    let body = upscale_body(&base64::engine::general_purpose::STANDARD.encode(&src), scale);
    let r = crate::providers::http().post(format!("{url}/sdapi/v1/extra-single-image")).json(&body).timeout(Duration::from_secs(600)).send().await.map_err(|_| err(format!("Upscaling uses your local Stable Diffusion WebUI or Forge (started with --api) at {url}. It didn't answer.")))?;
    if !r.status().is_success() {
        return Err(err(format!("The local image server answered {}.", r.status())));
    }
    let v: Value = r.json().await.map_err(|e| err(e.to_string()))?;
    let b64 = v["image"].as_str().ok_or_else(|| err("The local image server returned no picture."))?;
    save_png(&app, &format!("upscaled {scale}x"), b64)
}

/// The ElevenLabs Music request (pure, for tests).
pub fn music_body(prompt: &str, seconds: u32) -> Value {
    json!({ "prompt": prompt, "music_length_ms": seconds.clamp(10, 300) * 1000, "model_id": "music_v1" })
}

/// Makes a piece of music from a description (ElevenLabs Music).
#[tauri::command]
pub async fn music_make(app: AppHandle, prompt: String, seconds: Option<u32>, allow_sensitive: Option<bool>) -> AppResult<crate::elevenlabs::Clip> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() || prompt.len() > 2000 {
        return Err(err("Describe the music (style, mood, instruments)."));
    }
    cloud_ok(&app.state::<Db>(), &prompt, allow_sensitive.unwrap_or(false))?;
    let key = crate::elevenlabs::key()?;
    let r = crate::elevenlabs::client(600)?
        .post("https://api.elevenlabs.io/v1/music")
        .header("xi-api-key", key)
        .json(&music_body(&prompt, seconds.unwrap_or(30)))
        .send()
        .await
        .map_err(crate::elevenlabs::net)?;
    let status = r.status();
    if !status.is_success() {
        let v: Value = r.json().await.unwrap_or(json!({}));
        let m = v["detail"]["message"].as_str().or(v["detail"].as_str()).map(String::from).unwrap_or_else(|| format!("ElevenLabs answered {status}."));
        return Err(err(m));
    }
    let mime = r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("audio/mpeg").to_string();
    let bytes = r.bytes().await.map_err(crate::elevenlabs::net)?;
    crate::elevenlabs::keep(&app, "music", &prompt, &bytes, &mime)
}

/// The Sora request (pure, for tests).
pub fn video_body(prompt: &str, seconds: u32, size: &str) -> Value {
    let secs = match seconds { s if s <= 4 => "4", s if s <= 8 => "8", _ => "12" };
    let size = if ["1280x720", "720x1280"].contains(&size) { size } else { "1280x720" };
    json!({ "model": "sora-2", "prompt": prompt, "seconds": secs, "size": size })
}

/// Makes a short video (OpenAI Sora). Waits up to 10 minutes for it to render.
#[tauri::command]
pub async fn video_make(app: AppHandle, prompt: String, seconds: Option<u32>, size: Option<String>, allow_sensitive: Option<bool>) -> AppResult<Made> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() || prompt.len() > 4000 {
        return Err(err("Describe the video."));
    }
    let db = app.state::<Db>();
    cloud_ok(&db, &prompt, allow_sensitive.unwrap_or(false))?;
    let key = openai_key(&db)?;
    let http = crate::providers::http();
    let r = http.post("https://api.openai.com/v1/videos").bearer_auth(&key).json(&video_body(&prompt, seconds.unwrap_or(8), size.as_deref().unwrap_or(""))).timeout(Duration::from_secs(60)).send().await.map_err(|e| err(format!("Couldn't reach OpenAI: {e}")))?;
    let status = r.status();
    let v: Value = r.json().await.unwrap_or(json!({}));
    if !status.is_success() {
        return Err(err(v["error"]["message"].as_str().map(String::from).unwrap_or_else(|| format!("OpenAI answered {status}."))));
    }
    let id = v["id"].as_str().ok_or_else(|| err("OpenAI didn't start the video."))?.to_string();
    let deadline = std::time::Instant::now() + Duration::from_secs(600);
    loop {
        tokio::time::sleep(Duration::from_secs(8)).await;
        let s: Value = http.get(format!("https://api.openai.com/v1/videos/{id}")).bearer_auth(&key).send().await.map_err(|e| err(e.to_string()))?.json().await.unwrap_or(json!({}));
        match s["status"].as_str().unwrap_or("") {
            "completed" => break,
            "failed" => return Err(err(s["error"]["message"].as_str().unwrap_or("The video failed to render.").to_string())),
            _ if std::time::Instant::now() > deadline => return Err(err("The video is taking longer than 10 minutes. Try a shorter one.")),
            _ => {}
        }
    }
    let bytes = http.get(format!("https://api.openai.com/v1/videos/{id}/content")).bearer_auth(&key).send().await.map_err(|e| err(e.to_string()))?.bytes().await.map_err(|e| err(e.to_string()))?;
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("videos");
    std::fs::create_dir_all(&d)?;
    let path = d.join(format!("{}-{}.mp4", now_ms(), crate::images::slug(&prompt)));
    std::fs::write(&path, &bytes)?;
    let _ = db.audit("video.make", &prompt.chars().take(80).collect::<String>());
    Ok(Made { path: path.display().to_string(), data_url: String::new() })
}

/// Opens a made file (video, music) with its usual app.
#[tauri::command]
pub fn creative_open(app: AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let data = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?;
    let p = std::path::Path::new(&path).canonicalize().map_err(|_| err("That file is gone."))?;
    let ok = ["videos", "images", "voice"].iter().filter_map(|d| data.join(d).canonicalize().ok()).any(|r| p.starts_with(r));
    if !ok {
        return Err(err("That file isn't one Omnex made."));
    }
    app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| err(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_are_built_safely() {
        assert_eq!(upscale_body("x", 9)["upscaling_resize"], 4);
        assert_eq!(upscale_body("x", 1)["upscaling_resize"], 2);
        assert_eq!(music_body("lofi", 5)["music_length_ms"], 10_000);
        assert_eq!(music_body("lofi", 999)["music_length_ms"], 300_000);
        assert_eq!(video_body("cat", 3, "nope")["seconds"], "4");
        assert_eq!(video_body("cat", 20, "720x1280")["size"], "720x1280");
        assert_eq!(video_body("cat", 8, "")["size"], "1280x720");
    }
}
