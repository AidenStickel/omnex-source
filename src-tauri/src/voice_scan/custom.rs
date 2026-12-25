//! Commands the owner makes (and ones Omnex makes by itself): usage counts, what was said (so repeated and
//! failed requests can become commands), repeated chat requests, dry-run checks of targets, and keyboard
//! shortcuts that run a command. All of it stays on this computer.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use super::names::{is_excluded, openable_exe};
use super::store::{self, Heard};
use super::{RealFs, ScanFs, Target};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// Sent to the window when a command's keyboard shortcut is pressed: the phrase to run.
pub const HOTKEY_EVENT: &str = "omnex://voice-command-hotkey";

fn with<T>(app: &AppHandle, f: impl FnOnce(&mut rusqlite::Connection) -> AppResult<T>) -> AppResult<T> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        f(c)
    })
}

/// Counts one use of a learned or custom command (times used and last run, for the list).
#[tauri::command]
pub fn voice_learned_used(app: AppHandle, phrase: String) -> AppResult<bool> {
    with(&app, |c| store::mark_used(c, &phrase, crate::storage::now_ms()))
}

/// Keeps one thing said to voice control (what was heard, whether it worked, what it did).
#[tauri::command]
pub fn voice_history_add(app: AppHandle, heard: String, ok: bool, plan: Vec<String>) -> AppResult<()> {
    if heard.trim().is_empty() {
        return Ok(());
    }
    with(&app, |c| store::history_add(c, &Heard { at: crate::storage::now_ms(), heard, ok, plan }))
}

/// What was said in the last `days` days, oldest first.
#[tauri::command]
pub fn voice_history_recent(app: AppHandle, days: i64) -> AppResult<Vec<Heard>> {
    let since = crate::storage::now_ms() - days.clamp(1, store::HISTORY_DAYS) * 86_400_000;
    with(&app, |c| store::history_since(c, since))
}

/// The owner's own chat messages from the last `days` days (first 300 characters each), for spotting
/// requests made again and again. Skips temporary chats, EverBetter and the never-scan list, and with
/// `cloud` also projects kept offline.
pub fn chat_prompts(c: &rusqlite::Connection, since: i64, cloud: bool, exclude: &[String]) -> AppResult<Vec<String>> {
    let mut st = c.prepare(
        "SELECT m.content, c.title, p.name, p.offline_only FROM messages m JOIN conversations c ON c.id = m.conversation_id
         JOIN projects p ON p.id = c.project_id WHERE m.role = 'user' AND m.created_at >= ?1 AND c.temporary = 0 ORDER BY m.created_at",
    )?;
    let rows = st
        .query_map([since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)? != 0)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows
        .into_iter()
        .filter(|(text, title, project, offline)| !(cloud && *offline) && !is_excluded(title, exclude) && !is_excluded(project, exclude) && !is_excluded(text, exclude))
        .map(|(text, ..)| text.chars().take(300).collect())
        .collect())
}

#[tauri::command]
pub fn voice_chat_prompts(app: AppHandle, days: i64, cloud: bool) -> AppResult<Vec<String>> {
    let exclude: Vec<String> = {
        let db = app.state::<Db>();
        db.setting_get(super::SCAN_KEY).ok().flatten().and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok()).and_then(|v| serde_json::from_value(v["exclude"].clone()).ok()).unwrap_or_default()
    };
    let since = crate::storage::now_ms() - days.clamp(1, 365) * 86_400_000;
    app.state::<Db>().with_conn(|c| chat_prompts(c, since, cloud, &exclude))
}

/// Whether a remembered target is still on this computer (a dry run before a command is switched on).
pub fn target_ok(fs: &dyn ScanFs, t: &Target) -> bool {
    match t.kind.as_str() {
        "app" => t.exe.as_deref().map(|e| openable_exe(fs, e)).unwrap_or(false) || (t.shortcut && fs.is_file(Path::new(&t.path))),
        "project" | "folder" => fs.is_dir(Path::new(&t.path)),
        _ => true,
    }
}

/// The ids of these remembered targets that are gone (unknown ids count as gone).
#[tauri::command]
pub fn voice_targets_check(app: AppHandle, ids: Vec<String>) -> AppResult<Vec<String>> {
    let s = with(&app, |c| store::load(c))?;
    Ok(ids.into_iter().filter(|id| s.targets.get(id).is_none_or(|t| !target_ok(&RealFs, t))).collect())
}

// ---------- keyboard shortcuts ----------

static HOTKEYS: Mutex<Vec<(Shortcut, String)>> = Mutex::new(Vec::new());

#[derive(Serialize)]
pub struct Problem {
    pub phrase: String,
    pub problem: String,
}

/// Registers system-wide shortcuts for commands: (keys like "ctrl+alt+g", phrase). Replaces the last set.
/// A shortcut another app or Omnex already uses is skipped and reported.
#[tauri::command]
pub fn voice_hotkeys_apply(app: AppHandle, list: Vec<(String, String)>) -> AppResult<Vec<Problem>> {
    let gs = app.global_shortcut();
    let mut cur = HOTKEYS.lock().unwrap_or_else(|e| e.into_inner());
    for (sc, _) in cur.drain(..) {
        let _ = gs.unregister(sc);
    }
    let mut problems = Vec::new();
    let mut seen = HashSet::new();
    for (keys, phrase) in list {
        let sc = match keys.parse::<Shortcut>() {
            Ok(sc) => sc,
            Err(e) => {
                problems.push(Problem { phrase, problem: format!("“{keys}” isn't a shortcut Omnex can use: {e}") });
                continue;
            }
        };
        if !seen.insert(sc.id()) || gs.is_registered(sc) {
            problems.push(Problem { phrase, problem: format!("{keys} is already used") });
            continue;
        }
        match gs.register(sc) {
            Ok(()) => cur.push((sc, phrase)),
            Err(e) => problems.push(Problem { phrase, problem: format!("{keys}: {e} (another app may use it)") }),
        }
    }
    Ok(problems)
}

/// A shortcut was pressed that isn't one of Omnex's own: run the command it belongs to. False = not ours.
pub fn on_shortcut(app: &AppHandle, shortcut: &Shortcut) -> bool {
    let phrase = HOTKEYS.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(sc, _)| sc.id() == shortcut.id()).map(|(_, p)| p.clone());
    match phrase {
        Some(p) => {
            let _ = app.emit(HOTKEY_EVENT, p);
            true
        }
        None => false,
    }
}

/// Checks a shortcut's spelling without registering it (for the editor).
#[tauri::command]
pub fn voice_hotkey_check(keys: String) -> AppResult<()> {
    keys.parse::<Shortcut>().map(|_| ()).map_err(|e| AppError::Invalid(format!("“{keys}” isn't a shortcut Omnex can use: {e}")))
}
