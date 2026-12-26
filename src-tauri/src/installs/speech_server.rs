//! New PC setup: start whisper.cpp's speech server (127.0.0.1:8081) from the whisper.cpp and base.en files
//! the Installs page placed. Captions, lyrics, push-to-talk and voice control's whisper path all send audio
//! to it (speech.rs). Omnex only starts it here when nothing answers on the port; it runs on its own after
//! that (Omnex never stops it), loopback only, with no console window.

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

/// Loopback only, on the port Omnex expects.
pub(crate) fn args(model: &Path) -> Vec<String> {
    vec!["-m".into(), model.display().to_string(), "--host".into(), "127.0.0.1".into(), "--port".into(), WHISPER_PORT.to_string()]
}

#[tauri::command]
pub async fn speech_server_start(app: AppHandle) -> AppResult<String> {
    if super::port_open(WHISPER_PORT).await {
        return Ok(format!("The speech server is already running on 127.0.0.1:{WHISPER_PORT}."));
    }
    let (list, _) = super::downloads::statuses(&app.state::<Db>()).await;
    let path = |id: &str| list.iter().find(|s| s.id == id && s.installed == Some(true)).and_then(|s| s.path.clone());
    let (server, model) = plan(path("whisper-cpp").as_deref(), path("whisper-base-en").as_deref(), &|p: &Path| p.is_file()).map_err(AppError::Invalid)?;
    let mut c = std::process::Command::new(&server);
    c.args(args(&model)).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(d) = server.parent() {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start the speech server: {e}")))?;
    let _ = app.state::<Db>().audit("speech.server.start", &server.display().to_string());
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
        assert_eq!(args(&m), vec!["-m".to_string(), m.display().to_string(), "--host".into(), "127.0.0.1".into(), "--port".into(), "8081".into()]);
        // Each missing piece says what to install.
        assert!(plan(None, model.to_str(), &all).unwrap_err().contains("whisper.cpp isn't installed"));
        assert!(plan(cli.to_str(), None, &all).unwrap_err().contains("base.en"));
        assert!(plan(cli.to_str(), model.to_str(), &|p: &Path| p == model).unwrap_err().contains("whisper-server"));
    }
}
