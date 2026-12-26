//! Reads this PC for the board (read-only; nothing is loaded, unloaded or started). Cached for 20 s so
//! several screens share one reading.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::{AppHandle, Manager};

use super::catalog::Source;
#[cfg_attr(not(windows), allow(unused_imports))]
use super::detect::{Installed, Loaded, System, accel_from, gpu_into, parse_lms_json, parse_lmstudio_api, parse_ollama, parse_wmi_video};
use super::download::{BUNDLES, FILES, unpacked_dir};
use crate::storage::Db;

/// Local servers worth knowing about: whisper (8081), voice lab (8090–8095), ComfyUI (8188).
pub const PORTS: [u16; 8] = [8081, 8090, 8091, 8092, 8094, 8095, 8188, 8080];

static CACHE: Mutex<Option<(Instant, System)>> = Mutex::new(None);

pub fn forget() {
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Where Omnex puts model downloads: the Installs folder (the owner's is on G:).
pub fn models_base(app: &AppHandle, db: &Db) -> PathBuf {
    if let Some(b) = db.setting_get(crate::installs::place::BASE_SETTING).ok().flatten().filter(|b| !b.trim().is_empty()) {
        return PathBuf::from(b.trim());
    }
    if cfg!(windows) && Path::new("G:\\").exists() { PathBuf::from("G:\\OmnexModels") } else { crate::versions::data_dir(app.path()).map(|d| d.join("models")).unwrap_or_else(|_| PathBuf::from("models")) }
}

fn free_mb(path: &Path) -> u64 {
    let Ok(disks) = sysinfo::Disks::new_with_refreshed_list() else { return 0 };
    let p = path.display().to_string().to_lowercase();
    disks.iter().filter(|d| p.starts_with(&d.mount_point().display().to_string().to_lowercase())).max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| d.available_space() / 1_000_000).unwrap_or(0)
}

async fn get_json(url: &str) -> Option<Value> {
    let r = crate::providers::http().get(url).timeout(Duration::from_secs(3)).send().await.ok()?;
    if !r.status().is_success() {
        return None;
    }
    r.json().await.ok()
}

fn lms_cli() -> Option<Vec<Installed>> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)?;
    let exe = home.join(".lmstudio").join("bin").join(if cfg!(windows) { "lms.exe" } else { "lms" });
    if !exe.exists() {
        return None;
    }
    let mut c = std::process::Command::new(exe);
    c.args(["ls", "--json"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let out = c.output().ok()?;
    let found = parse_lms_json(&String::from_utf8_lossy(&out.stdout));
    if !found.is_empty() {
        return Some(found);
    }
    // Older LM Studio: no --json, so read the table.
    let mut t = std::process::Command::new(c.get_program());
    t.arg("ls");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        t.creation_flags(0x0800_0000);
    }
    let out = t.output().ok()?;
    Some(super::detect::parse_lms_table(&String::from_utf8_lossy(&out.stdout)))
}

#[cfg(windows)]
fn wmi_video() -> Vec<(String, Option<u32>)> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress"])
        .creation_flags(0x0800_0000)
        .output();
    out.map(|o| parse_wmi_video(&String::from_utf8_lossy(&o.stdout))).unwrap_or_default()
}

#[cfg(not(windows))]
fn wmi_video() -> Vec<(String, Option<u32>)> {
    vec![]
}

fn system_files(name: &str) -> bool {
    if cfg!(windows) {
        let root = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| "C:\\Windows".into());
        root.join("System32").join(name).exists()
    } else {
        ["/usr/lib", "/usr/lib/x86_64-linux-gnu", "/usr/lib64", "/opt/rocm/lib"].iter().any(|d| Path::new(d).join(name).exists())
    }
}

/// Omnex download / Installs ids found on disk.
async fn omnex_installed(db: &Db, base: &Path) -> Vec<String> {
    let mut out: Vec<String> = BUNDLES.iter().filter(|b| crate::installs::place::join_folder(base, b.folder).join(unpacked_dir(b)).exists()).map(|b| b.id.to_string()).collect();
    out.extend(FILES.iter().filter(|i| crate::installs::downloads::target(base, i).join(i.files[0].name).exists()).map(|i| i.id.to_string()));
    let (st, _) = crate::installs::downloads::statuses(db).await;
    out.extend(st.into_iter().filter(|s| s.installed == Some(true)).map(|s| s.id));
    out.extend(crate::voice_tts::installed(db).into_iter().filter(|(_, p)| p.is_some()).map(|(id, _)| id.to_string()));
    out
}

pub async fn read(app: &AppHandle, fresh: bool) -> System {
    if !fresh && let Some((at, s)) = CACHE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() && at.elapsed() < Duration::from_secs(20) {
        return s.clone();
    }
    let db = app.state::<Db>();
    let mut s = System::default();
    let reading = tauri::async_runtime::spawn_blocking(crate::gpu::read).await.unwrap_or_default();
    let wmi = if reading.gpus.is_empty() { tauri::async_runtime::spawn_blocking(wmi_video).await.unwrap_or_default() } else { vec![] };
    gpu_into(&mut s, &reading, &wmi);
    if let Ok(mut sys) = sysinfo::System::new() {
        sys.refresh_memory();
        sys.refresh_cpu_all();
        s.ram_mb = (sys.total_memory() / 1_048_576) as u32;
        s.ram_free_mb = (sys.available_memory() / 1_048_576) as u32;
        s.cpu = sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default();
        s.cores = sys.cpus().len() as u32;
    }
    s.accel = accel_from(cfg!(windows), cfg!(target_os = "macos"), &system_files);
    let base = models_base(app, &db);
    s.models_drive = base.display().to_string();
    s.disk_free_mb = free_mb(&base);
    for p in PORTS {
        if crate::installs::port_open(p).await {
            s.ports_up.push(p);
        }
    }
    let lm = crate::local_center::base(&db, "lmstudio").ok();
    let ol = crate::local_center::base(&db, "ollama").ok();
    let lm_api = match &lm {
        Some(b) => get_json(&format!("{b}/api/v1/models")).await,
        None => None,
    };
    s.lmstudio_up = lm_api.is_some();
    match lm_api {
        Some(v) => s.installed.extend(parse_lmstudio_api(&v)),
        None => s.installed.extend(tauri::async_runtime::spawn_blocking(lms_cli).await.ok().flatten().unwrap_or_default()),
    }
    if let Some(b) = &ol
        && let Some(tags) = get_json(&format!("{b}/api/tags")).await
    {
        s.ollama_up = true;
        let ps = get_json(&format!("{b}/api/ps")).await.unwrap_or(Value::Null);
        s.installed.extend(parse_ollama(&tags, &ps));
    }
    for i in s.installed.iter().filter(|i| i.loaded) {
        let mb = i.vram_bytes.map(|b| (b / 1_048_576) as u32).unwrap_or((i.bytes / 1_048_576) as u32 + 900);
        let prefix = if i.source == Source::Ollama { "ollama" } else { "lmstudio" };
        s.loaded.push(Loaded { what: format!("{} ({})", i.name, if i.source == Source::Ollama { "Ollama" } else { "LM Studio" }), vram_mb: mb, model: Some(format!("{prefix}:{}", i.key)) });
    }
    if s.ports_up.contains(&8094) {
        s.loaded.push(Loaded { what: "Orpheus voice model (llama-server :8094)".into(), vram_mb: 2600, model: Some("orpheus-clone".into()) });
    }
    if s.ports_up.contains(&8188) {
        s.loaded.push(Loaded { what: "ComfyUI (:8188)".into(), vram_mb: 0, model: None });
    }
    s.omnex_installed = omnex_installed(&db, &base).await;
    s.game_mode = crate::modes::current(&db) == crate::modes::Mode::Game;
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), s.clone()));
    s
}
