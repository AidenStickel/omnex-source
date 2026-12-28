//! The real installer, brain and web for the one-press run (the tests use fakes). Every piece reuses what Omnex
//! already has: Ollama pulls through local_center (tracked in the Downloads bar, Ollama's own folder), model slots'
//! verified downloads + tests for hearing, speaking and eyes, the Library's checked downloads, and Ollama's chat API
//! for the speed + logic test.

use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::logic::{self, Brain, BrainTest};
use super::online::Web;
use super::run::Installer;
use super::store::Run;
use crate::storage::{Db, now_ms};

pub(crate) struct Real {
    pub app: AppHandle,
}

impl Real {
    fn ollama(&self) -> Result<String, String> {
        crate::local_center::base(&self.app.state::<Db>(), "ollama").map_err(|e| e.to_string())
    }
}

/// Ollama's `/api/tags` lists this tag ("bge-m3" matches "bge-m3:latest").
pub fn tags_have(tags: &Value, tag: &str) -> bool {
    let want = super::curated::normalize_tag(tag);
    tags["models"].as_array().is_some_and(|a| a.iter().any(|m| m["name"].as_str().is_some_and(|n| super::curated::normalize_tag(n) == want)))
}

/// Tokens a second from an Ollama `/api/chat` answer (eval_count over eval_duration in ns).
pub fn tok_s(v: &Value) -> f32 {
    let n = v["eval_count"].as_f64().unwrap_or(0.0);
    let ns = v["eval_duration"].as_f64().unwrap_or(0.0);
    if ns > 0.0 { (n / (ns / 1e9)) as f32 } else { 0.0 }
}

impl Installer for Real {
    async fn has(&self, tag: &str) -> bool {
        let Ok(b) = self.ollama() else { return false };
        let Ok(r) = crate::providers::http().get(format!("{b}/api/tags")).timeout(Duration::from_secs(5)).send().await else { return false };
        r.json::<Value>().await.is_ok_and(|v| tags_have(&v, tag))
    }

    async fn pull(&self, tag: &str) -> Result<(), String> {
        let mut waited = 0u64;
        let id = loop {
            match crate::local_center::local_download_start(self.app.clone(), "ollama".into(), tag.into()) {
                Ok(id) => break id,
                // Another Ollama download is running (maybe the owner's own): wait for it, up to 12 hours.
                Err(e) if e.to_string().contains("active download") && waited < 12 * 3600 => {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    waited += 5;
                }
                Err(e) => return Err(e.to_string()),
            }
        };
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            match crate::local_center::download_status(&id).as_deref() {
                Some("completed") => return Ok(()),
                Some("starting" | "downloading") => {}
                Some(other) => return Err(format!("the download {other}")),
                None => return Err("the download disappeared".into()),
            }
        }
    }

    async fn slot(&self, slot: &str, model: &str) -> Result<String, String> {
        let s = crate::model_slots::Slot::parse(slot).ok_or_else(|| format!("unknown slot {slot}"))?;
        crate::model_slots::service::setup_slot(&self.app, s, model).await
    }

    async fn library(&self, reference: &str) -> Result<String, String> {
        let (name, flavour) = reference.split_once('|').ok_or("unknown archive")?;
        let db = self.app.state::<Db>();
        let book = crate::library::find_book(&db, name, flavour).await.map_err(|e| e.to_string())?.ok_or_else(|| format!("{name} ({flavour}) isn't in the Kiwix catalog right now"))?;
        let title = book.title.clone();
        let bytes = book.bytes;
        let file = crate::library::library_download(self.app.clone(), book).await.map_err(|e| e.to_string())?;
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            match crate::library::job_status(&file) {
                Some((s, _)) if s == "done" => return Ok(format!("{title} ({}) is in your Library.", super::pick::gb_u64(bytes / 1_048_576))),
                Some((s, d)) if s == "failed" => return Err(if d.is_empty() { "the download failed".into() } else { d }),
                Some((s, _)) if s == "paused" => return Err("the download was paused (resume it on the Downloads page)".into()),
                Some(_) => {}
                None => return Err("the download disappeared".into()),
            }
        }
    }

    fn get(&self, key: &str) -> Option<String> {
        self.app.state::<Db>().setting_get(key).ok().flatten()
    }

    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        let db = self.app.state::<Db>();
        db.setting_set(key, value).map_err(|e| e.to_string())?;
        let _ = db.audit("onepress.setting", &format!("{key} = {value}"));
        Ok(())
    }

    async fn test(&self, tag: &str) -> BrainTest {
        let t = logic::test_brain(self, tag, now_ms()).await;
        let _ = super::store::remember_test(&self.app.state::<Db>(), &format!("ollama:{}", super::curated::normalize_tag(tag)), &t);
        t
    }

    async fn delete(&self, tag: &str) -> Result<(), String> {
        let b = self.ollama()?;
        let r = crate::providers::http().delete(format!("{b}/api/delete")).json(&json!({ "model": tag })).timeout(Duration::from_secs(30)).send().await.map_err(|e| e.to_string())?;
        if !r.status().is_success() {
            return Err(format!("Ollama answered {}", r.status()));
        }
        let _ = self.app.state::<Db>().audit("onepress.delete", tag);
        Ok(())
    }

    async fn image_engine(&self) -> Option<String> {
        if crate::installs::port_open(8188).await {
            Some("ComfyUI".into())
        } else if crate::installs::port_open(7860).await {
            Some("Forge / Stable Diffusion WebUI".into())
        } else {
            None
        }
    }

    fn report(&self, run: &Run) {
        super::service::progress(&self.app, run);
    }
}

impl Brain for Real {
    async fn chat(&self, model: &str, user: &str, max_tokens: u32) -> Result<(String, f32), String> {
        let b = self.ollama()?;
        let body = json!({ "model": model, "messages": [{ "role": "user", "content": user }], "stream": false, "think": false, "options": { "num_predict": max_tokens, "temperature": 0 } });
        let r = crate::providers::http().post(format!("{b}/api/chat")).json(&body).timeout(Duration::from_secs(900)).send().await.map_err(|_| "Ollama didn't answer".to_string())?;
        if !r.status().is_success() {
            return Err(format!("Ollama answered {}", r.status()));
        }
        let v: Value = r.json().await.map_err(|e| e.to_string())?;
        Ok((v["message"]["content"].as_str().unwrap_or("").to_string(), tok_s(&v)))
    }
}

/// Public pages only: plain GETs with Omnex's generic user agent, no cookies, no personal data, 3 MB at most.
pub(crate) struct Net;

impl Web for Net {
    async fn text(&self, url: &str) -> Option<String> {
        let r = crate::providers::http().get(url).timeout(Duration::from_secs(15)).send().await.ok()?;
        if !r.status().is_success() {
            return None;
        }
        let b = r.bytes().await.ok()?;
        (b.len() <= 3 * 1024 * 1024).then(|| String::from_utf8_lossy(&b).into_owned())
    }
}
