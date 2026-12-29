//! The full HUD lives behind app windows, like a live wallpaper (owner, 2026-12-28: "it still covers windows and
//! tabs, i wanted it in background"). On Windows the HUD window is parented to the desktop's WorkerW window, the one
//! behind the desktop icons that wallpaper apps draw into (Progman is asked to make it with message 0x052C). If no
//! WorkerW turns up, the window goes to the bottom of the stack instead. It never takes focus and lets clicks through.
//! "Edit the HUD" brings it to the front and takes clicks, so its pieces can be moved; "done" sends it back.
//! Only in edit mode it can take the keyboard too, so a web page or folder can be typed into "Add to HUD".
//! On a Mac and on Linux it is kept below normal windows (Tauri's always-on-bottom).

use tauri::WebviewWindow;

use crate::error::{AppError, AppResult};

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::Invalid(e.to_string())
}

/// Where the window went: "desktop" (behind the icons), "bottom" (bottom of the stack) or "front" (edit mode).
pub type Layer = &'static str;

/// The window's spot inside a parent that covers the virtual screen (WorkerW does): its own position minus the
/// virtual screen's top-left.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn inside_desktop(pos: (i32, i32), virtual_origin: (i32, i32)) -> (i32, i32) {
    (pos.0 - virtual_origin.0, pos.1 - virtual_origin.1)
}

/// Behind every app window. `pos`/`size`: the window's place in physical pixels.
pub fn to_background(win: &WebviewWindow, pos: (i32, i32), size: (u32, u32)) -> AppResult<Layer> {
    let _ = win.set_focusable(false);
    let _ = win.set_always_on_top(false);
    let _ = win.set_ignore_cursor_events(true);
    #[cfg(windows)]
    {
        let hwnd = win.hwnd().map_err(err)?.0 as windows_sys::Win32::Foundation::HWND;
        if let Some(layer) = win32::behind_icons(hwnd, pos, size) {
            return Ok(layer);
        }
    }
    let _ = (pos, size);
    win.set_always_on_bottom(true).map_err(err)?;
    Ok("bottom")
}

/// On top and taking clicks, for "edit the HUD".
pub fn to_front(win: &WebviewWindow, pos: (i32, i32), size: (u32, u32)) -> AppResult<Layer> {
    #[cfg(windows)]
    {
        let hwnd = win.hwnd().map_err(err)?.0 as windows_sys::Win32::Foundation::HWND;
        win32::detach(hwnd, pos, size);
    }
    let _ = (pos, size);
    let _ = win.set_always_on_bottom(false);
    win.set_always_on_top(true).map_err(err)?;
    win.set_ignore_cursor_events(false).map_err(err)?;
    // Typing into "Add to HUD" (argus brain part 2, Task 10): focusable only while editing.
    let _ = win.set_focusable(true);
    Ok("front")
}

#[cfg(windows)]
mod win32 {
    use std::ptr::null;

    use windows_sys::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetSystemMetrics, GetWindowLongPtrW, SendMessageTimeoutW, SetParent, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_BOTTOM, SMTO_NORMAL,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    use super::Layer;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// The WorkerW that holds the wallpaper layer, made by Progman on request.
    fn worker_w() -> HWND {
        // SAFETY: looks up the shell's own desktop windows by class name; strings live for the calls.
        unsafe {
            let progman = FindWindowW(wide("Progman").as_ptr(), null());
            if progman.is_null() {
                return std::ptr::null_mut();
            }
            let mut res = 0usize;
            SendMessageTimeoutW(progman, 0x052C, 0xD as WPARAM, 0x1 as LPARAM, SMTO_NORMAL, 1000, &mut res);
            let mut found: HWND = std::ptr::null_mut();
            unsafe extern "system" fn each(top: HWND, out: LPARAM) -> i32 {
                // SAFETY: `out` is the &mut HWND passed to EnumWindows below, alive for the whole call.
                unsafe {
                    let view = FindWindowExW(top, std::ptr::null_mut(), wide("SHELLDLL_DefView").as_ptr(), null());
                    if !view.is_null() {
                        // The WorkerW right after the one holding the icons.
                        *(out as *mut HWND) = FindWindowExW(std::ptr::null_mut(), top, wide("WorkerW").as_ptr(), null());
                    }
                }
                1
            }
            EnumWindows(Some(each), &mut found as *mut HWND as LPARAM);
            if found.is_null() {
                // Newer Windows 11: the WorkerW is a child of Progman.
                found = FindWindowExW(progman, std::ptr::null_mut(), wide("WorkerW").as_ptr(), null());
            }
            found
        }
    }

    fn quiet(hwnd: HWND) {
        // SAFETY: changes the HUD's own window styles.
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) as isize);
        }
    }

    pub fn behind_icons(hwnd: HWND, pos: (i32, i32), size: (u32, u32)) -> Option<Layer> {
        quiet(hwnd);
        let w = worker_w();
        // SAFETY: moves the HUD's own window into the desktop layer (or to the bottom of the stack).
        unsafe {
            if !w.is_null() && !SetParent(hwnd, w).is_null() {
                let (x, y) = super::inside_desktop(pos, (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN)));
                SetWindowPos(hwnd, std::ptr::null_mut(), x, y, size.0 as i32, size.1 as i32, SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW);
                return Some("desktop");
            }
            SetWindowPos(hwnd, HWND_BOTTOM, pos.0, pos.1, size.0 as i32, size.1 as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
        Some("bottom")
    }

    pub fn detach(hwnd: HWND, pos: (i32, i32), size: (u32, u32)) {
        // SAFETY: takes the HUD's own window back out of the desktop layer and lets it take the keyboard.
        unsafe {
            SetParent(hwnd, std::ptr::null_mut());
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex & !(WS_EX_NOACTIVATE as isize));
            SetWindowPos(hwnd, std::ptr::null_mut(), pos.0, pos.1, size.0 as i32, size.1 as i32, SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spot_inside_the_desktop_window() {
        // Four monitors in a row starting at -1920: the HUD's window covers them all, at the desktop's top-left.
        assert_eq!(inside_desktop((-1920, 0), (-1920, 0)), (0, 0));
        assert_eq!(inside_desktop((0, 0), (-1920, 0)), (1920, 0));
        assert_eq!(inside_desktop((0, -1440), (0, -1440)), (0, 0));
    }
}
