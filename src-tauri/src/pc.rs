//! Voice control: the computer (owner: "have the ability to control my PC", totally free).
//! Built-in actions, no AI and no tokens: open websites, new tabs, apps, folders and documents; switch,
//! minimize, maximize, restore or close windows; show the desktop; volume and media keys; press keys and
//! type into the focused program; Windows Settings pages; screenshots; lock, sleep, restart, shut down.
//!
//! Safety, enforced here as well as in the window (src/lib/voice/commands.ts):
//! - Closing windows, pressing keys, typing into other programs, removing a folder and every power change
//!   need `confirmed` (the owner said or clicked "confirm"); otherwise nothing happens.
//! - Only http(s) links; programs and scripts are never opened as "documents"; Win+R and Win+X are refused;
//!   typing stops when the text looks like a password or card number or the window looks like a sign-in.
//! - Everything runs through plain Windows APIs or argument lists, never a command line built from speech.
//! - Results carry an undo where one exists (restore a window, put the volume back, remove a new empty folder).
//!
//! The OS work sits behind `Os`, so the rules are tested with a fake (no real windows, keys or power).

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

#[derive(Clone, Debug, PartialEq)]
pub struct Win {
    pub id: isize,
    pub title: String,
    /// Program file name without extension, lowercase ("chrome").
    pub exe: String,
    pub own: bool,
}

/// What the computer can do. The real one uses Windows APIs; tests use a fake that records calls.
pub trait Os: Send + Sync {
    fn open_url(&self, url: &str, browser: Option<&str>) -> Result<(), String>;
    fn open_path(&self, path: &Path) -> Result<(), String>;
    fn apps(&self) -> Vec<(String, PathBuf)>;
    fn windows(&self) -> Vec<Win>;
    fn foreground(&self) -> Option<Win>;
    fn window_op(&self, id: isize, op: &str) -> Result<(), String>;
    fn keys(&self, combo: &[String]) -> Result<(), String>;
    fn type_text(&self, text: &str) -> Result<(), String>;
    fn volume(&self, op: &str, times: u32) -> Result<(), String>;
    fn media(&self, op: &str) -> Result<(), String>;
    fn power(&self, op: &str) -> Result<(), String>;
    fn screenshot(&self, to: &Path) -> Result<(), String>;
    fn known_dir(&self, place: &str) -> Option<PathBuf>;
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PcResult {
    pub say: String,
    /// `{ kind, args }` that undoes this, when possible.
    pub undo: Option<Value>,
}

fn ok(say: String) -> Result<PcResult, String> {
    Ok(PcResult { say, undo: None })
}

/// Actions that act on other programs, files or power: they need the owner's confirm.
pub fn needs_confirm(kind: &str, args: &Value) -> bool {
    match kind {
        "window" => args["op"].as_str() == Some("close"),
        "press_keys" | "type_text" | "power" | "remove_folder" => true,
        _ => false,
    }
}

fn s<'a>(args: &'a Value, k: &str) -> &'a str {
    args.get(k).and_then(Value::as_str).unwrap_or("").trim()
}

fn norm(x: &str) -> String {
    x.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Spoken names to the names apps use.
fn alias(name: &str) -> String {
    let n = norm(name);
    match n.as_str() {
        "vs code" | "vscode" | "code" | "visual studio code" => "visual studio code".into(),
        "chrome" | "google chrome" => "google chrome".into(),
        "edge" | "microsoft edge" => "microsoft edge".into(),
        "firefox" => "firefox".into(),
        "word" | "microsoft word" => "word".into(),
        "excel" | "microsoft excel" => "excel".into(),
        "powerpoint" => "powerpoint".into(),
        "android studio" => "android studio".into(),
        _ => n,
    }
}

/// Built-in Windows programs that have no Start Menu shortcut.
pub fn builtin_app(name: &str) -> Option<&'static str> {
    Some(match norm(name).as_str() {
        "file explorer" | "explorer" | "my files" | "files" => "explorer.exe",
        "task manager" => "taskmgr.exe",
        "notepad" => "notepad.exe",
        "calculator" | "calc" => "calc.exe",
        "paint" | "ms paint" => "mspaint.exe",
        "control panel" => "control.exe",
        _ => return None,
    })
}

/// The best Start Menu app for a spoken name: exact, then starting with it, then containing all its words.
pub fn pick_app<'a>(name: &str, apps: &'a [(String, PathBuf)]) -> Option<&'a (String, PathBuf)> {
    let want = alias(name);
    if want.is_empty() {
        return None;
    }
    let words: Vec<&str> = want.split(' ').collect();
    apps.iter()
        .filter(|(n, _)| !norm(n).contains("uninstall"))
        .filter_map(|a| {
            let n = norm(&a.0);
            let score = if n == want {
                3
            } else if n.starts_with(&want) {
                2
            } else if words.iter().all(|w| n.split(' ').any(|x| x == *w || (w.len() >= 3 && x.starts_with(w)))) {
                1
            } else {
                return None;
            };
            Some((score, n.len(), a))
        })
        .max_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)))
        .map(|x| x.2)
}

/// The window for a spoken app name (by program or title), never Omnex's own unless asked for by name.
pub fn pick_window<'a>(name: &str, wins: &'a [Win]) -> Option<&'a Win> {
    let want = alias(name);
    let short = want.split(' ').next_back().unwrap_or("").to_string();
    let omnex = want.contains("omnex");
    wins.iter()
        .filter(|w| omnex || !w.own)
        .filter_map(|w| {
            let exe = norm(&w.exe);
            let title = norm(&w.title);
            let score = if exe == want || exe == short || exe == want.replace(' ', "") {
                3
            } else if title.ends_with(&want) {
                2
            } else if title.contains(&want) || (short.len() >= 3 && exe.contains(&short)) {
                1
            } else {
                return None;
            };
            Some((score, w))
        })
        .max_by_key(|x| x.0)
        .map(|x| x.1)
}

const KEY_NAMES: &[&str] = &["ctrl", "shift", "alt", "win", "enter", "escape", "tab", "space", "backspace", "delete", "insert", "home", "end", "pageup", "pagedown", "up", "down", "left", "right"];

/// "ctrl+s" -> ["ctrl", "s"], refusing unknown keys and the command runners Win+R and Win+X.
pub fn parse_keys(combo: &str) -> Result<Vec<String>, String> {
    let keys: Vec<String> = combo.split('+').map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    if keys.is_empty() || keys.len() > 4 {
        return Err("Say one shortcut, like control S.".into());
    }
    for k in &keys {
        let fkey = k.strip_prefix('f').and_then(|n| n.parse::<u8>().ok()).is_some_and(|n| (1..=12).contains(&n));
        let single = k.len() == 1 && k.chars().all(|c| c.is_ascii_alphanumeric());
        if !(KEY_NAMES.contains(&k.as_str()) || fkey || single) {
            return Err(format!("“{k}” isn't a key Omnex can press."));
        }
    }
    if keys.contains(&"win".to_string()) && (keys.contains(&"r".to_string()) || keys.contains(&"x".to_string())) {
        return Err("Omnex doesn't open the Run box or the power menu by voice.".into());
    }
    Ok(keys)
}

/// Volume with media keys (2% a step): set N% = all the way down, then up N/2 steps.
pub fn volume_plan(op: &str, level: Option<u32>) -> Result<Vec<(&'static str, u32)>, String> {
    Ok(match op {
        // Voice control 3: "volume up 20 percent" = 10 steps of 2%.
        "up" => vec![("up", level.map_or(5, |l| l.clamp(2, 100).div_ceil(2)))],
        "down" => vec![("down", level.map_or(5, |l| l.clamp(2, 100).div_ceil(2)))],
        "mute" => vec![("mute", 1)],
        "set" => {
            let l = level.ok_or("Say a percent, like set the volume to 40.")?.min(100);
            vec![("down", 50), ("up", l.div_ceil(2))]
        }
        _ => return Err("Unknown volume action.".into()),
    })
}

/// A new folder's name: no path parts, reserved names or characters Windows refuses.
pub fn check_folder_name(name: &str) -> Result<String, String> {
    let n = name.trim().trim_end_matches('.').trim();
    if n.is_empty() || n.chars().count() > 120 {
        return Err("Say a folder name.".into());
    }
    if n.chars().any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()) || n == "." || n == ".." {
        return Err("Folder names can't contain \\ / : * ? \" < > or |.".into());
    }
    let upper = n.to_uppercase();
    let stem = upper.split('.').next().unwrap_or("");
    if ["CON", "PRN", "AUX", "NUL"].contains(&stem) || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit()) {
        return Err("Windows reserves that name. Pick another.".into());
    }
    Ok(n.to_string())
}

const RUNNABLE: &[&str] = &["exe", "bat", "cmd", "com", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "msi", "msp", "scr", "lnk", "reg", "hta", "cpl", "pif", "jar", "application", "gadget", "appref-ms", "url", "sh", "command", "app"];

/// Documents only: programs and scripts are never opened by voice.
pub fn openable_document(p: &Path) -> bool {
    let ext = p.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).unwrap_or_default();
    !RUNNABLE.contains(&ext.as_str())
}

/// Text that must never be typed: passwords, card numbers, keys; or a window that looks like a sign-in.
pub fn refuse_typing(text: &str, window_title: &str) -> Option<String> {
    if crate::firewall::scan(text).iter().any(|f| matches!(f.kind.as_str(), "ssn" | "card" | "secret" | "password")) || norm(text).split(' ').any(|w| matches!(w, "password" | "passwd" | "passcode")) {
        return Some("Omnex doesn't type passwords, keys or card numbers by voice.".into());
    }
    let t = norm(window_title);
    if ["password", "sign in", "log in", "login", "credential", "bank", "payment", "checkout", "unlock"].iter().any(|w| t.contains(w)) {
        return Some("That window looks like a sign-in or payment page, so Omnex won't type into it.".into());
    }
    None
}

/// Folders or documents by name, inside `roots` (two levels deep). Prefers exact names, then the shortest.
pub fn find_by_name(roots: &[PathBuf], name: &str, want_dir: bool) -> Option<PathBuf> {
    let want = norm(name);
    if want.is_empty() {
        return None;
    }
    let mut hits: Vec<(u8, usize, PathBuf)> = Vec::new();
    fn walk(d: &Path, depth: u8, want: &str, want_dir: bool, hits: &mut Vec<(u8, usize, PathBuf)>, seen: &mut usize) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            *seen += 1;
            if *seen > 20_000 {
                return;
            }
            let p = e.path();
            let is_dir = p.is_dir();
            let file = p.file_name().and_then(|x| x.to_str()).unwrap_or("");
            if file.starts_with('.') {
                continue;
            }
            if is_dir == want_dir {
                let full = norm(file);
                let stem = norm(p.file_stem().and_then(|x| x.to_str()).unwrap_or(""));
                let score = if full == want || stem == want { 2 } else if full.contains(want) { 1 } else { 0 };
                if score > 0 {
                    hits.push((score, file.len(), p.clone()));
                }
            }
            if is_dir && depth > 0 {
                walk(&p, depth - 1, want, want_dir, hits, seen);
            }
        }
    }
    let mut seen = 0;
    for r in roots {
        walk(r, 2, &want, want_dir, &mut hits, &mut seen);
    }
    hits.into_iter().max_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1))).map(|x| x.2)
}

pub const PLACES: &[&str] = &["desktop", "documents", "downloads", "pictures", "music", "videos"];

/// Inputs from the app (granted folders, where screenshots go).
pub struct Ctx {
    pub grants: Vec<PathBuf>,
    pub screenshots: PathBuf,
}

/// Runs one computer action. `confirmed` is true only after the owner confirmed it in the voice panel.
pub fn run(os: &dyn Os, ctx: &Ctx, kind: &str, args: &Value, confirmed: bool) -> Result<PcResult, String> {
    if needs_confirm(kind, args) && !confirmed {
        return Err("That needs your confirm first.".into());
    }
    match kind {
        "open_url" => {
            let url = s(args, "url");
            let browser = Some(s(args, "browser")).filter(|b| !b.is_empty());
            if let Some(b) = browser
                && !["chrome", "edge", "firefox", "brave"].contains(&b)
            {
                return Err("Omnex opens Chrome, Edge, Firefox or Brave.".into());
            }
            if !url.is_empty() {
                let parsed = reqwest::Url::parse(url).map_err(|_| "That isn't a web address.")?;
                if parsed.scheme() != "https" && parsed.scheme() != "http" {
                    return Err("Only web links (http and https) open by voice.".into());
                }
            }
            os.open_url(url, browser)?;
            ok(if url.is_empty() { format!("Opened a new tab{}.", browser.map(|b| format!(" in {b}")).unwrap_or_default()) } else { "Opened it.".into() })
        }
        "open_app" | "switch_app" => {
            let name = s(args, "name");
            if kind == "switch_app"
                && let Some(w) = pick_window(name, &os.windows())
            {
                os.window_op(w.id, "focus")?;
                return ok(format!("Switched to {}.", pretty(&w.title, name)));
            }
            if let Some(exe) = builtin_app(name).filter(|_| cfg!(windows)) {
                os.open_path(Path::new(exe))?;
                return ok(format!("{name} is open."));
            }
            let apps = os.apps();
            let (label, path) = pick_app(name, &apps).ok_or_else(|| format!("I couldn't find an app called “{name}”."))?;
            os.open_path(path)?;
            ok(format!("{label} is open."))
        }
        "window" => {
            let op = s(args, "op");
            if !["minimize", "maximize", "restore", "close"].contains(&op) {
                return Err("Unknown window action.".into());
            }
            let name = s(args, "name");
            let w = if name.is_empty() { os.foreground().filter(|w| !w.own) } else { pick_window(name, &os.windows()).cloned() };
            let w = w.ok_or_else(|| if name.is_empty() { "There's no other window in front.".to_string() } else { format!("No open window matches “{name}”.") })?;
            os.window_op(w.id, op)?;
            let undo = match op {
                "minimize" | "maximize" => Some(json!({"kind": "window_id", "args": {"id": w.id, "op": "restore"}})),
                "restore" => None,
                _ => None,
            };
            let past = match op {
                "minimize" => "Minimized",
                "maximize" => "Maximized",
                "restore" => "Restored",
                _ => "Closed",
            };
            Ok(PcResult { say: format!("{past} {}.", pretty(&w.title, name)), undo })
        }
        "window_id" => {
            let id = args["id"].as_i64().ok_or("Bad window.")? as isize;
            let op = s(args, "op");
            if !["restore", "minimize", "focus"].contains(&op) {
                return Err("Unknown window action.".into());
            }
            os.window_op(id, op)?;
            ok("Done.".into())
        }
        "show_desktop" => {
            os.keys(&["win".into(), "d".into()])?;
            Ok(PcResult { say: "Here's the desktop.".into(), undo: Some(json!({"kind": "show_desktop", "args": {}})) })
        }
        "volume" => {
            let op = s(args, "op");
            let level = s(args, "level").parse::<u32>().ok();
            for (k, n) in volume_plan(op, level)? {
                os.volume(k, n)?;
            }
            let undo = match op {
                "up" => Some(json!({"kind": "volume", "args": {"op": "down"}})),
                "down" => Some(json!({"kind": "volume", "args": {"op": "up"}})),
                "mute" => Some(json!({"kind": "volume", "args": {"op": "mute"}})),
                _ => None,
            };
            let say = match op {
                "set" => format!("Volume {}%.", level.unwrap_or(0).min(100)),
                "mute" => "Muted or unmuted.".into(),
                o => format!("Volume {o}."),
            };
            Ok(PcResult { say, undo })
        }
        "media" => {
            let op = s(args, "op");
            if !["play", "pause", "next", "previous"].contains(&op) {
                return Err("Unknown media key.".into());
            }
            os.media(op)?;
            ok(match op {
                "next" => "Next track.".into(),
                "previous" => "Previous track.".into(),
                _ => "Okay.".into(),
            })
        }
        "open_folder" => {
            let place = s(args, "place").to_lowercase();
            let dir = if PLACES.contains(&place.as_str()) {
                os.known_dir(&place).ok_or_else(|| format!("I couldn't find your {place} folder."))?
            } else {
                let mut roots: Vec<PathBuf> = PLACES.iter().filter_map(|p| os.known_dir(p)).collect();
                roots.extend(ctx.grants.iter().cloned());
                find_by_name(&roots, &place, true).ok_or_else(|| format!("I couldn't find a folder called “{place}” in your usual folders."))?
            };
            os.open_path(&dir)?;
            ok(format!("Opened {}.", dir.file_name().and_then(|x| x.to_str()).unwrap_or(&place)))
        }
        "open_file" => {
            let name = s(args, "name");
            let mut roots: Vec<PathBuf> = PLACES.iter().filter_map(|p| os.known_dir(p)).collect();
            roots.extend(ctx.grants.iter().cloned());
            let f = find_by_name(&roots, name, false).ok_or_else(|| format!("I couldn't find a file called “{name}” in your usual folders."))?;
            if !openable_document(&f) {
                return Err("That's a program or script, and Omnex only opens documents by voice.".into());
            }
            os.open_path(&f)?;
            ok(format!("Opened {}.", f.file_name().and_then(|x| x.to_str()).unwrap_or(name)))
        }
        "create_folder" => {
            let name = check_folder_name(s(args, "name"))?;
            let place = Some(s(args, "place")).filter(|p| !p.is_empty()).unwrap_or("desktop");
            if !PLACES.contains(&place) {
                return Err("Folders can be made on the desktop or in documents, downloads, pictures, music or videos.".into());
            }
            let base = os.known_dir(place).ok_or_else(|| format!("I couldn't find your {place} folder."))?;
            let dir = base.join(&name);
            if dir.exists() {
                return Err(format!("There's already a folder called “{name}” there."));
            }
            std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
            Ok(PcResult { say: format!("Created the folder {name}."), undo: Some(json!({"kind": "remove_folder", "args": {"path": dir.display().to_string()}})) })
        }
        "remove_folder" => {
            // Undo of create_folder: only an empty folder, so nothing inside can be lost.
            let p = PathBuf::from(s(args, "path"));
            if !p.is_absolute() || !p.is_dir() {
                return Err("That folder isn't there any more.".into());
            }
            std::fs::remove_dir(&p).map_err(|_| "The folder isn't empty any more, so Omnex left it.".to_string())?;
            ok("Removed the new folder.".into())
        }
        "press_keys" => {
            let keys = parse_keys(s(args, "keys"))?;
            if let Some(fg) = os.foreground()
                && fg.own
            {
                // Keys meant for Omnex itself go through the window, not the OS.
                return Err("Omnex is in front; say the command for Omnex instead.".into());
            }
            os.keys(&keys)?;
            ok(format!("Pressed {}.", keys.join("+").to_uppercase()))
        }
        "type_text" => {
            let text = s(args, "text");
            if text.is_empty() || text.chars().count() > 2000 {
                return Err("Say what to type (up to 2,000 characters).".into());
            }
            let fg = os.foreground();
            if let Some(why) = refuse_typing(text, fg.as_ref().map(|w| w.title.as_str()).unwrap_or("")) {
                return Err(why);
            }
            os.type_text(text)?;
            ok("Typed it.".into())
        }
        "windows_settings" => {
            let page = s(args, "page");
            if page != "home" && !crate::actions::SETTINGS_PAGES.contains(&page) {
                return Err("Unknown Settings page.".into());
            }
            os.open_url(&format!("ms-settings:{}", if page == "home" { "" } else { page }), None).map(|_| PcResult { say: "Opened Windows Settings.".into(), undo: None })
        }
        "screenshot" => {
            std::fs::create_dir_all(&ctx.screenshots).map_err(|e| e.to_string())?;
            let p = ctx.screenshots.join(format!("{}.png", chrono::Local::now().format("%Y%m%d-%H%M%S")));
            os.screenshot(&p)?;
            ok("Screenshot saved in the Omnex screenshots folder.".into())
        }
        "power" => {
            let op = s(args, "op");
            if !["lock", "sleep", "restart", "shutdown"].contains(&op) {
                return Err("Unknown power action.".into());
            }
            os.power(op)?;
            ok(match op {
                "lock" => "Locked.".into(),
                "sleep" => "Going to sleep.".into(),
                "restart" => "Restarting.".into(),
                _ => "Shutting down.".into(),
            })
        }
        _ => Err("Unknown computer action.".into()),
    }
}

fn pretty(title: &str, name: &str) -> String {
    if !name.is_empty() {
        return name.to_string();
    }
    let t = title.rsplit(" - ").next().unwrap_or(title).trim();
    if t.is_empty() { "the window".into() } else { t.chars().take(40).collect() }
}

/// Runs a computer action for voice control. The window passes `confirmed` only after the owner's confirm.
#[tauri::command]
pub async fn pc_action(app: AppHandle, kind: String, args: Value, confirmed: bool) -> AppResult<PcResult> {
    let db = app.state::<crate::storage::Db>();
    let grants = crate::actions::grants(&db).into_iter().map(PathBuf::from).collect();
    let screenshots = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("screenshots");
    let ctx = Ctx { grants, screenshots };
    // New tabs go through the Omnex browser extension when it's connected and no other browser was named.
    if kind == "open_url" && s(&args, "browser").is_empty() && crate::chrome::bridge::connected() {
        let url = s(&args, "url");
        let target = if url.is_empty() { "chrome://newtab/" } else { url };
        let web = url.is_empty() || reqwest::Url::parse(url).is_ok_and(|u| u.scheme() == "https" || u.scheme() == "http");
        if web && crate::chrome::bridge::call("tabs.open", json!({"url": target, "background": false, "taskId": "voice"}), 10).await.is_ok() {
            let _ = db.audit("voice.pc", "open_url (extension)");
            return Ok(PcResult { say: if url.is_empty() { "Opened a new tab.".into() } else { "Opened it.".into() }, undo: None });
        }
    }
    let os = real::RealOs { app: app.clone() };
    let kind2 = kind.clone();
    let out = tokio::task::spawn_blocking(move || run(&os, &ctx, &kind2, &args, confirmed)).await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let _ = db.audit("voice.pc", &format!("{kind} {}", if out.is_ok() { "ok" } else { "refused" }));
    out.map_err(AppError::Invalid)
}

mod real {
    use super::*;
    use tauri_plugin_opener::OpenerExt;

    pub struct RealOs {
        pub app: AppHandle,
    }

    fn browser_exe(name: &str) -> Option<PathBuf> {
        let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
        let rel: &[&str] = match name {
            "chrome" => &[r"Google\Chrome\Application\chrome.exe"],
            "edge" => &[r"Microsoft\Edge\Application\msedge.exe"],
            "firefox" => &[r"Mozilla Firefox\firefox.exe"],
            "brave" => &[r"BraveSoftware\Brave-Browser\Application\brave.exe"],
            _ => return None,
        };
        [env("ProgramFiles"), env("ProgramFiles(x86)"), env("LOCALAPPDATA")].into_iter().flatten().flat_map(|b| rel.iter().map(move |r| b.join(r))).find(|p| p.exists())
    }

    fn spawn(exe: &Path, args: &[String]) -> Result<(), String> {
        let mut c = std::process::Command::new(exe);
        c.args(args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        c.spawn().map(|_| ()).map_err(|e| e.to_string())
    }

    impl Os for RealOs {
        fn open_url(&self, url: &str, browser: Option<&str>) -> Result<(), String> {
            if url.starts_with("ms-settings:") {
                return self.app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string());
            }
            let named = browser.map(str::to_string).or_else(|| url.is_empty().then(|| if browser_exe("chrome").is_some() { "chrome".into() } else { "edge".into() }));
            match named {
                Some(b) if cfg!(windows) => {
                    let exe = browser_exe(&b).ok_or_else(|| format!("{b} isn't installed on this computer."))?;
                    let args: Vec<String> = match (b.as_str(), url.is_empty()) {
                        ("firefox", true) => vec!["-new-tab".into(), "about:newtab".into()],
                        ("firefox", false) => vec!["-new-tab".into(), url.into()],
                        ("edge", true) => vec!["edge://newtab/".into()],
                        ("brave", true) => vec!["brave://newtab/".into()],
                        (_, true) => vec!["chrome://newtab/".into()],
                        (_, false) => vec![url.into()],
                    };
                    spawn(&exe, &args)
                }
                Some(b) => {
                    let app = match b.as_str() {
                        "chrome" => "Google Chrome",
                        "edge" => "Microsoft Edge",
                        "firefox" => "Firefox",
                        _ => "Brave Browser",
                    };
                    let mut args = vec!["-a".to_string(), app.to_string()];
                    if !url.is_empty() {
                        args.push(url.into());
                    }
                    spawn(Path::new("/usr/bin/open"), &args)
                }
                None => self.app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string()),
            }
        }

        fn open_path(&self, path: &Path) -> Result<(), String> {
            self.app.opener().open_path(path.display().to_string(), None::<&str>).map_err(|e| e.to_string())
        }

        fn apps(&self) -> Vec<(String, PathBuf)> {
            crate::actions::start_menu_apps()
        }

        fn windows(&self) -> Vec<Win> {
            win::windows()
        }

        fn foreground(&self) -> Option<Win> {
            win::foreground()
        }

        fn window_op(&self, id: isize, op: &str) -> Result<(), String> {
            win::window_op(id, op)
        }

        fn keys(&self, combo: &[String]) -> Result<(), String> {
            win::keys(combo)
        }

        fn type_text(&self, text: &str) -> Result<(), String> {
            win::type_text(text)
        }

        fn volume(&self, op: &str, times: u32) -> Result<(), String> {
            win::volume(op, times)
        }

        fn media(&self, op: &str) -> Result<(), String> {
            win::media(op)
        }

        fn power(&self, op: &str) -> Result<(), String> {
            win::power(op)
        }

        fn screenshot(&self, to: &Path) -> Result<(), String> {
            let m = xcap::Monitor::all().map_err(|e| e.to_string())?.into_iter().find(|m| m.is_primary().unwrap_or(false)).ok_or("No screen found.")?;
            m.capture_image().map_err(|e| e.to_string())?.save(to).map_err(|e| e.to_string())
        }

        fn known_dir(&self, place: &str) -> Option<PathBuf> {
            let home = PathBuf::from(std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?);
            let name = match place {
                "desktop" => "Desktop",
                "documents" => "Documents",
                "downloads" => "Downloads",
                "pictures" => "Pictures",
                "music" => "Music",
                "videos" => if cfg!(windows) { "Videos" } else { "Movies" },
                _ => return None,
            };
            // OneDrive moves Desktop, Documents and Pictures on many PCs.
            [home.join(name), home.join("OneDrive").join(name)].into_iter().find(|p| p.is_dir())
        }
    }

    #[cfg(windows)]
    mod win {
        use super::super::Win;
        use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM};
        use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
        use windows_sys::Win32::UI::WindowsAndMessaging::*;

        fn exe_of(hwnd: HWND) -> (String, u32) {
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            let mut name = String::new();
            unsafe {
                let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if !h.is_null() {
                    let mut buf = [0u16; 520];
                    let mut len = buf.len() as u32;
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0 {
                        let path = String::from_utf16_lossy(&buf[..len as usize]);
                        name = std::path::Path::new(&path).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
                    }
                    CloseHandle(h);
                }
            }
            (name, pid)
        }

        fn title_of(hwnd: HWND) -> String {
            unsafe {
                let n = GetWindowTextLengthW(hwnd);
                if n <= 0 {
                    return String::new();
                }
                let mut buf = vec![0u16; n as usize + 1];
                let got = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
                String::from_utf16_lossy(&buf[..got.max(0) as usize])
            }
        }

        fn to_win(hwnd: HWND) -> Win {
            let (exe, pid) = exe_of(hwnd);
            Win { id: hwnd as isize, title: title_of(hwnd), exe, own: pid == std::process::id() }
        }

        unsafe extern "system" fn collect(hwnd: HWND, lp: LPARAM) -> i32 {
            let list = unsafe { &mut *(lp as *mut Vec<HWND>) };
            let visible = unsafe { IsWindowVisible(hwnd) } != 0;
            let owned = !unsafe { GetWindow(hwnd, GW_OWNER) }.is_null();
            if visible && !owned && unsafe { GetWindowTextLengthW(hwnd) } > 0 {
                list.push(hwnd);
            }
            1
        }

        pub fn windows() -> Vec<Win> {
            let mut list: Vec<HWND> = Vec::new();
            unsafe { EnumWindows(Some(collect), &mut list as *mut Vec<HWND> as LPARAM) };
            list.into_iter().map(to_win).filter(|w| !w.title.is_empty() && w.title != "Program Manager").collect()
        }

        pub fn foreground() -> Option<Win> {
            let h = unsafe { GetForegroundWindow() };
            (!h.is_null()).then(|| to_win(h))
        }

        pub fn window_op(id: isize, op: &str) -> Result<(), String> {
            let h = id as HWND;
            if unsafe { IsWindow(h) } == 0 {
                return Err("That window is gone.".into());
            }
            unsafe {
                match op {
                    "minimize" => {
                        ShowWindow(h, SW_MINIMIZE);
                    }
                    "maximize" => {
                        ShowWindow(h, SW_MAXIMIZE);
                    }
                    "restore" => {
                        ShowWindow(h, SW_RESTORE);
                    }
                    "close" => {
                        // Asks the program to close, like clicking X: it can still ask to save.
                        PostMessageW(h, WM_CLOSE, 0, 0);
                    }
                    "focus" => {
                        if IsIconic(h) != 0 {
                            ShowWindow(h, SW_RESTORE);
                        }
                        // Windows only lets the app with the last input bring a window forward; a tap of Alt counts.
                        send(&[key(VK_MENU, false), key(VK_MENU, true)]);
                        SetForegroundWindow(h);
                    }
                    _ => return Err("Unknown window action.".into()),
                }
            }
            Ok(())
        }

        fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
            INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
        }

        fn unicode(c: u16, up: bool) -> INPUT {
            INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: 0, wScan: c, dwFlags: KEYEVENTF_UNICODE | if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
        }

        fn send(inputs: &[INPUT]) -> bool {
            let n = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
            n as usize == inputs.len()
        }

        fn vk(name: &str) -> Option<VIRTUAL_KEY> {
            Some(match name {
                "ctrl" => VK_CONTROL,
                "shift" => VK_SHIFT,
                "alt" => VK_MENU,
                "win" => VK_LWIN,
                "enter" => VK_RETURN,
                "escape" => VK_ESCAPE,
                "tab" => VK_TAB,
                "space" => VK_SPACE,
                "backspace" => VK_BACK,
                "delete" => VK_DELETE,
                "insert" => VK_INSERT,
                "home" => VK_HOME,
                "end" => VK_END,
                "pageup" => VK_PRIOR,
                "pagedown" => VK_NEXT,
                "up" => VK_UP,
                "down" => VK_DOWN,
                "left" => VK_LEFT,
                "right" => VK_RIGHT,
                k if k.len() == 1 => k.to_ascii_uppercase().as_bytes()[0] as VIRTUAL_KEY,
                k => {
                    let n: u16 = k.strip_prefix('f')?.parse().ok()?;
                    VK_F1 + n - 1
                }
            })
        }

        pub fn keys(combo: &[String]) -> Result<(), String> {
            let codes: Vec<VIRTUAL_KEY> = combo.iter().map(|k| vk(k).ok_or_else(|| format!("Unknown key {k}."))).collect::<Result<_, _>>()?;
            let mut inputs: Vec<INPUT> = codes.iter().map(|c| key(*c, false)).collect();
            inputs.extend(codes.iter().rev().map(|c| key(*c, true)));
            if send(&inputs) { Ok(()) } else { Err("Windows didn't accept the keys (another program may be blocking them).".into()) }
        }

        pub fn type_text(text: &str) -> Result<(), String> {
            let mut inputs = Vec::new();
            for c in text.encode_utf16() {
                if c == b'\n' as u16 {
                    inputs.push(key(VK_RETURN, false));
                    inputs.push(key(VK_RETURN, true));
                } else {
                    inputs.push(unicode(c, false));
                    inputs.push(unicode(c, true));
                }
            }
            if send(&inputs) { Ok(()) } else { Err("Windows didn't accept the typing.".into()) }
        }

        pub fn volume(op: &str, times: u32) -> Result<(), String> {
            let k = match op {
                "up" => VK_VOLUME_UP,
                "down" => VK_VOLUME_DOWN,
                "mute" => VK_VOLUME_MUTE,
                _ => return Err("Unknown volume action.".into()),
            };
            let mut inputs = Vec::new();
            for _ in 0..times.min(60) {
                inputs.push(key(k, false));
                inputs.push(key(k, true));
            }
            if send(&inputs) { Ok(()) } else { Err("Windows didn't accept the volume keys.".into()) }
        }

        pub fn media(op: &str) -> Result<(), String> {
            let k = match op {
                "play" | "pause" => VK_MEDIA_PLAY_PAUSE,
                "next" => VK_MEDIA_NEXT_TRACK,
                "previous" => VK_MEDIA_PREV_TRACK,
                _ => return Err("Unknown media key.".into()),
            };
            if send(&[key(k, false), key(k, true)]) { Ok(()) } else { Err("Windows didn't accept the media key.".into()) }
        }

        pub fn power(op: &str) -> Result<(), String> {
            match op {
                "lock" => {
                    if unsafe { windows_sys::Win32::System::Shutdown::LockWorkStation() } != 0 { Ok(()) } else { Err("Windows didn't lock.".into()) }
                }
                "sleep" => {
                    if unsafe { windows_sys::Win32::System::Power::SetSuspendState(false, false, false) } { Ok(()) } else { Err("Windows didn't go to sleep (sleep may be turned off).".into()) }
                }
                "restart" | "shutdown" => {
                    let root = std::env::var_os("SystemRoot").map(std::path::PathBuf::from).unwrap_or_else(|| r"C:\Windows".into());
                    let flag = if op == "restart" { "/r" } else { "/s" };
                    super::spawn(&root.join(r"System32\shutdown.exe"), &[flag.into(), "/t".into(), "0".into()])
                }
                _ => Err("Unknown power action.".into()),
            }
        }
    }

    #[cfg(not(windows))]
    mod win {
        use super::super::Win;
        const NOT_YET: &str = "That works on Windows; it isn't on the Mac yet.";
        pub fn windows() -> Vec<Win> {
            Vec::new()
        }
        pub fn foreground() -> Option<Win> {
            None
        }
        pub fn window_op(_: isize, _: &str) -> Result<(), String> {
            Err(NOT_YET.into())
        }
        pub fn keys(_: &[String]) -> Result<(), String> {
            Err(NOT_YET.into())
        }
        pub fn type_text(_: &str) -> Result<(), String> {
            Err(NOT_YET.into())
        }
        pub fn volume(op: &str, times: u32) -> Result<(), String> {
            let script = match op {
                "up" => format!("set volume output volume ((output volume of (get volume settings)) + {})", times * 2),
                "down" => format!("set volume output volume ((output volume of (get volume settings)) - {})", times * 2),
                "mute" => "set volume output muted (not (output muted of (get volume settings)))".to_string(),
                _ => return Err("Unknown volume action.".into()),
            };
            super::spawn(std::path::Path::new("/usr/bin/osascript"), &["-e".into(), script])
        }
        pub fn media(_: &str) -> Result<(), String> {
            Err(NOT_YET.into())
        }
        pub fn power(_: &str) -> Result<(), String> {
            Err(NOT_YET.into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Fake {
        calls: Mutex<Vec<String>>,
        wins: Vec<Win>,
        fg: Option<Win>,
        apps: Vec<(String, PathBuf)>,
        dirs: Vec<(String, PathBuf)>,
    }
    impl Fake {
        fn log(&self, s: String) -> Result<(), String> {
            self.calls.lock().unwrap().push(s);
            Ok(())
        }
        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }
    impl Os for Fake {
        fn open_url(&self, url: &str, browser: Option<&str>) -> Result<(), String> {
            self.log(format!("url {url} {}", browser.unwrap_or("default")))
        }
        fn open_path(&self, path: &Path) -> Result<(), String> {
            self.log(format!("open {}", path.display()))
        }
        fn apps(&self) -> Vec<(String, PathBuf)> {
            self.apps.clone()
        }
        fn windows(&self) -> Vec<Win> {
            self.wins.clone()
        }
        fn foreground(&self) -> Option<Win> {
            self.fg.clone()
        }
        fn window_op(&self, id: isize, op: &str) -> Result<(), String> {
            self.log(format!("win {id} {op}"))
        }
        fn keys(&self, combo: &[String]) -> Result<(), String> {
            self.log(format!("keys {}", combo.join("+")))
        }
        fn type_text(&self, text: &str) -> Result<(), String> {
            self.log(format!("type {text}"))
        }
        fn volume(&self, op: &str, times: u32) -> Result<(), String> {
            self.log(format!("vol {op} {times}"))
        }
        fn media(&self, op: &str) -> Result<(), String> {
            self.log(format!("media {op}"))
        }
        fn power(&self, op: &str) -> Result<(), String> {
            self.log(format!("power {op}"))
        }
        fn screenshot(&self, to: &Path) -> Result<(), String> {
            self.log(format!("shot {}", to.display()))
        }
        fn known_dir(&self, place: &str) -> Option<PathBuf> {
            self.dirs.iter().find(|(p, _)| p == place).map(|x| x.1.clone())
        }
    }

    fn win(id: isize, title: &str, exe: &str) -> Win {
        Win { id, title: title.into(), exe: exe.into(), own: false }
    }
    fn ctx() -> Ctx {
        Ctx { grants: vec![], screenshots: std::env::temp_dir().join("omnex-pc-test-shots") }
    }
    fn fake() -> Fake {
        Fake {
            wins: vec![win(1, "Inbox - Gmail - Google Chrome", "chrome"), win(2, "notes.txt - Notepad", "notepad"), win(3, "Godot Engine - My Game", "godot_v4.3-stable_win64"), Win { id: 9, title: "Omnex".into(), exe: "omnex".into(), own: true }],
            fg: Some(win(2, "notes.txt - Notepad", "notepad")),
            apps: vec![("Visual Studio Code".into(), "C:/x/vscode.lnk".into()), ("Google Chrome".into(), "C:/x/chrome.lnk".into()), ("Godot".into(), "C:/x/godot.lnk".into()), ("Uninstall Godot".into(), "C:/x/ug.lnk".into()), ("Spotify".into(), "C:/x/spotify.lnk".into())],
            ..Default::default()
        }
    }

    #[test]
    fn risky_actions_need_the_owners_confirm_and_nothing_happens_without_it() {
        let os = fake();
        for (kind, args) in [("window", json!({"op": "close", "name": "notepad"})), ("press_keys", json!({"keys": "ctrl+s"})), ("type_text", json!({"text": "hi"})), ("power", json!({"op": "shutdown"})), ("power", json!({"op": "lock"})), ("remove_folder", json!({"path": "C:/x"}))] {
            assert!(needs_confirm(kind, &args), "{kind}");
            assert!(run(&os, &ctx(), kind, &args, false).is_err(), "{kind} ran without a confirm");
        }
        assert!(os.calls().is_empty(), "no OS call was made: {:?}", os.calls());
        for (kind, args) in [("window", json!({"op": "minimize"})), ("open_app", json!({"name": "x"})), ("volume", json!({"op": "up"})), ("media", json!({"op": "next"})), ("screenshot", json!({})), ("open_url", json!({"url": "https://a.com"}))] {
            assert!(!needs_confirm(kind, &args), "{kind}");
        }
    }

    #[test]
    fn confirmed_actions_run_through_the_os_layer() {
        let os = fake();
        run(&os, &ctx(), "window", &json!({"op": "close", "name": "notepad"}), true).unwrap();
        run(&os, &ctx(), "power", &json!({"op": "restart"}), true).unwrap();
        assert_eq!(os.calls(), vec!["win 2 close", "power restart"]);
    }

    #[test]
    fn only_web_links_open_and_only_known_browsers() {
        let os = fake();
        assert!(run(&os, &ctx(), "open_url", &json!({"url": "https://youtube.com/"}), false).is_ok());
        assert!(run(&os, &ctx(), "open_url", &json!({"url": "", "browser": "chrome"}), false).is_ok());
        for bad in ["file:///C:/Windows/System32/cmd.exe", "javascript:alert(1)", "ms-settings:privacy", "not a url"] {
            assert!(run(&os, &ctx(), "open_url", &json!({"url": bad}), false).is_err(), "{bad}");
        }
        assert!(run(&os, &ctx(), "open_url", &json!({"url": "https://a.com", "browser": "evil.exe"}), false).is_err());
        assert_eq!(os.calls(), vec!["url https://youtube.com/ default", "url  chrome"]);
    }

    #[test]
    fn apps_match_spoken_names_and_skip_uninstallers() {
        let apps = fake().apps;
        assert_eq!(pick_app("VS Code", &apps).unwrap().0, "Visual Studio Code");
        assert_eq!(pick_app("chrome", &apps).unwrap().0, "Google Chrome");
        assert_eq!(pick_app("godot", &apps).unwrap().0, "Godot");
        assert_eq!(pick_app("spot", &apps).unwrap().0, "Spotify");
        assert!(pick_app("blender", &apps).is_none());
        assert_eq!(builtin_app("File Explorer"), Some("explorer.exe"));
        assert_eq!(builtin_app("task manager"), Some("taskmgr.exe"));
    }

    #[test]
    fn windows_match_by_program_or_title_but_never_omnex_itself() {
        let wins = fake().wins;
        assert_eq!(pick_window("chrome", &wins).unwrap().id, 1);
        assert_eq!(pick_window("notepad", &wins).unwrap().id, 2);
        assert_eq!(pick_window("godot", &wins).unwrap().id, 3);
        assert!(pick_window("omnex", &wins).is_some_and(|w| w.own), "only when named");
        assert!(pick_window("photoshop", &wins).is_none());
        let os = fake();
        let r = run(&os, &ctx(), "window", &json!({"op": "minimize", "name": "chrome"}), false).unwrap();
        assert_eq!(r.undo, Some(json!({"kind": "window_id", "args": {"id": 1, "op": "restore"}})), "minimize can be undone");
        run(&os, &ctx(), "switch_app", &json!({"name": "godot"}), false).unwrap();
        assert_eq!(os.calls(), vec!["win 1 minimize", "win 3 focus"]);
    }

    #[test]
    fn keys_parse_and_command_runners_are_refused() {
        assert_eq!(parse_keys("ctrl+s").unwrap(), vec!["ctrl", "s"]);
        assert_eq!(parse_keys("ctrl+shift+escape").unwrap().len(), 3);
        assert!(parse_keys("f5").is_ok());
        assert!(parse_keys("win+left").is_ok());
        for bad in ["", "win+r", "win+x", "ctrl+banana", "a+b+c+d+e", "f13"] {
            assert!(parse_keys(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn keys_aren_t_sent_while_omnex_is_in_front() {
        let mut os = fake();
        os.fg = Some(Win { id: 9, title: "Omnex".into(), exe: "omnex".into(), own: true });
        assert!(run(&os, &ctx(), "press_keys", &json!({"keys": "ctrl+s"}), true).is_err());
        assert!(os.calls().is_empty());
    }

    #[test]
    fn typing_refuses_secrets_and_sign_in_windows() {
        assert!(refuse_typing("see you at five", "notes.txt - Notepad").is_none());
        assert!(refuse_typing("password: hunter2", "notes.txt - Notepad").is_some());
        assert!(refuse_typing("4111 1111 1111 1111", "Notepad").is_some());
        assert!(refuse_typing("hello", "Sign in - Google Accounts").is_some());
        assert!(refuse_typing("hello", "Checkout | Shop").is_some());
        let os = fake();
        assert!(run(&os, &ctx(), "type_text", &json!({"text": "my password is x"}), true).is_err());
        run(&os, &ctx(), "type_text", &json!({"text": "Hello there"}), true).unwrap();
        assert_eq!(os.calls(), vec!["type Hello there"]);
    }

    #[test]
    fn volume_sets_with_media_keys_and_up_down_can_be_undone() {
        assert_eq!(volume_plan("set", Some(40)).unwrap(), vec![("down", 50), ("up", 20)]);
        assert_eq!(volume_plan("set", Some(150)).unwrap(), vec![("down", 50), ("up", 50)]);
        assert!(volume_plan("set", None).is_err());
        assert!(volume_plan("louder", None).is_err());
        assert_eq!(volume_plan("up", None).unwrap(), vec![("up", 5)]);
        assert_eq!(volume_plan("up", Some(20)).unwrap(), vec![("up", 10)]);
        assert_eq!(volume_plan("down", Some(5)).unwrap(), vec![("down", 3)]);
        let os = fake();
        let r = run(&os, &ctx(), "volume", &json!({"op": "up"}), false).unwrap();
        assert_eq!(r.undo, Some(json!({"kind": "volume", "args": {"op": "down"}})));
        run(&os, &ctx(), "volume", &json!({"op": "set", "level": "30"}), false).unwrap();
        assert_eq!(os.calls(), vec!["vol up 5", "vol down 50", "vol up 15"]);
    }

    #[test]
    fn folders_are_created_with_safe_names_and_undone_only_while_empty() {
        let base = std::env::temp_dir().join(format!("omnex-pc-test-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let mut os = fake();
        os.dirs = vec![("desktop".into(), base.clone())];
        for bad in ["", "a/b", "..", "CON", "com1", "x:y", "a?"] {
            assert!(check_folder_name(bad).is_err(), "{bad:?}");
        }
        let r = run(&os, &ctx(), "create_folder", &json!({"name": "Ideas"}), false).unwrap();
        assert!(base.join("Ideas").is_dir());
        let undo = r.undo.unwrap();
        assert_eq!(undo["kind"], "remove_folder");
        std::fs::write(base.join("Ideas").join("keep.txt"), "x").unwrap();
        assert!(run(&os, &ctx(), "remove_folder", &undo["args"], true).is_err(), "never removes a folder with files");
        std::fs::remove_file(base.join("Ideas").join("keep.txt")).unwrap();
        assert!(run(&os, &ctx(), "remove_folder", &undo["args"], true).is_ok());
        assert!(!base.join("Ideas").exists());
        assert!(run(&os, &ctx(), "create_folder", &json!({"name": "X", "place": "system32"}), false).is_err());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn documents_open_by_name_but_programs_and_scripts_never() {
        let base = std::env::temp_dir().join(format!("omnex-pc-docs-{}", std::process::id()));
        std::fs::create_dir_all(base.join("Game Assets")).unwrap();
        std::fs::write(base.join("Budget 2026.xlsx"), "x").unwrap();
        std::fs::write(base.join("setup.exe"), "x").unwrap();
        let mut os = fake();
        os.dirs = vec![("documents".into(), base.clone())];
        run(&os, &ctx(), "open_file", &json!({"name": "budget 2026"}), false).unwrap();
        run(&os, &ctx(), "open_folder", &json!({"place": "game assets"}), false).unwrap();
        assert!(run(&os, &ctx(), "open_file", &json!({"name": "setup"}), false).is_err());
        let calls = os.calls();
        assert!(calls[0].ends_with("Budget 2026.xlsx") && calls[1].ends_with("Game Assets"), "{calls:?}");
        assert!(!openable_document(Path::new("x.ps1")) && !openable_document(Path::new("y.LNK")) && openable_document(Path::new("z.pdf")));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn settings_pages_come_from_the_fixed_list() {
        let os = fake();
        run(&os, &ctx(), "windows_settings", &json!({"page": "sound"}), false).unwrap();
        assert!(run(&os, &ctx(), "windows_settings", &json!({"page": "../../evil"}), false).is_err());
        assert_eq!(os.calls(), vec!["url ms-settings:sound default"]);
    }

    #[test]
    fn unknown_kinds_and_options_are_refused() {
        let os = fake();
        assert!(run(&os, &ctx(), "format_disk", &json!({}), true).is_err());
        assert!(run(&os, &ctx(), "power", &json!({"op": "hibernate_forever"}), true).is_err());
        assert!(run(&os, &ctx(), "media", &json!({"op": "explode"}), false).is_err());
        assert!(os.calls().is_empty());
    }
}
