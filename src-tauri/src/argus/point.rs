//! Argus brain part 2, Task 7: pointing + voice. "What's that", "close this", "put that there": the app passes the
//! screen point the owner points at (the pointing hand with hands on screen, else the mouse cursor) and this finds
//! the window and the control there (UI Automation), closes that window the polite way (it asks itself about
//! unsaved work), or moves it so its middle lands on the second point (its old place is returned for undo).
//! Never the desktop, the taskbar, Omnex's own windows or anything named EverBetter.

use serde_json::{json, Value};

/// Shell windows that are never moved or closed.
pub fn shell_class(class: &str) -> bool {
    ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow"].contains(&class)
}

/// Where a window of size (w, h) goes so its middle is at (x, y), kept inside the monitor box.
pub fn centered(w: i32, h: i32, x: i32, y: i32, mon: [i32; 4]) -> (i32, i32) {
    let nx = (x - w / 2).clamp(mon[0], (mon[0] + mon[2] - w).max(mon[0]));
    let ny = (y - h / 2).clamp(mon[1], (mon[1] + mon[3] - h).max(mon[1]));
    (nx, ny)
}

#[cfg(windows)]
mod os {
    use windows::Win32::Foundation::POINT as WPOINT;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::UI::Accessibility::*;
    use windows_sys::Win32::Foundation::{HWND, POINT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetAncestor, GetClassNameW, IsZoomed, SetWindowPos, ShowWindow, WindowFromPoint, GA_ROOT, SWP_NOACTIVATE, SWP_NOZORDER, SW_RESTORE};

    pub fn root_at(x: i32, y: i32) -> (isize, String) {
        // SAFETY: plain window lookups at a point; the class name buffer lives for the call.
        unsafe {
            let h = GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT);
            let mut buf = [0u16; 128];
            let n = GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32);
            (h as isize, String::from_utf16_lossy(&buf[..n.max(0) as usize]))
        }
    }

    pub fn element_at(x: i32, y: i32) -> (String, String) {
        // SAFETY: plain UI Automation reads of the element under the point.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(a) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER) else { return (String::new(), String::new()) };
            let Ok(e) = a.ElementFromPoint(WPOINT { x, y }) else { return (String::new(), String::new()) };
            if e.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false) {
                return ("a password box".into(), "edit".into());
            }
            let name = e.CurrentName().map(|b| b.to_string()).unwrap_or_default().chars().take(80).collect();
            (name, crate::argus::hands_uia::kind_name(e.CurrentControlType().map(|t| t.0).unwrap_or(0)).to_string())
        }
    }

    pub fn place(id: isize, x: i32, y: i32, w: i32, h: i32) -> Result<(), String> {
        // SAFETY: moves a top-level window by its handle; it keeps its z-order and focus.
        unsafe {
            let hwnd = id as HWND;
            if IsZoomed(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            if SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE) == 0 {
                return Err("Windows didn't let me move that window.".into());
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
fn window_at(x: i32, y: i32) -> Result<(isize, String, String, [i32; 4]), String> {
    let (id, class) = os::root_at(x, y);
    let (id, title, exe, rect) = super::hands_uia::info(id);
    if id == 0 || shell_class(&class) || exe.to_lowercase().ends_with("omnex.exe") || crate::voice3::windows::blocked(&title) || crate::voice3::windows::blocked(&exe) {
        return Err("There's no window there I can work with.".into());
    }
    Ok((id, title, exe, rect))
}

fn xy(a: &Value, k: &str) -> Option<(i32, i32)> {
    let p = a.get(k)?;
    Some((p.get(0)?.as_f64()? as i32, p.get(1)?.as_f64()? as i32))
}

/// One pointing request (blocking).
#[cfg(windows)]
pub fn point(op: &str, a: &Value) -> Result<Value, String> {
    let at = xy(a, "at").or_else(super::hands_input::os::cursor).ok_or("I can't tell where you're pointing.")?;
    match op {
        "what" => {
            let (name, kind) = os::element_at(at.0, at.1);
            let win = window_at(at.0, at.1).ok();
            Ok(json!({ "name": name, "kind": kind, "title": win.as_ref().map(|w| w.1.clone()).unwrap_or_default(), "exe": win.as_ref().map(|w| w.2.rsplit(['\\', '/']).next().unwrap_or("").to_string()).unwrap_or_default(), "at": [at.0, at.1] }))
        }
        "close" => {
            use crate::voice3::windows::Desk;
            let (id, title, ..) = window_at(at.0, at.1)?;
            crate::voice3::windows::desk().close(id)?;
            Ok(json!({ "title": title }))
        }
        "move" => {
            let to = xy(a, "to").ok_or("Where to?")?;
            let (id, title, _, r) = window_at(at.0, at.1)?;
            let m = xcap::Monitor::from_point(to.0, to.1).map_err(|e| e.to_string())?;
            let mon = [m.x().unwrap_or(0), m.y().unwrap_or(0), m.width().unwrap_or(0) as i32, m.height().unwrap_or(0) as i32];
            let (w, h) = (r[2].min(mon[2]), r[3].min(mon[3]));
            let (nx, ny) = centered(w, h, to.0, to.1, mon);
            os::place(id, nx, ny, w, h)?;
            Ok(json!({ "id": id, "title": title, "old": r }))
        }
        "place" => {
            let id = a.get("id").and_then(|x| x.as_i64()).ok_or("Which window?")? as isize;
            let r: Vec<i32> = a.get("rect").and_then(|x| x.as_array()).map(|v| v.iter().filter_map(|n| n.as_i64().map(|n| n as i32)).collect()).unwrap_or_default();
            if r.len() != 4 {
                return Err("Where to?".into());
            }
            os::place(id, r[0], r[1], r[2], r[3])?;
            Ok(json!({ "ok": true }))
        }
        _ => Err("Unknown pointing request.".into()),
    }
}

#[cfg(not(windows))]
pub fn point(_op: &str, a: &Value) -> Result<Value, String> {
    let _ = xy(a, "at");
    Err("Pointing works on Windows for now.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_moved_window_stays_on_its_monitor() {
        let mon = [1920, 0, 1920, 1080];
        assert_eq!(centered(800, 600, 2880, 540, mon), (2480, 240));
        assert_eq!(centered(800, 600, 1930, 10, mon), (1920, 0), "pushed inside the left and top edges");
        assert_eq!(centered(800, 600, 3830, 1070, mon), (3040, 480));
        assert!(shell_class("Shell_TrayWnd") && !shell_class("Chrome_WidgetWin_1"));
        assert_eq!(xy(&json!({"at": [10.6, 20.2]}), "at"), Some((10, 20)));
    }
}
