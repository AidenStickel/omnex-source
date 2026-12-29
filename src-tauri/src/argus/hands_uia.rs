//! Argus Hands: reading the window in front with Windows UI Automation (deterministic, preferred over pictures).
//! One walk of the control view (at most `MAX_NODES` elements, `MAX_DEPTH` deep, one cross-process cache request
//! per element) gives each visible control's name, kind, box, automation id, enabled and password flags. The
//! window then plans against that list; a click goes to the box's center with SendInput (hands_input.rs), and a
//! text box can be filled with its Value pattern. Off Windows everything answers "Windows only".

use serde::{Deserialize, Serialize};

pub const MAX_NODES: usize = 600;
pub const MAX_DEPTH: usize = 30;
/// Elements sent to the planner (the most useful first).
pub const MAX_LIST: usize = 160;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Element {
    pub id: usize,
    pub name: String,
    /// "button", "edit", "link"… (UIA control type, short).
    pub kind: String,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub enabled: bool,
    pub password: bool,
    pub aid: String,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub hwnd: isize,
    pub title: String,
    /// The program's full path ("C:\\Windows\\System32\\consent.exe").
    pub exe: String,
    /// The window's box: left, top, width, height (physical px).
    pub rect: [i32; 4],
    /// A Windows permission prompt (UAC) is in front: Argus never touches it.
    pub uac: bool,
    pub elements: Vec<Element>,
}

/// UIA control type ids → short names (Windows' stable numbers).
pub fn kind_name(id: i32) -> &'static str {
    match id {
        50000 => "button",
        50001 => "calendar",
        50002 => "checkbox",
        50003 => "combobox",
        50004 => "edit",
        50005 => "link",
        50006 => "image",
        50007 => "listitem",
        50008 => "list",
        50009 => "menu",
        50010 => "menubar",
        50011 => "menuitem",
        50012 => "progressbar",
        50013 => "radio",
        50014 => "scrollbar",
        50015 => "slider",
        50016 => "spinner",
        50017 => "statusbar",
        50018 => "tab",
        50019 => "tabitem",
        50020 => "text",
        50021 => "toolbar",
        50022 => "tooltip",
        50023 => "tree",
        50024 => "treeitem",
        50025 => "custom",
        50026 => "group",
        50027 => "thumb",
        50028 => "datagrid",
        50029 => "dataitem",
        50030 => "document",
        50031 => "splitbutton",
        50032 => "window",
        50033 => "pane",
        50034 => "header",
        50035 => "headeritem",
        50036 => "table",
        50037 => "titlebar",
        50038 => "separator",
        50039 => "semanticzoom",
        50040 => "appbar",
        _ => "other",
    }
}

/// The Windows permission prompt (UAC): consent.exe, or its title.
pub fn is_uac(exe: &str, title: &str) -> bool {
    let e = exe.replace('/', "\\").to_lowercase();
    e.ends_with("\\consent.exe") || e == "consent.exe" || title.trim().eq_ignore_ascii_case("user account control")
}

/// Keeps controls worth planning with: named or typeable, a real on-screen box, inside the window; buttons, boxes
/// and links first, then the rest, at most `MAX_LIST`. Ids are renumbered 1…n in that order.
pub fn tidy(mut els: Vec<Element>, win: [i32; 4]) -> Vec<Element> {
    let (wx, wy, ww, wh) = (win[0], win[1], win[2], win[3]);
    els.retain(|e| {
        let useful = !e.name.trim().is_empty() || matches!(e.kind.as_str(), "edit" | "combobox" | "checkbox" | "radio");
        let boxed = e.w > 2 && e.h > 2;
        let inside = ww <= 0 || (e.x + e.w > wx && e.y + e.h > wy && e.x < wx + ww && e.y < wy + wh);
        useful && boxed && inside && !matches!(e.kind.as_str(), "scrollbar" | "thumb" | "separator" | "tooltip" | "titlebar" | "pane" | "group" | "window")
    });
    let rank = |k: &str| match k {
        "button" | "splitbutton" | "edit" | "combobox" | "checkbox" | "radio" | "link" | "menuitem" | "tabitem" | "listitem" | "treeitem" | "dataitem" | "hyperlink" => 0,
        "text" | "headeritem" | "image" => 2,
        _ => 1,
    };
    els.sort_by_key(|e| (rank(&e.kind), e.y / 8, e.x));
    els.dedup_by(|a, b| a.name == b.name && a.kind == b.kind && a.x == b.x && a.y == b.y);
    els.truncate(MAX_LIST);
    for (i, e) in els.iter_mut().enumerate() {
        e.id = i + 1;
    }
    els
}

#[cfg(windows)]
mod os {
    use super::*;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::UI::Accessibility::*;
    use windows_sys::Win32::Foundation::{CloseHandle, RECT};
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId};

    pub fn front() -> (isize, String, String, [i32; 4]) {
        // SAFETY: reads the foreground window's handle; no pointers.
        info(unsafe { GetForegroundWindow() } as isize)
    }

    /// Any top-level window's handle, title, program path and box.
    pub fn info(hwnd: isize) -> (isize, String, String, [i32; 4]) {
        unsafe {
            let h = hwnd as windows_sys::Win32::Foundation::HWND;
            let mut buf = [0u16; 512];
            let n = GetWindowTextW(h, buf.as_mut_ptr(), buf.len() as i32);
            let title = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, &mut pid);
            let mut exe = String::new();
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !p.is_null() {
                let mut b = [0u16; 1024];
                let mut len = b.len() as u32;
                if QueryFullProcessImageNameW(p, 0, b.as_mut_ptr(), &mut len) != 0 {
                    exe = String::from_utf16_lossy(&b[..len as usize]);
                }
                CloseHandle(p);
            }
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(h, &mut r);
            (h as isize, title, exe, [r.left, r.top, r.right - r.left, r.bottom - r.top])
        }
    }

    fn uia() -> Result<IUIAutomation, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("UI Automation isn't available: {e}"))
        }
    }

    fn element(e: &IUIAutomationElement) -> Element {
        unsafe {
            let r = e.CachedBoundingRectangle().unwrap_or_default();
            Element {
                id: 0,
                name: e.CachedName().map(|b| b.to_string()).unwrap_or_default().chars().take(80).collect(),
                kind: kind_name(e.CachedControlType().map(|t| t.0).unwrap_or(0)).into(),
                x: r.left,
                y: r.top,
                w: r.right - r.left,
                h: r.bottom - r.top,
                enabled: e.CachedIsEnabled().map(|b| b.as_bool()).unwrap_or(false),
                password: e.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(false),
                aid: e.CachedAutomationId().map(|b| b.to_string()).unwrap_or_default().chars().take(60).collect(),
            }
        }
    }

    /// Every visible control of the window `hwnd` (raw, untidied) with its UIA element.
    fn walk(hwnd: isize) -> Result<Vec<(Element, IUIAutomationElement)>, String> {
        unsafe {
            let a = uia()?;
            let root = a.ElementFromHandle(HWND(hwnd as *mut core::ffi::c_void)).map_err(|e| format!("Couldn't read that window: {e}"))?;
            let cache = a.CreateCacheRequest().map_err(|e| e.to_string())?;
            for p in [UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_BoundingRectanglePropertyId, UIA_AutomationIdPropertyId, UIA_IsEnabledPropertyId, UIA_IsPasswordPropertyId, UIA_IsOffscreenPropertyId] {
                let _ = cache.AddProperty(p);
            }
            let walker = a.ControlViewWalker().map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            let mut queue = std::collections::VecDeque::from([(root, 0usize)]);
            let mut seen = 0usize;
            while let Some((el, depth)) = queue.pop_front() {
                if depth >= MAX_DEPTH {
                    continue;
                }
                let mut child = walker.GetFirstChildElementBuildCache(&el, &cache).ok();
                while let Some(c) = child {
                    seen += 1;
                    if seen > MAX_NODES {
                        return Ok(out);
                    }
                    let off = c.CachedIsOffscreen().map(|b| b.as_bool()).unwrap_or(false);
                    if !off {
                        out.push((element(&c), c.clone()));
                    }
                    let next = walker.GetNextSiblingElementBuildCache(&c, &cache).ok();
                    queue.push_back((c, depth + 1));
                    child = next;
                }
            }
            Ok(out)
        }
    }

    pub fn observe() -> Result<Observation, String> {
        observe_window(front().0)
    }

    /// The controls of any top-level window (Argus brain part 2: "read the Downloads window"), in front or not.
    pub fn observe_window(hwnd: isize) -> Result<Observation, String> {
        let (hwnd, title, exe, rect) = info(hwnd);
        let uac = is_uac(&exe, &title);
        let elements = if uac { vec![] } else { tidy(walk(hwnd)?.into_iter().map(|(e, _)| e).collect(), rect) };
        Ok(Observation { hwnd, title, exe, rect, uac, elements })
    }

    /// Fills a text box by its Value pattern (found by name/kind/box in the window in front). Err when it has none.
    pub fn set_value(target: &Element, text: &str) -> Result<(), String> {
        let (hwnd, ..) = front();
        let all = walk(hwnd)?;
        let (_, el) = all
            .into_iter()
            .filter(|(e, _)| e.kind == target.kind && e.name == target.name && !e.password)
            .min_by_key(|(e, _)| (e.x - target.x).abs() + (e.y - target.y).abs())
            .ok_or("That box isn't there any more.")?;
        unsafe {
            let v: IUIAutomationValuePattern = el.GetCurrentPatternAs(UIA_ValuePatternId).map_err(|_| "That box can't be filled directly.".to_string())?;
            v.SetValue(&windows::core::BSTR::from(text)).map_err(|e| e.to_string())
        }
    }
}

#[cfg(windows)]
pub use os::{front, info, observe, observe_window, set_value};

#[cfg(not(windows))]
pub fn observe() -> Result<Observation, String> {
    Err("Argus can operate apps on Windows for now.".into())
}

#[cfg(not(windows))]
pub fn observe_window(_hwnd: isize) -> Result<Observation, String> {
    Err("Argus can operate apps on Windows for now.".into())
}


#[cfg(not(windows))]
pub fn set_value(_target: &Element, _text: &str) -> Result<(), String> {
    Err("Argus can operate apps on Windows for now.".into())
}

#[cfg(not(windows))]
pub fn info(hwnd: isize) -> (isize, String, String, [i32; 4]) {
    (hwnd, String::new(), String::new(), [0; 4])
}

#[cfg(not(windows))]
pub fn front() -> (isize, String, String, [i32; 4]) {
    (0, String::new(), String::new(), [0; 4])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn el(name: &str, kind: &str, x: i32, y: i32) -> Element {
        Element { id: 0, name: name.into(), kind: kind.into(), x, y, w: 80, h: 24, enabled: true, password: false, aid: String::new() }
    }

    #[test]
    fn control_types_and_the_permission_prompt() {
        assert_eq!(kind_name(50000), "button");
        assert_eq!(kind_name(50004), "edit");
        assert_eq!(kind_name(1), "other");
        assert!(is_uac(r"C:\Windows\System32\consent.exe", ""));
        assert!(is_uac("", "User Account Control"));
        assert!(!is_uac(r"C:\Program Files\App\app.exe", "Settings"));
    }

    #[test]
    fn the_list_keeps_useful_visible_controls_buttons_first() {
        let win = [0, 0, 1000, 800];
        let mut off = el("Far away", "button", 2000, 10);
        off.w = 50;
        let list = tidy(vec![el("Title", "text", 10, 10), el("", "pane", 0, 0), el("Save", "button", 500, 700), off, el("", "edit", 10, 100), el("", "image", 5, 5)], win);
        let names: Vec<(&str, &str)> = list.iter().map(|e| (e.name.as_str(), e.kind.as_str())).collect();
        assert_eq!(names, vec![("", "edit"), ("Save", "button"), ("Title", "text")], "typeable boxes stay even without a name; off-window and nameless panes go");
        assert_eq!(list.iter().map(|e| e.id).collect::<Vec<_>>(), vec![1, 2, 3]);
    }
}
