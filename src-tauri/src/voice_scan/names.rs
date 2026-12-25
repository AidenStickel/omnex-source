//! Names: how a scanned thing is spoken, what is never scanned, which program files open.

use std::path::Path;

use super::ScanFs;

/// Always skipped, whatever the owner's list says.
const ALWAYS_EXCLUDED: &[&str] = &["everbetter"];

pub(super) fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// A path as an id part: lowercase with forward slashes.
pub(super) fn path_key(p: &str) -> String {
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
pub(super) fn app_key(name: &str) -> String {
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
pub(super) fn junk_app(name: &str) -> bool {
    let n = lower(name);
    const WORDS: &[&str] = &[
        "uninstall", "readme", "read me", "help", "documentation", "manual", "website", "web site", "release notes", "license", "changelog",
        "what's new", "whats new", "support", "faq", "safe mode", "redistributable", "runtime", "sdk", "driver", "update for", "hotfix",
        "security update", "service pack", "language pack", "visual c++", ".net", "debugger", "helper", "plug-in", "plugin", "add-in",
        "extension", "bootstrapper", "setup", "installer", "updater", "repair", "crash report", "telemetry", "web page", "online",
    ];
    WORDS.iter().any(|w| n.contains(w)) || n.trim().is_empty() || (n.starts_with("kb") && n.len() > 4 && n[2..5].chars().all(|c| c.is_ascii_digit()))
}

pub(super) fn file_name(p: &str) -> String {
    lower(p.rsplit(['\\', '/']).next().unwrap_or(p))
}

/// A program file worth opening: an .exe (or a macOS .app) that isn't an uninstaller or installer.
pub(super) fn openable_exe(fs: &dyn ScanFs, p: &str) -> bool {
    let f = file_name(p);
    let ok_ext = f.ends_with(".exe") || f.ends_with(".app");
    ok_ext && !["unins", "uninstall", "setup", "install", "update"].iter().any(|w| f.contains(w)) && (fs.is_file(Path::new(p)) || fs.is_dir(Path::new(p)))
}

/// Editor tags from an app's name and program file.
pub(super) fn editor_tags(name: &str, exe: Option<&str>) -> Vec<String> {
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
pub(super) const GUI_TOOLS: &[(&str, &str)] = &[
    ("godot", "Godot"),
    ("roblox-studio", "Roblox Studio"),
    ("android-studio", "Android Studio"),
    ("vscode", "Visual Studio Code"),
    ("visualstudio", "Visual Studio"),
    ("audacity", "Audacity"),
    ("xcode", "Xcode"),
];
