//! Argus JARVIS brain, part 1, Task 4: knowledge from the owner's own stuff and the offline Wikipedia, on this PC.
//! - `argus_know_search`: reads the folders the owner picked (default Documents and the coding folder): readme and
//!   text/markdown files, newest version only (a file is read again only when it changed, the incremental index),
//!   and returns the passages that best match the question by plain word scoring. The app re-ranks them by meaning
//!   (nomic-embed) and adds Omnex's own notes, chats and documents (search_everything).
//! - `argus_wiki`: articles for a topic from one .zim archive (default the offline Wikipedia), read with Omnex's own
//!   ZIM reader (zim.rs); with no archive given, every archive in the Library folder.
//!
//! Nothing leaves the PC. Hidden folders, build folders and big files are skipped; links are never followed.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

const MAX_FILES: usize = 2500;
const MAX_BYTES: u64 = 256 * 1024;
const MAX_DEPTH: usize = 5;
const PASSAGE: usize = 900;
const SKIP_DIRS: [&str; 10] = ["node_modules", "target", "dist", "build", "vendor", "__pycache__", "venv", "bin", "obj", "out"];
const EXTS: [&str; 5] = ["md", "txt", "markdown", "rst", "org"];

fn bad(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Found {
    pub title: String,
    pub path: String,
    pub text: String,
    pub score: f64,
}

/// One file's passages, kept while its modified time stays the same.
#[derive(Clone)]
struct Cached {
    modified: u64,
    passages: Vec<String>,
}
static CACHE: LazyLock<Mutex<HashMap<PathBuf, Cached>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Text files worth reading under `root` (readme files first), up to the limits.
pub fn files_in(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || ft.is_symlink() {
                continue;
            }
            let p = e.path();
            if ft.is_dir() {
                if depth < MAX_DEPTH && !SKIP_DIRS.contains(&name.to_lowercase().as_str()) {
                    stack.push((p, depth + 1));
                }
            } else if ft.is_file() {
                let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
                let readme = name.to_lowercase().starts_with("readme");
                if (readme || EXTS.contains(&ext.as_str())) && e.metadata().map(|m| m.len() <= MAX_BYTES).unwrap_or(false) {
                    out.push(p);
                }
            }
            if out.len() >= MAX_FILES {
                return out;
            }
        }
    }
    out
}

/// A file's text cut into passages of about PASSAGE characters (paragraphs kept together).
pub fn passages_of(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for para in text.split("\n\n").map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|p| !p.is_empty()) {
        if !cur.is_empty() && cur.len() + para.len() > PASSAGE {
            out.push(std::mem::take(&mut cur));
        }
        if !cur.is_empty() {
            cur.push(' ');
        }
        cur.push_str(&para.chars().take(PASSAGE * 2).collect::<String>());
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// How well a passage matches the question's words (title words count double).
pub fn score(words: &[String], title: &str, text: &str) -> f64 {
    let t = text.to_lowercase();
    let ti = title.to_lowercase();
    let mut s = 0.0;
    let mut hit = HashSet::new();
    for w in words {
        let n = t.matches(w.as_str()).count();
        if n > 0 {
            hit.insert(w);
            s += 1.0 + (n as f64).ln();
        }
        if ti.contains(w.as_str()) {
            hit.insert(w);
            s += 2.0;
        }
    }
    // Most of the question's words in one passage beat one word many times.
    s * (hit.len() as f64 / words.len().max(1) as f64)
}

fn modified(p: &Path) -> u64 {
    std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// The best passages for `query` in `roots`, best first.
pub fn search_folders(roots: &[PathBuf], query: &str, k: usize) -> Vec<Found> {
    let words = crate::zim::keywords(query);
    if words.is_empty() {
        return vec![];
    }
    let mut out: Vec<Found> = Vec::new();
    for root in roots {
        for f in files_in(root) {
            let m = modified(&f);
            let cached = CACHE.lock().ok().and_then(|c| c.get(&f).filter(|x| x.modified == m).cloned());
            let c = match cached {
                Some(c) => c,
                None => {
                    let Ok(text) = std::fs::read_to_string(&f) else { continue };
                    let c = Cached { modified: m, passages: passages_of(&text) };
                    if let Ok(mut map) = CACHE.lock() {
                        map.insert(f.clone(), c.clone());
                    }
                    c
                }
            };
            let title = f.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let parent = f.parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let named = format!("{parent} {title}");
            for p in &c.passages {
                let s = score(&words, &named, p);
                if s > 0.0 {
                    out.push(Found { title: format!("{parent}/{title}"), path: f.to_string_lossy().to_string(), text: p.clone(), score: s });
                }
            }
        }
    }
    out.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    out.truncate(k);
    out
}

/// The folders to read: "Documents" means the owner's Documents folder; missing folders are skipped.
fn roots(app: &AppHandle, folders: &[String]) -> Vec<PathBuf> {
    folders
        .iter()
        .take(12)
        .filter_map(|f| {
            let p = if f.eq_ignore_ascii_case("documents") { app.path().document_dir().ok()? } else { PathBuf::from(f) };
            (p.is_absolute() && p.is_dir()).then_some(p)
        })
        .collect()
}

#[tauri::command]
pub async fn argus_know_search(app: AppHandle, folders: Vec<String>, query: String, k: Option<usize>) -> AppResult<Vec<Found>> {
    let q: String = query.chars().take(400).collect();
    let r = roots(&app, &folders);
    tauri::async_runtime::spawn_blocking(move || search_folders(&r, &q, k.unwrap_or(8).clamp(1, 20))).await.map_err(|e| bad(&e.to_string()))
}

/// Articles for a topic in one archive, best first.
pub fn wiki_in(file: &Path, topic: &str, k: usize) -> AppResult<Vec<Found>> {
    let mut a = crate::zim::Archive::open(file).map_err(|_| bad("Omnex couldn't open that archive."))?;
    let hits = crate::zim::search(&mut a, topic).map_err(|_| bad("Omnex couldn't read that archive."))?;
    Ok(hits.into_iter().take(k).map(|h| Found { title: h.title, path: h.path, text: h.text.chars().take(1500).collect(), score: h.score }).collect())
}

#[tauri::command]
pub async fn argus_wiki(app: AppHandle, path: Option<String>, topic: String) -> AppResult<Vec<Found>> {
    let t: String = topic.chars().take(300).collect();
    let file = path.map(PathBuf::from).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("zim")) && p.is_file());
    match file {
        Some(f) => tauri::async_runtime::spawn_blocking(move || wiki_in(&f, &t, 3)).await.map_err(|e| bad(&e.to_string()))?,
        None => Ok(crate::library::search_for(&app, &t).await.into_iter().map(|p| Found { title: p.title, path: format!("{}#{}", p.file, p.path), text: p.text, score: p.score }).collect()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-know-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn reads_text_files_and_skips_build_and_hidden_folders() {
        let d = tmp();
        std::fs::create_dir_all(d.join("game/node_modules")).unwrap();
        std::fs::create_dir_all(d.join(".git")).unwrap();
        std::fs::write(d.join("game/README.md"), "# RovePlay\n\nThe save system writes one JSON file per slot.\n\nControls use WASD.").unwrap();
        std::fs::write(d.join("game/node_modules/x.md"), "save system save system").unwrap();
        std::fs::write(d.join(".git/notes.txt"), "save system").unwrap();
        std::fs::write(d.join("game/art.png"), "save system").unwrap();
        std::fs::write(d.join("todo.txt"), "Buy milk.\n\nFix the save system bug in RovePlay.").unwrap();
        let files = files_in(&d);
        assert_eq!(files.len(), 2, "{files:?}");
        let r = search_folders(std::slice::from_ref(&d), "how does the RovePlay save system work", 5);
        assert!(!r.is_empty());
        assert!(r[0].text.contains("save system"));
        assert!(r.iter().all(|f| !f.path.contains("node_modules")));
        // Changed on disk: read again (the cache follows the modified time).
        std::thread::sleep(std::time::Duration::from_millis(1100));
        std::fs::write(d.join("todo.txt"), "Nothing about it now.").unwrap();
        let r2 = search_folders(std::slice::from_ref(&d), "bug in roveplay", 5);
        assert!(r2.iter().all(|f| !f.text.contains("Fix the save system bug")));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn passages_and_scores() {
        let p = passages_of(&format!("{}\n\n{}", "a ".repeat(500), "b ".repeat(500)));
        assert_eq!(p.len(), 2);
        let w = vec!["save".to_string(), "system".to_string()];
        assert!(score(&w, "readme", "the save system") > score(&w, "readme", "save save save"));
        assert_eq!(score(&w, "x", "nothing here"), 0.0);
    }

    #[test]
    fn wiki_from_a_zim_file() {
        use crate::zim::fixture::*;
        let bytes = build(vec![meta("Title", "Tiny"), article(b'C', "Eiffel_Tower", "Eiffel Tower", "<p>The Eiffel Tower is in Paris. It is 330 metres tall.</p>")], 1, 1);
        let d = tmp();
        let f = d.join("w.zim");
        std::fs::write(&f, bytes).unwrap();
        let r = wiki_in(&f, "how tall is the Eiffel Tower", 3).unwrap();
        assert_eq!(r[0].title, "Eiffel Tower");
        assert!(r[0].text.contains("330 metres"));
        assert!(wiki_in(&d.join("missing.zim"), "x", 3).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
