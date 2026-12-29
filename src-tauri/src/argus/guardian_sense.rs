//! Argus Guardian, health readings (owner's answers 7a and 12). One snapshot for the window's rules:
//! - CPU load, RAM and the processor temperature from `localtools::sample` (sysinfo); the graphics card from
//!   N177 (`gpu::read`): load, memory, and heat where the card reports it (NVIDIA via nvidia-smi).
//! - Temperatures AMD cards and most processors don't give apps: LibreHardwareMonitor's (or OpenHardwareMonitor's)
//!   local web server (http://127.0.0.1:8085/data.json) when the owner runs it. Nothing is installed or downloaded.
//! - Graphics memory per program: the "GPU Process Memory(*)\Dedicated Usage" counters (the 2026-12-27 lesson:
//!   SignalRGB held 3 GB of the 8 GB card and slowed the home AI 10x).
//! - Programs by RAM and CPU, fixed disks, the game being played (a program in a launcher's game folder) and
//!   whether something fills the screen.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Proc {
    pub pid: u32,
    pub name: String,
    pub mb: f64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CpuProc {
    pub pid: u32,
    pub name: String,
    pub pct: f64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GameNow {
    pub pid: u32,
    pub name: String,
    pub exe: String,
    pub launcher: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuNow {
    pub name: String,
    pub load: Option<f64>,
    pub used_mb: Option<f64>,
    pub total_mb: Option<f64>,
    pub heat_c: Option<f64>,
    pub hotspot_c: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiskNow {
    pub mount: String,
    pub free_gb: f64,
    pub total_gb: f64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub at: i64,
    pub cpu_load: Option<f64>,
    pub cpu_c: Option<f64>,
    pub temp_source: String,
    pub gpu: Option<GpuNow>,
    pub ram_used_mb: f64,
    pub ram_total_mb: f64,
    pub disks: Vec<DiskNow>,
    pub gpu_procs: Vec<Proc>,
    pub ram_procs: Vec<Proc>,
    pub cpu_procs: Vec<CpuProc>,
    pub game: Option<GameNow>,
    pub fullscreen: bool,
    pub temp_note: Option<String>,
}

const MB: f64 = 1_048_576.0;
const GB: f64 = 1_073_741_824.0;
pub const LHM_URL: &str = "http://127.0.0.1:8085/data.json";

// ---------- graphics memory per program ----------

/// "pid_1234_luid_0x00000000_0x14C8D0DE_phys_0" → 1234.
pub fn pid_of(instance: &str) -> Option<u32> {
    let i = instance.to_ascii_lowercase();
    let rest = i.strip_prefix("pid_")?;
    rest.split('_').next()?.parse().ok()
}

/// Bytes of dedicated graphics memory per program (all cards added up).
pub fn gpu_mem_by_pid(samples: &[(String, f64)]) -> HashMap<u32, f64> {
    let mut out: HashMap<u32, f64> = HashMap::new();
    for (inst, v) in samples {
        if let Some(pid) = pid_of(inst)
            && v.is_finite()
            && *v > 0.0
        {
            *out.entry(pid).or_default() += v;
        }
    }
    out
}

// ---------- LibreHardwareMonitor ----------

#[derive(Debug, Default, PartialEq, Clone, Copy)]
pub struct Temps {
    pub cpu: Option<f64>,
    pub gpu: Option<f64>,
    pub hotspot: Option<f64>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Hw {
    None,
    Cpu,
    Gpu,
}

fn classify(node: &Value) -> Option<Hw> {
    let img = node.get("ImageURL").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
    let text = node.get("Text").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
    if img.contains("cpu") {
        return Some(Hw::Cpu);
    }
    if img.contains("ati") || img.contains("nvidia") || img.contains("gpu") {
        return Some(Hw::Gpu);
    }
    if ["radeon", "geforce", "rtx ", "gtx ", "intel arc", "nvidia"].iter().any(|k| text.contains(k)) {
        return Some(Hw::Gpu);
    }
    if ["ryzen", "core i", "core(tm)", "xeon", "threadripper", "athlon", "core ultra"].iter().any(|k| text.contains(k)) {
        return Some(Hw::Cpu);
    }
    None
}

/// "52,6 °C" / "45.0 °C" → 52.6 / 45.0 (only Celsius readings).
pub fn celsius(v: &str) -> Option<f64> {
    if !v.contains("°C") {
        return None;
    }
    let num: String = v.chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',' || *c == '-').collect();
    num.replace(',', ".").parse().ok().filter(|t: &f64| (-20.0..150.0).contains(t))
}

fn walk(node: &Value, hw: Hw, hw_name: &str, out: &mut Vec<(Hw, String, String, f64)>) {
    let (hw, hw_name) = match classify(node) {
        Some(k) => (k, node.get("Text").and_then(Value::as_str).unwrap_or("").to_string()),
        None => (hw, hw_name.to_string()),
    };
    if let Some(c) = node.get("Value").and_then(Value::as_str).and_then(celsius)
        && hw != Hw::None
    {
        out.push((hw, hw_name.clone(), node.get("Text").and_then(Value::as_str).unwrap_or("").to_string(), c));
    }
    if let Some(kids) = node.get("Children").and_then(Value::as_array) {
        for k in kids {
            walk(k, hw, &hw_name, out);
        }
    }
}

/// Processor and graphics card temperatures from LibreHardwareMonitor's data.json. With several cards, the one
/// whose name matches `gpu_hint` (the card N177 calls main) wins.
pub fn parse_lhm(v: &Value, gpu_hint: &str) -> Temps {
    let mut all = Vec::new();
    walk(v, Hw::None, "", &mut all);
    let pick = |list: &[&(Hw, String, String, f64)], prefs: &[&str]| -> Option<f64> {
        for p in prefs {
            if let Some(x) = list.iter().find(|x| x.2.to_ascii_lowercase().contains(p)) {
                return Some(x.3);
            }
        }
        None
    };
    let cpus: Vec<_> = all.iter().filter(|x| x.0 == Hw::Cpu).collect();
    let cpu = pick(&cpus, &["tctl/tdie", "cpu package", "tdie", "tctl", "package", "core average"]).or_else(|| cpus.iter().map(|x| x.3).reduce(f64::max));
    let hint = gpu_hint.to_ascii_lowercase();
    let mut gpus: Vec<_> = all.iter().filter(|x| x.0 == Hw::Gpu).collect();
    if !hint.is_empty() && gpus.iter().any(|x| x.1.to_ascii_lowercase().contains(&hint) || hint.contains(&x.1.to_ascii_lowercase())) {
        gpus.retain(|x| x.1.to_ascii_lowercase().contains(&hint) || hint.contains(&x.1.to_ascii_lowercase()));
    }
    let hot = |x: &&(Hw, String, String, f64)| {
        let l = x.2.to_ascii_lowercase();
        l.contains("hot spot") || l.contains("hotspot") || l.contains("junction")
    };
    let hotspot = gpus.iter().find(|x| hot(x)).map(|x| x.3);
    let core: Vec<_> = gpus.iter().filter(|x| !hot(x)).copied().collect();
    let gpu = pick(&core, &["gpu core", "core"]).or_else(|| core.first().map(|x| x.3));
    Temps { cpu, gpu, hotspot }
}

// ---------- games ----------

/// Launcher game folders: (part of the path, launcher). The game's name is the folder right after it.
const GAME_DIRS: &[(&str, &str)] = &[
    ("\\steamapps\\common\\", "Steam"),
    ("\\epic games\\", "Epic"),
    ("\\riot games\\", "Riot"),
    ("\\ea games\\", "EA"),
    ("\\origin games\\", "EA"),
    ("\\gog galaxy\\games\\", "GOG"),
    ("\\gog games\\", "GOG"),
    ("\\ubisoft game launcher\\games\\", "Ubisoft"),
    ("\\xboxgames\\", "Xbox"),
];
/// Launchers themselves and helpers inside game folders: never "the game".
const NOT_GAMES: &[&str] = &[
    "launcher", "crashhandler", "crashreport", "crashpad", "easyanticheat", "beservice", "battleye", "redist", "vcredist", "dxsetup", "uninstall", "unins0", "cefprocess", "webhelper", "riotclient",
    "vgc", "vgtray", "overlay", "updater", "setup",
];
const NOT_GAME_DIRS: &[&str] = &["riot client", "launcher", "directxredist", "steamworks shared", "_commonredist"];

/// The game a program belongs to: (game name, launcher), from its path.
pub fn game_of(exe: &str) -> Option<(String, String)> {
    let low = exe.to_ascii_lowercase().replace('/', "\\");
    let file = low.rsplit('\\').next().unwrap_or("");
    if !file.ends_with(".exe") || NOT_GAMES.iter().any(|k| file.contains(k)) {
        return None;
    }
    for (dir, launcher) in GAME_DIRS {
        if let Some(i) = low.find(dir) {
            let start = i + dir.len();
            let rest = &exe[start..];
            let name = rest.split(['\\', '/']).next().unwrap_or("").trim();
            // The game file must sit inside the game's folder, not be the folder itself.
            if name.is_empty() || rest.len() <= name.len() || NOT_GAME_DIRS.iter().any(|k| name.to_ascii_lowercase().contains(k)) {
                return None;
            }
            return Some((name.to_string(), (*launcher).to_string()));
        }
    }
    None
}

// ---------- reading ----------

/// One running program: (pid, file name, full path, RAM bytes, CPU % of the whole processor).
pub type ProcRow = (u32, String, String, u64, f64);

static SYS: Mutex<Option<sysinfo::System>> = Mutex::new(None);

/// Every running program (shared with the new-program check).
pub fn processes() -> Vec<ProcRow> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f64;
    let mut g = SYS.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        *g = sysinfo::System::new().ok();
    }
    let Some(sys) = g.as_mut() else { return vec![] };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_memory().with_cpu().with_exe(UpdateKind::OnlyIfNotSet));
    sys.processes()
        .values()
        .map(|p| (p.pid().as_u32(), p.name().to_string_lossy().to_string(), p.exe().map(|e| e.display().to_string()).unwrap_or_default(), p.memory(), f64::from(p.cpu_usage()) / cores))
        .collect()
}

fn top<T: Clone>(mut v: Vec<T>, key: impl Fn(&T) -> f64, n: usize) -> Vec<T> {
    v.sort_by(|a, b| key(b).total_cmp(&key(a)));
    v.truncate(n);
    v
}

/// Joins the pieces into one snapshot (pure, so it's tested without a PC).
pub fn assemble(procs: &[ProcRow], gpu_mem: &HashMap<u32, f64>, gpu: Option<GpuNow>, temps: (Temps, &str), cpu: (Option<f64>, Option<f64>), ram: (f64, f64), disks: Vec<DiskNow>) -> Health {
    let name_of: HashMap<u32, &str> = procs.iter().map(|p| (p.0, p.1.as_str())).collect();
    let gpu_procs = top(gpu_mem.iter().filter_map(|(pid, b)| Some(Proc { pid: *pid, name: name_of.get(pid)?.to_string(), mb: (b / MB).round() })).collect(), |p| p.mb, 8);
    let ram_procs = top(procs.iter().map(|p| Proc { pid: p.0, name: p.1.clone(), mb: (p.3 as f64 / MB).round() }).collect(), |p| p.mb, 8);
    let cpu_procs = top(procs.iter().filter(|p| p.4 >= 1.0).map(|p| CpuProc { pid: p.0, name: p.1.clone(), pct: (p.4 * 10.0).round() / 10.0 }).collect(), |p| p.pct, 8);
    // The game: the busiest program from a launcher's game folder.
    let game = procs
        .iter()
        .filter_map(|p| game_of(&p.2).map(|(name, launcher)| (p, name, launcher)))
        .max_by(|a, b| (a.0.4 + a.0.3 as f64 / GB).total_cmp(&(b.0.4 + b.0.3 as f64 / GB)))
        .map(|(p, name, launcher)| GameNow { pid: p.0, name, exe: p.2.clone(), launcher });
    let (t, src) = temps;
    let mut gpu = gpu;
    if let Some(g) = gpu.as_mut() {
        g.heat_c = g.heat_c.or(t.gpu);
        g.hotspot_c = t.hotspot;
    }
    let cpu_c = t.cpu.or(cpu.1);
    let temp_source = if t.cpu.is_some() || t.gpu.is_some() {
        src.to_string()
    } else if gpu.as_ref().is_some_and(|g| g.heat_c.is_some()) {
        "nvidia-smi".into()
    } else if cpu.1.is_some() {
        "Windows thermal zone".into()
    } else {
        String::new()
    };
    let temp_note = (cpu_c.is_none() || gpu.as_ref().is_some_and(|g| g.heat_c.is_none())).then(|| {
        "Windows doesn't give apps every temperature. Run LibreHardwareMonitor with its web server on (Options → Remote Web Server, port 8085) and Argus reads the processor and graphics card temperatures from it.".to_string()
    });
    Health { at: crate::storage::now_ms(), cpu_load: cpu.0, cpu_c, temp_source, gpu, ram_used_mb: (ram.0 / MB).round(), ram_total_mb: (ram.1 / MB).round(), disks, gpu_procs, ram_procs, cpu_procs, game, fullscreen: false, temp_note }
}

#[cfg(windows)]
mod win {
    use std::sync::Mutex;
    use windows::core::PCWSTR;
    use windows::Win32::System::Performance::{PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW, PDH_FMT, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA};

    struct Query {
        query: PDH_HQUERY,
        counter: PDH_HCOUNTER,
    }
    // The handles are only used while the mutex is held.
    unsafe impl Send for Query {}
    impl Drop for Query {
        fn drop(&mut self) {
            unsafe { PdhCloseQuery(self.query) };
        }
    }
    static QUERY: Mutex<Option<Query>> = Mutex::new(None);

    fn open() -> Result<Query, String> {
        let mut query = PDH_HQUERY::default();
        if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
            return Err("PdhOpenQuery failed".into());
        }
        let mut q = Query { query, counter: PDH_HCOUNTER::default() };
        let w: Vec<u16> = r"\GPU Process Memory(*)\Dedicated Usage".encode_utf16().chain(std::iter::once(0)).collect();
        if unsafe { PdhAddEnglishCounterW(query, PCWSTR(w.as_ptr()), 0, &mut q.counter) } != 0 {
            return Err("This Windows has no per-program graphics memory counters".into());
        }
        Ok(q)
    }

    /// (instance, bytes) for every program using graphics memory.
    pub fn gpu_process_memory() -> Vec<(String, f64)> {
        let mut g = QUERY.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_none() {
            *g = open().ok();
        }
        let Some(q) = g.as_ref() else { return vec![] };
        if unsafe { PdhCollectQueryData(q.query) } != 0 {
            *g = None;
            return vec![];
        }
        let fmt = PDH_FMT(PDH_FMT_DOUBLE.0);
        let (mut size, mut count) = (0u32, 0u32);
        let r = unsafe { PdhGetFormattedCounterArrayW(q.counter, fmt, &mut size, &mut count, None) };
        if r != PDH_MORE_DATA || size == 0 {
            return vec![];
        }
        let mut buf = vec![0u64; (size as usize).div_ceil(8) + 1];
        let items = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
        if unsafe { PdhGetFormattedCounterArrayW(q.counter, fmt, &mut size, &mut count, Some(items)) } != 0 {
            return vec![];
        }
        let items = unsafe { std::slice::from_raw_parts(items, count as usize) };
        items
            .iter()
            .filter(|it| it.FmtValue.CStatus == 0 || it.FmtValue.CStatus == 1)
            .filter_map(|it| Some((unsafe { it.szName.to_string() }.ok()?, unsafe { it.FmtValue.Anonymous.doubleValue })))
            .collect()
    }
}

#[cfg(not(windows))]
mod win {
    pub fn gpu_process_memory() -> Vec<(String, f64)> {
        vec![]
    }
}

/// LibreHardwareMonitor's readings, or none. A refused connection is remembered for a minute.
async fn lhm(gpu_hint: &str) -> Option<Temps> {
    static DOWN: Mutex<Option<Instant>> = Mutex::new(None);
    if DOWN.lock().ok().and_then(|d| *d).is_some_and(|at| at.elapsed() < Duration::from_secs(60)) {
        return None;
    }
    let r = async {
        let c = reqwest::Client::builder().timeout(Duration::from_millis(800)).build().ok()?;
        c.get(LHM_URL).send().await.ok()?.json::<Value>().await.ok()
    }
    .await;
    if let Ok(mut d) = DOWN.lock() {
        *d = if r.is_none() { Some(Instant::now()) } else { None };
    }
    r.map(|v| parse_lhm(&v, gpu_hint))
}

/// The whole snapshot. Blocking parts run on a worker thread.
pub async fn read() -> Health {
    let base = tauri::async_runtime::spawn_blocking(|| {
        // CPU load (overall and per program) is a rate: the very first reading needs a second sample.
        static PRIMED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        if !PRIMED.swap(true, std::sync::atomic::Ordering::Relaxed) {
            let _ = (crate::localtools::sample(), processes());
            std::thread::sleep(Duration::from_millis(500));
        }
        let hw = crate::localtools::sample();
        let procs = processes();
        let mem = gpu_mem_by_pid(&win::gpu_process_memory());
        let disks = sysinfo::Disks::new_with_refreshed_list()
            .map(|d| d.iter().filter(|x| x.total_space() > 0 && !x.is_removable()).map(|x| DiskNow { mount: x.mount_point().display().to_string(), free_gb: (x.available_space() as f64 / GB * 10.0).round() / 10.0, total_gb: (x.total_space() as f64 / GB).round() }).collect())
            .unwrap_or_default();
        let full = crate::modes::screen_now() != crate::modes::Screen::Normal;
        (hw, procs, mem, disks, full)
    })
    .await;
    let Ok((hw, procs, mem, disks, full)) = base else { return Health::default() };
    let main = hw.gpus.iter().max_by(|a, b| a.total_mb.unwrap_or(0.0).total_cmp(&b.total_mb.unwrap_or(0.0))).cloned();
    let hint = main.as_ref().map(|g| g.name.clone()).unwrap_or_default();
    let gpu = main.map(|g| GpuNow { name: g.name, load: g.load, used_mb: g.used_mb, total_mb: g.total_mb, heat_c: g.heat_c, hotspot_c: None });
    let temps = lhm(&hint).await.unwrap_or_default();
    let mut h = assemble(&procs, &mem, gpu, (temps, "LibreHardwareMonitor"), (Some(f64::from(hw.cpu)), hw.cpu_temp_c.map(f64::from)), (hw.mem_used as f64, hw.mem_total as f64), disks);
    h.fullscreen = full;
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn graphics_memory_per_program() {
        assert_eq!(pid_of("pid_1234_luid_0x00000000_0x14C8D0DE_phys_0"), Some(1234));
        assert_eq!(pid_of("luid_0x0_phys_0"), None);
        let s = vec![
            ("pid_10_luid_0x00000000_0x14c8d0de_phys_0".to_string(), 3.0 * GB),
            ("pid_10_luid_0x00000000_0x000281cd_phys_0".to_string(), 1.0 * MB),
            ("pid_11_luid_0x00000000_0x14c8d0de_phys_0".to_string(), 0.0),
            ("_Total".to_string(), 9.0 * GB),
        ];
        let m = gpu_mem_by_pid(&s);
        assert_eq!(m.len(), 1);
        assert!((m[&10] - (3.0 * GB + MB)).abs() < 1.0);
    }

    fn lhm_tree() -> Value {
        json!({"Text": "Sensor", "Children": [{"Text": "DESKTOP", "Children": [
            {"Text": "AMD Ryzen 7 5800X", "ImageURL": "images_icon/cpu.png", "Children": [
                {"Text": "Temperatures", "ImageURL": "images_icon/temperature.png", "Children": [
                    {"Text": "Core (Tctl/Tdie)", "Value": "61,4 °C"}, {"Text": "CCD1 (Tdie)", "Value": "58.0 °C"}]},
                {"Text": "Load", "Children": [{"Text": "CPU Total", "Value": "12.0 %"}]}]},
            {"Text": "AMD Radeon RX 6600", "ImageURL": "images_icon/ati.png", "Children": [
                {"Text": "Temperatures", "Children": [{"Text": "GPU Core", "Value": "71.0 °C"}, {"Text": "GPU Hot Spot", "Value": "84.0 °C"}]}]},
            {"Text": "AMD Radeon(TM) Graphics", "ImageURL": "images_icon/ati.png", "Children": [
                {"Text": "Temperatures", "Children": [{"Text": "GPU Core", "Value": "40.0 °C"}]}]},
            {"Text": "Generic Memory", "ImageURL": "images_icon/ram.png", "Children": [{"Text": "Memory", "Value": "33.0 °C"}]}
        ]}]})
    }

    #[test]
    fn librehardwaremonitor_temperatures() {
        let t = parse_lhm(&lhm_tree(), "AMD Radeon RX 6600");
        assert_eq!(t, Temps { cpu: Some(61.4), gpu: Some(71.0), hotspot: Some(84.0) });
        // Without a hint the first card counts; nothing at all gives nothing.
        assert_eq!(parse_lhm(&lhm_tree(), "").gpu, Some(71.0));
        assert_eq!(parse_lhm(&json!({"Text": "Sensor"}), "x"), Temps::default());
        assert_eq!(celsius("45.0 °C"), Some(45.0));
        assert_eq!(celsius("1200 RPM"), None);
        assert_eq!(celsius("999 °C"), None);
    }

    #[test]
    fn games_from_launcher_folders() {
        assert_eq!(game_of(r"D:\SteamLibrary\steamapps\common\ELDEN RING\Game\eldenring.exe"), Some(("ELDEN RING".into(), "Steam".into())));
        assert_eq!(game_of(r"C:\Riot Games\VALORANT\live\ShooterGame\Binaries\Win64\VALORANT-Win64-Shipping.exe"), Some(("VALORANT".into(), "Riot".into())));
        assert_eq!(game_of(r"C:\Program Files\Epic Games\Fortnite\FortniteGame\Binaries\Win64\FortniteClient-Win64-Shipping.exe").unwrap().1, "Epic");
        assert_eq!(game_of(r"C:\Program Files (x86)\GOG Galaxy\Games\Cyberpunk 2077\bin\x64\Cyberpunk2077.exe").unwrap().0, "Cyberpunk 2077");
        assert_eq!(game_of(r"C:\XboxGames\Starfield\Content\Starfield.exe").unwrap().1, "Xbox");
        // Launchers, clients and helpers aren't games.
        assert_eq!(game_of(r"C:\Riot Games\Riot Client\RiotClientServices.exe"), None);
        assert_eq!(game_of(r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"), None);
        assert_eq!(game_of(r"D:\SteamLibrary\steamapps\common\Some Game\UnityCrashHandler64.exe"), None);
        assert_eq!(game_of(r"D:\SteamLibrary\steamapps\common\Steamworks Shared\_CommonRedist\vcredist.exe"), None);
        assert_eq!(game_of(r"C:\Program Files\Google\Chrome\Application\chrome.exe"), None);
        assert_eq!(game_of(""), None);
    }

    #[test]
    fn one_snapshot_from_the_pieces() {
        let procs: Vec<ProcRow> = vec![
            (10, "SignalRgb.exe".into(), r"C:\Program Files\WhirlwindFX\SignalRgb\SignalRgb.exe".into(), 600 * 1024 * 1024, 3.0),
            (20, "eldenring.exe".into(), r"D:\SteamLibrary\steamapps\common\ELDEN RING\Game\eldenring.exe".into(), 8 * 1024 * 1024 * 1024, 40.0),
            (30, "idle.exe".into(), String::new(), 1024, 0.1),
        ];
        let mem = HashMap::from([(10u32, 3.0 * GB), (20, 5.0 * GB), (99, GB)]);
        let gpu = Some(GpuNow { name: "AMD Radeon RX 6600".into(), load: Some(97.0), used_mb: Some(7800.0), total_mb: Some(8176.0), heat_c: None, hotspot_c: None });
        let t = Temps { cpu: Some(61.4), gpu: Some(71.0), hotspot: Some(84.0) };
        let h = assemble(&procs, &mem, gpu, (t, "LibreHardwareMonitor"), (Some(12.0), None), (20.0 * GB, 64.0 * GB), vec![]);
        assert_eq!(h.gpu_procs.iter().map(|p| (p.pid, p.mb)).collect::<Vec<_>>(), vec![(20, 5120.0), (10, 3072.0)], "unknown pids dropped, biggest first");
        assert_eq!(h.ram_procs[0].name, "eldenring.exe");
        assert_eq!(h.cpu_procs.len(), 2, "idle programs left out");
        assert_eq!(h.game.as_ref().map(|g| (g.pid, g.name.as_str(), g.launcher.as_str())), Some((20, "ELDEN RING", "Steam")));
        let g = h.gpu.unwrap();
        assert_eq!((g.heat_c, g.hotspot_c), (Some(71.0), Some(84.0)));
        assert_eq!(h.cpu_c, Some(61.4));
        assert_eq!(h.temp_source, "LibreHardwareMonitor");
        assert_eq!(h.temp_note, None);
        assert_eq!((h.ram_used_mb, h.ram_total_mb), (20480.0, 65536.0));
        // No temperature source: a note says how to get one.
        let h2 = assemble(&procs, &mem, Some(GpuNow::default()), (Temps::default(), "LibreHardwareMonitor"), (Some(1.0), None), (0.0, 0.0), vec![]);
        assert_eq!(h2.temp_source, "");
        assert!(h2.temp_note.unwrap().contains("LibreHardwareMonitor"));
    }

    /// Live snapshot on this PC: `cargo test --lib live_health -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_health() {
        let h = tauri::async_runtime::block_on(read());
        println!("{}", serde_json::to_string_pretty(&h).unwrap());
    }
}
