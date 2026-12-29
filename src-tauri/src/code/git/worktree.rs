//! Worktrees: one per task under `<repo>/.omnex/worktrees/<slug>`.

use super::*;

/// Makes sure the shared `info/exclude` file hides `.omnex/` from git status.
fn ensure_excluded(root: &Path) -> AppResult<()> {
    let common = git(root, &["rev-parse", "--git-common-dir"])?;
    let mut git_dir = os_path(&common);
    if git_dir.is_relative() {
        git_dir = root.join(git_dir);
    }
    let info = git_dir.join("info");
    fs::create_dir_all(&info)?;
    let file = info.join("exclude");
    let current = match fs::read_to_string(&file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    if current.lines().any(|l| matches!(l.trim(), ".omnex/" | "/.omnex/" | ".omnex" | "/.omnex")) {
        return Ok(());
    }
    let mut add = String::new();
    if !current.is_empty() && !current.ends_with('\n') {
        add.push('\n');
    }
    add.push_str(".omnex/\n");
    fs::OpenOptions::new().create(true).append(true).open(&file)?.write_all(add.as_bytes())?;
    Ok(())
}

/// Names under `.omnex/worktrees/` that git still has registered.
fn registered_worktree_names(root: &Path) -> Vec<String> {
    let list = git(root, &["worktree", "list", "--porcelain"]).unwrap_or_default();
    list.lines()
        .filter_map(|l| l.strip_prefix("worktree "))
        .filter_map(|p| {
            let p = p.replace('\\', "/");
            p.split_once("/.omnex/worktrees/").map(|(_, name)| name.trim_end_matches('/').to_string())
        })
        .collect()
}

/// First free name among `stem`, `stem-2`, `stem-3`, …
fn unique_slug(root: &Path, parent: &Path, stem: &str) -> AppResult<String> {
    let registered = registered_worktree_names(root);
    for n in 1..1000 {
        let candidate = if n == 1 { stem.to_string() } else { format!("{stem}-{n}") };
        let branch_ref = format!("refs/heads/{BRANCH_PREFIX}{candidate}");
        let taken = parent.join(&candidate).exists()
            || registered.iter().any(|r| r.eq_ignore_ascii_case(&candidate))
            || git_ok(root, &["show-ref", "--verify", "--quiet", &branch_ref]);
        if !taken {
            return Ok(candidate);
        }
    }
    Err(AppError::Invalid("Too many worktrees share this name. Remove some old ones, then try again.".into()))
}

/// Creates `<repo>/.omnex/worktrees/<slug>` on a new branch `omnex/<slug>`
/// starting at the repository's current HEAD.
pub fn worktree_add(repo: &Path, title: &str) -> AppResult<Worktree> {
    let root = top(repo)?;
    let base = head(&root)?;
    let base_branch = branch(&root);
    ensure_excluded(&root)?;
    let parent = root.join(".omnex").join("worktrees");
    let name = unique_slug(&root, &parent, &slug(title))?;
    let path = parent.join(&name);
    let branch_name = format!("{BRANCH_PREFIX}{name}");
    fs::create_dir_all(&parent)?;
    let path_str = path.to_string_lossy().into_owned();
    git(&root, &["worktree", "add", "-b", &branch_name, &path_str, &base])?;
    Ok(Worktree { path: path_str, branch: branch_name, base, base_branch, repo: root.to_string_lossy().into_owned() })
}

/// Removes a worktree folder and, when asked, its branch. Without `force` a
/// worktree with uncommitted changes, or a branch that was never merged, is kept.
pub fn worktree_remove(repo: &Path, path: &Path, delete_branch: Option<&str>, force: bool) -> AppResult<()> {
    let root = top(repo)?;
    if path.exists() {
        if !force && git(path, &["status", "--porcelain"]).is_ok_and(|s| !s.is_empty()) {
            return Err(AppError::Invalid(
                "This worktree has changes that are not committed. Remove it with force to discard them.".into(),
            ));
        }
        let target = plain_dir(path).to_string_lossy().into_owned();
        let mut args = vec!["worktree", "remove"];
        if force {
            args.push("--force");
        }
        args.push(&target);
        git(&root, &args)?;
    } else {
        // The folder is already gone; forget git's record of it.
        git(&root, &["worktree", "prune"])?;
    }
    if let Some(name) = delete_branch {
        check_arg(name, "branch name")?;
        let branch_ref = format!("refs/heads/{name}");
        if git_ok(&root, &["show-ref", "--verify", "--quiet", &branch_ref]) {
            let flag = if force { "-D" } else { "-d" };
            if let Err(e) = git(&root, &["branch", flag, name]) {
                if !force && e.to_string().contains("not fully merged") {
                    return Err(AppError::Invalid(format!(
                        "The branch {name} has commits that were never merged. Remove it with force to delete it anyway."
                    )));
                }
                return Err(e);
            }
        }
    }
    Ok(())
}
