//! How each part of Omnex names its downloads for the tracker (kept here so the big source files only
//! gain a line or two).

use serde_json::json;

use super::Spec;

/// Installs page: a verified download (voice tools, llama.cpp, natural voice) or a winget app.
pub fn installs(id: &str, base: &str) -> Spec {
    use crate::installs::{downloads as dl, place};
    let (name, total, ours) = if let Some(i) = dl::item(id) {
        (i.folder, i.files.iter().map(|f| f.size).sum(), true)
    } else if let Some(b) = crate::voice_tts::bundle(id) {
        (b.folder, b.file.size, true)
    } else {
        (place::package(id).map(|p| p.folder).or(crate::installs::npm::package(id).map(|p| p.name)).unwrap_or(id), 0, false)
    };
    let s = Spec::new("app", "installs", id, name)
        .total(total)
        .retry("installs_install", json!({ "id": id, "base": base, "remember": false }))
        .channel("onProgress")
        .stopped_text(crate::installs::jobs::STOPPED);
    if ours { s } else { s.external() }
}

/// Server page installs (Docker Desktop, Tailscale): winget, Homebrew or the maker's installer.
pub fn server(id: &str, location: Option<&str>) -> Spec {
    let name = if id == "docker" { "Docker Desktop" } else { "Tailscale" };
    Spec::new("app", "installs", id, name).external().retry("server_install", json!({ "id": id, "location": location })).channel("onProgress")
}

/// The setup wizard's engine or model (one verified Installs download each).
pub fn wizard(model: &str, folder: &std::path::Path, item: &crate::installs::downloads::Item, name: &str) -> Spec {
    let total = item.files.iter().map(|f| f.size).sum();
    Spec::new("model", "models", item.id, name).total(total).retry("wizard_download", json!({ "model": model, "folder": folder.display().to_string() })).channel("onProgress")
}

/// A voice-task model Omnex downloads itself (Models page).
pub fn model_slot(id: &str, name: &str, total: u64, dest: &str) -> Spec {
    Spec::new("model", "models", id, name).total(total).dest(dest)
}

/// Ollama or LM Studio pulling a model for Omnex. LM Studio's own download can't be stopped from here.
pub fn runtime(provider: &str, model: &str) -> Spec {
    let who = if provider == "ollama" { "Ollama" } else { "LM Studio" };
    let s = Spec::new("model", "models", format!("{provider}:{model}"), format!("{model} ({who})"))
        .external()
        .retry("local_download_start", json!({ "provider": provider, "model": model }));
    if provider == "ollama" { s } else { s.no_cancel() }
}

/// A Library book (Kiwix .zim). The book itself is the retry argument.
pub fn library(file: &str, title: &str, total: u64, dest: &str, book: serde_json::Value) -> Spec {
    Spec::new("library", "library", file, title).total(total).dest(dest).retry("library_download", json!({ "book": book }))
}

/// Another Omnex version for the version switcher.
pub fn version(version: &str, url: &str) -> Spec {
    Spec::new("update", "versions", version, format!("Omnex {version}")).retry("version_download", json!({ "version": version, "url": url }))
}

/// An Omnex update the updater downloads and installs (signature checked by the updater).
pub fn update(version: &str) -> Spec {
    Spec::new("update", "updater", version, format!("Omnex {version} update")).external()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sources_name_their_downloads_and_how_to_retry() {
        let s = installs("orpheus-ft", "D:/AI");
        assert_eq!((s.kind, s.source, s.pausable), ("app", "installs", true));
        assert_eq!(s.total, Some(2_092_569_120));
        let r = s.retry.unwrap();
        assert_eq!(r.command, "installs_install");
        assert_eq!(r.args, json!({ "id": "orpheus-ft", "base": "D:/AI", "remember": false }));
        assert_eq!(r.channel.as_deref(), Some("onProgress"));
        let w = installs("some-winget-app", "D:/AI");
        assert!(!w.pausable && !w.capped, "winget moves the bytes itself");
        assert!(runtime("ollama", "qwen3:4b").cancellable);
        assert!(!runtime("lmstudio", "x").cancellable, "LM Studio owns its download");
        assert_eq!(version("5.12.0", "u").name, "Omnex 5.12.0");
        assert!(!update("5.13.0").pausable);
    }
}
