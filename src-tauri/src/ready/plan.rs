//! Ready on open / Close (owner, 2026-12-27): the pure part. Which programs Omnex starts when it opens, how each
//! start command is read from settings, what counts as "already running", which processes are Omnex's own after a
//! start, and what closing Omnex stops. No processes, ports or files are touched here (tests run anywhere).
//! Spec: docs/superpowers/specs/2026-12-27-ready-on-open.md.

use std::path::{Path, PathBuf};

use serde::Serialize;

// ---------- settings ----------

/// This computer's own settings (sync never copies `device.*`: start commands differ per PC and must never
/// arrive from another device).
pub const OPEN: &str = "device.startup.";
pub const CLOSE: &str = "device.shutdown.";

/// Open: the switches (all on by default, owner's answers) and the start commands ("" = found automatically).
#[derive(Debug, Clone, PartialEq)]
pub struct OpenCfg {
    pub on: bool,
    pub speech: bool,
    pub orpheus: bool,
    pub ollama: bool,
    pub preload: bool,
    pub docker: bool,
    pub tailscale: bool,
    pub lights: bool,
    pub speech_cmd: String,
    pub orpheus_model_cmd: String,
    pub orpheus_api_cmd: String,
    pub ollama_cmd: String,
    pub lights_cmd: String,
    /// Argus Talk's quick and smart models (`argus.quickModel` / `argus.hardModel`).
    pub quick_model: String,
    pub smart_model: String,
}

/// Close: what quitting Omnex shuts down (owner's answers: brains, voice, sync, camera, test copy, jobs; lights stay).
#[derive(Debug, Clone, PartialEq)]
pub struct CloseCfg {
    pub on: bool,
    /// The window's X fully quits (no hide).
    pub quit_on_close: bool,
    /// Asks once when a download, build or song is busy.
    pub ask_busy: bool,
    pub ollama: bool,
    pub lmstudio: bool,
    pub voice: bool,
    pub docker: bool,
    pub tailscale: bool,
    pub camera: bool,
    pub test_copy: bool,
    pub jobs: bool,
}

pub const QUICK_DEFAULT: &str = "qwen3:4b"; // matches Argus: talk's quick brain (2026-12-27)
pub const SMART_DEFAULT: &str = "qwen4:35b-a3b";

fn flag(get: &dyn Fn(&str) -> Option<String>, key: &str, def: bool) -> bool {
    match get(key).as_deref().map(str::trim) {
        Some("1") | Some("true") => true,
        Some("0") | Some("false") => false,
        _ => def,
    }
}

fn text(get: &dyn Fn(&str) -> Option<String>, key: &str) -> String {
    get(key).map(|s| s.trim().chars().take(600).collect()).unwrap_or_default()
}

impl OpenCfg {
    pub fn read(get: &dyn Fn(&str) -> Option<String>) -> OpenCfg {
        let o = |k: &str| format!("{OPEN}{k}");
        let model = |k: &str, def: &str| Some(text(get, k)).filter(|s| !s.is_empty()).unwrap_or_else(|| def.into());
        OpenCfg {
            on: flag(get, &o("on"), true),
            speech: flag(get, &o("speech"), true),
            orpheus: flag(get, &o("orpheus"), true),
            ollama: flag(get, &o("ollama"), true),
            preload: flag(get, &o("preload"), true),
            docker: flag(get, &o("docker"), true),
            tailscale: flag(get, &o("tailscale"), true),
            lights: flag(get, &o("lights"), true),
            speech_cmd: text(get, &o("speechCmd")),
            orpheus_model_cmd: text(get, &o("orpheusModelCmd")),
            orpheus_api_cmd: text(get, &o("orpheusApiCmd")),
            ollama_cmd: text(get, &o("ollamaCmd")),
            lights_cmd: text(get, &o("lightsCmd")),
            quick_model: model("argus.quickModel", QUICK_DEFAULT),
            smart_model: model("argus.hardModel", SMART_DEFAULT),
        }
    }
}

impl CloseCfg {
    pub fn read(get: &dyn Fn(&str) -> Option<String>) -> CloseCfg {
        let c = |k: &str| format!("{CLOSE}{k}");
        CloseCfg {
            on: flag(get, &c("on"), true),
            quit_on_close: flag(get, &c("quitOnClose"), true),
            ask_busy: flag(get, &c("askBusy"), true),
            ollama: flag(get, &c("ollama"), true),
            lmstudio: flag(get, &c("lmstudio"), true),
            voice: flag(get, &c("voice"), true),
            docker: flag(get, &c("docker"), true),
            tailscale: flag(get, &c("tailscale"), true),
            camera: flag(get, &c("camera"), true),
            test_copy: flag(get, &c("testCopy"), true),
            jobs: flag(get, &c("jobs"), true),
        }
    }
}

// ---------- start commands ----------

/// How one program starts.
#[derive(Debug, Clone, PartialEq)]
pub enum Launch {
    /// A program with an argument list (never one joined command line), no console window.
    Run { program: PathBuf, args: Vec<String>, env: Vec<(String, String)>, dir: Option<PathBuf> },
    /// Docker Desktop's engine in the background (`docker desktop start`, docker_app.rs).
    Docker,
}

/// Splits a command line into words: "double quotes" keep spaces, nothing else is special.
pub fn split_words(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let (mut quoted, mut any) = (false, false);
    for c in s.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut cur));
                }
                any = false;
            }
            c => {
                cur.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(cur);
    }
    out
}

fn ext(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

fn stem(word: &str) -> String {
    let w = word.rsplit(['\\', '/']).next().unwrap_or(word).to_ascii_lowercase();
    w.strip_suffix(".exe").map(str::to_string).unwrap_or(w)
}

/// Characters cmd.exe treats specially; a script path with any of them is refused (cmd re-reads the line).
fn cmd_unsafe(s: &str) -> bool {
    s.chars().any(|c| matches!(c, '&' | '|' | '^' | '%' | '"' | '<' | '>' | '!') || c.is_control())
}

/// Reads a start command from settings. A script runs with its own host: .cmd/.bat through cmd.exe (no extra
/// words), .vbs through wscript.exe, .ps1 through PowerShell; anything else runs as the program itself. A leading
/// "wscript.exe", "cmd /c" or "powershell -File" is accepted and skipped. Paths must be full paths to a file that
/// exists. `sys32` is Windows' System32 folder.
pub fn parse_command(line: &str, sys32: &Path, exists: &dyn Fn(&Path) -> bool) -> Result<Launch, String> {
    let mut words = split_words(line);
    if words.is_empty() {
        return Err("The start command is empty.".into());
    }
    if matches!(stem(&words[0]).as_str(), "wscript" | "cscript" | "cmd" | "powershell" | "pwsh") {
        let at = words.iter().position(|w| matches!(ext(Path::new(w)).as_str(), "vbs" | "cmd" | "bat" | "ps1")).ok_or("Give the script's full path after the program name.")?;
        words.drain(..at);
    }
    let program = PathBuf::from(&words[0]);
    let rest: Vec<String> = words[1..].to_vec();
    if !program.is_absolute() {
        return Err(format!("Use the full path for {} (for example C:\\Folder\\program.exe).", words[0]));
    }
    if !exists(&program) {
        return Err(format!("{} isn't on this computer.", program.display()));
    }
    let dir = program.parent().map(Path::to_path_buf);
    let run = |p: PathBuf, args: Vec<String>| Launch::Run { program: p, args, env: vec![], dir: dir.clone() };
    Ok(match ext(&program).as_str() {
        "cmd" | "bat" => {
            if !rest.is_empty() {
                return Err("A .cmd start script can't have extra words. Put them inside the script.".into());
            }
            if cmd_unsafe(&program.display().to_string()) {
                return Err("The script's path has characters Windows scripts treat specially. Move it to a plain folder name.".into());
            }
            run(sys32.join("cmd.exe"), vec!["/d".into(), "/c".into(), program.display().to_string()])
        }
        "vbs" => run(sys32.join("wscript.exe"), [vec!["//B".into(), "//Nologo".into(), program.display().to_string()], rest].concat()),
        "ps1" => run(
            sys32.join("WindowsPowerShell").join("v1.0").join("powershell.exe"),
            [vec!["-NoProfile".into(), "-ExecutionPolicy".into(), "Bypass".into(), "-File".into(), program.display().to_string()], rest].concat(),
        ),
        _ => run(program.clone(), rest),
    })
}

/// What Omnex found on this computer for the automatic start commands (empty settings).
#[derive(Debug, Clone, Default)]
pub struct Found {
    pub sys32: PathBuf,
    /// The voice lab folder (voicelab.rs).
    pub lab: Option<PathBuf>,
    /// whisper.cpp's whisper-cli and the base.en model the Installs page placed.
    pub whisper_cli: Option<PathBuf>,
    pub whisper_model: Option<PathBuf>,
    /// ollama.exe (PATH or the usual folder).
    pub ollama: Option<PathBuf>,
    pub docker: bool,
    pub tailscale_ipn: Option<PathBuf>,
    pub signalrgb_launcher: Option<PathBuf>,
}

/// The speech server's own launcher, kept beside the tools (another part may add it): looked for in each folder
/// above whisper-cli, nearest first.
pub const SPEECH_SCRIPT: &str = "start-speech-server.cmd";
pub const OLLAMA_SCRIPT: &str = "start-ollama-fast.cmd";
pub const ORPHEUS_MODEL_SCRIPTS: [&str; 2] = ["start-orpheus-clone-llama-gpu.cmd", "start-orpheus-clone-llama.cmd"];
pub const ORPHEUS_API_SCRIPT: &str = "start-orpheus-clone-api.cmd";
/// SignalRGB's low graphics-memory mode: its effects drawn on the processor (same settings as the owner's script).
pub const LOW_VRAM_ENV: [(&str, &str); 3] = [("QTWEBENGINE_CHROMIUM_FLAGS", "--disable-gpu --disable-gpu-compositing"), ("QT_OPENGL", "software"), ("QT_QUICK_BACKEND", "software")];

/// The start command for one item: the setting when filled in, else what Omnex found.
pub fn launch_for(key: &str, cfg: &OpenCfg, f: &Found, exists: &dyn Fn(&Path) -> bool) -> Result<Launch, String> {
    let set = match key {
        "speech" => &cfg.speech_cmd,
        "orpheus-model" => &cfg.orpheus_model_cmd,
        "orpheus-api" => &cfg.orpheus_api_cmd,
        "ollama" => &cfg.ollama_cmd,
        "lights" => &cfg.lights_cmd,
        _ => "",
    };
    if !set.is_empty() {
        return parse_command(set, &f.sys32, exists);
    }
    let script = |p: PathBuf| parse_command(&format!("\"{}\"", p.display()), &f.sys32, exists);
    match key {
        "speech" => {
            let cli = f.whisper_cli.as_ref().ok_or("No speech server is set up: install whisper.cpp in Installs → Voice, or set its start command in Settings → Startup.")?;
            if let Some(s) = cli.ancestors().skip(1).take(4).map(|d| d.join(SPEECH_SCRIPT)).find(|p| exists(p)) {
                return script(s);
            }
            let exe = cli.with_file_name(if cfg!(windows) { "whisper-server.exe" } else { "whisper-server" });
            let model = f.whisper_model.as_ref().filter(|m| exists(m)).ok_or("The Whisper base.en model isn't installed (Installs → Voice).")?;
            if !exists(&exe) {
                return Err("whisper-server wasn't found next to whisper-cli. Install whisper.cpp again from Installs → Voice.".into());
            }
            let args = ["-m", &model.display().to_string(), "--host", "127.0.0.1", "--port", "8081"].map(String::from).to_vec();
            Ok(Launch::Run { program: exe.clone(), args, env: vec![], dir: exe.parent().map(Path::to_path_buf) })
        }
        "orpheus-model" | "orpheus-api" => {
            let lab = f.lab.as_ref().ok_or("The voice lab folder isn't on this computer, so Argus's voice can't start.")?;
            let names: &[&str] = if key == "orpheus-model" { &ORPHEUS_MODEL_SCRIPTS } else { &[ORPHEUS_API_SCRIPT] };
            let s = names.iter().map(|n| lab.join(n)).find(|p| exists(p)).ok_or_else(|| format!("The voice lab has no {}.", names[0]))?;
            script(s)
        }
        "ollama" => {
            let exe = f.ollama.as_ref().ok_or("Ollama isn't installed (Installs → Brains).")?;
            if let Some(s) = exe.parent().map(|d| d.join(OLLAMA_SCRIPT)).filter(|p| exists(p)) {
                return script(s);
            }
            let app = exe.with_file_name("ollama app.exe");
            if cfg!(windows) && exists(&app) {
                return Ok(Launch::Run { program: app, args: vec![], env: vec![], dir: exe.parent().map(Path::to_path_buf) });
            }
            Ok(Launch::Run { program: exe.clone(), args: vec!["serve".into()], env: vec![], dir: exe.parent().map(Path::to_path_buf) })
        }
        "docker" => f.docker.then_some(Launch::Docker).ok_or_else(|| "Docker Desktop isn't installed (Server → Docker).".into()),
        "tailscale" => f.tailscale_ipn.clone().map(|p| Launch::Run { dir: p.parent().map(Path::to_path_buf), program: p, args: vec![], env: vec![] }).ok_or_else(|| "Tailscale isn't installed.".into()),
        "lights" => {
            let l = f.signalrgb_launcher.clone().ok_or("SignalRGB isn't installed.")?;
            let env = LOW_VRAM_ENV.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            Ok(Launch::Run { dir: l.parent().map(Path::to_path_buf), program: l, args: vec![], env })
        }
        _ => Err("Unknown start-up item.".into()),
    }
}

// ---------- the items ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Group {
    Voice,
    Brain,
    Sync,
    Lights,
}

/// One program Omnex starts when it opens.
#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub key: &'static str,
    pub group: Group,
    pub name: &'static str,
    /// The port it answers on (running = port open); else running = one of `procs` present.
    pub port: Option<u16>,
    /// Process names (lowercase, no .exe) that belong to it, for "already running" and for tracking.
    pub procs: &'static [&'static str],
    /// How long to wait for it to answer after starting (s).
    pub wait_secs: u64,
}

pub const SPEECH_PORT: u16 = 8081;
pub const ORPHEUS_MODEL_PORT: u16 = 8094;
pub const ORPHEUS_API_PORT: u16 = 8095;

pub fn items(ollama_port: u16) -> Vec<Item> {
    vec![
        Item { key: "speech", group: Group::Voice, name: "Speech to text", port: Some(SPEECH_PORT), procs: &["whisper-server"], wait_secs: 40 },
        Item { key: "orpheus-model", group: Group::Voice, name: "Argus's voice model", port: Some(ORPHEUS_MODEL_PORT), procs: &[], wait_secs: 90 },
        Item { key: "orpheus-api", group: Group::Voice, name: "Argus's voice", port: Some(ORPHEUS_API_PORT), procs: &[], wait_secs: 90 },
        Item { key: "ollama", group: Group::Brain, name: "Ollama", port: Some(ollama_port), procs: &["ollama", "ollama app"], wait_secs: 40 },
        Item { key: "docker", group: Group::Sync, name: "Docker (sync server)", port: None, procs: &["docker desktop", "com.docker.backend"], wait_secs: 120 },
        Item { key: "tailscale", group: Group::Sync, name: "Tailscale", port: None, procs: &["tailscale-ipn"], wait_secs: 30 },
        Item { key: "lights", group: Group::Lights, name: "SignalRGB (low graphics memory)", port: None, procs: &["signalrgb"], wait_secs: 40 },
    ]
}

/// Whether an item's switch is on.
pub fn wanted(key: &str, c: &OpenCfg) -> bool {
    c.on && match key {
        "speech" => c.speech,
        "orpheus-model" | "orpheus-api" => c.orpheus,
        "ollama" => c.ollama,
        "docker" => c.docker,
        "tailscale" => c.tailscale,
        "lights" => c.lights,
        _ => false,
    }
}

/// A process: id and lowercase name without ".exe".
pub type Proc = (u32, String);

pub fn proc_name(raw: &str) -> String {
    stem(raw)
}

/// Running already: its port answers (when it has one), else one of its processes is present.
pub fn is_running(item: &Item, port_open: bool, procs: &[Proc]) -> bool {
    if item.port.is_some() {
        return port_open;
    }
    procs.iter().any(|(_, n)| item.procs.contains(&n.as_str()))
}

/// Processes of these names that weren't there before a start: the ones the start made.
pub fn new_procs(before: &[Proc], after: &[Proc], names: &[&str]) -> Vec<Proc> {
    after.iter().filter(|(pid, n)| names.contains(&n.as_str()) && !before.iter().any(|(b, _)| b == pid)).cloned().collect()
}

/// What Omnex started this session: an item and its processes (id + name, so a reused id is never stopped).
#[derive(Debug, Clone, PartialEq)]
pub struct Started {
    pub key: String,
    pub procs: Vec<Proc>,
}

/// The process ids to stop from what Omnex started, for the keys asked: only ids still running under the same name.
pub fn ours_to_stop(started: &[Started], keys: &[&str], now: &dyn Fn(u32) -> Option<String>) -> Vec<u32> {
    let mut v: Vec<u32> = started
        .iter()
        .filter(|s| keys.contains(&s.key.as_str()))
        .flat_map(|s| s.procs.iter())
        .filter(|(pid, name)| now(*pid).as_deref() == Some(name.as_str()))
        .map(|(pid, _)| *pid)
        .collect();
    v.dedup();
    v
}

// ---------- close ----------

/// The voice servers' ports (speech, the voice lab's Orpheus / Chatterbox / voice copy).
pub const VOICE_PORTS: [u16; 6] = [8081, 8090, 8091, 8092, 8094, 8095];
/// Programs that may own a voice port and be stopped there (never anything else on those ports).
pub const VOICE_PROGRAMS: [&str; 7] = ["whisper-server", "llama-server", "node", "python", "pythonw", "cmd", "sherpa-onnx-offline-websocket-server"];

/// The voice servers to stop: the process on each voice port when it's a known server program, never Omnex itself.
pub fn voice_targets(owners: &[(u16, u32)], name_of: &dyn Fn(u32) -> Option<String>, me: u32) -> Vec<u32> {
    let mut v: Vec<u32> = owners
        .iter()
        .filter(|(port, pid)| VOICE_PORTS.contains(port) && *pid != me && *pid != 0)
        .filter(|(_, pid)| name_of(*pid).is_some_and(|n| VOICE_PROGRAMS.contains(&n.as_str()) || n.starts_with("sherpa-onnx")))
        .map(|(_, pid)| *pid)
        .collect();
    v.sort_unstable();
    v.dedup();
    v
}

/// Other copies of Omnex (a test copy or a development build): same program name, not this process, and not the
/// browser extension's relay (`--chrome-host` / `--chrome-mcp`, started by the browser).
pub fn other_copies(procs: &[(u32, String, Vec<String>)], me: u32, my_name: &str) -> Vec<u32> {
    let mine = stem(my_name);
    procs
        .iter()
        .filter(|(pid, name, _)| *pid != me && (stem(name) == mine || stem(name) == "omnex"))
        .filter(|(_, _, args)| !args.iter().any(|a| a == "--chrome-host" || a == "--chrome-mcp" || a.starts_with("chrome-extension://")))
        .map(|(pid, _, _)| *pid)
        .collect()
}

/// What's busy when Omnex is asked to close.
#[derive(Debug, Clone, Default, PartialEq, serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Busy {
    pub downloads: u32,
    pub builds: u32,
    pub song: bool,
}

/// The one question asked when something is busy ("A download is still running. Close anyway?"), or None.
pub fn busy_question(b: &Busy) -> Option<String> {
    let count = |n: u32, one: &str, many: &str| if n == 1 { format!("A {one}") } else { format!("{n} {many}") };
    let mut parts = Vec::new();
    if b.downloads > 0 {
        parts.push(count(b.downloads, "download", "downloads"));
    }
    if b.builds > 0 {
        parts.push(count(b.builds, "build", "builds"));
    }
    let running = !parts.is_empty();
    let plural = parts.len() > 1 || b.downloads > 1 || b.builds > 1;
    let mut s = match parts.len() {
        0 => String::new(),
        1 => parts.remove(0),
        _ => format!("{} and {}", parts[0], parts[1].replacen("A ", "a ", 1)),
    };
    if running {
        s.push_str(if plural { " are still running" } else { " is still running" });
    }
    if b.song {
        s = if running { format!("{s}, and a song is playing") } else { "A song is still playing".into() };
    }
    (!s.is_empty()).then(|| format!("{s}. Close anyway?"))
}

#[cfg(test)]
#[path = "plan_tests.rs"]
mod tests;
