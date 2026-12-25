//! Opening a learned target: an app's program file, a folder, or a folder in an editor. Only targets in an
//! approved (switched-on) command, never an excluded path, only folders and program files that still exist,
//! and never through a shell.

use std::path::{Path, PathBuf};

use super::names::{is_excluded, openable_exe};
use super::store::LearnedStore;
use super::suggest::{can_open_in, editor_kind};
use super::ScanFs;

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

/// What opening a learned target does. `stored` holds the commands (only switched-on ones count) and the
/// targets; `store::open_view` loads just the rows that mention `target`.
pub fn resolve_open(fs: &dyn ScanFs, stored: &LearnedStore, target: &str, editor: Option<&str>, exclude: &[String]) -> Result<OpenPlan, String> {
    let editor = editor.filter(|e| !e.is_empty());
    let s = |v: Option<&serde_json::Value>| v.and_then(|x| x.as_str()).unwrap_or("").to_string();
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
