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

mod commit;
mod diff;
mod github;
mod parse;
mod undo;
mod worktree;

pub use self::commit::*;
pub use self::diff::*;
pub use self::github::*;
pub use self::parse::*;
pub use self::undo::*;
pub use self::worktree::*;

#[cfg(test)]
mod tests;
