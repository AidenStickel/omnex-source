//! Camera files: the folder, safe names, writing and the listing. Plain rules with their tests; mod.rs wires
//! them to commands. Only Omnex camera file types are written or listed, and never outside the folder.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::AppResult;

use super::err;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CamFile {
    pub name: String,
    pub path: String,
    pub kind: &'static str,
    pub bytes: u64,
    pub modified: i64,
}

/// "clip", "photo", "scan" or "captions" from the extension; None for other files.
pub fn kind_of(name: &str) -> Option<&'static str> {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase())?;
    match ext.as_str() {
        "webm" | "mp4" | "mkv" => Some("clip"),
        "png" | "jpg" | "jpeg" | "webp" => Some("photo"),
        "pdf" => Some("scan"),
        "srt" => Some("captions"),
        _ => None,
    }
}

/// A plain file name of a camera kind: no folders, no characters Windows refuses, not hidden, not too long.
pub fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().count() <= 180
        && !name.starts_with('.')
        && !name.chars().any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
        && kind_of(name).is_some()
}

/// The picked folder, else `<Videos>\Omnex`, else `<app data>\camera`.
pub fn folder_or_default(picked: Option<&str>, videos: Option<&Path>, data: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = picked.map(str::trim).filter(|p| !p.is_empty()) {
        return Some(PathBuf::from(p));
    }
    videos.map(|v| v.join("Omnex")).or_else(|| data.map(|d| d.join("camera")))
}

/// Decodes the `x-name` header (encodeURIComponent on the window's side).
pub fn url_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let hex = |c: u8| (c as char).to_digit(16);
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Writes (or appends to) a camera file inside `dir`, creating the folder. Returns the full path.
pub fn write(dir: &Path, name: &str, bytes: &[u8], append: bool) -> AppResult<PathBuf> {
    if !safe_name(name) {
        return Err(err("That isn't a camera file name."));
    }
    std::fs::create_dir_all(dir).map_err(|e| err(format!("Couldn't make the folder {}: {e}", dir.display())))?;
    let p = dir.join(name);
    let mut f = std::fs::OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(&p).map_err(|e| err(format!("Couldn't save {name}: {e}")))?;
    f.write_all(bytes).map_err(|e| err(format!("Couldn't save {name}: {e}")))?;
    Ok(p)
}

/// The camera files in `dir`, newest first (a missing folder is an empty list).
pub fn list(dir: &Path) -> Vec<CamFile> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<CamFile> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let kind = kind_of(&name)?;
            let md = e.metadata().ok().filter(|m| m.is_file())?;
            let modified = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
            Some(CamFile { path: e.path().display().to_string(), name, kind, bytes: md.len(), modified })
        })
        .collect();
    out.sort_by(|a, b| b.modified.cmp(&a.modified).then(a.name.cmp(&b.name)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_kinds() {
        assert_eq!(kind_of("Omnex clip 2026-12-26 14-05-09.webm"), Some("clip"));
        assert_eq!(kind_of("a.JPG"), Some("photo"));
        assert_eq!(kind_of("a.pdf"), Some("scan"));
        assert_eq!(kind_of("a.srt"), Some("captions"));
        assert_eq!(kind_of("a.exe"), None);
        assert_eq!(kind_of("noext"), None);
        assert!(safe_name("Omnex photo 2026-12-26 14-05-09.png"));
        for bad in ["../x.png", "a\\b.png", "C:x.png", "x.exe", ".png", "a?.png", "", "a\u{1}.png"] {
            assert!(!safe_name(bad), "{bad}");
        }
        assert!(!safe_name(&format!("{}.png", "a".repeat(200))));
    }

    #[test]
    fn folder_defaults_to_videos_omnex() {
        let v = Path::new("C:/Users/x/Videos");
        let d = Path::new("C:/data");
        assert_eq!(folder_or_default(Some("G:/Clips"), Some(v), Some(d)), Some(PathBuf::from("G:/Clips")));
        assert_eq!(folder_or_default(Some("  "), Some(v), Some(d)), Some(v.join("Omnex")));
        assert_eq!(folder_or_default(None, None, Some(d)), Some(d.join("camera")));
        assert_eq!(folder_or_default(None, None, None), None);
    }

    #[test]
    fn header_names_decode() {
        assert_eq!(url_decode("Omnex%20clip%202026.webm"), "Omnex clip 2026.webm");
        assert_eq!(url_decode("caf%C3%A9.png"), "café.png");
        assert_eq!(url_decode("bad%zz.png"), "bad%zz.png");
        assert_eq!(url_decode("end%2"), "end%2");
    }

    #[test]
    fn write_append_and_list() {
        let dir = std::env::temp_dir().join(format!("omnex-camera-test-{}", uuid::Uuid::new_v4()));
        let p = write(&dir, "Omnex clip 1.webm", b"abc", false).unwrap();
        write(&dir, "Omnex clip 1.webm", b"def", true).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"abcdef");
        write(&dir, "Omnex clip 1.webm", b"new", false).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"new", "a new write replaces");
        write(&dir, "Omnex clip 1.srt", b"1\n", false).unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        assert!(write(&dir, "../escape.png", b"x", false).is_err());
        assert!(write(&dir, "run.bat", b"x", false).is_err());
        let l = list(&dir);
        let mut names: Vec<_> = l.iter().map(|f| f.name.as_str()).collect();
        names.sort();
        assert_eq!(names, ["Omnex clip 1.srt", "Omnex clip 1.webm"]);
        assert!(list(&dir.join("missing")).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
