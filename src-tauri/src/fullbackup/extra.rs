//! Full backup, the two jobs that are not plain copies: a dump of the self-hosted sync server's
//! database (read-only `pg_dumpall` through `docker exec`; Docker's own data is never touched) and the
//! source code's git state (a bundle of every branch, the uncommitted changes as a patch, and the
//! untracked files). Both only read their sources.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;

use super::copy::{Copier, JobOut, Skip};

/// The sync server's database container (selfhost/supabase/docker/docker-compose.yml).
pub const DB_CONTAINER: &str = "supabase-db";
/// A real Supabase dump is far bigger than this; anything smaller means it failed (selfhost/backup.sh).
pub const MIN_DUMP: u64 = 4096;

fn cmd(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no console window
    }
    c
}

/// Removes `user:password@` from URLs, so a remote with a token in it never lands in the backup.
pub fn strip_userinfo(text: &str) -> String {
    let re = regex::Regex::new(r"(?i)([a-z][a-z0-9+.-]*://)[^/@\s]+@").expect("valid regex");
    re.replace_all(text, "$1").into_owned()
}

/// Streams a command's output into a file inside the backup. Returns the bytes written.
fn stream_to(c: &mut Copier, mut command: Command, dest: &Path) -> Result<u64, String> {
    if let Some(p) = dest.parent() {
        fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    let mut child = command.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let mut out = child.stdout.take().ok_or("no output")?;
    let mut f = File::create_new(dest).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 1 << 16];
    let mut n_total = 0u64;
    loop {
        if c.cancelled() {
            let _ = child.kill();
            return Err("cancelled".into());
        }
        let n = out.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        n_total += n as u64;
        c.bytes.fetch_add(n as u64, Ordering::Relaxed);
    }
    let mut err = String::new();
    if let Some(mut e) = child.stderr.take() {
        let _ = e.read_to_string(&mut err);
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("exit {}: {}", status.code().unwrap_or(-1), err.trim().chars().take(300).collect::<String>()));
    }
    Ok(n_total)
}

/// `docker exec supabase-db pg_dumpall -U postgres --clean` into `<dest>/omnex-sync-db.sql`.
pub fn pg_dump(c: &mut Copier, item: &str, dest_rel: &Path) -> JobOut {
    let mut out = JobOut { item: item.into(), kind: "pgdump".into(), src: format!("docker exec {DB_CONTAINER} pg_dumpall"), dest: dest_rel.display().to_string(), exists: true, ..Default::default() };
    let rel = dest_rel.join("omnex-sync-db.sql");
    let file = c.root.join(&rel);
    if let Ok(mut cur) = c.current.lock() {
        *cur = "Sync server database dump".into();
    }
    let mut command = cmd("docker");
    command.args(["exec", DB_CONTAINER, "pg_dumpall", "-U", "postgres", "--clean"]);
    match stream_to(c, command, &file) {
        Ok(n) if n >= MIN_DUMP => {
            out.bytes = n;
            out.files = 1;
            out.notes.push(format!("Database dump: {}", rel.display()));
        }
        Ok(n) => out.skipped.push(Skip { path: rel.display().to_string(), reason: format!("the dump is only {n} bytes; is the sync server running?") }),
        Err(e) => out.skipped.push(Skip { path: rel.display().to_string(), reason: format!("dump failed: {e}") }),
    }
    out
}

fn git(repo: &Path) -> Command {
    let mut g = cmd("git");
    g.arg("-C").arg(repo);
    g
}

fn git_text(repo: &Path, args: &[&str]) -> Result<String, String> {
    let o = git(repo).args(args).stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
    if !o.status.success() {
        return Err(String::from_utf8_lossy(&o.stderr).trim().chars().take(300).collect());
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

/// The source code's git state: `omnex.bundle` (every branch and its history, including commits not
/// pushed yet), `uncommitted.patch`, `git-info.txt` and the untracked files that git doesn't ignore.
pub fn git_state(c: &mut Copier, item: &str, repo: &Path, dest_rel: &Path, patterns: &[String]) -> JobOut {
    let mut out = JobOut { item: item.into(), kind: "git".into(), src: repo.display().to_string(), dest: dest_rel.display().to_string(), ..Default::default() };
    if !repo.join(".git").exists() {
        out.notes.push("No git checkout found here.".into());
        return out;
    }
    out.exists = true;
    let dir = c.root.join(dest_rel);
    if let Err(e) = fs::create_dir_all(&dir) {
        out.skipped.push(Skip { path: dir.display().to_string(), reason: e.to_string() });
        return out;
    }
    if let Ok(mut cur) = c.current.lock() {
        *cur = "Source code: git bundle of every branch".into();
    }
    let bundle = dir.join("omnex.bundle");
    match git(repo).arg("bundle").arg("create").arg(&bundle).arg("--all").stdin(Stdio::null()).output() {
        Ok(o) if o.status.success() => {
            let n = fs::metadata(&bundle).map(|m| m.len()).unwrap_or(0);
            c.bytes.fetch_add(n, Ordering::Relaxed);
            out.bytes += n;
            out.files += 1;
        }
        Ok(o) => out.skipped.push(Skip { path: "omnex.bundle".into(), reason: String::from_utf8_lossy(&o.stderr).trim().chars().take(300).collect() }),
        Err(e) => out.skipped.push(Skip { path: "omnex.bundle".into(), reason: format!("git not found: {e}") }),
    }
    if c.cancelled() {
        return out;
    }
    let mut diff = git(repo);
    diff.args(["diff", "HEAD", "--binary"]);
    match stream_to(c, diff, &dir.join("uncommitted.patch")) {
        Ok(n) => {
            out.bytes += n;
            out.files += 1;
        }
        Err(e) => out.skipped.push(Skip { path: "uncommitted.patch".into(), reason: e }),
    }
    let mut info = String::new();
    for (title, args) in [
        ("Current commit", &["log", "-1", "--format=%H %s (%ci)"][..]),
        ("Branches", &["branch", "-vv"][..]),
        ("Remotes", &["remote", "-v"][..]),
        ("Status", &["status", "--porcelain=v1", "-b"][..]),
        ("Worktrees", &["worktree", "list"][..]),
    ] {
        info.push_str(&format!("## {title}\n{}\n", git_text(repo, args).unwrap_or_else(|e| format!("(failed: {e})"))));
    }
    let info = strip_userinfo(&info);
    if fs::write(dir.join("git-info.txt"), &info).is_ok() {
        out.bytes += info.len() as u64;
        out.files += 1;
    }
    // Untracked files git doesn't ignore (new work not committed yet).
    let list = git_text(repo, &["ls-files", "--others", "--exclude-standard", "-z"]).unwrap_or_default();
    let mut n_untracked = 0;
    for rel in list.split('\0').filter(|s| !s.is_empty()) {
        if c.cancelled() {
            break;
        }
        if super::copy::excluded(rel, patterns) {
            continue;
        }
        let r = c.copy_tree(item, &repo.join(rel), &dest_rel.join("untracked").join(Path::new(rel).parent().unwrap_or(Path::new(""))), &[]);
        out.bytes += r.bytes;
        out.files += r.files;
        n_untracked += r.files;
        out.skipped.extend(r.skipped);
    }
    out.notes.push(format!("Git bundle, uncommitted changes and {n_untracked} untracked file(s)."));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_in_remote_urls_are_removed() {
        let t = "origin\thttps://user:ghp_secret@github.com/x/omnex.git (fetch)\nmirror\tssh://git@host/x.git (push)\nplain\thttps://github.com/x/y.git\n";
        let s = strip_userinfo(t);
        assert!(!s.contains("ghp_secret"));
        assert!(s.contains("https://github.com/x/omnex.git"));
        assert!(s.contains("ssh://host/x.git"));
        assert!(s.contains("https://github.com/x/y.git"));
    }

    #[test]
    fn git_state_bundles_a_repo_with_uncommitted_and_untracked_work() {
        if Command::new("git").arg("--version").output().is_err() {
            return; // no git on this machine
        }
        let base = std::env::temp_dir().join(format!("omnex-fullbackup-git-{}-{}", std::process::id(), crate::storage::new_id()));
        let repo = base.join("repo");
        let out = base.join("out");
        fs::create_dir_all(&repo).unwrap();
        fs::create_dir_all(&out).unwrap();
        let run = |args: &[&str]| {
            let o = Command::new("git").arg("-C").arg(&repo).args(args).output().unwrap();
            assert!(o.status.success(), "{args:?}: {}", String::from_utf8_lossy(&o.stderr));
        };
        run(&["init", "-q"]);
        run(&["config", "user.name", "Test"]);
        run(&["config", "user.email", "test.invalid"]);
        fs::write(repo.join("a.txt"), "one\n").unwrap();
        fs::write(repo.join(".gitignore"), "ignored.txt\nnode_modules\n").unwrap();
        run(&["add", "."]);
        run(&["commit", "-q", "-m", "first"]);
        fs::write(repo.join("a.txt"), "one\ntwo\n").unwrap();
        fs::write(repo.join("new.txt"), "new work").unwrap();
        fs::write(repo.join("ignored.txt"), "skip").unwrap();
        fs::write(repo.join(".env"), "SECRET=1").unwrap();
        let mut c = Copier::new(out.clone(), Default::default(), false).unwrap();
        let r = git_state(&mut c, "source", &repo, Path::new("source"), &[]);
        assert!(r.exists);
        assert!(out.join("source/omnex.bundle").is_file(), "{:?}", r.skipped);
        assert!(fs::read_to_string(out.join("source/uncommitted.patch")).unwrap().contains("+two"));
        assert_eq!(fs::read_to_string(out.join("source/untracked/new.txt")).unwrap(), "new work");
        assert!(!out.join("source/untracked/ignored.txt").exists());
        assert!(!out.join("source/untracked/.env").exists(), "secrets stay out even when untracked");
        assert!(fs::read_to_string(out.join("source/git-info.txt")).unwrap().contains("first"));
        assert_eq!(fs::read_to_string(repo.join("a.txt")).unwrap(), "one\ntwo\n", "the checkout is untouched");
        let _ = fs::remove_dir_all(&base);
    }
}
