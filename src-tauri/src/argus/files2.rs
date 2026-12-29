//! Argus brain part 2, Task 5: files with undo. Listing a folder, moving, renaming, making folders, and deleting to
//! the Recycle Bin only (never permanently; the app asks the owner out loud first). Every change returns what it did,
//! so the brain keeps an undo entry (move back, rename back, restore from the Recycle Bin).
//! Never touched: Windows and program folders, Omnex's own data, the legacy install, .git folders, drive roots,
//! and anything named EverBetter. Nothing is ever overwritten ("name (2)" instead).

use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};

/// Known places by their spoken names (OneDrive's moved folders too).
pub fn known_dir(place: &str) -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?);
    let name = match place.trim().to_lowercase().as_str() {
        "desktop" => "Desktop",
        "documents" | "my documents" => "Documents",
        "downloads" => "Downloads",
        "pictures" | "photos" => "Pictures",
        "music" => "Music",
        "videos" => "Videos",
        "home" => return Some(home),
        _ => return None,
    };
    [home.join(name), home.join("OneDrive").join(name)].into_iter().find(|p| p.is_dir())
}

const PROTECTED: &[&str] = &[r"c:\windows", r"c:\program files", r"c:\program files (x86)", r"c:\programdata", r"n:\claude-auto-resume", r"c:\$recycle.bin"];

/// Why Argus may not change this path (None = allowed). Pure (no disk access).
pub fn refuse(p: &Path) -> Option<String> {
    let s = p.to_string_lossy().replace('/', "\\");
    let low = s.to_lowercase();
    if !p.is_absolute() || p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Some("I need a full folder path.".into());
    }
    if p.parent().is_none() || p.components().count() <= 3 {
        return Some("I don't move or delete whole drives or their top folder.".into());
    }
    if PROTECTED.iter().any(|x| low == *x || low.starts_with(&format!("{x}\\"))) {
        return Some("That's a Windows or program folder; I leave those alone.".into());
    }
    if low.contains("\\appdata\\roaming\\com.omnex.app") || low.contains("\\.git\\") || low.ends_with("\\.git") || crate::voice3::windows::blocked(&s) {
        return Some("I leave that one alone.".into());
    }
    None
}

/// A free name beside the target: "a.txt" → "a (2).txt" while one exists.
pub fn free_name(target: &Path, exists: impl Fn(&Path) -> bool) -> PathBuf {
    if !exists(target) {
        return target.to_path_buf();
    }
    let stem = target.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = target.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let dir = target.parent().map(Path::to_path_buf).unwrap_or_default();
    (2..1000).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !exists(p)).unwrap_or_else(|| target.to_path_buf())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    pub size: u64,
    /// Last change, ms since 1970.
    pub modified: i64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Moved {
    pub from: String,
    pub to: String,
}

/// A place name or a path → an allowed folder.
pub fn folder(spec: &str) -> Result<PathBuf, String> {
    let p = known_dir(spec).unwrap_or_else(|| PathBuf::from(spec.trim()));
    if !p.is_dir() {
        return Err(format!("I can't find the folder \"{spec}\"."));
    }
    Ok(p)
}

fn checked(p: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(p.trim());
    match refuse(&p) {
        Some(why) => Err(why),
        None if p.exists() => Ok(p),
        None => Err(format!("\"{}\" isn't there.", p.display())),
    }
}

fn list(spec: &str) -> Result<Value, String> {
    let dir = folder(spec)?;
    let mut out = Vec::new();
    for e in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten().take(3000) {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || crate::voice3::windows::blocked(&name) {
            continue;
        }
        let md = e.metadata().ok();
        let modified = md.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
        out.push(Entry { name, dir: md.as_ref().is_some_and(|m| m.is_dir()), size: md.as_ref().map(|m| m.len()).unwrap_or(0), modified });
    }
    Ok(json!({ "folder": dir.to_string_lossy(), "entries": out }))
}

fn move_one(from: &Path, to: &Path) -> Result<PathBuf, String> {
    let to = free_name(to, |p| p.exists());
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if std::fs::rename(from, &to).is_err() {
        // Another drive: copy, then remove the original (files only).
        if from.is_dir() {
            return Err("Moving a folder to another drive isn't something I do; copy it yourself.".into());
        }
        std::fs::copy(from, &to).map_err(|e| e.to_string())?;
        std::fs::remove_file(from).map_err(|e| e.to_string())?;
    }
    Ok(to)
}

/// Moves (or renames) each `from` to its `to`; stops at the first failure. Returns what moved.
fn moves(pairs: &[(String, String)]) -> Result<Value, String> {
    let mut done = Vec::new();
    for (f, t) in pairs.iter().take(500) {
        let from = checked(f)?;
        let to = PathBuf::from(t.trim());
        if let Some(why) = refuse(&to) {
            return Err(why);
        }
        match move_one(&from, &to) {
            Ok(real) => done.push(Moved { from: from.to_string_lossy().into(), to: real.to_string_lossy().into() }),
            Err(e) => return Ok(json!({ "moved": done, "error": e })),
        }
    }
    Ok(json!({ "moved": done }))
}

#[cfg(windows)]
fn recycle(paths: &[PathBuf]) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW};
    // Double-NUL-terminated list of paths.
    let mut from: Vec<u16> = Vec::new();
    for p in paths {
        from.extend(p.as_os_str().to_string_lossy().encode_utf16());
        from.push(0);
    }
    from.push(0);
    let mut op = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    // SAFETY: `from` is a double-NUL-terminated UTF-16 list alive for the call; FOF_ALLOWUNDO sends to the Recycle Bin.
    let r = unsafe { SHFileOperationW(&mut op) };
    if r != 0 || op.fAnyOperationsAborted != 0 {
        return Err(format!("Windows couldn't move that to the Recycle Bin (code {r})."));
    }
    Ok(())
}

#[cfg(not(windows))]
fn recycle(_paths: &[PathBuf]) -> Result<(), String> {
    Err("The Recycle Bin is on Windows only for now.".into())
}

/// Takes items back out of the Recycle Bin by their original paths (Explorer's own "Restore").
#[cfg(windows)]
fn restore(paths: &[String]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let list = paths.iter().map(|p| format!("'{}'", p.replace('\'', "''"))).collect::<Vec<_>>().join(",");
    let script = format!(
        "$want=@({list}); $bin=(New-Object -ComObject Shell.Application).NameSpace(10); foreach($i in @($bin.Items())){{ $orig=Join-Path $i.ExtendedProperty('System.Recycle.DeletedFrom') $i.Name; if($want -contains $orig){{ $i.InvokeVerb('undelete') }} }}"
    );
    let ok = std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]).creation_flags(0x0800_0000).status().map_err(|e| e.to_string())?.success();
    if ok { Ok(()) } else { Err("I couldn't take that back out of the Recycle Bin.".into()) }
}

#[cfg(not(windows))]
fn restore(_paths: &[String]) -> Result<(), String> {
    Err("The Recycle Bin is on Windows only for now.".into())
}

fn strings(a: &Value, k: &str) -> Vec<String> {
    a.get(k).and_then(|x| x.as_array()).map(|v| v.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// One files request (blocking; run it off the main thread).
pub fn files(op: &str, a: &Value) -> Result<Value, String> {
    let s = |k: &str| a.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    match op {
        "list" => list(&s("folder")),
        "move" => {
            let pairs: Vec<(String, String)> = a.get("pairs").and_then(|x| x.as_array()).map(|v| v.iter().filter_map(|p| Some((p.get(0)?.as_str()?.to_string(), p.get(1)?.as_str()?.to_string()))).collect()).unwrap_or_default();
            moves(&pairs)
        }
        "mkdir" => {
            let p = PathBuf::from(s("path").trim());
            if let Some(why) = refuse(&p) {
                return Err(why);
            }
            let existed = p.is_dir();
            std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
            Ok(json!({ "path": p.to_string_lossy(), "existed": existed }))
        }
        "recycle" => {
            let paths = strings(a, "paths").iter().take(500).map(|p| checked(p)).collect::<Result<Vec<_>, _>>()?;
            if paths.is_empty() {
                return Err("Nothing to delete.".into());
            }
            recycle(&paths)?;
            Ok(json!({ "recycled": paths.iter().map(|p| p.to_string_lossy().to_string()).collect::<Vec<_>>() }))
        }
        "restore" => {
            restore(&strings(a, "paths"))?;
            Ok(json!({ "ok": true }))
        }
        _ => Err("Unknown files request.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(windows)]
    fn system_folders_roots_and_omnex_data_are_left_alone() {
        assert!(refuse(Path::new(r"C:\Windows\System32\x.dll")).is_some());
        assert!(refuse(Path::new(r"C:\Program Files\App")).is_some());
        assert!(refuse(Path::new(r"C:\")).is_some());
        assert!(refuse(Path::new(r"G:\Games")).is_some(), "a drive's top folder");
        assert!(refuse(Path::new(r"N:\Claude-Auto-Resume\x")).is_some());
        assert!(refuse(Path::new(r"C:\Users\A\AppData\Roaming\com.omnex.app\omnex.db")).is_some());
        assert!(refuse(Path::new(r"N:\Code\proj\.git\HEAD")).is_some());
        assert!(refuse(Path::new(r"C:\Users\A\Downloads\..\x")).is_some());
        assert!(refuse(Path::new(r"C:\Users\A\EverBetter\notes.txt")).is_some());
        assert!(refuse(Path::new("relative\\x.txt")).is_some());
        assert_eq!(refuse(Path::new(r"C:\Users\A\Downloads\photo.jpg")), None);
        assert_eq!(refuse(Path::new(r"G:\Games\old\save.dat")), None);
    }

    #[test]
    fn nothing_is_overwritten() {
        let taken = [PathBuf::from("/d/a.txt"), PathBuf::from("/d/a (2).txt")];
        assert_eq!(free_name(Path::new("/d/a.txt"), |p| taken.iter().any(|t| t == p)), PathBuf::from("/d/a (3).txt"));
        assert_eq!(free_name(Path::new("/d/b.txt"), |p| taken.iter().any(|t| t == p)), PathBuf::from("/d/b.txt"));
        assert_eq!(free_name(Path::new("/d/a"), |p| p == Path::new("/d/a")), PathBuf::from("/d/a (2)"));
    }

    #[test]
    fn moving_renaming_and_folders_on_disk() {
        let base = std::env::temp_dir().join(format!("omnex-files2-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("in")).unwrap();
        std::fs::write(base.join("in").join("a.txt"), "x").unwrap();
        std::fs::write(base.join("in").join("b.txt"), "y").unwrap();
        let b = |p: &str| base.join(p).to_string_lossy().to_string();
        let r = files("move", &json!({"pairs": [[b("in/a.txt"), b("out/2026-12/a.txt")], [b("in/b.txt"), b("in/renamed.txt")]]})).unwrap();
        assert_eq!(r["moved"].as_array().unwrap().len(), 2);
        assert!(base.join("out").join("2026-12").join("a.txt").exists() && base.join("in").join("renamed.txt").exists());
        let l = files("list", &json!({"folder": b("in")})).unwrap();
        assert_eq!(l["entries"].as_array().unwrap().len(), 1);
        assert_eq!(files("mkdir", &json!({"path": b("new")})).unwrap()["existed"], false);
        assert!(files("move", &json!({"pairs": [[b("in/missing.txt"), b("x.txt")]]})).is_err());
        let _ = std::fs::remove_dir_all(&base);
    }
}
