//! Statistics and storage (N8): system figures, Omnex data-folder sizes,
//! drive usage and an on-demand, capped file-type breakdown of a drive or a
//! known user folder. Read-only: nothing here writes to disk or the network.

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Disks, DiskKind, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

// ---------- system ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessStats {
    pub pid: u32,
    pub memory_bytes: u64,
    pub virtual_memory_bytes: u64,
    /// Share of the whole machine (0-100), already divided by logical cores.
    pub cpu_usage: f32,
    pub run_time_secs: u64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DataStats {
    pub dir: String,
    /// omnex.db plus its -wal and -shm companions.
    pub db_bytes: u64,
    pub attachments_bytes: u64,
    pub attachments_files: u64,
    pub backups_bytes: u64,
    pub backups_files: u64,
    pub snapshots_bytes: u64,
    pub snapshots_files: u64,
    pub other_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Count {
    pub label: String,
    pub count: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub os_name: String,
    pub os_version: String,
    pub long_os_version: String,
    pub kernel_version: String,
    pub hostname: String,
    pub cpu_arch: String,
    pub cpu_brand: String,
    pub cpu_frequency_mhz: u64,
    pub logical_cores: usize,
    pub physical_cores: Option<usize>,
    pub cpu_usage: f32,
    pub per_core_usage: Vec<f32>,
    pub memory_total: u64,
    pub memory_used: u64,
    pub memory_available: u64,
    pub swap_total: u64,
    pub swap_used: u64,
    pub uptime_secs: u64,
    pub boot_time: u64,
    pub process_count: usize,
    pub omnex: Option<ProcessStats>,
    pub data: DataStats,
    pub counts: Vec<Count>,
}

/// Kept between calls so CPU usage is measured against the previous sample.
static SYS: LazyLock<Mutex<Option<System>>> = LazyLock::new(|| Mutex::new(None));

fn sample_system() -> AppResult<SystemStats> {
    let mut guard = SYS.lock().map_err(|_| AppError::Invalid("System sampler is unavailable".into()))?;
    let fresh = guard.is_none();
    if fresh {
        let s = System::new().map_err(|e| AppError::Invalid(format!("System information unavailable: {e}")))?;
        *guard = Some(s);
    }
    let sys = guard.as_mut().expect("initialized above");
    let pid = sysinfo::get_current_pid().ok();
    let proc_kind = ProcessRefreshKind::nothing().with_cpu().with_memory();
    sys.refresh_cpu_all();
    sys.refresh_memory();
    if let Some(p) = pid {
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), false, proc_kind);
    }
    if fresh {
        // CPU usage needs two samples; the first call waits for the minimum interval.
        std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        sys.refresh_cpu_usage();
        if let Some(p) = pid {
            sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), false, proc_kind);
        }
    }
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());

    let cpus = sys.cpus();
    let logical = cpus.len().max(1);
    let omnex = pid.and_then(|p| sys.process(p)).map(|p| ProcessStats {
        pid: p.pid().as_u32(),
        memory_bytes: p.memory(),
        virtual_memory_bytes: p.virtual_memory(),
        cpu_usage: p.cpu_usage() / logical as f32,
        run_time_secs: p.run_time(),
    });
    Ok(SystemStats {
        os_name: System::name().unwrap_or_default(),
        os_version: System::os_version().unwrap_or_default(),
        long_os_version: System::long_os_version().unwrap_or_default(),
        kernel_version: System::kernel_version().unwrap_or_default(),
        hostname: System::host_name().unwrap_or_default(),
        cpu_arch: System::cpu_arch(),
        cpu_brand: cpus.first().map(|c| c.brand().trim().to_string()).unwrap_or_default(),
        cpu_frequency_mhz: cpus.first().map(|c| c.frequency()).unwrap_or(0),
        logical_cores: cpus.len(),
        physical_cores: System::physical_core_count().ok(),
        cpu_usage: sys.global_cpu_usage(),
        per_core_usage: cpus.iter().map(|c| c.usage()).collect(),
        memory_total: sys.total_memory(),
        memory_used: sys.used_memory(),
        memory_available: sys.available_memory(),
        swap_total: sys.total_swap(),
        swap_used: sys.used_swap(),
        uptime_secs: System::uptime().unwrap_or(0),
        boot_time: System::boot_time().unwrap_or(0),
        process_count: sys.processes().len(),
        omnex,
        data: DataStats::default(),
        counts: Vec::new(),
    })
}

/// Bytes and file count of everything under `dir` (missing dir = 0).
fn dir_size(dir: &Path) -> (u64, u64) {
    let (mut bytes, mut files) = (0, 0);
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let Ok(meta) = e.metadata() else { continue };
            if is_link(&e, &meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(e.path());
            } else {
                bytes += meta.len();
                files += 1;
            }
        }
    }
    (bytes, files)
}

fn data_stats(dir: &Path) -> DataStats {
    let db_bytes = ["omnex.db", "omnex.db-wal", "omnex.db-shm"]
        .iter()
        .filter_map(|f| std::fs::metadata(dir.join(f)).ok())
        .map(|m| m.len())
        .sum();
    let (attachments_bytes, attachments_files) = dir_size(&dir.join("attachments"));
    let (backups_bytes, backups_files) = dir_size(&dir.join("backups"));
    let (snapshots_bytes, snapshots_files) = dir_size(&dir.join("snapshots"));
    let (total_bytes, _) = dir_size(dir);
    let known = db_bytes + attachments_bytes + backups_bytes + snapshots_bytes;
    DataStats {
        dir: dir.to_string_lossy().into_owned(),
        db_bytes,
        attachments_bytes,
        attachments_files,
        backups_bytes,
        backups_files,
        snapshots_bytes,
        snapshots_files,
        other_bytes: total_bytes.saturating_sub(known),
        total_bytes,
    }
}

/// Row counts for the Omnex tables. Fixed table names only; a missing table reads 0.
fn omnex_counts(db: &Db) -> Vec<Count> {
    const TABLES: [(&str, &str); 10] = [
        ("conversations", "Conversations"),
        ("messages", "Messages"),
        ("projects", "Projects"),
        ("memories", "Memories"),
        ("documents", "Knowledge documents"),
        ("attachments", "Attachments"),
        ("snapshots", "Snapshots"),
        ("tasks", "Automation tasks"),
        ("usage_events", "Usage events"),
        ("audit_events", "Audit events"),
    ];
    TABLES
        .iter()
        .map(|(table, label)| {
            let count = db
                .with_conn(|c| Ok(c.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get::<_, i64>(0))?))
                .unwrap_or(0);
            Count { label: (*label).to_string(), count }
        })
        .collect()
}

#[tauri::command]
pub async fn system_stats(app: AppHandle, db: State<'_, Db>) -> AppResult<SystemStats> {
    let dir = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?;
    let counts = omnex_counts(&db);
    let mut stats = tokio::task::spawn_blocking(move || -> AppResult<SystemStats> {
        let mut s = sample_system()?;
        s.data = data_stats(&dir);
        Ok(s)
    })
    .await
    .map_err(|e| AppError::Invalid(format!("Statistics task failed: {e}")))??;
    stats.counts = counts;
    Ok(stats)
}

// ---------- drives & known folders ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    /// "SSD", "HDD" or "unknown".
    pub kind: String,
    pub removable: bool,
    pub read_only: bool,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
}

fn list_drives() -> Vec<DriveInfo> {
    let Ok(disks) = Disks::new_with_refreshed_list() else { return Vec::new() };
    let mut out: Vec<DriveInfo> = disks
        .iter()
        .map(|d| {
            let total = d.total_space();
            let avail = d.available_space();
            DriveInfo {
                mount_point: d.mount_point().to_string_lossy().into_owned(),
                name: d.name().to_string_lossy().into_owned(),
                file_system: d.file_system().to_string_lossy().into_owned(),
                kind: match d.kind() {
                    DiskKind::SSD => "SSD".into(),
                    DiskKind::HDD => "HDD".into(),
                    DiskKind::Unknown(_) => "unknown".into(),
                },
                removable: d.is_removable(),
                read_only: d.is_read_only(),
                total_bytes: total,
                available_bytes: avail,
                used_bytes: total.saturating_sub(avail),
            }
        })
        .collect();
    out.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    out
}

#[tauri::command]
pub async fn drives() -> AppResult<Vec<DriveInfo>> {
    tokio::task::spawn_blocking(list_drives)
        .await
        .map_err(|e| AppError::Invalid(format!("Drive listing failed: {e}")))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct KnownFolder {
    pub id: String,
    pub label: String,
    pub path: String,
}

fn list_known_folders(app: &AppHandle) -> Vec<KnownFolder> {
    let p = app.path();
    let candidates = [
        ("desktop", "Desktop", p.desktop_dir()),
        ("documents", "Documents", p.document_dir()),
        ("downloads", "Downloads", p.download_dir()),
        ("pictures", "Pictures", p.picture_dir()),
        ("music", "Music", p.audio_dir()),
        ("videos", "Videos", p.video_dir()),
    ];
    candidates
        .into_iter()
        .filter_map(|(id, label, r)| {
            let path = r.ok()?;
            path.is_dir().then(|| KnownFolder { id: id.into(), label: label.into(), path: path.to_string_lossy().into_owned() })
        })
        .collect()
}

#[tauri::command]
pub fn known_folders(app: AppHandle) -> Vec<KnownFolder> {
    list_known_folders(&app)
}

// ---------- path validation ----------

/// Case-insensitive, separator-agnostic form used only for comparison.
fn normalize(p: &str) -> String {
    let s = p.trim().replace('/', "\\");
    s.trim_end_matches('\\').to_lowercase()
}

/// Returns the allowed path that `requested` names exactly, or None.
/// Exact matching means `..`, sub-folders and other drives are all rejected.
fn resolve_allowed(requested: &str, allowed: &[PathBuf]) -> Option<PathBuf> {
    let want = normalize(requested);
    if want.is_empty() {
        return None;
    }
    allowed.iter().find(|a| normalize(&a.to_string_lossy()) == want).cloned()
}

// ---------- breakdown ----------

const CATEGORIES: [&str; 8] =
    ["Documents", "Images", "Video", "Audio", "Archives", "Code", "Apps/Executables", "System/Other"];

/// Fixed extension table; anything unlisted (or without an extension) is System/Other.
fn category_index(path: &Path) -> usize {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "pdf" | "doc" | "docx" | "odt" | "rtf" | "txt" | "md" | "xls" | "xlsx" | "ods" | "csv" | "ppt" | "pptx"
        | "odp" | "epub" | "tex" | "pages" | "key" | "numbers" | "one" | "msg" | "eml" | "xps" | "mobi" => 0,
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "tif" | "tiff" | "webp" | "heic" | "heif" | "svg" | "ico" | "raw"
        | "cr2" | "cr3" | "nef" | "arw" | "dng" | "psd" | "ai" | "avif" | "jfif" => 1,
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "flv" | "webm" | "m4v" | "mpg" | "mpeg" | "3gp" | "vob" | "m2ts"
        | "mts" => 2,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "aiff" | "aif" | "mid" | "midi" | "alac" => 3,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "zst" | "tgz" | "iso" | "cab" | "lz" | "lzma" | "img"
        | "vhd" | "vhdx" => 4,
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "java" | "c" | "cpp" | "cc" | "h" | "hpp" | "cs"
        | "go" | "rb" | "php" | "swift" | "kt" | "kts" | "scala" | "sh" | "ps1" | "bat" | "cmd" | "html" | "htm"
        | "css" | "scss" | "json" | "yaml" | "yml" | "toml" | "xml" | "sql" | "lua" | "r" | "vue" | "svelte"
        | "ipynb" | "gradle" => 5,
        "exe" | "msi" | "dll" | "sys" | "appx" | "msix" | "msixbundle" | "apk" | "jar" | "com" | "scr" | "ocx"
        | "drv" | "efi" | "lnk" => 6,
        _ => 7,
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CategoryStat {
    pub category: String,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FolderStat {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Breakdown {
    pub path: String,
    pub categories: Vec<CategoryStat>,
    pub top_folders: Vec<FolderStat>,
    pub total_bytes: u64,
    pub total_files: u64,
    pub folders_scanned: u64,
    pub skipped: u64,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

/// True for symlinks, junctions and other reparse points; these are never followed.
fn is_link(entry: &std::fs::DirEntry, meta: &std::fs::Metadata) -> bool {
    if entry.file_type().map(|t| t.is_symlink()).unwrap_or(true) {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    #[cfg(not(windows))]
    let _ = meta;
    false
}

fn breakdown(root: &Path, max_files: u64, max_time: Duration) -> Breakdown {
    let start = Instant::now();
    let mut cats = [(0u64, 0u64); CATEGORIES.len()];
    let mut tops: Vec<FolderStat> = Vec::new();
    let (mut files, mut folders, mut skipped) = (0u64, 0u64, 0u64);
    let mut truncated = false;
    // (directory, index into `tops` for depth-1 attribution; None = root itself)
    let mut stack: Vec<(PathBuf, Option<usize>)> = vec![(root.to_path_buf(), None)];

    'walk: while let Some((dir, top)) = stack.pop() {
        let rd = match std::fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(_) => {
                skipped += 1;
                continue;
            }
        };
        folders += 1;
        for entry in rd {
            if files >= max_files || start.elapsed() >= max_time {
                truncated = true;
                break 'walk;
            }
            let Ok(entry) = entry else {
                skipped += 1;
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                skipped += 1;
                continue;
            };
            if is_link(&entry, &meta) {
                continue;
            }
            if meta.is_dir() {
                let idx = top.or_else(|| {
                    tops.push(FolderStat {
                        name: entry.file_name().to_string_lossy().into_owned(),
                        path: entry.path().to_string_lossy().into_owned(),
                        bytes: 0,
                        files: 0,
                    });
                    Some(tops.len() - 1)
                });
                stack.push((entry.path(), idx));
            } else {
                let len = meta.len();
                let c = &mut cats[category_index(&entry.path())];
                c.0 += len;
                c.1 += 1;
                files += 1;
                if let Some(i) = top {
                    tops[i].bytes += len;
                    tops[i].files += 1;
                }
            }
        }
    }

    tops.sort_by_key(|f| std::cmp::Reverse(f.bytes));
    tops.truncate(10);
    let categories: Vec<CategoryStat> = CATEGORIES
        .iter()
        .zip(cats)
        .map(|(name, (bytes, files))| CategoryStat { category: (*name).to_string(), bytes, files })
        .collect();
    Breakdown {
        path: root.to_string_lossy().into_owned(),
        total_bytes: categories.iter().map(|c| c.bytes).sum(),
        total_files: files,
        categories,
        top_folders: tops,
        folders_scanned: folders,
        skipped,
        truncated,
        elapsed_ms: start.elapsed().as_millis() as u64,
    }
}

const DEFAULT_MAX_FILES: u64 = 200_000;
const DEFAULT_MAX_SECONDS: u64 = 20;

#[tauri::command]
pub async fn storage_breakdown(
    app: AppHandle,
    path: String,
    max_files: Option<u64>,
    max_seconds: Option<u64>,
) -> AppResult<Breakdown> {
    let mut allowed: Vec<PathBuf> = tokio::task::spawn_blocking(list_drives)
        .await
        .map_err(|e| AppError::Invalid(format!("Drive listing failed: {e}")))?
        .into_iter()
        .map(|d| PathBuf::from(d.mount_point))
        .collect();
    allowed.extend(list_known_folders(&app).into_iter().map(|k| PathBuf::from(k.path)));
    let root = resolve_allowed(&path, &allowed)
        .ok_or_else(|| AppError::Invalid("Choose a drive or a known folder to analyze.".into()))?;
    let max_files = max_files.unwrap_or(DEFAULT_MAX_FILES).clamp(1, 5_000_000);
    let max_time = Duration::from_secs(max_seconds.unwrap_or(DEFAULT_MAX_SECONDS).clamp(1, 300));
    tokio::task::spawn_blocking(move || breakdown(&root, max_files, max_time))
        .await
        .map_err(|e| AppError::Invalid(format!("Storage analysis failed: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn categories_from_extension() {
        assert_eq!(CATEGORIES[category_index(Path::new("a/Report.PDF"))], "Documents");
        assert_eq!(CATEGORIES[category_index(Path::new("photo.jpeg"))], "Images");
        assert_eq!(CATEGORIES[category_index(Path::new("clip.mkv"))], "Video");
        assert_eq!(CATEGORIES[category_index(Path::new("song.flac"))], "Audio");
        assert_eq!(CATEGORIES[category_index(Path::new("x.tar.gz"))], "Archives");
        assert_eq!(CATEGORIES[category_index(Path::new("main.rs"))], "Code");
        assert_eq!(CATEGORIES[category_index(Path::new("setup.exe"))], "Apps/Executables");
        assert_eq!(CATEGORIES[category_index(Path::new("pagefile"))], "System/Other");
        assert_eq!(CATEGORIES[category_index(Path::new("thing.unknownext"))], "System/Other");
    }

    #[test]
    fn live_system_and_drives_smoke() {
        let s = sample_system().unwrap();
        assert!(s.memory_total > 0);
        assert!(s.logical_cores > 0);
        assert!(s.omnex.is_some());
        let drives = list_drives();
        assert!(drives.iter().all(|d| d.used_bytes <= d.total_bytes));
        #[cfg(windows)]
        assert!(!drives.is_empty());
    }

    #[test]
    fn path_validation_is_exact() {
        let allowed = vec![PathBuf::from("C:\\"), PathBuf::from("C:\\Users\\me\\Documents")];
        assert_eq!(resolve_allowed("C:\\", &allowed), Some(PathBuf::from("C:\\")));
        assert_eq!(resolve_allowed("c:", &allowed), Some(PathBuf::from("C:\\")));
        assert_eq!(
            resolve_allowed("c:/users/ME/documents/", &allowed),
            Some(PathBuf::from("C:\\Users\\me\\Documents"))
        );
        assert_eq!(resolve_allowed("C:\\Users", &allowed), None);
        assert_eq!(resolve_allowed("C:\\Users\\me\\Documents\\..\\..", &allowed), None);
        assert_eq!(resolve_allowed("C:\\Users\\me\\Documents\\sub", &allowed), None);
        assert_eq!(resolve_allowed("D:\\", &allowed), None);
        assert_eq!(resolve_allowed("", &allowed), None);
        assert_eq!(resolve_allowed("\\", &allowed), None);
    }

    #[test]
    fn breakdown_of_temp_dir() {
        let tmp = std::env::temp_dir().join(format!("omnex-stats-test-{}", crate::storage::new_id()));
        std::fs::create_dir_all(tmp.join("big/nested")).unwrap();
        std::fs::create_dir_all(tmp.join("small")).unwrap();
        std::fs::write(tmp.join("readme.txt"), vec![0u8; 100]).unwrap();
        std::fs::write(tmp.join("big/a.png"), vec![0u8; 3000]).unwrap();
        std::fs::write(tmp.join("big/nested/b.mp4"), vec![0u8; 5000]).unwrap();
        std::fs::write(tmp.join("small/c.rs"), vec![0u8; 40]).unwrap();

        let b = breakdown(&tmp, 1000, Duration::from_secs(30));
        let cat = |n: &str| b.categories.iter().find(|c| c.category == n).unwrap().clone();
        assert!(!b.truncated);
        assert_eq!(b.total_files, 4);
        assert_eq!(b.total_bytes, 8140);
        assert_eq!((cat("Documents").bytes, cat("Documents").files), (100, 1));
        assert_eq!(cat("Images").bytes, 3000);
        assert_eq!(cat("Video").bytes, 5000);
        assert_eq!(cat("Code").bytes, 40);
        assert_eq!(cat("Audio").files, 0);
        assert_eq!(b.top_folders.len(), 2);
        assert_eq!((b.top_folders[0].name.as_str(), b.top_folders[0].bytes, b.top_folders[0].files), ("big", 8000, 2));
        assert_eq!((b.top_folders[1].name.as_str(), b.top_folders[1].bytes), ("small", 40));

        let capped = breakdown(&tmp, 2, Duration::from_secs(30));
        assert!(capped.truncated);
        assert_eq!(capped.total_files, 2);

        let (bytes, n) = dir_size(&tmp);
        assert_eq!((bytes, n), (8140, 4));
        std::fs::remove_dir_all(&tmp).ok();
    }
}
