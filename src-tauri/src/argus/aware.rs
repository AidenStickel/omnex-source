//! Argus awareness watcher (owner's answers 5, 8 and 14, spec docs/superpowers/specs/2026-12-27-jarvis-next.md).
//! One background thread, a 5-second tick, the same supervised-loop pattern as the automation tick:
//!   - every tick: the window in front for the private day log (daylog.rs), unless it's paused;
//!   - while Argus is out with screen watching on (the window says so with `argus_aware_active`): the title in
//!     front (sent when it changes), a terminal's visible text (every 15 s, only when it changed),
//!     build tools finishing (their exit code), and crashes Windows logged (every minute);
//!   - with PC awareness on: the internet (every 30 s, never in Omnex's offline mode) and drive health (2 minutes
//!     after start, then every 30 minutes); with new-device alerts on: the neighbor table (every 5 minutes).
//!
//! It never fixes anything, takes no screenshots and runs no AI. Raw signals go to the main window as
//! `omnex://argus-aware`; its rules (src/lib/argus/aware/) decide what's worth a card or a word.

use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use super::aware_sense as sense;
use super::daylog::{self, Recorder, Sample};
use crate::error::AppResult;
use crate::storage::{now_ms, Db};

pub const EVENT: &str = "omnex://argus-aware";
const TICK: Duration = Duration::from_secs(5);

static ON: AtomicBool = AtomicBool::new(false);
static SCREEN: AtomicBool = AtomicBool::new(false);
static PC: AtomicBool = AtomicBool::new(false);
static DEVICES: AtomicBool = AtomicBool::new(false);
static SNAP: Mutex<Snap> = Mutex::new(Snap { net: None, disks: Vec::new(), builds: 0, now: String::new() });

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Snap {
    pub net: Option<bool>,
    pub disks: Vec<sense::DiskHealth>,
    /// Build tools being watched now.
    pub builds: usize,
    /// What the day log is logging now.
    pub now: String,
}

fn snap() -> std::sync::MutexGuard<'static, Snap> {
    SNAP.lock().unwrap_or_else(|p| p.into_inner())
}

/// The window turns the watching on (Argus is out) and says which parts. The day log runs either way.
#[tauri::command]
pub fn argus_aware_active(on: bool, screen: bool, pc: bool, devices: bool) {
    ON.store(on, Ordering::SeqCst);
    SCREEN.store(on && screen, Ordering::SeqCst);
    PC.store(on && pc, Ordering::SeqCst);
    DEVICES.store(on && devices, Ordering::SeqCst);
}

#[tauri::command]
pub fn argus_aware_state() -> Snap {
    snap().clone()
}

/// "Visual Studio Code · Omnex" while logging, else "".
pub fn logging_now() -> String {
    snap().now.clone()
}

pub fn start(app: AppHandle) {
    let _ = std::thread::Builder::new().name("argus-aware".into()).spawn(move || {
        let mut st = State::default();
        let mut n: u64 = 0;
        loop {
            std::thread::sleep(TICK);
            n += 1;
            // A panic in one tick (a bad reading) never stops the watcher.
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| tick(&app, &mut st, n)));
            if r.is_err() {
                st = State::default();
            }
        }
    });
}

#[derive(Default)]
struct State {
    rec: Recorder,
    paused: Option<(u64, bool)>,
    front: (String, String),
    last_exe: String,
    game: String,
    text_hash: u64,
    builds: builds::Builds,
    crashes: BTreeSet<u64>,
    net: sense::Net,
    devices: Option<BTreeSet<String>>,
    disks: HashMap<String, String>,
}

fn emit(app: &AppHandle, v: serde_json::Value) {
    let _ = app.emit(EVENT, v);
}

fn hash(s: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

fn tick(app: &AppHandle, st: &mut State, n: u64) {
    let now = now_ms();
    let (_, title, exe, _) = super::hands_uia::front();
    let stem = daylog::exe_stem(&exe);
    day_tick(app, st, n, now, &title, &exe, &stem);
    if SCREEN.load(Ordering::SeqCst) {
        screen_tick(app, st, n, &title, &stem);
    }
    let db = app.state::<Db>();
    let offline = crate::gateway::offline(&db);
    if PC.load(Ordering::SeqCst) {
        if n.is_multiple_of(6) && !offline
            && let Some(c) = st.net.step(sense::internet_up(), now_ms())
        {
            emit(app, json!({ "kind": "net", "up": c.up, "downSecs": c.down_secs }));
        }
        if n == 24 || (n > 24 && n % 360 == 24) {
            disks_tick(app, st);
        }
        snap().net = st.net.up;
    }
    if DEVICES.load(Ordering::SeqCst) && n % 60 == 6 {
        let _ = devices_tick(app, st);
    }
}

// ------------------------------------------------------------------ the day log

fn day_tick(app: &AppHandle, st: &mut State, n: u64, now: i64, title: &str, exe: &str, stem: &str) {
    // The pause switch is read once a minute.
    let paused = match st.paused {
        Some((at, p)) if n.saturating_sub(at) < 12 => p,
        _ => {
            let p = daylog::paused(&app.state::<Db>());
            st.paused = Some((n, p));
            p
        }
    };
    if exe != st.last_exe {
        st.last_exe = exe.to_string();
        st.game = game_name(exe);
    }
    let idle = crate::voice3::extras::idle_secs();
    // A game played with a controller leaves the keyboard idle, so idle time doesn't end a game's span.
    let away = (idle >= daylog::AWAY_SECS && st.game.is_empty()) || exe.is_empty() || ["lockapp", "logonui", "lockscreen"].contains(&stem);
    let sample = (!paused && !away).then(|| Sample { app: daylog::app_name(stem), project: daylog::project_of(stem, title), game: st.game.clone() });
    snap().now = sample.as_ref().map(|s| [s.game.as_str(), s.app.as_str(), s.project.as_str()].into_iter().filter(|x| !x.is_empty()).take(2).collect::<Vec<_>>().join(" · ")).unwrap_or_default();
    let _ = daylog::with_db(app, |c| st.rec.sample(c, sample, now));
}

/// The game this program belongs to: the store libraries first (real names), else a launcher's games folder.
fn game_name(exe: &str) -> String {
    if exe.is_empty() {
        return String::new();
    }
    let list = super::hands_play::list(false);
    if let Some(g) = super::hands_games::game_for_exe(&list, exe) {
        return g.name.clone();
    }
    crate::argus_guardian::sense::game_of(exe).map(|(name, _)| name).unwrap_or_default()
}

// ------------------------------------------------------------------ the screen

fn screen_tick(app: &AppHandle, st: &mut State, n: u64, title: &str, stem: &str) {
    if (stem, title) != (st.front.0.as_str(), st.front.1.as_str()) {
        st.front = (stem.to_string(), title.to_string());
        emit(app, json!({ "kind": "front", "exe": stem, "title": title }));
    }
    if n.is_multiple_of(3) && sense::is_dev_tool(stem) {
        let text = sense::tail(&sense::visible_text(), 3000);
        let h = hash(&text);
        if h != st.text_hash && !text.trim().is_empty() {
            st.text_hash = h;
            emit(app, json!({ "kind": "text", "exe": stem, "title": title, "text": text }));
        }
    }
    if n.is_multiple_of(2) {
        st.builds.scan();
    }
    for f in st.builds.poll() {
        if f.secs >= 10 {
            emit(app, json!({ "kind": "build", "tool": f.tool, "code": f.code, "secs": f.secs, "cmd": f.cmd }));
        }
    }
    snap().builds = st.builds.count();
    if n.is_multiple_of(12) {
        for c in sense::parse_crashes(&sense::crashes(180)) {
            if st.crashes.insert(c.record) {
                emit(app, json!({ "kind": "crash", "app": c.app, "event": c.kind }));
            }
        }
        while st.crashes.len() > 200 {
            let first = *st.crashes.iter().next().unwrap_or(&0);
            st.crashes.remove(&first);
        }
    }
}

// ------------------------------------------------------------------ the PC

fn disks_tick(app: &AppHandle, st: &mut State) {
    let list = sense::parse_disks(&sense::disks());
    for d in &list {
        let was = st.disks.insert(d.name.clone(), format!("{}|{}", d.health, d.status));
        if sense::disk_trouble(d) && was.as_deref() != Some(&format!("{}|{}", d.health, d.status)) {
            emit(app, json!({ "kind": "disk", "name": d.name, "health": d.health, "status": d.status }));
        }
    }
    snap().disks = list;
}

fn devices_file(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    Ok(daylog::db_path(app)?.with_file_name("aware_devices.json"))
}

fn devices_tick(app: &AppHandle, st: &mut State) -> AppResult<()> {
    let path = devices_file(app)?;
    let first = st.devices.is_none() && !path.exists();
    let seen = st.devices.get_or_insert_with(|| std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str::<BTreeSet<String>>(&s).ok()).unwrap_or_default());
    let fresh = sense::new_devices(seen, &sense::parse_arp(&sense::arp()), first);
    if first || !fresh.is_empty() {
        std::fs::write(&path, serde_json::to_string(seen).unwrap_or_default())?;
    }
    for d in fresh.iter().take(3) {
        emit(app, json!({ "kind": "device", "ip": d.ip, "mac": d.mac, "more": fresh.len().saturating_sub(3) }));
    }
    Ok(())
}

/// "Forget the devices I know": the next look learns the network again (from the card).
#[tauri::command]
pub fn argus_aware_forget_devices(app: AppHandle) -> AppResult<()> {
    let p = devices_file(&app)?;
    if p.exists() {
        std::fs::remove_file(p)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ build tools (Windows)

mod builds {
    pub struct Finished {
        pub tool: &'static str,
        pub code: i64,
        pub secs: u64,
        pub cmd: String,
    }

    #[cfg(windows)]
    pub use win::Builds;

    #[cfg(windows)]
    mod win {
        use std::collections::{HashMap, HashSet};
        use std::time::Instant;

        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
        use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

        use super::super::sense;
        use super::Finished;

        const STILL_ACTIVE: u32 = 259;

        struct Tracked {
            handle: HANDLE,
            tool: &'static str,
            cmd: String,
            seen: Instant,
            ran_before: u64,
        }

        /// Build tools running now, each with a handle so its exit code can be read after it ends.
        #[derive(Default)]
        pub struct Builds {
            sys: Option<sysinfo::System>,
            tracked: HashMap<u32, Tracked>,
            ignored: HashSet<u32>,
        }

        impl Builds {
            pub fn count(&self) -> usize {
                self.tracked.len()
            }

            /// Finds new build tools (a light refresh: names, parents, command lines read once per process).
            pub fn scan(&mut self) {
                use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
                if self.sys.is_none() {
                    self.sys = sysinfo::System::new().ok();
                }
                let Some(sys) = self.sys.as_mut() else { return };
                sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet));
                let procs = sys.processes();
                self.ignored.retain(|pid| procs.contains_key(&sysinfo::Pid::from_u32(*pid)));
                for (pid, p) in procs {
                    let id = pid.as_u32();
                    if self.tracked.contains_key(&id) || self.ignored.contains(&id) {
                        continue;
                    }
                    let name = p.name().to_string_lossy();
                    let cmd = p.cmd().iter().map(|a| a.to_string_lossy()).collect::<Vec<_>>().join(" ");
                    let parent = p.parent().and_then(|pp| procs.get(&pp)).map(|pp| pp.name().to_string_lossy().to_string()).unwrap_or_default();
                    let Some(tool) = sense::build_tool(&name, &cmd, &parent) else {
                        self.ignored.insert(id);
                        continue;
                    };
                    // SAFETY: a plain handle request for a process id; a null result is checked.
                    let h = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id) };
                    if h.is_null() {
                        self.ignored.insert(id);
                        continue;
                    }
                    self.tracked.insert(id, Tracked { handle: h, tool, cmd: sense::short_cmd(&cmd), seen: Instant::now(), ran_before: p.run_time() });
                }
            }

            /// The build tools that ended since the last look, with their exit codes.
            pub fn poll(&mut self) -> Vec<Finished> {
                let mut done = vec![];
                self.tracked.retain(|_, t| {
                    let mut code = STILL_ACTIVE;
                    // SAFETY: `t.handle` is a live handle this struct owns.
                    let ok = unsafe { GetExitCodeProcess(t.handle, &mut code) } != 0;
                    if ok && code == STILL_ACTIVE {
                        return true;
                    }
                    // SAFETY: closing the handle this struct owns, once.
                    unsafe { CloseHandle(t.handle) };
                    if ok {
                        done.push(Finished { tool: t.tool, code: i64::from(code as i32), secs: t.ran_before + t.seen.elapsed().as_secs(), cmd: std::mem::take(&mut t.cmd) });
                    }
                    false
                });
                done
            }
        }

        impl Drop for Builds {
            fn drop(&mut self) {
                for t in self.tracked.values() {
                    // SAFETY: each handle is owned here and closed once.
                    unsafe { CloseHandle(t.handle) };
                }
            }
        }
    }

    #[cfg(not(windows))]
    #[derive(Default)]
    pub struct Builds;

    #[cfg(not(windows))]
    impl Builds {
        pub fn count(&self) -> usize {
            0
        }
        pub fn scan(&mut self) {}
        pub fn poll(&mut self) -> Vec<Finished> {
            vec![]
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watching_needs_argus_out() {
        argus_aware_active(false, true, true, true);
        assert!(!SCREEN.load(Ordering::SeqCst) && !PC.load(Ordering::SeqCst) && !DEVICES.load(Ordering::SeqCst));
        argus_aware_active(true, true, false, true);
        assert!(SCREEN.load(Ordering::SeqCst) && !PC.load(Ordering::SeqCst) && DEVICES.load(Ordering::SeqCst));
        argus_aware_active(false, false, false, false);
        assert_eq!(argus_aware_state().builds, 0);
    }

    #[test]
    #[allow(clippy::default_constructed_unit_structs)] // a unit struct on Linux, fields on Windows
    fn build_poll_is_empty_without_tools() {
        let mut b = builds::Builds::default();
        assert!(b.poll().is_empty());
        assert_eq!(b.count(), 0);
    }
}
