//! Hands on screen, the hands-free mouse and closing windows on a Mac (owner, 2026-12-28: "I absolutely want hands
//! on mode to work on mac"). The same jobs as the Windows code in handscreen.rs, mouse.rs and voice3/windows.rs,
//! done with macOS's own C calls: Quartz events move, click and scroll the mouse; the Accessibility API finds,
//! moves, resizes, minimizes, raises and closes other apps' windows. macOS asks once: System Settings → Privacy &
//! Security → Accessibility → Omnex. The math (points against pixels) is in macmap.rs and tested on every OS.
//!
//! Same limits as Windows: never Omnex's own windows, never the Dock, menu bar or other system surfaces, never a
//! full-screen or borderless screen-covering window, never anything with EverBetter in its name.
#![allow(non_upper_case_globals)]

use std::ffi::c_void;
use std::ptr::null;
use std::sync::Mutex;

use super::handscreen::{fullscreen_like, is_browser, may_touch, WinAt};
use super::macmap::{self, Display};
use super::mouse::Rect;
use crate::error::AppResult;

type CFTypeRef = *const c_void;
type CGEventRef = *mut c_void;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct CGPoint {
    x: f64,
    y: f64,
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct CGSize {
    width: f64,
    height: f64,
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(cf: CFTypeRef);
    fn CFRetain(cf: CFTypeRef) -> CFTypeRef;
    fn CFStringCreateWithBytes(alloc: CFTypeRef, bytes: *const u8, len: isize, enc: u32, external: u8) -> CFTypeRef;
    fn CFStringGetLength(s: CFTypeRef) -> isize;
    fn CFStringGetMaximumSizeForEncoding(len: isize, enc: u32) -> isize;
    fn CFStringGetCString(s: CFTypeRef, buf: *mut std::ffi::c_char, size: isize, enc: u32) -> u8;
    fn CFGetTypeID(cf: CFTypeRef) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFNumberGetTypeID() -> usize;
    fn CFBooleanGetTypeID() -> usize;
    fn CFBooleanGetValue(b: CFTypeRef) -> u8;
    fn CFArrayGetCount(a: CFTypeRef) -> isize;
    fn CFArrayGetValueAtIndex(a: CFTypeRef, i: isize) -> CFTypeRef;
    fn CFDictionaryGetValue(d: CFTypeRef, key: CFTypeRef) -> CFTypeRef;
    fn CFNumberGetValue(n: CFTypeRef, kind: isize, out: *mut c_void) -> u8;
    fn CFDictionaryCreate(alloc: CFTypeRef, keys: *const CFTypeRef, values: *const CFTypeRef, n: isize, kcb: *const c_void, vcb: *const c_void) -> CFTypeRef;
    static kCFBooleanTrue: CFTypeRef;
    static kCFTypeDictionaryKeyCallBacks: u8;
    static kCFTypeDictionaryValueCallBacks: u8;
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(d: u32) -> CGRect;
    fn CGMainDisplayID() -> u32;
    fn CGDisplayCopyDisplayMode(d: u32) -> *mut c_void;
    fn CGDisplayModeGetWidth(m: *mut c_void) -> usize;
    fn CGDisplayModeGetPixelWidth(m: *mut c_void) -> usize;
    fn CGDisplayModeRelease(m: *mut c_void);
    fn CGEventCreate(source: CFTypeRef) -> CGEventRef;
    fn CGEventGetLocation(e: CGEventRef) -> CGPoint;
    fn CGEventCreateMouseEvent(source: CFTypeRef, kind: u32, at: CGPoint, button: u32) -> CGEventRef;
    fn CGEventCreateScrollWheelEvent2(source: CFTypeRef, units: u32, count: u32, w1: i32, w2: i32, w3: i32) -> CGEventRef;
    fn CGEventCreateKeyboardEvent(source: CFTypeRef, key: u16, down: u8) -> CGEventRef;
    fn CGEventSetFlags(e: CGEventRef, flags: u64);
    fn CGEventSetIntegerValueField(e: CGEventRef, field: u32, v: i64);
    fn CGEventPost(tap: u32, e: CGEventRef);
    fn CGWindowListCopyWindowInfo(option: u32, relative: u32) -> CFTypeRef;
    fn CGRectMakeWithDictionaryRepresentation(d: CFTypeRef, out: *mut CGRect) -> u8;
    static kCGWindowNumber: CFTypeRef;
    static kCGWindowOwnerPID: CFTypeRef;
    static kCGWindowLayer: CFTypeRef;
    static kCGWindowBounds: CFTypeRef;
    static kCGWindowOwnerName: CFTypeRef;
    static kCGWindowAlpha: CFTypeRef;
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrusted() -> u8;
    fn AXIsProcessTrustedWithOptions(opts: CFTypeRef) -> u8;
    static kAXTrustedCheckOptionPrompt: CFTypeRef;
    fn AXUIElementCreateSystemWide() -> CFTypeRef;
    fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
    fn AXUIElementGetPid(e: CFTypeRef, pid: *mut i32) -> i32;
    fn AXUIElementCopyAttributeValue(e: CFTypeRef, attr: CFTypeRef, out: *mut CFTypeRef) -> i32;
    fn AXUIElementSetAttributeValue(e: CFTypeRef, attr: CFTypeRef, v: CFTypeRef) -> i32;
    fn AXUIElementPerformAction(e: CFTypeRef, action: CFTypeRef) -> i32;
    fn AXUIElementSetMessagingTimeout(e: CFTypeRef, secs: f32) -> i32;
    fn AXValueCreate(kind: u32, v: *const c_void) -> CFTypeRef;
    fn _AXUIElementGetWindow(e: CFTypeRef, id: *mut u32) -> i32;
}

const UTF8: u32 = 0x0800_0100;
const NUM_F64: isize = 13;
const AX_POINT: u32 = 1;
const AX_SIZE: u32 = 2;

pub const TRUST: &str = "macOS needs your OK first: System Settings → Privacy & Security → Accessibility → turn on Omnex (quit and reopen Omnex if it was already on), then try again.";

/// An owned Core Foundation object, released when dropped.
struct Cf(CFTypeRef);
impl Drop for Cf {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: we own one reference to this object (a Create/Copy result or an explicit retain).
            unsafe { CFRelease(self.0) }
        }
    }
}

fn cfstr(s: &str) -> Cf {
    // SAFETY: the bytes outlive the call; Core Foundation copies them.
    Cf(unsafe { CFStringCreateWithBytes(null(), s.as_ptr(), s.len() as isize, UTF8, 0) })
}

fn string_of(v: CFTypeRef) -> String {
    // SAFETY: type-checked before use; the buffer is sized by Core Foundation and outlives the call.
    unsafe {
        if v.is_null() || CFGetTypeID(v) != CFStringGetTypeID() {
            return String::new();
        }
        let max = CFStringGetMaximumSizeForEncoding(CFStringGetLength(v), UTF8) + 1;
        let mut buf = vec![0u8; max.max(1) as usize];
        if CFStringGetCString(v, buf.as_mut_ptr() as *mut std::ffi::c_char, max, UTF8) == 0 {
            return String::new();
        }
        let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
        String::from_utf8_lossy(&buf[..end]).into_owned()
    }
}

fn num_of(v: CFTypeRef) -> Option<f64> {
    let mut f = 0f64;
    // SAFETY: type-checked; writes one f64 into a local.
    unsafe { (!v.is_null() && CFGetTypeID(v) == CFNumberGetTypeID() && CFNumberGetValue(v, NUM_F64, &mut f as *mut f64 as *mut c_void) != 0).then_some(f) }
}

fn attr(e: CFTypeRef, name: &str) -> Option<Cf> {
    let k = cfstr(name);
    let mut out: CFTypeRef = null();
    // SAFETY: a copy call that hands us one reference (wrapped in Cf) on success.
    let r = unsafe { AXUIElementCopyAttributeValue(e, k.0, &mut out) };
    (r == 0 && !out.is_null()).then(|| Cf(out))
}

fn attr_bool(e: CFTypeRef, name: &str) -> bool {
    // SAFETY: type-checked before reading.
    attr(e, name).is_some_and(|v| unsafe { CFGetTypeID(v.0) == CFBooleanGetTypeID() && CFBooleanGetValue(v.0) != 0 })
}

fn set_attr(e: CFTypeRef, name: &str, v: CFTypeRef) -> i32 {
    let k = cfstr(name);
    // SAFETY: plain call on live objects; the value is retained by the callee if needed.
    unsafe { AXUIElementSetAttributeValue(e, k.0, v) }
}

fn act(e: CFTypeRef, name: &str) -> i32 {
    let k = cfstr(name);
    // SAFETY: plain call on a live element.
    unsafe { AXUIElementPerformAction(e, k.0) }
}

fn ax_err(r: i32) -> AppResult<()> {
    match r {
        0 => Ok(()),
        -25211 => Err(super::err(TRUST)),
        -25204 => Err(super::err("That app didn't answer in time.")),
        _ => Err(super::err("That window can't be moved.")),
    }
}

/// Whether macOS lets Omnex control other apps; with `prompt`, macOS shows its "allow" dialog the first time.
pub fn trusted(prompt: bool) -> bool {
    // SAFETY: plain calls; the options dictionary is released when `d` drops.
    unsafe {
        if AXIsProcessTrusted() != 0 {
            return true;
        }
        if prompt {
            let keys = [kAXTrustedCheckOptionPrompt];
            let vals = [kCFBooleanTrue];
            let d = Cf(CFDictionaryCreate(null(), keys.as_ptr(), vals.as_ptr(), 1, &kCFTypeDictionaryKeyCallBacks as *const u8 as *const c_void, &kCFTypeDictionaryValueCallBacks as *const u8 as *const c_void));
            return AXIsProcessTrustedWithOptions(d.0) != 0;
        }
        false
    }
}

/// Every active display, the main one first: bounds in points and scale.
pub fn displays() -> Vec<Display> {
    let mut ids = [0u32; 16];
    let mut n = 0u32;
    // SAFETY: the list buffer holds 16 ids and its size is passed; each display call takes a plain id.
    unsafe {
        if CGGetActiveDisplayList(16, ids.as_mut_ptr(), &mut n) != 0 {
            n = 0;
        }
        let main = CGMainDisplayID();
        let mut list: Vec<u32> = ids[..n.min(16) as usize].to_vec();
        list.sort_by_key(|&d| d != main);
        list.into_iter()
            .map(|d| {
                let b = CGDisplayBounds(d);
                let mode = CGDisplayCopyDisplayMode(d);
                let mut scale = 1.0;
                if !mode.is_null() {
                    let (w, pw) = (CGDisplayModeGetWidth(mode), CGDisplayModeGetPixelWidth(mode));
                    if w > 0 && pw > 0 {
                        scale = pw as f64 / w as f64;
                    }
                    CGDisplayModeRelease(mode);
                }
                Display { x: b.origin.x, y: b.origin.y, w: b.size.width, h: b.size.height, scale }
            })
            .collect()
    }
}

/// An on-screen app window, front to back, from the window server.
struct CgWin {
    id: u32,
    pid: i32,
    owner: String,
    b: (f64, f64, f64, f64),
}

/// Normal app windows (layer 0, not invisible), front to back. With `only`, just that window (if it still exists).
fn cg_windows(only: Option<u32>) -> Vec<CgWin> {
    let opt = if only.is_some() { 1 << 3 } else { (1 << 0) | (1 << 4) };
    // SAFETY: a copy call (released by Cf); every dictionary read is type-checked by num_of / string_of.
    unsafe {
        let arr = Cf(CGWindowListCopyWindowInfo(opt, only.unwrap_or(0)));
        if arr.0.is_null() {
            return vec![];
        }
        let mut out = Vec::new();
        for i in 0..CFArrayGetCount(arr.0) {
            let d = CFArrayGetValueAtIndex(arr.0, i);
            if num_of(CFDictionaryGetValue(d, kCGWindowLayer)) != Some(0.0) || num_of(CFDictionaryGetValue(d, kCGWindowAlpha)).unwrap_or(1.0) <= 0.0 {
                continue;
            }
            let (Some(id), Some(pid)) = (num_of(CFDictionaryGetValue(d, kCGWindowNumber)), num_of(CFDictionaryGetValue(d, kCGWindowOwnerPID))) else { continue };
            let bd = CFDictionaryGetValue(d, kCGWindowBounds);
            let mut r = CGRect::default();
            if bd.is_null() || CGRectMakeWithDictionaryRepresentation(bd, &mut r) == 0 {
                continue;
            }
            let owner = string_of(CFDictionaryGetValue(d, kCGWindowOwnerName));
            out.push(CgWin { id: id as u32, pid: pid as i32, owner, b: (r.origin.x, r.origin.y, r.size.width, r.size.height) });
        }
        out
    }
}

/// Accessibility elements for windows already found (window id → one retained reference), so a drag at 30 moves a
/// second doesn't search the app's windows every frame.
static CACHE: Mutex<Vec<(u32, usize)>> = Mutex::new(Vec::new());

fn ax_id(e: CFTypeRef) -> Option<u32> {
    let mut id = 0u32;
    // SAFETY: a long-standing private HIServices call (used by window managers) that writes one u32.
    (unsafe { _AXUIElementGetWindow(e, &mut id) } == 0).then_some(id)
}

/// The Accessibility element for window `id` of app `pid`.
fn ax_window(pid: i32, id: u32) -> Option<Cf> {
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(i) = cache.iter().position(|(w, _)| *w == id) {
        let e = cache[i].1 as CFTypeRef;
        if ax_id(e) == Some(id) {
            // SAFETY: the cache holds a reference; this adds one for the caller.
            return Some(Cf(unsafe { CFRetain(e) }));
        }
        drop(Cf(e));
        cache.remove(i);
    }
    // SAFETY: Create/Copy results are wrapped in Cf; array items are borrowed and retained before keeping them.
    unsafe {
        let app = Cf(AXUIElementCreateApplication(pid));
        AXUIElementSetMessagingTimeout(app.0, 0.3);
        let wins = attr(app.0, "AXWindows")?;
        for i in 0..CFArrayGetCount(wins.0) {
            let w = CFArrayGetValueAtIndex(wins.0, i);
            if ax_id(w) == Some(id) {
                if cache.len() >= 48 {
                    let (_, old) = cache.remove(0);
                    drop(Cf(old as CFTypeRef));
                }
                cache.push((id, CFRetain(w) as usize));
                return Some(Cf(CFRetain(w)));
            }
        }
    }
    None
}

struct Info {
    rect: Rect,
    title: String,
    exe: String,
    own: bool,
    full: bool,
    min: bool,
    caption: bool,
}

fn info_of(w: &CgWin, ds: &[Display]) -> (Info, Option<Cf>) {
    let ax = ax_window(w.pid, w.id);
    let (title, full, min, caption) = match &ax {
        Some(e) => (attr(e.0, "AXTitle").map(|t| string_of(t.0)).unwrap_or_default(), attr_bool(e.0, "AXFullScreen"), attr_bool(e.0, "AXMinimized"), attr(e.0, "AXCloseButton").is_some()),
        None => (String::new(), false, false, false),
    };
    let title = if title.trim().is_empty() { w.owner.clone() } else { title };
    let rect = macmap::rect_to_phys(ds, w.b.0, w.b.1, w.b.2, w.b.3);
    (Info { rect, title, exe: macmap::exe_token(&w.owner), own: w.pid == std::process::id() as i32, full, min, caption }, ax)
}

fn usable(i: &Info, screens: &[Rect]) -> bool {
    !i.min && !i.full && i.rect.w > 0 && i.rect.h > 0 && may_touch(i.own, "", &i.title, &i.exe) && !fullscreen_like(i.rect, screens, i.caption)
}

fn contains(b: (f64, f64, f64, f64), x: f64, y: f64) -> bool {
    x >= b.0 && x < b.0 + b.2 && y >= b.1 && y < b.1 + b.3
}

fn checked(id: i64, screens: &[Rect]) -> AppResult<(Cf, Info)> {
    let w = cg_windows(Some(id as u32)).into_iter().next().ok_or_else(|| super::err("That window is gone."))?;
    if macmap::shell_owner(&w.owner) {
        return Err(super::err("Hands on screen doesn't move that window."));
    }
    let (i, ax) = info_of(&w, &displays());
    match ax {
        Some(e) if usable(&i, screens) => Ok((e, i)),
        _ => Err(super::err("Hands on screen doesn't move that window.")),
    }
}

fn set_pos(e: CFTypeRef, x: f64, y: f64) -> i32 {
    let p = CGPoint { x, y };
    // SAFETY: AXValueCreate copies the point; the value is released when `v` drops.
    let v = Cf(unsafe { AXValueCreate(AX_POINT, &p as *const CGPoint as *const c_void) });
    set_attr(e, "AXPosition", v.0)
}

fn set_size(e: CFTypeRef, w: f64, h: f64) -> i32 {
    let s = CGSize { width: w, height: h };
    // SAFETY: as set_pos.
    let v = Cf(unsafe { AXValueCreate(AX_SIZE, &s as *const CGSize as *const c_void) });
    set_attr(e, "AXSize", v.0)
}

// ---------- the mouse ----------

static HELD: Mutex<(bool, bool)> = Mutex::new((false, false));
static LAST_PRESS: Mutex<Option<(bool, f64, f64, f64)>> = Mutex::new(None);

fn now_s() -> f64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

fn cursor() -> CGPoint {
    // SAFETY: a fresh event (released below) only to read the cursor's location.
    unsafe {
        let e = CGEventCreate(null());
        if e.is_null() {
            return CGPoint::default();
        }
        let p = CGEventGetLocation(e);
        CFRelease(e as CFTypeRef);
        p
    }
}

fn post(e: CGEventRef) {
    if e.is_null() {
        return;
    }
    // SAFETY: posts then releases an event we created.
    unsafe {
        CGEventPost(0, e);
        CFRelease(e as CFTypeRef);
    }
}

/// Moves the cursor to a physical pixel; while a button is held it is a drag, so apps see it as one.
fn move_phys(px: i32, py: i32) {
    let ds = displays();
    let (x, y) = macmap::phys_to_pt(&ds, px, py);
    let (left, right) = *HELD.lock().unwrap_or_else(|e| e.into_inner());
    let (kind, button) = if left { (6, 0) } else if right { (7, 1) } else { (5, 0) };
    // SAFETY: creates an event that `post` releases.
    post(unsafe { CGEventCreateMouseEvent(null(), kind, CGPoint { x, y }, button) });
}

fn press(right: bool, down: bool) {
    let at = cursor();
    let count = {
        let mut last = LAST_PRESS.lock().unwrap_or_else(|e| e.into_inner());
        let n = macmap::click_count(*last, right, at.x, at.y, now_s());
        if down {
            *last = Some((right, at.x, at.y, now_s()));
        }
        n
    };
    {
        let mut h = HELD.lock().unwrap_or_else(|e| e.into_inner());
        if right {
            h.1 = down;
        } else {
            h.0 = down;
        }
    }
    let kind = match (right, down) {
        (false, true) => 1,
        (false, false) => 2,
        (true, true) => 3,
        (true, false) => 4,
    };
    // SAFETY: creates an event, sets its click count, and `post` releases it.
    unsafe {
        let e = CGEventCreateMouseEvent(null(), kind, at, right as u32);
        if !e.is_null() {
            CGEventSetIntegerValueField(e, 1, count);
        }
        post(e);
    }
}

/// handscreen.rs's platform on a Mac.
pub mod hs {
    use super::*;

    pub const SUPPORTED: bool = true;

    pub fn ready() -> AppResult<()> {
        if trusted(true) {
            Ok(())
        } else {
            Err(super::super::err(TRUST))
        }
    }

    /// The app window under (x, y) physical px; None over Omnex, the Dock, the menu bar or a full-screen window.
    pub fn window_at(x: i32, y: i32, screens: &[Rect]) -> Option<WinAt> {
        let ds = displays();
        let (px, py) = macmap::phys_to_pt(&ds, x, y);
        let own = std::process::id() as i32;
        let w = cg_windows(None).into_iter().find(|w| w.pid != own && !macmap::shell_owner(&w.owner) && contains(w.b, px, py))?;
        let (i, ax) = info_of(&w, &ds);
        (ax.is_some() && usable(&i, screens)).then(|| WinAt { id: w.id as i64, x: i.rect.x, y: i.rect.y, w: i.rect.w, h: i.rect.h, unsaved: crate::voice3::windows::unsaved(&i.title), browser: is_browser(&i.exe), max: false, title: i.title })
    }

    /// A grab starts. Mac windows have no Windows-style maximized state, so the window just reports where it is.
    pub fn grab(id: i64, _x: i32, _y: i32, _desk: Rect, screens: &[Rect]) -> AppResult<Option<Rect>> {
        Ok(checked(id, screens).ok().map(|(_, i)| i.rect))
    }

    pub fn place(id: i64, r: Rect, size: bool, screens: &[Rect]) -> AppResult<()> {
        let (e, _) = checked(id, screens)?;
        let (x, y, w, h) = macmap::rect_to_pt(&displays(), r);
        ax_err(set_pos(e.0, x, y))?;
        if size {
            // Size, then the position again: a window that was near a screen edge lands where asked.
            ax_err(set_size(e.0, w, h))?;
            ax_err(set_pos(e.0, x, y))?;
        }
        Ok(())
    }

    pub fn minimize(id: i64, back: Option<Rect>, screens: &[Rect]) -> AppResult<()> {
        let (e, _) = checked(id, screens)?;
        if let Some(b) = back {
            let (x, y, _, _) = macmap::rect_to_pt(&displays(), b);
            let _ = set_pos(e.0, x, y);
        }
        // SAFETY: kCFBooleanTrue is a constant that is never released.
        ax_err(set_attr(e.0, "AXMinimized", unsafe { kCFBooleanTrue }))
    }

    /// SendInput-style 0..65535 across the desk (handscreen_input hands these over).
    pub fn move_abs(ax: i32, ay: i32) {
        if let Some(d) = macmap::desk(&displays()) {
            let (px, py) = macmap::from_absolute(d, ax, ay);
            move_phys(px, py);
        }
    }

    pub fn button(down: bool) {
        press(false, down);
    }
}

/// mouse.rs's platform on a Mac.
pub mod ms {
    use super::*;

    pub const SUPPORTED: bool = true;

    pub fn ready() -> AppResult<()> {
        super::hs::ready()
    }

    pub fn virtual_desk() -> Option<Rect> {
        macmap::desk(&displays())
    }

    pub fn move_abs(ax: i32, ay: i32) {
        super::hs::move_abs(ax, ay);
    }

    pub fn button(right: bool, down: bool) {
        press(right, down);
    }

    /// Wheel units (120 a notch, positive = up or right, Windows style) → line scrolls. macOS scrolls left for a
    /// positive horizontal value, so it is turned around.
    pub fn wheel(units: i32, horizontal: bool) {
        let n = (units as f64 / 120.0).round() as i32;
        if n == 0 {
            return;
        }
        // SAFETY: creates an event that `post` releases.
        post(unsafe { if horizontal { CGEventCreateScrollWheelEvent2(null(), 1, 2, 0, -n, 0) } else { CGEventCreateScrollWheelEvent2(null(), 1, 1, n, 0, 0) } });
    }
}

// ---------- voice control's windows (closing with a fist, "close Safari") ----------

pub fn desk_windows() -> Vec<crate::voice3::windows::WinInfo> {
    let own = std::process::id() as i32;
    cg_windows(None)
        .into_iter()
        .filter(|w| !macmap::shell_owner(&w.owner))
        .map(|w| {
            let title = ax_window(w.pid, w.id).and_then(|e| attr(e.0, "AXTitle")).map(|t| string_of(t.0)).filter(|t| !t.trim().is_empty()).unwrap_or_else(|| w.owner.clone());
            crate::voice3::windows::WinInfo { id: w.id as isize, title, exe: macmap::exe_token(&w.owner), pid: w.pid as u32, own: w.pid == own }
        })
        .collect()
}

pub fn desk_foreground() -> Option<crate::voice3::windows::WinInfo> {
    // SAFETY: Create/Copy results are wrapped in Cf; the pid is written into a local.
    let (pid, id) = unsafe {
        let sys = Cf(AXUIElementCreateSystemWide());
        let app = attr(sys.0, "AXFocusedApplication")?;
        let mut pid = 0i32;
        if AXUIElementGetPid(app.0, &mut pid) != 0 {
            return None;
        }
        let win = attr(app.0, "AXFocusedWindow")?;
        (pid, ax_id(win.0)?)
    };
    desk_windows().into_iter().find(|w| w.id == id as isize && w.pid == pid as u32)
}

pub fn desk_exists(id: isize) -> bool {
    !cg_windows(Some(id as u32)).is_empty()
}

fn ax_of(id: isize) -> Result<(Cf, i32), String> {
    let w = cg_windows(Some(id as u32)).into_iter().next().ok_or("That window is gone.")?;
    let e = ax_window(w.pid, w.id).ok_or_else(|| if trusted(false) { "That window can't be reached.".to_string() } else { TRUST.to_string() })?;
    Ok((e, w.pid))
}

/// Like clicking the red close button: the app can still ask to save.
pub fn desk_close(id: isize) -> Result<(), String> {
    let (e, _) = ax_of(id)?;
    let b = attr(e.0, "AXCloseButton").ok_or("That window has no close button.")?;
    if act(b.0, "AXPress") == 0 {
        Ok(())
    } else {
        Err("That window didn't close.".into())
    }
}

pub fn desk_focus(id: isize) -> Result<(), String> {
    let (e, pid) = ax_of(id)?;
    let _ = act(e.0, "AXRaise");
    // SAFETY: the app element is released when `app` drops; kCFBooleanTrue is a constant.
    let app = Cf(unsafe { AXUIElementCreateApplication(pid) });
    let _ = set_attr(app.0, "AXFrontmost", unsafe { kCFBooleanTrue });
    Ok(())
}

/// Windows-style keys to the app in front (Ctrl+S → Command+S; see macmap::mac_keys).
pub fn desk_keys(combo: &[&str]) -> Result<(), String> {
    let (key, flags) = macmap::mac_keys(combo).ok_or("That key combination has no Mac version.")?;
    for down in [true, false] {
        // SAFETY: creates an event, sets its modifiers, and `post` releases it.
        unsafe {
            let e = CGEventCreateKeyboardEvent(null(), key, down as u8);
            if !e.is_null() {
                CGEventSetFlags(e, flags);
            }
            post(e);
        }
    }
    Ok(())
}
