//! 5.12: app start safety. CORE-04: a setup error (database newer than the app, locked or corrupt
//! database, failed migration) shows a message instead of the process vanishing. CORE-05: one copy
//! of Omnex per data folder.

use std::path::PathBuf;
use std::sync::OnceLock;

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Remembers the data folder as soon as it is known, so the failure message can offer to open it.
pub fn remember_data_dir(dir: &std::path::Path) {
    let _ = DATA_DIR.set(dir.to_path_buf());
}

/// Whether the single-instance guard applies. A version-switcher test copy runs on its own data
/// folder (OMNEX_DATA_DIR), so it may run beside the main copy.
pub fn single_instance_wanted() -> bool {
    std::env::var_os(crate::versions::DATA_ENV).is_none()
}

/// The text shown when Omnex cannot start.
pub fn failure_text(err: &str, dir: Option<&std::path::Path>) -> String {
    let mut s = format!("Omnex could not start.\n\n{err}\n");
    if let Some(d) = dir {
        s.push_str(&format!(
            "\nYour data folder is {}. Daily backups are in its \"backups\" folder.\n",
            d.display()
        ));
    }
    s
}

/// Shows a native message box with the setup error and offers to open the data folder. Runs before
/// any Tauri event loop exists, so it uses rfd's synchronous dialog directly.
pub fn show_failure(err: &str) {
    let dir = DATA_DIR.get().cloned();
    eprintln!("Omnex could not start: {err}");
    let text = failure_text(err, dir.as_deref());
    let buttons = if dir.is_some() {
        rfd::MessageButtons::OkCancelCustom("Open data folder".into(), "Close".into())
    } else {
        rfd::MessageButtons::Ok
    };
    let picked = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title("Omnex could not start")
        .set_description(text)
        .set_buttons(buttons)
        .show();
    if let (Some(d), rfd::MessageDialogResult::Custom(label)) = (dir, picked)
        && label == "Open data folder"
    {
        open_folder(&d);
    }
}

fn open_folder(dir: &std::path::Path) {
    #[cfg(windows)]
    let cmd = "explorer";
    #[cfg(target_os = "macos")]
    let cmd = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let cmd = "xdg-open";
    let _ = std::process::Command::new(cmd).arg(dir).spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failure_text_names_the_error_and_the_backups() {
        let t = failure_text("Database schema v20 is newer than this app. Update Omnex.", Some(std::path::Path::new("C:/data")));
        assert!(t.contains("newer than this app"));
        assert!(t.contains("C:/data") && t.contains("backups"));
        assert!(!failure_text("x", None).contains("backups"));
    }

    /// CORE-01: the release profile must unwind, or docread's catch_unwind cannot stop a bad PDF.
    #[test]
    fn release_profile_unwinds() {
        let toml = include_str!("../Cargo.toml");
        let release = toml.split("[profile.release]").nth(1).expect("release profile");
        let release = release.split("\n[").next().unwrap_or(release);
        assert!(!release.contains("panic = \"abort\""), "panic = \"abort\" breaks catch_unwind");
    }

    /// CORE-02: the frontend's openUrl() needs the opener permission with an https scope.
    #[test]
    fn capability_allows_opening_https_links() {
        let cap: serde_json::Value = serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        let perms = cap["permissions"].as_array().unwrap();
        let opener = perms.iter().find(|p| p["identifier"] == "opener:allow-open-url").expect("opener permission");
        assert!(opener["allow"].as_array().unwrap().iter().any(|a| a["url"] == "https://*"));
    }

    /// CORE-05: the single-instance plugin is registered (skipped only for test copies).
    #[test]
    fn single_instance_plugin_is_registered() {
        let lib = include_str!("lib.rs");
        assert!(lib.contains("tauri_plugin_single_instance::init"));
    }
}
