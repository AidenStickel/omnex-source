//! Undo: whole files or single hunks back to the base commit.

use super::*;

/// True when `rel` exists in commit `base`.
fn exists_at(root: &Path, base: &str, rel: &str) -> bool {
    git_ok(root, &["cat-file", "-e", &format!("{base}:{rel}")])
}

/// Puts `rel` back to its content in `base` (working tree and index).
fn restore(root: &Path, base: &str, rel: &str) -> AppResult<()> {
    git(root, &["checkout", base, "--", rel]).map(|_| ())
}

/// Removes now-empty folders above `file`, stopping at `root`.
fn prune_empty_dirs(root: &Path, file: &Path) {
    let mut dir = file.parent();
    while let Some(d) = dir {
        if d == root || !d.starts_with(root) || fs::remove_dir(d).is_err() {
            break;
        }
        dir = d.parent();
    }
}

/// Deletes a file from disk and from the index.
fn remove_path(root: &Path, rel: &str) -> AppResult<()> {
    let full = on_disk(root, rel);
    match fs::symlink_metadata(&full) {
        Ok(meta) if meta.is_dir() => {
            return Err(AppError::Invalid("That path is a folder, not a file.".into()));
        }
        Ok(_) => fs::remove_file(&full)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    git(root, &["rm", "--cached", "-q", "--ignore-unmatch", "--", rel])?;
    prune_empty_dirs(root, &full);
    Ok(())
}

/// The `(old, new)` names of a rename relative to `base` that involves `rel`.
fn find_rename(root: &Path, base: &str, rel: &str) -> AppResult<Option<(String, String)>> {
    let raw = git_raw(
        root,
        &["-c", "core.quotePath=false", "diff", "--name-status", "-z", "-M", "--no-ext-diff", base, "--"],
        None,
    )?;
    let text = String::from_utf8_lossy(&raw);
    let mut parts = text.split('\0').filter(|p| !p.is_empty());
    while let Some(status) = parts.next() {
        if status.starts_with('R') || status.starts_with('C') {
            let (Some(old), Some(new)) = (parts.next(), parts.next()) else { break };
            if status.starts_with('R') && (old == rel || new == rel) {
                return Ok(Some((old.to_string(), new.to_string())));
            }
        } else if parts.next().is_none() {
            break;
        }
    }
    Ok(None)
}

/// Undoes every change to one file relative to `base`. A file that did not
/// exist at `base` is deleted; a renamed file gets its old name back.
pub fn revert_file(worktree: &Path, base: &str, path: &str) -> AppResult<()> {
    check_arg(base, "base commit")?;
    let root = top(worktree)?;
    let rel = rel_path(path)?;
    if let Some((old, new)) = find_rename(&root, base, &rel)? {
        restore(&root, base, &old)?;
        return remove_path(&root, &new);
    }
    if exists_at(&root, base, &rel) { restore(&root, base, &rel) } else { remove_path(&root, &rel) }
}

/// A file name for a patch header, C-quoted the way git does when needed.
pub(super) fn patch_name(prefix: &str, rel: &str) -> String {
    let full = format!("{prefix}{rel}");
    if !full.chars().any(|c| c == '"' || c == '\\' || c.is_control()) {
        return full;
    }
    let mut out = String::from("\"");
    for c in full.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            c if c.is_control() => {
                for b in c.to_string().bytes() {
                    out.push_str(&format!("\\{b:03o}"));
                }
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// git ends `---`/`+++` names that contain spaces with a tab.
fn name_end(name: &str) -> &'static str {
    if !name.starts_with('"') && name.contains(' ') { "\t" } else { "" }
}

/// File mode recorded for `rel` in the index or HEAD, `100644` when unknown.
fn file_mode(root: &Path, rel: &str) -> String {
    for args in [["ls-files", "-s", "--", rel], ["ls-tree", "HEAD", "--", rel]] {
        if let Ok(out) = git(root, &args)
            && let Some(mode) = out.split_whitespace().next()
            && mode.len() == 6
            && mode.bytes().all(|b| b.is_ascii_digit())
        {
            return mode.to_string();
        }
    }
    "100644".into()
}

/// A patch holding just `hunk` of a file at `rel`.
pub(super) fn hunk_patch(rel: &str, status: &str, mode: &str, hunk: &Hunk) -> String {
    let a = patch_name("a/", rel);
    let b = patch_name("b/", rel);
    let mut p = format!("diff --git {a} {b}\n");
    match status {
        "added" => p.push_str(&format!("new file mode 100644\n--- /dev/null\n+++ {b}{}\n", name_end(&b))),
        "deleted" => p.push_str(&format!("deleted file mode {mode}\n--- {a}{}\n+++ /dev/null\n", name_end(&a))),
        _ => p.push_str(&format!("--- {a}{}\n+++ {b}{}\n", name_end(&a), name_end(&b))),
    }
    p.push_str(&format!("@@ -{},{} +{},{} @@\n", hunk.old_start, hunk.old_lines, hunk.new_start, hunk.new_lines));
    for line in &hunk.lines {
        if line.t == NO_EOL {
            p.push_str("\\ No newline at end of file\n");
        } else {
            p.push(line.t);
            p.push_str(&line.s);
            p.push('\n');
        }
    }
    p
}

/// True when the hunk's lines add up to the counts in its header.
pub(super) fn hunk_is_whole(hunk: &Hunk) -> bool {
    let (mut old, mut new) = (0u32, 0u32);
    for line in &hunk.lines {
        match line.t {
            ' ' => {
                old += 1;
                new += 1;
            }
            '-' => old += 1,
            '+' => new += 1,
            NO_EOL => {}
            _ => return false,
        }
    }
    old == hunk.old_lines && new == hunk.new_lines
}

/// Undoes one hunk of `file` in the working tree (`git apply -R`). For an
/// added file with a single hunk the file is simply deleted.
pub fn revert_hunk(worktree: &Path, file: &FileDiff, hunk_index: usize) -> AppResult<()> {
    let Some(hunk) = file.hunks.get(hunk_index) else {
        return Err(AppError::Invalid("That change is no longer in the diff. Refresh and try again.".into()));
    };
    if file.binary {
        return Err(AppError::Invalid("Binary files can only be undone as a whole file.".into()));
    }
    if hunk.lines.iter().any(is_cut_marker) {
        return Err(AppError::Invalid(
            "This change is too large to undo in parts. Undo the whole file instead.".into(),
        ));
    }
    let root = top(worktree)?;
    let rel = rel_path(&file.path)?;
    if file.status == "added" && file.hunks.len() == 1 {
        return remove_path(&root, &rel);
    }
    if !hunk_is_whole(hunk) {
        return Err(AppError::Invalid(STALE.into()));
    }
    let mode = if file.status == "deleted" { file_mode(&root, &rel) } else { "100644".into() };
    let patch = hunk_patch(&rel, &file.status, &mode, hunk);
    git_raw(&root, &["apply", "-R", "--whitespace=nowarn", "-"], Some(patch.as_bytes()))
        .map_err(|_| AppError::Invalid(STALE.into()))?;
    if file.status == "deleted" {
        // Track the restored file again so it does not show up as untracked.
        git(&root, &["add", "--", &rel])?;
    }
    Ok(())
}
