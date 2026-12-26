//! Installs page: the tools the owner makes games and apps with (engines, SDKs, editors, languages,
//! design and audio tools). Read-only detection like the rest of installs.rs: the Windows
//! uninstall list (one `reg query` per root), PATH and known folders, Mac apps and a few marker
//! files. Nothing is downloaded or installed from here.

use std::path::{Path, PathBuf};

use super::{find, first_line, home, status, InstallStatus};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Os {
    Any,
    Windows,
    Mac,
}

/// How one tool is found on this computer.
pub(crate) struct Rule {
    pub id: &'static str,
    pub os: Os,
    /// Display-name prefixes in the Windows uninstall list (case-insensitive).
    pub registry: &'static [&'static str],
    /// Program names (no extension) looked up on PATH and in `dirs` / `fixed`.
    pub programs: &'static [&'static str],
    /// (environment variable, folder under it); "HOME" is the user's home folder.
    pub dirs: &'static [(&'static str, &'static str)],
    /// Fixed, non-personal folders (e.g. the Flutter docs' C:\flutter).
    pub fixed: &'static [&'static str],
    /// Arguments that print the version; empty means don't run the program.
    pub version_args: &'static [&'static str],
    /// The program's output must look like a version (screens out the Windows Store
    /// `python` stub and macOS `javac` / `xcodebuild` shims).
    pub verify: bool,
    /// Files whose presence means the tool is installed: (environment variable, path under it).
    pub marks: &'static [(&'static str, &'static str)],
    pub mac_apps: &'static [&'static str],
    /// The maker's official download page.
    pub url: &'static str,
}

const NONE: &[&str] = &[];
const NO_DIRS: &[(&str, &str)] = &[];

pub(crate) const RULES: &[Rule] = &[
    Rule {
        id: "godot",
        os: Os::Any,
        registry: &["Godot Engine"],
        programs: &["godot", "godot4"],
        dirs: &[("LOCALAPPDATA", "Microsoft/WinGet/Links")],
        fixed: NONE,
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: &["/Applications/Godot.app"],
        url: "https://godotengine.org/download/",
    },
    Rule {
        id: "roblox-studio",
        os: Os::Any,
        registry: &["Roblox Studio"],
        programs: NONE,
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: NONE,
        verify: false,
        marks: &[("APPDATA", "Microsoft/Windows/Start Menu/Programs/Roblox/Roblox Studio.lnk")],
        mac_apps: &["/Applications/RobloxStudio.app"],
        url: "https://create.roblox.com/",
    },
    Rule {
        id: "flutter",
        os: Os::Any,
        registry: NONE,
        programs: &["flutter"],
        dirs: &[("HOME", "develop/flutter/bin"), ("HOME", "development/flutter/bin"), ("HOME", "flutter/bin")],
        fixed: &[r"C:\flutter\bin", r"C:\src\flutter\bin"],
        // `flutter --version` is slow and may update itself; the version is read from its cache.
        version_args: NONE,
        verify: false,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://docs.flutter.dev/get-started/install",
    },
    Rule {
        id: "android-studio",
        os: Os::Any,
        registry: &["Android Studio"],
        programs: NONE,
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: NONE,
        verify: false,
        marks: &[("ProgramFiles", "Android/Android Studio/bin/studio64.exe")],
        mac_apps: &["/Applications/Android Studio.app"],
        url: "https://developer.android.com/studio",
    },
    Rule {
        id: "xcode",
        os: Os::Mac,
        registry: NONE,
        programs: &["xcodebuild"],
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: &["-version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: &["/Applications/Xcode.app"],
        url: "https://developer.apple.com/xcode/",
    },
    Rule {
        id: "jdk",
        os: Os::Any,
        registry: &["Java(TM) SE Development Kit", "Eclipse Temurin JDK", "Microsoft Build of OpenJDK", "Amazon Corretto"],
        programs: &["javac"],
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: &["-version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://www.oracle.com/java/technologies/downloads/",
    },
    Rule {
        id: "vscode",
        os: Os::Any,
        registry: &["Microsoft Visual Studio Code"],
        programs: &["code"],
        dirs: &[("LOCALAPPDATA", "Programs/Microsoft VS Code/bin"), ("ProgramFiles", "Microsoft VS Code/bin")],
        fixed: &["/Applications/Visual Studio Code.app/Contents/Resources/app/bin"],
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: &["/Applications/Visual Studio Code.app"],
        url: "https://code.visualstudio.com/download",
    },
    Rule {
        id: "visualstudio",
        os: Os::Windows,
        registry: &["Visual Studio Community", "Visual Studio Professional", "Visual Studio Enterprise"],
        programs: NONE,
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: NONE,
        verify: false,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://visualstudio.microsoft.com/downloads/",
    },
    Rule {
        id: "rust",
        os: Os::Any,
        // The uninstall list shows rustup's own version, so the version comes from rustc.
        registry: NONE,
        programs: &["rustc"],
        dirs: &[("HOME", ".cargo/bin")],
        fixed: NONE,
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://www.rust-lang.org/tools/install",
    },
    Rule {
        id: "python",
        os: Os::Any,
        registry: &["Python 3."],
        programs: &["python3", "python"],
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://www.python.org/downloads/",
    },
    Rule {
        id: "python311",
        os: Os::Any,
        registry: &["Python 3.11"],
        programs: &["python3.11"],
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://www.python.org/downloads/windows/",
    },
    Rule {
        id: "gh",
        os: Os::Any,
        registry: &["GitHub CLI"],
        programs: &["gh"],
        dirs: &[("ProgramFiles", "GitHub CLI")],
        fixed: NONE,
        version_args: &["--version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://cli.github.com/",
    },
    Rule {
        id: "copilot-cli",
        os: Os::Any,
        registry: &["GitHub Copilot CLI"],
        programs: &["copilot"],
        dirs: &[("LOCALAPPDATA", "GitHubCopilotCLI"), ("APPDATA", "npm")],
        fixed: NONE,
        version_args: &["--version"],
        verify: false,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://github.com/github/copilot-cli",
    },
    Rule {
        id: "vercel",
        os: Os::Any,
        registry: NONE,
        programs: &["vercel"],
        dirs: &[("APPDATA", "npm")],
        fixed: NONE,
        version_args: &["--version"],
        verify: false,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://vercel.com/docs/cli",
    },
    Rule {
        id: "audacity",
        os: Os::Any,
        registry: &["Audacity"],
        programs: NONE,
        dirs: NO_DIRS,
        fixed: NONE,
        version_args: NONE,
        verify: false,
        marks: &[("ProgramFiles", "Audacity/Audacity.exe")],
        mac_apps: &["/Applications/Audacity.app"],
        url: "https://www.audacityteam.org/download/",
    },
    Rule {
        id: "ffmpeg",
        os: Os::Any,
        registry: &["FFmpeg"],
        programs: &["ffmpeg"],
        dirs: &[("LOCALAPPDATA", "Microsoft/WinGet/Links")],
        fixed: NONE,
        version_args: &["-version"],
        verify: true,
        marks: NO_DIRS,
        mac_apps: NONE,
        url: "https://ffmpeg.org/download.html",
    },
];

pub(crate) fn rule(id: &str) -> Option<&'static Rule> {
    RULES.iter().find(|r| r.id == id)
}

/// One program in the Windows uninstall list.
#[derive(Debug, Default, Clone, PartialEq)]
pub(crate) struct RegApp {
    pub name: String,
    pub version: Option<String>,
    pub location: Option<String>,
    pub icon: Option<String>,
}

/// Reads `reg query <Uninstall key> /s` output into programs (entries without a name are skipped).
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub(crate) fn parse_uninstall(text: &str) -> Vec<RegApp> {
    let mut out = Vec::new();
    let mut cur = RegApp::default();
    let mut push = |a: &mut RegApp| {
        if !a.name.is_empty() {
            out.push(std::mem::take(a));
        } else {
            *a = RegApp::default();
        }
    };
    for line in text.lines() {
        if line.starts_with("HKEY_") {
            push(&mut cur);
            continue;
        }
        let t = line.trim_start();
        let Some((name, rest)) = t.split_once("    ") else { continue };
        let rest = rest.trim_start();
        if !rest.starts_with("REG_") {
            continue;
        }
        let value = rest.split_once("    ").map(|(_, v)| v.trim()).unwrap_or("").to_string();
        let value = (!value.is_empty()).then_some(value);
        match name {
            "DisplayName" => cur.name = value.unwrap_or_default(),
            "DisplayVersion" => cur.version = value,
            "InstallLocation" => cur.location = value.map(|v| v.trim_matches('"').to_string()),
            "DisplayIcon" => cur.icon = value.map(|v| v.split(',').next().unwrap_or("").trim_matches('"').to_string()),
            _ => {}
        }
    }
    push(&mut cur);
    out
}

/// The first program whose display name starts with one of the prefixes.
pub(crate) fn reg_match<'a>(apps: &'a [RegApp], prefixes: &[&str]) -> Option<&'a RegApp> {
    let low: Vec<String> = prefixes.iter().map(|p| p.to_ascii_lowercase()).collect();
    apps.iter().find(|a| {
        let n = a.name.to_ascii_lowercase();
        low.iter().any(|p| n.starts_with(p.as_str()))
    })
}

/// "9.1-full_build-www.gyan.dev" → "9.1"; "4.3.stable.official" → "4.3"; "3.15-64" → "3.15".
pub(crate) fn tidy_version(v: &str) -> String {
    let lead: String = v.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    let lead = lead.trim_end_matches('.');
    if lead.is_empty() { v.to_string() } else { lead.to_string() }
}

pub(crate) fn looks_like_version(v: &str) -> bool {
    v.chars().next().is_some_and(|c| c.is_ascii_digit())
}

/// Version from an uninstall entry: a full x.y.z in the name ("Python 3.15.3") wins, then DisplayVersion.
pub(crate) fn reg_version(app: &RegApp) -> Option<String> {
    let from_name = app.name.split_whitespace().find(|w| looks_like_version(w) && w.matches('.').count() >= 2);
    from_name.map(str::to_string).or_else(|| app.version.clone()).map(|v| tidy_version(&v))
}

/// "editor_settings-4.10.tres" files → the newest Godot version ("4.10" beats "4.7").
pub(crate) fn newest_godot(names: &[String]) -> Option<String> {
    let key = |v: &str| v.split('.').map(|p| p.parse::<u32>().unwrap_or(0)).collect::<Vec<_>>();
    names
        .iter()
        .filter_map(|n| n.strip_prefix("editor_settings-")?.strip_suffix(".tres").map(str::to_string))
        .filter(|v| looks_like_version(v))
        .max_by(|a, b| key(a).cmp(&key(b)))
}

/// Flutter's version from its cache file next to the `flutter` program.
pub(crate) fn flutter_version(program: &Path) -> Option<String> {
    let bin = program.parent()?;
    if let Some(v) = std::fs::read(bin.join("cache/flutter.version.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|j| j["frameworkVersion"].as_str().map(str::to_string))
    {
        return Some(v);
    }
    std::fs::read_to_string(bin.parent()?.join("version")).ok().map(|s| s.trim().to_string()).filter(|s| looks_like_version(s))
}

fn exe_names(name: &str) -> Vec<String> {
    if cfg!(windows) { vec![format!("{name}.exe"), format!("{name}.cmd"), format!("{name}.bat")] } else { vec![name.to_string()] }
}

pub(crate) fn env_path(var: &str, rel: &str) -> Option<PathBuf> {
    if var == "HOME" { home().map(|h| h.join(rel)) } else { std::env::var_os(var).map(|v| PathBuf::from(v).join(rel)) }
}

fn applies(os: Os) -> bool {
    match os {
        Os::Any => true,
        Os::Windows => cfg!(windows),
        Os::Mac => cfg!(target_os = "macos"),
    }
}

/// Godot's settings folder (it exists once the editor has been opened, even a portable copy).
fn godot_config() -> Option<PathBuf> {
    if cfg!(windows) {
        env_path("APPDATA", "Godot")
    } else if cfg!(target_os = "macos") {
        home().map(|h| h.join("Library/Application Support/Godot"))
    } else {
        home().map(|h| h.join(".config/godot"))
    }
}

fn roblox_studio_exe() -> Option<PathBuf> {
    let dir = env_path("LOCALAPPDATA", "Roblox/Versions")?;
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path().join("RobloxStudioBeta.exe")).find(|p| p.is_file())
}

/// Detects one tool. `reg` is this computer's uninstall list (empty off Windows).
pub(crate) async fn detect(r: &Rule, reg: &[RegApp]) -> InstallStatus {
    let mut s = status(r.id);
    if !applies(r.os) {
        s.applies = false;
        s.detail = Some(match r.os {
            Os::Mac => "Only on a Mac.".into(),
            _ => "Only on Windows. On a Mac, VS Code does the same job.".into(),
        });
        return s;
    }
    let mut found = false;
    if let Some(app) = reg_match(reg, r.registry) {
        found = true;
        s.version = reg_version(app);
        s.path = app.location.clone().or_else(|| app.icon.clone()).filter(|p| !p.is_empty());
    }
    if !r.programs.is_empty() {
        let names: Vec<String> = r.programs.iter().flat_map(|p| exe_names(p)).collect();
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let mut extra: Vec<Option<PathBuf>> = r.dirs.iter().map(|(v, rel)| env_path(v, rel)).collect();
        extra.extend(r.fixed.iter().map(|f| Some(PathBuf::from(f))));
        if let Some(p) = find(&refs, &extra) {
            let ran = if r.version_args.is_empty() || (found && s.version.is_some()) { None } else { first_line(&p, r.version_args).await };
            let ok = !r.verify || found || ran.as_deref().is_some_and(looks_like_version);
            if ok {
                found = true;
                if s.version.is_none() {
                    s.version = ran.filter(|v| looks_like_version(v)).map(|v| tidy_version(&v));
                }
                if r.id == "flutter" && s.version.is_none() {
                    s.version = flutter_version(&p);
                }
                s.path.get_or_insert_with(|| p.display().to_string());
            }
        }
    }
    if !found && let Some(a) = r.mac_apps.iter().map(Path::new).find(|a| a.exists()) {
        found = true;
        s.path = Some(a.display().to_string());
    }
    if !found && let Some(m) = r.marks.iter().filter_map(|(v, rel)| env_path(v, rel)).find(|m| m.exists()) {
        found = true;
        if !m.extension().is_some_and(|e| e == "lnk") {
            s.path = Some(m.display().to_string());
        }
    }
    if r.id == "roblox-studio" && let Some(p) = roblox_studio_exe() {
        found = true;
        s.path = Some(p.display().to_string());
    }
    if r.id == "godot" && let Some(dir) = godot_config() {
        let names: Vec<String> = std::fs::read_dir(&dir).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
        if let Some(v) = newest_godot(&names) {
            if !found {
                s.detail = Some("Godot's editor has been used on this computer. It runs without installing, so Omnex can't see where its program file is.".into());
            }
            found = true;
            s.version.get_or_insert(v);
        }
    }
    s.installed = Some(found);
    s
}

/// The Windows uninstall list (machine, 32-bit and per-user), read once per check.
pub(crate) async fn uninstall_list() -> Vec<RegApp> {
    #[cfg(windows)]
    {
        const KEY: &str = r"Microsoft\Windows\CurrentVersion\Uninstall";
        let mut all = Vec::new();
        for root in [format!(r"HKLM\SOFTWARE\{KEY}"), format!(r"HKLM\SOFTWARE\WOW6432Node\{KEY}"), format!(r"HKCU\Software\{KEY}")] {
            let mut c = tokio::process::Command::new("reg.exe");
            c.args(["query", &root, "/s"]).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
            c.creation_flags(0x0800_0000);
            if let Ok(Ok(out)) = tokio::time::timeout(std::time::Duration::from_secs(8), c.output()).await {
                all.extend(parse_uninstall(&String::from_utf8_lossy(&out.stdout)));
            }
        }
        all
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Every maker tool's status, checked side by side.
pub(crate) async fn statuses() -> Vec<InstallStatus> {
    let reg = uninstall_list().await;
    futures_util::future::join_all(RULES.iter().map(|r| detect(r, &reg))).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::installs::clean_version;

    const SAMPLE: &str = "\r
HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Android Studio\r
    DisplayName    REG_SZ    Android Studio\r
    DisplayVersion    REG_SZ    2026.2.2.10\r
    DisplayIcon    REG_SZ    C:\\Program Files\\Android\\Android Studio\\bin\\studio.exe\r
    InstallLocation    REG_SZ    \r
\r
HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{GUID-NO-NAME}\r
    SystemComponent    REG_DWORD    0x1\r
\r
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Python\r
    DisplayName    REG_SZ    Python 3.15.3\r
    DisplayVersion    REG_SZ    3.15-64\r
    InstallLocation    REG_EXPAND_SZ    \"D:\\Tools\\Python 3.15\"\r
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Audacity_is1\r
    DisplayName    REG_SZ    Audacity 3.7.9\r
    DisplayVersion    REG_SZ    3.7.9\r
    DisplayIcon    REG_SZ    \"C:\\Program Files\\Audacity\\audacity.exe\",0\r
";

    #[test]
    fn reads_the_uninstall_list() {
        let apps = parse_uninstall(SAMPLE);
        assert_eq!(apps.len(), 3, "the nameless entry is skipped: {apps:?}");
        assert_eq!(apps[0].name, "Android Studio");
        assert_eq!(apps[0].version.as_deref(), Some("2026.2.2.10"));
        assert_eq!(apps[0].location, None, "an empty InstallLocation is no location");
        assert_eq!(apps[0].icon.as_deref(), Some(r"C:\Program Files\Android\Android Studio\bin\studio.exe"));
        assert_eq!(apps[1].location.as_deref(), Some(r"D:\Tools\Python 3.15"));
        assert_eq!(apps[2].icon.as_deref(), Some(r"C:\Program Files\Audacity\audacity.exe"));
    }

    #[test]
    fn matches_display_names_by_prefix() {
        let apps = parse_uninstall(SAMPLE);
        assert_eq!(reg_match(&apps, &["python 3."]).map(|a| a.name.as_str()), Some("Python 3.15.3"));
        assert_eq!(reg_match(&apps, &["Audacity"]).map(|a| a.name.as_str()), Some("Audacity 3.7.9"));
        assert!(reg_match(&apps, &["Roblox Studio"]).is_none());
        let gh = vec![RegApp { name: "GitHub Copilot CLI".into(), ..Default::default() }];
        assert!(reg_match(&gh, &["GitHub CLI"]).is_none(), "GitHub CLI isn't Copilot CLI");
    }

    #[test]
    fn versions_are_tidied() {
        assert_eq!(tidy_version("9.1-full_build-www.gyan.dev"), "9.1");
        assert_eq!(tidy_version("4.3.stable.official.77dcf97d8"), "4.3");
        assert_eq!(tidy_version("21.0.12"), "21.0.12");
        assert_eq!(tidy_version("unknown"), "unknown");
        let apps = parse_uninstall(SAMPLE);
        assert_eq!(reg_version(&apps[1]).as_deref(), Some("3.15.3"), "full version in the name wins");
        assert_eq!(reg_version(&apps[0]).as_deref(), Some("2026.2.2.10"));
        let vs = RegApp { name: "Visual Studio Community 2026".into(), version: Some("18.12.1".into()), ..Default::default() };
        assert_eq!(reg_version(&vs).as_deref(), Some("18.12.1"));
    }

    #[test]
    fn store_stubs_do_not_count_as_versions() {
        assert!(looks_like_version(&clean_version("Python 3.15.3")));
        assert!(!looks_like_version(&clean_version("Python was not found; run without arguments to install from the Microsoft Store")));
        assert!(!looks_like_version(&clean_version("The operation couldn't be completed. Unable to locate a Java Runtime.")));
        assert!(looks_like_version(&clean_version("javac 21.0.12")));
    }

    #[test]
    fn newest_godot_settings_win() {
        let names = ["editor_settings-4.3.tres", "editor_settings-4.10.tres", "editor_settings-4.7.tres", "projects.cfg"].map(String::from);
        assert_eq!(newest_godot(&names).as_deref(), Some("4.10"));
        assert_eq!(newest_godot(&["projects.cfg".to_string()]), None);
    }

    #[test]
    fn reads_flutter_version_from_its_cache() {
        let dir = std::env::temp_dir().join(format!("omnex-flutter-{}", crate::storage::new_id()));
        std::fs::create_dir_all(dir.join("bin/cache")).unwrap();
        std::fs::write(dir.join("bin/cache/flutter.version.json"), br#"{"frameworkVersion":"3.50.1","channel":"stable"}"#).unwrap();
        assert_eq!(flutter_version(&dir.join("bin/flutter.bat")).as_deref(), Some("3.50.1"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn every_tool_has_a_unique_id_and_an_official_https_page() {
        let mut ids: Vec<&str> = RULES.iter().map(|r| r.id).collect();
        ids.sort_unstable();
        let n = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), n, "duplicate maker tool ids");
        for r in RULES {
            assert!(r.url.starts_with("https://"), "{}", r.id);
            assert!(!r.registry.is_empty() || !r.programs.is_empty() || !r.marks.is_empty() || !r.mac_apps.is_empty(), "{} has no detection rule", r.id);
            assert!(super::super::download_url(r.id) == Some(r.url), "{} must open its page", r.id);
        }
    }

    #[test]
    fn detection_rules_hold_no_personal_paths() {
        for r in RULES {
            for p in r.fixed.iter().chain(r.dirs.iter().map(|(_, rel)| rel)).chain(r.marks.iter().map(|(_, rel)| rel)) {
                assert!(!p.to_ascii_lowercase().contains("users"), "{}: {p}", r.id);
            }
        }
    }

    #[tokio::test]
    async fn a_tool_for_another_system_does_not_apply() {
        let other = if cfg!(target_os = "macos") { rule("visualstudio") } else { rule("xcode") }.unwrap();
        let s = detect(other, &[]).await;
        assert!(!s.applies);
        assert_eq!(s.installed, None);
    }

    #[tokio::test]
    async fn the_uninstall_list_marks_a_tool_installed() {
        let reg = vec![RegApp { name: "Audacity 3.7.9".into(), version: Some("3.7.9".into()), icon: Some(r"C:\Program Files\Audacity\audacity.exe".into()), ..Default::default() }];
        let s = detect(rule("audacity").unwrap(), &reg).await;
        assert_eq!(s.installed, Some(true));
        assert_eq!(s.version.as_deref(), Some("3.7.9"));
        assert!(s.path.is_some());
    }
}
