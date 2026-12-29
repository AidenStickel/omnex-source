//! Settings → Backup (owner, 2026-12-27): one button that copies everything Omnex needs onto a drive
//! the owner picks, so the whole setup can move to a new PC (docs/Omnex_Backup_and_New_PC_Guide.pdf).
//! The window builds the plan (src/lib/backup/plan.ts); this module finds the folders, measures them,
//! and copies them into `<picked folder>\Omnex-Backup-YYYY-MM-DD-HHmm\` with live progress and a cancel.
//! Copy-only: it never deletes or moves a source file, and secrets are always left out (copy.rs).

pub mod copy;
pub mod extra;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use copy::{Copier, JobOut};

pub const PROGRESS: &str = "fullbackup://progress";
pub const DONE: &str = "fullbackup://done";
/// Where the source code lives on this PC unless the owner picks another folder (device setting).
pub const REPO_SETTING: &str = "device.backupRepoDir";

struct State {
    running: AtomicBool,
    cancel: Mutex<Arc<AtomicBool>>,
    last_dir: Mutex<Option<PathBuf>>,
}

static STATE: LazyLock<State> = LazyLock::new(|| State { running: AtomicBool::new(false), cancel: Mutex::new(Arc::default()), last_dir: Mutex::new(None) });

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

fn s(p: &Path) -> String {
    p.display().to_string()
}

fn existing(p: PathBuf) -> Option<String> {
    p.exists().then(|| s(&p))
}

/// The folders the plan is built from. A missing optional folder is None.
#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Roots {
    pub version: String,
    pub platform: String,
    pub data_dir: String,
    pub webview_dir: Option<String>,
    pub home: String,
    pub desktop: Option<String>,
    pub start_menu: Option<String>,
    pub omnex_work: Option<String>,
    pub apps: Option<String>,
    pub voice_data: Option<String>,
    pub ollama_models: Option<String>,
    pub lm_studio_models: Option<String>,
    pub repo_dir: Option<String>,
    pub selfhost_db: Option<String>,
    pub selfhost_files: Option<String>,
    /// The normal wallpaper the watcher restores (path in G:\OmnexWork\hologram\wallpaper-normal.json).
    pub normal_wallpaper: Option<String>,
}

/// LM Studio's model folder: `downloadsFolder` in ~/.lmstudio/settings.json, else its default folders.
pub fn lm_studio_models(home: &Path) -> Option<PathBuf> {
    let set = std::fs::read_to_string(home.join(".lmstudio").join("settings.json")).ok();
    let picked = set.and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).and_then(|v| v.get("downloadsFolder").and_then(|x| x.as_str()).map(PathBuf::from));
    picked.into_iter().chain([home.join(".lmstudio").join("models"), home.join(".cache").join("lm-studio").join("models")]).find(|p| p.is_dir())
}

/// The image named in the wallpaper watcher's wallpaper-normal.json, when it exists.
pub fn normal_wallpaper(hologram: &Path) -> Option<PathBuf> {
    let t = std::fs::read_to_string(hologram.join("wallpaper-normal.json")).ok()?;
    let v: serde_json::Value = serde_json::from_str(t.trim_start_matches('\u{feff}')).ok()?;
    let p = PathBuf::from(v.get("path")?.as_str()?);
    (p.is_file() && !copy::inside(&p, hologram)).then_some(p)
}

/// The newest file in `dir` named `<prefix>…<suffix>` (backup.sh names sort by time).
pub fn newest(dir: &Path, prefix: &str, suffix: &str) -> Option<PathBuf> {
    let mut names: Vec<String> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with(prefix) && n.ends_with(suffix)).collect();
    names.sort();
    names.pop().map(|n| dir.join(n))
}

#[tauri::command]
pub fn fullbackup_roots(app: AppHandle) -> AppResult<Roots> {
    let p = app.path();
    let data = crate::versions::data_dir(p).map_err(|e| err(e.to_string()))?;
    let home = p.home_dir().map_err(|e| err(e.to_string()))?;
    let db = app.state::<crate::storage::Db>();
    let setting = |k: &str| db.setting_get(k).ok().flatten().filter(|v| !v.trim().is_empty()).map(PathBuf::from);
    let g = PathBuf::from(r"G:\OmnexWork");
    let omnex_work = cfg!(windows).then(|| existing(g.clone())).flatten();
    let voice_data = setting(crate::voice3::VOICE_DATA_SETTING).filter(|d| !copy::inside(d, &g)).and_then(existing);
    let repo = setting(REPO_SETTING).or_else(|| cfg!(windows).then(|| PathBuf::from(r"N:\CodingStuff\Omnex"))).filter(|d| d.join(".git").exists());
    let backups = repo.as_ref().map(|r| r.join("selfhost").join("backups"));
    let ollama = std::env::var_os("OLLAMA_MODELS").map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or_else(|| home.join(".ollama").join("models"));
    Ok(Roots {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.into(),
        data_dir: s(&data),
        webview_dir: p.app_local_data_dir().ok().map(|d| d.join("EBWebView").join("Default")).and_then(existing),
        desktop: p.desktop_dir().ok().and_then(existing),
        start_menu: std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join(r"Microsoft\Windows\Start Menu\Programs")).and_then(existing),
        omnex_work,
        apps: cfg!(windows).then(|| existing(PathBuf::from(r"G:\Apps"))).flatten(),
        voice_data,
        ollama_models: existing(ollama),
        lm_studio_models: lm_studio_models(&home).map(|d| s(&d)),
        selfhost_db: backups.as_ref().and_then(|b| newest(b, "omnex-db-", ".sql.gz")).map(|f| s(&f)),
        selfhost_files: backups.as_ref().and_then(|b| newest(b, "omnex-files-", ".tar.gz")).map(|f| s(&f)),
        normal_wallpaper: normal_wallpaper(&g.join("hologram")).map(|p| s(&p)),
        repo_dir: repo.map(|r| s(&r)),
        home: s(&home),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measure {
    pub exists: bool,
    pub bytes: u64,
    pub files: u64,
    pub skipped: usize,
}

/// Size and file count of one source with the plan's exclusions (read-only).
#[tauri::command]
pub async fn fullbackup_measure(src: String, exclude: Vec<String>) -> AppResult<Measure> {
    crate::error::blocking(move || {
        let w = copy::walk(Path::new(&src), &exclude, &AtomicBool::new(false));
        Ok(Measure { exists: w.exists, bytes: w.bytes(), files: w.files.len() as u64, skipped: w.skipped.len() })
    })
    .await
}

/// Free space on the drive that holds `path`.
#[tauri::command]
pub fn fullbackup_free(path: String) -> Option<u64> {
    let p = path.to_ascii_lowercase();
    let disks = sysinfo::Disks::new_with_refreshed_list().ok()?;
    disks.iter().filter(|d| d.total_space() > 0 && p.starts_with(&d.mount_point().display().to_string().to_ascii_lowercase())).max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| d.available_space())
}

/// The native folder picker (File Explorer on Windows).
#[tauri::command]
pub async fn fullbackup_pick(app: AppHandle, title: Option<String>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let title = title.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| "Where should the Omnex backup go?".into());
    crate::error::blocking(move || Ok(app.dialog().file().set_title(title).blocking_pick_folder().and_then(|f| f.into_path().ok()).map(|p| s(&p)))).await
}

/// True when the sync server's database container is running.
#[tauri::command]
pub async fn fullbackup_docker() -> bool {
    let mut c = tokio::process::Command::new("docker");
    c.args(["ps", "--filter", &format!("name=^{}$", extra::DB_CONTAINER), "--format", "{{.Names}}"]).kill_on_drop(true);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000);
    match tokio::time::timeout(Duration::from_secs(8), c.output()).await {
        Ok(Ok(o)) => String::from_utf8_lossy(&o.stdout).lines().any(|l| l.trim() == extra::DB_CONTAINER),
        _ => false,
    }
}

/// One step of the plan, from the window.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub item: String,
    /// "tree" (a folder or one file), "pgdump" or "git".
    pub kind: String,
    #[serde(default)]
    pub src: String,
    pub dest: String,
    #[serde(default)]
    pub exclude: Vec<String>,
    /// Measured size, for the progress bar.
    #[serde(default)]
    pub bytes: u64,
}

/// `Omnex-Backup-YYYY-MM-DD-HHmm` (an optional `-N` is added here when the folder exists).
pub fn valid_folder(name: &str) -> bool {
    let b = name.as_bytes();
    name.len() == 28 && name.starts_with("Omnex-Backup-") && b[13..].iter().enumerate().all(|(i, c)| if matches!(i, 4 | 7 | 10) { *c == b'-' } else { c.is_ascii_digit() })
}

/// Checks the plan and makes the backup folder (never reusing one that exists).
pub fn prepare(target: &Path, folder: &str, jobs: &[Job]) -> Result<PathBuf, String> {
    if !valid_folder(folder) {
        return Err("Bad backup folder name.".into());
    }
    if !target.is_dir() {
        return Err("That folder doesn't exist anymore. Pick it again.".into());
    }
    for j in jobs {
        if copy::safe_rel(&j.dest).is_none() {
            return Err(format!("Bad destination in the plan: {}", j.dest));
        }
        if !matches!(j.kind.as_str(), "tree" | "pgdump" | "git") {
            return Err(format!("Unknown step: {}", j.kind));
        }
        if j.kind != "pgdump" && !j.src.is_empty() && copy::inside(&target.join(folder), Path::new(&j.src)) {
            return Err(format!("The backup can't go inside a folder it copies ({}). Pick a folder on another drive.", j.src));
        }
    }
    let dir = (1..=20).map(|n| target.join(if n == 1 { folder.to_string() } else { format!("{folder}-{n}") })).find(|d| !d.exists()).ok_or("Too many backups with this name.")?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Can't make the backup folder: {e}"))?;
    Ok(dir)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub item: String,
    pub current: String,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub files_done: u64,
    pub job: usize,
    pub jobs: usize,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    pub dir: String,
    pub jobs: Vec<JobOut>,
    pub cancelled: bool,
    pub error: Option<String>,
    pub seconds: f64,
}

/// Runs the plan into `dir`; `report` gets progress about four times a second.
pub fn run(dir: &Path, jobs: &[Job], cancel: Arc<AtomicBool>, report: &(dyn Fn(Progress) + Sync)) -> Done {
    let started = Instant::now();
    let mut done = Done { dir: s(dir), ..Default::default() };
    let mut c = match Copier::new(dir.to_path_buf(), cancel.clone(), true) {
        Ok(c) => c,
        Err(e) => {
            done.error = Some(format!("Can't write to the backup folder: {e}"));
            return done;
        }
    };
    let total: u64 = jobs.iter().map(|j| j.bytes).sum();
    let item = Arc::new(Mutex::new((String::new(), 0usize)));
    let stop = AtomicBool::new(false);
    let (bytes, files, current) = (c.bytes.clone(), c.files.clone(), c.current.clone());
    std::thread::scope(|sc| {
        sc.spawn(|| {
            while !stop.load(Ordering::Relaxed) {
                let (it, job) = item.lock().map(|g| g.clone()).unwrap_or_default();
                let cur = current.lock().map(|g| g.clone()).unwrap_or_default();
                report(Progress { item: it, current: cur, bytes_done: bytes.load(Ordering::Relaxed), bytes_total: total, files_done: files.load(Ordering::Relaxed), job, jobs: jobs.len() });
                std::thread::sleep(Duration::from_millis(250));
            }
        });
        for (i, j) in jobs.iter().enumerate() {
            if c.cancelled() {
                break;
            }
            if let Ok(mut g) = item.lock() {
                *g = (j.item.clone(), i + 1);
            }
            let dest = copy::safe_rel(&j.dest).unwrap_or_else(|| PathBuf::from("other"));
            let out = match j.kind.as_str() {
                "pgdump" => extra::pg_dump(&mut c, &j.item, &dest),
                "git" => extra::git_state(&mut c, &j.item, Path::new(&j.src), &dest, &j.exclude),
                _ => c.copy_tree(&j.item, Path::new(&j.src), &dest, &j.exclude),
            };
            done.jobs.push(out);
        }
        c.finish();
        stop.store(true, Ordering::Relaxed);
    });
    // One last report, so the bar ends on the real totals.
    let (it, job) = item.lock().map(|g| g.clone()).unwrap_or_default();
    report(Progress { item: it, current: String::new(), bytes_done: bytes.load(Ordering::Relaxed), bytes_total: total, files_done: files.load(Ordering::Relaxed), job, jobs: jobs.len() });
    done.cancelled = cancel.load(Ordering::Relaxed);
    done.seconds = started.elapsed().as_secs_f64();
    done
}

/// Starts the backup in the background. Progress arrives as `fullbackup://progress`, the result as
/// `fullbackup://done`. Returns the backup folder.
#[tauri::command]
pub fn fullbackup_start(app: AppHandle, target: String, folder: String, jobs: Vec<Job>) -> AppResult<String> {
    if STATE.running.swap(true, Ordering::SeqCst) {
        return Err(err("A backup is already running."));
    }
    let dir = match prepare(Path::new(&target), &folder, &jobs) {
        Ok(d) => d,
        Err(e) => {
            STATE.running.store(false, Ordering::SeqCst);
            return Err(err(e));
        }
    };
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut g) = STATE.cancel.lock() {
        *g = cancel.clone();
    }
    if let Ok(mut g) = STATE.last_dir.lock() {
        *g = Some(dir.clone());
    }
    let d = dir.clone();
    std::thread::spawn(move || {
        let a = app.clone();
        let out = run(&d, &jobs, cancel, &move |p| {
            let _ = a.emit(PROGRESS, p);
        });
        let _ = app.emit(DONE, out);
        STATE.running.store(false, Ordering::SeqCst);
    });
    Ok(s(&dir))
}

#[tauri::command]
pub fn fullbackup_cancel() {
    if let Ok(g) = STATE.cancel.lock() {
        g.store(true, Ordering::SeqCst);
    }
}

/// Writes manifest.json or RESTORE.md (built by the window) into the backup that just ran.
#[tauri::command]
pub fn fullbackup_write(name: String, text: String) -> AppResult<()> {
    if !matches!(name.as_str(), "manifest.json" | "RESTORE.md") {
        return Err(err("Only manifest.json and RESTORE.md can be written."));
    }
    let dir = STATE.last_dir.lock().ok().and_then(|g| g.clone()).ok_or_else(|| err("No backup has run yet."))?;
    std::fs::write(dir.join(name), text)?;
    Ok(())
}

/// Opens the backup that just ran in File Explorer.
#[tauri::command]
pub fn fullbackup_open(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let dir = STATE.last_dir.lock().ok().and_then(|g| g.clone()).ok_or_else(|| err("No backup has run yet."))?;
    app.opener().open_path(s(&dir), None::<&str>).map_err(|e| err(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-fb-{name}-{}-{}", std::process::id(), crate::storage::new_id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn job(src: &Path, dest: &str) -> Job {
        Job { item: "x".into(), kind: "tree".into(), src: s(src), dest: dest.into(), exclude: vec![], bytes: 0 }
    }

    #[test]
    fn folder_names() {
        assert!(valid_folder("Omnex-Backup-2026-12-27-1405"));
        assert!(!valid_folder("Omnex-Backup-2026-12-27"));
        assert!(!valid_folder("Omnex-Backup-2026-12-27-14/5"));
        assert!(!valid_folder("..\\Omnex-Backup-2026-1"));
    }

    #[test]
    fn prepare_never_reuses_a_folder_and_refuses_bad_plans() {
        let t = tmp("prep");
        let src = tmp("prepsrc");
        let a = prepare(&t, "Omnex-Backup-2026-12-27-1405", &[job(&src, "data")]).unwrap();
        let b = prepare(&t, "Omnex-Backup-2026-12-27-1405", &[job(&src, "data")]).unwrap();
        assert_ne!(a, b);
        assert!(b.ends_with("Omnex-Backup-2026-12-27-1405-2"));
        assert!(prepare(&t, "Omnex-Backup-2026-12-27-1405", &[job(&src, "../up")]).is_err());
        assert!(prepare(&src, "Omnex-Backup-2026-12-27-1405", &[job(&src, "data")]).is_err(), "not inside a source");
        assert!(prepare(&t.join("gone"), "Omnex-Backup-2026-12-27-1405", &[]).is_err());
        let _ = std::fs::remove_dir_all(&t);
        let _ = std::fs::remove_dir_all(&src);
    }

    #[test]
    fn run_copies_every_job_and_reports_progress() {
        let src = tmp("runsrc");
        let t = tmp("runout");
        std::fs::create_dir_all(src.join("hologram")).unwrap();
        std::fs::write(src.join("hologram/wallpaper-normal.json"), "{}").unwrap();
        std::fs::write(src.join("shortcut.lnk"), "lnk").unwrap();
        let jobs = vec![job(&src.join("hologram"), "hologram"), job(&src.join("shortcut.lnk"), "shortcuts/Startup"), job(&src.join("missing"), "missing")];
        let dir = prepare(&t, "Omnex-Backup-2026-12-27-1405", &jobs).unwrap();
        let seen = Mutex::new(0);
        let d = run(&dir, &jobs, Arc::default(), &|_| *seen.lock().unwrap() += 1);
        assert!(!d.cancelled);
        assert_eq!(d.jobs.len(), 3);
        assert!(dir.join("hologram/wallpaper-normal.json").is_file());
        assert!(dir.join("shortcuts/Startup/shortcut.lnk").is_file());
        assert!(dir.join("checksums.sha256").is_file());
        assert!(!d.jobs[2].exists);
        assert!(*seen.lock().unwrap() >= 1);
        let _ = std::fs::remove_dir_all(&src);
        let _ = std::fs::remove_dir_all(&t);
    }

    #[test]
    fn newest_backup_file_and_lm_studio_folder() {
        let t = tmp("newest");
        for n in ["omnex-db-20261225-023001.sql.gz", "omnex-db-20261226-023001.sql.gz", "env-20261226-023001"] {
            std::fs::write(t.join(n), "x").unwrap();
        }
        assert_eq!(newest(&t, "omnex-db-", ".sql.gz").unwrap().file_name().unwrap(), "omnex-db-20261226-023001.sql.gz");
        assert!(newest(&t, "omnex-files-", ".tar.gz").is_none());
        let models = t.join("LocalAI");
        std::fs::create_dir_all(t.join(".lmstudio")).unwrap();
        std::fs::create_dir_all(&models).unwrap();
        std::fs::write(t.join(".lmstudio/settings.json"), serde_json::json!({ "downloadsFolder": s(&models) }).to_string()).unwrap();
        assert_eq!(lm_studio_models(&t), Some(models));
        // The watcher's normal wallpaper (the file Windows writes starts with a byte-order mark).
        let holo = t.join("hologram");
        std::fs::create_dir_all(&holo).unwrap();
        let pic = t.join("dragon.jpg");
        std::fs::write(&pic, "jpg").unwrap();
        std::fs::write(holo.join("wallpaper-normal.json"), format!("\u{feff}{}", serde_json::json!({ "path": s(&pic), "style": "10" }))).unwrap();
        assert_eq!(normal_wallpaper(&holo), Some(pic));
        let _ = std::fs::remove_dir_all(&t);
    }
}
