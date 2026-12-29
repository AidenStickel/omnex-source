//! What this PC can handle: graphics card (DXGI through gpu.rs, WMI as a fallback), memory, processor,
//! free disk, which accelerators exist (CUDA, Vulkan, ROCm/HIP, Metal), what LM Studio and Ollama have
//! installed and loaded, and what else is holding graphics memory now. Parsers are pure (tests feed
//! saved outputs); `read()` does the real reading and never changes anything.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::catalog::Source;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Accel {
    pub cuda: bool,
    pub vulkan: bool,
    pub rocm: bool,
    pub metal: bool,
}

impl Accel {
    pub fn has(&self, name: &str) -> bool {
        match name {
            "cuda" => self.cuda,
            "vulkan" => self.vulkan,
            "rocm" => self.rocm,
            "metal" => self.metal,
            _ => false,
        }
    }
    pub fn any(&self) -> bool {
        self.cuda || self.vulkan || self.rocm || self.metal
    }
}

/// Something holding graphics memory right now.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Loaded {
    pub what: String,
    pub vram_mb: u32,
    /// A model id from the catalog when it is one of the slot models.
    pub model: Option<String>,
}

/// A model LM Studio or Ollama has on disk.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Installed {
    pub source: Source,
    pub key: String,
    pub name: String,
    pub params: String,
    pub bytes: u64,
    /// "llm", "vlm" or "embedding".
    pub kind: String,
    pub vision: bool,
    pub loaded: bool,
    pub vram_bytes: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct System {
    pub gpu_name: String,
    /// "nvidia", "amd", "intel", "apple" or "" (none found).
    pub gpu_brand: String,
    pub vram_mb: u32,
    pub vram_used_mb: Option<u32>,
    /// The card's memory is shared with the processor (Apple silicon).
    pub unified: bool,
    pub ram_mb: u32,
    pub ram_free_mb: u32,
    pub cpu: String,
    pub cores: u32,
    pub disk_free_mb: u64,
    pub models_drive: String,
    pub accel: Accel,
    pub loaded: Vec<Loaded>,
    pub installed: Vec<Installed>,
    /// Omnex download / Installs ids that are on this PC.
    pub omnex_installed: Vec<String>,
    /// Local servers answering now (ports).
    pub ports_up: Vec<u16>,
    pub lmstudio_up: bool,
    pub ollama_up: bool,
    pub game_mode: bool,
    pub notes: Vec<String>,
}

#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
const MB: u64 = 1_048_576;

/// `Get-CimInstance Win32_VideoController | Select Name,AdapterRAM,AdapterCompatibility | ConvertTo-Json`:
/// one object or a list. AdapterRAM is a 32-bit number, so cards with 4 GB or more read as about 4 GB;
/// those come back as None (use DXGI's number instead).
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn parse_wmi_video(text: &str) -> Vec<(String, Option<u32>)> {
    let v: Value = serde_json::from_str(text.trim()).unwrap_or(Value::Null);
    let rows = match v {
        Value::Array(a) => a,
        Value::Object(_) => vec![v],
        _ => vec![],
    };
    rows.iter()
        .filter_map(|r| {
            let name = r["Name"].as_str()?.trim().to_string();
            if name.contains("Basic Display") || name.contains("Remote Display") {
                return None;
            }
            let ram = r["AdapterRAM"].as_u64().filter(|b| *b > 0 && *b < 4_000_000_000).map(|b| (b / MB) as u32);
            Some((name, ram))
        })
        .collect()
}

/// `lms ls --json`.
pub fn parse_lms_json(text: &str) -> Vec<Installed> {
    let v: Value = serde_json::from_str(text.trim()).unwrap_or(Value::Null);
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|m| {
                    let key = m["modelKey"].as_str()?;
                    Some(Installed {
                        source: Source::Lmstudio,
                        key: key.into(),
                        name: m["displayName"].as_str().unwrap_or(key).into(),
                        params: m["paramsString"].as_str().unwrap_or("").into(),
                        bytes: m["sizeBytes"].as_u64().unwrap_or(0),
                        kind: m["type"].as_str().unwrap_or("llm").into(),
                        vision: m["vision"].as_bool().unwrap_or(false),
                        ..Default::default()
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The table `lms ls` prints (older LM Studio without --json). Size like "3.38 GB" / "84.11 MB".
pub fn parse_lms_table(text: &str) -> Vec<Installed> {
    let mut out = Vec::new();
    let mut kind = "llm";
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("LLM") || t.starts_with("EMBEDDING") {
            kind = if t.starts_with("LLM") { "llm" } else { "embedding" };
            continue;
        }
        let cols: Vec<&str> = t.split("  ").map(str::trim).filter(|c| !c.is_empty()).collect();
        if cols.len() < 3 || t.starts_with("You have") {
            continue;
        }
        let size_at = cols.iter().position(|c| c.ends_with(" GB") || c.ends_with(" MB"));
        let Some(si) = size_at else { continue };
        let (n, unit) = cols[si].split_once(' ').unwrap_or(("0", "GB"));
        let bytes = n.parse::<f64>().unwrap_or(0.0) * if unit == "GB" { 1e9 } else { 1e6 };
        let params = cols.get(1).filter(|c| billions_like(c)).map(|c| c.to_string()).unwrap_or_default();
        out.push(Installed {
            source: Source::Lmstudio,
            key: cols[0].into(),
            name: cols[0].into(),
            params,
            bytes: bytes as u64,
            kind: kind.into(),
            loaded: t.contains("LOADED"),
            ..Default::default()
        });
    }
    out
}

fn billions_like(s: &str) -> bool {
    super::catalog::billions(s).is_some()
}

/// LM Studio's `/api/v1/models`: loaded instances and the vision capability.
pub fn parse_lmstudio_api(v: &Value) -> Vec<Installed> {
    v["models"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|m| {
                    let key = m["key"].as_str()?;
                    let kind = m["type"].as_str().unwrap_or("llm");
                    Some(Installed {
                        source: Source::Lmstudio,
                        key: key.into(),
                        name: m["display_name"].as_str().unwrap_or(key).into(),
                        params: m["params_string"].as_str().unwrap_or("").into(),
                        bytes: m["size_bytes"].as_u64().unwrap_or(0),
                        kind: kind.into(),
                        vision: kind == "vlm" || m["capabilities"]["vision"].as_bool().unwrap_or(false),
                        loaded: m["loaded_instances"].as_array().is_some_and(|l| !l.is_empty()),
                        vram_bytes: None,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Ollama's `/api/tags` and `/api/ps` (what is loaded and how much of it sits on the card).
pub fn parse_ollama(tags: &Value, ps: &Value) -> Vec<Installed> {
    let running = ps["models"].as_array().cloned().unwrap_or_default();
    tags["models"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|m| {
                    let key = m["name"].as_str()?;
                    let live = running.iter().find(|r| r["name"].as_str() == Some(key));
                    let families = m["details"]["families"].as_array().cloned().unwrap_or_default();
                    let vision = families.iter().any(|f| matches!(f.as_str(), Some("clip" | "mllama" | "qwen25vl" | "gemma3")));
                    let embed = families.iter().any(|f| matches!(f.as_str(), Some("bert" | "nomic-bert"))) || key.contains("embed");
                    Some(Installed {
                        source: Source::Ollama,
                        key: key.into(),
                        name: key.into(),
                        params: m["details"]["parameter_size"].as_str().unwrap_or("").into(),
                        bytes: m["size"].as_u64().unwrap_or(0),
                        kind: if embed { "embedding" } else if vision { "vlm" } else { "llm" }.into(),
                        vision,
                        loaded: live.is_some(),
                        vram_bytes: live.and_then(|r| r["size_vram"].as_u64()),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Accelerators from the runtime files present (`exists` is the file check; tests pass a fake).
pub fn accel_from(windows: bool, mac: bool, exists: &dyn Fn(&str) -> bool) -> Accel {
    if mac {
        return Accel { metal: true, ..Default::default() };
    }
    if windows {
        Accel {
            cuda: exists("nvcuda.dll"),
            vulkan: exists("vulkan-1.dll"),
            rocm: exists("amdhip64.dll") || exists("amdhip64_6.dll") || exists("amdhip64_7.dll"),
            metal: false,
        }
    } else {
        Accel {
            cuda: exists("libcuda.so.1") || exists("libcuda.so"),
            vulkan: exists("libvulkan.so.1"),
            rocm: exists("libamdhip64.so"),
            metal: false,
        }
    }
}

/// Graphics memory held by others: what the card says is used minus what slot models account for.
pub fn others_mb(used_mb: Option<u32>, ours: &[Loaded]) -> u32 {
    let mine: u32 = ours.iter().filter(|l| l.model.is_some()).map(|l| l.vram_mb).sum();
    used_mb.unwrap_or(0).saturating_sub(mine)
}

/// Fills the card's numbers from gpu.rs's reading (DXGI + counters on Windows), else WMI.
pub fn gpu_into(s: &mut System, reading: &crate::gpu::Reading, wmi: &[(String, Option<u32>)]) {
    if let Some(g) = reading.main() {
        s.gpu_name = g.name.clone();
        s.gpu_brand = g.brand.clone();
        s.vram_mb = g.total_mb.unwrap_or(0.0) as u32;
        s.vram_used_mb = g.used_mb.map(|u| u as u32);
    } else if let Some((name, ram)) = wmi.iter().max_by_key(|w| w.1.unwrap_or(0)) {
        s.gpu_name = name.clone();
        s.gpu_brand = crate::gpu::brand_of(name, None).into();
        s.vram_mb = ram.unwrap_or(0);
        if ram.is_none() {
            s.notes.push("The card's memory couldn't be read exactly (Windows reports at most 4 GB); treating it as 4 GB.".into());
            s.vram_mb = 4096;
        }
    }
    if s.gpu_brand == "apple" {
        s.unified = true;
    }
}
