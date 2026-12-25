//! Tests for the scan (shared pretend disk below; suggestion and opening tests in `tests_suggest.rs`,
//! storage and the AI job in `tests_store.rs`).

use super::names::lower;
use super::*;
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashSet};

/// A pretend disk: folders with their entries, and files. Records every folder listed.
#[derive(Default)]
pub(super) struct FakeFs {
    pub(super) dirs: BTreeMap<PathBuf, Vec<(String, bool)>>,
    pub(super) files: BTreeSet<PathBuf>,
    pub(super) listed: RefCell<Vec<PathBuf>>,
}

impl FakeFs {
    pub(super) fn dir(&mut self, p: &Path) {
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
    pub(super) fn file(&mut self, p: &Path) {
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

pub(super) fn code() -> PathBuf {
    PathBuf::from("/drive/CodingStuff")
}

/// The owner's layout in miniature.
pub(super) fn disk() -> FakeFs {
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

pub(super) fn input() -> ScanInput {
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
        budget: Budget::default(),
    }
}

pub(super) fn find<'a>(ts: &'a [Target], kind: &str, name: &str) -> Option<&'a Target> {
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

/// A code folder with `n` projects, a home folder with `folders` folders, and `chats` Omnex chats.
fn big_disk(n: usize, folders: usize) -> FakeFs {
    let mut fs = FakeFs::default();
    for i in 0..n {
        fs.file(&code().join(format!("proj{i:05}")).join("package.json"));
    }
    for i in 0..folders {
        fs.dir(&PathBuf::from("/home/me").join(format!("Folder {i:03}")));
    }
    fs
}

#[test]
fn thousands_of_projects_folders_and_chats_are_all_found() {
    let fs = big_disk(1500, 120);
    let chats: Vec<String> = (0..600).map(|i| format!("Chat number {i}")).collect();
    let projects: Vec<String> = (0..300).map(|i| format!("Omnex project {i}")).collect();
    let input = ScanInput { code_roots: vec![code()], home: Some(PathBuf::from("/home/me")), omnex_chats: chats, omnex_projects: projects, ..Default::default() };
    let r = scan_full(&fs, &input);
    let count = |k: &str| r.targets.iter().filter(|t| t.kind == k).count();
    assert_eq!(count("project"), 1500, "no 400-project cap");
    assert_eq!(count("folder"), 121, "every home folder (no 25 cap) and the code folder");
    assert_eq!(count("omnex_chat"), 600, "every chat (no 25 cap)");
    assert_eq!(count("omnex_project"), 300);
    assert!(!r.out_of_budget);
    assert!(r.listed > 1500, "listed {}", r.listed);
    let ids: HashSet<&str> = r.targets.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids.len(), r.targets.len());
}

#[test]
fn the_walk_stops_on_its_budget_not_a_count() {
    let fs = big_disk(300, 3);
    let mut input = ScanInput { code_roots: vec![code()], home: Some(PathBuf::from("/home/me")), budget: Budget { max_listed: Some(50), ..Default::default() }, ..Default::default() };
    let r = scan_full(&fs, &input);
    assert!(r.out_of_budget);
    let projects = r.targets.iter().filter(|t| t.kind == "project").count();
    assert!(projects > 0 && projects < 300, "{projects}");
    assert_eq!(r.targets.iter().filter(|t| t.kind == "folder").count(), 4, "folders are still listed");
    // Out of time before it starts: no projects, everything else still there.
    input.budget = Budget { until: Some(std::time::Instant::now() - std::time::Duration::from_secs(1)), ..Default::default() };
    let r = scan_full(&fs, &input);
    assert!(r.out_of_budget && !r.targets.iter().any(|t| t.kind == "project"));
    // The normal budget is time, not a count, and "Include more" is longer and deeper.
    let (n, m) = (Budget::normal(), Budget::more());
    assert!(n.max_listed.is_none() && m.max_listed.is_none() && n.until.is_some() && m.until > n.until && m.depth > n.depth);
}

#[test]
fn include_more_looks_deeper() {
    let mut fs = FakeFs::default();
    fs.file(&code().join("Games").join("Old").join("2019").join("Deep").join("project.godot"));
    let mut input = ScanInput { code_roots: vec![code()], ..Default::default() };
    assert!(find(&scan(&fs, &input), "project", "Deep").is_none(), "one level down by default");
    input.budget = Budget { depth: 3, ..Default::default() };
    assert!(find(&scan(&fs, &input), "project", "Deep").is_some());
}

#[test]
fn copies_are_still_skipped_among_thousands_of_projects() {
    let mut fs = big_disk(2000, 0);
    fs.file(&code().join("proj00007-fix").join("package.json"));
    fs.file(&code().join("proj00007.backup").join("package.json"));
    let ts = scan(&fs, &ScanInput { code_roots: vec![code()], ..Default::default() });
    assert!(find(&ts, "project", "proj00007").is_some());
    assert!(find(&ts, "project", "proj00007-fix").is_none() && find(&ts, "project", "proj00007.backup").is_none());
    assert_eq!(ts.iter().filter(|t| t.kind == "project").count(), 2000);
}
