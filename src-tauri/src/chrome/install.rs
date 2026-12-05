//! 5.11: installing the Omnex extension without a store (owner's choice). Omnex copies the extension
//! folder into its data folder, registers the native messaging host with every Chromium browser it knows,
//! and opens the browser's extensions page; the owner turns on Developer mode and picks Load unpacked.
//! Each Omnex update refreshes the folder; the extension reloads itself when its version differs.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use tauri::Manager;

use super::{invalid, EXT_ID, HOST_NAME};
use crate::error::AppResult;

/// (name, Windows registry key under HKCU, macOS folder under ~/Library/Application Support, Linux folder under ~/.config)
const BROWSERS: &[(&str, &str, &str, &str)] = &[
    ("Chrome", r"Software\Google\Chrome\NativeMessagingHosts", "Google/Chrome", "google-chrome"),
    ("Edge", r"Software\Microsoft\Edge\NativeMessagingHosts", "Microsoft Edge", "microsoft-edge"),
    ("Brave", r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts", "BraveSoftware/Brave-Browser", "BraveSoftware/Brave-Browser"),
    ("Vivaldi", r"Software\Vivaldi\NativeMessagingHosts", "Vivaldi", "vivaldi"),
    ("Opera", r"Software\Opera Software\NativeMessagingHosts", "com.operasoftware.Opera", "opera"),
    ("Arc", r"Software\TheBrowserCompany\Arc\NativeMessagingHosts", "Arc/User Data", "arc"),
    ("Chromium", r"Software\Chromium\NativeMessagingHosts", "Chromium", "chromium"),
];

/// The extension Omnex ships: next to the app when installed, the repo's extension/ folder in development.
fn source_dir() -> Option<PathBuf> {
    if let Some(app) = super::app()
        && let Ok(r) = app.path().resource_dir()
    {
        for p in [r.join("extension"), r.join("_up_").join("extension")] {
            if p.join("manifest.json").exists() {
                return Some(p);
            }
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("extension");
    dev.join("manifest.json").exists().then_some(dev)
}

/// Where the owner loads the extension from.
pub fn ext_dir() -> AppResult<PathBuf> {
    Ok(super::dir()?.join("extension"))
}

fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let name = e.file_name();
        let n = name.to_string_lossy();
        if n == "test" || n == "node_modules" || n.starts_with('.') {
            continue;
        }
        let ft = e.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            copy_tree(&e.path(), &to.join(&name))?;
        } else {
            std::fs::copy(e.path(), to.join(&name))?;
        }
    }
    Ok(())
}

fn manifest_version(dir: &Path) -> Option<String> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("manifest.json")).ok()?).ok()?;
    v.get("version").and_then(|x| x.as_str()).map(str::to_string)
}

/// Copies the extension when the shipped version differs from the installed one.
fn refresh() -> AppResult<PathBuf> {
    let src = source_dir().ok_or_else(|| invalid("This copy of Omnex doesn't include the extension."))?;
    let dst = ext_dir()?;
    if manifest_version(&src) != manifest_version(&dst) || !dst.join("manifest.json").exists() {
        let tmp = dst.with_extension("new");
        let _ = std::fs::remove_dir_all(&tmp);
        copy_tree(&src, &tmp).map_err(|e| invalid(format!("Couldn't copy the extension: {e}")))?;
        let _ = std::fs::remove_dir_all(&dst);
        std::fs::rename(&tmp, &dst).map_err(|e| invalid(format!("Couldn't place the extension: {e}")))?;
    }
    Ok(dst)
}

/// At start: refresh the folder and the host registration if the owner installed the extension before.
pub fn refresh_quietly() {
    // A test copy (OMNEX_DATA_DIR) must never take the browser's helper away from the installed Omnex.
    if crate::cloud::is_test_copy() {
        return;
    }
    std::thread::spawn(|| {
        if ext_dir().map(|d| d.join("manifest.json").exists()).unwrap_or(false) {
            let _ = refresh();
            let _ = register_hosts();
        }
    });
}

/// The native messaging host manifest (pure, for tests).
pub fn host_manifest(exe: &Path) -> Value {
    json!({
        "name": HOST_NAME,
        "description": "Omnex: lets the Omnex extension talk to the Omnex app on this computer.",
        "path": exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{EXT_ID}/")],
    })
}

/// Registers `omnex.exe --chrome-host` with every browser. Browsers start the host with the extension's
/// origin as the first argument, which is how Omnex knows to run as the relay.
pub fn register_hosts() -> AppResult<Vec<String>> {
    let exe = std::env::current_exe().map_err(|e| invalid(e.to_string()))?;
    let manifest = host_manifest(&exe).to_string();
    let mut done = vec![];
    if cfg!(windows) {
        let file = super::dir()?.join(format!("{HOST_NAME}.json"));
        std::fs::write(&file, &manifest).map_err(|e| invalid(e.to_string()))?;
        for (name, key, _, _) in BROWSERS {
            let mut cmd = std::process::Command::new("reg");
            cmd.args(["add", &format!(r"HKCU\{key}\{HOST_NAME}"), "/ve", "/t", "REG_SZ", "/d", &file.to_string_lossy(), "/f"]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            if cmd.output().map(|o| o.status.success()).unwrap_or(false) {
                done.push(name.to_string());
            }
        }
    } else {
        let home = std::env::var_os("HOME").map(PathBuf::from).ok_or_else(|| invalid("No home folder."))?;
        for (name, _, mac, linux) in BROWSERS {
            let base = if cfg!(target_os = "macos") { home.join("Library/Application Support").join(mac) } else { home.join(".config").join(linux) };
            // Only browsers that are installed (their profile folder exists).
            if !base.exists() {
                continue;
            }
            let d = base.join("NativeMessagingHosts");
            if std::fs::create_dir_all(&d).is_ok() && std::fs::write(d.join(format!("{HOST_NAME}.json")), &manifest).is_ok() {
                done.push(name.to_string());
            }
        }
    }
    Ok(done)
}

fn find_browser(which: Option<&str>) -> Option<(String, PathBuf)> {
    if cfg!(windows) {
        let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
        let mut list: Vec<(&str, PathBuf)> = vec![];
        for base in [env("ProgramFiles"), env("ProgramFiles(x86)"), env("LOCALAPPDATA")].into_iter().flatten() {
            list.push(("Chrome", base.join(r"Google\Chrome\Application\chrome.exe")));
            list.push(("Edge", base.join(r"Microsoft\Edge\Application\msedge.exe")));
            list.push(("Brave", base.join(r"BraveSoftware\Brave-Browser\Application\brave.exe")));
            list.push(("Vivaldi", base.join(r"Vivaldi\Application\vivaldi.exe")));
        }
        return list.into_iter().filter(|(n, _)| which.is_none_or(|w| w.eq_ignore_ascii_case(n))).find(|(_, p)| p.exists()).map(|(n, p)| (n.to_string(), p));
    }
    None
}

/// Opens the owner's browser (used when a scheduled task needs it). Never closes or changes anything.
pub fn launch_browser() {
    if cfg!(target_os = "macos") {
        let _ = std::process::Command::new("open").args(["-a", "Google Chrome"]).spawn();
    } else if let Some((_, p)) = find_browser(None) {
        let _ = std::process::Command::new(p).spawn();
    }
}

/// Install button: copy the extension, register the host, open the browser's extensions page.
/// The extensions page of a browser (pure, for tests). Browsers only open it when it's typed or pasted
/// into the address bar; started from another program they show a blank tab instead (5.11.0 bug).
pub fn extensions_page(browser: &str) -> &'static str {
    match browser.to_lowercase().as_str() {
        "edge" => "edge://extensions",
        "brave" => "brave://extensions",
        "vivaldi" => "vivaldi://extensions",
        "opera" => "opera://extensions",
        _ => "chrome://extensions",
    }
}

/// Install button: copy the extension, register the native host, and show the folder in Explorer (or
/// Finder) so it can be dragged onto the extensions page. The window then walks through the one manual
/// step the browser requires (Developer mode → Load unpacked).
pub fn install(browser: Option<&str>) -> AppResult<Value> {
    let dir = refresh()?;
    let registered = register_hosts()?;
    let name = find_browser(browser).map(|(n, _)| n).unwrap_or_else(|| browser.unwrap_or("Chrome").to_string());
    if cfg!(windows) {
        let _ = std::process::Command::new("explorer").arg(format!("/select,{}", dir.display())).spawn();
    } else if cfg!(target_os = "macos") {
        let _ = std::process::Command::new("open").arg("-R").arg(&dir).spawn();
    }
    Ok(json!({ "folder": dir, "registered": registered, "browser": name, "page": extensions_page(&name) }))
}

/// Opens the browser itself (a normal window), for the guided steps.
pub fn open_browser(browser: Option<&str>) -> AppResult<Value> {
    if let Some((name, exe)) = find_browser(browser) {
        std::process::Command::new(exe).spawn().map_err(|e| invalid(e.to_string()))?;
        return Ok(json!({ "opened": name }));
    }
    if cfg!(target_os = "macos") {
        let _ = std::process::Command::new("open").args(["-a", "Google Chrome"]).spawn();
        return Ok(json!({ "opened": "Chrome" }));
    }
    Err(invalid("Couldn't find Chrome or Edge on this computer."))
}

pub fn status() -> Value {
    let dir = ext_dir().ok();
    json!({
        "folder": dir,
        "installed": dir.as_ref().is_some_and(|d| d.join("manifest.json").exists()),
        "version": dir.as_ref().and_then(|d| manifest_version(d)),
        "shipped": source_dir().and_then(|d| manifest_version(&d)),
        "serverError": super::bridge::server_error(),
        "browsers": find_browser(None).map(|(n, _)| n),
        "extId": EXT_ID,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_host_manifest_allows_only_the_omnex_extension() {
        let m = host_manifest(Path::new(r"C:\Apps\Omnex\omnex.exe"));
        assert_eq!(m["name"], HOST_NAME);
        assert_eq!(m["type"], "stdio");
        assert_eq!(m["allowed_origins"], json!([format!("chrome-extension://{EXT_ID}/")]));
        assert!(m["path"].as_str().unwrap().ends_with("omnex.exe"));
    }

    #[test]
    fn each_browser_has_its_extensions_page() {
        assert_eq!(extensions_page("Chrome"), "chrome://extensions");
        assert_eq!(extensions_page("Edge"), "edge://extensions");
        assert_eq!(extensions_page("brave"), "brave://extensions");
        assert_eq!(extensions_page("Arc"), "chrome://extensions");
    }

    #[test]
    fn copying_skips_tests_and_dot_folders() {
        let t = std::env::temp_dir().join(format!("omx-ext-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(t.join("src/test")).unwrap();
        std::fs::create_dir_all(t.join("src/.git")).unwrap();
        std::fs::write(t.join("src/manifest.json"), "{\"version\":\"1.2.3\"}").unwrap();
        std::fs::write(t.join("src/test/x.mjs"), "x").unwrap();
        copy_tree(&t.join("src"), &t.join("dst")).unwrap();
        assert!(t.join("dst/manifest.json").exists());
        assert!(!t.join("dst/test").exists() && !t.join("dst/.git").exists());
        assert_eq!(manifest_version(&t.join("dst")).as_deref(), Some("1.2.3"));
        let _ = std::fs::remove_dir_all(&t);
    }
}
