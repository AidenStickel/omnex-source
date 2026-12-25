//! Voice Studio projects on disk: <root>/<project>/project.json plus takes/<line>/… audio files.
//! The default root is G:\OmnexWork\voice-projects (the owner keeps work on G:), else Omnex's data folder.
//! The project file's shape belongs to the page (src/pages/VoiceStudio*.tsx); this side checks ids, keeps a
//! backup of the last version, moves deleted projects to a .trash folder and indexes generated lines.

use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

const MAX_PROJECT: usize = 20 * 1024 * 1024;
pub const TRASH: &str = ".trash";

pub fn valid_slug(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty() && b.len() <= 48 && b[0].is_ascii_alphanumeric() && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// "My Kingdom Game!" → "my-kingdom-game" (unique against `existing`).
pub fn slugify(name: &str, existing: &[String]) -> String {
    let mut s = String::new();
    for c in name.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.ends_with('-') && !s.is_empty() {
            s.push('-');
        }
        if s.len() >= 40 {
            break;
        }
    }
    let base = s.trim_matches('-').to_string();
    let base = if base.is_empty() { "project".to_string() } else { base };
    if !existing.contains(&base) {
        return base;
    }
    (2..10_000).map(|i| format!("{base}-{i}")).find(|c| !existing.contains(c)).unwrap_or(base)
}

pub fn project_dir(root: &Path, slug: &str) -> Result<PathBuf, String> {
    if !valid_slug(slug) {
        return Err("That project name can't be used as a folder.".into());
    }
    Ok(root.join(slug))
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub id: String,
    pub name: String,
    pub updated_at: i64,
    pub lines: usize,
    pub takes: usize,
}

pub fn list(root: &Path) -> Vec<Summary> {
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    let mut out: Vec<Summary> = rd
        .flatten()
        .filter_map(|e| {
            let slug = e.file_name().to_string_lossy().into_owned();
            if !valid_slug(&slug) {
                return None;
            }
            let v: Value = serde_json::from_slice(&std::fs::read(e.path().join("project.json")).ok()?).ok()?;
            let lines = v.get("lines").and_then(Value::as_array).map(Vec::len).unwrap_or(0);
            let takes = v.get("lines").and_then(Value::as_array).map(|l| l.iter().map(|x| x.get("takes").and_then(Value::as_array).map(Vec::len).unwrap_or(0)).sum()).unwrap_or(0);
            Some(Summary { id: slug.clone(), name: v.get("name").and_then(Value::as_str).unwrap_or(&slug).to_string(), updated_at: v.get("updatedAt").and_then(Value::as_i64).unwrap_or(0), lines, takes })
        })
        .collect();
    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.name.cmp(&b.name)));
    out
}

pub fn load(root: &Path, slug: &str) -> Result<Value, String> {
    let p = project_dir(root, slug)?.join("project.json");
    let b = std::fs::read(&p).map_err(|_| "That project wasn't found.".to_string())?;
    serde_json::from_slice(&b).map_err(|e| format!("The project file can't be read: {e}"))
}

/// Saves atomically and keeps the previous version as project.json.bak.
pub fn save(root: &Path, v: &Value) -> Result<(), String> {
    let slug = v.get("id").and_then(Value::as_str).ok_or("The project has no id.")?;
    let dir = project_dir(root, slug)?;
    let body = serde_json::to_vec_pretty(v).map_err(|e| e.to_string())?;
    if body.len() > MAX_PROJECT {
        return Err("The project is too big to save (over 20 MB). Split the script into more projects.".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("project.json");
    if file.exists() {
        let _ = std::fs::copy(&file, dir.join("project.json.bak"));
    }
    let tmp = dir.join("project.json.part");
    std::fs::write(&tmp, body).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &file).map_err(|e| e.to_string())
}

/// Deleting moves the folder to <root>/.trash/<slug>-<time> (it can be moved back).
pub fn trash(root: &Path, slug: &str, now: i64) -> Result<PathBuf, String> {
    let dir = project_dir(root, slug)?;
    if !dir.is_dir() {
        return Err("That project wasn't found.".into());
    }
    let to = root.join(TRASH).join(format!("{slug}-{now}"));
    std::fs::create_dir_all(root.join(TRASH)).map_err(|e| e.to_string())?;
    std::fs::rename(&dir, &to).map_err(|e| e.to_string())?;
    Ok(to)
}

/// A file named by the page (relative to the project, or absolute) that must be inside `root`.
pub fn inside(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let full = if path.is_absolute() { path.to_path_buf() } else { root.join(path) };
    if full.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("That file is outside Voice Studio's folder.".into());
    }
    let real_root = root.canonicalize().map_err(|e| e.to_string())?;
    let real = full.canonicalize().map_err(|_| "That audio file is missing.".to_string())?;
    if !real.starts_with(&real_root) {
        return Err("That file is outside Voice Studio's folder.".into());
    }
    Ok(real)
}

/// takes/<line>/<line>-t<n>-<time>.wav, relative to the project folder.
pub fn take_rel(line_id: &str, n: u32, now: i64, ext: &str) -> Result<String, String> {
    if line_id.is_empty() || line_id.len() > 40 || !line_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Bad line id.".into());
    }
    Ok(format!("takes/{line_id}/{line_id}-t{n}-{now}.{ext}"))
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibLine {
    pub project: String,
    pub project_name: String,
    pub line_id: String,
    pub character: String,
    pub text: String,
    /// Absolute path of the chosen take (or the newest one).
    pub file: String,
    pub seconds: f64,
    pub voice: String,
}

/// Every generated line in every project (the chosen take, else the newest), filtered by words in `query`.
pub fn library(root: &Path, query: &str, limit: usize) -> Vec<LibLine> {
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(str::to_string).collect();
    let mut out = Vec::new();
    for s in list(root) {
        let Ok(v) = load(root, &s.id) else { continue };
        for l in v.get("lines").and_then(Value::as_array).into_iter().flatten() {
            let takes = l.get("takes").and_then(Value::as_array).cloned().unwrap_or_default();
            let chosen = l.get("chosen").and_then(Value::as_str);
            let take = chosen.and_then(|c| takes.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(c))).or(takes.last());
            let Some(t) = take else { continue };
            let Some(file) = t.get("file").and_then(Value::as_str) else { continue };
            let str_of = |o: &Value, k: &str| o.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            let item = LibLine {
                project: s.id.clone(),
                project_name: s.name.clone(),
                line_id: str_of(l, "id"),
                character: str_of(l, "character"),
                text: str_of(l, "text"),
                file: root.join(&s.id).join(file).display().to_string(),
                seconds: t.get("seconds").and_then(Value::as_f64).unwrap_or(0.0),
                voice: str_of(t, "voice"),
            };
            let hay = format!("{} {} {} {}", item.text, item.character, item.project_name, item.voice).to_lowercase();
            if words.iter().all(|w| hay.contains(w)) {
                out.push(item);
                if out.len() >= limit {
                    return out;
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vs-proj-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn slugs_are_safe_folder_names() {
        assert_eq!(slugify("My Kingdom Game!", &[]), "my-kingdom-game");
        assert_eq!(slugify("x", &["x".into()]), "x-2");
        assert_eq!(slugify("../..", &[]), "project");
        assert!(valid_slug("kingdom-2"));
        for bad in ["", "..", "a/b", "A", "-x", "a b", &"x".repeat(49)] {
            assert!(!valid_slug(bad), "{bad}");
        }
        assert!(project_dir(Path::new("/r"), "../x").is_err());
    }

    #[test]
    fn save_load_list_backup_and_trash() {
        let r = tmp("save");
        let p = json!({"id": "demo", "name": "Demo", "updatedAt": 5, "lines": [{"id": "l1", "character": "Guard", "text": "Halt!", "chosen": "t2", "takes": [{"id": "t1", "file": "takes/l1/a.wav", "seconds": 1.0, "voice": "char:atlas"}, {"id": "t2", "file": "takes/l1/b.wav", "seconds": 0.9, "voice": "char:atlas"}]}, {"id": "l2", "character": "Hero", "text": "Who, me?", "takes": []}]});
        save(&r, &p).unwrap();
        save(&r, &p).unwrap();
        assert!(r.join("demo").join("project.json.bak").exists());
        assert_eq!(load(&r, "demo").unwrap()["name"], "Demo");
        let l = list(&r);
        assert_eq!(l, vec![Summary { id: "demo".into(), name: "Demo".into(), updated_at: 5, lines: 2, takes: 2 }]);
        // The lines library finds the chosen take and searches words.
        let lib = library(&r, "halt guard", 10);
        assert_eq!(lib.len(), 1);
        assert!(lib[0].file.ends_with("b.wav"));
        assert!(library(&r, "dragon", 10).is_empty());
        assert!(save(&r, &json!({"id": "../evil"})).is_err());
        let to = trash(&r, "demo", 99).unwrap();
        assert!(to.ends_with("demo-99") && to.join("project.json").exists());
        assert!(list(&r).is_empty(), ".trash isn't a project");
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn files_must_be_inside_the_studio_folder() {
        let r = tmp("inside");
        std::fs::create_dir_all(r.join("p").join("takes")).unwrap();
        std::fs::write(r.join("p").join("takes").join("a.wav"), b"x").unwrap();
        assert!(inside(&r, Path::new("p/takes/a.wav")).is_ok());
        assert!(inside(&r, Path::new("p/../../x.wav")).is_err());
        let outside = std::env::temp_dir().join(format!("omnex-vs-outside-{}.wav", std::process::id()));
        std::fs::write(&outside, b"x").unwrap();
        assert!(inside(&r, &outside).is_err());
        let _ = std::fs::remove_file(&outside);
        assert_eq!(take_rel("l1", 2, 7, "wav").unwrap(), "takes/l1/l1-t2-7.wav");
        assert!(take_rel("../l1", 2, 7, "wav").is_err());
        let _ = std::fs::remove_dir_all(&r);
    }
}
