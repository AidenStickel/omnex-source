//! Running a skill's script: the plan (pure, tested) and the run itself.
//!
//! Every run happens in `Documents\Omnex\Skills\<skill>\<stamp>\work`; files it makes are moved up to
//! `Documents\Omnex\Skills\<skill>\<stamp>` when it ends. The exact command is shown before it runs. With
//! the default "ask first" setting every run asks; with "trusted skills run freely" only skills the owner
//! marked trusted skip the question, and a command that points outside the work folder always asks.
//! Runs time out, and Omnex never runs a script nobody asked for.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;

/// The longest a script may run.
pub const TIMEOUT: Duration = Duration::from_secs(120);

/// How a script type is started: (program, arguments before the script path).
pub fn interpreter(script: &str) -> Option<(&'static str, &'static [&'static str])> {
    let ext = script.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    Some(match ext.as_str() {
        "py" => (if cfg!(windows) { "python" } else { "python3" }, &[]),
        "js" | "mjs" | "cjs" => ("node", &[]),
        "ps1" => ("powershell", &["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]),
        "sh" | "bash" => ("bash", &[]),
        "bat" | "cmd" => ("cmd", &["/C"]),
        "rb" => ("ruby", &[]),
        "pl" => ("perl", &[]),
        _ => return None,
    })
}

/// `Documents/Omnex/Skills/<skill>/<stamp>` and its `work` folder.
pub fn folders(documents: &Path, skill: &str, stamp: &str) -> (PathBuf, PathBuf) {
    let out = documents.join("Omnex").join("Skills").join(skill).join(stamp);
    let work = out.join("work");
    (out, work)
}

/// Folder name for one run: `2026-12-26_143005` (local time).
pub fn stamp(now: chrono::DateTime<chrono::Local>) -> String {
    now.format("%Y-%m-%d_%H%M%S").to_string()
}

/// An argument that points outside the work folder (an absolute path, a drive, `~` or `..`).
pub fn points_outside(arg: &str) -> bool {
    let a = arg.trim_matches(|c| c == '"' || c == '\'');
    let p = a.replace('\\', "/");
    p.starts_with('/') || p.starts_with('~') || p.split('/').any(|s| s == "..") || (p.len() > 1 && p.as_bytes()[1] == b':') || p.starts_with("file:")
}

/// Whether this run needs the owner's yes: always with "ask" (the default), and with "trusted" unless the
/// skill is trusted. A command that points outside the work folder always asks.
pub fn needs_ask(mode: &str, trusted: bool, args: &[String]) -> bool {
    if args.iter().any(|a| points_outside(a)) {
        return true;
    }
    !(mode == "trusted" && trusted)
}

fn quote(s: &str) -> String {
    if !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_./\\:=,@+".contains(c)) { s.to_string() } else { format!("\"{}\"", s.replace('"', "\\\"")) }
}

/// One planned run, shown to the owner exactly as it will start.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunPlan {
    pub skill: String,
    pub script: String,
    pub program: String,
    pub args: Vec<String>,
    /// The command line as shown: program, its flags, the script's full path and the arguments.
    pub display: String,
    pub work: PathBuf,
    pub out: PathBuf,
    pub ask: bool,
    pub timeout_s: u64,
}

/// Plans a script run. `script` is relative to the skill folder and must stay inside it.
#[allow(clippy::too_many_arguments)]
pub fn plan(skill: &str, skill_dir: &Path, script: &str, args: &[String], documents: &Path, stamp: &str, mode: &str, trusted: bool) -> Result<RunPlan, String> {
    let rel = crate::skills::safe_rel(script).ok_or_else(|| "That script path isn't inside the skill.".to_string())?;
    let (program, pre) = interpreter(script).ok_or_else(|| format!("Omnex doesn't know how to start {script}."))?;
    if args.len() > 20 || args.iter().any(|a| a.len() > 500 || a.contains('\n')) {
        return Err("Too many or too long arguments.".into());
    }
    let path = skill_dir.join(rel);
    let (out, work) = folders(documents, skill, stamp);
    let mut all: Vec<String> = pre.iter().map(|s| s.to_string()).collect();
    all.push(path.display().to_string());
    all.extend(args.iter().cloned());
    let display = std::iter::once(program.to_string()).chain(all.iter().map(|a| quote(a))).collect::<Vec<_>>().join(" ");
    Ok(RunPlan { skill: skill.into(), script: script.into(), program: program.into(), args: all, display, work, out, ask: needs_ask(mode, trusted, args), timeout_s: TIMEOUT.as_secs() })
}

/// What a finished run reports.
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub ok: bool,
    pub code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub ms: u64,
    /// Files moved from the work folder to the output folder.
    pub outputs: Vec<String>,
}

fn tail(b: &[u8], n: usize) -> String {
    let s = String::from_utf8_lossy(b);
    let c: Vec<char> = s.chars().collect();
    c[c.len().saturating_sub(n)..].iter().collect()
}

/// Runs a planned (and, where needed, approved) script, then moves new top-level files out of `work`.
pub fn run(p: &RunPlan, skill_dir: &Path) -> RunResult {
    let start = Instant::now();
    if let Err(e) = std::fs::create_dir_all(&p.work) {
        return RunResult { stderr: format!("Couldn't make the work folder: {e}"), ..Default::default() };
    }
    let mut c = std::process::Command::new(&p.program);
    c.args(&p.args).current_dir(&p.work).stdin(std::process::Stdio::null());
    c.env("OMNEX_SKILL_DIR", skill_dir).env("OMNEX_WORK_DIR", &p.work).env("OMNEX_OUTPUT_DIR", &p.out);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out_file = p.work.join(".omnex-stdout.txt");
    let err_file = p.work.join(".omnex-stderr.txt");
    let (Ok(o), Ok(e)) = (std::fs::File::create(&out_file), std::fs::File::create(&err_file)) else {
        return RunResult { stderr: "Couldn't capture the script's output.".into(), ..Default::default() };
    };
    c.stdout(o).stderr(e);
    let mut child = match c.spawn() {
        Ok(ch) => ch,
        Err(e) => return RunResult { stderr: format!("Couldn't start {}: {e}. Is it installed?", p.program), ms: start.elapsed().as_millis() as u64, ..Default::default() },
    };
    let limit = Duration::from_secs(p.timeout_s);
    let (code, timed_out) = loop {
        match child.try_wait() {
            Ok(Some(st)) => break (st.code(), false),
            Ok(None) if start.elapsed() >= limit => {
                crate::code::agent::kill_tree(&mut child);
                break (None, true);
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => break (None, false),
        }
    };
    let stdout = tail(&std::fs::read(&out_file).unwrap_or_default(), 6000);
    let stderr = tail(&std::fs::read(&err_file).unwrap_or_default(), 3000);
    let _ = std::fs::remove_file(&out_file);
    let _ = std::fs::remove_file(&err_file);
    let outputs = collect(&p.work, &p.out);
    RunResult { ok: code == Some(0) && !timed_out, code, timed_out, stdout, stderr, ms: start.elapsed().as_millis() as u64, outputs }
}

/// Moves the files a run made from `work` up into the output folder; returns their new paths.
pub fn collect(work: &Path, out: &Path) -> Vec<String> {
    let mut moved = vec![];
    let Ok(rd) = std::fs::read_dir(work) else { return moved };
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !p.is_file() {
            continue;
        }
        let dest = out.join(&name);
        if std::fs::rename(&p, &dest).is_ok() {
            moved.push(dest.display().to_string());
        }
    }
    moved.sort();
    moved
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_and_output_folders() {
        let (out, work) = folders(Path::new("D"), "make-pdf", "2026-12-26_140000");
        assert_eq!(out, Path::new("D").join("Omnex").join("Skills").join("make-pdf").join("2026-12-26_140000"));
        assert_eq!(work, out.join("work"));
        let t = chrono::TimeZone::with_ymd_and_hms(&chrono::Local, 2026, 12, 26, 14, 30, 5).unwrap();
        assert_eq!(stamp(t), "2026-12-26_143005");
    }

    #[test]
    fn interpreters() {
        assert_eq!(interpreter("scripts/a.PY").unwrap().0, if cfg!(windows) { "python" } else { "python3" });
        assert_eq!(interpreter("x.ps1").unwrap().1, &["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]);
        assert_eq!(interpreter("run.mjs").unwrap().0, "node");
        assert!(interpreter("tool.exe").is_none() && interpreter("README.md").is_none());
    }

    #[test]
    fn asks_unless_trusted_and_inside_the_work_folder() {
        let none: Vec<String> = vec![];
        assert!(needs_ask("ask", true, &none), "ask mode always asks");
        assert!(needs_ask("trusted", false, &none), "untrusted skills ask");
        assert!(!needs_ask("trusted", true, &none));
        for a in ["C:\\Users\\me\\x.txt", "/etc/passwd", "~/x", "../up", "a/../../b", "\"D:/x\""] {
            assert!(needs_ask("trusted", true, &[a.to_string()]), "{a}");
        }
        assert!(!needs_ask("trusted", true, &["out.pdf".into(), "--title=Hi".into()]));
    }

    #[test]
    fn the_plan_shows_the_exact_command() {
        let p = plan("make-pdf", Path::new("S"), "scripts/build.py", &["notes.md".into(), "My Title".into()], Path::new("D"), "st", "ask", false).unwrap();
        let script = Path::new("S").join("scripts").join("build.py").display().to_string();
        assert_eq!(p.args, vec![script.clone(), "notes.md".into(), "My Title".into()]);
        assert!(p.display.ends_with(&format!("{} notes.md \"My Title\"", quote(&script))), "{}", p.display);
        assert!(p.ask);
        assert_eq!(p.work, Path::new("D").join("Omnex").join("Skills").join("make-pdf").join("st").join("work"));
        assert!(plan("x", Path::new("S"), "../evil.py", &[], Path::new("D"), "st", "ask", false).is_err());
        assert!(plan("x", Path::new("S"), "a.exe", &[], Path::new("D"), "st", "ask", false).is_err());
        assert!(plan("x", Path::new("S"), "a.py", &["a\nb".into()], Path::new("D"), "st", "ask", false).is_err());
        assert!(!plan("x", Path::new("S"), "a.py", &[], Path::new("D"), "st", "trusted", true).unwrap().ask);
    }

    #[test]
    fn a_script_runs_in_the_work_folder_and_its_files_move_out() {
        if !crate::local_skills::tools_on_path("node") {
            return; // Node.js isn't on this machine
        }
        let root = std::env::temp_dir().join(format!("omnex-skill-run-{}", std::process::id()));
        let skill = root.join("skill");
        std::fs::create_dir_all(skill.join("scripts")).unwrap();
        std::fs::write(skill.join("scripts").join("hello.js"), "require('fs').writeFileSync('hello.txt', 'hi ' + process.argv[2]); console.log('ok');").unwrap();
        let p = plan("hello", &skill, "scripts/hello.js", &["there".into()], &root, "st", "trusted", true).unwrap();
        assert!(!p.ask);
        let r = run(&p, &skill);
        assert!(r.ok, "{r:?}");
        assert_eq!(r.stdout.trim(), "ok");
        let out = p.out.join("hello.txt");
        assert_eq!(r.outputs, vec![out.display().to_string()]);
        assert_eq!(std::fs::read_to_string(out).unwrap(), "hi there");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn outputs_move_out_of_the_work_folder() {
        let root = std::env::temp_dir().join(format!("omnex-skill-collect-{}", std::process::id()));
        let work = root.join("work");
        std::fs::create_dir_all(work.join("sub")).unwrap();
        std::fs::write(work.join("report.pdf"), b"x").unwrap();
        std::fs::write(work.join(".hidden"), b"x").unwrap();
        let moved = collect(&work, &root);
        assert_eq!(moved, vec![root.join("report.pdf").display().to_string()]);
        assert!(work.join(".hidden").exists() && work.join("sub").is_dir());
        let _ = std::fs::remove_dir_all(&root);
    }
}
