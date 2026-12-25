//! N208: the Next folder, branch and data, made in one click, and every git step Build itself takes.
//!
//! - `next` lives in its own worktree (`<folder>/src`). Each job gets a fresh worktree from it
//!   (`<folder>/work/<job>`, branch `next-job/<job>`) and is added to `next` only after it passes.
//! - Keep copies a change onto `omnex-kept` (its own worktree, made from your branch). Your branch itself is
//!   never changed: you merge `omnex-kept` when you like.
//! - Every step that changes a branch first checks it's one of Next's own (`super::may_change`).
//!   Nothing here pushes, tags or publishes.

use std::path::{Path, PathBuf};

use super::{may_change, Config, Paths, KEPT_BRANCH, JOB_PREFIX, NEXT_BRANCH};
use crate::code::git::{git, git_ok};
use crate::error::{AppError, AppResult};

pub const DATA_NOTE: &str = "This folder holds Omnex Next's own data. Your real Omnex data is not here.\n";

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// The branch checked out in `dir`.
pub fn branch_of(dir: &Path) -> String {
    git(dir, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default()
}

/// Refuses to change any branch that isn't one of Next's own.
pub fn guard(dir: &Path, cfg: &Config) -> AppResult<()> {
    let b = branch_of(dir);
    if may_change(&b, &cfg.owner_branch) {
        Ok(())
    } else {
        Err(AppError::Invalid(format!("Build itself only changes its own branches, never \"{b}\".")))
    }
}

fn has_branch(repo: &Path, name: &str) -> bool {
    git_ok(repo, &["show-ref", "--verify", "--quiet", &format!("refs/heads/{name}")])
}

/// A job's branch and folder name: letters, digits and dashes, plus a short hash so ids never collide.
pub fn job_slug(id: &str) -> String {
    use sha2::{Digest, Sha256};
    let clean: String = id.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
    let clean: String = clean.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-").chars().take(40).collect();
    let h = Sha256::digest(id.as_bytes());
    format!("{}-{:02x}{:02x}{:02x}", clean.trim_end_matches('-'), h[0], h[1], h[2])
}

/// Makes the Next folder, its `next` branch and worktree, and its own empty data folder. Safe to run again.
pub fn setup(cfg: &Config, real_data: &Path) -> AppResult<String> {
    super::check_config(cfg, real_data)?;
    let repo = PathBuf::from(cfg.source.trim());
    if cfg.source.trim().is_empty() || !git_ok(&repo, &["rev-parse", "--show-toplevel"]) {
        return Err(AppError::Invalid("Pick your Omnex source folder (a git repository) first.".into()));
    }
    let p = Paths::of(Path::new(cfg.folder.trim()));
    for d in [&p.folder, &p.data, &p.slots, &p.work, &p.checks] {
        std::fs::create_dir_all(d)?;
    }
    std::fs::write(p.data.join("OMNEX-TEST-COPY.txt"), DATA_NOTE)?;
    let mut note = Vec::new();
    if !p.src.join(".git").exists() {
        if has_branch(&repo, NEXT_BRANCH) {
            git(&repo, &["worktree", "add", &s(&p.src), NEXT_BRANCH])?;
            note.push("Next uses its existing next branch.".to_string());
        } else {
            git(&repo, &["rev-parse", "--verify", "--quiet", &format!("{}^{{commit}}", cfg.base.trim())])
                .map_err(|_| AppError::Invalid(format!("The branch \"{}\" isn't in your source folder.", cfg.base.trim())))?;
            git(&repo, &["worktree", "add", "-b", NEXT_BRANCH, &s(&p.src), cfg.base.trim()])?;
            note.push(format!("Made the next branch from {}.", cfg.base.trim()));
        }
    }
    guard(&p.src, cfg)?;
    if branch_of(&p.src) != NEXT_BRANCH {
        return Err(AppError::Invalid(format!("{} isn't on the next branch.", p.src.display())));
    }
    note.push(format!("Next's folder is {}, with its own empty data. Your real chats never go there.", p.folder.display()));
    if !p.src.join("src-tauri/src/selfbuild").is_dir() {
        // A build without Build itself can't open its own pages or send its ready message, so updates would fail.
        note.push("This branch doesn't have Build itself yet, so Next can't check its own pages. Start Next from a branch that has it (N208).".into());
    }
    Ok(note.join(" "))
}

/// Links `<to>` to the folder `<from>` (a junction on Windows, so no special rights are needed).
fn link_dir(from: &Path, to: &Path) {
    if !from.is_dir() || to.exists() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(to).arg(from).creation_flags(0x0800_0000).output();
    }
    #[cfg(unix)]
    {
        let _ = std::os::unix::fs::symlink(from, to);
    }
}

/// A fresh work folder from `next` for one job.
pub fn work_add(cfg: &Config, p: &Paths, id: &str) -> AppResult<PathBuf> {
    let slug = job_slug(id);
    let dir = p.work.join(&slug);
    work_remove(p, id);
    std::fs::create_dir_all(&p.work)?;
    let branch = format!("{JOB_PREFIX}{slug}");
    git(&p.src, &["worktree", "add", "-B", &branch, &s(&dir), NEXT_BRANCH])?;
    guard(&dir, cfg)?;
    link_dir(&p.src.join("node_modules"), &dir.join("node_modules"));
    Ok(dir)
}

/// Commits everything the job changed as one commit. None when it changed nothing.
pub fn work_commit(cfg: &Config, dir: &Path, id: &str, title: &str) -> AppResult<Option<String>> {
    guard(dir, cfg)?;
    let msg = format!("Next: {}\n\nOmnex-Job: {id}\n", title.lines().next().unwrap_or("").chars().take(100).collect::<String>());
    crate::code::git::commit_all(dir, &msg)
}

/// Where the job started (on `next`).
pub fn work_base(dir: &Path) -> AppResult<String> {
    git(dir, &["merge-base", NEXT_BRANCH, "HEAD"])
}

/// Files the job changed, committed or not.
pub fn work_files(dir: &Path) -> Vec<String> {
    let Ok(base) = work_base(dir) else { return Vec::new() };
    let mut files: Vec<String> = git(dir, &["diff", "--name-only", &base]).unwrap_or_default().lines().map(str::to_string).collect();
    files.extend(git(dir, &["ls-files", "--others", "--exclude-standard"]).unwrap_or_default().lines().map(str::to_string));
    files.sort();
    files.dedup();
    files
}

/// Adds the job's commits to `next`. Returns `next`'s new commit.
pub fn accept(cfg: &Config, p: &Paths, dir: &Path) -> AppResult<String> {
    guard(&p.src, cfg)?;
    let head = git(dir, &["rev-parse", "HEAD"])?;
    let base = work_base(dir)?;
    if head == base {
        return Err(AppError::Invalid("The job changed nothing.".into()));
    }
    if git(&p.src, &["merge", "--ff-only", "-q", &head]).is_err() && git(&p.src, &["cherry-pick", &format!("{base}..{head}")]).is_err() {
        let _ = git(&p.src, &["cherry-pick", "--abort"]);
        return Err(AppError::Invalid("It no longer fits on top of Next.".into()));
    }
    git(&p.src, &["rev-parse", "HEAD"])
}

/// Removes a job's folder and branch. Never fails: what's left is cleared next time.
pub fn work_remove(p: &Paths, id: &str) {
    let slug = job_slug(id);
    let dir = p.work.join(&slug);
    // The node_modules link goes first, so nothing it points to is touched.
    let nm = dir.join("node_modules");
    if std::fs::symlink_metadata(&nm).is_ok() {
        let _ = std::fs::remove_dir(&nm).or_else(|_| std::fs::remove_file(&nm));
    }
    if dir.exists() {
        let _ = git(&p.src, &["worktree", "remove", "--force", &s(&dir)]);
        if dir.exists() {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    let _ = git(&p.src, &["worktree", "prune"]);
    let branch = format!("{JOB_PREFIX}{slug}");
    if has_branch(&p.src, &branch) {
        let _ = git(&p.src, &["branch", "-D", &branch]);
    }
}

/// Takes a commit back out of `next` (Undo, or while finding a change that broke Next).
pub fn revert(cfg: &Config, p: &Paths, commit: &str) -> AppResult<()> {
    guard(&p.src, cfg)?;
    check_commit(commit)?;
    if git(&p.src, &["revert", "--no-edit", commit]).is_err() {
        let _ = git(&p.src, &["revert", "--abort"]);
        return Err(AppError::Invalid("Later changes build on this one. Undo the newer ones first.".into()));
    }
    Ok(())
}

fn check_commit(c: &str) -> AppResult<()> {
    if c.len() >= 7 && c.len() <= 64 && c.chars().all(|ch| ch.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(AppError::Invalid("That change has no commit to work with.".into()))
    }
}

/// The `omnex-kept` worktree, made from your branch the first time.
fn kept_tree(cfg: &Config, p: &Paths) -> AppResult<()> {
    if !p.kept.join(".git").exists() {
        let repo = PathBuf::from(cfg.source.trim());
        if has_branch(&repo, KEPT_BRANCH) {
            git(&repo, &["worktree", "add", &s(&p.kept), KEPT_BRANCH])?;
        } else {
            git(&repo, &["worktree", "add", "-b", KEPT_BRANCH, &s(&p.kept), cfg.owner_branch.trim()])?;
        }
    }
    guard(&p.kept, cfg)?;
    if branch_of(&p.kept) != KEPT_BRANCH {
        return Err(AppError::Invalid(format!("{} isn't on the {KEPT_BRANCH} branch.", p.kept.display())));
    }
    Ok(())
}

/// Keep: copies a change from Next onto `omnex-kept`, for your Omnex. Your own branch isn't changed.
pub fn keep(cfg: &Config, p: &Paths, commit: &str) -> AppResult<String> {
    check_commit(commit)?;
    kept_tree(cfg, p)?;
    if git(&p.kept, &["cherry-pick", "-x", commit]).is_err() {
        let _ = git(&p.kept, &["cherry-pick", "--abort"]);
        return Err(AppError::Invalid("It doesn't fit on your Omnex as it is now. Keep the older changes first.".into()));
    }
    git(&p.kept, &["rev-parse", "HEAD"])
}

/// Takes a kept change back off `omnex-kept`.
pub fn unkeep(cfg: &Config, p: &Paths, commit: &str) -> AppResult<()> {
    check_commit(commit)?;
    kept_tree(cfg, p)?;
    let found = git(&p.kept, &["log", "--format=%H", "-F", "--grep", &format!("(cherry picked from commit {commit}")]).unwrap_or_default();
    let Some(kept) = found.lines().next().filter(|l| !l.is_empty()) else {
        return Err(AppError::Invalid("That change isn't in your Omnex.".into()));
    };
    if git(&p.kept, &["revert", "--no-edit", kept]).is_err() {
        let _ = git(&p.kept, &["revert", "--abort"]);
        return Err(AppError::Invalid("Later kept changes build on this one. Undo the newer ones first.".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A throwaway repository under the temp folder (never inside another repository).
    fn repo(name: &str) -> Option<PathBuf> {
        if !git_ok(Path::new("."), &["--version"]) {
            eprintln!("git is not installed; skipping {name}");
            return None;
        }
        let root = std::env::temp_dir().join("omnex-selfbuild-tests").join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("Omnex");
        std::fs::create_dir_all(&dir).ok()?;
        git(&dir, &["init", "-q", "-b", "main"]).ok()?;
        let top = git(&dir, &["rev-parse", "--show-toplevel"]).ok()?;
        if std::fs::canonicalize(&top).ok()? != std::fs::canonicalize(&dir).ok()? {
            eprintln!("test repo is inside another repository; skipping {name}");
            return None;
        }
        for (k, v) in [("user.name", "Omnex Test"), ("user.email", "test@example.com"), ("commit.gpgsign", "false"), ("core.autocrlf", "false"), ("core.hooksPath", ".no-hooks")] {
            git(&dir, &["config", k, v]).ok()?;
        }
        std::fs::write(dir.join("a.txt"), "one\n").ok()?;
        git(&dir, &["add", "-A"]).ok()?;
        git(&dir, &["commit", "-q", "-m", "init"]).ok()?;
        Some(root)
    }

    #[test]
    fn job_folders_have_safe_unique_names() {
        let a = job_slug("todo:src/App.tsx:12");
        assert!(a.starts_with("todo-src-app-tsx-12-") && a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'), "{a}");
        assert_ne!(job_slug("bug:A"), job_slug("bug:a"));
        assert!(job_slug(&"x".repeat(300)).len() < 60);
    }

    #[test]
    fn one_click_setup_then_jobs_keep_and_undo_never_touch_main() {
        let Some(root) = repo("flow") else { return };
        let src = root.join("Omnex");
        let real_data = root.join("realdata");
        std::fs::create_dir_all(&real_data).unwrap();
        let cfg = Config { folder: s(&root.join("next")), source: s(&src), base: "main".into(), owner_branch: "main".into(), ..Default::default() };
        let main_before = git(&src, &["rev-parse", "main"]).unwrap();

        // One click: folder, branch and data. A second click is harmless.
        let note = setup(&cfg, &real_data).unwrap();
        assert!(note.contains("next branch"), "{note}");
        setup(&cfg, &real_data).unwrap();
        let p = Paths::of(Path::new(&cfg.folder));
        assert_eq!(branch_of(&p.src), "next");
        assert!(p.data.join("OMNEX-TEST-COPY.txt").is_file());
        assert_eq!(std::fs::read_dir(&p.data).unwrap().count(), 1, "Next's data starts empty");

        // A job: a fresh folder from next, a commit, then into next.
        let dir = work_add(&cfg, &p, "bug:one").unwrap();
        assert!(branch_of(&dir).starts_with("next-job/"));
        std::fs::write(dir.join("b.txt"), "two\n").unwrap();
        assert_eq!(work_files(&dir), vec!["b.txt"]);
        work_commit(&cfg, &dir, "bug:one", "Add b").unwrap().unwrap();
        let c1 = accept(&cfg, &p, &dir).unwrap();
        work_remove(&p, "bug:one");
        assert!(!dir.exists());
        assert!(p.src.join("b.txt").is_file());

        // A second job, so Undo has something newer to respect.
        let dir2 = work_add(&cfg, &p, "bug:two").unwrap();
        std::fs::write(dir2.join("c.txt"), "three\n").unwrap();
        work_commit(&cfg, &dir2, "bug:two", "Add c").unwrap();
        let c2 = accept(&cfg, &p, &dir2).unwrap();
        work_remove(&p, "bug:two");

        // Keep goes to omnex-kept; Undo takes it back off; Undo in Next reverts on next.
        keep(&cfg, &p, &c1).unwrap();
        assert!(p.kept.join("b.txt").is_file() && !p.kept.join("c.txt").exists());
        assert_eq!(branch_of(&p.kept), "omnex-kept");
        unkeep(&cfg, &p, &c1).unwrap();
        assert!(!p.kept.join("b.txt").exists());
        revert(&cfg, &p, &c2).unwrap();
        assert!(!p.src.join("c.txt").exists() && p.src.join("b.txt").is_file());

        // Your everyday branch never moved, and its folder never changed.
        assert_eq!(git(&src, &["rev-parse", "main"]).unwrap(), main_before);
        assert_eq!(branch_of(&src), "main");
        assert!(!src.join("b.txt").exists());
        assert!(git(&src, &["status", "--porcelain"]).unwrap().is_empty());

        // Guard: nothing changes a branch that isn't Next's own.
        assert!(guard(&src, &cfg).is_err());
        assert!(revert(&cfg, &Paths { src: src.clone(), ..p.clone() }, &c1).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn setup_refuses_a_folder_in_your_real_data() {
        let Some(root) = repo("refuse") else { return };
        let real = root.join("realdata");
        let cfg = Config { folder: s(&real.join("next")), source: s(&root.join("Omnex")), ..Default::default() };
        assert!(setup(&cfg, &real).is_err());
        assert!(!real.join("next").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
