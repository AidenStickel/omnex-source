//! Commit, merge, push.

use super::*;

/// Stages everything and commits. Returns the new sha, or `None` when there
/// was nothing to commit.
pub fn commit_all(worktree: &Path, message: &str) -> AppResult<Option<String>> {
    let message = message.trim();
    if message.is_empty() {
        return Err(AppError::Invalid("Write a commit message first.".into()));
    }
    git(worktree, &["add", "-A"])?;
    if git_ok(worktree, &["diff", "--cached", "--quiet"]) {
        return Ok(None);
    }
    if !git_ok(worktree, &["var", "GIT_COMMITTER_IDENT"]) {
        return Err(AppError::Invalid(
            "Git does not know your name and email yet. Run git config --global user.name \"Your Name\" and \
             git config --global user.email \"you@example.com\", then try again."
                .into(),
        ));
    }
    git_raw(worktree, &["commit", "-q", "-F", "-"], Some(message.as_bytes()))?;
    head(worktree).map(Some)
}

/// Last segment of a forward-slash path.
fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// A one-line commit message built from the change set, for when no AI is
/// available. Example: "Update ChatPage.tsx and 2 other files".
pub fn default_commit_message(files: &[FileDiff]) -> String {
    let Some(mut main) = files.first() else { return "Update files".into() };
    for f in files {
        if f.adds.saturating_add(f.dels) > main.adds.saturating_add(main.dels) {
            main = f;
        }
    }
    let all = |status: &str| files.iter().all(|f| f.status == status);
    let verb = if all("added") {
        "Add"
    } else if all("deleted") {
        "Remove"
    } else if all("renamed") {
        "Rename"
    } else {
        "Update"
    };
    let name = file_name(&main.path);
    if files.len() == 1
        && main.status == "renamed"
        && let Some(old) = &main.old_path
    {
        return format!("Rename {} to {name}", file_name(old));
    }
    match files.len() - 1 {
        0 => format!("{verb} {name}"),
        1 => format!("{verb} {name} and 1 other file"),
        n => format!("{verb} {name} and {n} other files"),
    }
}

/// Merges `branch` into the repository's current branch with a merge commit.
/// 5.12: with `target`, refuses unless the main folder has exactly that branch
/// checked out (the branch the session started from), so the merge never lands
/// on a branch you switched to meanwhile.
/// Refuses when tracked files have uncommitted changes; a conflicting merge is
/// aborted and the conflicting files are named in the error.
pub fn merge_into(repo: &Path, branch_name: &str, target: Option<&str>) -> AppResult<String> {
    check_arg(branch_name, "branch name")?;
    let root = top(repo)?;
    let Some(current) = branch(&root) else {
        return Err(AppError::Invalid("The main folder is not on a branch. Check out a branch before merging.".into()));
    };
    if let Some(t) = target.filter(|t| *t != current) {
        return Err(AppError::Invalid(format!(
            "The main folder is on {current} now, but this session started from {t}. Check out {t} in {} and merge again, or keep the work as a branch.",
            root.display()
        )));
    }
    if current == branch_name {
        return Err(AppError::Invalid("A branch cannot be merged into itself.".into()));
    }
    let branch_ref = format!("refs/heads/{branch_name}");
    if !git_ok(&root, &["show-ref", "--verify", "--quiet", &branch_ref]) {
        return Err(AppError::Invalid(format!("The branch {branch_name} does not exist.")));
    }
    if !git(&root, &["status", "--porcelain", "--untracked-files=no"])?.is_empty() {
        return Err(AppError::Invalid(format!(
            "The main folder has uncommitted changes on {current}. Commit or stash them before merging."
        )));
    }
    let before = head(&root)?;
    if let Err(e) = git(&root, &["merge", "--no-ff", "--no-edit", branch_name]) {
        let conflicts = git(&root, &["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"])
            .unwrap_or_default();
        if git_ok(&root, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]) {
            let _ = git(&root, &["merge", "--abort"]);
        }
        let files: Vec<&str> = conflicts.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        if files.is_empty() {
            return Err(AppError::Invalid(format!("The merge did not run: {e}")));
        }
        return Err(AppError::Invalid(format!(
            "The merge stopped because these files conflict: {}. Nothing was changed.",
            files.join(", ")
        )));
    }
    let after = head(&root)?;
    if after == before {
        return Ok(format!("{current} already has every change from {branch_name}."));
    }
    let stat = git(&root, &["diff", "--shortstat", &before, &after]).unwrap_or_default();
    if stat.is_empty() {
        Ok(format!("Merged {branch_name} into {current}."))
    } else {
        Ok(format!("Merged {branch_name} into {current}: {stat}."))
    }
}

/// Pushes `branch` to `origin` and sets it as the upstream.
pub fn push(worktree: &Path, branch_name: &str) -> AppResult<()> {
    check_arg(branch_name, "branch name")?;
    if !git_ok(worktree, &["remote", "get-url", "origin"]) {
        return Err(AppError::Invalid("This repository has no remote named origin. Add one, then try again.".into()));
    }
    git(worktree, &["push", "-u", "origin", branch_name]).map(|_| ())
}
