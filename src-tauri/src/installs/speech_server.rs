//! New PC setup: start whisper.cpp's speech server (127.0.0.1:8081) from the whisper.cpp and base.en files
//! the Installs page placed. Captions, lyrics, push-to-talk and voice control's whisper path all send audio
//! to it (speech.rs). Omnex only starts it here when nothing answers on the port; it runs on its own after
//! that (Omnex never stops it), loopback only, with no console window.
//!
//! Model: small.en (q8) when it sits beside base.en in the same folder, else base.en (warm-server bench 2026-12-27,
//! docs/superpowers/specs/2026-12-27-hearing-and-quick-brain.md: small.en 2.1% / 4.7% word errors clean / noisy at
//! 563 ms on the processor, base.en 1.8% / 9.1% at 175 ms; both inside the 0.8 s command budget). English only, 8
//! threads at most.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

use super::voicelab::WHISPER_PORT;

const SERVER: &str = if cfg!(windows) { "whisper-server.exe" } else { "whisper-server" };

/// The server program beside whisper-cli (the official zip ships both) and the model file, both checked.
pub(crate) fn plan(cli: Option<&str>, model: Option<&str>, exists: &dyn Fn(&Path) -> bool) -> Result<(PathBuf, PathBuf), String> {
    let cli = cli.map(PathBuf::from).ok_or("whisper.cpp isn't installed. Install it from Installs → Voice (or the New PC setup list), then try again.")?;
    let server = cli.parent().map(|d| d.join(SERVER)).filter(|p| exists(p)).ok_or("whisper-server wasn't found next to whisper-cli. Install whisper.cpp again from Installs → Voice.")?;
    let model = model.map(PathBuf::from).filter(|p| exists(p)).ok_or("The Whisper base.en model isn't installed. Install it from Installs → Voice, then try again.")?;
    Ok((server, model))
}

/// Better English models, best first, that Omnex uses instead of base.en when one is in base.en's folder.
pub(crate) const BETTER_MODELS: &[&str] = &["ggml-small.en-q8_0.bin", "ggml-small.en-q5_1.bin", "ggml-small.en.bin"];

/// small.en beside base.en when it's there (it hears noisy commands far better), else base.en itself.
pub(crate) fn best_model(base: &Path, exists: &dyn Fn(&Path) -> bool) -> PathBuf {
    base.parent().and_then(|d| BETTER_MODELS.iter().map(|n| d.join(n)).find(|p| exists(p))).unwrap_or_else(|| base.to_path_buf())
}

/// Loopback only, on the port Omnex expects, English, up to 8 threads.
pub(crate) fn args(model: &Path, threads: usize) -> Vec<String> {
    let t = threads.clamp(1, 8).to_string();
    vec!["-m".into(), model.display().to_string(), "--host".into(), "127.0.0.1".into(), "--port".into(), WHISPER_PORT.to_string(), "-t".into(), t, "-l".into(), "en".into()]
}

#[tauri::command]
pub async fn speech_server_start(app: AppHandle) -> AppResult<String> {
    if super::port_open(WHISPER_PORT).await {
        return Ok(format!("The speech server is already running on 127.0.0.1:{WHISPER_PORT}."));
    }
    let (list, _) = super::downloads::statuses(&app.state::<Db>()).await;
    let path = |id: &str| list.iter().find(|s| s.id == id && s.installed == Some(true)).and_then(|s| s.path.clone());
    let (server, base) = plan(path("whisper-cpp").as_deref(), path("whisper-base-en").as_deref(), &|p: &Path| p.is_file()).map_err(AppError::Invalid)?;
    let model = best_model(&base, &|p: &Path| p.is_file());
    let threads = std::thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(4);
    let mut c = std::process::Command::new(&server);
    c.args(args(&model, threads)).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(d) = server.parent() {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start the speech server: {e}")))?;
    let _ = app.state::<Db>().audit("speech.server.start", &format!("{} {}", server.display(), model.display()));
    for _ in 0..20 {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        if super::port_open(WHISPER_PORT).await {
            return Ok(format!("The speech server is running on 127.0.0.1:{WHISPER_PORT}."));
        }
    }
    Ok("The speech server is starting. It can take a few more seconds to load the model.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_the_server_beside_whisper_cli_with_the_model() {
        let dir = if cfg!(windows) { r"G:\Tools\whisper.cpp\bin" } else { "/tools/whisper.cpp/bin" };
        let cli = Path::new(dir).join(if cfg!(windows) { "whisper-cli.exe" } else { "whisper-cli" });
        let model = Path::new(dir).parent().unwrap().join("models").join("ggml-base.en.bin");
        let server = Path::new(dir).join(SERVER);
        let all = |p: &Path| p == server || p == model;
        let (s, m) = plan(cli.to_str(), model.to_str(), &all).unwrap();
        assert_eq!((s, m.clone()), (server.clone(), model.clone()));
        assert_eq!(args(&m, 8), vec!["-m".to_string(), m.display().to_string(), "--host".into(), "127.0.0.1".into(), "--port".into(), "8081".into(), "-t".into(), "8".into(), "-l".into(), "en".into()]);
        assert_eq!(args(&m, 16)[7], "8", "8 threads at most");
        assert_eq!(args(&m, 0)[7], "1");
        // Each missing piece says what to install.
        assert!(plan(None, model.to_str(), &all).unwrap_err().contains("whisper.cpp isn't installed"));
        assert!(plan(cli.to_str(), None, &all).unwrap_err().contains("base.en"));
        assert!(plan(cli.to_str(), model.to_str(), &|p: &Path| p == model).unwrap_err().contains("whisper-server"));
    }

    #[test]
    fn uses_small_en_beside_base_en_when_it_is_there() {
        let dir = if cfg!(windows) { r"G:\Tools\whisper.cpp\models" } else { "/tools/whisper.cpp/models" };
        let base = Path::new(dir).join("ggml-base.en.bin");
        let small = Path::new(dir).join("ggml-small.en-q8_0.bin");
        assert_eq!(best_model(&base, &|p: &Path| p == base), base, "only base.en: base.en");
        assert_eq!(best_model(&base, &|p: &Path| p == base || p == small), small);
        let plain = Path::new(dir).join("ggml-small.en.bin");
        assert_eq!(best_model(&base, &|p: &Path| p == plain || p == small), small, "q8 first");
        assert_eq!(best_model(&base, &|p: &Path| p == plain), plain);
    }
}
