//! Start and test commands for the Code page: detect them from a project's
//! files, run them as long-lived processes with line-by-line output, spot the
//! local URL a dev server prints, and sum up test output in one line.

use std::fs;
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread;
use std::time::Duration;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};

/// Longest line handed to `on_line`; longer output without a newline is split.
const MAX_LINE_BYTES: usize = 64 * 1024;
/// How often the exit watcher checks the process once its output has closed.
const EXIT_POLL: Duration = Duration::from_millis(50);

// ---------------------------------------------------------------------------
// Detecting commands
// ---------------------------------------------------------------------------

/// The start and test commands found for a project folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Commands {
    /// Command that starts the app or dev server.
    pub run: Option<String>,
    /// Command that runs the tests.
    pub test: Option<String>,
    /// `"node"`, `"rust"`, `"tauri"`, `"python"`, `"go"`, `"flutter"`, `"make"` or `"unknown"`.
    pub kind: String,
    /// Short hints for the user, such as missing dependencies.
    pub notes: Vec<String>,
}

/// Files that mark a Python project.
const PYTHON_MARKERS: [&str; 4] = ["pyproject.toml", "requirements.txt", "setup.py", "manage.py"];

fn has_file(folder: &Path, name: &str) -> bool {
    folder.join(name).is_file()
}

fn read(folder: &Path, name: &str) -> Option<String> {
    fs::read_to_string(folder.join(name)).ok()
}

/// Finds the start and test commands for `folder` by reading its project files.
pub fn detect(folder: &Path) -> Commands {
    let mut c = Commands { run: None, test: None, kind: "unknown".into(), notes: Vec::new() };
    if has_file(folder, "package.json") {
        detect_node(folder, &mut c);
    } else if has_file(folder, "Cargo.toml") {
        detect_rust(folder, &mut c);
    } else if has_file(folder, "go.mod") {
        c.kind = "go".into();
        c.run = Some("go run .".into());
        c.test = Some("go test ./...".into());
    } else if has_file(folder, "pubspec.yaml") {
        detect_flutter(folder, &mut c);
    } else if PYTHON_MARKERS.iter().any(|f| has_file(folder, f)) {
        detect_python(folder, &mut c);
    }
    detect_make(folder, &mut c);
    if c.run.is_none() && c.test.is_none() {
        c.notes.push("No start or test command was found. You can type them in yourself.".into());
    }
    c
}

/// Package manager from lock files, then the `packageManager` field.
fn package_manager(folder: &Path, pkg: &Value) -> &'static str {
    if has_file(folder, "pnpm-lock.yaml") {
        return "pnpm";
    }
    if has_file(folder, "yarn.lock") {
        return "yarn";
    }
    if has_file(folder, "bun.lockb") || has_file(folder, "bun.lock") {
        return "bun";
    }
    let declared = pkg["packageManager"].as_str().unwrap_or_default();
    ["pnpm", "yarn", "bun"].into_iter().find(|pm| declared.starts_with(pm)).unwrap_or("npm")
}

fn detect_node(folder: &Path, c: &mut Commands) {
    c.kind = "node".into();
    let pkg: Value = match read(folder, "package.json").and_then(|s| serde_json::from_str(&s).ok()) {
        Some(v) => v,
        None => {
            c.notes.push("package.json could not be read.".into());
            Value::Null
        }
    };
    let pm = package_manager(folder, &pkg);
    let script = |name: &str| pkg["scripts"][name].as_str().map(str::to_string);
    let start = ["dev", "start", "serve", "preview"].into_iter().find(|name| script(name).is_some());
    if let Some(name) = start {
        c.run = Some(format!("{pm} run {name}"));
    }
    if script("test").is_some_and(|t| !t.contains("no test specified")) {
        c.test = Some(format!("{pm} run test"));
    }
    if folder.join("src-tauri").join("tauri.conf.json").is_file() {
        c.kind = "tauri".into();
        let opens_app = start.and_then(script).is_some_and(|s| s.contains("tauri dev"));
        let note = if opens_app {
            "Tauri app: the start command opens the desktop window.".to_string()
        } else if script("tauri").is_some() {
            format!("Tauri app: the start command runs only the web front end. \"{pm} run tauri dev\" opens the desktop window.")
        } else {
            "Tauri app: the start command runs only the web front end.".to_string()
        };
        c.notes.push(note);
    }
    if !folder.join("node_modules").is_dir() {
        c.notes.push(format!("Dependencies are not installed yet. Run \"{pm} install\" first."));
    }
}

fn detect_rust(folder: &Path, c: &mut Commands) {
    c.kind = "rust".into();
    c.run = Some("cargo run".into());
    c.test = Some("cargo test".into());
    let manifest = read(folder, "Cargo.toml").unwrap_or_default();
    if manifest.contains("[workspace]") && !manifest.contains("[package]") {
        c.notes.push("This is a Cargo workspace. \"cargo run\" may need \"-p <crate>\".".into());
    }
}

fn detect_flutter(folder: &Path, c: &mut Commands) {
    c.kind = "flutter".into();
    if read(folder, "pubspec.yaml").unwrap_or_default().contains("flutter") {
        c.run = Some("flutter run".into());
        c.test = Some("flutter test".into());
    } else {
        c.run = Some("dart run".into());
        c.test = Some("dart test".into());
        c.notes.push("This is a plain Dart package.".into());
    }
}

/// Python to use: uv, a local virtual environment, or the system one.
fn python_command(folder: &Path, c: &mut Commands) -> String {
    if has_file(folder, "uv.lock") {
        return "uv run python".into();
    }
    for venv in [".venv", "venv"] {
        let (exe, cmd) = if cfg!(windows) {
            (folder.join(venv).join("Scripts").join("python.exe"), format!("{venv}\\Scripts\\python"))
        } else {
            (folder.join(venv).join("bin").join("python"), format!("{venv}/bin/python"))
        };
        if exe.is_file() {
            c.notes.push(format!("Uses the virtual environment in {venv}."));
            return cmd;
        }
    }
    if cfg!(windows) { "python".into() } else { "python3".into() }
}

fn detect_python(folder: &Path, c: &mut Commands) {
    c.kind = "python".into();
    let py = python_command(folder, c);
    let start = [("main.py", "main.py"), ("app.py", "app.py"), ("manage.py", "manage.py runserver")]
        .into_iter()
        .find(|(file, _)| has_file(folder, file));
    if let Some((_, args)) = start {
        c.run = Some(format!("{py} {args}"));
    }
    let mentions_pytest = ["pyproject.toml", "requirements.txt", "requirements-dev.txt", "setup.cfg", "tox.ini"]
        .into_iter()
        .any(|f| read(folder, f).is_some_and(|s| s.contains("pytest")));
    if mentions_pytest
        || folder.join("tests").is_dir()
        || has_file(folder, "pytest.ini")
        || has_file(folder, "conftest.py")
    {
        c.test = Some(format!("{py} -m pytest"));
    }
}

fn make_target_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^([A-Za-z0-9][A-Za-z0-9_.\-/]*)\s*::?(?:[^=]|$)").expect("valid regex"))
}

/// Target names defined in a Makefile.
fn make_targets(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|l| make_target_re().captures(l))
        .filter_map(|c| c.get(1).map(|m| m.as_str().to_string()))
        .collect()
}

/// Fills missing commands from Makefile targets `run`/`dev` and `test`.
fn detect_make(folder: &Path, c: &mut Commands) {
    let Some(text) = ["Makefile", "makefile", "GNUmakefile"].into_iter().find_map(|f| read(folder, f)) else {
        return;
    };
    let targets = make_targets(&text);
    let has = |t: &str| targets.iter().any(|x| x == t);
    let mut used = false;
    if c.run.is_none()
        && let Some(t) = ["run", "dev"].into_iter().find(|t| has(t))
    {
        c.run = Some(format!("make {t}"));
        used = true;
    }
    if c.test.is_none() && has("test") {
        c.test = Some("make test".into());
        used = true;
    }
    if c.kind == "unknown" && !targets.is_empty() {
        c.kind = "make".into();
    }
    if used && cfg!(windows) {
        c.notes.push("These commands use make, which many Windows PCs do not have.".into());
    }
}

// ---------------------------------------------------------------------------
// Output helpers
// ---------------------------------------------------------------------------

fn ansi_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"\x1b\[[0-?]*[ -/]*[@-~]",           // CSI: colors, cursor moves
            r"|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", // OSC: titles, hyperlinks
            r"|\x1b[()#][0-9A-Za-z]",              // character set selection
            r"|\x1b[@-_]",                         // other two-byte escapes
            r"|\x{9b}[0-?]*[ -/]*[@-~]",           // 8-bit CSI
        ))
        .expect("valid regex")
    })
}

/// Removes ANSI escape sequences (colors, cursor moves, hyperlinks).
pub fn strip_ansi(s: &str) -> String {
    if !s.contains('\x1b') && !s.contains('\u{9b}') {
        return s.to_string();
    }
    ansi_re().replace_all(s, "").into_owned()
}

fn url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"(?i)\bhttps?://",
            r"(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]",
            r"|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})",
            r":\d{1,5}",
            r#"(?:[/?#][^\s'"<>`]*)?"#,
        ))
        .expect("valid regex")
    })
}

/// The first local dev-server URL (localhost, loopback, 0.0.0.0 or a LAN
/// address, with a port) in a line of output. `0.0.0.0` becomes `localhost`.
pub fn find_url(line: &str) -> Option<String> {
    let clean = strip_ansi(line);
    let found = url_re().find(&clean)?;
    let url = found.as_str().trim_end_matches(['.', ',', ';', ':', ')', ']', '}', '\'', '"', '!']);
    let url = url.replacen("://0.0.0.0:", "://localhost:", 1).replacen("://[::]:", "://localhost:", 1);
    Some(url)
}

// ---------------------------------------------------------------------------
// Running a command
// ---------------------------------------------------------------------------

/// Callback for each output line: `(text, is_stderr)`.
type LineFn = dyn Fn(&str, bool) + Send + Sync;

/// Keeps a spawned process from flashing a console window on Windows.
#[cfg_attr(not(windows), allow(unused_variables))]
fn hidden(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
}

/// The platform shell running `command`, in its own process group on Unix.
#[cfg(windows)]
fn shell(command: &str) -> Command {
    use std::os::windows::process::CommandExt;
    let comspec = std::env::var_os("ComSpec").unwrap_or_else(|| "cmd.exe".into());
    let mut cmd = Command::new(comspec);
    // `/s` makes cmd strip exactly the outer quotes and run the rest verbatim.
    cmd.raw_arg(format!("/d /s /c \"{command}\""));
    cmd
}

/// The platform shell running `command`, in its own process group on Unix.
#[cfg(unix)]
fn shell(command: &str) -> Command {
    use std::os::unix::process::CommandExt;
    let mut cmd = Command::new("sh");
    cmd.arg("-lc").arg(command).process_group(0);
    cmd
}

fn lock(child: &Mutex<Child>) -> MutexGuard<'_, Child> {
    child.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A running command started by [`spawn`].
pub struct RunHandle {
    pid: u32,
    child: Arc<Mutex<Child>>,
}

impl std::fmt::Debug for RunHandle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RunHandle").field("pid", &self.pid).finish()
    }
}

impl RunHandle {
    /// Process id of the shell that runs the command.
    #[allow(dead_code)] // kept for diagnostics
    pub fn pid(&self) -> u32 {
        self.pid
    }

    /// True while the shell process has not exited.
    #[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
    pub fn is_running(&self) -> bool {
        matches!(lock(&self.child).try_wait(), Ok(None))
    }

    /// Stops the command and everything it started.
    pub fn stop(&self) {
        #[cfg(windows)]
        {
            // While we hold the Child its pid cannot be reused, so this is safe.
            if self.is_running() {
                kill_tree(self.pid);
            }
            let _ = lock(&self.child).kill();
        }
        #[cfg(unix)]
        {
            if signal_group(self.pid, "TERM") {
                let pgid = self.pid;
                let child = Arc::clone(&self.child);
                let escalate = move || {
                    thread::sleep(Duration::from_secs(2));
                    if signal_group(pgid, "0") {
                        signal_group(pgid, "KILL");
                    }
                    let _ = lock(&child).kill();
                };
                if thread::Builder::new().name("omnex-run-stop".into()).spawn(escalate).is_err() {
                    signal_group(self.pid, "KILL");
                }
            } else {
                let _ = lock(&self.child).kill();
            }
        }
    }
}

/// Ends a process and all of its children.
#[cfg(windows)]
fn kill_tree(pid: u32) {
    let mut cmd = Command::new("taskkill");
    cmd.args(["/T", "/F", "/PID", &pid.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hidden(&mut cmd);
    let _ = cmd.status();
}

/// Sends `signal` to every process in group `pgid`; true when it was delivered.
/// Uses the shell's built-in `kill`, which treats `--` the same way on macOS
/// and Linux (the standalone `kill` programs differ there).
#[cfg(unix)]
fn signal_group(pgid: u32, signal: &str) -> bool {
    Command::new("sh")
        .args(["-c", "kill -s \"$1\" -- \"-$2\"", "sh", signal, &pgid.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

/// Hands one line to the callback: lossy UTF-8, no trailing `\r`, and only
/// the text after the last carriage return (what a terminal would show).
fn emit(bytes: &[u8], is_err: bool, on_line: &LineFn) {
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim_end_matches('\r');
    let shown = text.rsplit('\r').next().unwrap_or(text);
    on_line(shown, is_err);
}

/// Reads a stream to its end and reports it line by line.
fn pump(mut source: impl Read, is_err: bool, on_line: &LineFn) {
    let mut chunk = [0u8; 8192];
    let mut pending: Vec<u8> = Vec::new();
    loop {
        let n = match source.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        };
        pending.extend_from_slice(&chunk[..n]);
        let mut start = 0;
        while let Some(offset) = pending[start..].iter().position(|&b| b == b'\n') {
            emit(&pending[start..start + offset], is_err, on_line);
            start += offset + 1;
        }
        pending.drain(..start);
        if pending.len() > MAX_LINE_BYTES {
            emit(&pending, is_err, on_line);
            pending.clear();
        }
    }
    if !pending.is_empty() {
        emit(&pending, is_err, on_line);
    }
}

/// Starts `command` in `cwd` through the platform shell (Windows
/// `cmd.exe /d /s /c`, Unix `sh -lc`). Output arrives line by line through
/// `on_line(text, is_stderr)`; `on_exit(code)` is called once, after both
/// output streams have closed. The code is `None` when the process was killed
/// by a signal.
pub fn spawn(
    cwd: &Path,
    command: &str,
    env: &[(String, String)],
    on_line: impl Fn(&str, bool) + Send + Sync + 'static,
    on_exit: impl FnOnce(Option<i32>) + Send + 'static,
) -> AppResult<RunHandle> {
    let command = command.trim();
    if command.is_empty() {
        return Err(AppError::Invalid("Type a command to run first.".into()));
    }
    if !cwd.is_dir() {
        return Err(AppError::Invalid(format!("This folder does not exist: {}", cwd.display())));
    }
    let mut cmd = shell(command);
    cmd.current_dir(cwd)
        .envs(env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hidden(&mut cmd);
    let mut child = cmd.spawn()?;
    let pid = child.id();
    let on_line: Arc<LineFn> = Arc::new(on_line);

    let mut readers = Vec::new();
    let streams: [(Option<Box<dyn Read + Send>>, bool); 2] = [
        (child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>), false),
        (child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>), true),
    ];
    for (stream, is_err) in streams {
        let Some(stream) = stream else { continue };
        let callback = Arc::clone(&on_line);
        let started = thread::Builder::new()
            .name("omnex-run-output".into())
            .spawn(move || pump(stream, is_err, callback.as_ref()));
        match started {
            Ok(reader) => readers.push(reader),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(AppError::Io(e));
            }
        }
    }

    let child = Arc::new(Mutex::new(child));
    let watched = Arc::clone(&child);
    let watcher = move || {
        for reader in readers {
            let _ = reader.join();
        }
        let code = loop {
            let polled = lock(&watched).try_wait();
            match polled {
                Ok(Some(status)) => break status.code(),
                Ok(None) => thread::sleep(EXIT_POLL),
                Err(_) => break None,
            }
        };
        on_exit(code);
    };
    let handle = RunHandle { pid, child };
    if let Err(e) = thread::Builder::new().name("omnex-run-exit".into()).spawn(watcher) {
        handle.stop();
        return Err(AppError::Io(e));
    }
    Ok(handle)
}

// ---------------------------------------------------------------------------
// Test summaries
// ---------------------------------------------------------------------------

/// Pass and fail counts read from test output.
#[derive(Default)]
struct Tally {
    passed: u64,
    failed: u64,
    errors: u64,
}

impl Tally {
    fn text(&self) -> String {
        let mut parts = Vec::new();
        if self.failed > 0 {
            parts.push(format!("{} failed", self.failed));
        }
        if self.errors > 0 {
            parts.push(plural(self.errors, "error"));
        }
        if self.passed > 0 || parts.is_empty() {
            parts.push(format!("{} passed", self.passed));
        }
        parts.join(", ")
    }
}

/// "1 package", "3 packages".
fn plural(n: u64, word: &str) -> String {
    if n == 1 { format!("{n} {word}") } else { format!("{n} {word}s") }
}

fn cached(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

fn num(caps: &regex::Captures<'_>, i: usize) -> u64 {
    caps.get(i).and_then(|m| m.as_str().parse().ok()).unwrap_or(0)
}

/// cargo test: sums every "test result:" line.
fn cargo_tally(lines: &[String]) -> Option<Tally> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed");
    let mut tally: Option<Tally> = None;
    for caps in lines.iter().filter_map(|l| re.captures(l)) {
        let t = tally.get_or_insert_with(Tally::default);
        t.passed += num(&caps, 1);
        t.failed += num(&caps, 2);
    }
    tally
}

/// Adds every "<n> passed|failed|error(s)" pair in `line` to a tally.
fn pair_tally(line: &str) -> Tally {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"(\d+) (passed|failed|errors?)\b");
    let mut tally = Tally::default();
    for caps in re.captures_iter(line) {
        let n = num(&caps, 1);
        match caps.get(2).map(|m| m.as_str()) {
            Some("passed") => tally.passed += n,
            Some("failed") => tally.failed += n,
            _ => tally.errors += n,
        }
    }
    tally
}

/// Jest ("Tests: 2 failed, 40 passed, 42 total") and Vitest ("Tests  2 failed | 40 passed (42)").
fn jest_tally(lines: &[String]) -> Option<Tally> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"^\s*Tests:?\s+.*\d+ (?:passed|failed)");
    lines.iter().rev().find(|l| re.is_match(l)).map(|l| pair_tally(l))
}

/// Node's built-in test runner (`node --test`): "ℹ pass 3" and "ℹ fail 1" lines near the end.
fn node_tally(lines: &[String]) -> Option<Tally> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"^\s*(?:ℹ|#)\s*(pass|fail)\s+(\d+)\s*$");
    let mut t = Tally { passed: 0, failed: 0, errors: 0 };
    let mut seen = false;
    // Node prints its totals before the details of failing tests, so look through the whole log.
    let (mut pass, mut fail) = (None, None);
    for l in lines.iter().rev() {
        if let Some(c) = re.captures(l) {
            let n: u64 = c[2].parse().unwrap_or(0);
            if &c[1] == "pass" { pass.get_or_insert(n); } else { fail.get_or_insert(n); }
            seen = true;
        }
        if pass.is_some() && fail.is_some() {
            break;
        }
    }
    t.passed = pass.unwrap_or(0);
    t.failed = fail.unwrap_or(0);
    seen.then_some(t)
}

/// pytest's last line: "5 passed, 1 failed in 0.30s".
fn pytest_tally(lines: &[String]) -> Option<Result<Tally, String>> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"\d+ (?:passed|failed|errors?)\b.* in \d+(?:\.\d+)?s\b");
    static NONE_RAN: OnceLock<Regex> = OnceLock::new();
    let none_ran = cached(&NONE_RAN, r"\bno tests ran in \d");
    for line in lines.iter().rev() {
        if re.is_match(line) {
            return Some(Ok(pair_tally(line)));
        }
        if none_ran.is_match(line) {
            return Some(Err("No tests ran".into()));
        }
    }
    None
}

/// flutter test progress lines: "00:03 +12 -1: Some tests failed."
fn flutter_tally(lines: &[String]) -> Option<Tally> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = cached(&RE, r"^\d+:\d{2} \+(\d+)(?: ~\d+)?(?: -(\d+))?:");
    let caps = lines.iter().rev().find_map(|l| re.captures(l))?;
    Some(Tally { passed: num(&caps, 1), failed: num(&caps, 2), errors: 0 })
}

/// go test: counts "ok <pkg>" and "FAIL <pkg>" lines.
fn go_summary(lines: &[String]) -> Option<String> {
    static OK: OnceLock<Regex> = OnceLock::new();
    static FAIL: OnceLock<Regex> = OnceLock::new();
    let ok_re = cached(&OK, r"^ok\s+\S+");
    let fail_re = cached(&FAIL, r"^FAIL\s+\S+");
    let ok = lines.iter().filter(|l| ok_re.is_match(l)).count() as u64;
    let failed = lines.iter().filter(|l| fail_re.is_match(l)).count() as u64;
    match (ok, failed) {
        (0, 0) => None,
        (ok, 0) => Some(format!("{} passed", plural(ok, "package"))),
        (ok, failed) => Some(format!("{} failed, {ok} passed", plural(failed, "package"))),
    }
}

/// A one-line summary of a test run, such as "321 passed" or
/// "3 failed, 120 passed". Understands cargo, Jest, Vitest, pytest, Flutter
/// and Go output; otherwise "Passed", "Failed (exit N)" or "Stopped".
pub fn summarize_test_output(lines: &[String], exit: Option<i32>) -> String {
    let clean: Vec<String> = lines.iter().map(|l| strip_ansi(l)).collect();
    let tally = cargo_tally(&clean)
        .map(Ok)
        .or_else(|| jest_tally(&clean).map(Ok))
        .or_else(|| pytest_tally(&clean))
        .or_else(|| flutter_tally(&clean).map(Ok))
        .or_else(|| node_tally(&clean).map(Ok));
    let (text, clean_pass) = match tally {
        Some(Ok(t)) => (t.text(), t.failed == 0 && t.errors == 0),
        Some(Err(text)) => (text, true),
        None => match go_summary(&clean) {
            Some(text) => {
                let ok = !text.contains("failed");
                (text, ok)
            }
            None => {
                return match exit {
                    Some(0) => "Passed".into(),
                    Some(code) => format!("Failed (exit {code})"),
                    None => "Stopped".into(),
                };
            }
        },
    };
    match exit {
        Some(code) if code != 0 && clean_pass => format!("{text}, but the run failed (exit {code})"),
        _ => text,
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod node_tests {
    use super::*;

    #[test]
    fn reads_node_test_runner_totals() {
        let lines: Vec<String> = ["✔ greets (0.5ms)", "ℹ tests 3", "ℹ pass 3", "ℹ fail 0", "ℹ duration_ms 52"].iter().map(|s| s.to_string()).collect();
        assert_eq!(summarize_test_output(&lines, Some(0)), "3 passed");
        let bad: Vec<String> = ["ℹ pass 2", "ℹ fail 1", "failing tests:", "  AssertionError", "  }"].iter().map(|s| s.to_string()).collect();
        assert_eq!(summarize_test_output(&bad, Some(1)), "1 failed, 2 passed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::mpsc;
    use std::time::Instant;

    /// A scratch folder that is deleted when the test ends.
    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    impl std::ops::Deref for Scratch {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }

    /// A fresh, empty folder for one test.
    fn folder(name: &str) -> Scratch {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("omnex-run-tests")
            .join(format!("{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn put(dir: &Path, rel: &str, text: &str) {
        let path = dir.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn s(v: &str) -> Option<String> {
        Some(v.to_string())
    }

    #[test]
    fn detects_node_projects() {
        let dir = folder("node-pnpm");
        put(&dir, "package.json", r#"{"scripts":{"start":"node x","dev":"vite","test":"vitest"}}"#);
        put(&dir, "pnpm-lock.yaml", "");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("node", s("pnpm run dev"), s("pnpm run test")));
        assert!(c.notes.iter().any(|n| n.contains("pnpm install")));

        let dir = folder("node-npm");
        put(&dir, "package.json", r#"{"scripts":{"serve":"x","test":"echo \"Error: no test specified\" && exit 1"}}"#);
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        let c = detect(&dir);
        assert_eq!((c.run, c.test), (s("npm run serve"), None));
        assert!(c.notes.is_empty(), "{:?}", c.notes);

        let dir = folder("node-yarn");
        put(&dir, "package.json", r#"{"packageManager":"yarn@4.1.0","scripts":{"preview":"vite preview"}}"#);
        assert_eq!(detect(&dir).run, s("yarn run preview"));

        let dir = folder("node-bun");
        put(&dir, "package.json", "{not json");
        put(&dir, "bun.lock", "");
        let c = detect(&dir);
        assert_eq!(c.kind, "node");
        assert!(c.notes.iter().any(|n| n.contains("could not be read")));
    }

    #[test]
    fn detects_tauri() {
        let dir = folder("tauri");
        put(&dir, "package.json", r#"{"scripts":{"dev":"vite","tauri":"tauri"}}"#);
        put(&dir, "src-tauri/tauri.conf.json", "{}");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run), ("tauri", s("npm run dev")));
        assert!(c.notes.iter().any(|n| n.contains("npm run tauri dev")), "{:?}", c.notes);
    }

    #[test]
    fn detects_other_languages() {
        let dir = folder("rust");
        put(&dir, "Cargo.toml", "[package]\nname = \"x\"\n");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("rust", s("cargo run"), s("cargo test")));

        let py = if cfg!(windows) { "python" } else { "python3" };
        let dir = folder("python");
        put(&dir, "requirements.txt", "flask\n");
        put(&dir, "app.py", "");
        put(&dir, "tests/test_app.py", "");
        let c = detect(&dir);
        assert_eq!(c.kind, "python");
        assert_eq!(c.run, Some(format!("{py} app.py")));
        assert_eq!(c.test, Some(format!("{py} -m pytest")));

        let dir = folder("django");
        put(&dir, "manage.py", "");
        put(&dir, "pyproject.toml", "[tool.pytest.ini_options]\n");
        let venv = if cfg!(windows) { ".venv/Scripts/python.exe" } else { ".venv/bin/python" };
        put(&dir, venv, "");
        let c = detect(&dir);
        let local = if cfg!(windows) { ".venv\\Scripts\\python" } else { ".venv/bin/python" };
        assert_eq!(c.run, Some(format!("{local} manage.py runserver")));
        assert_eq!(c.test, Some(format!("{local} -m pytest")));

        let dir = folder("go");
        put(&dir, "go.mod", "module x\n");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("go", s("go run ."), s("go test ./...")));

        let dir = folder("flutter");
        put(&dir, "pubspec.yaml", "dependencies:\n  flutter:\n    sdk: flutter\n");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("flutter", s("flutter run"), s("flutter test")));

        let dir = folder("make");
        put(&dir, "Makefile", ".PHONY: dev test\nCC := gcc\ndev: build\n\t./run\ntest:\n\t./t\n");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("make", s("make dev"), s("make test")));

        let dir = folder("go-make");
        put(&dir, "go.mod", "module x\n");
        put(&dir, "Makefile", "run:\n\tgo run ./cmd/x\n");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run), ("go", s("go run .")));

        let dir = folder("empty");
        let c = detect(&dir);
        assert_eq!((c.kind.as_str(), c.run, c.test), ("unknown", None, None));
        assert_eq!(c.notes.len(), 1);
    }

    #[test]
    fn strips_ansi() {
        assert_eq!(strip_ansi("\x1b[32mgreen\x1b[0m plain"), "green plain");
        assert_eq!(strip_ansi("\x1b]8;;http://x\x1b\\link\x1b]8;;\x1b\\"), "link");
        assert_eq!(strip_ansi("\x1b(B\x1b[mreset"), "reset");
        assert_eq!(strip_ansi("no codes"), "no codes");
        assert_eq!(strip_ansi("ends with \x1b"), "ends with \x1b");
    }

    #[test]
    fn finds_dev_server_urls() {
        let cases = [
            ("  ➜  Local:   http://localhost:5173/", Some("http://localhost:5173/")),
            (
                "  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m",
                Some("http://localhost:5173/"),
            ),
            ("   - Local:        http://localhost:3000", Some("http://localhost:3000")),
            (" * Running on http://127.0.0.1:5000 (Press CTRL+C to quit)", Some("http://127.0.0.1:5000")),
            ("Listening on http://0.0.0.0:8000.", Some("http://localhost:8000")),
            ("  ➜  Network: http://192.168.1.20:5173/", Some("http://192.168.1.20:5173/")),
            ("Serving at https://[::]:8443/app?x=1", Some("https://localhost:8443/app?x=1")),
            ("Server on http://[::1]:4000", Some("http://[::1]:4000")),
            ("Docs: https://vitejs.dev/config", None),
            ("http://localhost without a port", None),
            ("http://8.8.8.8:53", None),
            ("", None),
        ];
        for (line, want) in cases {
            assert_eq!(find_url(line).as_deref(), want, "{line:?}");
        }
    }

    #[test]
    fn summarizes_test_runs() {
        let lines = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let cargo = lines(&[
            "running 300 tests",
            "test result: ok. 300 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.20s",
            "test result: ok. 21 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s",
        ]);
        assert_eq!(summarize_test_output(&cargo, Some(0)), "321 passed");
        let cargo_fail = lines(&["test result: FAILED. 120 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.10s"]);
        assert_eq!(summarize_test_output(&cargo_fail, Some(101)), "3 failed, 120 passed");

        let jest = lines(&["Test Suites: 1 failed, 4 passed, 5 total", "Tests:       2 failed, 40 passed, 42 total"]);
        assert_eq!(summarize_test_output(&jest, Some(1)), "2 failed, 40 passed");
        let vitest = lines(&[" \x1b[2m Test Files \x1b[22m 3 passed (3)", "\x1b[2m      Tests \x1b[22m \x1b[1;32m40 passed\x1b[39m (40)"]);
        assert_eq!(summarize_test_output(&vitest, Some(0)), "40 passed");

        let pytest = lines(&["collected 6 items", "========= 1 failed, 5 passed, 2 warnings in 0.30s ========="]);
        assert_eq!(summarize_test_output(&pytest, Some(1)), "1 failed, 5 passed");
        assert_eq!(summarize_test_output(&lines(&["5 passed in 0.3s"]), Some(0)), "5 passed");
        assert_eq!(summarize_test_output(&lines(&["1 error in 0.12s"]), Some(2)), "1 error");
        assert_eq!(summarize_test_output(&lines(&["===== no tests ran in 0.01s ====="]), Some(5)), "No tests ran, but the run failed (exit 5)");

        let flutter = lines(&["00:01 +5: loading", "00:02 +12: All tests passed!"]);
        assert_eq!(summarize_test_output(&flutter, Some(0)), "12 passed");
        let flutter_fail = lines(&["00:03 +12 -1: Some tests failed."]);
        assert_eq!(summarize_test_output(&flutter_fail, Some(1)), "1 failed, 12 passed");

        let go = lines(&["ok  \tgithub.com/x/a\t0.01s", "?   \tgithub.com/x/c\t[no test files]", "ok  \tgithub.com/x/b\t0.02s"]);
        assert_eq!(summarize_test_output(&go, Some(0)), "2 packages passed");
        let go_fail = lines(&["--- FAIL: TestX (0.00s)", "FAIL\tgithub.com/x/a\t0.01s", "ok  \tgithub.com/x/b\t0.02s", "FAIL"]);
        assert_eq!(summarize_test_output(&go_fail, Some(1)), "1 package failed, 1 passed");

        assert_eq!(summarize_test_output(&lines(&["all good"]), Some(0)), "Passed");
        assert_eq!(summarize_test_output(&lines(&["boom"]), Some(2)), "Failed (exit 2)");
        assert_eq!(summarize_test_output(&[], None), "Stopped");
        assert_eq!(summarize_test_output(&cargo, Some(1)), "321 passed, but the run failed (exit 1)");
    }

    #[test]
    fn run_handle_is_send_and_sync() {
        fn check<T: Send + Sync>() {}
        check::<RunHandle>();
    }

    type Lines = Arc<Mutex<Vec<(String, bool)>>>;

    /// Starts `command` and returns its handle, collected lines and exit channel.
    fn start(command: &str, env: &[(String, String)]) -> (RunHandle, Lines, mpsc::Receiver<Option<i32>>) {
        let lines: Lines = Arc::default();
        let sink = Arc::clone(&lines);
        let (tx, rx) = mpsc::channel();
        let handle = spawn(
            Path::new(env!("CARGO_MANIFEST_DIR")),
            command,
            env,
            move |line, is_err| sink.lock().unwrap().push((line.to_string(), is_err)),
            move |code| {
                let _ = tx.send(code);
            },
        )
        .unwrap();
        (handle, lines, rx)
    }

    #[test]
    fn spawn_streams_lines_and_exit_code() {
        let command = if cfg!(windows) {
            "(echo hello)&(echo %OMNEX_RUN_TEST%)&(echo oops 1>&2)&exit /b 3"
        } else {
            "echo hello; echo $OMNEX_RUN_TEST; echo oops 1>&2; exit 3"
        };
        let env = [("OMNEX_RUN_TEST".to_string(), "from-env".to_string())];
        let (handle, lines, rx) = start(command, &env);
        assert!(handle.pid() > 0);
        let code = rx.recv_timeout(Duration::from_secs(20)).expect("the command should finish");
        assert_eq!(code, Some(3));
        let lines = lines.lock().unwrap().clone();
        let out: Vec<&str> = lines.iter().filter(|(_, e)| !e).map(|(l, _)| l.trim()).collect();
        let err: Vec<&str> = lines.iter().filter(|(_, e)| *e).map(|(l, _)| l.trim()).collect();
        assert!(out.contains(&"hello"), "{lines:?}");
        assert!(out.contains(&"from-env"), "{lines:?}");
        assert!(err.contains(&"oops"), "{lines:?}");
        assert!(!handle.is_running());
    }

    #[test]
    fn stop_ends_a_long_command() {
        let command = if cfg!(windows) { "ping -n 30 127.0.0.1" } else { "sleep 30" };
        let (handle, _lines, rx) = start(command, &[]);
        thread::sleep(Duration::from_millis(500));
        assert!(handle.is_running());
        let began = Instant::now();
        handle.stop();
        let code = rx.recv_timeout(Duration::from_secs(10));
        assert!(code.is_ok(), "on_exit was not called after stop()");
        assert!(began.elapsed() < Duration::from_secs(10));
        assert_ne!(code.unwrap(), Some(0));
        handle.stop(); // stopping twice is harmless
    }

    #[test]
    fn spawn_rejects_bad_input() {
        assert!(spawn(Path::new(env!("CARGO_MANIFEST_DIR")), "  ", &[], |_, _| {}, |_| {}).is_err());
        let missing = Path::new(env!("CARGO_MANIFEST_DIR")).join("no-such-folder-omnex");
        assert!(spawn(&missing, "echo x", &[], |_, _| {}, |_| {}).is_err());
    }

    #[test]
    fn pump_splits_lines_and_carriage_returns() {
        let got: Lines = Arc::default();
        let sink = Arc::clone(&got);
        let on_line = move |l: &str, e: bool| sink.lock().unwrap().push((l.to_string(), e));
        pump(&b"one\r\ntwo\nprogress 10%\rprogress 99%\rdone\nlast"[..], false, &on_line);
        let got: Vec<String> = got.lock().unwrap().iter().map(|(l, _)| l.clone()).collect();
        assert_eq!(got, ["one", "two", "done", "last"]);
    }
}
