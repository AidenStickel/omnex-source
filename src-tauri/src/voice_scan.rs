//! "Update voice commands" (owner idea, 2026-12-24): Omnex makes voice commands for this computer.
//!
//! 1. Scan (plain code, free): Start menu and installed programs, project folders under the code folders,
//!    a few common folders, the Installs page's tools, and Omnex projects and chats. Names and paths only:
//!    the scanner only lists folders and never opens a file (`ScanFs` has no way to read one).
//!    Sensitive folders (anything with "EverBetter" in it, plus the owner's own list) are skipped, and
//!    duplicate worktree copies (a `.git` *file*, or `RovePlay-fix` next to `RovePlay`) give no command.
//! 2. Suggest (the local AI only, free): compact batches go to LM Studio, llama.cpp or Ollama on this
//!    computer with thinking off. Never a cloud model. Without a local AI, plain "open <name>" commands.
//! 3. Check (plain code): a suggestion may only open scanned targets (open, or open a folder in an editor
//!    app); anything else, or anything malformed, is dropped.
//! 4. The window shows a review list; nothing is active until the owner approves it. Approved commands are
//!    saved per computer in `device.voice.learned` (never synced) and matched like built-ins (zero tokens).
//! 5. Opening a learned target runs here (`voice_learned_open`) and only for targets in an approved command.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};

pub const LEARNED_KEY: &str = "device.voice.learned";
pub const SCAN_KEY: &str = "device.voice.scan";
pub const PROGRESS_EVENT: &str = "omnex://voice-scan-progress";

/// Always skipped, whatever the owner's list says.
const ALWAYS_EXCLUDED: &[&str] = &["everbetter"];
const MAX_PROJECTS: usize = 400;
const MAX_LISTED_DIRS: usize = 6000;
const MAX_HOME_FOLDERS: usize = 25;
const MAX_CHATS: usize = 25;
const MAX_STEPS: usize = 5;
const MAX_WORDS: usize = 6;
/// Things per AI request: small enough that a 4B model answers every one within the token limit.
pub const BATCH: usize = 15;

/// Folder listing only. Deliberately has no "read a file" method.
pub trait ScanFs {
    /// The entries of a folder: (name, is_folder). None when it can't be listed.
    fn list(&self, dir: &Path) -> Option<Vec<(String, bool)>>;
    fn is_file(&self, p: &Path) -> bool;
    fn is_dir(&self, p: &Path) -> bool;
}

pub struct RealFs;

impl ScanFs for RealFs {
    fn list(&self, dir: &Path) -> Option<Vec<(String, bool)>> {
        let rd = std::fs::read_dir(dir).ok()?;
        Some(rd.flatten().map(|e| (e.file_name().to_string_lossy().into_owned(), e.file_type().map(|t| t.is_dir()).unwrap_or(false))).collect())
    }
    fn is_file(&self, p: &Path) -> bool {
        p.is_file()
    }
    fn is_dir(&self, p: &Path) -> bool {
        p.is_dir()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Target {
    pub id: String,
    /// app | project | folder | omnex_project | omnex_chat
    pub kind: String,
    pub name: String,
    pub path: String,
    /// The program file, when known (uninstall list or Installs page). Needed for "open X in this app".
    pub exe: Option<String>,
    /// Has a Start menu shortcut (opened through the built-in "open <app>").
    pub shortcut: bool,
    /// The Start menu label, as `open_app` finds it.
    pub label: String,
    /// git, godot, node, rust, python, unity, dotnet... and for apps: editor:code, editor:godot...
    pub tags: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LStep {
    pub action: String,
    pub args: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub phrase: String,
    /// app | project | folder | omnex | group
    pub kind: String,
    pub steps: Vec<LStep>,
    pub targets: Vec<String>,
    /// plain | ai
    pub source: String,
}

/// What the scan gets from the rest of Omnex (gathered by the command; plain data in tests).
#[derive(Default)]
pub struct ScanInput {
    pub code_roots: Vec<PathBuf>,
    pub home: Option<PathBuf>,
    pub exclude: Vec<String>,
    /// Start menu shortcuts: (label, path).
    pub start_menu: Vec<(String, PathBuf)>,
    /// Uninstall list: (display name, program file from DisplayIcon).
    pub uninstall: Vec<(String, Option<String>)>,
    /// Installs page tools that are installed: (id, program path).
    pub tools: Vec<(String, String)>,
    pub omnex_projects: Vec<String>,
    pub omnex_chats: Vec<String>,
}

// ---------- names ----------

fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// A path as an id part: lowercase with forward slashes.
fn path_key(p: &str) -> String {
    lower(&p.replace('\\', "/")).trim_end_matches('/').to_string()
}

/// "finance_tracker" → "finance tracker", "KingdomGame" → "kingdom game", "Audacity 3.7.9" → "audacity",
/// "Godot (x64)" → "godot".
pub fn spoken_name(raw: &str) -> String {
    let no_brackets: String = {
        let mut out = String::new();
        let mut depth = 0;
        for c in raw.chars() {
            match c {
                '(' | '[' => depth += 1,
                ')' | ']' if depth > 0 => depth -= 1,
                _ if depth == 0 => out.push(c),
                _ => {}
            }
        }
        out
    };
    // Split camelCase: a lowercase letter followed by an uppercase one.
    let chars: Vec<char> = no_brackets.chars().collect();
    let mut split = String::new();
    for (i, c) in chars.iter().enumerate() {
        if i > 0 && c.is_uppercase() && chars[i - 1].is_lowercase() {
            split.push(' ');
        }
        split.push(*c);
    }
    let cleaned: String = split.chars().map(|c| if c.is_alphanumeric() || c == '\'' { c } else { ' ' }).collect();
    let words: Vec<String> = cleaned
        .split_whitespace()
        .map(lower)
        // Version numbers ("3.7.9" became "3 7 9", "v2", "2026") are dropped; a name that is only digits stays.
        .filter(|w| !(w.chars().all(|c| c.is_ascii_digit()) || (w.starts_with('v') && w.len() > 1 && w[1..].chars().all(|c| c.is_ascii_digit()))))
        .filter(|w| !matches!(w.as_str(), "x64" | "x86" | "64bit" | "32bit"))
        .collect();
    let joined = words.join(" ");
    if joined.is_empty() { lower(raw.trim()) } else { joined }
}

/// An app's matching key: its spoken name without a leading "microsoft" ("Microsoft Visual Studio Code
/// (User)" in the uninstall list is the Start menu's "Visual Studio Code").
fn app_key(name: &str) -> String {
    let s = spoken_name(name);
    s.strip_prefix("microsoft ").map(str::to_string).unwrap_or(s)
}

/// Skipped: anything with EverBetter in its name or path, plus the owner's own list (any part of a path).
pub fn is_excluded(text: &str, extra: &[String]) -> bool {
    let t = lower(&text.replace('\\', "/"));
    let squashed: String = t.chars().filter(|c| c.is_alphanumeric()).collect();
    ALWAYS_EXCLUDED.iter().any(|x| squashed.contains(x))
        || extra.iter().map(|x| lower(&x.trim().replace('\\', "/"))).filter(|x| !x.is_empty()).any(|x| t.contains(&x))
}

/// Start menu and uninstall entries that are not apps you'd open.
fn junk_app(name: &str) -> bool {
    let n = lower(name);
    const WORDS: &[&str] = &[
        "uninstall", "readme", "read me", "help", "documentation", "manual", "website", "web site", "release notes", "license", "changelog",
        "what's new", "whats new", "support", "faq", "safe mode", "redistributable", "runtime", "sdk", "driver", "update for", "hotfix",
        "security update", "service pack", "language pack", "visual c++", ".net", "debugger", "helper", "plug-in", "plugin", "add-in",
        "extension", "bootstrapper", "setup", "installer", "updater", "repair", "crash report", "telemetry", "web page", "online",
    ];
    WORDS.iter().any(|w| n.contains(w)) || n.trim().is_empty() || (n.starts_with("kb") && n.len() > 4 && n[2..5].chars().all(|c| c.is_ascii_digit()))
}

fn file_name(p: &str) -> String {
    lower(p.rsplit(['\\', '/']).next().unwrap_or(p))
}

/// A program file worth opening: an .exe (or a macOS .app) that isn't an uninstaller or installer.
fn openable_exe(fs: &dyn ScanFs, p: &str) -> bool {
    let f = file_name(p);
    let ok_ext = f.ends_with(".exe") || f.ends_with(".app");
    ok_ext && !["unins", "uninstall", "setup", "install", "update"].iter().any(|w| f.contains(w)) && (fs.is_file(Path::new(p)) || fs.is_dir(Path::new(p)))
}

/// Editor tags from an app's name and program file.
fn editor_tags(name: &str, exe: Option<&str>) -> Vec<String> {
    let n = lower(name);
    let f = exe.map(file_name).unwrap_or_default();
    let mut t = Vec::new();
    if f == "code.exe" || n == "visual studio code" || n == "vs code" {
        t.push("editor:code".to_string());
    } else if f == "cursor.exe" || n == "cursor" {
        t.push("editor:cursor".into());
    } else if f.starts_with("godot") || n.starts_with("godot") {
        t.push("editor:godot".into());
    } else if f == "studio64.exe" || n == "android studio" {
        t.push("editor:studio".into());
    } else if f == "sublime_text.exe" || n.starts_with("sublime text") {
        t.push("editor:sublime".into());
    }
    t
}

/// Installs page ids that are apps with windows (CLI tools like ffmpeg make no "open" command).
const GUI_TOOLS: &[(&str, &str)] = &[
    ("godot", "Godot"),
    ("roblox-studio", "Roblox Studio"),
    ("android-studio", "Android Studio"),
    ("vscode", "Visual Studio Code"),
    ("visualstudio", "Visual Studio"),
    ("audacity", "Audacity"),
    ("xcode", "Xcode"),
];

// ---------- the scan ----------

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

fn walk(fs: &dyn ScanFs, dir: &Path, depth: u8, ex: &[String], listed: &mut usize, found: &mut Vec<(Target, bool)>) {
    if *listed >= MAX_LISTED_DIRS || found.len() >= MAX_PROJECTS {
        return;
    }
    let Some(entries) = fs.list(dir) else { return };
    *listed += 1;
    for (name, is_dir) in entries {
        if !is_dir || name.starts_with('.') || name.starts_with('$') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
            continue;
        }
        let p = dir.join(&name);
        let ps = p.to_string_lossy().into_owned();
        if is_excluded(&ps, ex) {
            continue;
        }
        let Some(inner) = fs.list(&p) else { continue };
        *listed += 1;
        let id = format!("project:{}", path_key(&ps));
        match classify(&inner) {
            Seen::WorktreeCopy => found.push((Target { id, kind: "project".into(), name, path: ps, ..Default::default() }, true)),
            Seen::Project(tags) => found.push((Target { id, kind: "project".into(), name, path: ps, tags, ..Default::default() }, false)),
            Seen::Plain if depth > 0 => walk(fs, &p, depth - 1, ex, listed, found),
            Seen::Plain => {}
        }
    }
}

/// Lists everything that can get a voice command. Names and paths only.
pub fn scan(fs: &dyn ScanFs, input: &ScanInput) -> Vec<Target> {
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
    let mut projects: Vec<(Target, bool)> = Vec::new(); // (target, is a worktree copy)
    let mut listed = 0usize;
    for root in &input.code_roots {
        if !is_excluded(&root.to_string_lossy(), ex) {
            walk(fs, root, 1, ex, &mut listed, &mut projects);
        }
    }
    // Copies: "RovePlay-fix" or "ebss-game-hub-p4" next to "RovePlay" / "ebss-game-hub" give no command.
    let names: Vec<String> = projects.iter().filter(|(_, copy)| !copy).map(|(t, _)| lower(&t.name)).collect();
    let is_copy_name = |n: &str| {
        let n = lower(n);
        names.iter().any(|base| n.len() > base.len() && n.starts_with(base.as_str()) && matches!(n.as_bytes()[base.len()], b'-' | b'_' | b' ' | b'.'))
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
        let mut n = 0;
        for (name, is_dir) in entries {
            if !is_dir || name.starts_with('.') || SKIP.contains(&lower(&name).as_str()) {
                continue;
            }
            if n >= MAX_HOME_FOLDERS {
                break;
            }
            n += 1;
            folder(&home.join(&name), &mut out);
        }
    }

    // ---- Omnex projects and chats (names only) ----
    for p in &input.omnex_projects {
        let id = format!("omnex_project:{}", lower(p.trim()));
        if !p.trim().is_empty() && !is_excluded(p, ex) && !out.iter().any(|t| t.id == id) {
            out.push(Target { id, kind: "omnex_project".into(), name: p.trim().to_string(), ..Default::default() });
        }
    }
    for c in input.omnex_chats.iter().take(MAX_CHATS) {
        let t = c.trim();
        let id = format!("omnex_chat:{}", lower(t));
        if !t.is_empty() && !lower(t).starts_with("new chat") && !is_excluded(t, ex) && !out.iter().any(|x| x.id == id) {
            out.push(Target { id, kind: "omnex_chat".into(), name: t.to_string(), ..Default::default() });
        }
    }
    out
}

// ---------- steps and plain commands ----------

fn step(action: &str, args: &[(&str, &str)]) -> LStep {
    LStep { action: action.into(), args: args.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect() }
}

fn editor_kind(app: &Target) -> Option<&str> {
    app.tags.iter().find_map(|t| t.strip_prefix("editor:"))
}

/// Whether `app` can open `target` (a folder or project): an editor with a known program file; Godot
/// only for Godot projects.
fn can_open_in(target: &Target, app: &Target) -> bool {
    if !(target.kind == "project" || target.kind == "folder") || app.kind != "app" || app.exe.is_none() {
        return false;
    }
    match editor_kind(app) {
        Some("godot") => target.tags.iter().any(|t| t == "godot"),
        Some(_) => true,
        None => false,
    }
}

/// The step that opens one target (optionally in an editor app).
pub fn open_step(t: &Target, with: Option<&Target>) -> Option<LStep> {
    match t.kind.as_str() {
        "app" if t.shortcut => Some(step("open_app", &[("name", &t.label)])),
        "app" if t.exe.is_some() => Some(step("open_target", &[("target", &t.id), ("label", &t.name)])),
        "project" | "folder" => match with {
            Some(a) if can_open_in(t, a) => Some(step("open_target", &[("target", &t.id), ("app", &a.id), ("label", &format!("{} in {}", t.name, a.name))])),
            Some(_) => None,
            None => Some(step("open_target", &[("target", &t.id), ("label", &t.name)])),
        },
        "omnex_project" => Some(step("open_project", &[("query", &t.name)])),
        "omnex_chat" => Some(step("open_chat", &[("query", &t.name)])),
        _ => None,
    }
}

fn first_editor<'a>(all: &'a [Target], kinds: &[&str]) -> Option<&'a Target> {
    kinds.iter().find_map(|k| all.iter().find(|a| a.kind == "app" && a.exe.is_some() && editor_kind(a) == Some(*k)))
}

fn kind_label(kind: &str) -> &str {
    match kind {
        "omnex_project" | "omnex_chat" => "omnex",
        k => k,
    }
}

/// Commands that need no AI: "open <app>", "open <project>" (in VS Code or Godot when found), "open <folder> folder".
/// Omnex projects and chats already open by name with the built-in commands, so they get none here.
pub fn plain_commands(new: &[Target], all: &[Target]) -> Vec<Candidate> {
    let code = first_editor(all, &["code", "cursor", "sublime", "studio"]);
    let godot = first_editor(all, &["godot"]);
    let app_names: HashSet<String> = all.iter().filter(|a| a.kind == "app").map(|a| spoken_name(&a.name)).collect();
    let mut out: Vec<Candidate> = Vec::new();
    let mut used = HashSet::new();
    for t in new {
        let spoken = spoken_name(&t.name);
        let (phrase, st) = match t.kind.as_str() {
            "app" => (format!("open {spoken}"), open_step(t, None)),
            "project" => {
                let with = if t.tags.iter().any(|x| x == "godot") { godot.or(code) } else { code };
                let phrase = if app_names.contains(&spoken) { format!("open {spoken} project") } else { format!("open {spoken}") };
                (phrase, open_step(t, with.filter(|a| can_open_in(t, a))))
            }
            "folder" => (format!("open {spoken} folder"), open_step(t, None)),
            _ => continue,
        };
        let Some(st) = st else { continue };
        if phrase.split_whitespace().count() > MAX_WORDS || !used.insert(phrase.clone()) {
            continue;
        }
        out.push(Candidate { phrase, kind: kind_label(&t.kind).into(), steps: vec![st], targets: vec![t.id.clone()], source: "plain".into() });
    }
    out
}

// ---------- the local AI ----------

/// The system prompt: the AI may only name targets from the list. Built here so the check below matches it.
pub fn suggest_system() -> String {
    "You make voice commands for a computer assistant. You get a numbered list of things on this computer \
(apps, project folders, folders, Omnex projects and chats) and a list of editor apps.\n\
Give 1 or 2 short phrases for every thing in the list: what a person would naturally say to open it, or a \
nickname (a short name, what it is, or what you do with it). Also add up to 3 groups of things often used together.\n\
Rules:\n\
- Answer with JSON only, like: {\"commands\":[{\"phrase\":\"open the garden site\",\"steps\":[{\"do\":\"open_in\",\"target\":\"t1\",\"app\":\"e1\"}]},{\"phrase\":\"music time\",\"steps\":[{\"do\":\"open\",\"target\":\"t2\"}]}]}\n\
- \"do\" is \"open\" (open a listed thing) or \"open_in\" (open a project or folder in an editor app; needs \"app\").\n\
- Use only ids from the lists. Never invent ids, programs, websites or other actions.\n\
- Phrases: 2 to 6 plain lowercase words, no punctuation. Spell names as a person says them.\n\
- At most 5 steps per command."
        .to_string()
}

/// One batch for the AI: short ids so the answer stays small. Names only, never paths.
pub fn suggest_user(batch: &[&Target], editors: &[&Target]) -> String {
    let mut s = String::from("Things:\n");
    for (i, t) in batch.iter().enumerate() {
        let tags: Vec<String> = t.tags.iter().filter(|x| !x.starts_with("editor:")).cloned().collect();
        let tags = if tags.is_empty() { String::new() } else { format!(" ({})", tags.join(", ")) };
        let kind = if kind_label(&t.kind) == "omnex" { "omnex item" } else { kind_label(&t.kind) };
        s.push_str(&format!("t{} | {} | {}{}\n", i + 1, kind, t.name, tags));
    }
    if editors.is_empty() {
        s.push_str("Editor apps: none, so use only \"open\".\n");
    } else {
        s.push_str("Editor apps:\n");
        for (i, e) in editors.iter().enumerate() {
            s.push_str(&format!("e{} | {}\n", i + 1, e.name));
        }
    }
    s
}

/// The JSON in an answer that may have thinking, code fences or sentences around it: the complete top-level
/// objects or arrays in order (small models sometimes answer twice, with a "corrected" version), and every
/// complete object at any depth (to save the finished commands of an answer cut off at the token limit).
fn json_chunks(raw: &str) -> (Vec<String>, Vec<String>) {
    let mut text = raw.to_string();
    while let (Some(a), Some(b)) = (text.find("<think>"), text.find("</think>")) {
        if b < a {
            break;
        }
        text.replace_range(a..b + "</think>".len(), "");
    }
    let (mut top, mut objects) = (Vec::new(), Vec::new());
    let mut stack: Vec<(usize, char)> = Vec::new();
    let (mut in_str, mut esc) = (false, false);
    for (i, c) in text.char_indices() {
        if in_str {
            match (esc, c) {
                (true, _) => esc = false,
                (false, '\\') => esc = true,
                (false, '"') => in_str = false,
                _ => {}
            }
            continue;
        }
        match c {
            '"' if !stack.is_empty() => in_str = true,
            '{' | '[' => stack.push((i, c)),
            '}' | ']' => {
                let Some((start, open)) = stack.pop() else { continue };
                if (open == '{') != (c == '}') {
                    stack.clear();
                    continue;
                }
                let chunk = text[start..=i].to_string();
                if c == '}' {
                    objects.push(chunk.clone());
                }
                if stack.is_empty() {
                    top.push(chunk);
                }
            }
            _ => {}
        }
    }
    (top, objects)
}

/// A spoken phrase as Omnex keeps it: lowercase letters, digits and spaces; 1–6 words.
pub fn clean_phrase(p: &str) -> Option<String> {
    let t: String = lower(p).chars().filter(|c| *c != '\'').map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    let words: Vec<&str> = t.split_whitespace().collect();
    if words.is_empty() || words.len() > MAX_WORDS || t.len() > 60 {
        return None;
    }
    // Words voice control itself uses to stop, confirm or cancel are never a learned command.
    const RESERVED: &[&str] = &["stop", "cancel", "confirm", "yes", "no", "undo", "help", "never mind", "stop listening"];
    let joined = words.join(" ");
    (!RESERVED.contains(&joined.as_str())).then_some(joined)
}

/// Checks the AI's answer for one batch. Every suggestion must use "open"/"open_in" on ids from the batch
/// (and editor ids for open_in); anything else, malformed or unknown, is dropped.
pub fn parse_suggestions(raw: &str, batch: &[&Target], editors: &[&Target]) -> Vec<Candidate> {
    // The last chunk that is a command list wins (a model's "corrected" second answer); an answer cut off
    // at the token limit keeps its finished commands.
    let (top, objects) = json_chunks(raw);
    let salvaged = || -> Option<Vec<Value>> {
        let found: Vec<Value> = objects.iter().filter_map(|o| serde_json::from_str::<Value>(o).ok()).filter(|v| v.get("phrase").is_some() && v.get("steps").is_some()).collect();
        (!found.is_empty()).then_some(found)
    };
    let list = top
        .iter()
        .rev()
        .filter_map(|c| serde_json::from_str::<Value>(c).ok())
        .find_map(|v| match v {
            Value::Array(a) if a.iter().any(|x| x.is_object()) => Some(a),
            Value::Object(mut o) => match o.remove("commands") {
                Some(Value::Array(a)) => Some(a),
                _ => None,
            },
            _ => None,
        })
        .or_else(salvaged);
    let Some(list) = list else { return Vec::new() };
    let target = |id: &str| -> Option<&Target> { id.strip_prefix('t')?.parse::<usize>().ok().filter(|n| *n >= 1).and_then(|n| batch.get(n - 1).copied()) };
    let editor = |id: &str| -> Option<&Target> { id.strip_prefix('e')?.parse::<usize>().ok().filter(|n| *n >= 1).and_then(|n| editors.get(n - 1).copied()) };
    let mut out = Vec::new();
    'items: for item in list.iter().take(batch.len() * 3 + 10) {
        let Some(obj) = item.as_object() else { continue };
        if obj.keys().any(|k| k != "phrase" && k != "steps") {
            continue;
        }
        let Some(phrase) = obj.get("phrase").and_then(|p| p.as_str()).and_then(clean_phrase) else { continue };
        let Some(steps) = obj.get("steps").and_then(|s| s.as_array()) else { continue };
        if steps.is_empty() || steps.len() > MAX_STEPS {
            continue;
        }
        let mut out_steps = Vec::new();
        let mut ids: Vec<String> = Vec::new();
        let mut kinds = HashSet::new();
        for s in steps {
            let Some(so) = s.as_object() else { continue 'items };
            if so.keys().any(|k| !matches!(k.as_str(), "do" | "target" | "app")) {
                continue 'items;
            }
            let Some(t) = so.get("target").and_then(|x| x.as_str()).and_then(target) else { continue 'items };
            let st = match so.get("do").and_then(|x| x.as_str()) {
                Some("open") if so.get("app").is_none() => open_step(t, None),
                Some("open_in") => {
                    let Some(a) = so.get("app").and_then(|x| x.as_str()).and_then(editor) else { continue 'items };
                    if !can_open_in(t, a) {
                        continue 'items;
                    }
                    if !ids.contains(&a.id) {
                        ids.push(a.id.clone());
                    }
                    open_step(t, Some(a))
                }
                _ => None,
            };
            let Some(st) = st else { continue 'items };
            kinds.insert(kind_label(&t.kind).to_string());
            if !ids.contains(&t.id) {
                ids.push(t.id.clone());
            }
            out_steps.push(st);
        }
        let kind = if out_steps.len() > 1 { "group".to_string() } else { kinds.into_iter().next().unwrap_or_default() };
        out.push(Candidate { phrase, kind, steps: out_steps, targets: ids, source: "ai".into() });
    }
    out
}

/// Editors given to the AI for "open_in" (only ones with a program file).
pub fn editors(all: &[Target]) -> Vec<&Target> {
    all.iter().filter(|a| a.kind == "app" && a.exe.is_some() && editor_kind(a).is_some()).take(6).collect()
}

/// Merges plain and AI commands: one command per phrase, plain first.
pub fn merge(plain: Vec<Candidate>, ai: Vec<Candidate>) -> Vec<Candidate> {
    let mut out = plain;
    for c in ai {
        if out.iter().any(|o| o.phrase == c.phrase) {
            continue;
        }
        out.push(c);
    }
    out
}

// ---------- opening a learned target ----------

#[derive(Deserialize, Default)]
#[serde(default)]
struct StoredCommand {
    on: bool,
    steps: Vec<StoredStep>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct StoredStep {
    action: String,
    args: BTreeMap<String, Value>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Stored {
    commands: Vec<StoredCommand>,
    targets: BTreeMap<String, Target>,
}

#[derive(Debug, PartialEq)]
pub enum OpenPlan {
    /// Open with the system (a folder in Explorer/Finder).
    Path(PathBuf),
    /// Start a program with these arguments (never through a shell).
    Spawn(PathBuf, Vec<String>),
}

/// Arguments for "open this folder in that editor".
fn editor_args(kind: &str, dir: &str) -> Vec<String> {
    match kind {
        "godot" => vec!["--path".into(), dir.into(), "-e".into()],
        _ => vec![dir.into()],
    }
}

/// What opening a learned target does. Only targets in an approved (on) command, never an excluded path,
/// only folders that exist and program files that exist.
pub fn resolve_open(fs: &dyn ScanFs, stored_json: &str, target: &str, editor: Option<&str>, exclude: &[String]) -> Result<OpenPlan, String> {
    let stored: Stored = serde_json::from_str(stored_json).unwrap_or_default();
    let editor = editor.filter(|e| !e.is_empty());
    let s = |v: Option<&Value>| v.and_then(|x| x.as_str()).unwrap_or("").to_string();
    let approved = stored.commands.iter().filter(|c| c.on).flat_map(|c| c.steps.iter()).any(|st| st.action == "open_target" && s(st.args.get("target")) == target && s(st.args.get("app")).as_str() == editor.unwrap_or(""));
    if !approved {
        return Err("That isn't one of the voice commands you approved. Say “update voice commands” to add it.".into());
    }
    let t = stored.targets.get(target).ok_or("Omnex doesn't know that place any more. Say “update voice commands” again.")?;
    if is_excluded(&t.path, exclude) || is_excluded(&t.name, exclude) {
        return Err("That folder is on the never-scan list.".into());
    }
    match t.kind.as_str() {
        "app" => {
            let exe = t.exe.as_deref().ok_or("Omnex doesn't know that app's program file.")?;
            if !openable_exe(fs, exe) {
                return Err(format!("{} isn't on this computer any more.", t.name));
            }
            Ok(OpenPlan::Spawn(PathBuf::from(exe), Vec::new()))
        }
        "project" | "folder" => {
            if !fs.is_dir(Path::new(&t.path)) {
                return Err(format!("The folder {} isn't there any more.", t.path));
            }
            match editor {
                None => Ok(OpenPlan::Path(PathBuf::from(&t.path))),
                Some(e) => {
                    let a = stored.targets.get(e).ok_or("Omnex doesn't know that app any more.")?;
                    if !can_open_in(t, a) {
                        return Err(format!("{} can't open that folder.", a.name));
                    }
                    let exe = a.exe.as_deref().unwrap_or("");
                    if !openable_exe(fs, exe) {
                        return Err(format!("{} isn't on this computer any more.", a.name));
                    }
                    Ok(OpenPlan::Spawn(PathBuf::from(exe), editor_args(editor_kind(a).unwrap_or(""), &t.path)))
                }
            }
        }
        _ => Err("Omnex can't open that kind of thing.".into()),
    }
}

// ---------- settings and commands ----------

#[derive(Deserialize, Default)]
#[serde(default)]
struct ScanPrefs {
    roots: Vec<String>,
    exclude: Vec<String>,
}

fn scan_prefs(db: &crate::storage::Db) -> ScanPrefs {
    db.setting_get(SCAN_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

fn drives() -> Vec<PathBuf> {
    if cfg!(windows) { (b'C'..=b'Z').map(|c| PathBuf::from(format!("{}:\\", c as char))).filter(|p| p.is_dir()).collect() } else { Vec::new() }
}

/// A local AI on this computer: the voice control's local model first, then LM Studio, llama.cpp, Ollama.
/// Never a cloud model (a "local" server that isn't on this computer, or a cloud model name, is skipped).
async fn pick_local(app: &AppHandle) -> Option<(String, String, String)> {
    let (preferred, endpoints) = {
        let db = app.state::<crate::storage::Db>();
        let pref = db.setting_get("device.voice.localModel").ok().flatten().unwrap_or_default();
        let eps: Vec<(&'static str, String)> = ["lmstudio", "llamacpp", "ollama"].iter().filter_map(|id| crate::providers::def(id).map(|d| (d.id, crate::gateway::endpoint(&db, d)))).collect();
        (pref, eps)
    };
    let pref = crate::voice::split_model_key(&preferred).map(|(p, m)| (p.to_string(), m.to_string()));
    let mut order = endpoints;
    if let Some((p, _)) = &pref {
        order.sort_by_key(|(id, _)| if id == p { 0 } else { 1 });
    }
    for (pid, ep) in order {
        let Some(d) = crate::providers::def(pid) else { continue };
        let Ok(Ok(models)) = tokio::time::timeout(std::time::Duration::from_secs(4), crate::providers::list_models(d, &ep, None)).await else { continue };
        let usable: Vec<_> = models.into_iter().filter(|m| !m.cloud && !lower(&m.id).contains("embed") && crate::providers::effective_kind(d, &ep, &m.id) == crate::providers::Kind::Local).collect();
        let chosen = pref.as_ref().filter(|(p, _)| p == pid).and_then(|(_, m)| usable.iter().find(|x| &x.id == m)).or_else(|| usable.first());
        if let Some(m) = chosen {
            return Some((pid.to_string(), m.id.clone(), format!("{} · {}", d.label, m.id)));
        }
    }
    None
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub targets: Vec<Target>,
    pub candidates: Vec<Candidate>,
    /// Which local AI made suggestions ("" = none).
    pub ai: String,
    pub note: Option<String>,
    pub roots: Vec<String>,
    pub took_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    stage: String,
    done: usize,
    total: usize,
}

/// Scans this computer and suggests commands for targets not in `known` (ids from the last scan).
#[tauri::command]
pub async fn voice_commands_scan(app: AppHandle, known: Vec<String>, use_ai: bool) -> AppResult<ScanReport> {
    let started = std::time::Instant::now();
    let emit = |stage: &str, done: usize, total: usize| {
        let _ = app.emit(PROGRESS_EVENT, Progress { stage: stage.into(), done, total });
    };
    emit("scan", 0, 1);
    let (prefs, omnex_projects, omnex_chats) = {
        let db = app.state::<crate::storage::Db>();
        let prefs = scan_prefs(&db);
        let projects: Vec<String> = db.projects().map(|v| v.into_iter().map(|p| p.name).collect()).unwrap_or_default();
        let chats: Vec<String> = db.conversations().map(|v| v.into_iter().filter(|c| !c.temporary && !c.archived).map(|c| c.title).collect()).unwrap_or_default();
        (prefs, projects, chats)
    };
    let uninstall: Vec<(String, Option<String>)> = crate::installs::maker::uninstall_list().await.into_iter().map(|a| (a.name, a.icon)).collect();
    let tools: Vec<(String, String)> = crate::installs::maker::statuses().await.into_iter().filter(|s| s.installed == Some(true)).filter_map(|s| Some((s.id, s.path?))).collect();
    let exclude = prefs.exclude.clone();
    let roots_pref = prefs.roots.clone();
    let (targets, roots) = tokio::task::spawn_blocking(move || {
        let h = home();
        let set: Vec<PathBuf> = roots_pref.iter().map(|r| r.trim()).filter(|r| !r.is_empty()).map(PathBuf::from).collect();
        let roots = if set.is_empty() { default_code_roots(&RealFs, &drives(), h.as_deref()) } else { set };
        let input = ScanInput { code_roots: roots.clone(), home: h, exclude, start_menu: crate::actions::start_menu_apps(), uninstall, tools, omnex_projects, omnex_chats };
        (scan(&RealFs, &input), roots.iter().map(|r| r.to_string_lossy().into_owned()).collect::<Vec<_>>())
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?;
    let known: HashSet<String> = known.into_iter().collect();
    let new: Vec<Target> = targets.iter().filter(|t| !known.contains(&t.id)).cloned().collect();
    let plain = plain_commands(&new, &targets);
    let mut ai_label = String::new();
    let mut note = None;
    let mut suggested = Vec::new();
    if use_ai && !new.is_empty() {
        match pick_local(&app).await {
            None => note = Some("No local AI is running, so these are plain “open” commands. Start LM Studio (or llama.cpp or Ollama) and update again for nicknames and groups.".into()),
            Some((pid, model, label)) => {
                ai_label = label;
                let eds = editors(&targets);
                // Projects, folders and Omnex items first; apps last (the longest list, least gain).
                let mut order: Vec<&Target> = new.iter().filter(|t| t.kind != "app").collect();
                order.extend(new.iter().filter(|t| t.kind == "app"));
                let batches: Vec<&[&Target]> = order.chunks(BATCH).take(20).collect();
                let total = batches.len();
                let system = suggest_system();
                let mut failed = 0;
                for (i, b) in batches.iter().enumerate() {
                    emit("ai", i, total);
                    match crate::gateway::one_shot_fast(&app, &pid, &model, &system, &suggest_user(b, &eds), 1500).await {
                        Ok(raw) => suggested.extend(parse_suggestions(&raw, b, &eds)),
                        Err(_) => failed += 1,
                    }
                }
                if failed > 0 {
                    note = Some(format!("The local AI didn't answer {failed} of {total} batches; those things got plain commands only."));
                }
                if order.len() > BATCH * 20 {
                    note = Some(format!("{} more things got plain commands only (the AI looks at {} per update).", order.len() - BATCH * 20, BATCH * 20));
                }
            }
        }
    }
    emit("done", 1, 1);
    let candidates = merge(plain, suggested);
    {
        let db = app.state::<crate::storage::Db>();
        // Counts only, never names or paths.
        let _ = db.audit("voice.scan", &format!("{} targets, {} new, {} commands, ai {}", targets.len(), new.len(), candidates.len(), if ai_label.is_empty() { "none" } else { "local" }));
    }
    Ok(ScanReport { targets, candidates, ai: ai_label, note, roots, took_ms: started.elapsed().as_millis() as u64 })
}

/// The code folders Omnex would scan when none are set (for the Settings card's hint).
#[tauri::command]
pub async fn voice_scan_default_roots() -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(|| default_code_roots(&RealFs, &drives(), home().as_deref()).into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))
}

/// Opens a learned target (an app's program file, a folder, or a folder in an editor). Checked again here.
#[tauri::command]
pub async fn voice_learned_open(app: AppHandle, target: String, editor: Option<String>) -> AppResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let db = app.state::<crate::storage::Db>();
    let stored = db.setting_get(LEARNED_KEY).ok().flatten().unwrap_or_default();
    let exclude = scan_prefs(&db).exclude;
    let plan = resolve_open(&RealFs, &stored, &target, editor.as_deref(), &exclude);
    let _ = db.audit("voice.learned", if plan.is_ok() { "open ok" } else { "open refused" });
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = |p: &Path| p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    match plan.map_err(AppError::Invalid)? {
        OpenPlan::Path(p) => {
            app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))?;
            Ok(format!("Opened {}.", name(&p)))
        }
        OpenPlan::Spawn(exe, args) => {
            let mut c = std::process::Command::new(&exe);
            c.args(&args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            if let Some(dir) = exe.parent() {
                c.current_dir(dir);
            }
            c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start {}: {e}", name(&exe))))?;
            Ok(match args.iter().find(|a| !a.starts_with('-')) {
                Some(dir) => format!("Opened {} in {}.", name(Path::new(dir)), stem(&exe)),
                None => format!("Opened {}.", stem(&exe)),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::BTreeSet;

    /// A pretend disk: folders with their entries, and files. Records every folder listed.
    #[derive(Default)]
    struct FakeFs {
        dirs: BTreeMap<PathBuf, Vec<(String, bool)>>,
        files: BTreeSet<PathBuf>,
        listed: RefCell<Vec<PathBuf>>,
    }

    impl FakeFs {
        fn dir(&mut self, p: &Path) {
            self.dirs.entry(p.to_path_buf()).or_default();
            if let (Some(parent), Some(name)) = (p.parent(), p.file_name()) {
                if parent.as_os_str().is_empty() {
                    return;
                }
                self.dir(parent);
                let e = self.dirs.get_mut(parent).unwrap();
                let n = name.to_string_lossy().into_owned();
                if !e.iter().any(|(x, _)| *x == n) {
                    e.push((n, true));
                }
            }
        }
        fn file(&mut self, p: &Path) {
            let parent = p.parent().unwrap();
            self.dir(parent);
            self.dirs.get_mut(parent).unwrap().push((p.file_name().unwrap().to_string_lossy().into_owned(), false));
            self.files.insert(p.to_path_buf());
        }
    }

    impl ScanFs for FakeFs {
        fn list(&self, dir: &Path) -> Option<Vec<(String, bool)>> {
            self.listed.borrow_mut().push(dir.to_path_buf());
            self.dirs.get(dir).cloned()
        }
        fn is_file(&self, p: &Path) -> bool {
            self.files.contains(p)
        }
        fn is_dir(&self, p: &Path) -> bool {
            self.dirs.contains_key(p)
        }
    }

    fn code() -> PathBuf {
        PathBuf::from("/drive/CodingStuff")
    }

    /// The owner's layout in miniature.
    fn disk() -> FakeFs {
        let mut fs = FakeFs::default();
        let c = code();
        fs.dir(&c.join("RovePlay").join(".git"));
        fs.file(&c.join("RovePlay").join("project.godot"));
        for copy in ["RovePlay-fix", "RovePlay-mac-a"] {
            fs.file(&c.join(copy).join(".git")); // worktree: .git is a file
            fs.file(&c.join(copy).join("project.godot"));
        }
        fs.dir(&c.join("ebss-game-hub").join(".git"));
        fs.file(&c.join("ebss-game-hub").join("package.json"));
        fs.dir(&c.join("ebss-game-hub-p4").join(".git")); // a full clone, still a copy by name
        fs.file(&c.join("ebss-game-hub-p4").join("package.json"));
        fs.file(&c.join("finance_tracker").join("requirements.txt"));
        fs.file(&c.join("Games").join("KingdomGame").join("project.godot")); // one level down
        fs.dir(&c.join("EverBetter").join(".git")); // sensitive
        fs.file(&c.join("EverBetter").join("package.json"));
        fs.dir(&c.join("Secret Stuff").join(".git"));
        fs.file(&c.join("Omnex").join("Cargo.toml"));
        fs.dir(&c.join("Omnex").join("node_modules").join("x").join(".git")); // inside a project: never walked
        fs.dir(&c.join("_tmp").join("junk").join(".git"));
        fs.dir(&c.join("Notes")); // a plain folder, not a project
        fs.file(&PathBuf::from("/apps/Code/Code.exe"));
        fs.file(&PathBuf::from("/apps/Godot/Godot_v4.6.exe"));
        fs.file(&PathBuf::from("/apps/Audacity/audacity.exe"));
        fs.file(&PathBuf::from("/apps/Audacity/unins000.exe"));
        fs.dir(&PathBuf::from("/home/me/Documents"));
        fs.dir(&PathBuf::from("/home/me/AppData"));
        fs.dir(&PathBuf::from("/home/me/Music Production"));
        fs.dir(&PathBuf::from("/home/me/.cache"));
        fs
    }

    fn input() -> ScanInput {
        ScanInput {
            code_roots: vec![code()],
            home: Some(PathBuf::from("/home/me")),
            exclude: vec!["Secret Stuff".into()],
            start_menu: vec![
                ("Visual Studio Code".into(), "/sm/Visual Studio Code.lnk".into()),
                ("Google Chrome".into(), "/sm/Google Chrome.lnk".into()),
                ("Uninstall Godot".into(), "/sm/Uninstall Godot.lnk".into()),
                ("Android Studio".into(), "/sm/Android Studio.lnk".into()),
                ("Omnex".into(), "/sm/Omnex.lnk".into()),
                ("EverBetter Portal".into(), "/sm/EverBetter Portal.lnk".into()),
            ],
            uninstall: vec![
                ("Microsoft Visual Studio Code (User)".into(), Some("/apps/Code/Code.exe".into())),
                ("Visual Studio Code".into(), Some("/apps/Code/Code.exe".into())),
                ("Audacity 3.7.9".into(), Some("/apps/Audacity/audacity.exe".into())),
                ("Microsoft Visual C++ 2022 Redistributable".into(), Some("/apps/vc/vc.exe".into())),
                ("Gone App".into(), Some("/apps/Gone/gone.exe".into())), // not on disk
            ],
            tools: vec![("godot".into(), "/apps/Godot/Godot_v4.6.exe".into()), ("ffmpeg".into(), "/apps/ffmpeg.exe".into())],
            omnex_projects: vec!["Omnex".into(), "EverBetter clinic".into()],
            omnex_chats: vec!["Trip plans".into(), "New chat".into()],
        }
    }

    fn find<'a>(ts: &'a [Target], kind: &str, name: &str) -> Option<&'a Target> {
        ts.iter().find(|t| t.kind == kind && t.name == name)
    }

    #[test]
    fn spoken_names_are_plain_words() {
        assert_eq!(spoken_name("finance_tracker"), "finance tracker");
        assert_eq!(spoken_name("KingdomGame"), "kingdom game");
        assert_eq!(spoken_name("RovePlay"), "rove play");
        assert_eq!(spoken_name("Audacity 3.7.9"), "audacity");
        assert_eq!(spoken_name("Godot (x64)"), "godot");
        assert_eq!(spoken_name("ebss-game-hub"), "ebss game hub");
        assert_eq!(spoken_name("7zip"), "7zip");
    }

    #[test]
    fn everbetter_and_the_owners_list_are_always_excluded() {
        assert!(is_excluded(r"N:\CodingStuff\EverBetter\app", &[]));
        assert!(is_excluded("everbetter-notes", &[]));
        assert!(is_excluded("Ever Better Portal", &[]));
        assert!(is_excluded(r"D:\Taxes\2026", &["d:/taxes".into()]));
        assert!(!is_excluded(r"N:\CodingStuff\RovePlay", &["".into(), "  ".into()]));
    }

    #[test]
    fn the_scan_finds_projects_and_skips_copies_sensitive_and_worktrees() {
        let fs = disk();
        let ts = scan(&fs, &input());
        let projects: Vec<&str> = ts.iter().filter(|t| t.kind == "project").map(|t| t.name.as_str()).collect();
        assert!(projects.contains(&"RovePlay"), "{projects:?}");
        assert!(projects.contains(&"ebss-game-hub"));
        assert!(projects.contains(&"finance_tracker"));
        assert!(projects.contains(&"KingdomGame"), "a project one folder down is found");
        assert!(projects.contains(&"Omnex"));
        for gone in ["RovePlay-fix", "RovePlay-mac-a", "ebss-game-hub-p4", "EverBetter", "Secret Stuff", "x", "junk", "Notes"] {
            assert!(!projects.contains(&gone), "{gone} should be skipped: {projects:?}");
        }
        let rove = find(&ts, "project", "RovePlay").unwrap();
        assert!(rove.tags.contains(&"godot".to_string()) && rove.tags.contains(&"git".to_string()));
        let ids: HashSet<&str> = ts.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids.len(), ts.len(), "one target per thing");
        assert!(!fs.listed.borrow().iter().any(|p| p.to_string_lossy().contains("node_modules")), "never walks into a project");
        assert!(!ts.iter().any(|t| lower(&t.path).contains("everbetter") || lower(&t.name).contains("everbetter")));
    }

    #[test]
    fn the_scan_only_lists_folders_and_never_reads_a_file() {
        // ScanFs has no read method at all; check that only folders were ever listed.
        let fs = disk();
        let _ = scan(&fs, &input());
        assert!(!fs.listed.borrow().is_empty());
        for p in fs.listed.borrow().iter() {
            assert!(!fs.files.contains(p), "listed a file: {}", p.display());
        }
    }

    #[test]
    fn apps_come_from_the_start_menu_uninstall_list_and_installs_page() {
        let ts = scan(&disk(), &input());
        let code = find(&ts, "app", "Visual Studio Code").unwrap();
        assert!(code.shortcut);
        assert_eq!(code.exe.as_deref(), Some("/apps/Code/Code.exe"), "program file from the uninstall list");
        assert!(code.tags.contains(&"editor:code".to_string()));
        assert!(find(&ts, "app", "Google Chrome").is_some());
        let aud = ts.iter().find(|t| t.id == "app:audacity").unwrap();
        assert!(!aud.shortcut && aud.exe.as_deref() == Some("/apps/Audacity/audacity.exe"));
        let godot = ts.iter().find(|t| t.id == "app:godot").unwrap();
        assert!(godot.tags.contains(&"editor:godot".to_string()), "{godot:?}");
        assert!(!ts.iter().any(|t| t.id == "app:microsoft visual studio code"), "one VS Code, not two");
        for junk in ["app:uninstall godot", "app:microsoft visual c++ 2022 redistributable", "app:gone app", "app:ffmpeg", "app:everbetter portal"] {
            assert!(!ts.iter().any(|t| t.id == junk), "{junk}");
        }
    }

    #[test]
    fn folders_and_omnex_items_are_listed_by_name() {
        let ts = scan(&disk(), &input());
        assert!(find(&ts, "folder", "CodingStuff").is_some());
        assert!(find(&ts, "folder", "Music Production").is_some());
        assert!(find(&ts, "folder", "Documents").is_none(), "built-in places already have commands");
        assert!(find(&ts, "folder", "AppData").is_none() && find(&ts, "folder", ".cache").is_none());
        assert!(find(&ts, "omnex_project", "Omnex").is_some());
        assert!(find(&ts, "omnex_project", "EverBetter clinic").is_none());
        assert!(find(&ts, "omnex_chat", "Trip plans").is_some());
        assert!(find(&ts, "omnex_chat", "New chat").is_none());
    }

    #[test]
    fn default_code_roots_are_the_usual_folders_that_exist() {
        let mut fs = FakeFs::default();
        fs.dir(&PathBuf::from("/n/CodingStuff"));
        fs.dir(&PathBuf::from("/n/Games"));
        fs.dir(&PathBuf::from("/home/me").join("source").join("repos"));
        let roots = default_code_roots(&fs, &[PathBuf::from("/n"), PathBuf::from("/missing")], Some(Path::new("/home/me")));
        assert_eq!(roots, vec![PathBuf::from("/n").join("CodingStuff"), PathBuf::from("/home/me").join("source").join("repos")]);
    }

    #[test]
    fn plain_commands_work_without_any_ai() {
        let ts = scan(&disk(), &input());
        let cmds = plain_commands(&ts, &ts);
        let by = |p: &str| cmds.iter().find(|c| c.phrase == p).unwrap_or_else(|| panic!("no “{p}”: {:?}", cmds.iter().map(|c| &c.phrase).collect::<Vec<_>>()));
        assert_eq!(by("open google chrome").steps, vec![step("open_app", &[("name", "Google Chrome")])]);
        assert_eq!(by("open audacity").steps[0].action, "open_target");
        // Godot projects open in Godot, others in VS Code.
        assert_eq!(by("open rove play").steps[0].args.get("app").map(String::as_str), Some("app:godot"));
        assert_eq!(by("open finance tracker").steps[0].args.get("app").map(String::as_str), Some("app:visual studio code"));
        // A project named like an app gets "project" on the end.
        assert!(cmds.iter().any(|c| c.phrase == "open omnex project"));
        assert!(cmds.iter().any(|c| c.phrase == "open coding stuff folder"));
        // Omnex projects and chats already have built-in commands.
        assert!(!cmds.iter().any(|c| c.kind == "omnex"));
        assert!(cmds.iter().all(|c| c.source == "plain" && c.steps.len() == 1));
        let phrases: HashSet<&str> = cmds.iter().map(|c| c.phrase.as_str()).collect();
        assert_eq!(phrases.len(), cmds.len(), "one command per phrase");
    }

    #[test]
    fn without_editors_projects_open_as_folders() {
        let mut i = input();
        i.uninstall.clear();
        i.tools.clear();
        let ts = scan(&disk(), &i);
        let cmds = plain_commands(&ts, &ts);
        let rove = cmds.iter().find(|c| c.phrase == "open rove play").unwrap();
        assert_eq!(rove.steps[0].args.get("app"), None);
    }

    fn ai_batch(ts: &[Target]) -> (Vec<&Target>, Vec<&Target>) {
        let batch: Vec<&Target> = ["RovePlay", "finance_tracker", "Google Chrome", "Trip plans", "Music Production"].iter().map(|n| ts.iter().find(|t| t.name == *n).unwrap()).collect();
        (batch, editors(ts))
    }

    #[test]
    fn ai_suggestions_are_checked_against_the_scanned_targets() {
        let ts = scan(&disk(), &input());
        let (batch, eds) = ai_batch(&ts);
        let e_code = eds.iter().position(|e| e.id == "app:visual studio code").unwrap() + 1;
        let e_godot = eds.iter().position(|e| e.id == "app:godot").unwrap() + 1;
        let raw = format!(
            r#"<think>hmm</think>```json
{{"commands":[
 {{"phrase":"Open my RovePlay project!","steps":[{{"do":"open_in","target":"t1","app":"e{e_godot}"}}]}},
 {{"phrase":"open the finance app","steps":[{{"do":"open_in","target":"t2","app":"e{e_code}"}}]}},
 {{"phrase":"work mode","steps":[{{"do":"open","target":"t3"}},{{"do":"open_in","target":"t1","app":"e{e_code}"}}]}},
 {{"phrase":"trip chat","steps":[{{"do":"open","target":"t4"}}]}},
 {{"phrase":"delete everything","steps":[{{"do":"run","target":"t1"}}]}},
 {{"phrase":"open evil","steps":[{{"do":"open","target":"t99"}}]}},
 {{"phrase":"godot finance","steps":[{{"do":"open_in","target":"t2","app":"e{e_godot}"}}]}},
 {{"phrase":"open chrome in code","steps":[{{"do":"open_in","target":"t3","app":"e{e_code}"}}]}},
 {{"phrase":"shell","steps":[{{"do":"open","target":"t1","cmd":"rm -rf /"}}]}},
 {{"phrase":"open music","steps":[{{"do":"open","target":"t5","app":"e1"}}]}},
 {{"phrase":"stop","steps":[{{"do":"open","target":"t3"}}]}},
 {{"phrase":"a b c d e f g","steps":[{{"do":"open","target":"t3"}}]}},
 {{"phrase":"too many","steps":[{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}},{{"do":"open","target":"t3"}}]}},
 {{"phrase":"open website","steps":[{{"do":"open","target":"https://evil.example"}}]}},
 "nonsense", 42
]}}
```"#
        );
        let got = parse_suggestions(&raw, &batch, &eds);
        let phrases: Vec<&str> = got.iter().map(|c| c.phrase.as_str()).collect();
        assert_eq!(phrases, vec!["open my roveplay project", "open the finance app", "work mode", "trip chat"]);
        assert_eq!(got[0].steps[0], step("open_target", &[("target", &batch[0].id), ("app", "app:godot"), ("label", "RovePlay in Godot")]));
        assert_eq!(got[2].kind, "group");
        assert_eq!(got[2].steps[0], step("open_app", &[("name", "Google Chrome")]));
        assert_eq!(got[3].steps[0], step("open_chat", &[("query", "Trip plans")]));
        assert!(got.iter().all(|c| c.source == "ai"));
        assert!(got[2].targets.contains(&"app:visual studio code".to_string()));
    }

    #[test]
    fn broken_ai_answers_give_nothing() {
        let ts = scan(&disk(), &input());
        let (batch, eds) = ai_batch(&ts);
        for raw in ["", "Sure! Here are some commands.", "{\"commands\": 5}", "{not json", "[]", "{\"say\":\"hi\"}"] {
            assert!(parse_suggestions(raw, &batch, &eds).is_empty(), "{raw}");
        }
        assert_eq!(parse_suggestions(r#"[{"phrase":"browser","steps":[{"do":"open","target":"t3"}]}]"#, &batch, &eds).len(), 1, "a bare array works too");
        // Cut off at the token limit: the finished commands are kept.
        let cut = r#"{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t3"}]},{"phrase":"track my money","steps":[{"do":"open_in","target":"t2","app":"e"#;
        assert_eq!(parse_suggestions(cut, &batch, &eds).iter().map(|c| c.phrase.as_str()).collect::<Vec<_>>(), vec!["browse the web"]);
        // Two answers with a note between them: the second ("corrected") one is used.
        let twice = r#"{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t1","app":"e7"}]}]}
Note: e7 was invented {oops}, corrected below:
{"commands":[{"phrase":"browse the web","steps":[{"do":"open","target":"t3"}]},{"phrase":"say \"hi\" {x}","steps":[{"do":"open","target":"t3"}]}]}"#;
        let got = parse_suggestions(twice, &batch, &eds);
        assert_eq!(got.iter().map(|c| c.phrase.as_str()).collect::<Vec<_>>(), vec!["browse the web", "say hi x"]);
    }

    #[test]
    fn the_prompt_lists_names_with_short_ids_and_no_paths() {
        let ts = scan(&disk(), &input());
        let (batch, eds) = ai_batch(&ts);
        let u = suggest_user(&batch, &eds);
        assert!(u.contains("t1 | project | RovePlay (git, godot)"), "{u}");
        assert!(u.contains("t4 | omnex item | Trip plans"));
        assert!(u.contains("e1 | "));
        assert!(!u.contains("/drive/") && !u.contains("/apps/"), "no paths go to the AI");
        assert!(suggest_system().contains("Never invent") && suggest_system().contains("every thing"));
    }

    #[test]
    fn merge_keeps_one_command_per_phrase_plain_first() {
        let p = vec![Candidate { phrase: "open godot".into(), kind: "app".into(), steps: vec![step("open_target", &[("target", "app:godot")])], targets: vec!["app:godot".into()], source: "plain".into() }];
        let a = vec![
            Candidate { phrase: "open godot".into(), kind: "app".into(), steps: vec![], targets: vec![], source: "ai".into() },
            Candidate { phrase: "game engine".into(), kind: "app".into(), steps: vec![step("open_target", &[("target", "app:godot")])], targets: vec!["app:godot".into()], source: "ai".into() },
        ];
        let m = merge(p, a);
        assert_eq!(m.iter().map(|c| (c.phrase.as_str(), c.source.as_str())).collect::<Vec<_>>(), vec![("open godot", "plain"), ("game engine", "ai")]);
    }

    fn stored(ts: &[Target], on: bool) -> String {
        let cmds = plain_commands(ts, ts);
        let targets: BTreeMap<String, &Target> = ts.iter().map(|t| (t.id.clone(), t)).collect();
        let commands: Vec<Value> = cmds.iter().map(|c| serde_json::json!({"phrase": c.phrase, "on": on, "steps": c.steps})).collect();
        serde_json::json!({"v": 1, "commands": commands, "targets": targets}).to_string()
    }

    #[test]
    fn opening_a_learned_target_needs_an_approved_command() {
        let fs = disk();
        let ts = scan(&fs, &input());
        let rove = find(&ts, "project", "RovePlay").unwrap();
        let fin = find(&ts, "project", "finance_tracker").unwrap();
        let json = stored(&ts, true);
        let plan = resolve_open(&fs, &json, &rove.id, Some("app:godot"), &[]).unwrap();
        assert_eq!(plan, OpenPlan::Spawn(PathBuf::from("/apps/Godot/Godot_v4.6.exe"), vec!["--path".into(), rove.path.clone(), "-e".into()]));
        assert_eq!(resolve_open(&fs, &json, &fin.id, Some("app:visual studio code"), &[]).unwrap(), OpenPlan::Spawn(PathBuf::from("/apps/Code/Code.exe"), vec![fin.path.clone()]));
        let folder = find(&ts, "folder", "CodingStuff").unwrap();
        assert_eq!(resolve_open(&fs, &json, &folder.id, None, &[]).unwrap(), OpenPlan::Path(PathBuf::from(&folder.path)));
        assert_eq!(resolve_open(&fs, &json, "app:audacity", None, &[]).unwrap(), OpenPlan::Spawn(PathBuf::from("/apps/Audacity/audacity.exe"), vec![]));
        // Not approved: switched off, a different editor than approved, unknown, or nothing saved.
        assert!(resolve_open(&fs, &stored(&ts, false), &rove.id, Some("app:godot"), &[]).is_err());
        assert!(resolve_open(&fs, &json, &rove.id, Some("app:visual studio code"), &[]).is_err());
        assert!(resolve_open(&fs, &json, &rove.id, None, &[]).is_err());
        assert!(resolve_open(&fs, &json, "project:/windows/system32", None, &[]).is_err());
        assert!(resolve_open(&fs, "", &rove.id, Some("app:godot"), &[]).is_err());
        // Added to the never-scan list after approving: refused.
        assert!(resolve_open(&fs, &json, &fin.id, Some("app:visual studio code"), &["finance".into()]).is_err());
    }

    #[test]
    fn a_tampered_saved_list_cannot_open_other_programs_or_missing_folders() {
        let fs = disk();
        let evil = serde_json::json!({
            "commands": [{"on": true, "steps": [
                {"action": "open_target", "args": {"target": "app:cmd"}},
                {"action": "open_target", "args": {"target": "project:gone"}},
                {"action": "open_target", "args": {"target": "project:c", "app": "app:chrome"}}
            ]}],
            "targets": {
                "app:cmd": {"id": "app:cmd", "kind": "app", "name": "cmd", "path": "/apps/x/cmd.bat", "exe": "/apps/x/cmd.bat"},
                "project:gone": {"id": "project:gone", "kind": "project", "name": "gone", "path": "/nowhere"},
                "project:c": {"id": "project:c", "kind": "project", "name": "c", "path": "/drive/CodingStuff/Omnex"},
                "app:chrome": {"id": "app:chrome", "kind": "app", "name": "Chrome", "exe": "/apps/Code/Code.exe", "tags": []}
            }
        })
        .to_string();
        assert!(resolve_open(&fs, &evil, "app:cmd", None, &[]).is_err(), "only .exe program files");
        assert!(resolve_open(&fs, &evil, "project:gone", None, &[]).is_err(), "folder must exist");
        assert!(resolve_open(&fs, &evil, "project:c", Some("app:chrome"), &[]).is_err(), "only editor apps open folders");
    }

    /// Live smoke run against the owner's LM Studio (never in CI): `cargo test live_lmstudio -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_lmstudio_suggestions() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let uninstall = rt.block_on(crate::installs::maker::uninstall_list()).into_iter().map(|a| (a.name, a.icon)).collect();
        let ts = scan(&RealFs, &ScanInput { code_roots: vec![PathBuf::from(r"N:\CodingStuff")], home: home(), start_menu: crate::actions::start_menu_apps(), uninstall, omnex_projects: vec!["Omnex".into()], ..Default::default() });
        let eds = editors(&ts);
        let mut order: Vec<&Target> = ts.iter().filter(|t| t.kind != "app").collect();
        order.extend(ts.iter().filter(|t| t.kind == "app"));
        let batch: Vec<&Target> = order.into_iter().take(BATCH).collect();
        let body = serde_json::json!({
            "model": "qwen3.5-4b", "reasoning_effort": "none", "temperature": 0.2, "max_tokens": 1500,
            "messages": [{"role": "system", "content": suggest_system()}, {"role": "user", "content": suggest_user(&batch, &eds)}]
        });
        let started = std::time::Instant::now();
        let resp: Value = rt.block_on(async { reqwest::Client::new().post("http://127.0.0.1:1234/v1/chat/completions").json(&body).send().await.unwrap().json().await.unwrap() });
        let raw = resp["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string();
        println!("raw answer ({} chars): {raw}", raw.len());
        let got = parse_suggestions(&raw, &batch, &eds);
        println!("{} targets scanned, batch of {}, editors {:?}, {} ms", ts.len(), batch.len(), eds.iter().map(|e| &e.name).collect::<Vec<_>>(), started.elapsed().as_millis());
        println!("projects: {:?}", ts.iter().filter(|t| t.kind == "project").map(|t| &t.name).collect::<Vec<_>>());
        for c in plain_commands(&ts, &ts).iter().take(15) {
            println!("plain: {} -> {:?}", c.phrase, c.steps);
        }
        for c in &got {
            println!("ai: {} -> {:?}", c.phrase, c.steps);
        }
        assert!(!raw.is_empty());
    }
}
