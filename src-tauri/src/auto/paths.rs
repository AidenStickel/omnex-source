//! Autonomy: where the shared files live, and the path checks. Every path Omnex reads or writes for the
//! autonomy system sits under the root (`device.auto.root`, default `G:\OmnexWork\auto`) or the backups
//! folder (`device.auto.backups`, default `G:\OmnexBackups`). Names coming from the window or from report
//! files are single folder or file names, checked here, never paths (no `..`, no separators, no drive).

use std::path::{Component, Path, PathBuf};

pub const DEFAULT_ROOT: &str = r"G:\OmnexWork\auto";
pub const DEFAULT_BACKUPS: &str = r"G:\OmnexBackups";
/// The source checkout the scripts builder writes `scripts\auto\*.ps1` into.
pub const DEFAULT_REPO: &str = r"N:\CodingStuff\Omnex";
pub const ROOT_KEY: &str = "device.auto.root";
pub const BACKUPS_KEY: &str = "device.auto.backups";
pub const SCRIPTS_KEY: &str = "device.auto.scripts";
pub const REPO_KEY: &str = "device.auto.repo";

/// The scripts Omnex may start (the scripts builder writes them). Nothing else runs.
pub const SCRIPTS: &[&str] = &["backup-omnex.ps1", "rollback-omnex.ps1", "lab-start.ps1"];

/// The folders, read from settings (blank or missing = the defaults).
#[derive(Debug, Clone)]
pub struct Roots {
    pub root: PathBuf,
    pub backups: PathBuf,
    /// Folders searched for the scripts, in order.
    pub script_dirs: Vec<PathBuf>,
}

impl Roots {
    pub fn from_settings(get: impl Fn(&str) -> Option<String>) -> Roots {
        let pick = |k: &str, d: &str| get(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).unwrap_or_else(|| d.to_string());
        let root = PathBuf::from(pick(ROOT_KEY, DEFAULT_ROOT));
        let backups = PathBuf::from(pick(BACKUPS_KEY, DEFAULT_BACKUPS));
        let mut script_dirs = Vec::new();
        if let Some(s) = get(SCRIPTS_KEY).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
            script_dirs.push(PathBuf::from(s));
        }
        script_dirs.push(root.join("scripts"));
        script_dirs.push(PathBuf::from(pick(REPO_KEY, DEFAULT_REPO)).join("scripts").join("auto"));
        Roots { root, backups, script_dirs }
    }
    pub fn stop_file(&self) -> PathBuf { self.root.join("STOP") }
    pub fn reports(&self) -> PathBuf { self.root.join("reports") }
    pub fn answers(&self) -> PathBuf { self.root.join("answers") }
    pub fn status(&self) -> PathBuf { self.root.join("status.json") }
    pub fn lab_running(&self) -> PathBuf { self.root.join("lab").join("running.json") }

    /// The first existing copy of an allowed script, or None (missing scripts are reported, not an error).
    pub fn script(&self, name: &str) -> Option<PathBuf> {
        if !SCRIPTS.contains(&name) { return None; }
        self.script_dirs.iter().map(|d| d.join(name)).find(|p| p.is_file())
    }
}

/// A single plain name: letters, digits, `.`, `_`, `-` and spaces, not starting with a dot, 1..=128 chars.
pub fn plain_name(name: &str) -> bool {
    let n = name.trim();
    !n.is_empty()
        && n == name
        && n.len() <= 128
        && !n.starts_with('.')
        && n.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
        && {
            let mut comps = Path::new(n).components();
            matches!((comps.next(), comps.next()), (Some(Component::Normal(_)), None))
        }
}

/// A report or answer id: like a plain name but without spaces (it becomes `<id>.json`).
pub fn plain_id(id: &str) -> bool {
    plain_name(id) && !id.contains(' ')
}

/// `base\name`, only when `name` is a plain name and the result really is inside `base` (links resolved
/// when both exist).
pub fn child(base: &Path, name: &str) -> Option<PathBuf> {
    if !plain_name(name) { return None; }
    let p = base.join(name);
    if let (Ok(b), Ok(c)) = (base.canonicalize(), p.canonicalize())
        && (!c.starts_with(&b) || c == b)
    {
        return None;
    }
    Some(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_names_only() {
        for ok in ["2026-12-28_0300_5.12.0_pre-update", "abc", "r-1.json", "a b"] { assert!(plain_name(ok), "{ok}"); }
        for bad in ["", " a", "a ", "..", ".", ".hidden", "../x", "a/b", r"a\b", "C:", r"C:\x", "a:b", "x\0", &"x".repeat(129)] {
            assert!(!plain_name(bad), "{bad:?}");
        }
        assert!(plain_id("chg-20261228-0300"));
        assert!(!plain_id("a b"));
    }

    #[test]
    fn child_stays_inside() {
        let dir = std::env::temp_dir().join(format!("omnex-auto-paths-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("snap1")).unwrap();
        assert_eq!(child(&dir, "snap1"), Some(dir.join("snap1")));
        assert_eq!(child(&dir, ".."), None);
        assert_eq!(child(&dir, "../snap1"), None);
        assert_eq!(child(&dir, "missing"), Some(dir.join("missing")), "a missing child is still a plain child");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn roots_from_settings() {
        let r = Roots::from_settings(|_| None);
        assert_eq!(r.root, PathBuf::from(DEFAULT_ROOT));
        assert_eq!(r.backups, PathBuf::from(DEFAULT_BACKUPS));
        assert_eq!(r.stop_file(), PathBuf::from(DEFAULT_ROOT).join("STOP"));
        assert_eq!(r.script_dirs.len(), 2);
        let r = Roots::from_settings(|k| match k { ROOT_KEY => Some("  ".into()), SCRIPTS_KEY => Some("X:/s".into()), _ => None });
        assert_eq!(r.root, PathBuf::from(DEFAULT_ROOT), "blank = default");
        assert_eq!(r.script_dirs[0], PathBuf::from("X:/s"));
        assert_eq!(r.script("evil.ps1"), None, "only the three scripts may run");
    }
}
