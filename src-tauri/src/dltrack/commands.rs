//! What the Downloads bar and page call. Retry runs from the page: it calls the job's own command again
//! (`job.retry`), so each source keeps its checks.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, State as TauriState};

use super::hub::{self, Snapshot};
use super::model::{Settings, State};
use super::{Spec, enqueue, finish, store, wait_turn};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

fn invalid(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

/// Everything now, history included.
#[tauri::command]
pub fn downloads_list() -> Snapshot {
    hub::with(|h| {
        let (dirty, history_dirty) = (h.dirty, h.history_dirty);
        let s = h.snapshot(true);
        (h.dirty, h.history_dirty) = (dirty, history_dirty);
        s
    })
}

/// pause, resume, cancel, or move in the queue: top, up, down.
#[tauri::command]
pub fn downloads_control(id: String, action: String) -> AppResult<()> {
    hub::with(|h| match action.as_str() {
        "pause" => h.pause(&id),
        "resume" => h.resume(&id),
        "cancel" => h.cancel(&id),
        "top" | "up" | "down" => {
            h.reorder(&id, &action);
            Ok(())
        }
        _ => Err("Unknown action.".into()),
    })
    .map_err(invalid)
}

/// Pause all (true) or Resume all (false). Returns how many changed.
#[tauri::command]
pub fn downloads_pause_all(pause: bool) -> usize {
    hub::with(|h| h.pause_all(pause))
}

#[tauri::command]
pub fn downloads_settings_set(db: TauriState<'_, Db>, settings: Settings) -> AppResult<Settings> {
    let s = settings.clean();
    store::save_settings(&db, &s)?;
    hub::with(|h| {
        h.settings = s.clone();
        h.dirty = true;
    });
    Ok(s)
}

/// Removes one finished entry ("id"), or clears "finished", "failed" (failed, cancelled and stopped) or "all".
#[tauri::command]
pub fn downloads_clear(id: Option<String>, which: Option<String>) -> usize {
    let n = hub::with(|h| {
        let before = h.history.len();
        match (id.as_deref(), which.as_deref()) {
            (Some(id), _) => h.history.retain(|j| j.id != id),
            (None, Some("finished")) => h.history.retain(|j| j.state != State::Done),
            (None, Some("failed")) => h.history.retain(|j| j.state == State::Done),
            (None, Some("all")) => h.history.clear(),
            _ => {}
        }
        let n = before - h.history.len();
        h.history_dirty |= n > 0;
        h.dirty |= n > 0;
        n
    });
    if n > 0 {
        store::persist();
    }
    n
}

/// The folder to open for a recorded destination: the folder itself, or the folder a file is in.
pub fn folder_for(dest: &Path, is_dir: &dyn Fn(&Path) -> bool) -> Option<PathBuf> {
    if is_dir(dest) {
        return Some(dest.to_path_buf());
    }
    dest.parent().filter(|p| is_dir(p)).map(Path::to_path_buf)
}

/// Opens where a download went (only paths the tracker recorded).
#[tauri::command]
pub fn downloads_open_folder(app: AppHandle, id: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let dest = hub::with(|h| h.jobs.iter().chain(h.history.iter()).find(|j| j.id == id).and_then(|j| j.dest.clone()));
    let dest = dest.ok_or_else(|| invalid("Omnex doesn't know where this one went."))?;
    let dir = folder_for(Path::new(&dest), &|p| p.is_dir()).ok_or_else(|| invalid("That folder isn't there any more."))?;
    app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(|e| invalid(e.to_string()))
}

/// The kinds and sources the window may report (downloads the window runs itself: the Stable updater).
fn known(kind: &str, source: &str) -> Option<(&'static str, &'static str)> {
    let k = ["app", "model", "update", "library", "file"].into_iter().find(|k| *k == kind)?;
    let s = ["updater", "installs", "models", "library", "versions"].into_iter().find(|s| *s == source)?;
    Some((k, s))
}

/// A download the window runs itself: waits its turn, then returns its id.
#[tauri::command]
pub async fn downloads_begin(kind: String, source: String, key: String, name: String, total: Option<u64>) -> AppResult<String> {
    let (k, s) = known(&kind, &source).ok_or_else(|| invalid("Unknown download."))?;
    let id = enqueue(Spec::new(k, s, key, name).total(total.unwrap_or(0)).external().no_cancel());
    wait_turn(&id).await?;
    Ok(id)
}

#[tauri::command]
pub fn downloads_report(id: String, done: u64, total: Option<u64>) {
    hub::with(|h| h.absolute(&id, done, total));
}

#[tauri::command]
pub fn downloads_end(id: String, ok: bool, error: Option<String>) {
    finish(&id, if ok { State::Done } else { State::Failed }, if ok { None } else { error.map(|e| e.chars().take(400).collect()) });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_folder_uses_the_folder_or_the_files_folder() {
        let dirs = |p: &Path| p == Path::new("/d/models") || p == Path::new("/d");
        assert_eq!(folder_for(Path::new("/d/models"), &dirs), Some(PathBuf::from("/d/models")));
        assert_eq!(folder_for(Path::new("/d/models/x.gguf"), &dirs), Some(PathBuf::from("/d/models")));
        assert_eq!(folder_for(Path::new("/gone/x.gguf"), &dirs), None);
    }

    #[test]
    fn the_window_may_report_only_known_kinds() {
        assert_eq!(known("update", "updater"), Some(("update", "updater")));
        assert_eq!(known("virus", "updater"), None);
        assert_eq!(known("update", "elsewhere"), None);
    }
}
