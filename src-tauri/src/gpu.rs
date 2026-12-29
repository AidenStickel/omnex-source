//! N177: one graphics card reader for every brand (AMD, NVIDIA, Intel).
//!
//! - Windows: load comes from the "GPU Engine" performance counters for every engine type (3D,
//!   compute, copy, video...). Work from all programs on one engine is added up, and the busiest
//!   engine is the card's load, the way Task Manager does it. Home models run on the compute
//!   engines, so a 3D-only reading showed them as idle (F8).
//! - Memory in use comes from the "GPU Adapter Memory" counters; total memory from DXGI.
//! - Counters are added with their English names (PdhAddEnglishCounterW), so any Windows language works.
//! - NVIDIA cards also get heat and power from nvidia-smi when it's installed. Other systems
//!   (Linux) use nvidia-smi only; Apple GPUs don't report to apps.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

/// One graphics card right now. Memory is in MB, heat in °C, power in watts.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
    pub name: String,
    /// "nvidia", "amd", "intel", "apple" or "other".
    pub brand: String,
    pub load: Option<f64>,
    pub used_mb: Option<f64>,
    pub total_mb: Option<f64>,
    pub heat_c: Option<f64>,
    pub power_w: Option<f64>,
}

/// Every card plus a short note when some numbers can't be read.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub gpus: Vec<Gpu>,
    pub note: Option<String>,
}

impl Reading {
    /// The card a home model most likely runs on: the one with the most memory.
    pub fn main(&self) -> Option<&Gpu> {
        self.gpus.iter().max_by(|a, b| a.total_mb.unwrap_or(0.0).total_cmp(&b.total_mb.unwrap_or(0.0)))
    }
}

/// Brand from the PCI vendor id, or from the name when there is no id.
pub fn brand_of(name: &str, vendor: Option<u32>) -> &'static str {
    match vendor {
        Some(0x10DE) => return "nvidia",
        Some(0x1002 | 0x1022) => return "amd",
        Some(0x8086 | 0x8087) => return "intel",
        Some(0x106B) => return "apple",
        _ => {}
    }
    let n = name.to_lowercase();
    if n.contains("nvidia") || n.contains("geforce") || n.contains("quadro") {
        "nvidia"
    } else if n.contains("amd") || n.contains("radeon") {
        "amd"
    } else if n.contains("intel") {
        "intel"
    } else if n.contains("apple") {
        "apple"
    } else {
        "other"
    }
}

// ---------- nvidia-smi ----------

pub const NVIDIA_QUERY: &str = "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw";

/// Parses `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits`.
/// "[N/A]" fields stay empty.
pub fn parse_nvidia_smi(out: &str) -> Vec<Gpu> {
    out.lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|l| {
            let f: Vec<&str> = l.split(',').map(str::trim).collect();
            if f.len() < 5 {
                return None;
            }
            let name = f.first().filter(|n| !n.is_empty())?.to_string();
            let n = |i: usize| f.get(i).and_then(|s| s.parse::<f64>().ok());
            Some(Gpu { brand: "nvidia".into(), load: n(1).map(|l| l.clamp(0.0, 100.0)), used_mb: n(2), total_mb: n(3), heat_c: n(4), power_w: n(5), name })
        })
        .collect()
}

fn nvidia_smi() -> Option<Vec<Gpu>> {
    let mut cmd = std::process::Command::new("nvidia-smi");
    cmd.args([NVIDIA_QUERY, "--format=csv,noheader,nounits"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let o = cmd.output().ok()?;
    o.status.success().then(|| parse_nvidia_smi(&String::from_utf8_lossy(&o.stdout)))
}

// ---------- Windows performance counters ----------

/// The adapter part of a counter instance name, lower case: "0x00000000_0x14c8d0de".
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn luid_of(instance: &str) -> Option<String> {
    let i = instance.to_lowercase();
    let rest = &i[i.find("luid_")? + 5..];
    let mut parts = rest.splitn(3, '_');
    let (hi, lo) = (parts.next()?, parts.next()?);
    (hi.starts_with("0x") && lo.starts_with("0x")).then(|| format!("{hi}_{lo}"))
}

/// The LUID key DXGI gives for an adapter, in the same form as `luid_of`.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn luid_key(high: i32, low: u32) -> String {
    format!("0x{:08x}_0x{:08x}", high as u32, low)
}

/// Card load per adapter from "\GPU Engine(*)\Utilization Percentage" samples: the programs on each
/// engine are added up, and the busiest engine of any type wins (capped at 100).
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn engine_loads(samples: &[(String, f64)]) -> HashMap<String, f64> {
    let mut per_engine: HashMap<String, f64> = HashMap::new();
    for (inst, v) in samples {
        let i = inst.to_lowercase();
        let Some(luid) = luid_of(&i) else { continue };
        // "..._phys_0_eng_2_engtype_compute 0" -> engine "phys_0_eng_2".
        let engine = i.find("phys_").map(|p| &i[p..]).map(|s| s.split("_engtype_").next().unwrap_or(s)).unwrap_or("");
        if v.is_finite() && *v > 0.0 {
            *per_engine.entry(format!("{luid}|{engine}")).or_default() += v;
        } else {
            per_engine.entry(format!("{luid}|{engine}")).or_default();
        }
    }
    let mut out: HashMap<String, f64> = HashMap::new();
    for (k, v) in per_engine {
        let luid = k.split('|').next().unwrap_or_default().to_string();
        let e = out.entry(luid).or_default();
        *e = e.max(v.min(100.0));
    }
    out
}

/// Memory in use per adapter (bytes) from "\GPU Adapter Memory(*)\Dedicated Usage" samples.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn memory_used(samples: &[(String, f64)]) -> HashMap<String, f64> {
    let mut out: HashMap<String, f64> = HashMap::new();
    for (inst, v) in samples {
        if let Some(luid) = luid_of(inst) {
            *out.entry(luid).or_default() += v.max(0.0);
        }
    }
    out
}

/// One graphics adapter as DXGI lists it.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
#[derive(Clone, Debug, PartialEq)]
pub struct Adapter {
    pub name: String,
    pub vendor: u32,
    pub luid: String,
    pub total_mb: f64,
}

#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
const MB: f64 = 1_048_576.0;

/// Joins the adapters with their counters, then fills heat and power (and any missing number)
/// from nvidia-smi rows for NVIDIA cards.
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn combine(adapters: &[Adapter], loads: &HashMap<String, f64>, used: &HashMap<String, f64>, nvidia: &[Gpu]) -> Vec<Gpu> {
    let mut smi: Vec<Option<&Gpu>> = nvidia.iter().map(Some).collect();
    let mut out = Vec::new();
    for a in adapters {
        let brand = brand_of(&a.name, Some(a.vendor));
        let mut g = Gpu {
            name: a.name.clone(),
            brand: brand.into(),
            load: loads.get(&a.luid).copied(),
            used_mb: used.get(&a.luid).map(|b| b / MB),
            total_mb: (a.total_mb > 0.0).then_some(a.total_mb),
            heat_c: None,
            power_w: None,
        };
        if brand == "nvidia" {
            // Same name first, else the next unused NVIDIA row.
            let pick = smi.iter().position(|r| r.is_some_and(|r| r.name.eq_ignore_ascii_case(&a.name))).or_else(|| smi.iter().position(Option::is_some));
            if let Some(n) = pick.and_then(|i| smi[i].take()) {
                g.heat_c = n.heat_c;
                g.power_w = n.power_w;
                g.load = g.load.or(n.load);
                g.used_mb = g.used_mb.or(n.used_mb);
                g.total_mb = g.total_mb.or(n.total_mb);
            }
        }
        out.push(g);
    }
    if adapters.is_empty() {
        out.extend(nvidia.iter().cloned());
    }
    out
}

fn note_for(gpus: &[Gpu]) -> Option<String> {
    if gpus.is_empty() {
        return Some(if cfg!(target_os = "macos") {
            "Apple GPUs don't report load to apps; CPU and memory are shown.".into()
        } else if cfg!(windows) {
            "No graphics card found.".into()
        } else {
            "No NVIDIA card found (nvidia-smi isn't installed).".into()
        });
    }
    gpus.iter().any(|g| g.heat_c.is_none()).then(|| "Load and memory come from Windows. This card doesn't report its temperature to apps.".into())
}

#[cfg(windows)]
mod win {
    use super::Adapter;
    use std::sync::Mutex;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, DXGI_ERROR_NOT_FOUND};
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW, PDH_FMT, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
        PDH_MORE_DATA,
    };

    const PDH_FMT_NOCAP100: u32 = 0x8000;
    const MICROSOFT: u32 = 0x1414; // Basic Render Driver and other software adapters

    struct Query {
        query: PDH_HQUERY,
        engine: PDH_HCOUNTER,
        memory: PDH_HCOUNTER,
    }
    // The handles are only used while the mutex is held.
    unsafe impl Send for Query {}
    impl Drop for Query {
        fn drop(&mut self) {
            unsafe { PdhCloseQuery(self.query) };
        }
    }

    static QUERY: Mutex<Option<Query>> = Mutex::new(None);

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn open() -> Result<Query, String> {
        let mut query = PDH_HQUERY::default();
        let r = unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) };
        if r != 0 {
            return Err(format!("PdhOpenQuery failed ({r:#x})"));
        }
        let mut q = Query { query, engine: PDH_HCOUNTER::default(), memory: PDH_HCOUNTER::default() };
        for (path, slot) in [(r"\GPU Engine(*)\Utilization Percentage", &mut q.engine), (r"\GPU Adapter Memory(*)\Dedicated Usage", &mut q.memory)] {
            let w = wide(path);
            let r = unsafe { PdhAddEnglishCounterW(query, PCWSTR(w.as_ptr()), 0, slot) };
            if r != 0 {
                return Err(format!("This Windows has no GPU counters ({r:#x})"));
            }
        }
        // Utilization is a rate: it needs two samples. Prime once, wait a moment.
        unsafe { PdhCollectQueryData(query) };
        std::thread::sleep(std::time::Duration::from_millis(250));
        Ok(q)
    }

    fn array(counter: PDH_HCOUNTER) -> Vec<(String, f64)> {
        let fmt = PDH_FMT(PDH_FMT_DOUBLE.0 | PDH_FMT_NOCAP100);
        let (mut size, mut count) = (0u32, 0u32);
        let r = unsafe { PdhGetFormattedCounterArrayW(counter, fmt, &mut size, &mut count, None) };
        if r != PDH_MORE_DATA || size == 0 {
            return vec![];
        }
        // u64 words keep the item array aligned.
        let mut buf = vec![0u64; (size as usize).div_ceil(8) + 1];
        let items = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
        let r = unsafe { PdhGetFormattedCounterArrayW(counter, fmt, &mut size, &mut count, Some(items)) };
        if r != 0 {
            return vec![];
        }
        let items = unsafe { std::slice::from_raw_parts(items, count as usize) };
        items
            .iter()
            .filter(|it| it.FmtValue.CStatus == 0 || it.FmtValue.CStatus == 1) // valid or new data
            .filter_map(|it| {
                let name = unsafe { it.szName.to_string() }.ok()?;
                Some((name, unsafe { it.FmtValue.Anonymous.doubleValue }))
            })
            .collect()
    }

    /// Counter instance names with their values.
    pub type Samples = Vec<(String, f64)>;

    /// (engine samples, memory samples) since the last call.
    pub fn counters() -> Result<(Samples, Samples), String> {
        let mut g = QUERY.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_none() {
            *g = Some(open()?);
        }
        let q = g.as_ref().ok_or("no query")?;
        let r = unsafe { PdhCollectQueryData(q.query) };
        if r != 0 {
            *g = None; // open again next time
            return Err(format!("PdhCollectQueryData failed ({r:#x})"));
        }
        Ok((array(q.engine), array(q.memory)))
    }

    /// Hardware adapters with their dedicated memory, from DXGI.
    pub fn adapters() -> Result<Vec<Adapter>, String> {
        let f: IDXGIFactory1 = unsafe { CreateDXGIFactory1() }.map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for i in 0.. {
            let a = match unsafe { f.EnumAdapters1(i) } {
                Ok(a) => a,
                Err(e) if e.code() == DXGI_ERROR_NOT_FOUND => break,
                Err(e) => return Err(e.to_string()),
            };
            let Ok(d) = (unsafe { a.GetDesc1() }) else { continue };
            if d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 || d.VendorId == MICROSOFT {
                continue;
            }
            let end = d.Description.iter().position(|&c| c == 0).unwrap_or(d.Description.len());
            out.push(Adapter {
                name: String::from_utf16_lossy(&d.Description[..end]).trim().to_string(),
                vendor: d.VendorId,
                luid: super::luid_key(d.AdapterLuid.HighPart, d.AdapterLuid.LowPart),
                total_mb: d.DedicatedVideoMemory as f64 / super::MB,
            });
        }
        Ok(out)
    }
}

#[cfg(windows)]
fn read_now() -> Reading {
    static ADAPTERS: Mutex<Option<(Instant, Vec<Adapter>)>> = Mutex::new(None);
    let adapters = {
        let mut c = ADAPTERS.lock().unwrap_or_else(|e| e.into_inner());
        if c.as_ref().is_none_or(|(at, _)| at.elapsed() > Duration::from_secs(60)) {
            *c = Some((Instant::now(), win::adapters().unwrap_or_default()));
        }
        c.as_ref().map(|x| x.1.clone()).unwrap_or_default()
    };
    let (engines, memory) = win::counters().unwrap_or_default();
    let nvidia = if adapters.iter().any(|a| brand_of(&a.name, Some(a.vendor)) == "nvidia") || adapters.is_empty() { nvidia_smi().unwrap_or_default() } else { vec![] };
    let gpus = combine(&adapters, &engine_loads(&engines), &memory_used(&memory), &nvidia);
    Reading { note: note_for(&gpus), gpus }
}

#[cfg(not(windows))]
fn read_now() -> Reading {
    let gpus = if cfg!(target_os = "macos") { vec![] } else { nvidia_smi().unwrap_or_default() };
    Reading { note: note_for(&gpus), gpus }
}

static LAST: Mutex<Option<(Instant, Reading)>> = Mutex::new(None);

/// Every graphics card right now. Readings less than 1.5 s old are reused, so several screens
/// polling at once share one sample. Blocking (the first call on Windows waits about 0.25 s).
pub fn read() -> Reading {
    let mut g = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, r)) = g.as_ref()
        && at.elapsed() < Duration::from_millis(1_500)
    {
        return r.clone();
    }
    let r = read_now();
    *g = Some((Instant::now(), r.clone()));
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    /// "instance<TAB>value" lines, as saved from the counters.
    fn samples(text: &str) -> Vec<(String, f64)> {
        text.lines()
            .filter_map(|l| {
                let (i, v) = l.trim_end_matches('\r').rsplit_once('\t')?;
                Some((i.to_string(), v.trim().parse().ok()?))
            })
            .collect()
    }

    const RX_ENGINE: &str = include_str!("../fixtures/gpu/rx6600_engine.tsv");
    const RX_MEM: &str = include_str!("../fixtures/gpu/rx6600_mem.tsv");
    const RX_LUID: &str = "0x00000000_0x14c8d0de";

    fn rx6600() -> Adapter {
        Adapter { name: "AMD Radeon RX 6600".into(), vendor: 0x1002, luid: RX_LUID.into(), total_mb: 8176.0 }
    }

    #[test]
    fn rx6600_shows_a_home_model_on_the_compute_engine() {
        // Saved on an RX 6600 while llama.cpp (Vulkan) wrote an answer.
        let s = samples(RX_ENGINE);
        assert_eq!(s.len(), 387);
        let loads = engine_loads(&s);
        let load = loads[RX_LUID];
        assert!(load > 95.0 && load <= 100.0, "load {load}");
        // The old reader added up 3D engines only and saw a mostly idle card.
        let old: f64 = s.iter().filter(|(i, _)| i.ends_with("engtype_3d")).map(|(_, v)| v).sum();
        assert!(old < 20.0, "3D only: {old}");
        // The second (idle) adapter has its own reading.
        assert_eq!(loads["0x00000000_0x000281cd"], 0.0);
    }

    #[test]
    fn rx6600_memory_and_total() {
        let used = memory_used(&samples(RX_MEM));
        let g = combine(&[rx6600()], &engine_loads(&samples(RX_ENGINE)), &used, &[]);
        assert_eq!(g.len(), 1);
        let g = &g[0];
        assert_eq!((g.name.as_str(), g.brand.as_str()), ("AMD Radeon RX 6600", "amd"));
        let used = g.used_mb.unwrap();
        assert!((used - 5426.6).abs() < 1.0, "used {used}");
        assert_eq!(g.total_mb, Some(8176.0));
        assert_eq!((g.heat_c, g.power_w), (None, None));
        assert!(note_for(std::slice::from_ref(g)).unwrap().contains("temperature"));
    }

    #[test]
    fn nvidia_counters_take_the_busiest_engine_and_smi_adds_heat() {
        let s = samples(include_str!("../fixtures/gpu/rtx4070_engine.tsv"));
        let loads = engine_loads(&s);
        // Compute_0 is busiest; mixed-case names match DXGI's lower-case key.
        assert_eq!(loads[&luid_key(0, 0xD3F9)], 88.5);
        // Two programs on one engine are added up.
        assert_eq!(loads[&luid_key(0, 0xE04C)], 21.0);
        let used = memory_used(&samples(include_str!("../fixtures/gpu/rtx4070_mem.tsv")));
        let smi = parse_nvidia_smi(include_str!("../fixtures/gpu/rtx4070_smi.csv"));
        let adapters = [
            Adapter { name: "Intel(R) UHD Graphics 770".into(), vendor: 0x8086, luid: luid_key(0, 0xE04C), total_mb: 128.0 },
            Adapter { name: "NVIDIA GeForce RTX 4070".into(), vendor: 0x10DE, luid: luid_key(0, 0xD3F9), total_mb: 12282.0 },
        ];
        let g = combine(&adapters, &loads, &used, &smi);
        assert_eq!(g[0].brand, "intel");
        assert_eq!(g[0].heat_c, None);
        let n = &g[1];
        assert_eq!(n.brand, "nvidia");
        assert_eq!(n.load, Some(88.5));
        assert_eq!(n.used_mb, Some(8704.0));
        assert_eq!(n.total_mb, Some(12282.0));
        assert_eq!((n.heat_c, n.power_w), (Some(71.0), Some(182.4)));
        let r = Reading { gpus: g.clone(), note: None };
        assert_eq!(r.main().unwrap().name, "NVIDIA GeForce RTX 4070");
    }

    #[test]
    fn reads_nvidia_smi() {
        let g = parse_nvidia_smi("NVIDIA GeForce RTX 4070, 37, 5120, 12282, 64, 88.40\n\n");
        assert_eq!(g.len(), 1);
        assert_eq!(g[0], Gpu { name: "NVIDIA GeForce RTX 4070".into(), brand: "nvidia".into(), load: Some(37.0), used_mb: Some(5120.0), total_mb: Some(12282.0), heat_c: Some(64.0), power_w: Some(88.4) });
        let na = parse_nvidia_smi("X, [N/A], 1, 2, 50, [N/A]");
        assert_eq!((na[0].load, na[0].power_w), (None, None));
        assert!(parse_nvidia_smi(", 1, 2, 3, 4").is_empty());
        assert!(parse_nvidia_smi("garbage").is_empty());
    }

    #[test]
    fn nvidia_smi_alone_when_there_are_no_adapters() {
        let smi = parse_nvidia_smi("NVIDIA A, 10, 1, 2, 40, 50");
        assert_eq!(combine(&[], &HashMap::new(), &HashMap::new(), &smi), smi);
    }

    #[test]
    fn luids_and_brands() {
        assert_eq!(luid_of("pid_4_luid_0x00000000_0x14C8D0DE_phys_0_eng_4_engtype_Copy").as_deref(), Some(RX_LUID));
        assert_eq!(luid_of("luid_0x00000000_0x000281cd_phys_0").as_deref(), Some("0x00000000_0x000281cd"));
        assert_eq!(luid_of("_Total"), None);
        assert_eq!(luid_key(-1, 0x14c8d0de), "0xffffffff_0x14c8d0de");
        assert_eq!(brand_of("Whatever", Some(0x1002)), "amd");
        assert_eq!(brand_of("NVIDIA GeForce GTX 1080", None), "nvidia");
        assert_eq!(brand_of("Intel(R) Arc(TM) A770", None), "intel");
        assert_eq!(brand_of("Mystery", None), "other");
    }

    #[test]
    fn no_card_note() {
        assert!(note_for(&[]).is_some());
        let hot = Gpu { heat_c: Some(50.0), ..Default::default() };
        assert_eq!(note_for(&[hot]), None);
    }

    /// Live reading from this PC: `cargo test gpu::tests::live_reading -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_reading() {
        let r = read_now();
        std::thread::sleep(Duration::from_secs(2));
        let r2 = read_now();
        println!("first: {r:?}\nafter 2 s: {r2:?}");
    }
}
