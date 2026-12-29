//! Installs page: verified downloads Omnex places itself, starting with the owner's local
//! voice-generation tools (owner: "add to the installs page of Omnex whatever I have downloaded and am
//! using for local voice generation") and the RustDesk program file.
//!
//! - Downloads come only from the fixed official URLs in ITEMS (GitHub releases and Hugging Face), with
//!   the size and SHA-256 recorded from the official listings. A file is checked before it is used, an
//!   interrupted download resumes from where it stopped, and zip archives are unpacked by Omnex itself
//!   after every entry name is checked (no absolute paths, no `..`).
//! - Two voice tools have no one-click download and get a "How to get it" page instead: Orpheus
//!   pretrained (made locally from the official model) and Chatterbox (a Python package).
//! - Detection looks for known file names in the remembered install folder, the natural voice folder and
//!   the voice lab folder (with the tools folder next to it). Read-only.
//! - Omnex remembers which files it placed (device setting, never synced). Only those files can be
//!   moved to another drive (copy, check every byte, then remove the old copy) or uninstalled.

use std::collections::HashMap;
use std::future::Future;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{ipc::Channel, AppHandle, Manager};

use super::{status, InstallStatus};
use crate::error::{AppError, AppResult};
use crate::server::install::Progress;
use crate::storage::Db;

/// How a downloaded file ends up in the folder.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Place {
    /// A zip archive: unpacked into the folder, then deleted.
    Unzip,
    /// A model file: moved into the folder as it is.
    File,
}

pub(crate) struct VFile {
    pub name: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
}

/// A voice tool Omnex can download, check and place.
pub(crate) struct Item {
    pub id: &'static str,
    /// Folder under the chosen base.
    pub folder: &'static str,
    /// Subfolder inside it that receives the files ("" for the folder itself).
    pub sub: &'static str,
    /// About how much room it takes once placed.
    pub size_mb: u32,
    pub place: Place,
    pub files: &'static [VFile],
    /// Windows builds (the zips): on a Mac the item shows as not applying.
    pub windows_only: bool,
    /// File names that show it's there (all in one folder).
    pub marks: &'static [&'static str],
    /// The marks must also have the official size (for generic names like decoder_model.onnx).
    pub exact: bool,
}

pub(crate) const ITEMS: &[Item] = &[
    Item {
        id: "whisper-cpp",
        folder: "whisper.cpp",
        sub: "bin",
        size_mb: 40,
        place: Place::Unzip,
        files: &[VFile {
            name: "whisper-bin-x64.zip",
            url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
            sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
            size: 9_168_428,
        }],
        windows_only: true,
        marks: &["whisper-cli.exe"],
        exact: false,
    },
    Item {
        id: "whisper-base-en",
        folder: "whisper.cpp",
        sub: "models",
        size_mb: 150,
        place: Place::File,
        files: &[VFile {
            name: "ggml-base.en.bin",
            url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
            sha256: "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002",
            size: 147_964_211,
        }],
        windows_only: false,
        marks: &["ggml-base.en.bin"],
        exact: false,
    },
    Item {
        id: "llama-cpp",
        folder: "llama.cpp",
        sub: "bin",
        size_mb: 120,
        place: Place::Unzip,
        files: &[VFile {
            name: "llama-b13707-bin-win-vulkan-x64.zip",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b13707/llama-b13707-bin-win-vulkan-x64.zip",
            sha256: "4c453c5b1682e6489525402031d12bee85c22684d112356cc82e3f2170ed7cdb",
            size: 31_191_983,
        }],
        windows_only: true,
        marks: &["llama-server.exe"],
        exact: false,
    },
    Item {
        id: "orpheus-ft",
        folder: "orpheus",
        sub: "",
        size_mb: 2100,
        place: Place::File,
        files: &[VFile {
            name: "orpheus-3b-0.1-ft-Q4_K_M.gguf",
            url: "https://huggingface.co/unsloth/orpheus-3b-0.1-ft-GGUF/resolve/main/orpheus-3b-0.1-ft-Q4_K_M.gguf",
            sha256: "4e94a925593c8fc1c20ee50e5b0e4bf915ea106a0bda3b917ff69b02559f7ab9",
            size: 2_092_569_120,
        }],
        windows_only: false,
        marks: &["orpheus-3b-0.1-ft-Q4_K_M.gguf"],
        exact: false,
    },
    Item {
        id: "snac-24khz",
        folder: "snac-onnx",
        sub: "",
        size_mb: 85,
        place: Place::File,
        files: &[
            VFile {
                name: "decoder_model.onnx",
                url: "https://huggingface.co/onnx-community/snac_24khz-ONNX/resolve/main/onnx/decoder_model.onnx",
                sha256: "9e2991fce96c3b49c508304e656052f4f6b860fe8432164fcd976eee195fd4f0",
                size: 52_600_822,
            },
            VFile {
                name: "encoder_model.onnx",
                url: "https://huggingface.co/onnx-community/snac_24khz-ONNX/resolve/main/onnx/encoder_model.onnx",
                sha256: "2fe38ebd51334779d1a77907cfaff93f774b432254a46a6c64b8edfc1d590f28",
                size: 27_655_461,
            },
        ],
        windows_only: false,
        marks: &["decoder_model.onnx", "encoder_model.onnx"],
        exact: true,
    },
    // Remote desktop: the official program file, run without installing (how the owner uses it).
    Item {
        id: "rustdesk",
        folder: "rustdesk",
        sub: "",
        size_mb: 30,
        place: Place::File,
        files: &[VFile {
            name: "rustdesk-1.5.5-x86_64.exe",
            url: "https://github.com/rustdesk/rustdesk/releases/download/1.5.5/rustdesk-1.5.5-x86_64.exe",
            sha256: "24102101febd3cecd44a31b015c36221bb21bd5369a580435252b43353888cd9",
            size: 26_389_016,
        }],
        windows_only: true,
        marks: &["rustdesk-1.5.5-x86_64.exe"],
        exact: false,
    },
];

pub(crate) fn item(id: &str) -> Option<&'static Item> {
    ITEMS.iter().find(|i| i.id == id)
}

/// Whether an item can be downloaded on this system.
pub(crate) fn applies(i: &Item, windows: bool) -> bool {
    windows || !i.windows_only
}

/// Where an item's files go: "<base>\whisper.cpp\bin".
pub(crate) fn target(base: &Path, i: &Item) -> PathBuf {
    let f = super::place::join_folder(base, i.folder);
    if i.sub.is_empty() { f } else { f.join(i.sub) }
}

/// The hosts official downloads may come from (Hugging Face and GitHub send files from their own CDNs).
pub(crate) fn allowed_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    ["huggingface.co", "hf.co", "github.com", "githubusercontent.com"].iter().any(|d| h == *d || h.ends_with(&format!(".{d}")))
}

/// Who sends the download, for the dialog: "Hugging Face" or "GitHub".
pub(crate) fn source_name(i: &Item) -> &'static str {
    if i.files.iter().all(|f| f.url.starts_with("https://huggingface.co/")) { "Hugging Face" } else { "GitHub" }
}

// ---------- detection ----------

/// Folders that never hold these tools and would only slow the search.
const SKIP: &[&str] = &["node_modules", ".git", "__pycache__", "espeak-ng-data", "dict", "target", "site-packages"];
const MAX_DEPTH: u8 = 5;
const MAX_ENTRIES: usize = 40_000;

/// What the search found: file name (lower case) → every path with that name, and Chatterbox installs.
#[derive(Default, Debug)]
pub(crate) struct Found {
    pub files: HashMap<String, Vec<PathBuf>>,
    /// (virtual environment folder, chatterbox-tts version).
    pub chatterbox: Vec<(PathBuf, String)>,
    /// (the Python a virtual environment runs on, its version) from pyvenv.cfg.
    pub pythons: Vec<(PathBuf, String)>,
}

/// pyvenv.cfg → (home folder, version): "home = G:\\…\\cpython-3.11…" and "version_info = 3.11.9".
pub(crate) fn parse_pyvenv(text: &str) -> Option<(PathBuf, String)> {
    let get = |k: &str| text.lines().filter_map(|l| l.split_once('=')).find(|(a, _)| a.trim().eq_ignore_ascii_case(k)).map(|(_, b)| b.trim().to_string());
    let home = get("home").filter(|h| !h.is_empty())?;
    let v = get("version_info").or_else(|| get("version")).filter(|v| super::maker::looks_like_version(v))?;
    Some((PathBuf::from(home), v))
}

/// Python 3.11 that a virtual environment here runs on (uv keeps its Pythons outside the usual places).
pub(crate) fn python311_from_venvs(found: &Found) -> InstallStatus {
    let mut s = status("python311-venv");
    let hit = found.pythons.iter().find(|(h, v)| (v == "3.11" || v.starts_with("3.11.")) && h.is_dir());
    s.installed = Some(hit.is_some());
    if let Some((h, v)) = hit {
        s.version = Some(v.clone());
        s.path = Some(h.display().to_string());
    }
    s
}

fn wanted(name: &str) -> bool {
    ITEMS.iter().flat_map(|i| i.marks.iter()).any(|m| m.eq_ignore_ascii_case(name)) || pretrained_name(name)
}

fn pretrained_name(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.starts_with("orpheus-3b-0.1-pretrained") && n.ends_with(".gguf")
}

/// "chatterbox_tts-0.1.7.dist-info" → "0.1.7".
pub(crate) fn chatterbox_version(dir_name: &str) -> Option<String> {
    let v = dir_name.strip_prefix("chatterbox_tts-")?.strip_suffix(".dist-info")?;
    super::maker::looks_like_version(v).then(|| v.to_string())
}

/// A Python virtual environment's packages folder (Windows and Mac layouts).
fn site_packages(venv: &Path) -> Vec<PathBuf> {
    let mut v = vec![venv.join("Lib").join("site-packages")];
    if let Ok(rd) = std::fs::read_dir(venv.join("lib")) {
        v.extend(rd.flatten().map(|e| e.path().join("site-packages")));
    }
    v
}

fn is_venv(dir: &Path) -> bool {
    dir.join("pyvenv.cfg").is_file()
}

/// Looks through each root (five levels) for the tools' files. Virtual environments are only
/// checked for chatterbox-tts, never walked.
pub(crate) fn scan(roots: &[PathBuf]) -> Found {
    let mut found = Found::default();
    fn walk(d: &Path, depth: u8, found: &mut Found, seen: &mut usize) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            *seen += 1;
            if *seen > MAX_ENTRIES {
                return;
            }
            let p = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                if is_venv(&p) {
                    if let Some(py) = std::fs::read_to_string(p.join("pyvenv.cfg")).ok().as_deref().and_then(parse_pyvenv) {
                        found.pythons.push(py);
                    }
                    for sp in site_packages(&p) {
                        if let Ok(rd) = std::fs::read_dir(&sp) {
                            for x in rd.flatten() {
                                if let Some(v) = chatterbox_version(&x.file_name().to_string_lossy()) {
                                    found.chatterbox.push((p.clone(), v));
                                }
                            }
                        }
                    }
                    continue;
                }
                if depth < MAX_DEPTH && !SKIP.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
                    walk(&p, depth + 1, found, seen);
                }
            } else if ft.is_file() && wanted(&name) {
                found.files.entry(name.to_ascii_lowercase()).or_default().push(p);
            }
        }
    }
    for r in roots {
        let mut seen = 0usize;
        walk(r, 1, &mut found, &mut seen);
    }
    found
}

fn size_of(p: &Path) -> Option<u64> {
    std::fs::metadata(p).ok().map(|m| m.len())
}

/// One downloadable item's status from what the search found.
pub(crate) fn item_status(i: &Item, found: &Found, windows: bool) -> InstallStatus {
    let mut s = status(i.id);
    if !applies(i, windows) {
        s.applies = false;
        s.detail = Some("This download is the Windows build. On a Mac, install it with Homebrew instead.".into());
        return s;
    }
    let official = |name: &str| i.files.iter().find(|f| f.name.eq_ignore_ascii_case(name)).map(|f| f.size);
    // A file with the mark's name in the same folder (names compared without case).
    let beside = |dir: &Path, m: &str| found.files.get(&m.to_ascii_lowercase()).and_then(|v| v.iter().find(|x| x.parent() == Some(dir)).cloned());
    // The first folder that holds every mark (at the official size when `exact`).
    let pick = found.files.get(&i.marks[0].to_ascii_lowercase()).into_iter().flatten().find(|p| {
        let Some(dir) = p.parent() else { return false };
        i.marks.iter().all(|m| beside(dir, m).is_some_and(|q| !i.exact || official(m).is_none_or(|want| size_of(&q) == Some(want))))
    });
    match pick {
        Some(p) => {
            s.installed = Some(true);
            s.path = Some(p.display().to_string());
            if i.place == Place::File {
                let same = i.marks.iter().all(|m| official(m).is_none_or(|want| p.parent().and_then(|d| beside(d, m)).and_then(|q| size_of(&q)) == Some(want)));
                s.detail = Some(if same { "Same size as the official file.".into() } else { "Found, but its size differs from the official file (another version or still downloading).".into() });
            }
        }
        None => s.installed = Some(false),
    }
    s
}

/// Orpheus pretrained (voice copying): a GGUF made locally from the official model.
pub(crate) fn pretrained_status(found: &Found) -> InstallStatus {
    let mut s = status("orpheus-pretrained");
    let mut all: Vec<&PathBuf> = found.files.iter().filter(|(k, _)| pretrained_name(k)).flat_map(|(_, v)| v.iter()).collect();
    // The Q4_K_M copy is the one the voice-copy server uses; any other conversion still counts.
    all.sort_by_key(|p| (!p.to_string_lossy().to_ascii_lowercase().contains("q4_k_m"), p.to_string_lossy().len()));
    s.installed = Some(!all.is_empty());
    if let Some(p) = all.first() {
        s.path = Some(p.display().to_string());
        s.detail = Some(format!("{} converted cop{} found.", all.len(), if all.len() == 1 { "y" } else { "ies" }));
    }
    s
}

pub(crate) fn chatterbox_status(found: &Found) -> InstallStatus {
    let mut s = status("chatterbox");
    match found.chatterbox.first() {
        Some((venv, v)) => {
            s.installed = Some(true);
            s.version = Some(v.clone());
            s.path = Some(venv.display().to_string());
        }
        None => s.installed = Some(false),
    }
    s
}

/// The folders detection looks in: the remembered install folder, the natural voice folder, the voice lab
/// and the tools folder next to it. Whole drives are never searched.
pub(crate) fn roots(base: Option<String>, natural: Option<String>, lab: Option<&Path>) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    let mut add = |p: PathBuf| {
        let deep = p.components().filter(|c| matches!(c, Component::Normal(_))).count() >= 1;
        if deep && !v.contains(&p) {
            v.push(p);
        }
    };
    for r in [base, natural].into_iter().flatten() {
        if !r.trim().is_empty() {
            add(PathBuf::from(r.trim()));
        }
    }
    if let Some(l) = lab {
        add(l.to_path_buf());
        if let Some(parent) = l.parent() {
            add(parent.join("tools"));
        }
    }
    v
}

/// Voice control's natural voice (sherpa-onnx + Kokoro) found in these folders, for items the
/// natural voice's own settings didn't find.
pub(crate) fn natural_in(roots: &[PathBuf]) -> Vec<(&'static str, Option<String>)> {
    let (mut exe, mut kokoro, mut small) = (None, None, None);
    for r in roots {
        let st = crate::voice_tts::detect(r);
        exe = exe.or(st.exe.clone());
        kokoro = kokoro.or_else(|| st.models.iter().find(|m| m.kind == "kokoro" && !m.name.contains("int8")).map(|m| m.dir.clone()));
        small = small.or_else(|| st.models.iter().find(|m| m.kind == "kokoro" && m.name.contains("int8")).map(|m| m.dir.clone()));
    }
    let asr = |mark: &str| crate::voice3::hearing::find_model(roots, mark).map(|p| p.display().to_string());
    vec![("voice-runtime", exe), ("voice-kokoro", kokoro), ("voice-kokoro-small", small), ("voice-asr-parakeet", asr("parakeet-tdt-0.6b")), ("voice-asr-live", asr("nemotron-speech-streaming"))]
}

fn setting(db: &Db, key: &str) -> Option<String> {
    db.setting_get(key).ok().flatten().filter(|s| !s.trim().is_empty())
}

/// Every voice item's status (installs_status adds these), plus where the search looked.
pub(crate) async fn statuses(db: &Db) -> (Vec<InstallStatus>, Vec<PathBuf>) {
    let base = setting(db, super::place::BASE_SETTING);
    let natural = setting(db, crate::voice_tts::DIR_SETTING);
    let lab = super::voicelab::lab_dir();
    let roots = roots(base, natural, lab.as_deref());
    let r2 = roots.clone();
    let found = tauri::async_runtime::spawn_blocking(move || scan(&r2)).await.unwrap_or_default();
    let windows = cfg!(windows);
    let mut out: Vec<InstallStatus> = ITEMS.iter().map(|i| item_status(i, &found, windows)).collect();
    out.push(pretrained_status(&found));
    out.push(chatterbox_status(&found));
    out.push(super::voicelab::lab_row(lab.as_deref(), &super::voicelab::open_ports().await, windows));
    if let Some(r) = out.iter_mut().find(|s| s.id == "rustdesk" && s.installed == Some(false)) {
        // RustDesk installed the usual way (its installer or winget) counts too.
        let pf = std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("RustDesk"));
        if let Some(p) = super::find(&["rustdesk.exe"], &[pf]) {
            r.installed = Some(true);
            r.path = Some(p.display().to_string());
        }
    }
    out.push(python311_from_venvs(&found));
    (out, roots)
}

// ---------- download, check and place ----------

/// Checks a file against the size and SHA-256 from the official listing.
pub(crate) fn verify(path: &Path, f: &VFile) -> Result<(), String> {
    let len = size_of(path).ok_or("The download is missing.")?;
    if len != f.size {
        return Err(format!("{} is {len} bytes, not the official {}.", f.name, f.size));
    }
    let mut h = Sha256::new();
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    std::io::copy(&mut file, &mut h).map_err(|e| e.to_string())?;
    if format!("{:x}", h.finalize()) != f.sha256 {
        return Err(format!("{} doesn't match the official file (SHA-256 differs), so it was deleted.", f.name));
    }
    Ok(())
}

/// Unpacks a zip into `dest`. Every entry name is checked first: an absolute path, a drive letter or a
/// `..` part refuses the whole archive before anything is written. The unpacked total is capped.
pub(crate) fn unzip_safe(archive: &Path, dest: &Path, max_total: u64) -> Result<Vec<PathBuf>, String> {
    let file = std::fs::File::open(archive).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(file).map_err(|_| "The archive is damaged.".to_string())?;
    let mut plan: Vec<(usize, PathBuf, bool)> = Vec::new();
    let mut total: u64 = 0;
    for n in 0..z.len() {
        let f = z.by_index(n).map_err(|e| e.to_string())?;
        let raw = f.name().replace('\\', "/");
        let bad = raw.starts_with('/') || raw.split('/').any(|p| p == ".." || p.contains(':'));
        let Some(rel) = f.enclosed_name().filter(|_| !bad) else {
            return Err(format!("The archive has an unsafe file name ({raw}), so nothing was unpacked."));
        };
        total = total.saturating_add(f.size());
        if total > max_total {
            return Err("The archive unpacks to far more than expected, so nothing was unpacked.".into());
        }
        plan.push((n, rel, f.is_dir()));
    }
    std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    for (n, rel, dir) in &plan {
        let out = dest.join(rel);
        if *dir {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(p) = out.parent() {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        let mut f = z.by_index(*n).map_err(|e| e.to_string())?;
        let mut w = std::fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut f, &mut w).map_err(|e| e.to_string())?;
    }
    Ok(plan.into_iter().filter(|p| !p.2).map(|p| p.1).collect())
}

/// Download → verify → place for every file of an item. `fetch(url, part, have)` appends to `part`
/// from byte `have` (tests pass a fake). A partial file is resumed; one bigger than the official file
/// is deleted and refused.
pub(crate) async fn install_with<F, Fut>(i: &Item, dest: &Path, mut fetch: F, progress: &(dyn Fn(Progress) + Sync)) -> Result<Vec<PathBuf>, String>
where
    F: FnMut(&'static str, PathBuf, u64) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let n = i.files.len();
    let mut placed: Vec<PathBuf> = Vec::new();
    for (k, f) in i.files.iter().enumerate() {
        let part = dest.join(format!("{}.part", f.name));
        let mut have = size_of(&part).unwrap_or(0);
        if have > f.size {
            let _ = std::fs::remove_file(&part);
            have = 0;
        }
        let what = if n > 1 { format!("{} ({} of {n})", f.name, k + 1) } else { f.name.to_string() };
        if have < f.size {
            let line = if have > 0 { format!("Resuming {what} at {} MB…", have / 1_000_000) } else { format!("Downloading {what}…") };
            progress(Progress { stage: "download".into(), pct: Some(k as f64 / n as f64 * 90.0), line });
            fetch(f.url, part.clone(), have).await?;
        }
        let got = size_of(&part).unwrap_or(0);
        if got < f.size {
            return Err(format!("The download of {} stopped at {} of {} MB. Press Install again to resume.", f.name, got / 1_000_000, f.size / 1_000_000));
        }
        progress(Progress { stage: "verify".into(), pct: Some(((k as f64 + 0.9) / n as f64) * 90.0), line: format!("Checking {} against the official SHA-256…", f.name) });
        if let Err(e) = verify(&part, f) {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        progress(Progress { stage: "install".into(), pct: Some(((k as f64 + 1.0) / n as f64) * 92.0), line: if i.place == Place::Unzip { "Unpacking…".into() } else { format!("Placing {}…", f.name) } });
        match i.place {
            Place::Unzip => {
                let r = unzip_safe(&part, dest, u64::from(i.size_mb) * 4_000_000);
                let _ = std::fs::remove_file(&part);
                placed.extend(r?);
            }
            Place::File => {
                let out = dest.join(f.name);
                let _ = std::fs::remove_file(&out);
                std::fs::rename(&part, &out).map_err(|e| e.to_string())?;
                placed.push(PathBuf::from(f.name));
            }
        }
    }
    Ok(placed)
}

/// Downloads `url` into `part`, continuing from `have` bytes when the server allows it.
async fn fetch_to(url: &'static str, part: PathBuf, have: u64, total: u64, on: &(dyn Fn(Progress) + Sync)) -> Result<(), String> {
    let mut req = crate::providers::http().get(url).timeout(Duration::from_secs(3 * 60 * 60));
    if have > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let r = req.send().await.map_err(|e| format!("Couldn't reach the download: {e}"))?;
    if !r.url().host_str().is_some_and(allowed_host) {
        return Err("The download was sent somewhere other than the official site, so Omnex stopped.".into());
    }
    let resumed = r.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    if !r.status().is_success() {
        return Err(format!("The site answered {}.", r.status()));
    }
    let mut f = tokio::fs::OpenOptions::new().create(true).write(true).append(resumed).truncate(!resumed).open(&part).await.map_err(|e| e.to_string())?;
    let mut got = if resumed { have } else { 0 };
    crate::dltrack::skip(got);
    let mut last = got;
    let mut stream = r.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("The download stopped: {e}. Press Install again to resume."))?;
        crate::dltrack::add(chunk.len() as u64).await?;
        got += chunk.len() as u64;
        if got > total {
            drop(f);
            let _ = tokio::fs::remove_file(&part).await;
            return Err("The download is bigger than the official file, so it was deleted.".into());
        }
        tokio::io::AsyncWriteExt::write_all(&mut f, &chunk).await.map_err(|e| e.to_string())?;
        if got - last > 8_000_000 {
            last = got;
            on(Progress { stage: "download".into(), pct: Some(got as f64 / total as f64 * 88.0), line: format!("Downloaded {} of {} MB", got / 1_000_000, total / 1_000_000) });
        }
    }
    tokio::io::AsyncWriteExt::flush(&mut f).await.map_err(|e| e.to_string())?;
    Ok(())
}

// ---------- what Omnex installed: move and uninstall ----------

/// Per computer (device.* never syncs): what Omnex installed itself, so only that is ever moved or removed.
pub const MINE_SETTING: &str = "device.installs.mine";

#[derive(Serialize, serde::Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum How {
    /// Files Omnex downloaded and placed (listed in `files`).
    Download,
    /// An app Omnex installed with winget.
    Winget,
    /// A command-line tool Omnex installed with npm (installs/npm.rs).
    Npm,
}

#[derive(Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub how: How,
    pub folder: String,
    /// Files Omnex placed, relative to `folder` (downloads only).
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub at: i64,
}

pub(crate) fn chrono_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

pub(crate) fn parse_mine(text: Option<&str>) -> HashMap<String, Record> {
    text.and_then(|t| serde_json::from_str(t).ok()).unwrap_or_default()
}

pub(crate) fn load_mine(db: &Db) -> HashMap<String, Record> {
    parse_mine(db.setting_get(MINE_SETTING).ok().flatten().as_deref())
}

pub(crate) fn remember(db: &Db, id: &str, r: Record) -> AppResult<()> {
    let mut all = load_mine(db);
    all.insert(id.to_string(), r);
    db.setting_set(MINE_SETTING, &serde_json::to_string(&all).map_err(|e| AppError::Invalid(e.to_string()))?)
}

pub(crate) fn forget(db: &Db, id: &str) -> AppResult<()> {
    let mut all = load_mine(db);
    all.remove(id);
    db.setting_set(MINE_SETTING, &serde_json::to_string(&all).map_err(|e| AppError::Invalid(e.to_string()))?)
}

/// A recorded file name is usable only when it stays inside its folder.
fn safe_rel(rel: &str) -> Option<PathBuf> {
    let p = PathBuf::from(rel.replace('\\', "/"));
    p.components().all(|c| matches!(c, Component::Normal(_))).then_some(p).filter(|p| p.components().next().is_some())
}

fn sha_file(p: &Path) -> Result<String, String> {
    let mut h = Sha256::new();
    let mut f = std::fs::File::open(p).map_err(|e| e.to_string())?;
    std::io::copy(&mut f, &mut h).map_err(|e| e.to_string())?;
    Ok(format!("{:x}", h.finalize()))
}

/// Removes now-empty folders from `from` up to and including `top` (never above it).
fn prune(from: &Path, top: &Path) {
    let mut d = Some(from.to_path_buf());
    while let Some(dir) = d {
        if !dir.starts_with(top) || std::fs::remove_dir(&dir).is_err() {
            break;
        }
        if dir == top {
            break;
        }
        d = dir.parent().map(Path::to_path_buf);
    }
}

/// Moves the files Omnex placed from `src` to `dst`: copy each, check the copy's SHA-256 against the
/// original, and only when every file matches delete the originals. Any problem removes the copies and
/// leaves the originals where they were.
pub(crate) fn move_files(src: &Path, files: &[String], dst: &Path, progress: &dyn Fn(usize, usize)) -> Result<(), String> {
    if src == dst || dst.starts_with(src) {
        return Err("Pick a folder outside the current one.".into());
    }
    let rels: Vec<PathBuf> = files.iter().map(|f| safe_rel(f).ok_or_else(|| format!("Omnex won't move {f}: it isn't inside the folder."))).collect::<Result<_, _>>()?;
    if rels.is_empty() {
        return Err("Omnex has no list of files it placed here, so it won't move anything.".into());
    }
    for r in &rels {
        if !src.join(r).is_file() {
            return Err(format!("{} is missing from {}, so nothing was moved.", r.display(), src.display()));
        }
        if dst.join(r).exists() {
            return Err(format!("{} already has {}. Pick an empty folder.", dst.display(), r.display()));
        }
    }
    let mut made: Vec<PathBuf> = Vec::new();
    let undo = |made: &[PathBuf]| {
        for m in made {
            let _ = std::fs::remove_file(m);
            if let Some(p) = m.parent() {
                prune(p, dst);
            }
        }
    };
    for (k, r) in rels.iter().enumerate() {
        let (from, to) = (src.join(r), dst.join(r));
        let step = (|| -> Result<(), String> {
            std::fs::create_dir_all(to.parent().unwrap_or(dst)).map_err(|e| e.to_string())?;
            std::fs::copy(&from, &to).map_err(|e| e.to_string())?;
            if sha_file(&from)? != sha_file(&to)? {
                return Err(format!("The copy of {} doesn't match the original.", r.display()));
            }
            Ok(())
        })();
        if to.exists() {
            made.push(to.clone());
        }
        if let Err(e) = step {
            undo(&made);
            return Err(format!("{e} Nothing was moved."));
        }
        progress(k + 1, rels.len());
    }
    for r in &rels {
        let from = src.join(r);
        let _ = std::fs::remove_file(&from);
        if let Some(p) = from.parent() {
            prune(p, src);
        }
    }
    Ok(())
}

/// Deletes only the files Omnex placed (and folders left empty), never anything else in the folder.
pub(crate) fn remove_files(folder: &Path, files: &[String]) -> Result<usize, String> {
    let mut n = 0;
    for f in files {
        let Some(r) = safe_rel(f) else { continue };
        let p = folder.join(&r);
        if p.is_file() && std::fs::remove_file(&p).is_ok() {
            n += 1;
        }
        if let Some(d) = p.parent() {
            prune(d, folder);
        }
    }
    Ok(n)
}

/// The Installs dialog's install for a voice item (called from installs_install after the folder checks).
pub(crate) async fn install(app: &AppHandle, i: &'static Item, base: &Path, on_progress: &Channel<Progress>) -> AppResult<PathBuf> {
    if !applies(i, cfg!(windows)) {
        return Err(AppError::Invalid("This download is the Windows build. On a Mac, install it with Homebrew.".into()));
    }
    let dest = target(base, i);
    crate::dltrack::dest(&dest);
    let send = |p: Progress| {
        crate::dltrack::stage(&p.stage, &p.line);
        let _ = on_progress.send(p);
    };
    let files = install_with(
        i,
        &dest,
        |url, part, have| {
            let total = i.files.iter().find(|f| f.url == url).map(|f| f.size).unwrap_or(0);
            async move { fetch_to(url, part, have, total, &send).await }
        },
        &send,
    )
    .await
    .map_err(AppError::Invalid)?;
    let db = app.state::<Db>();
    remember(&db, i.id, Record { how: How::Download, folder: dest.display().to_string(), files: files.iter().map(|f| f.display().to_string()).collect(), at: chrono_now() })?;
    let _ = db.audit("installs.download", &format!("{} → {}", i.id, dest.display()));
    send(Progress { stage: "done".into(), pct: Some(100.0), line: "Installed and checked against the official SHA-256.".into() });
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::{Arc, Mutex as M};

    fn tmp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("omnex-voicegen-{name}-{}", crate::storage::new_id()));
        std::fs::create_dir_all(&p).unwrap();
        p
    }
    fn hex(b: &[u8]) -> &'static str {
        Box::leak(format!("{:x}", Sha256::digest(b)).into_boxed_str())
    }
    fn leak<T>(v: Vec<T>) -> &'static [T] {
        Box::leak(v.into_boxed_slice())
    }
    fn fake_item(place: Place, files: Vec<(&'static str, &[u8])>) -> Item {
        let files = leak(files.into_iter().map(|(n, b)| VFile { name: n, url: "https://huggingface.co/x/y/resolve/main/f", sha256: hex(b), size: b.len() as u64 }).collect());
        Item { id: "voice-test", folder: "t", sub: "", size_mb: 1, place, files, windows_only: false, marks: &["a.bin"], exact: false }
    }

    #[test]
    fn catalog_items_are_official_https_downloads_with_recorded_hashes() {
        let mut ids: Vec<&str> = ITEMS.iter().map(|i| i.id).chain(["orpheus-pretrained", "chatterbox", "voicelab", "python311"]).collect();
        ids.sort_unstable();
        let n = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), n, "ids are unique");
        for i in ITEMS {
            assert!(crate::voice_tts::bundle(i.id).is_none() && super::super::place::package(i.id).is_none(), "{} clashes", i.id);
            assert!(super::super::download_url(i.id).is_some_and(|u| u.starts_with("https://")), "{} has an official page", i.id);
            assert!(!i.files.is_empty() && !i.marks.is_empty() && i.size_mb > 0, "{}", i.id);
            for f in i.files {
                assert!(["https://github.com/ggml-org/", "https://github.com/rustdesk/rustdesk/releases/download/", "https://huggingface.co/"].iter().any(|o| f.url.starts_with(o)), "{}", f.url);
                assert!(f.url.ends_with(&format!("/{}", f.name)), "{} ends with its file name", f.url);
                assert_eq!(f.sha256.len(), 64, "{}", f.name);
                assert!(f.sha256.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()), "{}", f.name);
                assert!(f.size > 1_000_000, "{}", f.name);
                assert!(u64::from(i.size_mb) * 1_000_000 >= f.size, "{} room covers the download", i.id);
                assert!(!f.name.contains(['/', '\\']) && !f.name.contains(".."), "{}", f.name);
                let host = f.url.trim_start_matches("https://").split('/').next().unwrap();
                assert!(allowed_host(host), "{host}");
            }
        }
        assert_eq!(item("orpheus-ft").unwrap().files[0].size, 2_092_569_120);
        assert_eq!(item("snac-24khz").unwrap().files[1].sha256, "2fe38ebd51334779d1a77907cfaff93f774b432254a46a6c64b8edfc1d590f28");
        for extra in ["orpheus-pretrained", "chatterbox", "voicelab"] {
            assert!(item(extra).is_none(), "{extra} has no one-click download");
            assert!(super::super::download_url(extra).is_some_and(|u| u.starts_with("https://")), "{extra}");
        }
    }

    #[test]
    fn only_official_hosts_may_send_the_files() {
        for ok in ["huggingface.co", "cdn-lfs.huggingface.co", "cas-bridge.xethub.hf.co", "github.com", "release-assets.githubusercontent.com"] {
            assert!(allowed_host(ok), "{ok}");
        }
        for bad in ["evil.com", "huggingface.co.evil.com", "nothf.co", "github.com.example", "githubusercontent.co"] {
            assert!(!allowed_host(bad), "{bad}");
        }
    }

    #[test]
    fn files_go_under_their_own_folder_in_the_chosen_base() {
        let base = std::env::temp_dir().join("Tools");
        assert_eq!(target(&base, item("whisper-cpp").unwrap()), base.join("whisper.cpp").join("bin"));
        assert_eq!(target(&base.join("whisper.cpp"), item("whisper-base-en").unwrap()), base.join("whisper.cpp").join("models"), "no whisper.cpp\\whisper.cpp");
        assert_eq!(target(&base, item("orpheus-ft").unwrap()), base.join("orpheus"));
        assert!(!applies(item("llama-cpp").unwrap(), false), "Windows zip doesn't apply on a Mac");
        assert!(applies(item("orpheus-ft").unwrap(), false));
        assert_eq!(source_name(item("orpheus-ft").unwrap()), "Hugging Face");
        assert_eq!(source_name(item("llama-cpp").unwrap()), "GitHub");
    }

    /// The owner's layout on G: (tools\..., voicelab\dl\..., a chatterbox virtual environment).
    fn owner_layout() -> PathBuf {
        let root = tmp("layout");
        let w = |rel: &str, bytes: &[u8]| {
            let p = root.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, bytes).unwrap();
        };
        w("tools/whisper.cpp/bin/Release/whisper-cli.exe", b"x");
        w("tools/whisper.cpp/models/ggml-base.en.bin", b"model");
        w("tools/llama.cpp/bin/llama-server.exe", b"x");
        w("voicelab/dl/orpheus-gguf/orpheus-3b-0.1-ft-Q4_K_M.gguf", b"gguf");
        w("voicelab/dl/orpheus-pretrained-gguf/orpheus-3b-0.1-pretrained-Q4_0.gguf", b"g");
        w("voicelab/dl/orpheus-pretrained-gguf/orpheus-3b-0.1-pretrained-Q4_K_M.gguf", b"g");
        w("voicelab/chatterbox/.venv/pyvenv.cfg", b"version = 3.11");
        std::fs::create_dir_all(root.join("voicelab/chatterbox/.venv/Lib/site-packages/chatterbox_tts-0.1.7.dist-info")).unwrap();
        w("voicelab/start-orpheus-llama.cmd", b"@echo off");
        w("voicelab/start-chatterbox-server.cmd", b"@echo off");
        // A decoy: ONNX files with SNAC's names but another model's sizes.
        w("tools/other-onnx/decoder_model.onnx", b"not snac");
        w("tools/other-onnx/encoder_model.onnx", b"not snac");
        // Something deep inside node_modules is never looked at.
        w("voicelab/orpheus-server/node_modules/pkg/llama-server.exe", b"x");
        root
    }

    #[test]
    fn detection_finds_the_owner_layout() {
        let root = owner_layout();
        let lab = super::super::voicelab::find_lab(&[root.join("missing"), root.join("voicelab")]).expect("voice lab found");
        assert_eq!(lab, root.join("voicelab"));
        let roots = roots(None, None, Some(&lab));
        assert_eq!(roots, vec![root.join("voicelab"), root.join("tools")]);
        let found = scan(&roots);
        let st = |id: &str| item_status(item(id).unwrap(), &found, true);
        let w = st("whisper-cpp");
        assert_eq!(w.installed, Some(true));
        assert!(w.path.unwrap().ends_with("whisper-cli.exe"));
        let m = st("whisper-base-en");
        assert_eq!(m.installed, Some(true));
        assert!(m.detail.unwrap().contains("differs"), "a tiny fake isn't the official size");
        let l = st("llama-cpp");
        assert!(l.path.unwrap().contains("llama.cpp"), "node_modules is skipped");
        assert_eq!(st("orpheus-ft").installed, Some(true));
        assert_eq!(st("snac-24khz").installed, Some(false), "generic ONNX names need the official sizes");
        let p = pretrained_status(&found);
        assert_eq!(p.installed, Some(true));
        assert!(p.path.unwrap().contains("Q4_K_M"), "the copy the voice-copy server uses comes first");
        let c = chatterbox_status(&found);
        assert_eq!(c.version.as_deref(), Some("0.1.7"));
        assert!(c.path.unwrap().ends_with(".venv"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn detection_on_an_empty_folder_finds_nothing_and_macs_skip_windows_builds() {
        let root = tmp("empty");
        let found = scan(std::slice::from_ref(&root));
        for i in ITEMS {
            assert_eq!(item_status(i, &found, true).installed, Some(false), "{}", i.id);
        }
        assert_eq!(pretrained_status(&found).installed, Some(false));
        assert_eq!(chatterbox_status(&found).installed, Some(false));
        let mac = item_status(item("whisper-cpp").unwrap(), &found, false);
        assert!(!mac.applies && mac.installed.is_none());
        assert!(super::super::voicelab::find_lab(std::slice::from_ref(&root)).is_none());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn roots_skip_blanks_and_duplicates_and_never_a_whole_drive() {
        let top = PathBuf::from(if cfg!(windows) { r"G:\" } else { "/" });
        let work = top.join("OmnexWork");
        let r = roots(Some(work.join("tools").display().to_string()), Some("  ".into()), Some(&work.join("voicelab")));
        assert_eq!(r, vec![work.join("tools"), work.join("voicelab")], "tools next to the lab is the same folder");
        assert!(roots(Some(top.display().to_string()), None, None).is_empty(), "a whole drive is never searched");
    }

    #[test]
    fn the_natural_voice_is_found_in_the_tools_folder() {
        let root = tmp("natural");
        let exe = if cfg!(windows) { "sherpa-onnx-offline-tts.exe" } else { "sherpa-onnx-offline-tts" };
        let bin = root.join("tools/sherpa-onnx/sherpa-onnx-v2.0.4-win-x64-shared-MT-Release/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join(exe), "x").unwrap();
        let k = root.join("tools/voices/kokoro-multi-lang-v1_0");
        std::fs::create_dir_all(&k).unwrap();
        for f in ["model.onnx", "voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-gb-en.txt"] {
            std::fs::write(k.join(f), "x").unwrap();
        }
        let got = natural_in(&roots(None, None, Some(&root.join("voicelab"))));
        assert!(got[0].1.as_deref().is_some_and(|p| p.ends_with(exe)), "{got:?}");
        assert!(got[1].1.is_some(), "Kokoro found: {got:?}");
        assert!(got[2].1.is_none(), "the int8 voices aren't there");
        let _ = std::fs::remove_dir_all(&root);
    }

    fn run<T>(f: impl Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread().build().unwrap().block_on(f)
    }

    /// A fake fetcher that appends `bytes[have..upto]` and records each request.
    fn fetcher(bytes: Vec<u8>, upto: Option<usize>, calls: Arc<M<Vec<u64>>>) -> impl FnMut(&'static str, PathBuf, u64) -> std::future::Ready<Result<(), String>> {
        move |_url, part, have| {
            calls.lock().unwrap().push(have);
            let end = upto.unwrap_or(bytes.len()).min(bytes.len());
            let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&part).unwrap();
            f.write_all(&bytes[have as usize..end]).unwrap();
            std::future::ready(Ok(()))
        }
    }

    #[test]
    fn a_verified_file_is_placed_and_a_bad_hash_is_refused_and_deleted() {
        let dir = tmp("place");
        let good = b"official model bytes".to_vec();
        let it = fake_item(Place::File, vec![("a.bin", b"official model bytes")]);
        let calls = Arc::new(M::new(vec![]));
        let r = run(install_with(&it, &dir, fetcher(good.clone(), None, calls.clone()), &|_| {}));
        assert_eq!(r.unwrap(), vec![PathBuf::from("a.bin")], "the placed file is listed for move and uninstall");
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), good);
        assert!(!dir.join("a.bin.part").exists());
        // Same size, different bytes: refused, deleted, never placed.
        let other = tmp("place-bad");
        let r = run(install_with(&it, &other, fetcher(b"OFFICIAL MODEL BYTES".to_vec(), None, Arc::default()), &|_| {}));
        assert!(r.unwrap_err().contains("SHA-256"));
        assert!(!other.join("a.bin").exists() && !other.join("a.bin.part").exists());
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&other);
    }

    #[test]
    fn a_partial_download_is_kept_then_resumed_from_where_it_stopped() {
        let dir = tmp("resume");
        let bytes = b"0123456789abcdefghij".to_vec();
        let it = fake_item(Place::File, vec![("a.bin", b"0123456789abcdefghij")]);
        let calls = Arc::new(M::new(vec![]));
        let r = run(install_with(&it, &dir, fetcher(bytes.clone(), Some(8), calls.clone()), &|_| {}));
        assert!(r.unwrap_err().contains("resume"), "stopped early: asks to resume");
        assert_eq!(std::fs::metadata(dir.join("a.bin.part")).unwrap().len(), 8, "the partial file is kept");
        let r = run(install_with(&it, &dir, fetcher(bytes.clone(), None, calls.clone()), &|_| {}));
        assert!(r.is_ok(), "{r:?}");
        assert_eq!(*calls.lock().unwrap(), vec![0, 8], "the second try starts at byte 8");
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), bytes);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_oversized_partial_file_is_deleted_and_fetched_again() {
        let dir = tmp("oversize");
        let bytes = b"exact".to_vec();
        let it = fake_item(Place::File, vec![("a.bin", b"exact")]);
        std::fs::write(dir.join("a.bin.part"), b"far too many bytes").unwrap();
        let calls = Arc::new(M::new(vec![]));
        assert!(run(install_with(&it, &dir, fetcher(bytes, None, calls.clone()), &|_| {})).is_ok());
        assert_eq!(*calls.lock().unwrap(), vec![0], "started over from zero");
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn make_zip(path: &Path, entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        for (n, b) in entries {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b).unwrap();
        }
        z.finish().unwrap();
        std::fs::read(path).unwrap()
    }

    #[test]
    fn archives_unpack_inside_the_folder_and_unsafe_names_are_refused() {
        let work = tmp("zip");
        let good = make_zip(&work.join("good.zip"), &[("Release/whisper-cli.exe", b"exe"), ("Release/whisper.dll", b"dll")]);
        let it = fake_item(Place::Unzip, vec![("w.zip", Box::leak(good.clone().into_boxed_slice()))]);
        let dest = work.join("whisper.cpp").join("bin");
        let r = run(install_with(&it, &dest, fetcher(good, None, Arc::default()), &|_| {}));
        assert_eq!(r.unwrap().len(), 2, "both unpacked files are listed");
        assert_eq!(std::fs::read(dest.join("Release").join("whisper-cli.exe")).unwrap(), b"exe");
        assert!(!dest.join("w.zip.part").exists(), "the archive is removed");
        for evil in ["../escape.txt", "Release/../../escape.txt", "/abs.txt", "C:/Windows/evil.dll", "..\\win.txt"] {
            let bad = make_zip(&work.join("bad.zip"), &[("Release/ok.txt", b"ok"), (evil, b"pwned")]);
            let it = fake_item(Place::Unzip, vec![("b.zip", Box::leak(bad.clone().into_boxed_slice()))]);
            let dest = work.join(format!("bad-{}", crate::storage::new_id()));
            let err = run(install_with(&it, &dest, fetcher(bad, None, Arc::default()), &|_| {})).unwrap_err();
            assert!(err.contains("unsafe"), "{evil}: {err}");
            assert!(!dest.join("Release").join("ok.txt").exists(), "{evil}: nothing is unpacked");
            assert!(!work.join("escape.txt").exists() && !work.join("win.txt").exists());
        }
        let _ = std::fs::remove_dir_all(&work);
    }

    #[test]
    fn a_zip_that_unpacks_far_bigger_than_expected_is_refused() {
        let work = tmp("bomb");
        make_zip(&work.join("big.zip"), &[("a", &[0u8; 5000]), ("b", &[0u8; 5000])]);
        let err = unzip_safe(&work.join("big.zip"), &work.join("out"), 6000).unwrap_err();
        assert!(err.contains("far more"), "{err}");
        assert!(!work.join("out").join("a").exists());
        let _ = std::fs::remove_dir_all(&work);
    }

    #[test]
    fn every_file_of_a_two_file_item_is_checked() {
        let dir = tmp("two");
        let it = fake_item(Place::File, vec![("decoder.onnx", b"dec"), ("encoder.onnx", b"enc")]);
        let calls: Arc<M<Vec<&'static str>>> = Arc::default();
        let c2 = calls.clone();
        let fetch = move |url: &'static str, part: PathBuf, _have: u64| {
            c2.lock().unwrap().push(url);
            let name = part.file_name().unwrap().to_string_lossy().into_owned();
            std::fs::write(&part, if name.starts_with("decoder") { b"dec" } else { b"ENC" }).unwrap();
            std::future::ready(Ok(()))
        };
        let err = run(install_with(&it, &dir, fetch, &|_| {})).unwrap_err();
        assert!(err.contains("encoder.onnx"), "{err}");
        assert!(dir.join("decoder.onnx").exists(), "the good first file stays placed");
        assert!(!dir.join("encoder.onnx").exists());
        assert_eq!(calls.lock().unwrap().len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn placed(root: &Path) -> Vec<String> {
        let w = |rel: &str, b: &[u8]| {
            let p = root.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, b).unwrap();
        };
        w("Release/whisper-cli.exe", b"exe bytes");
        w("Release/whisper.dll", b"dll bytes");
        w("notes-the-owner-wrote.txt", b"keep me");
        vec!["Release/whisper-cli.exe".into(), "Release/whisper.dll".into()]
    }

    #[test]
    fn moving_copies_checks_then_removes_only_what_omnex_placed() {
        let work = tmp("move");
        let (src, dst) = (work.join("old").join("bin"), work.join("new").join("bin"));
        let files = placed(&src);
        let steps = M::new(vec![]);
        move_files(&src, &files, &dst, &|k, n| steps.lock().unwrap().push((k, n))).unwrap();
        assert_eq!(std::fs::read(dst.join("Release").join("whisper-cli.exe")).unwrap(), b"exe bytes");
        assert!(!src.join("Release").exists(), "the old copies and their empty folder are gone");
        assert!(src.join("notes-the-owner-wrote.txt").exists(), "files Omnex didn't place stay");
        assert_eq!(*steps.lock().unwrap(), vec![(1, 2), (2, 2)]);
        let _ = std::fs::remove_dir_all(&work);
    }

    #[test]
    fn a_move_that_cannot_finish_leaves_everything_where_it_was() {
        let work = tmp("move-fail");
        let (src, dst) = (work.join("old"), work.join("new"));
        let mut files = placed(&src);
        // Into a folder that already has one of the files: refused before copying anything.
        std::fs::create_dir_all(dst.join("Release")).unwrap();
        std::fs::write(dst.join("Release").join("whisper.dll"), b"someone else's").unwrap();
        assert!(move_files(&src, &files, &dst, &|_, _| {}).unwrap_err().contains("empty folder"));
        assert!(!dst.join("Release").join("whisper-cli.exe").exists());
        assert!(src.join("Release").join("whisper-cli.exe").exists());
        // A file missing from the list's folder: refused, nothing copied.
        let other = work.join("other");
        files.push("Release/gone.dll".into());
        assert!(move_files(&src, &files, &other, &|_, _| {}).unwrap_err().contains("missing"));
        assert!(!other.exists());
        // Names that leave the folder are refused, and so is moving into itself.
        for bad in ["../x", "/abs", "C:/Windows/x"] {
            assert!(move_files(&src, &[bad.to_string()], &other, &|_, _| {}).is_err(), "{bad}");
        }
        assert!(move_files(&src, &files[..1], &src.join("inner"), &|_, _| {}).is_err());
        assert!(move_files(&src, &[], &other, &|_, _| {}).unwrap_err().contains("no list"));
        let _ = std::fs::remove_dir_all(&work);
    }

    #[test]
    fn uninstalling_removes_only_the_listed_files() {
        let work = tmp("remove");
        let files = placed(&work);
        let mut list = files.clone();
        list.push("../outside.txt".into());
        std::fs::write(work.parent().unwrap().join("outside.txt"), b"x").ok();
        assert_eq!(remove_files(&work, &list).unwrap(), 2);
        assert!(!work.join("Release").exists());
        assert!(work.join("notes-the-owner-wrote.txt").exists());
        let _ = std::fs::remove_file(work.parent().unwrap().join("outside.txt"));
        let _ = std::fs::remove_dir_all(&work);
    }

    #[test]
    fn install_records_round_trip_and_bad_text_is_empty() {
        let mut m = HashMap::new();
        m.insert("orpheus-ft".to_string(), Record { how: How::Download, folder: r"G:\Tools\orpheus".into(), files: vec!["orpheus-3b-0.1-ft-Q4_K_M.gguf".into()], at: 1 });
        m.insert("uv".to_string(), Record { how: How::Winget, folder: r"G:\Tools\uv".into(), files: vec![], at: 2 });
        let text = serde_json::to_string(&m).unwrap();
        assert!(text.contains("\"how\":\"winget\""), "{text}");
        assert_eq!(parse_mine(Some(&text)), m);
        assert!(parse_mine(Some("not json")).is_empty());
        assert!(parse_mine(None).is_empty());
    }

    #[test]
    fn python_versions_come_from_pyvenv_cfg() {
        let cfg = "home = G:\\OmnexWork\\uv-python\\cpython-3.11-windows-x86_64-none\nimplementation = CPython\nversion_info = 3.11\n";
        let (home, v) = parse_pyvenv(cfg).unwrap();
        assert!(home.display().to_string().ends_with("cpython-3.11-windows-x86_64-none"));
        assert_eq!(v, "3.11");
        assert!(parse_pyvenv("implementation = CPython").is_none());
        let dir = tmp("py");
        let found = Found { pythons: vec![(dir.clone(), "3.11.9".into()), (PathBuf::from("missing"), "3.11".into())], ..Default::default() };
        let s = python311_from_venvs(&found);
        assert_eq!((s.installed, s.version.as_deref()), (Some(true), Some("3.11.9")));
        assert_eq!(python311_from_venvs(&Found { pythons: vec![(dir.clone(), "3.12".into())], ..Default::default() }).installed, Some(false));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// What this computer has (read-only): run by hand with --ignored --nocapture.
    #[test]
    #[ignore = "prints what this machine has; run by hand"]
    fn print_this_machine() {
        let lab = super::super::voicelab::lab_dir();
        let roots = roots(None, None, lab.as_deref());
        let found = scan(&roots);
        println!("lab={lab:?} roots={roots:?}");
        for s in ITEMS.iter().map(|i| item_status(i, &found, cfg!(windows))).chain([pretrained_status(&found), chatterbox_status(&found), python311_from_venvs(&found)]) {
            println!("{:<20} installed={:?} version={:?} path={:?} detail={:?}", s.id, s.installed, s.version, s.path, s.detail);
        }
        println!("{:?}", natural_in(&roots));
    }

    #[test]
    fn chatterbox_versions_come_from_the_package_folder() {
        assert_eq!(chatterbox_version("chatterbox_tts-0.1.7.dist-info").as_deref(), Some("0.1.7"));
        assert_eq!(chatterbox_version("chatterbox_tts-x.dist-info"), None);
        assert_eq!(chatterbox_version("torch-2.6.0+cpu.dist-info"), None);
    }
}
