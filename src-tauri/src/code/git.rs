//! Git and GitHub helpers for the Code page.
//!
//! Every agent session works in its own git worktree at
//! `<repo>/.omnex/worktrees/<slug>` on branch `omnex/<slug>`. This module
//! creates and removes those worktrees, turns their changes into a structured
//! diff, undoes whole files or single hunks, commits, merges back, pushes and
//! talks to GitHub through the `gh` CLI. Everything is synchronous and shells
//! out to the `git` and `gh` command-line tools.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};

/// Most files [`diff`] returns.
pub const MAX_FILES: usize = 400;
/// Most diff lines kept for one file before it is cut short.
pub const MAX_FILE_LINES: usize = 3000;
/// Text of the last line of a file whose diff was cut short.
pub const TRUNCATED: &str = "… (diff truncated)";
/// `DiffLine::t` of the marker that stands for git's "\ No newline at end of file".
pub const NO_EOL: char = '\\';
/// Untracked files larger than this are listed as binary.
const MAX_TEXT_BYTES: u64 = 1024 * 1024;
/// How much of a file is checked for NUL bytes to decide it is binary.
const BINARY_SNIFF: usize = 8 * 1024;
/// Prefix of every branch Omnex creates.
const BRANCH_PREFIX: &str = "omnex/";

const GIT_MISSING: &str = "Git is not installed or not on the PATH. Install Git, then try again.";
const GH_MISSING: &str = "Install the GitHub CLI (gh) and sign in to open pull requests.";
const NOT_A_REPO: &str = "This folder is not a git repository.";
const STALE: &str = "This change no longer matches the file. Refresh the diff and try again.";

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

/// A worktree Omnex created for one task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    /// Folder of the worktree.
    pub path: String,
    /// Branch checked out in it, `omnex/<slug>`.
    pub branch: String,
    /// Commit the worktree started from.
    pub base: String,
    /// Branch the main folder was on when the worktree was made.
    pub base_branch: Option<String>,
    /// Top folder of the main repository.
    pub repo: String,
}

/// One line of a hunk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    /// `' '` context, `'+'` added, `'-'` removed, or [`NO_EOL`] for git's
    /// "\ No newline at end of file" marker (which has no line numbers).
    pub t: char,
    /// Line number in the old file.
    pub old: Option<u32>,
    /// Line number in the new file.
    pub new: Option<u32>,
    /// Text without the leading marker. A trailing `\r` of CRLF files is kept
    /// so a hunk can be undone exactly.
    pub s: String,
}

/// One `@@` block of a file diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    /// The full `@@ -a,b +c,d @@ heading` line.
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

/// All changes to one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    /// Path relative to the repository, with forward slashes.
    pub path: String,
    /// Previous path when the file was renamed.
    pub old_path: Option<String>,
    /// `"added"`, `"modified"`, `"deleted"` or `"renamed"`.
    pub status: String,
    pub binary: bool,
    pub adds: u32,
    pub dels: u32,
    pub hunks: Vec<Hunk>,
}

/// A pull request as the Code page shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrInfo {
    pub number: u64,
    pub url: String,
    /// `OPEN`, `CLOSED` or `MERGED`.
    pub state: String,
    pub is_draft: bool,
    pub checks: Vec<Check>,
    /// `MERGEABLE`, `CONFLICTING` or `UNKNOWN`.
    pub mergeable: Option<String>,
    /// Number of conversation comments on the pull request.
    pub review_comments: u32,
}

/// One CI check or commit status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub name: String,
    /// `"pending"`, `"pass"`, `"fail"` or `"skipped"`.
    pub status: String,
    pub url: Option<String>,
    /// GitHub Actions run id, when the check links to one.
    pub run_id: Option<u64>,
}

/// An inline review comment on a pull request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewComment {
    pub id: u64,
    pub author: String,
    pub body: String,
    pub path: Option<String>,
    pub line: Option<u64>,
    pub url: String,
}

// ---------------------------------------------------------------------------
// Running git and gh
// ---------------------------------------------------------------------------

/// Keeps a spawned tool from flashing a console window on Windows.
#[cfg_attr(not(windows), allow(unused_variables))]
fn hidden(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
}

/// Runs `cmd` to completion, feeding `input` on stdin when given.
fn exec(cmd: &mut Command, input: Option<&[u8]>) -> std::io::Result<Output> {
    hidden(cmd);
    cmd.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    // Write stdin on its own thread so a chatty tool can never deadlock us.
    let feeder = match (input, child.stdin.take()) {
        (Some(data), Some(mut stdin)) => {
            let data = data.to_vec();
            Some(std::thread::spawn(move || {
                // A tool may exit without reading everything; that is not an error here.
                let _ = stdin.write_all(&data);
            }))
        }
        _ => None,
    };
    let output = child.wait_with_output();
    if let Some(feeder) = feeder {
        let _ = feeder.join();
    }
    output
}

/// First `max` characters of `s`, trimmed.
fn clip(s: &str, max: usize) -> String {
    s.trim().chars().take(max).collect::<String>().trim_end().to_string()
}

/// Error for a tool that ran and failed: its stderr (or stdout), clipped.
fn failure(tool: &str, out: &Output) -> AppError {
    let stderr = String::from_utf8_lossy(&out.stderr);
    let text = if stderr.trim().is_empty() { String::from_utf8_lossy(&out.stdout) } else { stderr };
    if !text.trim().is_empty() {
        return AppError::Invalid(clip(&text, 400));
    }
    match out.status.code() {
        Some(code) => AppError::Invalid(format!("{tool} stopped with exit code {code}.")),
        None => AppError::Invalid(format!("{tool} was stopped before it finished.")),
    }
}

/// Maps "program not found" to a friendly message and keeps other IO errors.
fn spawn_error(e: std::io::Error, missing: &str) -> AppError {
    if e.kind() == std::io::ErrorKind::NotFound {
        AppError::Invalid(missing.to_string())
    } else {
        AppError::Io(e)
    }
}

/// Drops the `\\?\` prefix of canonical Windows paths, which git does not understand.
fn plain_dir(dir: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let s = dir.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\")
            && !rest.starts_with("UNC\\")
        {
            return PathBuf::from(rest);
        }
    }
    dir.to_path_buf()
}

/// `git -C dir <args>` with prompts off and literal pathspecs.
fn git_command(dir: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(plain_dir(dir))
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        // File names such as `[id].tsx` must never act as glob patterns.
        .env("GIT_LITERAL_PATHSPECS", "1");
    cmd
}

/// Runs git and returns its raw stdout.
fn git_raw(dir: &Path, args: &[&str], input: Option<&[u8]>) -> AppResult<Vec<u8>> {
    let out = exec(&mut git_command(dir, args), input).map_err(|e| spawn_error(e, GIT_MISSING))?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        Err(failure("Git", &out))
    }
}

/// Runs `git -C dir <args>` and returns trimmed stdout; a failure becomes
/// `AppError::Invalid` carrying git's own message (first 400 characters).
pub fn git(dir: &Path, args: &[&str]) -> AppResult<String> {
    git_raw(dir, args, None).map(|b| String::from_utf8_lossy(&b).trim().to_string())
}

/// True when `git -C dir <args>` exits successfully.
pub fn git_ok(dir: &Path, args: &[&str]) -> bool {
    exec(&mut git_command(dir, args), None).is_ok_and(|o| o.status.success())
}

/// Places to look for `gh`, in order. A GUI app may start with a short or
/// stale PATH, so the usual install locations are tried as well.
#[cfg(target_os = "macos")]
const GH_PROGRAMS: &[&str] = &["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"];
#[cfg(windows)]
const GH_PROGRAMS: &[&str] = &["gh", r"C:\Program Files\GitHub CLI\gh.exe"];
#[cfg(not(any(target_os = "macos", windows)))]
const GH_PROGRAMS: &[&str] = &["gh"];

/// Runs the GitHub CLI in `dir` and returns trimmed stdout.
fn gh(dir: &Path, args: &[&str], input: Option<&[u8]>) -> AppResult<String> {
    let dir = plain_dir(dir);
    if !dir.is_dir() {
        return Err(AppError::Invalid("This folder does not exist.".into()));
    }
    for program in GH_PROGRAMS {
        let mut cmd = Command::new(program);
        cmd.current_dir(&dir)
            .args(args)
            .env("GH_PROMPT_DISABLED", "1")
            .env("GH_NO_UPDATE_NOTIFIER", "1")
            .env("NO_COLOR", "1")
            .env("GIT_TERMINAL_PROMPT", "0");
        match exec(&mut cmd, input) {
            Ok(out) if out.status.success() => return Ok(String::from_utf8_lossy(&out.stdout).trim().to_string()),
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr);
                if stderr.contains("gh auth login") {
                    return Err(AppError::Invalid(
                        "Sign in to GitHub first: run \"gh auth login\" in a terminal, then try again.".into(),
                    ));
                }
                return Err(failure("The GitHub CLI", &out));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(AppError::Io(e)),
        }
    }
    Err(AppError::Invalid(GH_MISSING.into()))
}

/// Rejects values that git or gh could read as an option or that hold control characters.
fn check_arg(value: &str, what: &str) -> AppResult<()> {
    if value.is_empty() || value.starts_with('-') || value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::Invalid(format!("That {what} is not valid.")));
    }
    Ok(())
}

/// Normalizes a repo-relative path to forward slashes and refuses anything
/// that could point outside the worktree.
fn rel_path(path: &str) -> AppResult<String> {
    let norm = if cfg!(windows) { path.replace('\\', "/") } else { path.to_string() };
    let parts: Vec<&str> = norm.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    let outside = norm.starts_with('/')
        || parts.is_empty()
        || parts.iter().any(|p| *p == ".." || (cfg!(windows) && p.contains(':')));
    if outside {
        return Err(AppError::Invalid("That file path is not inside the worktree.".into()));
    }
    Ok(parts.join("/"))
}

/// Joins a checked, forward-slash relative path onto `root` using OS separators.
fn on_disk(root: &Path, rel: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    path.extend(rel.split('/').filter(|p| !p.is_empty()));
    path
}

/// Turns git's forward-slash output into a native path.
fn os_path(s: &str) -> PathBuf {
    if cfg!(windows) { PathBuf::from(s.replace('/', "\\")) } else { PathBuf::from(s) }
}

// ---------------------------------------------------------------------------
// Repository basics
// ---------------------------------------------------------------------------

/// Top folder of the repository that contains `dir`.
pub fn repo_root(dir: &Path) -> Option<PathBuf> {
    git(dir, &["rev-parse", "--show-toplevel"]).ok().filter(|s| !s.is_empty()).map(|s| os_path(&s))
}

/// The error to show when `dir` is not inside a repository (or git is missing).
fn no_repo_error() -> AppError {
    if git_ok(Path::new("."), &["--version"]) {
        AppError::Invalid(NOT_A_REPO.into())
    } else {
        AppError::Invalid(GIT_MISSING.into())
    }
}

/// Like [`repo_root`], but with a friendly error.
fn top(dir: &Path) -> AppResult<PathBuf> {
    repo_root(dir).ok_or_else(no_repo_error)
}

/// Commit sha of HEAD.
pub fn head(dir: &Path) -> AppResult<String> {
    match git(dir, &["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]) {
        Ok(sha) if !sha.is_empty() => Ok(sha),
        _ if repo_root(dir).is_none() => Err(no_repo_error()),
        _ => Err(AppError::Invalid(
            "This repository has no commits yet. Make a first commit, then try again.".into(),
        )),
    }
}

/// Name of the current branch, or `None` when HEAD is detached.
pub fn branch(dir: &Path) -> Option<String> {
    git(dir, &["symbolic-ref", "--quiet", "--short", "HEAD"]).ok().filter(|s| !s.is_empty())
}

/// Folder- and branch-safe name for a task: lowercase ASCII words joined with
/// `-`, at most 40 characters, `"task"` when nothing usable is left.
pub fn slug(title: &str) -> String {
    let mut out = String::new();
    for word in title.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        if !out.is_empty() {
            out.push('-');
        }
        out.push_str(&word.to_ascii_lowercase());
        if out.len() >= 40 {
            break;
        }
    }
    out.truncate(40); // ASCII only, so any byte index is a character boundary
    let out = out.trim_end_matches('-');
    if out.is_empty() {
        return "task".into();
    }
    // Windows cannot create folders with these device names.
    const RESERVED: [&str; 22] = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1",
        "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    if RESERVED.contains(&out) { format!("{out}-task") } else { out.to_string() }
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Diff parsing
// ---------------------------------------------------------------------------

/// Header facts collected for one file while parsing.
#[derive(Default)]
struct Pending {
    hdr_a: Option<String>,
    hdr_b: Option<String>,
    /// `Some(None)` means `--- /dev/null`.
    minus: Option<Option<String>>,
    /// `Some(None)` means `+++ /dev/null`.
    plus: Option<Option<String>>,
    rename_from: Option<String>,
    rename_to: Option<String>,
    copy_to: Option<String>,
    new_file: bool,
    deleted: bool,
    binary: bool,
    adds: u32,
    dels: u32,
    hunks: Vec<Hunk>,
}

impl Pending {
    /// Decides the file's path and status from everything seen.
    fn into_file(self) -> Option<FileDiff> {
        let minus_null = matches!(self.minus, Some(None));
        let plus_null = matches!(self.plus, Some(None));
        let minus = self.minus.flatten();
        let plus = self.plus.flatten();
        let (status, path, old_path) = match (self.rename_from, self.rename_to) {
            (Some(from), Some(to)) => ("renamed", to, Some(from)),
            _ if self.new_file || self.copy_to.is_some() || (minus_null && !plus_null) => {
                ("added", plus.or(self.copy_to).or(self.hdr_b)?, None)
            }
            _ if self.deleted || plus_null => ("deleted", minus.or(self.hdr_a)?, None),
            _ => ("modified", plus.or(minus).or(self.hdr_b).or(self.hdr_a)?, None),
        };
        if path.is_empty() {
            return None;
        }
        Some(FileDiff {
            path,
            old_path,
            status: status.into(),
            binary: self.binary,
            adds: self.adds,
            dels: self.dels,
            hunks: self.hunks,
        })
    }
}

fn hunk_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@").expect("valid regex"))
}

/// Parses an `@@ -a,b +c,d @@` line into an empty hunk.
fn hunk_header(line: &str) -> Option<Hunk> {
    let caps = hunk_re().captures(line)?;
    let num = |i: usize| -> Option<u32> {
        match caps.get(i) {
            Some(m) => m.as_str().parse().ok(),
            None => Some(1),
        }
    };
    Some(Hunk {
        header: line.to_string(),
        old_start: num(1)?,
        old_lines: num(2)?,
        new_start: num(3)?,
        new_lines: num(4)?,
        lines: Vec::new(),
    })
}

/// Reads a C-style quoted name as git writes it. Returns the text and what
/// follows the closing quote.
fn unquote(s: &str) -> Option<(String, &str)> {
    let body = s.strip_prefix('"')?;
    let bytes = body.as_bytes();
    let mut out: Vec<u8> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => return Some((String::from_utf8_lossy(&out).into_owned(), &body[i + 1..])),
            b'\\' if i + 1 < bytes.len() => {
                let c = bytes[i + 1];
                i += 2;
                match c {
                    b'n' => out.push(b'\n'),
                    b't' => out.push(b'\t'),
                    b'r' => out.push(b'\r'),
                    b'a' => out.push(7),
                    b'b' => out.push(8),
                    b'f' => out.push(12),
                    b'v' => out.push(11),
                    b'0'..=b'7' => {
                        let mut value = u32::from(c - b'0');
                        let mut digits = 1;
                        while digits < 3 && i < bytes.len() && (b'0'..=b'7').contains(&bytes[i]) {
                            value = value * 8 + u32::from(bytes[i] - b'0');
                            i += 1;
                            digits += 1;
                        }
                        out.push((value & 0xff) as u8);
                    }
                    other => out.push(other),
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    None
}

/// Strips `prefix` from `s` when present.
fn without(s: String, prefix: &str) -> String {
    match s.strip_prefix(prefix) {
        Some(rest) => rest.to_string(),
        None => s,
    }
}

/// Old and new names from the rest of a `diff --git ` line.
fn git_header_paths(rest: &str) -> (Option<String>, Option<String>) {
    let rest = rest.trim_end_matches('\r');
    if rest.starts_with('"') {
        let Some((a, tail)) = unquote(rest) else { return (None, None) };
        let tail = tail.trim_start();
        let b = if tail.starts_with('"') { unquote(tail).map(|(b, _)| b) } else { Some(tail.to_string()) };
        return (Some(without(a, "a/")), b.map(|b| without(b, "b/")));
    }
    if rest.ends_with('"')
        && let Some(i) = rest.find(" \"")
    {
        let b = unquote(&rest[i + 1..]).map(|(b, _)| without(b, "b/"));
        return (Some(without(rest[..i].to_string(), "a/")), b);
    }
    let Some(body) = rest.strip_prefix("a/") else { return (None, None) };
    // Same name on both sides: "a/NAME b/NAME", even when NAME has spaces.
    if body.len() >= 3 && (body.len() - 3) % 2 == 0 {
        let n = (body.len() - 3) / 2;
        if let (Some(x), Some(" b/"), Some(y)) = (body.get(..n), body.get(n..n + 3), body.get(n + 3..))
            && x == y
        {
            return (Some(x.to_string()), Some(y.to_string()));
        }
    }
    match body.split_once(" b/") {
        Some((a, b)) => (Some(a.to_string()), Some(b.to_string())),
        None => (None, None),
    }
}

/// Path from a `--- ` or `+++ ` line; `None` for `/dev/null`.
fn marker_path(s: &str, prefix: &str) -> Option<String> {
    let s = s.trim_end_matches('\r');
    let name = if s.starts_with('"') {
        unquote(s).map(|(n, _)| n).unwrap_or_default()
    } else {
        // git appends a tab after names that contain spaces.
        s.split('\t').next().unwrap_or_default().to_string()
    };
    if name == "/dev/null" { None } else { Some(without(name, prefix)) }
}

/// Path from a `rename from`/`rename to` line (no a/ or b/ prefix).
fn plain_path(s: &str) -> String {
    let s = s.trim_end_matches('\r');
    if s.starts_with('"') { unquote(s).map(|(n, _)| n).unwrap_or_default() } else { s.to_string() }
}

/// The marker line for "\ No newline at end of file".
fn no_eol_line() -> DiffLine {
    DiffLine { t: NO_EOL, old: None, new: None, s: "No newline at end of file".into() }
}

/// Parses `git diff` output into one [`FileDiff`] per file. Handles new,
/// deleted, renamed and binary files, the "\ No newline at end of file"
/// marker, quoted paths and paths with spaces. Never panics on odd input.
pub fn parse_unified(text: &str) -> Vec<FileDiff> {
    let mut files = Vec::new();
    let mut cur: Option<Pending> = None;
    let mut left = (0u32, 0u32); // old and new lines still expected in the open hunk
    let mut at = (0u32, 0u32); // next old and new line numbers

    for line in text.split_terminator('\n') {
        if let Some(rest) = line.strip_prefix("diff --git ") {
            if let Some(done) = cur.take().and_then(Pending::into_file) {
                files.push(done);
            }
            let (a, b) = git_header_paths(rest);
            cur = Some(Pending { hdr_a: a, hdr_b: b, ..Pending::default() });
            left = (0, 0);
            continue;
        }

        let first = line.as_bytes().first().copied();
        if left != (0, 0) && matches!(first, None | Some(b' ' | b'+' | b'-')) {
            let s = line.get(1..).unwrap_or_default().to_string();
            let dl = match first {
                Some(b'+') => {
                    let d = DiffLine { t: '+', old: None, new: Some(at.1), s };
                    at.1 = at.1.saturating_add(1);
                    left.1 = left.1.saturating_sub(1);
                    d
                }
                Some(b'-') => {
                    let d = DiffLine { t: '-', old: Some(at.0), new: None, s };
                    at.0 = at.0.saturating_add(1);
                    left.0 = left.0.saturating_sub(1);
                    d
                }
                _ => {
                    let d = DiffLine { t: ' ', old: Some(at.0), new: Some(at.1), s };
                    at = (at.0.saturating_add(1), at.1.saturating_add(1));
                    left = (left.0.saturating_sub(1), left.1.saturating_sub(1));
                    d
                }
            };
            if let Some(p) = cur.as_mut() {
                match dl.t {
                    '+' => p.adds = p.adds.saturating_add(1),
                    '-' => p.dels = p.dels.saturating_add(1),
                    _ => {}
                }
                if let Some(h) = p.hunks.last_mut() {
                    h.lines.push(dl);
                }
            }
            continue;
        }

        if first == Some(b'\\') {
            if let Some(h) = cur.as_mut().and_then(|p| p.hunks.last_mut()) {
                h.lines.push(no_eol_line());
            }
            continue;
        }

        let l = line.trim_end_matches('\r');
        // A plain unified diff (no "diff --git" line) starts each file with "--- ".
        if l.starts_with("--- ") && cur.as_ref().is_none_or(|p| !p.hunks.is_empty() || p.minus.is_some()) {
            if let Some(done) = cur.take().and_then(Pending::into_file) {
                files.push(done);
            }
            cur = Some(Pending::default());
        }
        let Some(p) = cur.as_mut() else { continue };

        if let Some(h) = hunk_header(l) {
            left = (h.old_lines, h.new_lines);
            at = (h.old_start, h.new_start);
            p.hunks.push(h);
        } else if let Some(r) = l.strip_prefix("--- ") {
            p.minus = Some(marker_path(r, "a/"));
        } else if let Some(r) = l.strip_prefix("+++ ") {
            p.plus = Some(marker_path(r, "b/"));
        } else if l.starts_with("new file mode") {
            p.new_file = true;
        } else if l.starts_with("deleted file mode") {
            p.deleted = true;
        } else if let Some(r) = l.strip_prefix("rename from ") {
            p.rename_from = Some(plain_path(r));
        } else if let Some(r) = l.strip_prefix("rename to ") {
            p.rename_to = Some(plain_path(r));
        } else if let Some(r) = l.strip_prefix("copy to ") {
            p.copy_to = Some(plain_path(r));
        } else if l.starts_with("Binary files ") || l == "GIT binary patch" {
            p.binary = true;
        }
    }
    if let Some(done) = cur.take().and_then(Pending::into_file) {
        files.push(done);
    }
    files
}

/// True for the marker line added when a file's diff was cut short.
fn is_cut_marker(l: &DiffLine) -> bool {
    l.t == ' ' && l.old.is_none() && l.new.is_none() && l.s == TRUNCATED
}

/// Keeps at most `max` diff lines of a file and marks the cut.
fn cut_lines(file: &mut FileDiff, max: usize) {
    let mut seen = 0usize;
    let mut cut = None;
    for (i, h) in file.hunks.iter().enumerate() {
        if seen + h.lines.len() > max {
            cut = Some((i, max - seen));
            break;
        }
        seen += h.lines.len();
    }
    let Some((i, keep)) = cut else { return };
    file.hunks.truncate(i + 1);
    if let Some(h) = file.hunks.get_mut(i) {
        h.lines.truncate(keep);
        h.lines.push(DiffLine { t: ' ', old: None, new: None, s: TRUNCATED.into() });
    }
}

// ---------------------------------------------------------------------------
// Diffs of a worktree
// ---------------------------------------------------------------------------

/// What an untracked file holds.
enum Content {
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
fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// An untracked file shown as an added file.
fn added_file(path: String, content: Content) -> FileDiff {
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

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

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
fn patch_name(prefix: &str, rel: &str) -> String {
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
fn hunk_patch(rel: &str, status: &str, mode: &str, hunk: &Hunk) -> String {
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
fn hunk_is_whole(hunk: &Hunk) -> bool {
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

// ---------------------------------------------------------------------------
// Commit, merge, push
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// GitHub (gh CLI)
// ---------------------------------------------------------------------------

/// Opens a pull request from the worktree's current branch and returns its
/// URL. The branch must already be pushed (see [`push`]).
pub fn pr_create(
    worktree: &Path,
    title: &str,
    body: &str,
    base_branch: Option<&str>,
    draft: bool,
) -> AppResult<String> {
    let title = title.trim();
    if title.is_empty() {
        return Err(AppError::Invalid("Give the pull request a title.".into()));
    }
    let Some(head_branch) = branch(worktree) else {
        return Err(AppError::Invalid("This worktree is not on a branch, so there is nothing to open a pull request from.".into()));
    };
    if let Some(base) = base_branch {
        check_arg(base, "base branch")?;
    }
    // `--flag=value` keeps a title that starts with "-" from reading as a flag.
    let title_arg = format!("--title={title}");
    let head_arg = format!("--head={head_branch}");
    let base_arg = base_branch.map(|b| format!("--base={b}"));
    let mut args = vec!["pr", "create", title_arg.as_str(), "--body-file", "-", head_arg.as_str()];
    if let Some(base) = &base_arg {
        args.push(base);
    }
    if draft {
        args.push("--draft");
    }
    let out = gh(worktree, &args, Some(body.as_bytes()))?;
    let url = out.lines().rev().map(str::trim).find(|l| l.starts_with("http")).unwrap_or(out.trim());
    Ok(url.to_string())
}

fn run_id_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"/actions/runs/(\d+)").expect("valid regex"))
}

/// State of a check run from its status and conclusion.
fn run_state(status: &str, conclusion: &str) -> &'static str {
    if !status.is_empty() && !status.eq_ignore_ascii_case("COMPLETED") {
        return "pending";
    }
    match conclusion.to_ascii_uppercase().as_str() {
        "SUCCESS" => "pass",
        "NEUTRAL" | "SKIPPED" | "STALE" => "skipped",
        "" => "pending",
        _ => "fail",
    }
}

/// State of a commit status context.
fn context_state(state: &str) -> &'static str {
    match state.to_ascii_uppercase().as_str() {
        "SUCCESS" => "pass",
        "FAILURE" | "ERROR" => "fail",
        _ => "pending",
    }
}

/// Maps a `statusCheckRollup` array (CheckRun and StatusContext entries) to checks.
pub fn parse_checks(rollup: &Value) -> Vec<Check> {
    let Some(items) = rollup.as_array() else { return Vec::new() };
    items
        .iter()
        .filter(|item| item.is_object())
        .map(|item| {
            let text = |k: &str| item.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
            let is_context = item["__typename"].as_str() == Some("StatusContext")
                || (item.get("context").is_some() && item.get("name").is_none());
            let (name, status, url) = if is_context {
                (text("context"), context_state(&text("state")), text("targetUrl"))
            } else {
                (text("name"), run_state(&text("status"), &text("conclusion")), text("detailsUrl"))
            };
            let url = (!url.is_empty()).then_some(url);
            let run_id = url
                .as_deref()
                .and_then(|u| run_id_re().captures(u))
                .and_then(|c| c.get(1))
                .and_then(|m| m.as_str().parse().ok());
            Check {
                name: if name.is_empty() { "Unnamed check".into() } else { name },
                status: status.into(),
                url,
                run_id,
            }
        })
        .collect()
}

/// Builds [`PrInfo`] from `gh pr view --json` output.
fn pr_info(v: &Value) -> PrInfo {
    let text = |k: &str| v[k].as_str().unwrap_or_default().to_string();
    PrInfo {
        number: v["number"].as_u64().unwrap_or(0),
        url: text("url"),
        state: text("state"),
        is_draft: v["isDraft"].as_bool().unwrap_or(false),
        checks: parse_checks(&v["statusCheckRollup"]),
        mergeable: v["mergeable"].as_str().filter(|s| !s.is_empty()).map(str::to_string),
        review_comments: v["comments"].as_array().map_or(0, |a| count(a.len())),
    }
}

/// Reads one pull request with its checks.
pub fn pr_view(worktree: &Path, number_or_url: &str) -> AppResult<PrInfo> {
    check_arg(number_or_url, "pull request")?;
    let out = gh(
        worktree,
        &[
            "pr",
            "view",
            number_or_url,
            "--json",
            "number,url,state,isDraft,mergeable,statusCheckRollup,reviewDecision,comments",
        ],
        None,
    )?;
    let v: Value = serde_json::from_str(&out)
        .map_err(|_| AppError::Invalid("GitHub sent a reply that Omnex could not read.".into()))?;
    Ok(pr_info(&v))
}

/// Marks a draft pull request as ready for review.
pub fn pr_ready(worktree: &Path, n: &str) -> AppResult<()> {
    check_arg(n, "pull request")?;
    gh(worktree, &["pr", "ready", n], None).map(|_| ())
}

/// Squash-merges a pull request and deletes its branch; with `auto` the merge
/// waits for required checks.
pub fn pr_merge(worktree: &Path, n: &str, auto: bool) -> AppResult<()> {
    check_arg(n, "pull request")?;
    let mut args = vec!["pr", "merge", n, "--squash", "--delete-branch"];
    if auto {
        args.push("--auto");
    }
    match gh(worktree, &args, None) {
        Ok(_) => Ok(()),
        Err(e) => {
            // gh merges first and tidies local branches after; in a worktree the
            // tidy step can fail although the merge itself went through.
            let merged = !auto
                && gh(worktree, &["pr", "view", n, "--json", "state", "--jq", ".state"], None)
                    .is_ok_and(|s| s.trim() == "MERGED");
            if merged { Ok(()) } else { Err(e) }
        }
    }
}

/// 5.12: closes a pull request without merging and deletes its branch on GitHub (Discard).
pub fn pr_close(worktree: &Path, n: &str) -> AppResult<()> {
    check_arg(n, "pull request")?;
    gh(worktree, &["pr", "close", n, "--delete-branch"], None).map(|_| ())
}

/// The last 150 lines of the failed steps' logs of a workflow run.
pub fn failed_log(worktree: &Path, run_id: u64) -> AppResult<String> {
    let out = gh(worktree, &["run", "view", &run_id.to_string(), "--log-failed"], None)?;
    let lines: Vec<&str> = out.lines().collect();
    let start = lines.len().saturating_sub(150);
    Ok(lines[start..].join("\n"))
}

fn pull_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"/pull/(\d+)").expect("valid regex"))
}

/// Pull request number from "12", "#12" or a pull request URL.
pub fn pr_number(s: &str) -> Option<u64> {
    let t = s.trim().trim_start_matches('#');
    if let Ok(n) = t.parse() {
        return Some(n);
    }
    pull_re().captures(t)?.get(1)?.as_str().parse().ok()
}

/// Maps the REST `pulls/<n>/comments` array to review comments.
fn review_comments(v: &Value) -> Vec<ReviewComment> {
    let Some(items) = v.as_array() else { return Vec::new() };
    items
        .iter()
        .filter(|c| c.is_object())
        .map(|c| ReviewComment {
            id: c["id"].as_u64().unwrap_or(0),
            author: c["user"]["login"].as_str().unwrap_or("unknown").to_string(),
            body: c["body"].as_str().unwrap_or_default().to_string(),
            path: c["path"].as_str().map(str::to_string),
            line: c["line"].as_u64().or_else(|| c["original_line"].as_u64()),
            url: c["html_url"].as_str().unwrap_or_default().to_string(),
        })
        .collect()
}

/// Inline review comments of a pull request (first 100).
pub fn pr_review_comments(worktree: &Path, n: &str) -> AppResult<Vec<ReviewComment>> {
    let Some(number) = pr_number(n) else {
        return Err(AppError::Invalid("That pull request number is not valid.".into()));
    };
    let endpoint = format!("repos/{{owner}}/{{repo}}/pulls/{number}/comments?per_page=100");
    let out = gh(worktree, &["api", &endpoint], None)?;
    let v: Value = serde_json::from_str(&out)
        .map_err(|_| AppError::Invalid("GitHub sent a reply that Omnex could not read.".into()))?;
    Ok(review_comments(&v))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    // ----- pure helpers -----

    #[test]
    fn slug_rules() {
        assert_eq!(slug("Fix the Login bug!"), "fix-the-login-bug");
        assert_eq!(slug("  --  "), "task");
        assert_eq!(slug("日本語"), "task");
        assert_eq!(slug("Café au lait"), "caf-au-lait");
        assert_eq!(slug("con"), "con-task");
        let long = slug("this is a very long task title that keeps going and going");
        assert!(long.len() <= 40, "{long}");
        assert!(!long.ends_with('-'));
        assert_eq!(long, "this-is-a-very-long-task-title-that-keep");
    }

    #[test]
    fn rel_path_rejects_escapes() {
        assert_eq!(rel_path("src/a.rs").unwrap(), "src/a.rs");
        assert_eq!(rel_path("./src//a.rs").unwrap(), "src/a.rs");
        assert!(rel_path("../outside.txt").is_err());
        assert!(rel_path("src/../../x").is_err());
        assert!(rel_path("/etc/passwd").is_err());
        assert!(rel_path("").is_err());
        if cfg!(windows) {
            assert_eq!(rel_path(r"src\a.rs").unwrap(), "src/a.rs");
            assert!(rel_path(r"C:\Windows\x").is_err());
        }
    }

    #[test]
    fn check_arg_blocks_options() {
        assert!(check_arg("abc123", "x").is_ok());
        assert!(check_arg("--upload-pack=evil", "x").is_err());
        assert!(check_arg("a b", "x").is_err());
        assert!(check_arg("", "x").is_err());
    }

    fn sample_diff() -> String {
        [
            "diff --git a/src/app.ts b/src/app.ts",
            "index 83db48f..bf269f4 100644",
            "--- a/src/app.ts",
            "+++ b/src/app.ts",
            "@@ -1,4 +1,5 @@ function main() {",
            " line1",
            "-line2",
            "+line2 changed",
            "+line2b",
            " line3",
            " line4",
            "@@ -10,3 +11,3 @@",
            " a",
            "--- not a header",
            "+++ not a header either",
            " c",
            "diff --git a/new.txt b/new.txt",
            "new file mode 100644",
            "index 0000000..3b18e51",
            "--- /dev/null",
            "+++ b/new.txt",
            "@@ -0,0 +1,2 @@",
            "+hello",
            "+world",
            "\\ No newline at end of file",
            "diff --git a/old.txt b/old.txt",
            "deleted file mode 100644",
            "index 3b18e51..0000000",
            "--- a/old.txt",
            "+++ /dev/null",
            "@@ -1 +0,0 @@",
            "-bye",
            "diff --git a/from.rs b/to.rs",
            "similarity index 100%",
            "rename from from.rs",
            "rename to to.rs",
            "diff --git a/img.png b/img.png",
            "index 1111111..2222222 100644",
            "Binary files a/img.png and b/img.png differ",
            "diff --git \"a/we\\\"ird name.txt\" \"b/we\\\"ird name.txt\"",
            "index 1111111..2222222 100644",
            "--- \"a/we\\\"ird name.txt\"",
            "+++ \"b/we\\\"ird name.txt\"",
            "@@ -1 +1 @@",
            "-x",
            "+y",
            "diff --git a/my file.txt b/my file.txt",
            "index 1111111..2222222 100644",
            "--- a/my file.txt\t",
            "+++ b/my file.txt\t",
            "@@ -1 +1 @@",
            "-a",
            "+b",
            "diff --git \"a/caf\\303\\251.txt\" \"b/caf\\303\\251.txt\"",
            "new file mode 100644",
            "index 0000000..1111111",
            "--- /dev/null",
            "+++ \"b/caf\\303\\251.txt\"",
            "@@ -0,0 +1 @@",
            "+x",
            "diff --git a/old dir/a b.rs b/new dir/a b.rs",
            "similarity index 90%",
            "rename from old dir/a b.rs",
            "rename to new dir/a b.rs",
            "index 1111111..2222222 100644",
            "--- a/old dir/a b.rs\t",
            "+++ b/new dir/a b.rs\t",
            "@@ -1,2 +1,2 @@",
            " keep",
            "-old",
            "+new",
            "diff --git a/empty.txt b/empty.txt",
            "new file mode 100644",
            "index 0000000..e69de29",
            "",
        ]
        .join("\n")
    }

    #[test]
    fn parses_a_full_git_diff() {
        let files = parse_unified(&sample_diff());
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "src/app.ts",
                "new.txt",
                "old.txt",
                "to.rs",
                "img.png",
                "we\"ird name.txt",
                "my file.txt",
                "café.txt",
                "new dir/a b.rs",
                "empty.txt"
            ]
        );

        let app = &files[0];
        assert_eq!(app.status, "modified");
        assert_eq!((app.adds, app.dels), (3, 2));
        assert_eq!(app.hunks.len(), 2);
        let h = &app.hunks[0];
        assert_eq!(h.header, "@@ -1,4 +1,5 @@ function main() {");
        assert_eq!((h.old_start, h.old_lines, h.new_start, h.new_lines), (1, 4, 1, 5));
        assert_eq!(h.lines[0], DiffLine { t: ' ', old: Some(1), new: Some(1), s: "line1".into() });
        assert_eq!(h.lines[1], DiffLine { t: '-', old: Some(2), new: None, s: "line2".into() });
        assert_eq!(h.lines[2], DiffLine { t: '+', old: None, new: Some(2), s: "line2 changed".into() });
        assert_eq!(h.lines[3].new, Some(3));
        assert_eq!(h.lines[4], DiffLine { t: ' ', old: Some(3), new: Some(4), s: "line3".into() });
        // Lines that look like headers inside a hunk are content.
        let h2 = &app.hunks[1];
        assert_eq!(h2.lines.len(), 4);
        assert_eq!(h2.lines[1], DiffLine { t: '-', old: Some(11), new: None, s: "-- not a header".into() });
        assert_eq!(h2.lines[2], DiffLine { t: '+', old: None, new: Some(12), s: "++ not a header either".into() });

        let new = &files[1];
        assert_eq!(new.status, "added");
        assert_eq!(new.adds, 2);
        assert_eq!(new.hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));
        assert!(hunk_is_whole(&new.hunks[0]));

        assert_eq!(files[2].status, "deleted");
        assert_eq!(files[2].dels, 1);
        assert_eq!(files[2].hunks[0].old_lines, 1);

        assert_eq!(files[3].status, "renamed");
        assert_eq!(files[3].old_path.as_deref(), Some("from.rs"));
        assert!(files[3].hunks.is_empty());

        assert!(files[4].binary);
        assert_eq!(files[4].status, "modified");

        assert_eq!(files[5].hunks[0].lines.len(), 2);
        assert_eq!(files[6].status, "modified");
        assert_eq!(files[6].adds, 1);
        assert_eq!(files[7].status, "added");

        assert_eq!(files[8].status, "renamed");
        assert_eq!(files[8].old_path.as_deref(), Some("old dir/a b.rs"));
        assert_eq!((files[8].adds, files[8].dels), (1, 1));

        assert_eq!(files[9].status, "added");
        assert!(files[9].hunks.is_empty());
    }

    #[test]
    fn parse_keeps_crlf_and_survives_garbage() {
        let crlf = "diff --git a/w.txt b/w.txt\r\n--- a/w.txt\r\n+++ b/w.txt\r\n@@ -1,2 +1,2 @@\r\n one\r\n-two\r\n+TWO\r\n";
        let files = parse_unified(crlf);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "w.txt");
        assert_eq!(files[0].hunks[0].lines[1].s, "two\r");

        assert!(parse_unified("").is_empty());
        for junk in ["@@ -1 +1 @@\n+x\n", "diff --git \n", "diff --git \"unterminated\n+++ \n", "\\\n-\n+\n", "@@ -99999999999 +1 @@"] {
            let _ = parse_unified(junk);
        }
        // Plain unified diff without a git header.
        let plain = parse_unified("--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-a\n+b\n--- a/y.txt\n+++ b/y.txt\n@@ -1 +1 @@\n-c\n+d\n");
        assert_eq!(plain.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["x.txt", "y.txt"]);
    }

    #[test]
    fn header_paths() {
        assert_eq!(git_header_paths("a/x y b/x y"), (Some("x y".into()), Some("x y".into())));
        assert_eq!(git_header_paths("a/one b/two"), (Some("one".into()), Some("two".into())));
        assert_eq!(git_header_paths("a/x \"b/y\\tz\""), (Some("x".into()), Some("y\tz".into())));
        assert_eq!(git_header_paths("nonsense"), (None, None));
    }

    #[test]
    fn cuts_long_files() {
        let mut f = added_file("big.txt".into(), Content::Text("x\n".repeat(5000)));
        assert_eq!(f.adds, 5000);
        cut_lines(&mut f, MAX_FILE_LINES);
        let lines = &f.hunks[0].lines;
        assert_eq!(lines.len(), MAX_FILE_LINES + 1);
        assert!(is_cut_marker(&lines[MAX_FILE_LINES]));

        // The first hunk has 6 lines and the second 4.
        let mut two = parse_unified(&sample_diff()).remove(0);
        cut_lines(&mut two, 8);
        assert_eq!(two.hunks.len(), 2);
        assert_eq!(two.hunks[1].lines.len(), 3);
        assert!(is_cut_marker(&two.hunks[1].lines[2]));
        assert_eq!((two.adds, two.dels), (3, 2), "stats keep the full counts");

        let mut edge = parse_unified(&sample_diff()).remove(0);
        cut_lines(&mut edge, 6);
        assert_eq!(edge.hunks[1].lines.len(), 1);
        assert!(is_cut_marker(&edge.hunks[1].lines[0]));

        let mut short = parse_unified(&sample_diff()).remove(0);
        cut_lines(&mut short, 100);
        assert!(!short.hunks.iter().flat_map(|h| &h.lines).any(is_cut_marker));
    }

    #[test]
    fn diff_line_serializes_t_as_string() {
        let v = serde_json::to_value(DiffLine { t: '+', old: None, new: Some(3), s: "x".into() }).unwrap();
        assert_eq!(v, serde_json::json!({"t": "+", "old": null, "new": 3, "s": "x"}));
        let f = parse_unified(&sample_diff()).remove(1);
        let back: FileDiff = serde_json::from_str(&serde_json::to_string(&f).unwrap()).unwrap();
        assert_eq!(back, f);
        assert!(serde_json::to_string(&f).unwrap().contains("\"oldPath\""));
    }

    #[test]
    fn builds_hunk_patches() {
        let files = parse_unified(&sample_diff());
        let p = hunk_patch("my file.txt", "modified", "100644", &files[6].hunks[0]);
        assert_eq!(p, "diff --git a/my file.txt b/my file.txt\n--- a/my file.txt\t\n+++ b/my file.txt\t\n@@ -1,1 +1,1 @@\n-a\n+b\n");
        let p = hunk_patch("new.txt", "added", "100644", &files[1].hunks[0]);
        assert!(p.contains("new file mode 100644\n--- /dev/null\n+++ b/new.txt\n"));
        assert!(p.ends_with("+world\n\\ No newline at end of file\n"));
        assert_eq!(patch_name("a/", "we\"ird"), "\"a/we\\\"ird\"");
    }

    #[test]
    fn commit_messages() {
        let file = |path: &str, status: &str, adds: u32| FileDiff {
            path: path.into(),
            old_path: None,
            status: status.into(),
            binary: false,
            adds,
            dels: 0,
            hunks: vec![],
        };
        assert_eq!(default_commit_message(&[]), "Update files");
        assert_eq!(default_commit_message(&[file("src/code/worktree.rs", "added", 4)]), "Add worktree.rs");
        assert_eq!(
            default_commit_message(&[
                file("a.ts", "modified", 1),
                file("src/pages/ChatPage.tsx", "modified", 30),
                file("b.ts", "added", 2)
            ]),
            "Update ChatPage.tsx and 2 other files"
        );
        assert_eq!(default_commit_message(&[file("x", "deleted", 0), file("y", "deleted", 0)]), "Remove x and 1 other file");
        let mut renamed = file("new.rs", "renamed", 0);
        renamed.old_path = Some("src/old.rs".into());
        assert_eq!(default_commit_message(&[renamed]), "Rename old.rs to new.rs");
    }

    #[test]
    fn maps_checks_and_pr_json() {
        let rollup = serde_json::json!([
            {"__typename": "CheckRun", "name": "build", "status": "COMPLETED", "conclusion": "SUCCESS",
             "detailsUrl": "https://github.com/o/r/actions/runs/123456/job/789"},
            {"__typename": "CheckRun", "name": "test", "status": "COMPLETED", "conclusion": "FAILURE",
             "detailsUrl": "https://github.com/o/r/actions/runs/42/job/1"},
            {"__typename": "CheckRun", "name": "lint", "status": "IN_PROGRESS", "conclusion": "", "detailsUrl": ""},
            {"__typename": "CheckRun", "name": "docs", "status": "COMPLETED", "conclusion": "SKIPPED"},
            {"__typename": "StatusContext", "context": "ci/circleci", "state": "PENDING", "targetUrl": "https://circleci.com/x"},
            {"context": "vercel", "state": "ERROR"},
            "not an object"
        ]);
        let checks = parse_checks(&rollup);
        let summary: Vec<(&str, &str, Option<u64>)> =
            checks.iter().map(|c| (c.name.as_str(), c.status.as_str(), c.run_id)).collect();
        assert_eq!(
            summary,
            [
                ("build", "pass", Some(123456)),
                ("test", "fail", Some(42)),
                ("lint", "pending", None),
                ("docs", "skipped", None),
                ("ci/circleci", "pending", None),
                ("vercel", "fail", None)
            ]
        );
        assert_eq!(checks[2].url, None);
        assert_eq!(checks[4].url.as_deref(), Some("https://circleci.com/x"));
        assert!(parse_checks(&Value::Null).is_empty());

        let pr = pr_info(&serde_json::json!({
            "number": 7, "url": "https://github.com/o/r/pull/7", "state": "OPEN", "isDraft": true,
            "mergeable": "MERGEABLE", "statusCheckRollup": rollup, "reviewDecision": "",
            "comments": [{"body": "a"}, {"body": "b"}]
        }));
        assert_eq!(pr.number, 7);
        assert!(pr.is_draft);
        assert_eq!(pr.mergeable.as_deref(), Some("MERGEABLE"));
        assert_eq!(pr.review_comments, 2);
        assert_eq!(pr.checks.len(), 6);
        let empty = pr_info(&serde_json::json!({}));
        assert_eq!((empty.number, empty.checks.len(), empty.mergeable), (0, 0, None));

        let comments = review_comments(&serde_json::json!([
            {"id": 9, "user": {"login": "octo"}, "body": "Nit", "path": "src/a.rs", "line": null, "original_line": 12,
             "html_url": "https://github.com/o/r/pull/7#discussion_r9"}
        ]));
        assert_eq!(comments[0].author, "octo");
        assert_eq!(comments[0].line, Some(12));
        assert_eq!(pr_number("#12"), Some(12));
        assert_eq!(pr_number("https://github.com/o/r/pull/34/files"), Some(34));
        assert_eq!(pr_number("abc"), None);
    }

    // ----- integration with the real git CLI -----

    /// Clears read-only flags (git objects) and deletes a test folder.
    fn wipe(dir: &Path) {
        fn writable(p: &Path) {
            if let Ok(entries) = fs::read_dir(p) {
                for e in entries.flatten() {
                    let path = e.path();
                    if path.is_dir() {
                        writable(&path);
                    } else if let Ok(meta) = fs::metadata(&path) {
                        let mut perm = meta.permissions();
                        #[allow(clippy::permissions_set_readonly_false)]
                        perm.set_readonly(false);
                        let _ = fs::set_permissions(&path, perm);
                    }
                }
            }
        }
        writable(dir);
        let _ = fs::remove_dir_all(dir);
    }

    /// A fresh repository with one commit, or `None` when git is unavailable.
    fn test_repo(name: &str, files: &[(&str, &str)]) -> Option<PathBuf> {
        if !git_ok(Path::new("."), &["--version"]) {
            eprintln!("git is not installed; skipping {name}");
            return None;
        }
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("omnex-git-tests")
            .join(format!("{name}-{}", std::process::id()));
        wipe(&dir);
        fs::create_dir_all(&dir).ok()?;
        git(&dir, &["init", "-q", "-b", "main"]).ok()?;
        // Never let a test touch an outer repository.
        let root = repo_root(&dir)?;
        if fs::canonicalize(&root).ok()? != fs::canonicalize(&dir).ok()? {
            eprintln!("test repo is not its own root; skipping {name}");
            return None;
        }
        for (k, v) in [
            ("user.name", "Omnex Test"),
            ("user.email", "test@example.com"),
            ("commit.gpgsign", "false"),
            ("core.autocrlf", "false"),
            ("core.hooksPath", ".no-hooks"),
        ] {
            git(&dir, &["config", k, v]).ok()?;
        }
        for (path, text) in files {
            write(&dir, path, text);
        }
        git(&dir, &["add", "-A"]).ok()?;
        git(&dir, &["commit", "-q", "-m", "init"]).ok()?;
        Some(dir)
    }

    fn write(root: &Path, rel: &str, text: &str) {
        let path = on_disk(root, rel);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, text).unwrap();
    }

    fn read(root: &Path, rel: &str) -> String {
        fs::read_to_string(on_disk(root, rel)).unwrap()
    }

    #[test]
    fn worktree_diff_revert_commit_merge_flow() {
        let Some(repo) = test_repo(
            "flow",
            &[("a.txt", "one\ntwo\nthree\n"), ("b.txt", "bee\n"), ("[id].tsx", "page\n"), ("i.tsx", "eye\n")],
        ) else {
            return;
        };
        let wt = worktree_add(&repo, "Fix the Login bug!").unwrap();
        assert_eq!(wt.branch, "omnex/fix-the-login-bug");
        assert_eq!(wt.base_branch.as_deref(), Some("main"));
        assert_eq!(wt.base, head(&repo).unwrap());
        assert!(Path::new(&wt.path).is_dir());
        assert!(Path::new(&wt.path).ends_with(Path::new(".omnex").join("worktrees").join("fix-the-login-bug")));
        let exclude = read(&repo, ".git/info/exclude");
        assert_eq!(exclude.matches(".omnex/").count(), 1);
        let wt2 = worktree_add(&repo, "fix the login bug").unwrap();
        assert_eq!(wt2.branch, "omnex/fix-the-login-bug-2");
        assert_eq!(read(&repo, ".git/info/exclude").matches(".omnex/").count(), 1);
        assert_eq!(git(&repo, &["status", "--porcelain"]).unwrap(), "", "worktrees must not show in the main folder");

        let w = PathBuf::from(&wt.path);
        write(&w, "a.txt", "one\nTWO\nthree\nfour\n");
        fs::remove_file(on_disk(&w, "b.txt")).unwrap();
        write(&w, "new dir/c d.txt", "hello\nworld");
        write(&w, "[id].tsx", "PAGE\n");
        write(&w, "i.tsx", "EYE\n");
        write(&w, "logo.bin", "a\0b");

        let files = diff(&w, &wt.base).unwrap();
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["[id].tsx", "a.txt", "b.txt", "i.tsx", "logo.bin", "new dir/c d.txt"]);
        let a = &files[1];
        assert_eq!((a.status.as_str(), a.adds, a.dels, a.hunks.len()), ("modified", 2, 1, 1));
        assert_eq!(files[2].status, "deleted");
        assert!(files[4].binary && files[4].hunks.is_empty());
        let c = &files[5];
        assert_eq!((c.status.as_str(), c.adds), ("added", 2));
        assert_eq!(c.hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));
        assert_eq!(diff_stat(&w, &wt.base).unwrap(), (6, 2 + 1 + 1 + 2, 1 + 1 + 1 + 1));

        revert_hunk(&w, a, 0).unwrap();
        assert_eq!(read(&w, "a.txt"), "one\ntwo\nthree\n");
        revert_file(&w, &wt.base, "b.txt").unwrap();
        assert_eq!(read(&w, "b.txt"), "bee\n");
        // A literal file name, not a glob: i.tsx must stay changed.
        revert_file(&w, &wt.base, "[id].tsx").unwrap();
        assert_eq!(read(&w, "[id].tsx"), "page\n");
        assert_eq!(read(&w, "i.tsx"), "EYE\n");
        revert_file(&w, &wt.base, "logo.bin").unwrap();
        assert!(!on_disk(&w, "logo.bin").exists());
        assert!(revert_file(&w, &wt.base, "../escape.txt").is_err());

        let left: Vec<String> = diff(&w, &wt.base).unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(left, ["i.tsx", "new dir/c d.txt"]);

        let sha = commit_all(&w, "Add c d").unwrap();
        assert!(sha.is_some());
        assert_eq!(commit_all(&w, "again").unwrap(), None);
        // Committed changes still show relative to the base.
        let after = diff(&w, &wt.base).unwrap();
        assert_eq!(after.len(), 2);
        assert_eq!(after[1].status, "added");
        assert_eq!(after[1].hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));

        // Push to a local bare remote.
        let remote = repo.with_file_name(format!("{}-remote.git", repo.file_name().unwrap().to_string_lossy()));
        wipe(&remote);
        git(&repo, &["init", "-q", "--bare", &remote.to_string_lossy()]).unwrap();
        assert!(push(&w, &wt.branch).is_err(), "no origin yet");
        git(&repo, &["remote", "add", "origin", &remote.to_string_lossy()]).unwrap();
        push(&w, &wt.branch).unwrap();
        assert!(git_ok(&remote, &["show-ref", "--verify", "--quiet", "refs/heads/omnex/fix-the-login-bug"]));

        let summary = merge_into(&repo, &wt.branch, None).unwrap();
        assert!(summary.starts_with("Merged omnex/fix-the-login-bug into main"), "{summary}");
        assert_eq!(read(&repo, "new dir/c d.txt"), "hello\nworld");
        assert!(merge_into(&repo, &wt.branch, None).unwrap().contains("already has"));

        worktree_remove(&repo, &w, Some(&wt.branch), false).unwrap();
        assert!(!w.exists());
        assert!(!git_ok(&repo, &["show-ref", "--verify", "--quiet", "refs/heads/omnex/fix-the-login-bug"]));

        let w2 = PathBuf::from(&wt2.path);
        write(&w2, "scratch.txt", "x\n");
        assert!(worktree_remove(&repo, &w2, Some(&wt2.branch), false).is_err(), "dirty worktree needs force");
        worktree_remove(&repo, &w2, Some(&wt2.branch), true).unwrap();
        assert!(!w2.exists());
        // Removing twice is harmless.
        worktree_remove(&repo, &w2, Some(&wt2.branch), true).unwrap();

        wipe(&remote);
        wipe(&repo);
    }

    #[test]
    fn hunks_renames_crlf_and_no_newline() {
        let long: String = (1..=20).map(|i| format!("line {i}\n")).collect();
        let Some(repo) = test_repo(
            "hunks",
            &[
                ("src/long.txt", long.as_str()),
                ("old name.txt", "same content\nfor rename\ndetection\n"),
                ("crlf.txt", "one\r\ntwo\r\nthree\r\n"),
                ("noeol.txt", "a\nb"),
            ],
        ) else {
            return;
        };
        let wt = worktree_add(&repo, "hunks").unwrap();
        let w = PathBuf::from(&wt.path);
        write(&w, "src/long.txt", &long.replace("line 2\n", "line two\n").replace("line 18\n", "line eighteen\n"));
        git(&w, &["mv", "old name.txt", "new name.txt"]).unwrap();
        write(&w, "crlf.txt", "one\r\nTWO\r\nthree\r\n");
        write(&w, "noeol.txt", "a\nc");
        write(&w, "tmp/deep/x.txt", "x\n");

        let files = diff(&w, &wt.base).unwrap();
        let find = |p: &str| files.iter().find(|f| f.path == p).unwrap_or_else(|| panic!("missing {p}"));
        let long_diff = find("src/long.txt");
        assert_eq!(long_diff.hunks.len(), 2);
        let renamed = find("new name.txt");
        assert_eq!(renamed.status, "renamed");
        assert_eq!(renamed.old_path.as_deref(), Some("old name.txt"));
        assert!(find("crlf.txt").hunks[0].lines.iter().any(|l| l.s == "TWO\r"));

        revert_hunk(&w, long_diff, 1).unwrap();
        let now = read(&w, "src/long.txt");
        assert!(now.contains("line two\n") && now.contains("line 18\n"));
        revert_hunk(&w, find("crlf.txt"), 0).unwrap();
        assert_eq!(read(&w, "crlf.txt"), "one\r\ntwo\r\nthree\r\n");
        revert_hunk(&w, find("noeol.txt"), 0).unwrap();
        assert_eq!(read(&w, "noeol.txt"), "a\nb");
        // A stale hunk is refused instead of corrupting the file.
        assert!(revert_hunk(&w, long_diff, 1).is_err());

        revert_file(&w, &wt.base, "new name.txt").unwrap();
        assert!(on_disk(&w, "old name.txt").exists());
        assert!(!on_disk(&w, "new name.txt").exists());

        revert_hunk(&w, find("tmp/deep/x.txt"), 0).unwrap();
        assert!(!on_disk(&w, "tmp").exists(), "empty folders are tidied");

        let left: Vec<String> = diff(&w, &wt.base).unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(left, ["src/long.txt"]);

        // A deleted file comes back with the reverse patch.
        fs::remove_file(on_disk(&w, "crlf.txt")).unwrap();
        let deleted = diff(&w, &wt.base).unwrap().into_iter().find(|f| f.path == "crlf.txt").unwrap();
        assert_eq!(deleted.status, "deleted");
        revert_hunk(&w, &deleted, 0).unwrap();
        assert_eq!(read(&w, "crlf.txt"), "one\r\ntwo\r\nthree\r\n");
        assert_eq!(diff(&w, &wt.base).unwrap().len(), 1);

        worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
        wipe(&repo);
    }

    #[test]
    fn merge_conflicts_are_aborted() {
        let Some(repo) = test_repo("conflict", &[("a.txt", "base\n")]) else { return };
        let wt = worktree_add(&repo, "conflict").unwrap();
        let w = PathBuf::from(&wt.path);
        write(&w, "a.txt", "theirs\n");
        commit_all(&w, "theirs").unwrap();
        write(&repo, "a.txt", "ours\n");
        git(&repo, &["commit", "-q", "-am", "ours"]).unwrap();

        let err = merge_into(&repo, &wt.branch, None).unwrap_err().to_string();
        assert!(err.contains("a.txt") && err.contains("conflict"), "{err}");
        assert_eq!(git(&repo, &["status", "--porcelain"]).unwrap(), "");
        assert!(!git_ok(&repo, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]));

        write(&repo, "a.txt", "dirty\n");
        let err = merge_into(&repo, &wt.branch, None).unwrap_err().to_string();
        assert!(err.contains("uncommitted"), "{err}");
        assert!(merge_into(&repo, "omnex/missing", None).is_err());

        worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
        wipe(&repo);
    }

    #[test]
    fn merge_refuses_when_the_main_folder_switched_branch() {
        let Some(repo) = test_repo("target", &[("a.txt", "base\n")]) else { return };
        let wt = worktree_add(&repo, "target").unwrap();
        let w = PathBuf::from(&wt.path);
        write(&w, "b.txt", "new\n");
        commit_all(&w, "add b").unwrap();
        git(&repo, &["checkout", "-q", "-b", "release"]).unwrap();
        let before = head(&repo).unwrap();
        let err = merge_into(&repo, &wt.branch, Some("main")).unwrap_err().to_string();
        assert!(err.contains("release") && err.contains("main"), "{err}");
        assert_eq!(head(&repo).unwrap(), before, "nothing lands on the other branch");
        assert!(!on_disk(&repo, "b.txt").exists());
        git(&repo, &["checkout", "-q", "main"]).unwrap();
        assert!(merge_into(&repo, &wt.branch, Some("main")).unwrap().starts_with("Merged"));
        assert!(on_disk(&repo, "b.txt").exists());
        worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
        wipe(&repo);
    }

    #[test]
    fn friendly_errors_outside_a_repo() {
        if !git_ok(Path::new("."), &["--version"]) {
            return;
        }
        let dir = std::env::temp_dir();
        // The system temp folder is not a repository on a normal machine.
        if repo_root(&dir).is_none() {
            assert_eq!(head(&dir).unwrap_err().to_string(), NOT_A_REPO);
            assert_eq!(worktree_add(&dir, "x").unwrap_err().to_string(), NOT_A_REPO);
        }
    }
}
