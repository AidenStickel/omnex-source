//! Installs page (release 5.2): detects the optional and required software
//! Omnex works with. Read-only: it looks for programs, asks them for their
//! version (short timeout, no console window) and checks whether background
//! services are running. Nothing is downloaded or installed from here; the
//! page links to each official download page.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::AppHandle;

use crate::error::{AppError, AppResult};

/// The owner's game and app tools (engines, SDKs, editors, design and audio).
pub(crate) mod maker;
/// Where an app gets installed (the install dialog) and winget installs into that folder.
pub(crate) mod place;
/// Verified downloads Omnex places itself (local voice tools, RustDesk), their detection, move and uninstall.
pub(crate) mod downloads;
/// The voice lab's servers and the running-services list.
pub(crate) mod voicelab;
/// Pause and cancel for a download in progress, Show folder and running services' memory (Launcher look).
pub(crate) mod jobs;
/// Coding agents Omnex installs with npm from a fixed list (OpenCode, Pi, Gemini CLI, Codex CLI).
pub(crate) mod npm;
/// Starts whisper.cpp's speech server (127.0.0.1:8081) from the files the Installs page placed.
pub(crate) mod speech_server;

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstallStatus {
    pub id: String,
    /// None when this computer can't tell (the phone app).
    pub installed: Option<bool>,
    /// Some(..) for things that run in the background (servers, VPN, Docker).
    pub running: Option<bool>,
    pub version: Option<String>,
    pub path: Option<String>,
    pub detail: Option<String>,
    /// False when the item does not apply to this operating system.
    pub applies: bool,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}
fn env_dir(var: &str, rel: &str) -> Option<PathBuf> {
    std::env::var_os(var).map(|v| PathBuf::from(v).join(rel))
}

/// Looks for the first matching program in PATH plus known install folders.
pub(crate) fn find(names: &[&str], extra: &[Option<PathBuf>]) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).filter(|p| p.is_absolute()).collect())
        .unwrap_or_default();
    dirs.extend(extra.iter().flatten().cloned());
    for d in &dirs {
        for n in names {
            let p = d.join(n);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn exe(name: &str) -> Vec<String> {
    if cfg!(windows) { vec![format!("{name}.exe"), format!("{name}.cmd")] } else { vec![name.to_string()] }
}

/// First line of `<program> <args>` output, bounded and with a timeout.
async fn first_line(program: &Path, args: &[&str]) -> Option<String> {
    let mut c = tokio::process::Command::new(program);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)]
    {
        c.creation_flags(0x0800_0000);
    }
    let out = tokio::time::timeout(Duration::from_secs(6), c.output()).await.ok()?.ok()?;
    let text = if out.stdout.is_empty() { out.stderr } else { out.stdout };
    let line = String::from_utf8_lossy(&text).lines().map(str::trim).find(|l| !l.is_empty())?.to_string();
    Some(clean_version(&line))
}

/// "git version 2.47.1.windows.1" → "2.47.1.windows.1"; "v22.11.0" → "22.11.0".
pub(crate) fn clean_version(line: &str) -> String {
    let words: Vec<&str> = line.split_whitespace().collect();
    let pick = words.iter().find(|w| w.trim_start_matches('v').chars().next().is_some_and(|c| c.is_ascii_digit())).copied().unwrap_or(line);
    pick.trim_start_matches('v').trim_end_matches([',', ')']).chars().take(40).collect()
}

pub(crate) async fn port_open(port: u16) -> bool {
    for host in ["127.0.0.1", "::1"] {
        if tokio::time::timeout(Duration::from_millis(600), tokio::net::TcpStream::connect((host, port))).await.is_ok_and(|r| r.is_ok()) {
            return true;
        }
    }
    false
}

/// The port the user set for a local runtime in Connections (default otherwise).
pub(crate) fn runtime_port(app: &AppHandle, provider: &str, default: u16) -> u16 {
    use tauri::Manager;
    crate::local_center::base(&app.state::<crate::storage::Db>(), provider)
        .ok()
        .and_then(|b| reqwest::Url::parse(&b).ok())
        .and_then(|u| u.port_or_known_default())
        .unwrap_or(default)
}

fn status(id: &str) -> InstallStatus {
    InstallStatus { id: id.into(), applies: true, ..Default::default() }
}

async fn program(id: &str, names: &[String], extra: &[Option<PathBuf>], version_args: &[&str]) -> InstallStatus {
    let refs: Vec<&str> = names.iter().map(String::as_str).collect();
    let mut s = status(id);
    match find(&refs, extra) {
        Some(p) => {
            s.installed = Some(true);
            s.version = first_line(&p, version_args).await;
            s.path = Some(p.display().to_string());
        }
        None => s.installed = Some(false),
    }
    s
}

#[cfg(windows)]
async fn webview2() -> InstallStatus {
    // Omnex itself runs on WebView2, so it is installed; read its version if listed.
    let mut s = status("webview2");
    s.installed = Some(true);
    const KEY: &str = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    for root in [format!(r"HKLM\SOFTWARE\WOW6432Node\{KEY}"), format!(r"HKLM\SOFTWARE\{KEY}"), format!(r"HKCU\Software\{KEY}")] {
        let mut c = tokio::process::Command::new("reg.exe");
        c.args(["query", &root, "/v", "pv"]).stdin(std::process::Stdio::null()).creation_flags(0x0800_0000);
        if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(4), c.output()).await {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(v) = text.lines().find(|l| l.contains("REG_SZ")).and_then(|l| l.split_whitespace().last()) {
                s.version = Some(v.to_string());
                break;
            }
        }
    }
    s
}
#[cfg(not(windows))]
async fn webview2() -> InstallStatus {
    InstallStatus { id: "webview2".into(), applies: false, detail: Some("Not needed on macOS: Omnex uses the built-in WebKit.".into()), ..Default::default() }
}

async fn tailscale() -> InstallStatus {
    let mut s = program(
        "tailscale",
        &exe("tailscale"),
        &[env_dir("ProgramFiles", "Tailscale"), Some(PathBuf::from("/Applications/Tailscale.app/Contents/MacOS"))],
        &["version"],
    )
    .await;
    if let Some(p) = s.path.clone() {
        let mut c = tokio::process::Command::new(&p);
        c.args(["status", "--json"]).stdin(std::process::Stdio::null()).kill_on_drop(true);
        #[cfg(windows)]
        {
            c.creation_flags(0x0800_0000);
        }
        let state = tokio::time::timeout(Duration::from_secs(5), c.output())
            .await
            .ok()
            .and_then(|r| r.ok())
            .and_then(|o| serde_json::from_slice::<serde_json::Value>(&o.stdout).ok())
            .and_then(|v| v["BackendState"].as_str().map(str::to_string));
        s.running = Some(state.as_deref() == Some("Running"));
        s.detail = state.map(|st| if st == "Running" { "Connected to your tailnet".to_string() } else { format!("Tailscale is {st}") });
    } else if Path::new("/Applications/Tailscale.app").exists() {
        s.installed = Some(true);
        s.detail = Some("App installed; its command-line tool is not on PATH, so connection state isn't shown.".into());
    }
    s
}

async fn docker() -> InstallStatus {
    let mut s = program(
        "docker",
        &exe("docker"),
        &[env_dir("ProgramFiles", "Docker/Docker/resources/bin"), Some(PathBuf::from("/usr/local/bin")), Some(PathBuf::from("/Applications/Docker.app/Contents/Resources/bin"))],
        &["--version"],
    )
    .await;
    if let Some(p) = s.path.clone() {
        let engine = first_line(Path::new(&p), &["info", "--format", "{{.ServerVersion}}"]).await;
        let up = engine.as_deref().is_some_and(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit()));
        s.running = Some(up);
        s.detail = Some(if up { "Docker engine is running".into() } else { "Docker is installed but its engine isn't running".into() });
    }
    s
}

async fn local_runtime(id: &str, names: &[String], extra: &[Option<PathBuf>], app: Option<PathBuf>, port: u16) -> InstallStatus {
    let mut s = program(id, names, extra, &["--version"]).await;
    if s.installed != Some(true)
        && let Some(a) = app.filter(|a| a.exists())
    {
        s.installed = Some(true);
        s.path = Some(a.display().to_string());
    }
    let up = port_open(port).await;
    s.running = Some(up);
    s.detail = Some(if up { format!("Server answering on localhost:{port}") } else { format!("Server not running on localhost:{port}") });
    s
}

async fn omniroute() -> InstallStatus {
    let mut s = status("omniroute");
    match crate::local_server::omniroute_entry() {
        Some(entry) => {
            s.installed = Some(true);
            // …/node_modules/omniroute/<dist|app>/server.js → …/omniroute/package.json
            let pkg = entry.parent().and_then(Path::parent).map(|d| d.join("package.json"));
            s.version = pkg
                .and_then(|p| std::fs::read(p).ok())
                .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
                .and_then(|v| v["version"].as_str().map(str::to_string));
            s.path = Some(entry.display().to_string());
            s.running = Some(port_open(20128).await);
        }
        None => s.installed = Some(false),
    }
    s
}

/// An npm tool from npm.rs: installed when every program it adds is found (Pi needs pi and pi-acp).
async fn npm_tool(id: &str) -> InstallStatus {
    let Some(p) = npm::package(id) else { return status(id) };
    let mut dirs = npm::global_dirs();
    dirs.push(home().map(|h| h.join(".local/bin")));
    let mut s = program(id, &exe(p.programs[0]), &dirs, &["--version"]).await;
    let missing: Vec<&str> = p.programs[1..].iter().copied().filter(|n| find(&exe(n).iter().map(String::as_str).collect::<Vec<_>>(), &dirs).is_none()).collect();
    if s.installed == Some(true) && !missing.is_empty() {
        s.installed = Some(false);
        s.detail = Some(format!("{} is here but {} is missing. Install again to add it.", p.programs[0], missing.join(", ")));
    }
    s
}

/// Graphics drivers: Omnex can't read the driver version, so these are links to the maker's page.
fn gpu_driver(id: &str) -> InstallStatus {
    InstallStatus { id: id.into(), applies: cfg!(windows), detail: Some("Keep your graphics driver current from the maker's page; Omnex can't tell its version.".into()), ..Default::default() }
}

async fn omnex_mobile(app: &AppHandle) -> InstallStatus {
    use tauri::Manager;
    let mut s = status("omnex-mobile");
    if let Ok(st) = app.state::<crate::storage::Db>().mobile_status() {
        let used = st.accepted + st.rejected + st.waiting > 0;
        s.installed = if used { Some(true) } else { None };
        s.detail = Some(if used {
            "Your phone has sent prompts to this account.".into()
        } else {
            "Install the APK on your Android phone; this computer can't see your phone until it sends a prompt.".into()
        });
    }
    s
}

#[tauri::command]
pub async fn installs_status(app: AppHandle) -> AppResult<Vec<InstallStatus>> {
    let npm = env_dir("APPDATA", "npm");
    let local = |rel: &str| env_dir("LOCALAPPDATA", rel);
    let h = |rel: &str| home().map(|p| p.join(rel));
    let (ollama_n, lms_n, git_n, claude_n, codex_n, node_n) = (exe("ollama"), exe("lms"), exe("git"), exe("claude"), exe("codex"), exe("node"));
    let ollama_x = [local("Programs/Ollama")];
    let lms_x = [h(".lmstudio/bin"), h(".cache/lm-studio/bin")];
    let git_x = [env_dir("ProgramFiles", "Git/cmd")];
    let claude_x = [local("Microsoft/WinGet/Links"), h(".local/bin"), h(".claude/local"), npm.clone()];
    let codex_x = [npm.clone(), h(".local/bin")];
    let node_x = [env_dir("ProgramFiles", "nodejs")];
    let lms_app = local("Programs/LM Studio/LM Studio.exe").filter(|p| p.exists()).or_else(|| Some(PathBuf::from("/Applications/LM Studio.app")));
    let (ollama_port, lms_port) = (runtime_port(&app, "ollama", 11434), runtime_port(&app, "lmstudio", 1234));
    let uv_x = [h(".local/bin"), h(".cargo/bin"), local("Microsoft/WinGet/Links")];
    let uv_n = exe("uv");
    let (oc, gem, pi) = tokio::join!(npm_tool("opencode"), npm_tool("gemini-cli"), npm_tool("pi"));
    let (w, t, o, l, g, cc, cx, n, orr, d, m, tools, uv) = tokio::join!(
        webview2(),
        tailscale(),
        local_runtime("ollama", &ollama_n, &ollama_x, Some(PathBuf::from("/Applications/Ollama.app")), ollama_port),
        local_runtime("lmstudio", &lms_n, &lms_x, lms_app, lms_port),
        program("git", &git_n, &git_x, &["--version"]),
        program("claude-cli", &claude_n, &claude_x, &["--version"]),
        program("codex-cli", &codex_n, &codex_x, &["--version"]),
        program("node", &node_n, &node_x, &["--version"]),
        omniroute(),
        docker(),
        omnex_mobile(&app),
        maker::statuses(),
        program("uv", &uv_n, &uv_x, &["--version"]),
    );
    let mut all = vec![w, t, o, l, g, cc, cx, n, orr, d, m, uv, oc, gem, pi, gpu_driver("gpu-nvidia"), gpu_driver("gpu-amd")];
    all.extend(tools);
    // Local voice generation: whisper.cpp, llama.cpp, Orpheus, SNAC, Chatterbox and the voice lab.
    let (voice, roots) = {
        use tauri::Manager;
        downloads::statuses(&app.state::<crate::storage::Db>()).await
    };
    // Voice control's free natural voice (sherpa-onnx + Kokoro): the folder it was installed to, else the
    // folders the voice tools live in (the owner's tools folder next to the voice lab).
    {
        use tauri::Manager;
        let own = crate::voice_tts::installed(&app.state::<crate::storage::Db>());
        let more = if own.iter().any(|(_, p)| p.is_none()) { downloads::natural_in(&roots) } else { Vec::new() };
        for (id, path) in own {
            let path = path.or_else(|| more.iter().find(|(m, _)| *m == id).and_then(|(_, p)| p.clone()));
            let mut s = status(id);
            s.installed = Some(path.is_some());
            s.path = path;
            all.push(s);
        }
    }
    // Python 3.11 that uv manages (the Chatterbox environment runs on it) counts as Python 3.11.
    let mut voice = voice;
    if let Some(k) = voice.iter().position(|s| s.id == "python311-venv") {
        let v = voice.remove(k);
        if let Some(p) = all.iter_mut().find(|s| s.id == "python311" && s.installed != Some(true) && v.installed == Some(true)) {
            p.installed = Some(true);
            p.version = v.version;
            p.path = v.path;
            p.detail = Some("Found through a Python environment (uv manages this Python).".into());
        }
    }
    all.extend(voice);
    // 5.5: switched-off providers (OmniRoute) aren't offered.
    all.retain(|s| crate::providers::enabled(&s.id));
    jobs::remember_paths(&all);
    Ok(all)
}

/// Opens the official download page for one item. Only these fixed URLs.
pub(crate) fn download_url(id: &str) -> Option<&'static str> {
    Some(match id {
        "webview2" => "https://developer.microsoft.com/microsoft-edge/webview2/",
        "tailscale" => "https://tailscale.com/download",
        "ollama" => "https://ollama.com/download",
        "lmstudio" => "https://lmstudio.ai/download",
        "git" => "https://git-scm.com/downloads",
        "claude-cli" => "https://docs.claude.com/en/docs/claude-code/setup",
        "codex-cli" => "https://github.com/openai/codex",
        "node" => "https://nodejs.org/en/download",
        "omniroute" => "https://github.com/diegosouzapw/OmniRoute",
        "docker" => "https://www.docker.com/products/docker-desktop/",
        "omnex-mobile" => "https://github.com/AidenStickel/Omnex/releases/latest",
        "voice-runtime" => "https://github.com/k2-fsa/sherpa-onnx/releases/tag/v2.0.4",
        "voice-kokoro" => "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
        "voice-kokoro-small" => "https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models",
        "voice-asr-parakeet" => "https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models",
        "voice-asr-live" => "https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models",
        "whisper-cpp" => "https://github.com/ggml-org/whisper.cpp/releases/tag/b5907",
        "whisper-base-en" => "https://huggingface.co/ggerganov/whisper.cpp",
        "llama-cpp" => "https://github.com/ggml-org/llama.cpp/releases/tag/b13707",
        "orpheus-ft" => "https://huggingface.co/unsloth/orpheus-3b-0.1-ft-GGUF",
        "snac-24khz" => "https://huggingface.co/onnx-community/snac_24khz-ONNX",
        "orpheus-pretrained" => "https://huggingface.co/unsloth/orpheus-3b-0.1-pretrained",
        "chatterbox" => "https://github.com/resemble-ai/chatterbox",
        "voicelab" => "https://github.com/canopyai/Orpheus-TTS",
        "rustdesk" => "https://github.com/rustdesk/rustdesk/releases/tag/1.5.5",
        "uv" => "https://docs.astral.sh/uv/getting-started/installation/",
        // New PC setup: coding agents (npm) and graphics drivers (link only).
        "opencode" => "https://opencode.ai/docs/",
        "gemini-cli" => "https://github.com/google-gemini/gemini-cli",
        "pi" => "https://github.com/earendil-works/pi",
        "gpu-nvidia" => "https://www.nvidia.com/en-us/drivers/",
        "gpu-amd" => "https://www.amd.com/en/support/download/drivers.html",
        other => return maker::rule(other).map(|r| r.url),
    })
}

#[tauri::command]
pub fn installs_open(app: AppHandle, id: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let url = download_url(&id).ok_or_else(|| AppError::Invalid("Unknown install.".into()))?;
    app.opener().open_url(url, None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_are_pulled_from_tool_output() {
        assert_eq!(clean_version("git version 2.47.1.windows.1"), "2.47.1.windows.1");
        assert_eq!(clean_version("v22.11.0"), "22.11.0");
        assert_eq!(clean_version("Docker version 27.3.1, build ce12230"), "27.3.1");
        assert_eq!(clean_version("2.1.4 (Claude Code)"), "2.1.4");
        assert_eq!(clean_version("ollama version is 0.12.3"), "0.12.3");
    }

    #[test]
    fn every_item_has_an_https_download_page() {
        for id in ["webview2", "tailscale", "ollama", "lmstudio", "git", "claude-cli", "codex-cli", "node", "omniroute", "docker", "omnex-mobile", "opencode", "gemini-cli", "pi", "gpu-nvidia", "gpu-amd"] {
            assert!(download_url(id).is_some_and(|u| u.starts_with("https://")), "{id}");
        }
        assert!(download_url("https://evil.example").is_none());
    }

    #[test]
    fn finds_programs_in_extra_folders() {
        let dir = std::env::temp_dir().join(format!("omnex-installs-{}", crate::storage::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("omnex-fake-tool.exe"), b"").unwrap();
        assert!(find(&["omnex-fake-tool.exe"], &[Some(dir.clone())]).is_some());
        assert!(find(&["omnex-missing-tool.exe"], &[Some(dir.clone())]).is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[cfg(test)]
mod machine_probe {
    use super::*;
    #[tokio::test]
    #[ignore = "prints what this machine has; run by hand"]
    async fn print_this_machine() {
        let npm = env_dir("APPDATA", "npm");
        let local = |rel: &str| env_dir("LOCALAPPDATA", rel);
        let h = |rel: &str| home().map(|p| p.join(rel));
        for s in [
            webview2().await,
            tailscale().await,
            local_runtime("ollama", &exe("ollama"), &[local("Programs/Ollama")], None, 11434).await,
            local_runtime("lmstudio", &exe("lms"), &[h(".lmstudio/bin")], local("Programs/LM Studio/LM Studio.exe"), 1234).await,
            program("git", &exe("git"), &[env_dir("ProgramFiles", "Git/cmd")], &["--version"]).await,
            program("claude-cli", &exe("claude"), &[local("Microsoft/WinGet/Links"), h(".local/bin"), npm.clone()], &["--version"]).await,
            program("codex-cli", &exe("codex"), std::slice::from_ref(&npm), &["--version"]).await,
            program("node", &exe("node"), &[env_dir("ProgramFiles", "nodejs")], &["--version"]).await,
            omniroute().await,
            docker().await,
        ]
        .into_iter()
        .chain(maker::statuses().await)
        {
            println!("{:<11} installed={:?} running={:?} version={:?} detail={:?}", s.id, s.installed, s.running, s.version, s.detail);
        }
    }
}
