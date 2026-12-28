//! What this PC has: processor, cores, RAM, graphics card + memory + backend (CUDA, ROCm, Vulkan, Metal), free
//! space per drive, the OS and Ollama's models folder. Built from model_slots' reading (probe.rs, which uses gpu.rs
//! and sysinfo) so there is one hardware reader; the parsers here are pure and tested.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::model_slots::detect::{Installed, System};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Drive {
    /// "G:\" on Windows, "/" or "/Volumes/X" elsewhere.
    pub mount: String,
    pub free_mb: u64,
    pub total_mb: u64,
    pub removable: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Specs {
    pub cpu: String,
    /// Logical processors (threads).
    pub cores: u32,
    pub ram_mb: u32,
    pub gpu: String,
    /// "nvidia", "amd", "intel", "apple" or "".
    pub gpu_brand: String,
    pub vram_mb: u32,
    /// Card memory held by other programs now (the voice server, games…).
    pub vram_others_mb: u32,
    /// "CUDA", "ROCm", "Vulkan", "Metal" or "CPU only".
    pub backend: String,
    /// Apple silicon: the card shares the RAM.
    pub unified: bool,
    pub os: String,
    pub drives: Vec<Drive>,
    /// Where Ollama keeps models (its own setting; Omnex never moves them).
    pub ollama_dir: String,
    pub ollama_up: bool,
    /// Ollama models on this PC (tags) with their sizes in MB.
    pub ollama_models: Vec<(String, u32)>,
    /// Omnex download / Installs ids on this PC (speech and voice files).
    pub omnex_installed: Vec<String>,
    pub lmstudio_embed: bool,
    pub notes: Vec<String>,
}

/// The backend a local runtime would use on this card.
pub fn backend_of(brand: &str, accel: &crate::model_slots::detect::Accel, unified: bool) -> &'static str {
    if unified || accel.metal || brand == "apple" {
        "Metal"
    } else if brand == "nvidia" && accel.cuda {
        "CUDA"
    } else if brand == "amd" && accel.rocm {
        "ROCm"
    } else if accel.vulkan && !brand.is_empty() {
        "Vulkan"
    } else if accel.cuda {
        "CUDA"
    } else {
        "CPU only"
    }
}

/// The specs from model_slots' reading plus the drive list and Ollama's folder.
pub fn from_system(s: &System, drives: Vec<Drive>, os: &str, ollama_dir: &str) -> Specs {
    // Text models loaded in Ollama / LM Studio make room when another is asked for; the voice server and games don't.
    let swappable: Vec<_> = s.loaded.iter().filter(|l| l.model.as_deref().is_some_and(|m| m.starts_with("ollama:") || m.starts_with("lmstudio:"))).cloned().collect();
    let others = crate::model_slots::detect::others_mb(s.vram_used_mb, &swappable);
    let ollama_models = s.installed.iter().filter(|i| i.source == crate::model_slots::catalog::Source::Ollama).map(|i: &Installed| (i.key.clone(), (i.bytes / 1_000_000) as u32)).collect();
    let lmstudio_embed = s.installed.iter().any(|i| i.source == crate::model_slots::catalog::Source::Lmstudio && i.key.contains("nomic-embed"));
    let mut notes = s.notes.clone();
    if s.vram_mb == 0 && !s.unified {
        notes.push("No graphics card memory was found, so models run on the processor.".into());
    }
    Specs {
        cpu: s.cpu.clone(),
        cores: s.cores,
        ram_mb: s.ram_mb,
        gpu: s.gpu_name.clone(),
        gpu_brand: s.gpu_brand.clone(),
        vram_mb: s.vram_mb,
        vram_others_mb: others.min(s.vram_mb),
        backend: backend_of(&s.gpu_brand, &s.accel, s.unified).into(),
        unified: s.unified,
        os: os.into(),
        drives,
        ollama_dir: ollama_dir.into(),
        ollama_up: s.ollama_up,
        ollama_models,
        omnex_installed: s.omnex_installed.clone(),
        lmstudio_embed,
        notes,
    }
}

/// `reg query HKCU\Environment /v OLLAMA_MODELS` → the folder (REG_SZ or REG_EXPAND_SZ).
pub fn parse_reg_value(text: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let t = l.trim();
        let rest = t.strip_prefix("OLLAMA_MODELS")?.trim_start();
        let (kind, v) = rest.split_once(char::is_whitespace)?;
        kind.starts_with("REG_").then(|| v.trim().to_string()).filter(|v| !v.is_empty())
    })
}

/// Ollama's models folder: its OLLAMA_MODELS variable (this process, then the user's saved one on Windows), else
/// the default under the home folder. `reg` is the registry reading (tests pass a fake).
pub fn ollama_dir(env: Option<String>, reg: Option<String>, home: &Path) -> PathBuf {
    env.filter(|v| !v.trim().is_empty())
        .or_else(|| reg.as_deref().and_then(parse_reg_value))
        .map(|v| PathBuf::from(v.trim()))
        .unwrap_or_else(|| home.join(".ollama").join("models"))
}

/// The drive a path is on (the longest mount that starts it, case-insensitive).
pub fn drive_of<'a>(path: &str, drives: &'a [Drive]) -> Option<&'a Drive> {
    let p = path.to_ascii_lowercase().replace('/', "\\");
    drives
        .iter()
        .filter(|d| {
            let m = d.mount.to_ascii_lowercase().replace('/', "\\");
            !m.is_empty() && p.starts_with(&m)
        })
        .max_by_key(|d| d.mount.len())
        .or_else(|| drives.iter().find(|d| d.mount == "/" && path.starts_with('/')))
}

/// The drive with the most free space (owner's answer 4: the default), skipping removable drives when others exist.
pub fn roomiest(drives: &[Drive]) -> Option<&Drive> {
    let fixed: Vec<&Drive> = drives.iter().filter(|d| !d.removable).collect();
    let pool: Vec<&Drive> = if fixed.is_empty() { drives.iter().collect() } else { fixed };
    pool.into_iter().max_by(|a, b| a.free_mb.cmp(&b.free_mb).then_with(|| b.mount.cmp(&a.mount)))
}

/// Every drive sysinfo lists (deduplicated by mount).
pub fn read_drives() -> Vec<Drive> {
    let Ok(disks) = sysinfo::Disks::new_with_refreshed_list() else { return vec![] };
    let mut out: Vec<Drive> = Vec::new();
    for d in disks.iter() {
        let mount = d.mount_point().display().to_string();
        if out.iter().any(|x| x.mount == mount) || d.total_space() == 0 {
            continue;
        }
        out.push(Drive { mount, free_mb: d.available_space() / 1_000_000, total_mb: d.total_space() / 1_000_000, removable: d.is_removable() });
    }
    out.sort_by(|a, b| a.mount.cmp(&b.mount));
    out
}

#[cfg(windows)]
fn reg_ollama() -> Option<String> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("reg").args(["query", "HKCU\\Environment", "/v", "OLLAMA_MODELS"]).creation_flags(0x0800_0000).output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).to_string())
}

#[cfg(not(windows))]
fn reg_ollama() -> Option<String> {
    None
}

/// Ollama's models folder on this PC.
pub fn read_ollama_dir() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default();
    ollama_dir(std::env::var("OLLAMA_MODELS").ok(), reg_ollama(), &home)
}

/// "Windows 10 Home 19045", "macOS 15.2"…
pub fn os_name() -> String {
    sysinfo::System::long_os_version().unwrap_or_else(|_| std::env::consts::OS.to_string())
}
