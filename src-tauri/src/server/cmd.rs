//! 5.11: running the docker, tailscale, winget and backup command lines. No console window, a time
//! limit on every call, colors stripped, and output streamed line by line for long jobs (pulls,
//! installs, logs). Nothing here goes through a shell, so arguments are never re-parsed.

use std::path::Path;
use std::process::Stdio;
use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Out {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

impl Out {
    /// What to show when the command failed: its error text, else its output, trimmed.
    pub fn message(&self) -> String {
        let e = self.stderr.trim();
        let m = if e.is_empty() { self.stdout.trim() } else { e };
        let m: String = m.lines().filter(|l| !l.trim().is_empty()).take(6).collect::<Vec<_>>().join(" ");
        if m.is_empty() { "No details were given.".into() } else { m.chars().take(600).collect() }
    }

    /// Ok(self) when the command succeeded, else an error that starts with `what`.
    pub fn check(self, what: &str) -> AppResult<Out> {
        if self.ok { Ok(self) } else { Err(AppError::Invalid(format!("{what}: {}", self.message()))) }
    }
}

pub fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

static ANSI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[=>]").expect("ansi regex"));

/// Removes terminal colors and cursor codes (docker login and winget print them).
pub fn strip_ansi(s: &str) -> String {
    ANSI.replace_all(s, "").into_owned()
}

fn name(bin: &Path) -> String {
    bin.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "The command".into())
}

/// A command with no window, no input, piped output, killed if Omnex drops it.
pub fn command(bin: &Path, args: &[String]) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(bin);
    c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)]
    {
        c.creation_flags(0x0800_0000);
    }
    c
}

fn finish(out: std::process::Output) -> Out {
    Out { ok: out.status.success(), stdout: strip_ansi(&String::from_utf8_lossy(&out.stdout)), stderr: strip_ansi(&String::from_utf8_lossy(&out.stderr)) }
}

fn too_long(bin: &Path, t: Duration) -> AppError {
    AppError::Invalid(format!("{} took too long (over {} s).", name(bin), t.as_secs()))
}

/// Runs a command to the end (or the time limit) and returns its output.
pub async fn run(bin: &Path, args: &[String], timeout: Duration) -> AppResult<Out> {
    let out = tokio::time::timeout(timeout, command(bin, args).output()).await.map_err(|_| too_long(bin, timeout))??;
    Ok(finish(out))
}

/// Like `run`, with `input` written to the command's standard input (passwords and tokens go here,
/// never on the command line where other programs could read them).
pub async fn run_stdin(bin: &Path, args: &[String], input: &str, timeout: Duration) -> AppResult<Out> {
    let mut c = command(bin, args);
    c.stdin(Stdio::piped());
    let mut child = c.spawn()?;
    if let Some(mut si) = child.stdin.take() {
        si.write_all(input.as_bytes()).await?;
        si.shutdown().await?;
    }
    let out = tokio::time::timeout(timeout, child.wait_with_output()).await.map_err(|_| too_long(bin, timeout))??;
    Ok(finish(out))
}

fn reader<R: tokio::io::AsyncRead + Unpin + Send + 'static>(mut r: R, tx: tokio::sync::mpsc::UnboundedSender<String>) {
    tauri::async_runtime::spawn(async move {
        let mut buf = [0u8; 4096];
        let mut cur: Vec<u8> = Vec::new();
        loop {
            match r.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    for &b in &buf[..n] {
                        // Progress bars redraw with \r, so a carriage return also ends a line.
                        if b == b'\n' || b == b'\r' {
                            if !cur.is_empty() {
                                let _ = tx.send(strip_ansi(&String::from_utf8_lossy(&cur)));
                                cur.clear();
                            }
                        } else {
                            cur.push(b);
                        }
                    }
                }
            }
        }
        if !cur.is_empty() {
            let _ = tx.send(strip_ansi(&String::from_utf8_lossy(&cur)));
        }
    });
}

/// Starts `bin args` and hands every output line (stdout and stderr) to `on_line` until it exits.
/// Returns whether it succeeded and the last lines (for the error message).
pub async fn stream(mut c: tokio::process::Command, timeout: Duration, mut on_line: impl FnMut(&str) + Send) -> AppResult<(bool, Vec<String>)> {
    let mut child = c.spawn()?;
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    if let Some(o) = child.stdout.take() {
        reader(o, tx.clone());
    }
    if let Some(e) = child.stderr.take() {
        reader(e, tx.clone());
    }
    drop(tx);
    let mut tail: Vec<String> = Vec::new();
    let work = async {
        while let Some(line) = rx.recv().await {
            let t = line.trim_end();
            if t.trim().is_empty() {
                continue;
            }
            on_line(t);
            tail.push(t.to_string());
            if tail.len() > 8 {
                tail.remove(0);
            }
        }
        child.wait().await
    };
    let status = tokio::time::timeout(timeout, work).await.map_err(|_| AppError::Invalid(format!("That took too long (over {} minutes).", timeout.as_secs() / 60)))??;
    Ok((status.success(), tail))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_terminal_colors() {
        assert_eq!(strip_ansi("\x1b[1mPress ENTER\x1b[0m to open"), "Press ENTER to open");
        assert_eq!(strip_ansi("\x1b[4mhttps://login.docker.com/activate\x1b[24m"), "https://login.docker.com/activate");
        assert_eq!(strip_ansi("plain"), "plain");
    }

    #[test]
    fn failure_message_prefers_errors_and_is_short() {
        let o = Out { ok: false, stdout: "ignored".into(), stderr: "Error: no such container: x\n\n".into() };
        assert_eq!(o.message(), "Error: no such container: x");
        let o = Out { ok: false, stdout: "only output".into(), stderr: " ".into() };
        assert_eq!(o.message(), "only output");
        assert!(Out::default().check("Docker").is_err());
        assert!(Out { ok: true, ..Default::default() }.check("Docker").is_ok());
    }
}
