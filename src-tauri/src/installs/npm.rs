//! New PC setup: command-line coding agents Omnex installs with npm (Node.js's package manager) from a
//! fixed list, never a typed name. `npm install --global <packages>` runs as an argument list with no
//! console window, streamed to the Downloads bar like a winget install. Package names were checked on
//! the npm registry (registry.npmjs.org, 2026-12-26): OpenCode moved from `opencode-ai` to
//! `@opencode/cli`, and Pi moved from `@mariozechner/pi-coding-agent` to `@earendil-works/pi-coding-agent`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::{ipc::Channel, AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::server::install::Progress;
use crate::storage::Db;

const LONG: Duration = Duration::from_secs(20 * 60);

/// One npm install: catalog id, display name, the packages (in order), the program it adds, about how big.
#[derive(Debug, PartialEq)]
pub(crate) struct NpmPackage {
    pub id: &'static str,
    pub name: &'static str,
    pub packages: &'static [&'static str],
    /// Programs the install puts on PATH (detection looks for every one).
    pub programs: &'static [&'static str],
    pub size_mb: u32,
}

pub(crate) const NPM_PACKAGES: &[NpmPackage] = &[
    NpmPackage { id: "codex-cli", name: "Codex CLI", packages: &["@openai/codex"], programs: &["codex"], size_mb: 150 },
    NpmPackage { id: "opencode", name: "OpenCode", packages: &["@opencode/cli"], programs: &["opencode"], size_mb: 100 },
    NpmPackage { id: "gemini-cli", name: "Gemini CLI", packages: &["@google/gemini-cli"], programs: &["gemini"], size_mb: 125 },
    NpmPackage { id: "pi", name: "Pi coding agent", packages: &["@earendil-works/pi-coding-agent", "pi-acp"], programs: &["pi", "pi-acp"], size_mb: 30 },
];

pub(crate) fn package(id: &str) -> Option<&'static NpmPackage> {
    NPM_PACKAGES.iter().find(|p| p.id == id)
}

/// A package name npm accepts and that can't be read as an option or a path.
pub(crate) fn safe_name(n: &str) -> bool {
    // `name` or `@scope/name`: lowercase letters, digits, - . _, and no part that starts with a dot or dash.
    let parts: Vec<&str> = match n.strip_prefix('@') {
        Some(scoped) => scoped.split('/').collect(),
        None => vec![n],
    };
    let want = if n.starts_with('@') { 2 } else { 1 };
    parts.len() == want
        && parts.iter().all(|p| !p.is_empty() && !p.starts_with(['.', '-', '_']) && p.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '.' | '_')))
}

pub(crate) fn install_args(p: &NpmPackage) -> Vec<String> {
    let mut a: Vec<String> = ["install", "--global", "--no-fund", "--no-audit"].iter().map(|s| s.to_string()).collect();
    a.extend(p.packages.iter().map(|s| s.to_string()));
    a
}

pub(crate) fn uninstall_args(p: &NpmPackage) -> Vec<String> {
    let mut a = vec!["uninstall".to_string(), "--global".to_string()];
    a.extend(p.packages.iter().map(|s| s.to_string()));
    a
}

/// npm itself: on PATH or in Node.js's usual folder.
pub(crate) fn npm_program() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["npm.cmd", "npm.exe"] } else { &["npm"] };
    let extra = [
        std::env::var_os("ProgramFiles").map(|v| PathBuf::from(v).join("nodejs")),
        Some(PathBuf::from("/usr/local/bin")),
        Some(PathBuf::from("/opt/homebrew/bin")),
    ];
    super::find(names, &extra)
}

/// Folders npm puts global programs in (so a fresh install is found before Omnex restarts).
pub(crate) fn global_dirs() -> Vec<Option<PathBuf>> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from);
    vec![
        std::env::var_os("APPDATA").map(|v| PathBuf::from(v).join("npm")),
        home.as_ref().map(|h| h.join(".npm-global").join("bin")),
        Some(PathBuf::from("/usr/local/bin")),
        Some(PathBuf::from("/opt/homebrew/bin")),
    ]
}

/// Installs one listed package set; `run` gets npm's argument list (tests pass a fake runner).
pub(crate) async fn install_with<F, Fut>(id: &str, run: F) -> AppResult<()>
where
    F: FnOnce(Vec<String>) -> Fut,
    Fut: std::future::Future<Output = AppResult<(bool, Vec<String>)>>,
{
    let p = package(id).ok_or_else(|| AppError::Invalid("Omnex installs only the npm tools on its own list.".into()))?;
    if !p.packages.iter().all(|n| safe_name(n)) {
        return Err(AppError::Invalid("That package name isn't allowed.".into()));
    }
    let (ok, tail) = run(install_args(p)).await?;
    if ok {
        Ok(())
    } else {
        let last = tail.iter().rev().find(|l| !l.trim().is_empty()).map(|l| format!(" npm said: {}", l.trim())).unwrap_or_default();
        Err(AppError::Invalid(format!("{} wasn't installed.{last}", p.name)))
    }
}

/// The Installs page's npm route (from `installs_install`): progress lines go to the dialog and the Downloads bar.
pub(crate) async fn install(app: &AppHandle, id: &str, on_progress: &Channel<Progress>) -> AppResult<String> {
    let p = package(id).ok_or_else(|| AppError::Invalid("Unknown npm tool.".into()))?;
    let npm = npm_program().ok_or_else(|| AppError::Invalid(format!("{} needs Node.js. Install Node.js first (Installs → Coding & Game dev → Node.js), then restart Omnex.", p.name)))?;
    let _ = on_progress.send(Progress { stage: "start".into(), pct: None, line: format!("Installing {} with npm…", p.name) });
    let send = |l: &str| {
        let line = l.trim();
        if !line.is_empty() {
            let _ = on_progress.send(Progress { stage: "install".into(), pct: None, line: line.chars().take(200).collect() });
        }
    };
    let runner = npm.clone();
    install_with(id, |args| async move { crate::server::cmd::stream(crate::server::cmd::command(&runner, &args), LONG, send).await }).await?;
    let folder = npm_prefix(&npm).await.unwrap_or_else(|| "npm's global folder".into());
    crate::dltrack::dest(Path::new(&folder));
    let db = app.state::<Db>();
    let _ = db.audit("installs.npm", &format!("{id} → {}", p.packages.join(" ")));
    let _ = super::downloads::remember(&db, id, super::downloads::Record { how: super::downloads::How::Npm, folder: folder.clone(), files: Vec::new(), at: super::downloads::chrono_now() });
    let _ = on_progress.send(Progress { stage: "done".into(), pct: Some(100.0), line: format!("{} is installed.", p.name) });
    Ok(folder)
}

async fn npm_prefix(npm: &Path) -> Option<String> {
    let out = tokio::time::timeout(Duration::from_secs(10), crate::server::cmd::command(npm, &["prefix".into(), "--global".into()]).output()).await.ok()?.ok()?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then_some(s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn every_npm_tool_has_safe_official_names() {
        let mut ids = std::collections::HashSet::new();
        for p in NPM_PACKAGES {
            assert!(ids.insert(p.id), "duplicate {}", p.id);
            assert!(!p.packages.is_empty() && !p.programs.is_empty(), "{}", p.id);
            for n in p.packages {
                assert!(safe_name(n), "{n}");
            }
            assert!(super::super::download_url(p.id).is_some_and(|u| u.starts_with("https://")), "{}", p.id);
        }
        // The retired names are never installed.
        assert!(NPM_PACKAGES.iter().all(|p| !p.packages.contains(&"opencode-ai") && !p.packages.contains(&"@mariozechner/pi-coding-agent")));
        assert_eq!(package("opencode").unwrap().packages, &["@opencode/cli"]);
        assert_eq!(package("pi").unwrap().packages, &["@earendil-works/pi-coding-agent", "pi-acp"]);
    }

    #[test]
    fn names_that_look_like_options_or_paths_are_refused() {
        for bad in ["", "-g", "--prefix=C:/x", "../evil", "a b", "@x/y/z", "C:\\x", "pkg;rm", "a/b", "@/x", ".hidden", "@x/..", "Upper"] {
            assert!(!safe_name(bad), "{bad}");
        }
        assert!(safe_name("@google/gemini-cli") && safe_name("pi-acp"));
    }

    #[test]
    fn install_args_are_a_fixed_list() {
        let a = install_args(package("pi").unwrap());
        assert_eq!(a, vec!["install", "--global", "--no-fund", "--no-audit", "@earendil-works/pi-coding-agent", "pi-acp"]);
        assert_eq!(uninstall_args(package("gemini-cli").unwrap()), vec!["uninstall", "--global", "@google/gemini-cli"]);
    }

    #[tokio::test]
    async fn only_listed_tools_reach_npm_and_failures_explain() {
        let seen: Arc<Mutex<Option<Vec<String>>>> = Arc::new(Mutex::new(None));
        let s = seen.clone();
        let r = install_with("left-pad", move |a| {
            *s.lock().unwrap() = Some(a);
            std::future::ready(Ok((true, vec![])))
        })
        .await;
        assert!(r.is_err() && seen.lock().unwrap().is_none());
        let r = install_with("opencode", |_| std::future::ready(Ok((false, vec!["npm error code EACCES".to_string(), String::new()])))).await;
        assert!(r.unwrap_err().to_string().contains("EACCES"));
        assert!(install_with("gemini-cli", |_| std::future::ready(Ok((true, vec![])))).await.is_ok());
    }
}
