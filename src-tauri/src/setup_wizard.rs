//! N197: the setup wizard. A new user gets a working home AI in one evening.
//!
//! Five steps, all plain code (no AI tokens until the one test message):
//! 1. Read the graphics card, its memory, the RAM and the free disk (N177's card reader, sysinfo).
//! 2. Recommend one model with its speed and download size (`recommend`, a fixed rule).
//! 3. Download llama.cpp (Windows, if it isn't on this PC) and the model from their official pages,
//!    with progress, resume and a SHA-256 check (the Installs page's verified downloads).
//! 4. Start the engine with N175's engine manager, connect it and send a test message.
//! 5. Offer three extras: pictures, Library and phone (links to those pages, on the screen).
//!
//! Sizes and SHA-256 values come from the official Qwen pages on Hugging Face (read 2026-12-24).
//! Speeds are estimates from memory bandwidth, and the screen says so.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::engine::{self, Kind, Stage};
use crate::error::{AppError, AppResult};
use crate::installs::downloads::{Item, Place, VFile};
use crate::server::install::Progress;
use crate::storage::Db;

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

/// One model the wizard can recommend.
pub(crate) struct WizModel {
    pub id: &'static str,
    pub name: &'static str,
    pub params: &'static str,
    /// Memory for the context and working space on top of the file (8K context).
    pub extra_bytes: u64,
    /// Share of the weights read for each token (1.0, or less for mixture-of-experts models).
    pub active: f64,
    pub license: &'static str,
    /// Extra license terms to show next to the model ("" when there are none).
    pub license_note: &'static str,
    pub item: Item,
}

impl WizModel {
    pub fn file(&self) -> &'static VFile {
        &self.item.files[0]
    }
    pub fn bytes(&self) -> u64 {
        self.file().size
    }
}

const GB: u64 = 1_000_000_000;

const fn model_item(id: &'static str, size_mb: u32, file: &'static [VFile], marks: &'static [&'static str]) -> Item {
    Item { id, folder: "models", sub: "", size_mb, place: Place::File, files: file, windows_only: false, marks, exact: true }
}

const APACHE: &str = "Apache 2.0: free for personal and business use.";

/// Smallest first. All official Qwen GGUF files, Q4_K_M except the 1.7B (Q8_0 is its smallest).
pub(crate) static MODELS: [WizModel; 5] = [
    WizModel {
        id: "qwen3-1.7b",
        name: "Qwen3 1.7B",
        params: "1.7B",
        extra_bytes: GB / 2,
        active: 1.0,
        license: APACHE,
        license_note: "",
        item: model_item(
            "home-qwen3-1.7b",
            1_900,
            &[VFile {
                name: "Qwen3-1.7B-Q8_0.gguf",
                url: "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf",
                sha256: "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a",
                size: 1_834_426_016,
            }],
            &["Qwen3-1.7B-Q8_0.gguf"],
        ),
    },
    WizModel {
        id: "qwen3-4b",
        name: "Qwen3 4B",
        params: "4B",
        extra_bytes: 800_000_000,
        active: 1.0,
        license: APACHE,
        license_note: "",
        item: model_item(
            "home-qwen3-4b",
            2_550,
            &[VFile {
                name: "Qwen3-4B-Q4_K_M.gguf",
                url: "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
                sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
                size: 2_497_280_256,
            }],
            &["Qwen3-4B-Q4_K_M.gguf"],
        ),
    },
    WizModel {
        id: "qwen3-8b",
        name: "Qwen3 8B",
        params: "8B",
        extra_bytes: GB,
        active: 1.0,
        license: APACHE,
        license_note: "",
        item: model_item(
            "home-qwen3-8b",
            5_100,
            &[VFile {
                name: "Qwen3-8B-Q4_K_M.gguf",
                url: "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf",
                sha256: "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785",
                size: 5_027_783_488,
            }],
            &["Qwen3-8B-Q4_K_M.gguf"],
        ),
    },
    WizModel {
        id: "qwen3-14b",
        name: "Qwen3 14B",
        params: "14B",
        extra_bytes: 1_500_000_000,
        active: 1.0,
        license: APACHE,
        license_note: "",
        item: model_item(
            "home-qwen3-14b",
            9_100,
            &[VFile {
                name: "Qwen3-14B-Q4_K_M.gguf",
                url: "https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf",
                sha256: "500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0",
                size: 9_001_752_960,
            }],
            &["Qwen3-14B-Q4_K_M.gguf"],
        ),
    },
    WizModel {
        id: "qwen3-30b-a3b",
        name: "Qwen3 30B-A3B",
        params: "30B (3B active)",
        extra_bytes: 1_500_000_000,
        // 3.3B of 30.5B parameters work on each token.
        active: 0.108,
        license: APACHE,
        license_note: "",
        item: model_item(
            "home-qwen3-30b-a3b",
            18_700,
            &[VFile {
                name: "Qwen3-30B-A3B-Q4_K_M.gguf",
                url: "https://huggingface.co/Qwen/Qwen3-30B-A3B-GGUF/resolve/main/Qwen3-30B-A3B-Q4_K_M.gguf",
                sha256: "0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5",
                size: 18_556_685_824,
            }],
            &["Qwen3-30B-A3B-Q4_K_M.gguf"],
        ),
    },
];

pub(crate) fn model(id: &str) -> Option<&'static WizModel> {
    MODELS.iter().find(|m| m.id == id)
}

/// What the wizard read about this computer.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    /// The graphics card's name (None when there is no card worth using).
    pub gpu: Option<String>,
    pub brand: String,
    /// Graphics memory in MB.
    pub vram_mb: Option<u64>,
    /// The card shares the RAM (Apple silicon).
    pub unified: bool,
    pub ram_bytes: u64,
    pub cores: usize,
    /// Free bytes on the drive that holds the folder.
    pub free_disk: Option<u64>,
    pub folder: String,
}

/// One model, judged for this computer.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: String,
    pub name: String,
    pub params: String,
    pub download_bytes: u64,
    pub memory_bytes: u64,
    /// "gpu" or "cpu".
    pub place: String,
    /// Estimated words per second (tokens per second), low and high.
    pub speed_low: u32,
    pub speed_high: u32,
    pub fits_memory: bool,
    pub fits_disk: bool,
    pub license: String,
    pub license_note: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recommendation {
    pub pick: Option<Choice>,
    pub choices: Vec<Choice>,
    pub notes: Vec<String>,
    /// Why nothing can be downloaded (no room on the drive).
    pub blocked: Option<String>,
}

/// Room left on the drive after a download, for the engine's logs and the system.
pub const HEADROOM: u64 = GB;
/// Bandwidth guesses in bytes/s: a typical gaming card, an Apple chip, dual-channel desktop RAM.
const GPU_BW: f64 = 250e9;
const UNIFIED_BW: f64 = 100e9;
const CPU_BW: f64 = 40e9;
/// A model on the processor slower than this feels broken to a new user.
const MIN_CPU_SPEED: f64 = 6.0;
/// Cards under this much memory don't help.
const MIN_VRAM_MB: u64 = 3_500;

pub fn gb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / 1e9)
}

/// Graphics memory a model may use: the card's memory less 1 GB for the screen, or 65% of shared RAM.
fn gpu_room(hw: &Hardware) -> Option<u64> {
    if hw.unified {
        return Some(hw.ram_bytes / 100 * 65);
    }
    hw.vram_mb.filter(|m| *m >= MIN_VRAM_MB && hw.gpu.is_some()).map(|m| (m * 1_048_576).saturating_sub(GB))
}

fn speed(m: &WizModel, place: &str, unified: bool) -> f64 {
    let bw = match place {
        "gpu" if unified => UNIFIED_BW,
        "gpu" => GPU_BW,
        _ => CPU_BW,
    };
    0.6 * bw / (m.bytes() as f64 * m.active).max(1.0)
}

/// Picks one model for this computer. `engine_bytes` is the engine download still needed (0 when
/// llama.cpp is already here).
pub fn recommend(hw: &Hardware, engine_bytes: u64) -> Recommendation {
    let room = gpu_room(hw);
    let choices: Vec<Choice> = MODELS
        .iter()
        .map(|m| {
            let need = m.bytes() + m.extra_bytes;
            let on_gpu = room.is_some_and(|r| need <= r);
            let place = if on_gpu { "gpu" } else { "cpu" };
            let s = speed(m, place, hw.unified);
            let fits_memory = on_gpu || (need <= hw.ram_bytes / 2 && s >= MIN_CPU_SPEED);
            let fits_disk = hw.free_disk.is_none_or(|f| m.bytes() + engine_bytes + HEADROOM <= f);
            Choice {
                id: m.id.into(),
                name: m.name.into(),
                params: m.params.into(),
                download_bytes: m.bytes(),
                memory_bytes: need,
                place: place.into(),
                speed_low: (s * 0.7).round().max(1.0) as u32,
                speed_high: (s * 1.3).round().max(1.0) as u32,
                fits_memory,
                fits_disk,
                license: m.license.into(),
                license_note: m.license_note.into(),
            }
        })
        .collect();
    let mut notes = Vec::new();
    if room.is_none() {
        notes.push(match &hw.gpu {
            Some(g) => format!("{g} has too little memory for a model, so the model runs on the processor."),
            None => "No graphics card with enough memory was found, so the model runs on the processor. Answers are slower but work.".into(),
        });
    }
    let best_memory = choices.iter().rev().find(|c| c.fits_memory);
    let mut pick = choices.iter().rev().find(|c| c.fits_memory && c.fits_disk).cloned();
    if pick.is_none() {
        // Too little memory for any model at a good speed: the smallest one that fits the drive is the best try.
        pick = choices.iter().find(|c| c.fits_disk).cloned();
        if pick.is_some() && best_memory.is_none() {
            notes.push("This computer has little memory. The smallest model is the best try; answers may be slow.".into());
        }
    }
    if let (Some(p), Some(b)) = (&pick, best_memory)
        && p.id != b.id
        && !b.fits_disk
    {
        notes.push(format!("{} would fit this computer, but the drive has only {} free, so the wizard picked {}.", b.name, gb(hw.free_disk.unwrap_or(0)), p.name));
    }
    let blocked = pick.is_none().then(|| {
        let smallest = &MODELS[0];
        format!(
            "Not enough free space. The smallest model needs about {} and {} has {} free. Free some space or choose another folder.",
            gb(smallest.bytes() + engine_bytes + HEADROOM),
            if hw.folder.is_empty() { "the drive" } else { hw.folder.as_str() },
            gb(hw.free_disk.unwrap_or(0))
        )
    });
    Recommendation { pick, choices, notes, blocked }
}

/// The first free port from 8080 to 8099.
pub fn pick_port(busy: impl Fn(u16) -> bool) -> Option<u16> {
    (8080..=8099).find(|p| !busy(*p))
}

/// The answer without a model's hidden thinking.
pub fn strip_think(s: &str) -> String {
    let mut out = s.to_string();
    while let Some(a) = out.find("<think>") {
        match out[a..].find("</think>") {
            Some(b) => out.replace_range(a..a + b + "</think>".len(), ""),
            None => out.truncate(a),
        }
    }
    out.trim().to_string()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub reply: String,
    pub seconds: f64,
    pub tokens: Option<u64>,
}

pub const TEST_PROMPT: &str = "Say hello to a new user of Omnex in one short sentence.";

/// Sends one short test message to an OpenAI-style server (`base` ends in /v1).
pub async fn test_message(client: &reqwest::Client, base: &str, model: &str) -> Result<TestResult, String> {
    let started = Instant::now();
    // Thinking off: llama.cpp reads chat_template_kwargs, LM Studio reads reasoning_effort; others ignore them.
    let body = json!({
        "model": model,
        "messages": [{"role": "user", "content": TEST_PROMPT}],
        "max_tokens": 64,
        "temperature": 0,
        "stream": false,
        "reasoning_effort": "none",
        "chat_template_kwargs": {"enable_thinking": false},
    });
    let res = client
        .post(format!("{}/chat/completions", base.trim_end_matches('/')))
        .json(&body)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "The home AI took more than 3 minutes to answer. It may still be loading; press Try again.".to_string()
            } else {
                "Omnex lost the connection to the home AI. Press Try again. If it happens again, open the engine log on AI & Setup.".to_string()
            }
        })?;
    let status = res.status();
    let v: Value = res
        .json()
        .await
        .map_err(|_| "Omnex lost the connection to the home AI before the answer arrived. Press Try again.".to_string())?;
    if !status.is_success() {
        let why = v["error"]["message"].as_str().or(v["error"].as_str()).unwrap_or("no reason given");
        return Err(format!("The home AI answered with an error ({status}): {why}"));
    }
    let msg = &v["choices"][0]["message"];
    let text = strip_think(msg["content"].as_str().unwrap_or(""));
    let reply = if text.is_empty() { msg["reasoning_content"].as_str().unwrap_or("").trim().to_string() } else { text };
    if reply.is_empty() {
        return Err("The home AI answered, but the answer was empty. Press Try again.".into());
    }
    Ok(TestResult { reply, seconds: started.elapsed().as_secs_f64(), tokens: v["usage"]["completion_tokens"].as_u64() })
}

// ---------- this computer ----------

fn exe(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
}

fn engine_item() -> Option<&'static Item> {
    crate::installs::downloads::item("llama-cpp")
}

/// llama-server in the wizard's folder, else anywhere N175's finder looks.
fn llama_server(folder: &Path) -> Option<PathBuf> {
    if let Some(i) = engine_item() {
        let p = crate::installs::downloads::target(folder, i).join(exe("llama-server"));
        if p.is_file() {
            return Some(p);
        }
    }
    engine::programs_on_disk().into_iter().find(|(k, _)| *k == Kind::Llamacpp).map(|(_, p)| p)
}

/// Bytes still to download for the engine: the Windows zip when llama-server isn't here.
fn engine_bytes(folder: &Path) -> u64 {
    if llama_server(folder).is_some() || !cfg!(windows) {
        0
    } else {
        engine_item().map(|i| i.files.iter().map(|f| f.size).sum::<u64>() + u64::from(i.size_mb) * 1_000_000).unwrap_or(0)
    }
}

fn free_for(path: &Path) -> Option<u64> {
    let p = path.display().to_string().to_ascii_lowercase();
    let disks = sysinfo::Disks::new_with_refreshed_list().ok()?;
    disks
        .iter()
        .filter(|d| d.total_space() > 0 && p.starts_with(&d.mount_point().display().to_string().to_ascii_lowercase()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.available_space())
}

fn default_folder(app: &AppHandle) -> PathBuf {
    app.path().local_data_dir().unwrap_or_else(|_| std::env::temp_dir()).join("Omnex Home AI")
}

fn checked_folder(app: &AppHandle, raw: Option<String>) -> AppResult<PathBuf> {
    let raw = raw.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| default_folder(app).display().to_string());
    crate::installs::place::check_folder(&raw, cfg!(windows), std::env::var("SystemRoot").ok().as_deref(), &|p: &Path| p.exists()).map_err(AppError::Invalid)
}

fn read_hardware(folder: &Path) -> Hardware {
    let reading = crate::gpu::read();
    let card = reading.main().filter(|g| g.brand != "other" || g.total_mb.unwrap_or(0.0) >= MIN_VRAM_MB as f64);
    let (ram_bytes, cores) = match sysinfo::System::new() {
        Ok(mut sys) => {
            sys.refresh_memory();
            sys.refresh_cpu_all();
            (sys.total_memory(), sys.cpus().len())
        }
        Err(_) => (0, 0),
    };
    let unified = cfg!(target_os = "macos") && cfg!(target_arch = "aarch64");
    Hardware {
        gpu: card.map(|g| g.name.clone()).or_else(|| unified.then(|| "Apple silicon".to_string())),
        brand: card.map(|g| g.brand.clone()).unwrap_or_else(|| if unified { "apple".into() } else { String::new() }),
        vram_mb: card.and_then(|g| g.total_mb).map(|m| m.round() as u64),
        unified,
        ram_bytes,
        cores,
        free_disk: free_for(folder),
        folder: folder.display().to_string(),
    }
}

/// A home AI that already answers on this PC.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    pub label: String,
    pub port: u16,
    pub models: Vec<String>,
}

/// Embedding models (LM Studio lists them next to chat models) can't answer a message.
pub fn chat_model(id: &str) -> bool {
    let l = id.to_ascii_lowercase();
    !l.contains("embed") && !l.contains("rerank")
}

async fn running_engines() -> Vec<Running> {
    let Ok(client) = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(3)).build() else { return Vec::new() };
    let mut out = Vec::new();
    for (label, port) in [("llama.cpp", 8080u16), ("LM Studio", 1234), ("Ollama", 11434)] {
        if engine::probe(&client, port).await != engine::Probe::Ready {
            continue;
        }
        let models: Vec<String> = match client.get(format!("http://127.0.0.1:{port}/v1/models")).send().await {
            Ok(r) => r.json::<Value>().await.ok().and_then(|v| v["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str().map(str::to_string)).filter(|id| chat_model(id)).take(50).collect())).unwrap_or_default(),
            Err(_) => Vec::new(),
        };
        out.push(Running { label: label.into(), port, models });
    }
    out
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub hardware: Hardware,
    pub recommendation: Recommendation,
    pub running: Vec<Running>,
    pub engine_program: Option<String>,
    /// Bytes of engine download the wizard adds (0 when llama.cpp is here).
    pub engine_bytes: u64,
    /// What to do when Omnex can't get the engine itself (Mac and Linux).
    pub engine_hint: Option<String>,
    /// Model files already in the folder (ids).
    pub downloaded: Vec<String>,
}

fn engine_hint(program: &Option<PathBuf>) -> Option<String> {
    if program.is_some() || cfg!(windows) {
        None
    } else if cfg!(target_os = "macos") {
        Some("Install llama.cpp first: open Terminal and run  brew install llama.cpp  then press Check again.".into())
    } else {
        Some("Install llama.cpp first (your package manager, or the llama.cpp releases page), then press Check again.".into())
    }
}

fn model_path(folder: &Path, m: &WizModel) -> PathBuf {
    crate::installs::downloads::target(folder, &m.item).join(m.file().name)
}

fn downloaded(folder: &Path, m: &WizModel) -> bool {
    std::fs::metadata(model_path(folder, m)).is_ok_and(|x| x.len() == m.bytes())
}

/// Step 1 and 2: read this computer and recommend one model.
#[tauri::command]
pub async fn wizard_scan(app: AppHandle, folder: Option<String>) -> AppResult<Scan> {
    let folder = checked_folder(&app, folder)?;
    let f = folder.clone();
    let (hardware, program) = crate::error::blocking(move || Ok((read_hardware(&f), llama_server(&f)))).await?;
    let bytes = if program.is_some() || !cfg!(windows) { 0 } else { engine_bytes(&folder) };
    Ok(Scan {
        recommendation: recommend(&hardware, bytes),
        hardware,
        running: running_engines().await,
        engine_hint: engine_hint(&program),
        engine_program: program.map(|p| p.display().to_string()),
        engine_bytes: bytes,
        downloaded: MODELS.iter().filter(|m| downloaded(&folder, m)).map(|m| m.id.to_string()).collect(),
    })
}

/// Step 3: download llama.cpp (Windows, when missing) and the model, each checked against its SHA-256.
/// A download that stops resumes where it left off when the owner presses Try again.
#[tauri::command]
pub async fn wizard_download(app: AppHandle, model: String, folder: Option<String>, on_progress: Channel<Progress>) -> AppResult<String> {
    let m = self::model(&model).ok_or_else(|| err("Unknown model."))?;
    let folder = checked_folder(&app, folder)?;
    if crate::gateway::offline(&app.state::<Db>()) {
        return Err(err("Downloads need internet. Turn off Offline mode first."));
    }
    let need_engine = engine_bytes(&folder);
    let have = if downloaded(&folder, m) { m.bytes() } else { 0 };
    if let Some(free) = free_for(&folder)
        && m.bytes() - have + need_engine + HEADROOM > free
    {
        return Err(err(format!("Not enough free space: this needs about {} and the drive has {} free.", gb(m.bytes() - have + need_engine + HEADROOM), gb(free))));
    }
    if need_engine > 0
        && let Some(i) = engine_item()
    {
        let _ = on_progress.send(Progress { stage: "start".into(), pct: Some(0.0), line: "Getting llama.cpp, the engine that runs the model…".into() });
        crate::dltrack::track(crate::dltrack::sources::wizard(&model, &folder, i, "llama.cpp engine"), crate::installs::downloads::install(&app, i, &folder, &on_progress)).await?;
    }
    if have == 0 {
        let _ = on_progress.send(Progress { stage: "start".into(), pct: Some(0.0), line: format!("Downloading {} ({})…", m.name, gb(m.bytes())) });
        crate::dltrack::track(crate::dltrack::sources::wizard(&model, &folder, &m.item, m.name), crate::installs::downloads::install(&app, &m.item, &folder, &on_progress)).await?;
    } else {
        let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: format!("{} is already downloaded.", m.name) });
    }
    let _ = app.state::<Db>().audit("wizard.download", m.id);
    Ok(model_path(&folder, m).display().to_string())
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    pub port: u16,
    pub test: TestResult,
}

fn port_busy(port: u16) -> bool {
    std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(300)).is_ok()
}

/// Step 4: start llama.cpp with the model (N175's engine manager), connect it and send a test message.
#[tauri::command]
pub async fn wizard_start(app: AppHandle, model: String, folder: Option<String>) -> AppResult<Started> {
    let m = self::model(&model).ok_or_else(|| err("Unknown model."))?;
    let folder = checked_folder(&app, folder)?;
    let f = folder.clone();
    let program = crate::error::blocking(move || Ok(llama_server(&f))).await?.ok_or_else(|| {
        err(engine_hint(&None).unwrap_or_else(|| "llama.cpp isn't in the folder. Go back one step and download again.".into()))
    })?;
    let path = model_path(&folder, m);
    if !downloaded(&folder, m) {
        return Err(err(format!("{} isn't fully downloaded yet. Go back one step and press Download.", m.name)));
    }
    let db = app.state::<Db>();
    let previous = engine::load(&db).into_iter().find(|e| e.kind == Kind::Llamacpp);
    let ours_now = engine::stage_of(Kind::Llamacpp).filter(|(_, ours, _)| *ours);
    let port = match (&ours_now, &previous) {
        // The wizard ran before and Omnex's llama.cpp is running: restart it with this model on its port.
        (Some(_), Some(p)) => {
            engine::stop_ours(Kind::Llamacpp)?;
            tokio::time::sleep(Duration::from_millis(800)).await;
            p.port
        }
        _ => pick_port(port_busy).ok_or_else(|| err("Ports 8080 to 8099 are all in use. Close another server and try again."))?,
    };
    // One llama.cpp record per PC: keep the owner's "Start with Omnex" choice, start fresh otherwise.
    let record = engine::Engine {
        kind: Kind::Llamacpp,
        program: program.display().to_string(),
        model: path.display().to_string(),
        port,
        context: 8192,
        args: Vec::new(),
        autostart: previous.as_ref().is_some_and(|p| p.autostart),
        autostart_copy: String::new(),
    };
    engine::save(&db, record)?;
    engine::start_saved(&db, Kind::Llamacpp).await?;
    let started = Instant::now();
    loop {
        match engine::stage_of(Kind::Llamacpp) {
            Some((Stage::Ready, _, _)) => break,
            Some((Stage::Failed, _, detail)) => {
                let log = engine::recent_log(Kind::Llamacpp, 6).join("\n");
                return Err(err(format!("The engine stopped: {detail}{}", if log.is_empty() { String::new() } else { format!("\nLast lines of its log:\n{log}") })));
            }
            _ => {}
        }
        if started.elapsed() > Duration::from_secs(300) {
            return Err(err("The engine didn't get ready in 5 minutes. Open AI & Setup to see its log."));
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    // Connect: the llama.cpp row in Connections points at this port.
    let base = format!("http://127.0.0.1:{port}/v1");
    let def = crate::providers::def("llamacpp").ok_or_else(|| err("The llama.cpp connection is missing."))?;
    let current = crate::gateway::endpoint(&db, def);
    if reqwest::Url::parse(&current).ok().and_then(|u| u.port_or_known_default()) != Some(port) {
        db.provider_set_endpoint("llamacpp", Some(&base))?;
    }
    let test = test_message(crate::providers::http(), &base, m.id).await.map_err(err)?;
    let _ = db.audit("wizard.ready", &format!("{} on port {port}", m.id));
    Ok(Started { port, test })
}

/// Step 4 for a home AI that already runs (LM Studio, Ollama, llama.cpp): only the test message.
#[tauri::command]
pub async fn wizard_test_running(port: u16, model: String) -> AppResult<TestResult> {
    if ![8080u16, 1234, 11434].contains(&port) || model.len() > 512 || model.chars().any(char::is_control) {
        return Err(err("Choose one of the home AIs the wizard found."));
    }
    test_message(crate::providers::http(), &format!("http://127.0.0.1:{port}/v1"), &model).await.map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn hw(gpu: Option<(&str, u64)>, ram_gb: u64, free_gb: Option<u64>) -> Hardware {
        Hardware {
            gpu: gpu.map(|g| g.0.to_string()),
            brand: if gpu.is_some() { "amd".into() } else { String::new() },
            vram_mb: gpu.map(|g| g.1),
            unified: false,
            ram_bytes: ram_gb * 1_073_741_824,
            cores: 8,
            free_disk: free_gb.map(|g| g * GB),
            folder: "D:\\Omnex Home AI".into(),
        }
    }

    fn pick(r: &Recommendation) -> &Choice {
        r.pick.as_ref().expect("a pick")
    }

    #[test]
    fn no_card_runs_a_small_model_on_the_processor() {
        let r = recommend(&hw(None, 16, Some(500)), 0);
        assert_eq!(pick(&r).id, "qwen3-4b");
        assert_eq!(pick(&r).place, "cpu");
        assert!(pick(&r).speed_low >= 4, "{:?}", pick(&r));
        assert!(r.notes.iter().any(|n| n.contains("processor")), "{:?}", r.notes);
        assert!(r.blocked.is_none());
    }

    #[test]
    fn an_8gb_card_gets_the_8b_model_on_the_card() {
        let r = recommend(&hw(Some(("AMD Radeon RX 6600", 8_176)), 16, Some(500)), 0);
        assert_eq!(pick(&r).id, "qwen3-8b");
        assert_eq!(pick(&r).place, "gpu");
        assert!(pick(&r).speed_low > 15 && pick(&r).speed_high < 60, "{:?}", pick(&r));
        assert_eq!(pick(&r).download_bytes, 5_027_783_488);
        assert!(r.notes.is_empty(), "{:?}", r.notes);
    }

    #[test]
    fn a_24gb_card_gets_the_30b_model() {
        let r = recommend(&hw(Some(("NVIDIA GeForce RTX 3090", 24_576)), 64, Some(500)), 0);
        assert_eq!(pick(&r).id, "qwen3-30b-a3b");
        assert_eq!(pick(&r).place, "gpu");
        // 12 GB and 16 GB cards land in between.
        assert_eq!(pick(&recommend(&hw(Some(("RTX 3060", 12_288)), 32, Some(500)), 0)).id, "qwen3-14b");
        assert_eq!(pick(&recommend(&hw(Some(("RX 6800", 16_384)), 32, Some(500)), 0)).id, "qwen3-14b");
        // A 2 GB card doesn't help: the processor runs it.
        assert_eq!(pick(&recommend(&hw(Some(("GT 1030", 2_048)), 16, Some(500)), 0)).place, "cpu");
    }

    #[test]
    fn a_full_disk_picks_a_smaller_model_or_stops_with_the_reason() {
        let r = recommend(&hw(Some(("RTX 3090", 24_576)), 64, Some(4)), 0);
        assert_eq!(pick(&r).id, "qwen3-4b", "4 GB free fits only the 4B with room to spare");
        assert!(r.notes.iter().any(|n| n.contains("4.0 GB free") && n.contains("Qwen3 30B-A3B")), "{:?}", r.notes);
        let full = recommend(&hw(Some(("RTX 3090", 24_576)), 64, Some(1)), 0);
        assert!(full.pick.is_none());
        let why = full.blocked.expect("blocked");
        assert!(why.contains("Not enough free space") && why.contains("1.0 GB free") && why.contains("D:\\Omnex Home AI"), "{why}");
        // The engine download counts too.
        let tight = recommend(&hw(None, 16, Some(4)), 600_000_000);
        assert_eq!(pick(&tight).id, "qwen3-1.7b");
        // Unknown free space never blocks.
        assert!(recommend(&hw(None, 16, None), 0).pick.is_some());
    }

    #[test]
    fn very_little_memory_still_gets_the_smallest_model_with_a_warning() {
        let r = recommend(&hw(None, 4, Some(100)), 0);
        assert_eq!(pick(&r).id, "qwen3-1.7b");
        assert!(r.notes.iter().any(|n| n.contains("little memory")), "{:?}", r.notes);
    }

    #[test]
    fn every_model_is_an_official_checked_file_with_a_license() {
        for m in &MODELS {
            let f = m.file();
            assert!(f.url.starts_with("https://huggingface.co/Qwen/"), "{}", f.url);
            assert!(f.url.ends_with(f.name));
            assert_eq!(f.sha256.len(), 64);
            assert!(f.sha256.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
            assert!(u64::from(m.item.size_mb) * 1_000_000 >= f.size, "{} folder size", m.id);
            assert!(!m.license.is_empty());
            assert!(!m.item.windows_only, "models download on every system");
            assert!(crate::installs::downloads::allowed_host("huggingface.co"));
        }
        let sizes: Vec<u64> = MODELS.iter().map(WizModel::bytes).collect();
        assert!(sizes.windows(2).all(|w| w[0] < w[1]), "smallest first");
    }

    #[test]
    fn embedding_models_are_not_offered_for_the_test() {
        assert!(chat_model("qwen3.5-4b"));
        assert!(!chat_model("text-embedding-nomic-embed-text-v1.5"));
        assert!(!chat_model("bge-reranker-v2"));
    }

    #[test]
    fn the_first_free_port_is_used() {
        assert_eq!(pick_port(|_| false), Some(8080));
        assert_eq!(pick_port(|p| p == 8080), Some(8081));
        assert_eq!(pick_port(|_| true), None);
    }

    #[test]
    fn hidden_thinking_is_removed_from_the_test_answer() {
        assert_eq!(strip_think("<think>hmm</think>\nHello there!"), "Hello there!");
        assert_eq!(strip_think("Hi<think>unfinished"), "Hi");
        assert_eq!(strip_think("  plain  "), "plain");
    }

    async fn serve_once(reply: Option<&'static str>) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 8192];
            let n = socket.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            match reply {
                // Lost connection: the server goes away mid-request.
                None => drop(socket),
                Some(body) => {
                    assert!(req.contains("POST /v1/chat/completions"), "{req}");
                    assert!(req.contains("\"enable_thinking\":false") && req.contains("\"reasoning_effort\":\"none\""), "{req}");
                    let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                    socket.write_all(resp.as_bytes()).await.unwrap();
                }
            }
        });
        format!("http://{addr}/v1")
    }

    #[tokio::test]
    async fn the_test_message_gets_an_answer() {
        let base = serve_once(Some(r#"{"choices":[{"message":{"content":"<think></think>Welcome to Omnex!"}}],"usage":{"completion_tokens":5}}"#)).await;
        let r = test_message(&reqwest::Client::new(), &base, "qwen3-4b").await.unwrap();
        assert_eq!(r.reply, "Welcome to Omnex!");
        assert_eq!(r.tokens, Some(5));
    }

    #[tokio::test]
    async fn a_lost_connection_says_what_to_do() {
        let base = serve_once(None).await;
        let e = test_message(&reqwest::Client::new(), &base, "qwen3-4b").await.unwrap_err();
        assert!(e.contains("lost the connection") && e.contains("Try again"), "{e}");
        // Nothing listening at all reads the same way.
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let e = test_message(&reqwest::Client::new(), &format!("http://127.0.0.1:{port}/v1"), "x").await.unwrap_err();
        assert!(e.contains("lost the connection"), "{e}");
    }

    #[tokio::test]
    async fn an_error_or_empty_answer_is_not_a_pass() {
        let base = serve_once(Some(r#"{"choices":[{"message":{"content":"<think>only thinking"}}]}"#)).await;
        assert!(test_message(&reqwest::Client::new(), &base, "m").await.unwrap_err().contains("empty"));
    }
}
