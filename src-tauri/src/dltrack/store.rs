//! Saving and sending: the history file, the settings, the event loop and the done/failed alerts.
//!
//! - History: `downloads-history.json` in the data folder (last 200, finished, failed, cancelled, stopped).
//! - Settings: `device.downloads.settings` (per computer; device.* never syncs).
//! - The loop: a speed reading and an `omnex://downloads` event about four times a second while
//!   something downloads; Game mode is read once a second while anything waits.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use super::hub;
use super::model::{Job, Settings, State};
use crate::storage::Db;

pub const SETTINGS_KEY: &str = "device.downloads.settings";
const HISTORY_FILE: &str = "downloads-history.json";

static APP: OnceLock<AppHandle> = OnceLock::new();
static DIR: OnceLock<PathBuf> = OnceLock::new();

/// Reads saved history; a missing or broken file is an empty history.
pub fn load_history(dir: &Path) -> Vec<Job> {
    let mut list: Vec<Job> = std::fs::read(dir.join(HISTORY_FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    list.retain(|j| !j.state.live() || j.state == State::Paused);
    list.truncate(super::model::HISTORY_MAX);
    list
}

pub fn save_history(dir: &Path, list: &[Job]) -> std::io::Result<()> {
    let tmp = dir.join(format!("{HISTORY_FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(list).unwrap_or_default())?;
    std::fs::rename(tmp, dir.join(HISTORY_FILE))
}

pub fn load_settings(db: &Db) -> Settings {
    db.setting_get(SETTINGS_KEY).ok().flatten().and_then(|s| serde_json::from_str::<Settings>(&s).ok()).unwrap_or_default().clean()
}

pub fn save_settings(db: &Db, s: &Settings) -> crate::error::AppResult<()> {
    db.setting_set(SETTINGS_KEY, &serde_json::to_string(s).unwrap_or_default())
}

/// Loads history and settings and starts the event loop (lib.rs setup).
pub fn start(app: AppHandle, dir: &Path) {
    let _ = DIR.set(dir.to_path_buf());
    let history = load_history(dir);
    let settings = load_settings(&app.state::<Db>());
    hub::with(|h| {
        h.history = history;
        h.settings = settings;
    });
    let _ = APP.set(app.clone());
    std::thread::spawn(move || run(app));
}

fn game_on(app: &AppHandle) -> bool {
    crate::modes::current(&app.state::<Db>()) == crate::modes::Mode::Game
}

/// Omnex's own disk writes since the last reading (bytes).
struct Disk {
    sys: Option<sysinfo::System>,
    pid: sysinfo::Pid,
}
impl Disk {
    fn new() -> Disk {
        Disk { sys: sysinfo::System::new().ok(), pid: sysinfo::Pid::from_u32(std::process::id()) }
    }
    fn written(&mut self) -> u64 {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate};
        let Some(sys) = self.sys.as_mut() else { return 0 };
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[self.pid]), true, ProcessRefreshKind::nothing().with_disk_usage());
        sys.process(self.pid).map(|p| p.disk_usage().written_bytes).unwrap_or(0)
    }
}

fn run(app: AppHandle) {
    let mut tick: u64 = 0;
    let mut disk = Disk::new();
    let mut last = Instant::now();
    loop {
        std::thread::sleep(Duration::from_millis(250));
        tick += 1;
        let waiting = hub::with(|h| h.jobs.iter().any(|j| j.state == State::Queued));
        if waiting && tick.is_multiple_of(4) {
            let g = game_on(&app);
            hub::with(|h| {
                if h.game != g {
                    h.game = g;
                    h.dirty = true;
                }
            });
        }
        let now = Instant::now();
        let running = hub::with(|h| h.running());
        let disk_bps = if running {
            let dt = now.duration_since(last).as_secs_f64().max(0.05);
            disk.written() as f64 / dt
        } else {
            0.0
        };
        last = now;
        let snap = hub::with(|h| {
            h.sample(now);
            h.disk = if running { super::model::smooth(h.disk, disk_bps) } else { 0.0 };
            (h.dirty || running).then(|| {
                let with_history = h.history_dirty;
                h.snapshot(with_history)
            })
        });
        if let Some(s) = snap {
            let _ = app.emit(super::EVENT, &s);
        }
    }
}

/// Saves the history now.
pub fn persist() {
    if let Some(dir) = DIR.get() {
        let list = hub::with(|h| h.history.clone());
        let _ = save_history(dir, &list);
    }
}

/// A download ended: save the history, and for done or failed send the alert (Inbox note, the page's
/// pop-up and sound, and `omnex:download-done` for the voice).
pub fn ended(job: &Job) {
    persist();
    let Some(app) = APP.get() else { return };
    if !matches!(job.state, State::Done | State::Failed) {
        return;
    }
    let ok = job.state == State::Done;
    let popup = hub::with(|h| h.settings.popup);
    if popup {
        let (title, body) = if ok {
            ("Download finished", format!("{} is done.", job.name))
        } else {
            ("Download failed", format!("{}: {}", job.name, job.error.clone().unwrap_or_else(|| "it stopped.".into())))
        };
        crate::notify::push_with("files", title, &body, None, None, false);
    }
    let _ = app.emit(super::DONE_EVENT, json!({ "id": job.id, "name": job.name, "ok": ok, "error": job.error }));
}

#[cfg(test)]
mod tests {
    use super::super::model::tests::job;
    use super::*;

    #[test]
    fn history_saves_and_loads_and_a_bad_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("omnex-dl-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(load_history(&dir).is_empty());
        let list = vec![job("a", State::Done), job("b", State::Running), job("c", State::Paused)];
        save_history(&dir, &list).unwrap();
        let back: Vec<String> = load_history(&dir).into_iter().map(|j| j.id).collect();
        assert_eq!(back, ["a", "c"], "a job that was running when Omnex closed isn't kept as running");
        std::fs::write(dir.join(HISTORY_FILE), b"{not json").unwrap();
        assert!(load_history(&dir).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn settings_round_trip_per_computer() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(load_settings(&db), Settings::default());
        let s = Settings { limit_mbps: 4.0, pause_in_game: false, popup: false, sound: true };
        save_settings(&db, &s).unwrap();
        assert_eq!(load_settings(&db), s);
        assert!(SETTINGS_KEY.starts_with("device."), "never syncs to other computers");
    }
}
