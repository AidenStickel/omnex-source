//! Camera: hands on screen snaps a window (src/lib/camera/handscreen/snapzone.ts decides when): full screen on a
//! given monitor, half or a quarter of it, or back to its normal size. Moving a window with SetWindowPos skips
//! Windows' own drag-to-the-top maximize, so the hands ask for it here: the window is put on the target monitor
//! first (Windows maximizes a window on the monitor it is mostly on), then maximized; halves and quarters restore a
//! maximized window first and allow for the invisible resize border Windows 10 and 11 draw around it.
//! Same checks as every other hands action (handscreen.rs): never Omnex, the shell, a full-screen game or a blocked
//! window. Mac: halves, quarters and full screen are plain moves and resizes (no maximized state there); restore
//! does nothing. Linux: not supported yet.
#![cfg_attr(not(windows), allow(dead_code))]

use tauri::AppHandle;

use super::mouse::Rect;
use crate::error::AppResult;

/// A snap: "max", "left", "right", "tl", "tr", "bl", "br" (inside `area`) or "restore".
pub fn snap_rect(area: Rect, how: &str) -> Option<Rect> {
    let (hw, hh) = (area.w / 2, area.h / 2);
    let (l, r) = ((area.x, hw), (area.x + hw, area.w - hw));
    let (t, b, full) = ((area.y, hh), (area.y + hh, area.h - hh), (area.y, area.h));
    let at = |(x, w): (i32, i32), (y, h): (i32, i32)| Some(Rect { x, y, w, h });
    match how {
        "max" => Some(area),
        "left" => at(l, full),
        "right" => at(r, full),
        "tl" => at(l, t),
        "tr" => at(r, t),
        "bl" => at(l, b),
        "br" => at(r, b),
        _ => None,
    }
}

/// Where a window sits on a monitor before it is maximized there (what restoring it later gives back): where it is
/// when its middle is already on that monitor, else centered on it; never bigger than the monitor.
pub fn normal_in(area: Rect, r: Rect) -> Rect {
    let w = r.w.clamp(1, area.w.max(1));
    let h = r.h.clamp(1, area.h.max(1));
    let (cx, cy) = (r.x + r.w / 2, r.y + r.h / 2);
    let on = cx >= area.x && cx < area.x + area.w && cy >= area.y && cy < area.y + area.h;
    let (x, y) = if on { (r.x, r.y) } else { (area.x + (area.w - w) / 2, area.y + (area.h - h) / 2) };
    Rect { x: x.clamp(area.x, area.x + area.w - w), y: y.clamp(area.y, area.y + area.h - h), w, h }
}

/// The rect to ask for so the visible frame lands on `target`: `outer` is the window's rect, `frame` what is drawn
/// (the difference is the invisible resize border, 0 to 16 px a side).
pub fn with_frame(target: Rect, outer: Rect, frame: Rect) -> Rect {
    let m = |v: i32| v.clamp(0, 16);
    let (l, t) = (m(frame.x - outer.x), m(frame.y - outer.y));
    let (r, b) = (m(outer.x + outer.w - frame.x - frame.w), m(outer.y + outer.h - frame.y - frame.h));
    Rect { x: target.x - l, y: target.y - t, w: target.w + l + r, h: target.h + t + b }
}

/// Snaps a window: `how` as in `snap_rect`, or "restore"; `area` is the monitor's work area (physical px).
#[tauri::command]
pub async fn handscreen_snap(app: AppHandle, id: i64, how: String, area: Option<[i32; 4]>) -> AppResult<()> {
    let sc = super::handscreen::screens(&app);
    let area = area.map(|a| Rect { x: a[0], y: a[1], w: a[2], h: a[3] }).filter(|a| a.w > 0 && a.h > 0);
    if how != "restore" && area.is_none() {
        return Err(super::err("Which monitor? It's not known."));
    }
    tauri::async_runtime::spawn_blocking(move || platform::snap(id, &how, area, &sc)).await.map_err(|e| super::err(e.to_string()))?
}

#[cfg(windows)]
mod platform {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use super::{normal_in, snap_rect, with_frame, Rect};
    use crate::camera::handscreen::platform::{denied, handle};
    use crate::error::AppResult;

    fn rect(r: RECT) -> Rect {
        Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
    }

    pub fn snap(id: i64, how: &str, area: Option<Rect>, screens: &[Rect]) -> AppResult<()> {
        let h = handle(id, screens)?;
        let flags = SWP_NOZORDER | SWP_NOACTIVATE;
        // SAFETY: plain Win32 calls on a checked window handle; every pointer is to a local that outlives the call.
        unsafe {
            let max = IsZoomed(h) != 0;
            if how == "restore" {
                if max {
                    ShowWindow(h, SW_RESTORE);
                }
                return Ok(());
            }
            let a = area.ok_or_else(denied)?;
            let target = snap_rect(a, how).ok_or_else(|| super::super::err("Unknown snap."))?;
            let mut outer = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(h, &mut outer);
            let now = rect(outer);
            if how == "max" {
                let (cx, cy) = (now.x + now.w / 2, now.y + now.h / 2);
                if max && cx >= a.x && cx < a.x + a.w && cy >= a.y && cy < a.y + a.h {
                    return Ok(());
                }
                if max {
                    ShowWindow(h, SW_RESTORE);
                    GetWindowRect(h, &mut outer);
                }
                let n = normal_in(a, rect(outer));
                if SetWindowPos(h, std::ptr::null_mut(), n.x, n.y, n.w, n.h, flags) == 0 {
                    return Err(denied());
                }
                ShowWindow(h, SW_MAXIMIZE);
                return Ok(());
            }
            if max {
                ShowWindow(h, SW_RESTORE);
                GetWindowRect(h, &mut outer);
            }
            let mut frame = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            let got = DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut frame as *mut RECT as *mut _, std::mem::size_of::<RECT>() as u32) == 0;
            let r = if got { with_frame(target, rect(outer), rect(frame)) } else { target };
            if SetWindowPos(h, std::ptr::null_mut(), r.x, r.y, r.w, r.h, flags) == 0 {
                return Err(denied());
            }
            Ok(())
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{snap_rect, Rect};
    use crate::error::AppResult;

    pub fn snap(id: i64, how: &str, area: Option<Rect>, screens: &[Rect]) -> AppResult<()> {
        match area.and_then(|a| snap_rect(a, how)) {
            Some(r) => crate::camera::mac::hs::place(id, r, true, screens),
            None => Ok(()),
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::Rect;
    use crate::error::AppResult;

    pub fn snap(_id: i64, _how: &str, _area: Option<Rect>, _s: &[Rect]) -> AppResult<()> {
        Err(super::super::err(super::super::handscreen::NOT_SUPPORTED))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MON: Rect = Rect { x: 1920, y: 0, w: 1920, h: 1040 };

    #[test]
    fn halves_and_quarters_split_the_work_area() {
        assert_eq!(snap_rect(MON, "max"), Some(MON));
        assert_eq!(snap_rect(MON, "left"), Some(Rect { x: 1920, y: 0, w: 960, h: 1040 }));
        assert_eq!(snap_rect(MON, "right"), Some(Rect { x: 2880, y: 0, w: 960, h: 1040 }));
        assert_eq!(snap_rect(MON, "tl"), Some(Rect { x: 1920, y: 0, w: 960, h: 520 }));
        assert_eq!(snap_rect(MON, "br"), Some(Rect { x: 2880, y: 520, w: 960, h: 520 }));
        // An odd width: the two halves still cover it exactly.
        let odd = Rect { x: 0, y: 0, w: 1001, h: 801 };
        let (l, r) = (snap_rect(odd, "left").unwrap(), snap_rect(odd, "right").unwrap());
        assert_eq!(l.w + r.w, 1001);
        assert_eq!(r.x, l.x + l.w);
        assert_eq!(snap_rect(MON, "restore"), None);
        assert_eq!(snap_rect(MON, "sideways"), None);
    }

    #[test]
    fn a_window_is_put_on_the_target_monitor_before_maximizing() {
        // Already there: stays where it is (that is where restoring brings it back).
        let here = Rect { x: 2100, y: 100, w: 800, h: 600 };
        assert_eq!(normal_in(MON, here), here);
        // On another monitor: centered on the target.
        let r = normal_in(MON, Rect { x: 100, y: 100, w: 800, h: 600 });
        assert_eq!(r, Rect { x: 1920 + 560, y: 220, w: 800, h: 600 });
        // Bigger than the monitor: shrunk to fit on it.
        let big = normal_in(MON, Rect { x: -500, y: -50, w: 5000, h: 2000 });
        assert_eq!(big, MON);
        // Its middle on the monitor but hanging over the edge: pulled on.
        assert_eq!(normal_in(MON, Rect { x: 3500, y: 700, w: 600, h: 400 }), Rect { x: 3240, y: 640, w: 600, h: 400 });
    }

    #[test]
    fn the_invisible_border_is_allowed_for() {
        let outer = Rect { x: 93, y: 100, w: 814, h: 607 };
        let frame = Rect { x: 100, y: 100, w: 800, h: 600 };
        let t = Rect { x: 0, y: 0, w: 960, h: 1040 };
        assert_eq!(with_frame(t, outer, frame), Rect { x: -7, y: 0, w: 974, h: 1047 });
        // No border, or nonsense from a broken window: as asked, within 16 px.
        assert_eq!(with_frame(t, frame, frame), t);
        let wild = with_frame(t, Rect { x: 0, y: 0, w: 2000, h: 2000 }, frame);
        assert!(wild.x >= -16 && wild.w <= t.w + 32);
    }
}
