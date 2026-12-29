//! Camera: snap to buttons, running. Keeps the settings the window sends (`mouse_snap`), a small cache of the
//! controls near the cursor and the snap state. While the hands-free mouse is armed and snapping is on, a
//! background thread (Windows) reads the controls in a box around the cursor (snap_uia.rs), up to 10 times a
//! second: only when the cursor has left what the last read covers, that read is 2 s old or a click may have
//! changed the screen; never while the hand moves too fast to snap; and it pauses twice as long as a read took.
//! `mouse_move` only ever reads the cache, so it never waits on UI Automation. Hands on screen taps read once, at
//! the tap (`tap`). Elsewhere snapping does nothing.
#![cfg_attr(not(windows), allow(dead_code))]

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::mouse::Rect;
use super::snap::{Ctl, SnapCfg, Snapper};

static CFG: LazyLock<Mutex<SnapCfg>> = LazyLock::new(|| Mutex::new(SnapCfg::default()));
static SNAP: LazyLock<Mutex<Snapper>> = LazyLock::new(|| Mutex::new(Snapper::default()));
static CACHE: Mutex<Cache> = Mutex::new(Cache { ctls: Vec::new(), at: None, skip: false, reads: 0, busy_us: 0, nodes: 0 });
static SCREENS: Mutex<(Vec<Rect>, Option<Rect>)> = Mutex::new((Vec::new(), None));
static LAST_OUT: Mutex<Option<(i32, i32)>> = Mutex::new(None);
static T0: LazyLock<Instant> = LazyLock::new(Instant::now);
/// The raw cursor (x in the high half, y in the low half), for the reader.
static HINT: AtomicI64 = AtomicI64::new(0);
static ARMED: AtomicBool = AtomicBool::new(false);
/// The hand moves too fast to snap: the reader rests.
static FAST: AtomicBool = AtomicBool::new(false);
/// A click may have changed the screen (a menu opened): the reader reads again soon.
static DIRTY: AtomicBool = AtomicBool::new(false);
/// The running reader's number (0 = none); a reader whose number is gone stops.
static RUN: AtomicU64 = AtomicU64::new(0);
static GEN: AtomicU64 = AtomicU64::new(0);

/// Reads older than this aren't trusted (the page may have moved).
const STALE: Duration = Duration::from_millis(4000);
/// Pixels around the cursor read beyond the snap radius.
const REGION_EXTRA: i32 = 100;
/// A read is reused while the cursor stays this close to where it was read (the box still holds every control
/// within the radius) and it is younger than `REUSE_MS`.
const REUSE_PX: i32 = 60;
const REUSE_MS: f64 = 2000.0;
const MAX_NODES: usize = 400;
const MAX_CTLS: usize = 150;

struct Cache {
    ctls: Vec<Ctl>,
    at: Option<Instant>,
    /// The window there is excluded (full screen, on the list, or EverBetter).
    skip: bool,
    reads: u64,
    busy_us: u64,
    nodes: usize,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn pack(x: i32, y: i32) -> i64 {
    ((x as i64) << 32) | (y as u32 as i64)
}
fn unpack(v: i64) -> (i32, i32) {
    ((v >> 32) as i32, v as i32)
}

/// What the Camera page shows about snapping.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SnapInfo {
    pub supported: bool,
    pub on: bool,
    pub running: bool,
    pub locked: bool,
    pub skipped: bool,
    pub controls: usize,
    pub reads: u64,
    /// Average time a read takes (ms).
    pub read_ms: f64,
}

/// New settings (None = just report).
pub fn configure(cfg: Option<SnapCfg>) -> SnapInfo {
    if let Some(c) = cfg {
        let on = c.on;
        *lock(&CFG) = c.tidy();
        if on {
            start();
        } else {
            stop();
        }
    }
    let c = lock(&CACHE);
    SnapInfo {
        supported: cfg!(windows),
        on: lock(&CFG).on,
        running: RUN.load(Ordering::SeqCst) != 0,
        locked: lock(&SNAP).target().is_some(),
        skipped: c.skip,
        controls: c.ctls.len(),
        reads: c.reads,
        read_ms: if c.reads == 0 { 0.0 } else { c.busy_us as f64 / c.reads as f64 / 1000.0 },
    }
}

/// The hands-free mouse armed or disarmed (with the screens, physical px).
pub fn armed(on: bool, screens: Vec<Rect>, desk: Option<Rect>) {
    ARMED.store(on, Ordering::SeqCst);
    *lock(&SCREENS) = (screens, desk);
    lock(&SNAP).reset();
    *lock(&LAST_OUT) = None;
    if on {
        start();
    } else {
        stop();
    }
}

/// The virtual desktop seen when it was armed.
pub fn desk() -> Option<Rect> {
    lock(&SCREENS).1
}

/// One cursor move (raw pixel; `held` = a button is down): where the cursor goes, whether that is where it already
/// is, and the lock turning on or off (None = unchanged).
pub fn step(px: i32, py: i32, held: bool) -> ((i32, i32), bool, Option<bool>) {
    HINT.store(pack(px, py), Ordering::Relaxed);
    let cfg = lock(&CFG).clone();
    let out = if !cfg!(windows) || !cfg.on {
        (px, py)
    } else {
        let ctls = {
            let c = lock(&CACHE);
            if c.at.is_some_and(|t| t.elapsed() < STALE) {
                c.ctls.clone()
            } else {
                Vec::new()
            }
        };
        let t = T0.elapsed().as_secs_f64() * 1000.0;
        let mut s = lock(&SNAP);
        let was = s.target().is_some();
        let st = s.step((px, py), t, &ctls, &cfg, held);
        FAST.store(s.is_fast(), Ordering::Relaxed);
        let now = st.target.is_some();
        drop(s);
        let same = lock(&LAST_OUT).replace((st.x, st.y)) == Some((st.x, st.y));
        return ((st.x, st.y), same, (was != now).then_some(now));
    };
    let same = lock(&LAST_OUT).replace(out) == Some(out);
    (out, same, None)
}

/// Where a click goes when snapped (None: where the cursor is).
pub fn click_point() -> Option<(i32, i32)> {
    if !lock(&CFG).on {
        return None;
    }
    lock(&SNAP).click_point()
}

/// A button went down at `at` (the click point it was moved to).
pub fn pressed(at: (i32, i32)) {
    lock(&SNAP).pressed(at);
    *lock(&LAST_OUT) = Some(at);
}

/// Whether the reader reads now: never while the hand moves too fast to snap; else when nothing was read yet, the
/// cursor left the part the last read covers (`REUSE_PX`), that read is `REUSE_MS` old, or a click may have changed
/// the screen (`clicked`, honored 150 ms after the read so the program has drawn its change).
pub fn read_due(last: Option<((i32, i32), f64)>, p: (i32, i32), fast: bool, clicked: bool) -> bool {
    if fast {
        return false;
    }
    match last {
        None => true,
        Some((q, ago)) => (q.0 - p.0).abs().max((q.1 - p.1).abs()) >= REUSE_PX || ago >= REUSE_MS || (clicked && ago >= 150.0),
    }
}

/// A button went down or up: the screen may change, read it again soon.
pub fn clicked() {
    DIRTY.store(true, Ordering::Relaxed);
}

/// The reader's pause after a read: at least 100 ms (about 10 reads a second), and twice as long as the read took,
/// so a slow program (an Electron app) costs at most about a third of one core. At most 1 s.
pub fn pause_after(read_ms: f64) -> Duration {
    Duration::from_millis((read_ms * 2.0).clamp(100.0, 1000.0) as u64)
}

/// A window, as far as the skip rules care.
#[derive(Clone, Debug, Default)]
pub struct WinFacts {
    pub rect: Rect,
    pub caption: bool,
    pub exe: String,
    pub title: String,
}

fn inside(r: Rect, p: (i32, i32)) -> bool {
    p.0 >= r.x && p.1 >= r.y && p.0 < r.x + r.w && p.1 < r.y + r.h
}

/// Whether snapping stays off at `p`: no window there, a full-screen one (game, video) when that is skipped, a
/// program on the list (under the cursor or in front), or anything named EverBetter.
pub fn skipped(cfg: &SnapCfg, under: Option<&WinFacts>, front: Option<&WinFacts>, p: (i32, i32), screens: &[Rect]) -> bool {
    let Some(w) = under else { return true };
    let blocked = |f: &WinFacts| crate::voice3::windows::blocked(&f.title) || crate::voice3::windows::blocked(&f.exe);
    let full = |f: &WinFacts| super::handscreen::fullscreen_like(f.rect, screens, f.caption);
    blocked(w)
        || cfg.excluded(&w.exe)
        || front.is_some_and(|f| cfg.excluded(&f.exe))
        || (cfg.skip_full && (full(w) || front.is_some_and(|f| full(f) && inside(f.rect, p))))
}

/// A quarter of the screen under `p` (1920 x 1080 when unknown): bigger controls are panes, not targets.
pub fn max_area(screens: &[Rect], p: (i32, i32)) -> i64 {
    screens.iter().find(|s| inside(**s, p)).map(|s| s.w as i64 * s.h as i64 / 4).unwrap_or(1920 * 1080 / 4)
}

#[cfg(windows)]
fn facts(w: &super::snap_uia::Win) -> WinFacts {
    WinFacts { rect: w.rect, caption: w.caption, exe: w.exe.clone(), title: w.title.clone() }
}

/// The usable controls near `p` (empty and `true` when snapping is skipped there).
#[cfg(windows)]
fn read(r: &super::snap_uia::Reader, p: (i32, i32), cfg: &SnapCfg, screens: &[Rect], desk: Option<Rect>) -> (Vec<Ctl>, bool, usize) {
    let w = super::snap_uia::under(p.0, p.1);
    let front = super::snap_uia::foreground();
    let (wf, ff) = (w.as_ref().map(facts), front.as_ref().map(facts));
    if skipped(cfg, wf.as_ref(), ff.as_ref(), p, screens) {
        return (Vec::new(), true, 0);
    }
    let Some(w) = w else { return (Vec::new(), true, 0) };
    let reach = cfg.radius as i32 + REGION_EXTRA;
    let region = super::snap_uia::clip(Rect { x: p.0 - reach, y: p.1 - reach, w: reach * 2, h: reach * 2 }, w.rect);
    let (found, seen) = r.near(w.hwnd, region, MAX_NODES, MAX_CTLS);
    let most = max_area(screens, p);
    let ctls = found.iter().filter_map(|f| super::snap::usable(f.kind, f.close, f.enabled, f.rect.x, f.rect.y, f.rect.w, f.rect.h, most, desk)).collect();
    (ctls, false, seen)
}

#[cfg(windows)]
fn start() {
    if !ARMED.load(Ordering::SeqCst) || !lock(&CFG).on || RUN.load(Ordering::SeqCst) != 0 {
        return;
    }
    let g = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    RUN.store(g, Ordering::SeqCst);
    let spawned = std::thread::Builder::new().name("omnex-snap".into()).spawn(move || reader_loop(g));
    if spawned.is_err() {
        RUN.store(0, Ordering::SeqCst);
    }
}

#[cfg(windows)]
fn reader_loop(g: u64) {
    let Ok(r) = super::snap_uia::Reader::new() else {
        let _ = RUN.compare_exchange(g, 0, Ordering::SeqCst, Ordering::SeqCst);
        return;
    };
    let mut last: Option<((i32, i32), Instant)> = None;
    while RUN.load(Ordering::SeqCst) == g {
        let p = unpack(HINT.load(Ordering::Relaxed));
        let mut pause = Duration::from_millis(100);
        if read_due(last.map(|(q, t)| (q, t.elapsed().as_secs_f64() * 1000.0)), p, FAST.load(Ordering::Relaxed), DIRTY.load(Ordering::Relaxed)) {
            DIRTY.store(false, Ordering::Relaxed);
            let t0 = Instant::now();
            let cfg = lock(&CFG).clone();
            let (screens, desk) = lock(&SCREENS).clone();
            let (ctls, skip, nodes) = read(&r, p, &cfg, &screens, desk);
            if RUN.load(Ordering::SeqCst) != g {
                break;
            }
            let mut c = lock(&CACHE);
            c.ctls = ctls;
            c.skip = skip;
            c.nodes = nodes;
            c.at = Some(Instant::now());
            c.reads += 1;
            c.busy_us += t0.elapsed().as_micros() as u64;
            drop(c);
            pause = pause_after(t0.elapsed().as_secs_f64() * 1000.0);
            last = Some((p, Instant::now()));
        }
        std::thread::sleep(pause);
    }
}

#[cfg(not(windows))]
fn start() {}

fn stop() {
    RUN.store(0, Ordering::SeqCst);
    let mut c = lock(&CACHE);
    c.ctls.clear();
    c.at = None;
    c.skip = false;
}

/// Hands on screen: where a tap at (x, y) goes (reads the controls there once; blocking, call off the main thread).
#[cfg(windows)]
pub fn tap(x: i32, y: i32, screens: &[Rect], desk: Option<Rect>) -> (i32, i32) {
    use std::cell::RefCell;
    thread_local! {
        static READER: RefCell<Option<super::snap_uia::Reader>> = const { RefCell::new(None) };
    }
    let cfg = lock(&CFG).clone();
    if !cfg.on {
        return (x, y);
    }
    READER.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = super::snap_uia::Reader::new().ok();
        }
        let Some(r) = slot.as_ref() else { return (x, y) };
        let (ctls, _, _) = read(r, (x, y), &cfg, screens, desk);
        super::snap::tap_point(&ctls, (x, y), &cfg)
    })
}

#[cfg(not(windows))]
pub fn tap(x: i32, y: i32, _screens: &[Rect], _desk: Option<Rect>) -> (i32, i32) {
    (x, y)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREENS: [Rect; 2] = [Rect { x: 0, y: 0, w: 1920, h: 1080 }, Rect { x: 1920, y: 0, w: 1920, h: 1080 }];

    fn wf(x: i32, w: i32, h: i32, caption: bool, exe: &str) -> WinFacts {
        WinFacts { rect: Rect { x, y: 0, w, h }, caption, exe: exe.into(), title: "A window".into() }
    }

    #[test]
    fn the_cursor_hint_packs_negative_screens() {
        for p in [(0, 0), (-1920, 540), (7679, -1080), (i32::MIN, i32::MAX)] {
            assert_eq!(unpack(pack(p.0, p.1)), p);
        }
    }

    #[test]
    fn games_full_screen_listed_and_blocked_windows_are_skipped() {
        let c = SnapCfg { apps: vec!["steam".into()], ..SnapCfg::default() }.tidy();
        let app = wf(100, 800, 600, true, r"C:\Apps\notepad.exe");
        let game = wf(0, 1920, 1080, false, r"C:\Games\game.exe");
        let p = (300, 300);
        assert!(!skipped(&c, Some(&app), Some(&app), p, &SCREENS), "an ordinary window snaps");
        assert!(skipped(&c, None, Some(&app), p, &SCREENS), "nothing under the cursor");
        assert!(skipped(&c, Some(&game), Some(&game), p, &SCREENS), "a borderless full-screen game");
        assert!(!skipped(&SnapCfg { skip_full: false, ..c.clone() }, Some(&game), Some(&game), p, &SCREENS), "unless full screen is allowed");
        assert!(!skipped(&c, Some(&wf(1920, 1920, 1080, true, "chrome.exe")), Some(&wf(1920, 1920, 1080, true, "chrome.exe")), (2500, 300), &SCREENS), "a maximized window with a title bar isn't full screen");
        // A game full screen on the left screen in front; the cursor on the right screen still snaps there.
        assert!(!skipped(&c, Some(&wf(2000, 800, 600, true, "notepad")), Some(&game), (2500, 300), &SCREENS));
        assert!(skipped(&c, Some(&wf(100, 800, 600, true, r"C:\Steam\Steam.exe")), Some(&app), p, &SCREENS), "on the list");
        assert!(skipped(&c, Some(&app), Some(&wf(100, 800, 600, true, "steam.exe")), p, &SCREENS), "a listed program in front");
        let eb = WinFacts { title: "EverBetter chart".into(), ..app.clone() };
        assert!(skipped(&c, Some(&eb), Some(&app), p, &SCREENS), "the owner's limit");
    }

    #[test]
    fn the_reader_reads_only_when_it_helps() {
        assert!(read_due(None, (0, 0), false, false), "first read");
        assert!(!read_due(None, (0, 0), true, false), "never while the hand moves fast");
        assert!(!read_due(Some(((100, 100), 50.0)), (130, 140), false, false), "still inside what the last read covers");
        assert!(read_due(Some(((100, 100), 50.0)), (100, 161), false, false), "left it");
        assert!(!read_due(Some(((100, 100), 1500.0)), (100, 100), false, false), "resting: the read is reused");
        assert!(read_due(Some(((100, 100), 2000.0)), (100, 100), false, false), "two seconds old: read again (the page may change)");
        assert!(!read_due(Some(((100, 100), 100.0)), (100, 100), false, true), "a click: not before the program draws");
        assert!(read_due(Some(((100, 100), 200.0)), (100, 100), false, true), "a click: read again soon");
        assert_eq!(pause_after(5.0), Duration::from_millis(100), "about 10 a second");
        assert_eq!(pause_after(90.0), Duration::from_millis(180), "a slow program: twice the read's time");
        assert_eq!(pause_after(5000.0), Duration::from_millis(1000));
    }

    /// The reader's share of one core with a fake read of `read_ms`, over a hand path: `fast_s` seconds sweeping,
    /// `slow_s` seconds aiming at 300 px/s, `rest_s` seconds still (10 ms steps).
    fn duty(read_ms: f64, fast_s: f64, slow_s: f64, rest_s: f64) -> f64 {
        let (mut t, mut busy, mut next) = (0.0f64, 0.0f64, 0.0f64);
        let mut last: Option<((i32, i32), f64)> = None;
        let end = (fast_s + slow_s + rest_s) * 1000.0;
        let mut x = 0.0f64;
        while t < end {
            let (speed, fast) = if t < fast_s * 1000.0 { (3000.0, true) } else if t < (fast_s + slow_s) * 1000.0 { (300.0, false) } else { (0.0, false) };
            x += speed * 0.01;
            let p = (x as i32, 500);
            if t >= next {
                if read_due(last.map(|(q, at)| (q, t - at)), p, fast, false) {
                    busy += read_ms;
                    last = Some((p, t + read_ms));
                    next = t + read_ms + pause_after(read_ms).as_millis() as f64;
                } else {
                    next = t + 100.0;
                }
            }
            t += 10.0;
        }
        busy / end
    }

    #[test]
    fn the_reader_stays_cheap_with_a_fake_slow_program() {
        // Measured on this PC: Chrome 150 ms a read (218 elements), the Claude app 85 ms (138), a native app is
        // far less. 10 s of use: 2 s sweeping, 3 s aiming, 5 s still.
        let chrome = duty(150.0, 2.0, 3.0, 5.0);
        let electron = duty(85.0, 2.0, 3.0, 5.0);
        let native = duty(10.0, 2.0, 3.0, 5.0);
        let aiming = duty(150.0, 0.0, 10.0, 0.0);
        let resting = duty(150.0, 0.0, 0.0, 60.0);
        println!("reader share of one core: chrome {:.0}%, electron {:.0}%, native {:.0}%, chrome aiming nonstop {:.0}%, chrome resting {:.1}%", chrome * 100.0, electron * 100.0, native * 100.0, aiming * 100.0, resting * 100.0);
        assert!(aiming <= 0.35, "at most about a third of one core: {aiming}");
        assert!(resting <= 0.08, "a still hand costs little: {resting}");
        assert!(native <= 0.05);
    }

    #[test]
    fn huge_means_a_quarter_of_the_screen_under_the_cursor() {
        assert_eq!(max_area(&SCREENS, (2000, 10)), 1920 * 1080 / 4);
        assert_eq!(max_area(&[Rect { x: 0, y: 0, w: 3840, h: 2160 }], (10, 10)), 3840 * 2160 / 4);
        assert_eq!(max_area(&[], (10, 10)), 1920 * 1080 / 4);
    }

    #[test]
    fn settings_round_trip_and_off_means_the_raw_cursor() {
        let info = configure(Some(SnapCfg { on: false, ..SnapCfg::default() }));
        assert!(!info.on && !info.running);
        let ((x, y), _, lock) = step(500, 400, false);
        assert_eq!((x, y, lock), (500, 400, None));
        assert_eq!(click_point(), None);
        assert_eq!(tap(10, 20, &SCREENS, None), (10, 20), "off: a tap stays where it was");
        let info = configure(Some(SnapCfg::default()));
        assert!(info.on);
        assert!(!info.running, "the reader only runs while the hands-free mouse is armed");
        assert_eq!(info.supported, cfg!(windows));
    }
}
