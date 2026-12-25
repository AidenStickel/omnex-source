//! The scan: apps (Start menu, uninstall list, Installs page), project folders under the code folders, the
//! home folder's own folders, and Omnex projects and chats. Names and paths only; folders are only listed.
//!
//! No count limits: the walk stops only when its time or folder-listing budget runs out (`Budget`), and
//! "Include more" gives a bigger budget and one more level. Roots are only the code folders and the home
//! folder, so a whole drive is never walked.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::names::{app_key, editor_tags, is_excluded, junk_app, lower, openable_exe, path_key, GUI_TOOLS};
use super::{ScanFs, ScanInput, Target};

/// How long and how deep the project walk may go. Quantity is never capped; time and disk work are.
#[derive(Clone, Debug)]
pub struct Budget {
    /// Stop walking after this moment (None = no time limit, for tests).
    pub until: Option<Instant>,
    /// Stop after this many folder listings (None = no limit).
    pub max_listed: Option<usize>,
    /// Folders below a code folder that are looked into when they aren't projects themselves.
    pub depth: u8,
}

impl Default for Budget {
    fn default() -> Self {
        Self { until: None, max_listed: None, depth: 1 }
    }
}

impl Budget {
    /// A normal update: 20 seconds of folder listing, one level below each code folder.
    pub fn normal() -> Self {
        Self { until: Some(Instant::now() + Duration::from_secs(20)), max_listed: None, depth: 1 }
    }
    /// "Include more": two minutes and three levels down.
    pub fn more() -> Self {
        Self { until: Some(Instant::now() + Duration::from_secs(120)), max_listed: None, depth: 3 }
    }
    fn spent(&self, listed: usize) -> bool {
        self.max_listed.is_some_and(|m| listed >= m) || self.until.is_some_and(|u| Instant::now() >= u)
    }
}

/// What the scan found, and whether the walk ran out of budget before it saw every folder.
#[derive(Default, Debug)]
pub struct ScanResult {
    pub targets: Vec<Target>,
    pub listed: usize,
    pub out_of_budget: bool,
}

/// Files that mark a project folder, with the tag each gives.
const MARKERS: &[(&str, &str)] = &[
    ("project.godot", "godot"),
    ("package.json", "node"),
    ("Cargo.toml", "rust"),
    ("pyproject.toml", "python"),
    ("requirements.txt", "python"),
    ("go.mod", "go"),
    ("pom.xml", "java"),
    ("build.gradle", "java"),
    ("build.gradle.kts", "java"),
    ("settings.gradle", "java"),
    ("CMakeLists.txt", "cpp"),
    ("pubspec.yaml", "flutter"),
    ("composer.json", "php"),
    ("Gemfile", "ruby"),
    ("default.project.json", "roblox"),
];
const SKIP_DIRS: &[&str] = &["node_modules", "target", "build", "dist", "out", "bin", "obj", "venv", ".venv", "__pycache__", "worktrees", "vendor", "packages", "library", "temp", "tmp", "_tmp", "cache"];

enum Seen {
    Project(Vec<String>),
    WorktreeCopy,
    Plain,
}

fn classify(entries: &[(String, bool)]) -> Seen {
    let mut tags = Vec::new();
    for (name, is_dir) in entries {
        if name == ".git" {
            if !is_dir {
                // A .git *file*: a worktree (or submodule) of another repo. Its main repo gives the command.
                return Seen::WorktreeCopy;
            }
            tags.push("git".to_string());
        }
        if !is_dir {
            if let Some((_, t)) = MARKERS.iter().find(|(m, _)| m.eq_ignore_ascii_case(name)) {
                tags.push(t.to_string());
            }
            let l = lower(name);
            if l.ends_with(".sln") || l.ends_with(".csproj") {
                tags.push("dotnet".into());
            }
        }
    }
    let has = |n: &str| entries.iter().any(|(e, d)| *d && e.eq_ignore_ascii_case(n));
    if has("Assets") && has("ProjectSettings") {
        tags.push("unity".into());
    }
    tags.sort();
    tags.dedup();
    if tags.is_empty() { Seen::Plain } else { Seen::Project(tags) }
}

/// The usual code folders that exist on this computer (used when the owner hasn't set any).
pub fn default_code_roots(fs: &dyn ScanFs, drives: &[PathBuf], home: Option<&Path>) -> Vec<PathBuf> {
    const TOP: &[&str] = &["CodingStuff", "Code", "Coding", "Projects", "Dev", "Development", "Repos", "GitHub", "Source", "src", "Work"];
    const IN_HOME: &[&str] = &["source/repos", "Documents/GitHub", "Documents/Projects", "Documents/Godot", "Projects", "Code", "code", "dev", "Developer", "repos", "GitHub", "src"];
    let mut out: Vec<PathBuf> = Vec::new();
    let add = |p: PathBuf, out: &mut Vec<PathBuf>| {
        if fs.is_dir(&p) && !out.iter().any(|o| path_key(&o.to_string_lossy()) == path_key(&p.to_string_lossy())) {
            out.push(p);
        }
    };
    for d in drives {
        if let Some(entries) = fs.list(d) {
            for (name, is_dir) in entries {
                if is_dir && TOP.iter().any(|t| t.eq_ignore_ascii_case(&name)) {
                    add(d.join(&name), &mut out);
                }
            }
        }
    }
    if let Some(h) = home {
        for rel in IN_HOME {
            let mut p = h.to_path_buf();
            for part in rel.split('/') {
                p = p.join(part);
            }
            add(p, &mut out);
        }
    }
    out
}


struct Walk<'a> {
    fs: &'a dyn ScanFs,
    ex: &'a [String],
    budget: &'a Budget,
    listed: usize,
    out_of_budget: bool,
    /// (target, is a worktree copy)
    found: Vec<(Target, bool)>,
}

impl Walk<'_> {
    fn list(&mut self, dir: &Path) -> Option<Vec<(String, bool)>> {
        if self.budget.spent(self.listed) {
            self.out_of_budget = true;
            return None;
        }
        let entries = self.fs.list(dir)?;
        self.listed += 1;
        Some(entries)
    }

    fn walk(&mut self, dir: &Path, depth: u8) {
        let Some(entries) = self.list(dir) else { return };
        for (name, is_dir) in entries {
            if self.out_of_budget {
                return;
            }
            if !is_dir || name.starts_with('.') || name.starts_with('$') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
                continue;
            }
            let p = dir.join(&name);
            let ps = p.to_string_lossy().into_owned();
            if is_excluded(&ps, self.ex) {
                continue;
            }
            let Some(inner) = self.list(&p) else { continue };
            let id = format!("project:{}", path_key(&ps));
            match classify(&inner) {
                Seen::WorktreeCopy => self.found.push((Target { id, kind: "project".into(), name, path: ps, ..Default::default() }, true)),
                Seen::Project(tags) => self.found.push((Target { id, kind: "project".into(), name, path: ps, tags, ..Default::default() }, false)),
                Seen::Plain if depth > 0 => self.walk(&p, depth - 1),
                Seen::Plain => {}
            }
        }
    }
}

/// Lists everything that can get a voice command. Names and paths only.
#[cfg(test)]
pub fn scan(fs: &dyn ScanFs, input: &ScanInput) -> Vec<Target> {
    scan_full(fs, input).targets
}

/// The scan, with how many folders were listed and whether the budget ran out.
pub fn scan_full(fs: &dyn ScanFs, input: &ScanInput) -> ScanResult {
    let ex = &input.exclude;
    let mut out: Vec<Target> = Vec::new();
    // ---- apps: Start menu, then the uninstall list and the Installs page add program files ----
    let mut apps: Vec<Target> = Vec::new();
    let mut by_name: HashMap<String, usize> = HashMap::new();
    for (label, path) in &input.start_menu {
        let p = path.to_string_lossy();
        if junk_app(label) || is_excluded(label, ex) || is_excluded(&p, ex) {
            continue;
        }
        let spoken = app_key(label);
        if spoken.is_empty() || by_name.contains_key(&spoken) {
            continue;
        }
        by_name.insert(spoken.clone(), apps.len());
        apps.push(Target { id: format!("app:{spoken}"), kind: "app".into(), name: label.clone(), path: p.into_owned(), exe: None, shortcut: true, label: label.clone(), tags: editor_tags(label, None) });
    }
    let add_exe = |name: &str, exe: &str, apps: &mut Vec<Target>, by_name: &mut HashMap<String, usize>| {
        if junk_app(name) || is_excluded(name, ex) || is_excluded(exe, ex) || !openable_exe(fs, exe) {
            return;
        }
        let spoken = app_key(name);
        if spoken.is_empty() {
            return;
        }
        if let Some(&i) = by_name.get(&spoken) {
            let a = &mut apps[i];
            if a.exe.is_none() {
                a.exe = Some(exe.to_string());
                a.tags = editor_tags(&a.name, Some(exe));
            }
            return;
        }
        by_name.insert(spoken.clone(), apps.len());
        // "Audacity 3.7.9 (User)" shows as "Audacity 3.7.9".
        let shown = name.split(" (").next().unwrap_or(name).trim().to_string();
        apps.push(Target { id: format!("app:{spoken}"), kind: "app".into(), name: shown, path: exe.to_string(), exe: Some(exe.to_string()), shortcut: false, label: String::new(), tags: editor_tags(name, Some(exe)) });
    };
    for (name, icon) in &input.uninstall {
        if let Some(exe) = icon {
            add_exe(name, exe, &mut apps, &mut by_name);
        }
    }
    for (id, path) in &input.tools {
        if let Some((_, label)) = GUI_TOOLS.iter().find(|(t, _)| t == id) {
            add_exe(label, path, &mut apps, &mut by_name);
        }
    }
    out.extend(apps);

    // ---- project folders under the code folders ----
    let mut w = Walk { fs, ex, budget: &input.budget, listed: 0, out_of_budget: false, found: Vec::new() };
    for root in &input.code_roots {
        if !is_excluded(&root.to_string_lossy(), ex) {
            w.walk(root, input.budget.depth);
        }
    }
    let (listed, out_of_budget, projects) = (w.listed, w.out_of_budget, w.found);
    // Copies: "RovePlay-fix" or "ebss-game-hub-p4" next to "RovePlay" / "ebss-game-hub" give no command.
    // A set and a look at each separator keep this fast with thousands of projects.
    let names: HashSet<String> = projects.iter().filter(|(_, copy)| !copy).map(|(t, _)| lower(&t.name)).collect();
    let is_copy_name = |n: &str| {
        let n = lower(n);
        n.char_indices().any(|(i, c)| i > 0 && matches!(c, '-' | '_' | ' ' | '.') && names.contains(&n[..i]))
    };
    let mut seen_ids = HashSet::new();
    for (t, copy) in projects {
        if copy || is_copy_name(&t.name) || !seen_ids.insert(t.id.clone()) {
            continue;
        }
        out.push(t);
    }

    // ---- folders: the code folders themselves and the home folder's own folders ----
    let folder = |p: &Path, out: &mut Vec<Target>| {
        let ps = p.to_string_lossy().into_owned();
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| ps.clone());
        let id = format!("folder:{}", path_key(&ps));
        if !is_excluded(&ps, ex) && !out.iter().any(|t| t.id == id) {
            out.push(Target { id, kind: "folder".into(), name, path: ps, ..Default::default() });
        }
    };
    for root in &input.code_roots {
        folder(root, &mut out);
    }
    if let Some(home) = &input.home
        && let Some(entries) = fs.list(home)
    {
        // Built-in places (desktop, documents...) and system folders already have commands or aren't for people.
        const SKIP: &[&str] = &[
            "desktop", "documents", "downloads", "pictures", "music", "videos", "movies", "appdata", "application data", "cookies", "local settings", "nethood",
            "printhood", "recent", "sendto", "start menu", "templates", "my documents", "contacts", "favorites", "links", "saved games", "searches", "3d objects",
            "library", "applications", "public", "intelgraphicsprofiles", "ansel", "scoop", "miniconda3", "anaconda3", "go", "snap",
        ];
        for (name, is_dir) in entries {
            if !is_dir || name.starts_with('.') || SKIP.contains(&lower(&name).as_str()) {
                continue;
            }
            folder(&home.join(&name), &mut out);
        }
    }

    // ---- Omnex projects and chats (names only, every one) ----
    let mut ids: HashSet<String> = out.iter().map(|t| t.id.clone()).collect();
    for p in &input.omnex_projects {
        let id = format!("omnex_project:{}", lower(p.trim()));
        if !p.trim().is_empty() && !is_excluded(p, ex) && ids.insert(id.clone()) {
            out.push(Target { id, kind: "omnex_project".into(), name: p.trim().to_string(), ..Default::default() });
        }
    }
    for c in &input.omnex_chats {
        let t = c.trim();
        let id = format!("omnex_chat:{}", lower(t));
        if !t.is_empty() && !lower(t).starts_with("new chat") && !is_excluded(t, ex) && ids.insert(id.clone()) {
            out.push(Target { id, kind: "omnex_chat".into(), name: t.to_string(), ..Default::default() });
        }
    }
    ScanResult { targets: out, listed, out_of_budget }
}
