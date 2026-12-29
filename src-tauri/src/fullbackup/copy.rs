//! Full backup, the copying part: walks one folder (or one file) with the plan's exclusions, copies each
//! file into the backup folder, snapshots SQLite databases with `VACUUM INTO` (never a raw copy of a live
//! database), and writes a SHA-256 line for every small file. Copy-only: it never deletes, moves or
//! changes a source file. Files that can't be read are listed, not fatal.

use std::fs::{self, File};
use std::io::{self, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use sha2::{Digest, Sha256};

/// Files up to this size get a line in checksums.sha256.
pub const SUM_LIMIT: u64 = 1 << 20;

/// Secrets that never go into a backup, whatever the plan says: the update signing key, the sync
/// server's connection file, .env files and private keys. The guide tells the owner to copy the
/// signing key by hand.
pub fn is_secret(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    matches!(n.as_str(), "omnex.key" | "omnex.key.pub" | "connect.txt" | ".env" | "key.pem" | "id_ed25519" | "id_rsa" | "credentials.json")
        || n.starts_with(".env.")
        || n.ends_with(".key")
}

/// True when a path (relative to the folder being copied) matches one of the plan's patterns:
/// `name` matches any folder or file with that name, `*.ext` any file ending in `.ext`, and `a/b`
/// the relative path `a/b` and everything under it. Case is ignored.
pub fn excluded(rel: &str, patterns: &[String]) -> bool {
    let lower = rel.replace('\\', "/").to_ascii_lowercase();
    let parts: Vec<&str> = lower.split('/').filter(|s| !s.is_empty()).collect();
    let name = parts.last().copied().unwrap_or("");
    patterns.iter().any(|raw| {
        let p = raw.replace('\\', "/").to_ascii_lowercase();
        if let Some(ext) = p.strip_prefix("*.") {
            return name.ends_with(&format!(".{ext}"));
        }
        if p.contains('/') {
            let pp: Vec<&str> = p.split('/').filter(|s| !s.is_empty()).collect();
            return !pp.is_empty() && parts.len() >= pp.len() && parts[..pp.len()] == pp[..];
        }
        parts.contains(&p.as_str())
    })
}

/// A relative destination inside the backup folder: plain names only (no drive, no `..`).
pub fn safe_rel(dest: &str) -> Option<PathBuf> {
    let p = Path::new(dest);
    let ok = !dest.trim().is_empty() && p.components().all(|c| matches!(c, Component::Normal(_)));
    ok.then(|| p.to_path_buf())
}

/// True when `dir` is `src` or lies inside it (a backup must never be written into a folder it copies).
pub fn inside(dir: &Path, src: &Path) -> bool {
    let norm = |p: &Path| p.display().to_string().replace('\\', "/").trim_end_matches('/').to_ascii_lowercase();
    let (d, s) = (norm(dir), norm(src));
    !s.is_empty() && (d == s || d.starts_with(&format!("{s}/")))
}

/// Long Windows paths (deep voice-lab folders) need the `\\?\` form.
fn long(p: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let s = p.display().to_string();
        if s.len() > 240 && !s.starts_with(r"\\") && p.is_absolute() {
            return PathBuf::from(format!(r"\\?\{s}"));
        }
    }
    p.to_path_buf()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Skip {
    pub path: String,
    pub reason: String,
}

pub struct FileEntry {
    pub rel: String,
    pub path: PathBuf,
    pub size: u64,
}

#[derive(Default)]
pub struct Walk {
    pub exists: bool,
    pub files: Vec<FileEntry>,
    pub skipped: Vec<Skip>,
}

impl Walk {
    pub fn bytes(&self) -> u64 {
        self.files.iter().map(|f| f.size).sum()
    }
}

/// Every file under `root` (or `root` itself when it is a file) that the patterns and the secret list
/// allow. Links are listed as skipped, never followed.
pub fn walk(root: &Path, patterns: &[String], cancel: &AtomicBool) -> Walk {
    let mut w = Walk::default();
    let Ok(meta) = fs::symlink_metadata(long(root)) else { return w };
    w.exists = true;
    if meta.is_file() {
        let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if is_secret(&name) {
            w.skipped.push(Skip { path: root.display().to_string(), reason: "secret (never backed up)".into() });
        } else {
            w.files.push(FileEntry { rel: name, path: root.to_path_buf(), size: meta.len() });
        }
        return w;
    }
    let mut stack = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, rel)) = stack.pop() {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let rd = match fs::read_dir(long(&dir)) {
            Ok(r) => r,
            Err(e) => {
                w.skipped.push(Skip { path: dir.display().to_string(), reason: e.to_string() });
                continue;
            }
        };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let r = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            let path = dir.join(&name);
            if excluded(&r, patterns) {
                continue;
            }
            let Ok(m) = entry.metadata() else {
                w.skipped.push(Skip { path: path.display().to_string(), reason: "can't read".into() });
                continue;
            };
            if m.file_type().is_symlink() {
                w.skipped.push(Skip { path: path.display().to_string(), reason: "link (not followed)".into() });
            } else if m.is_dir() {
                stack.push((path, r));
            } else if is_secret(&name) {
                w.skipped.push(Skip { path: path.display().to_string(), reason: "secret (never backed up)".into() });
            } else {
                w.files.push(FileEntry { rel: r, path, size: m.len() });
            }
        }
    }
    w.files.sort_by(|a, b| a.rel.cmp(&b.rel));
    w
}

/// True when the file starts with the SQLite header.
pub fn is_sqlite(path: &Path) -> bool {
    let mut head = [0u8; 16];
    File::open(long(path)).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"SQLite format 3\0"
}

/// The database a `-wal`, `-shm` or `-journal` file belongs to, when that database is SQLite.
fn sqlite_companion(path: &Path) -> bool {
    let s = path.display().to_string();
    ["-wal", "-shm", "-journal"].iter().any(|suf| s.strip_suffix(suf).is_some_and(|base| is_sqlite(Path::new(base))))
}

/// A consistent copy of a SQLite database, even while Omnex writes to it: a second, read-only
/// connection runs `VACUUM INTO` (the write-ahead log is folded in).
pub fn sqlite_snapshot(src: &Path, dest: &Path) -> Result<(), String> {
    use rusqlite::{Connection, OpenFlags};
    if dest.exists() {
        return Err("the copy already exists".into());
    }
    let c = Connection::open_with_flags(src, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|e| e.to_string())?;
    c.busy_timeout(std::time::Duration::from_secs(10)).map_err(|e| e.to_string())?;
    c.execute("VACUUM INTO ?1", [dest.display().to_string()]).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct JobOut {
    pub item: String,
    pub kind: String,
    pub src: String,
    pub dest: String,
    pub exists: bool,
    pub bytes: u64,
    pub files: u64,
    pub skipped: Vec<Skip>,
    pub notes: Vec<String>,
}

/// Copies files into one backup folder and keeps the live counters the progress events read.
pub struct Copier {
    pub root: PathBuf,
    pub cancel: Arc<AtomicBool>,
    pub bytes: Arc<AtomicU64>,
    pub files: Arc<AtomicU64>,
    pub current: Arc<Mutex<String>>,
    sums: Option<BufWriter<File>>,
    buf: Vec<u8>,
}

impl Copier {
    /// `sums`: write checksums.sha256 in the backup folder (off in some tests).
    pub fn new(root: PathBuf, cancel: Arc<AtomicBool>, sums: bool) -> io::Result<Self> {
        let sums = if sums { Some(BufWriter::new(File::create_new(root.join("checksums.sha256"))?)) } else { None };
        Ok(Self { root, cancel, bytes: Arc::default(), files: Arc::default(), current: Arc::default(), sums, buf: vec![0u8; 1 << 20] })
    }

    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn sum_line(&mut self, hash: &str, rel: &Path) {
        if let Some(s) = self.sums.as_mut() {
            let _ = writeln!(s, "{hash}  {}", rel.display().to_string().replace('\\', "/"));
        }
    }

    pub fn finish(&mut self) {
        if let Some(s) = self.sums.as_mut() {
            let _ = s.flush();
        }
    }

    /// Copies one file byte for byte. Never overwrites; a half-written copy is removed.
    fn copy_file(&mut self, src: &Path, dest: &Path, size: u64) -> io::Result<Option<String>> {
        if let Some(p) = dest.parent() {
            fs::create_dir_all(long(p))?;
        }
        let mut r = File::open(long(src))?;
        let mut w = File::create_new(long(dest))?;
        let mut h = (size <= SUM_LIMIT).then(Sha256::new);
        let res = (|| -> io::Result<()> {
            loop {
                if self.cancelled() {
                    return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
                }
                let n = r.read(&mut self.buf)?;
                if n == 0 {
                    break;
                }
                w.write_all(&self.buf[..n])?;
                if let Some(h) = h.as_mut() {
                    h.update(&self.buf[..n]);
                }
                self.bytes.fetch_add(n as u64, Ordering::Relaxed);
            }
            w.flush()
        })();
        if let Err(e) = res {
            drop(w);
            let _ = fs::remove_file(long(dest)); // only our own half-written copy
            return Err(e);
        }
        if let Ok(t) = fs::metadata(long(src)).and_then(|m| m.modified()) {
            let _ = w.set_modified(t);
        }
        Ok(h.map(|h| hex(&h.finalize())))
    }

    /// Copies a folder (or one file) to `dest_rel` inside the backup folder.
    pub fn copy_tree(&mut self, item: &str, src: &Path, dest_rel: &Path, patterns: &[String]) -> JobOut {
        let mut out = JobOut { item: item.into(), kind: "tree".into(), src: src.display().to_string(), dest: dest_rel.display().to_string(), ..Default::default() };
        let w = walk(src, patterns, &self.cancel);
        out.exists = w.exists;
        out.skipped = w.skipped;
        if !w.exists {
            out.notes.push("Not found on this computer.".into());
            return out;
        }
        let mut folded = 0;
        for f in &w.files {
            if self.cancelled() {
                break;
            }
            if let Ok(mut c) = self.current.lock() {
                c.clone_from(&f.path.display().to_string());
            }
            let rel = dest_rel.join(&f.rel);
            let dest = self.root.join(&rel);
            if sqlite_companion(&f.path) {
                folded += 1;
                self.bytes.fetch_add(f.size, Ordering::Relaxed);
                continue;
            }
            if is_sqlite(&f.path) {
                if let Some(p) = dest.parent() {
                    let _ = fs::create_dir_all(long(p));
                }
                match sqlite_snapshot(&f.path, &dest) {
                    Ok(()) => {
                        let n = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
                        if n <= SUM_LIMIT
                            && let Ok(data) = fs::read(&dest)
                        {
                            self.sum_line(&hex(&Sha256::digest(&data)), &rel);
                        }
                        out.bytes += n;
                        out.files += 1;
                        out.notes.push(format!("Database snapshot (VACUUM INTO): {}", f.rel));
                    }
                    Err(e) => out.skipped.push(Skip { path: f.path.display().to_string(), reason: format!("database snapshot failed: {e}") }),
                }
                self.bytes.fetch_add(f.size, Ordering::Relaxed);
                self.files.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            match self.copy_file(&f.path, &dest, f.size) {
                Ok(sum) => {
                    if let Some(s) = sum {
                        self.sum_line(&s, &rel);
                    }
                    out.bytes += f.size;
                    out.files += 1;
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => break,
                Err(e) => out.skipped.push(Skip { path: f.path.display().to_string(), reason: e.to_string() }),
            }
            self.files.fetch_add(1, Ordering::Relaxed);
        }
        if folded > 0 {
            out.notes.push(format!("{folded} database log file(s) folded into their snapshots."));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-fullbackup-{name}-{}-{}", std::process::id(), crate::storage::new_id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn pats(p: &[&str]) -> Vec<String> {
        p.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn exclusions_match_names_extensions_and_paths() {
        let p = pats(&["node_modules", "*.log", "voice/Cache", "TMP"]);
        assert!(excluded("orpheus-server/node_modules/x/index.js", &p));
        assert!(excluded("logs/a.LOG", &p));
        assert!(excluded("voice/cache/data_1", &p));
        assert!(excluded("tmp", &p), "names ignore case");
        assert!(!excluded("voice/clips/a.wav", &p));
        assert!(!excluded("mytmp/a.txt", &p), "whole names only");
        assert!(!excluded("catalog.json", &p));
    }

    #[test]
    fn secrets_are_never_copied() {
        for n in ["omnex.key", "CONNECT.txt", ".env", ".env.local", "key.pem", "signing.key"] {
            assert!(is_secret(n), "{n}");
        }
        for n in ["cert.pem", "omnex.db", "keyboard.json", "environment.txt"] {
            assert!(!is_secret(n), "{n}");
        }
    }

    #[test]
    fn safe_destinations_and_inside_check() {
        assert!(safe_rel("omnex-data/webview").is_some());
        assert!(safe_rel("../x").is_none());
        assert!(safe_rel("").is_none());
        #[cfg(windows)]
        assert!(safe_rel(r"C:\x").is_none());
        assert!(inside(Path::new("G:/OmnexWork/voicelab/b"), Path::new("G:\\OmnexWork\\voicelab")));
        assert!(inside(Path::new("G:/OmnexWork/voicelab"), Path::new("G:/OmnexWork/voicelab/")));
        assert!(!inside(Path::new("G:/OmnexWork/voicelab2"), Path::new("G:/OmnexWork/voicelab")));
    }

    #[test]
    fn copies_a_tree_with_exclusions_secrets_and_checksums() {
        let src = tmp("src");
        let out = tmp("out");
        fs::create_dir_all(src.join("voices/cache")).unwrap();
        fs::create_dir_all(src.join("node_modules/pkg")).unwrap();
        fs::write(src.join("voices/omnex.wav"), b"RIFF....").unwrap();
        fs::write(src.join("voices/cache/a.bin"), vec![7u8; 3000]).unwrap();
        fs::write(src.join("node_modules/pkg/index.js"), b"x").unwrap();
        fs::write(src.join("server.log"), b"log").unwrap();
        fs::write(src.join(".env"), b"PASSWORD=1").unwrap();
        fs::write(src.join("omnex.key"), b"secret").unwrap();
        let mut c = Copier::new(out.clone(), Arc::default(), true).unwrap();
        let r = c.copy_tree("voiceLab", &src, Path::new("voicelab"), &pats(&["node_modules", "*.log"]));
        c.finish();
        assert!(r.exists);
        assert_eq!(r.files, 2);
        assert_eq!(r.bytes, 8 + 3000);
        assert_eq!(fs::read(out.join("voicelab/voices/omnex.wav")).unwrap(), b"RIFF....");
        assert!(out.join("voicelab/voices/cache/a.bin").is_file());
        assert!(!out.join("voicelab/node_modules").exists());
        assert!(!out.join("voicelab/server.log").exists());
        assert!(!out.join("voicelab/.env").exists());
        assert!(!out.join("voicelab/omnex.key").exists());
        assert_eq!(r.skipped.iter().filter(|s| s.reason.starts_with("secret")).count(), 2);
        let sums = fs::read_to_string(out.join("checksums.sha256")).unwrap();
        assert!(sums.contains("  voicelab/voices/omnex.wav"));
        let want = hex(&Sha256::digest(b"RIFF...."));
        assert!(sums.contains(&want));
        // Copy-only: every source file is still there.
        for f in ["voices/omnex.wav", "node_modules/pkg/index.js", "server.log", ".env", "omnex.key"] {
            assert!(src.join(f).is_file(), "{f} kept");
        }
        // Never overwrites: a second run into the same place lists the files as skipped.
        let mut c2 = Copier::new(tmp("out2"), Arc::default(), false).unwrap();
        c2.root = out.clone();
        let r2 = c2.copy_tree("voiceLab", &src, Path::new("voicelab"), &pats(&["node_modules", "*.log"]));
        assert_eq!(r2.files, 0);
        assert_eq!(fs::read(out.join("voicelab/voices/omnex.wav")).unwrap(), b"RIFF....");
        let _ = fs::remove_dir_all(&src);
        let _ = fs::remove_dir_all(&out);
    }

    #[test]
    fn missing_source_is_reported_not_fatal() {
        let out = tmp("miss");
        let mut c = Copier::new(out.clone(), Arc::default(), false).unwrap();
        let r = c.copy_tree("x", &out.join("does-not-exist"), Path::new("x"), &[]);
        assert!(!r.exists);
        assert_eq!(r.files, 0);
        let _ = fs::remove_dir_all(&out);
    }

    #[test]
    fn live_sqlite_database_is_snapshotted_not_raw_copied() {
        let src = tmp("db");
        let out = tmp("dbout");
        let db = src.join("omnex.db");
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE t(x TEXT); INSERT INTO t VALUES ('kept');").unwrap();
        // Still open with data in the write-ahead log, like the running app.
        c.execute("INSERT INTO t VALUES ('in the wal')", []).unwrap();
        assert!(src.join("omnex.db-wal").exists());
        let mut cp = Copier::new(out.clone(), Arc::default(), true).unwrap();
        let r = cp.copy_tree("omnexData", &src, Path::new("omnex-data"), &[]);
        cp.finish();
        assert_eq!(r.files, 1, "{:?}", r.skipped);
        assert!(!out.join("omnex-data/omnex.db-wal").exists(), "log files are folded in, not copied");
        let copy = rusqlite::Connection::open(out.join("omnex-data/omnex.db")).unwrap();
        let n: i64 = copy.query_row("SELECT count(*) FROM t", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 2, "the snapshot includes what was still in the WAL");
        assert!(r.notes.iter().any(|n| n.contains("VACUUM INTO")));
        drop(c);
        let _ = fs::remove_dir_all(&src);
        let _ = fs::remove_dir_all(&out);
    }

    #[test]
    fn cancel_stops_the_copy() {
        let src = tmp("csrc");
        let out = tmp("cout");
        fs::write(src.join("a.txt"), b"a").unwrap();
        let cancel = Arc::new(AtomicBool::new(true));
        let mut c = Copier::new(out.clone(), cancel, false).unwrap();
        let r = c.copy_tree("x", &src, Path::new("x"), &[]);
        assert_eq!(r.files, 0);
        assert!(src.join("a.txt").is_file());
        let _ = fs::remove_dir_all(&src);
        let _ = fs::remove_dir_all(&out);
    }
}
