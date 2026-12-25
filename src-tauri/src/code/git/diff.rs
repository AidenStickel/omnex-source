//! Diffs of a worktree, untracked files included.

use super::*;

/// What an untracked file holds.
pub(super) enum Content {
    Binary,
    Text(String),
}

/// Reads an untracked file; `None` when it vanished or is a folder.
fn read_untracked(root: &Path, rel: &str) -> Option<Content> {
    let full = on_disk(root, rel);
    let meta = fs::symlink_metadata(&full).ok()?;
    if meta.is_dir() {
        return None;
    }
    if !meta.is_file() || meta.len() > MAX_TEXT_BYTES {
        return Some(Content::Binary);
    }
    match fs::read(&full) {
        Ok(bytes) if bytes.iter().take(BINARY_SNIFF).any(|&b| b == 0) => Some(Content::Binary),
        Ok(bytes) => Some(Content::Text(String::from_utf8_lossy(&bytes).into_owned())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => Some(Content::Binary),
    }
}

/// Lines of a text file (keeping `\r`) and whether the last one lacks a newline.
fn text_lines(text: &str) -> (Vec<&str>, bool) {
    if text.is_empty() {
        return (Vec::new(), false);
    }
    (text.split_terminator('\n').collect(), !text.ends_with('\n'))
}

/// Converts a count to `u32`, saturating.
pub(super) fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// An untracked file shown as an added file.
pub(super) fn added_file(path: String, content: Content) -> FileDiff {
    let mut file = FileDiff {
        path,
        old_path: None,
        status: "added".into(),
        binary: false,
        adds: 0,
        dels: 0,
        hunks: Vec::new(),
    };
    match content {
        Content::Binary => file.binary = true,
        Content::Text(text) => {
            let (lines, no_eol) = text_lines(&text);
            if lines.is_empty() {
                return file;
            }
            let n = count(lines.len());
            // Build only what survives the per-file cap.
            let mut out: Vec<DiffLine> = lines
                .iter()
                .take(MAX_FILE_LINES + 1)
                .zip(1u32..)
                .map(|(s, i)| DiffLine { t: '+', old: None, new: Some(i), s: (*s).to_string() })
                .collect();
            if no_eol && lines.len() <= MAX_FILE_LINES {
                out.push(no_eol_line());
            }
            let header = if n == 1 { "@@ -0,0 +1 @@".to_string() } else { format!("@@ -0,0 +1,{n} @@") };
            file.adds = n;
            file.hunks.push(Hunk { header, old_start: 0, old_lines: 0, new_start: 1, new_lines: n, lines: out });
        }
    }
    file
}

/// Untracked, not ignored files, relative to the repository top, sorted.
fn untracked_paths(root: &Path) -> AppResult<Vec<String>> {
    let raw = git_raw(root, &["ls-files", "--others", "--exclude-standard", "--full-name", "-z"], None)?;
    let mut paths: Vec<String> = String::from_utf8_lossy(&raw)
        .split('\0')
        .filter(|p| !p.is_empty() && !p.ends_with('/'))
        .map(str::to_string)
        .collect();
    paths.sort();
    Ok(paths)
}

/// Every change in a worktree relative to `base`: committed and uncommitted
/// edits to tracked files plus untracked files (shown as added). Sorted by
/// path, at most [`MAX_FILES`] files and [`MAX_FILE_LINES`] lines per file.
pub fn diff(worktree: &Path, base: &str) -> AppResult<Vec<FileDiff>> {
    check_arg(base, "base commit")?;
    let root = top(worktree)?;
    let raw = git_raw(
        &root,
        &[
            "-c",
            "core.quotePath=false",
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "-U3",
            "-M",
            base,
            "--",
        ],
        None,
    )?;
    let mut files = parse_unified(&String::from_utf8_lossy(&raw));
    let mut untracked = untracked_paths(&root)?;
    // Only the first MAX_FILES untracked paths can survive the final cut.
    untracked.truncate(MAX_FILES);
    for rel in untracked {
        if let Some(content) = read_untracked(&root, &rel) {
            files.push(added_file(rel, content));
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.truncate(MAX_FILES);
    for file in &mut files {
        cut_lines(file, MAX_FILE_LINES);
    }
    Ok(files)
}

/// `(files, added lines, removed lines)` relative to `base`, untracked files included.
pub fn diff_stat(worktree: &Path, base: &str) -> AppResult<(u32, u32, u32)> {
    check_arg(base, "base commit")?;
    let root = top(worktree)?;
    let out = git(&root, &["diff", "--numstat", "--no-color", "--no-ext-diff", "-M", base, "--"])?;
    let (mut files, mut adds, mut dels) = (0u32, 0u32, 0u32);
    for line in out.lines().filter(|l| !l.trim().is_empty()) {
        let mut parts = line.split('\t');
        let num = |s: Option<&str>| s.and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
        files = files.saturating_add(1);
        adds = adds.saturating_add(num(parts.next()));
        dels = dels.saturating_add(num(parts.next()));
    }
    for rel in untracked_paths(&root)? {
        match read_untracked(&root, &rel) {
            Some(Content::Text(text)) => {
                files = files.saturating_add(1);
                adds = adds.saturating_add(count(text_lines(&text).0.len()));
            }
            Some(Content::Binary) => files = files.saturating_add(1),
            None => {}
        }
    }
    Ok((files, adds, dels))
}
