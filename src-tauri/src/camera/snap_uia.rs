//! Camera: snap to buttons, the Windows reader. Finds the top-level window under a point (Omnex's click-through
//! overlays, like the cursor ring and the glowing hands, are looked under) and reads the controls of that window
//! that lie in a box around the point with UI Automation: one cached request per element (kind, box, enabled,
//! off-screen, name and automation id), a branch whose box misses the region isn't walked, and at most
//! `max_nodes` elements are visited. One `Reader` is made per thread and kept (making it is the slow part).
#![cfg(windows)]

use windows::Win32::Foundation::HWND as WHWND;
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::UI::Accessibility::*;
use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT};
use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use super::mouse::Rect;

/// A top-level window: its handle, box, whether it has a title bar, its program's path, title and whether it is
/// Omnex's own.
#[derive(Clone, Debug)]
pub struct Win {
    pub hwnd: isize,
    pub rect: Rect,
    pub caption: bool,
    pub exe: String,
    pub title: String,
    pub own: bool,
}

fn exe_of(pid: u32) -> String {
    // SAFETY: a query-only process handle, closed below; the buffer outlives the call.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return String::new();
        }
        let mut buf = [0u16; 520];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0;
        CloseHandle(h);
        if ok {
            String::from_utf16_lossy(&buf[..len as usize])
        } else {
            String::new()
        }
    }
}

/// The window's facts, and whether a point may land on it (visible, not minimized or cloaked, not click-through).
fn win(h: HWND, with_exe: bool) -> Option<(Win, bool)> {
    // SAFETY: plain Win32 reads on a window handle; each fails safely if the window closed, and every pointer is to
    // a local that outlives the call.
    unsafe {
        if h.is_null() || IsWindow(h) == 0 {
            return None;
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(h, &mut r) == 0 {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        let style = GetWindowLongW(h, GWL_STYLE) as u32;
        let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        let mut cloak = 0u32;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut cloak as *mut u32 as *mut _, 4);
        let mut t = [0u16; 256];
        let n = GetWindowTextW(h, t.as_mut_ptr(), t.len() as i32);
        let hit = IsWindowVisible(h) != 0 && IsIconic(h) == 0 && cloak == 0 && ex & WS_EX_TRANSPARENT == 0;
        let w = Win {
            hwnd: h as isize,
            rect: Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top },
            caption: style & WS_CAPTION == WS_CAPTION,
            exe: if with_exe { exe_of(pid) } else { String::new() },
            title: String::from_utf16_lossy(&t[..n.max(0) as usize]),
            own: pid == std::process::id(),
        };
        Some((w, hit))
    }
}

/// Omnex's own overlays (cursor ring, companion, glowing hands): looked under, never read.
fn overlay(w: &Win) -> bool {
    w.own && (crate::companion::play::own_title(&w.title) || w.title == super::handscreen::OVERLAY_TITLE)
}

struct Find {
    x: i32,
    y: i32,
    found: HWND,
}

unsafe extern "system" fn first_under(h: HWND, lp: LPARAM) -> i32 {
    // SAFETY: lp is the &mut Find passed to EnumWindows below, alive for the whole enumeration.
    let f = unsafe { &mut *(lp as *mut Find) };
    let Some((w, hit)) = win(h, false) else { return 1 };
    let r = w.rect;
    if !hit || overlay(&w) || f.x < r.x || f.y < r.y || f.x >= r.x + r.w || f.y >= r.y + r.h {
        return 1;
    }
    f.found = h;
    0
}

/// The top-level window under (x, y). Omnex's main window counts (its buttons snap too); its overlays don't.
pub fn under(x: i32, y: i32) -> Option<Win> {
    // SAFETY: WindowFromPoint and GetAncestor take plain values and return a handle (or null).
    let root = unsafe { GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT) };
    match win(root, true) {
        Some((w, true)) if !overlay(&w) => Some(w),
        _ => {
            let mut f = Find { x, y, found: std::ptr::null_mut() };
            // SAFETY: the callback only reads windows and writes through the pointer to `f`, which outlives the call.
            unsafe { EnumWindows(Some(first_under), &mut f as *mut Find as LPARAM) };
            win(f.found, true).map(|(w, _)| w)
        }
    }
}

/// The window in front.
pub fn foreground() -> Option<Win> {
    // SAFETY: returns a handle (or null); no pointers.
    win(unsafe { GetForegroundWindow() }, true).map(|(w, _)| w)
}

/// One control found near the point.
#[derive(Clone, Debug)]
pub struct Found {
    pub kind: &'static str,
    /// A close button ("Close", "Close tab", automation id "Close"): never a snap target.
    pub close: bool,
    pub enabled: bool,
    pub rect: Rect,
}

/// A close button by its name or automation id.
pub fn close_button(kind: &str, name: &str, aid: &str) -> bool {
    let n = name.trim().to_lowercase();
    kind == "button" && (aid.eq_ignore_ascii_case("close") || n == "close" || n.starts_with("close ") || n == "x" || n == "\u{d7}")
}

fn hits(a: Rect, b: Rect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/// The part of `a` inside `b` (empty when they don't meet).
pub fn clip(a: Rect, b: Rect) -> Rect {
    let (x0, y0) = (a.x.max(b.x), a.y.max(b.y));
    let (x1, y1) = ((a.x + a.w).min(b.x + b.w), (a.y + a.h).min(b.y + b.h));
    Rect { x: x0, y: y0, w: (x1 - x0).max(0), h: (y1 - y0).max(0) }
}

/// UI Automation on this thread, with the cached request and the control view walker made once.
pub struct Reader {
    a: IUIAutomation,
    cache: IUIAutomationCacheRequest,
    walker: IUIAutomationTreeWalker,
}

impl Reader {
    pub fn new() -> Result<Reader, String> {
        // SAFETY: COM set up for this thread (multithreaded), then plain UI Automation object creation.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let a: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("UI Automation isn't available: {e}"))?;
            let cache = a.CreateCacheRequest().map_err(|e| e.to_string())?;
            for p in [UIA_ControlTypePropertyId, UIA_BoundingRectanglePropertyId, UIA_IsEnabledPropertyId, UIA_IsOffscreenPropertyId, UIA_NamePropertyId, UIA_AutomationIdPropertyId] {
                let _ = cache.AddProperty(p);
            }
            let walker = a.ControlViewWalker().map_err(|e| e.to_string())?;
            Ok(Reader { a, cache, walker })
        }
    }

    /// The controls of window `hwnd` whose box meets `region`, at most `max_out`; and how many elements were visited.
    /// (Starting from the element under the cursor instead visited more in Chrome: 601 against 218, measured.)
    pub fn near(&self, hwnd: isize, region: Rect, max_nodes: usize, max_out: usize) -> (Vec<Found>, usize) {
        let mut out = Vec::new();
        let mut seen = 0usize;
        // SAFETY: UI Automation reads through the cached request; every element is reference counted by the crate.
        unsafe {
            let Ok(root) = self.a.ElementFromHandleBuildCache(WHWND(hwnd as *mut core::ffi::c_void), &self.cache) else { return (out, 0) };
            let mut queue = std::collections::VecDeque::from([(root, 0usize)]);
            while let Some((el, depth)) = queue.pop_front() {
                if depth >= 40 {
                    continue;
                }
                let mut child = self.walker.GetFirstChildElementBuildCache(&el, &self.cache).ok();
                while let Some(c) = child {
                    seen += 1;
                    if seen > max_nodes || out.len() >= max_out {
                        return (out, seen);
                    }
                    let next = self.walker.GetNextSiblingElementBuildCache(&c, &self.cache).ok();
                    if !c.CachedIsOffscreen().map(|b| b.as_bool()).unwrap_or(false) {
                        let r = c.CachedBoundingRectangle().unwrap_or_default();
                        let rect = Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top };
                        let empty = rect.w <= 0 || rect.h <= 0;
                        if empty || hits(rect, region) {
                            let kind = crate::argus::hands_uia::kind_name(c.CachedControlType().map(|t| t.0).unwrap_or(0));
                            if !empty && super::snap::snap_kind(kind).is_some() {
                                let name = c.CachedName().map(|b| b.to_string()).unwrap_or_default();
                                let aid = c.CachedAutomationId().map(|b| b.to_string()).unwrap_or_default();
                                out.push(Found { kind, close: close_button(kind, &name, &aid), enabled: c.CachedIsEnabled().map(|b| b.as_bool()).unwrap_or(false), rect });
                            }
                            queue.push_back((c, depth + 1));
                        }
                    }
                    child = next;
                }
            }
        }
        (out, seen)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_buttons_are_told_apart() {
        assert!(close_button("button", "Close", ""));
        assert!(close_button("button", "Close tab", ""));
        assert!(close_button("button", "", "Close"));
        assert!(!close_button("button", "Closed captions", ""));
        assert!(!close_button("link", "Close", ""), "only buttons");
        assert!(!close_button("button", "Save", ""));
    }

    #[test]
    fn the_read_box_stays_inside_the_window() {
        let win = Rect { x: 0, y: 0, w: 800, h: 600 };
        assert_eq!(clip(Rect { x: -100, y: 500, w: 280, h: 280 }, win), Rect { x: 0, y: 500, w: 180, h: 100 });
        assert_eq!(clip(Rect { x: 900, y: 0, w: 50, h: 50 }, win).w, 0);
    }

    /// Reads the controls around the real cursor 30 times and prints the time a read takes (read only; run with
    /// `cargo test read_speed -- --ignored --nocapture` on a desktop).
    #[test]
    #[ignore]
    fn read_speed_at_the_cursor() {
        let mut p = POINT { x: 0, y: 0 };
        // SAFETY: writes the cursor position into a local.
        unsafe { GetCursorPos(&mut p) };
        let r = Reader::new().unwrap();
        let w = under(p.x, p.y).expect("a window under the cursor");
        let region = clip(Rect { x: p.x - 140, y: p.y - 140, w: 280, h: 280 }, w.rect);
        let t0 = std::time::Instant::now();
        let mut last = (0, 0);
        for _ in 0..30 {
            let (f, seen) = r.near(w.hwnd, region, 400, 150);
            last = (f.len(), seen);
        }
        let ms = t0.elapsed().as_secs_f64() * 1000.0 / 30.0;
        let exe = super::super::snap::app_stem(&w.exe);
        println!("{exe}: {} controls, {} visited, {ms:.1} ms a read", last.0, last.1);
    }
}
