//! "Update voice commands" (owner idea, 2026-12-24): Omnex makes voice commands for this computer.
//!
//! 1. Scan (plain code, free, `scan.rs`): Start menu and installed programs, project folders under the code
//!    folders, the home folder's own folders, the Installs page's tools, and Omnex projects and chats. Names
//!    and paths only: the scanner only lists folders and never opens a file (`ScanFs` has no way to read one).
//!    Sensitive folders (anything with "EverBetter" in it, plus the owner's own list) are skipped, and
//!    duplicate worktree copies (a `.git` *file*, or `RovePlay-fix` next to `RovePlay`) give no command.
//!    There is no count limit; the walk has a time budget ("Include more" gives a bigger one).
//! 2. Plain commands (`suggest.rs`): every new thing gets "open <name>" at once, no AI needed.
//! 3. Suggest (the local AI only, free, `job.rs`): every new thing goes to LM Studio, llama.cpp or Ollama on
//!    this computer in batches, in the background, with thinking off. Never a cloud model. Pausable,
//!    resumable after a restart, and stopping keeps what's done.
//! 4. Check (plain code): a suggestion may only open scanned targets (open, or open a folder in an editor
//!    app); anything else, or anything malformed, is dropped.
//! 5. The window shows a review list (kept if the window closes); nothing is active until the owner approves
//!    it. Approved commands are saved per computer in their own table (`store.rs`, never synced) and matched
//!    like built-ins (zero tokens).
//! 6. Opening a learned target runs here (`open.rs`) and only for targets in an approved command.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub mod commands;
pub mod custom;
pub mod job;
pub mod names;
pub mod open;
pub mod scan;
pub mod store;
pub mod suggest;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_store;
#[cfg(test)]
mod tests_suggest;
#[cfg(test)]
mod tests_custom;

#[cfg(test)]
pub use names::{is_excluded, spoken_name};
#[cfg(test)]
pub use open::{resolve_open, OpenPlan};
pub use scan::Budget;
#[cfg(test)]
pub use scan::{default_code_roots, scan, scan_full};
#[cfg(test)]
pub use suggest::{ai_batches, ai_order, editors, parse_suggestions, plain_commands, suggest_system, suggest_user};

/// The old home of learned commands (a setting); moved into `store` once, then cleared.
pub const LEARNED_KEY: &str = "device.voice.learned";
pub const SCAN_KEY: &str = "device.voice.scan";
pub const PROGRESS_EVENT: &str = "omnex://voice-scan-progress";
pub const FOUND_EVENT: &str = "omnex://voice-scan-found";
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
    /// How long and deep the project walk may go (default: no time limit, one level down).
    pub budget: Budget,
}
