//! The real fetchers: LM Studio and Ollama download through their own APIs (local_center.rs, which
//! LM Studio's `lms get` and `ollama pull` use too); Omnex's own models go through the Installs
//! verified-download pipeline (official URL, resume, size + SHA-256 check, safe unpack).

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::Value;
use tauri::{AppHandle, Manager};

use super::catalog::{Model, Source};
use super::download::{Fetched, Fetcher, bundle, file_item};
use crate::installs::downloads::{self as dl, Item};
use crate::server::install::Progress;
use crate::storage::Db;
use crate::voice_tts::Bundle;

pub struct RealFetcher {
    pub app: AppHandle,
    pub base: PathBuf,
}

/// Downloads `url` into `part` from byte `have` (resumes when the server allows), official hosts only.
async fn fetch_file(url: &'static str, part: PathBuf, have: u64, total: u64, on: &(dyn Fn(u64, u64) + Sync)) -> Result<(), String> {
    let mut req = crate::providers::http().get(url).timeout(Duration::from_secs(3 * 3600));
    if have > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let r = req.send().await.map_err(|e| format!("couldn't reach the download: {e}"))?;
    if !r.url().host_str().is_some_and(dl::allowed_host) {
        return Err("the download was sent somewhere other than the official site".into());
    }
    if !r.status().is_success() {
        return Err(format!("the site answered {}", r.status()));
    }
    let resumed = r.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let mut f = tokio::fs::OpenOptions::new().create(true).write(true).append(resumed).truncate(!resumed).open(&part).await.map_err(|e| e.to_string())?;
    let mut got = if resumed { have } else { 0 };
    crate::dltrack::skip(got);
    let mut last = got;
    let mut stream = r.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("the download stopped: {e}"))?;
        crate::dltrack::add(chunk.len() as u64).await?;
        got += chunk.len() as u64;
        if got > total {
            drop(f);
            let _ = tokio::fs::remove_file(&part).await;
            return Err("the download is bigger than the official file, so it was deleted".into());
        }
        tokio::io::AsyncWriteExt::write_all(&mut f, &chunk).await.map_err(|e| e.to_string())?;
        if got - last > 2_000_000 {
            last = got;
            on(got, total);
        }
    }
    tokio::io::AsyncWriteExt::flush(&mut f).await.map_err(|e| e.to_string())?;
    on(got, total);
    Ok(())
}

fn tar_exe() -> PathBuf {
    if cfg!(windows) {
        std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| r"C:\Windows".into()).join(r"System32\tar.exe")
    } else {
        PathBuf::from("/usr/bin/tar")
    }
}

async fn untar(archive: PathBuf, dest: PathBuf) -> Result<(), String> {
    let mut c = crate::server::cmd::command(&tar_exe(), &crate::voice_tts::tar_args(&archive, &dest));
    let r = tokio::time::timeout(Duration::from_secs(30 * 60), c.output()).await.map_err(|_| "unpacking took too long".to_string())?.map_err(|e| e.to_string())?;
    if r.status.success() { Ok(()) } else { Err(format!("unpacking failed: {}", String::from_utf8_lossy(&r.stderr).lines().last().unwrap_or(""))) }
}

fn quiet(_: Progress) {}

/// A checksum mismatch is a finished download that failed the check, not a network error.
fn checked(r: Result<(), String>, note: &str) -> Result<Fetched, String> {
    match r {
        Ok(()) => Ok(Fetched { verified: true, note: note.into() }),
        Err(e) if e.contains("SHA-256") || e.contains("expected") => Ok(Fetched { verified: false, note: e }),
        Err(e) => Err(e),
    }
}

impl RealFetcher {
    async fn tarball(&self, b: &'static Bundle, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String> {
        let folder = crate::installs::place::join_folder(&self.base, b.folder);
        let total = b.file.size;
        let r = crate::voice_tts::install_with(b, &folder, |url, part| async move { fetch_file(url, part, 0, total, on).await }, untar, &quiet).await.map(|_| ());
        if r.is_ok() && b.id.starts_with("voice-kokoro") {
            let _ = self.app.state::<Db>().setting_set(crate::voice_tts::DIR_SETTING, &self.base.display().to_string());
        }
        checked(r, "Checked against the official SHA-256 and unpacked.")
    }

    async fn files(&self, i: &'static Item, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String> {
        let dest = dl::target(&self.base, i);
        let total = i.files.iter().map(|f| f.size).sum::<u64>();
        let r = dl::install_with(i, &dest, |url, part, have| fetch_file(url, part, have, total.max(have + 1), on), &quiet).await;
        if let Ok(placed) = &r {
            let rec = dl::Record { how: dl::How::Download, folder: dest.display().to_string(), files: placed.iter().map(|p| p.display().to_string()).collect(), at: dl::chrono_now() };
            let _ = dl::remember(&self.app.state::<Db>(), i.id, rec);
        }
        checked(r.map(|_| ()), "Checked against the official SHA-256.")
    }

    async fn runtime(&self, provider: &str, model: &str, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String> {
        let id = crate::local_center::local_download_start(self.app.clone(), provider.into(), model.into()).map_err(|e| e.to_string())?;
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let list = serde_json::to_value(crate::local_center::local_downloads(self.app.state::<Db>())).unwrap_or(Value::Null);
            let Some(j) = list.as_array().and_then(|a| a.iter().find(|j| j["id"] == id.as_str())).cloned() else { return Err("the download disappeared".into()) };
            on(j["completed"].as_u64().unwrap_or(0), j["total"].as_u64().unwrap_or(0));
            match j["status"].as_str().unwrap_or("") {
                "completed" => return Ok(Fetched { verified: true, note: format!("{} checked its download.", if provider == "ollama" { "Ollama" } else { "LM Studio" }) }),
                "failed" | "cancelled" => return Err(j["detail"].as_str().unwrap_or("failed").to_string()),
                _ => {}
            }
        }
    }
}

impl Fetcher for RealFetcher {
    async fn fetch(&self, m: &Model, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String> {
        match m.source {
            Source::Lmstudio => self.runtime("lmstudio", &m.reference, on).await,
            Source::Ollama => self.runtime("ollama", &m.reference, on).await,
            Source::Huggingface => Err("open it on the Hugging Face page to download it".into()),
            Source::Omnex => {
                let id = m.download.clone().or_else(|| m.install.clone()).unwrap_or_default();
                let spec = |total: u64| crate::dltrack::sources::model_slot(&m.id, &m.name, total, &destination(&self.base, m));
                if let Some(b) = bundle(&id).or_else(|| crate::voice_tts::bundle(&id)) {
                    crate::dltrack::track(spec(b.file.size), self.tarball(b, on)).await
                } else if let Some(i) = file_item(&id).or_else(|| dl::item(&id)) {
                    crate::dltrack::track(spec(i.files.iter().map(|f| f.size).sum()), self.files(i, on)).await
                } else {
                    Err("Omnex can't download this one by itself yet".into())
                }
            }
        }
    }
}

/// Where a model's files go (for the question before downloading).
pub fn destination(base: &Path, m: &Model) -> String {
    let id = m.download.clone().or_else(|| m.install.clone()).unwrap_or_default();
    match m.source {
        Source::Lmstudio => "LM Studio's models folder".into(),
        Source::Ollama => "Ollama's models folder".into(),
        Source::Huggingface => "the Hugging Face page".into(),
        Source::Omnex => {
            if let Some(b) = bundle(&id).or_else(|| crate::voice_tts::bundle(&id)) {
                crate::installs::place::join_folder(base, b.folder).display().to_string()
            } else if let Some(i) = file_item(&id).or_else(|| dl::item(&id)) {
                dl::target(base, i).display().to_string()
            } else {
                String::new()
            }
        }
    }
}
