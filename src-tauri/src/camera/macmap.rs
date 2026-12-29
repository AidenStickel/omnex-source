//! Hands on screen on a Mac: the plain math, with no macOS calls, so it is tested on every OS (owner, 2026-12-28:
//! "I absolutely want hands on mode to work on mac"). The Omnex side works in physical pixels, the way Tauri reports
//! monitors (a display's points times its scale). macOS moves windows and the mouse in points (global, top-left of
//! the main display). The macOS calls themselves are in mac.rs.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use super::mouse::{union, Rect};

/// One display: its bounds in points and its scale (2.0 on a Retina screen).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Display {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub scale: f64,
}

impl Display {
    fn s(&self) -> f64 {
        if self.scale.is_finite() && self.scale >= 0.5 {
            self.scale
        } else {
            1.0
        }
    }
    /// The display in physical pixels, the same numbers Tauri gives for this monitor.
    pub fn phys(&self) -> Rect {
        let s = self.s();
        Rect { x: (self.x * s).round() as i32, y: (self.y * s).round() as i32, w: (self.w * s).round() as i32, h: (self.h * s).round() as i32 }
    }
    fn has_pt(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
}

fn has(r: Rect, x: i32, y: i32) -> bool {
    x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
}

/// The scale at a physical pixel: the display holding it, else the first display (the main one), else 1.
pub fn scale_at_phys(ds: &[Display], px: i32, py: i32) -> f64 {
    ds.iter().find(|d| has(d.phys(), px, py)).or(ds.first()).map_or(1.0, |d| d.s())
}

/// The scale at a point in points.
pub fn scale_at_pt(ds: &[Display], x: f64, y: f64) -> f64 {
    ds.iter().find(|d| d.has_pt(x, y)).or(ds.first()).map_or(1.0, |d| d.s())
}

/// A physical pixel → points.
pub fn phys_to_pt(ds: &[Display], px: i32, py: i32) -> (f64, f64) {
    let s = scale_at_phys(ds, px, py);
    (px as f64 / s, py as f64 / s)
}

/// A physical rect → points (x, y, w, h), at the scale of the display under its middle.
pub fn rect_to_pt(ds: &[Display], r: Rect) -> (f64, f64, f64, f64) {
    let s = scale_at_phys(ds, r.x + r.w / 2, r.y + r.h / 2);
    (r.x as f64 / s, r.y as f64 / s, r.w as f64 / s, r.h as f64 / s)
}

/// A rect in points → physical pixels, at the scale of the display under its middle.
pub fn rect_to_phys(ds: &[Display], x: f64, y: f64, w: f64, h: f64) -> Rect {
    let s = scale_at_pt(ds, x + w / 2.0, y + h / 2.0);
    Rect { x: (x * s).round() as i32, y: (y * s).round() as i32, w: (w * s).round() as i32, h: (h * s).round() as i32 }
}

/// Every display together, in physical pixels (the "virtual desktop" the hands map across).
pub fn desk(ds: &[Display]) -> Option<Rect> {
    union(&ds.iter().map(Display::phys).collect::<Vec<_>>())
}

/// The other way of mouse::to_absolute: SendInput's 0..65535 across the desk → a physical pixel.
pub fn from_absolute(d: Rect, ax: i32, ay: i32) -> (i32, i32) {
    let one = |a: i32, o: i32, size: i32| -> i32 {
        if size <= 1 {
            return o;
        }
        o + ((a.clamp(0, 65535) as i64 * (size as i64 - 1) + 32767) / 65535) as i32
    };
    (one(ax, d.x, d.w), one(ay, d.y, d.h))
}

/// A Mac app name → the short name Windows would use (browsers are recognized by it; the EverBetter limit reads it).
pub fn exe_token(owner: &str) -> String {
    let o = owner.trim().to_lowercase();
    let mapped = match o.as_str() {
        "google chrome" | "google chrome beta" | "google chrome canary" => "chrome",
        "microsoft edge" | "microsoft edge beta" => "msedge",
        "brave browser" => "brave",
        "zen browser" | "zen" => "zen",
        "firefox" | "firefox developer edition" | "firefox nightly" => "firefox",
        _ => return o,
    };
    mapped.to_string()
}

/// Mac system surfaces a hand never grabs: the Dock, the menu bar, Control Center, notifications, Spotlight and more.
pub const SHELL_OWNERS: &[&str] = &["Dock", "Window Server", "SystemUIServer", "Control Center", "Notification Center", "Spotlight", "Wallpaper", "loginwindow", "Screenshot", "TextInputMenuAgent", "WindowManager"];

pub fn shell_owner(owner: &str) -> bool {
    SHELL_OWNERS.iter().any(|s| s.eq_ignore_ascii_case(owner))
}

pub const CMD: u64 = 0x0010_0000;
pub const SHIFT: u64 = 0x0002_0000;
pub const CTRL: u64 = 0x0004_0000;
pub const ALT: u64 = 0x0008_0000;

fn key_code(k: &str) -> Option<u16> {
    let letters = "asdfhgzxcv_bqweryt";
    if k.len() == 1 {
        let c = k.chars().next()?;
        if let Some(i) = letters.find(c).filter(|_| c != '_') {
            return Some(i as u16);
        }
        let more = [('o', 31), ('u', 32), ('i', 34), ('p', 35), ('l', 37), ('j', 38), ('k', 40), ('n', 45), ('m', 46), ('1', 18), ('2', 19), ('3', 20), ('4', 21), ('6', 22), ('5', 23), ('9', 25), ('7', 26), ('8', 28), ('0', 29)];
        return more.iter().find(|(m, _)| *m == c).map(|(_, v)| *v);
    }
    Some(match k {
        "enter" | "return" => 36,
        "tab" => 48,
        "space" => 49,
        "backspace" | "delete" => 51,
        "esc" | "escape" => 53,
        "f4" => 118,
        "left" => 123,
        "right" => 124,
        "down" => 125,
        "up" => 126,
        _ => return None,
    })
}

/// Windows-style keys → a Mac key code and modifier flags. Ctrl means Command on a Mac (Ctrl+S saves). Alt+N
/// ("Don't Save" in a Windows dialog) is Command+Delete. None: no Mac version (Win+Left snaps on Windows only).
pub fn mac_keys(combo: &[&str]) -> Option<(u16, u64)> {
    let low: Vec<String> = combo.iter().map(|k| k.trim().to_lowercase()).collect();
    if low == ["alt", "n"] {
        return Some((51, CMD));
    }
    let (mut flags, mut key) = (0u64, None);
    for k in &low {
        match k.as_str() {
            "ctrl" | "control" | "cmd" | "command" => flags |= CMD,
            "shift" => flags |= SHIFT,
            "alt" | "option" => flags |= ALT,
            "macctrl" => flags |= CTRL,
            "win" | "windows" | "super" => return None,
            other => {
                if key.is_some() {
                    return None;
                }
                key = Some(key_code(other)?);
            }
        }
    }
    key.map(|k| (k, flags))
}

/// A click's count for macOS: 2 when it follows a click of the same button within 0.5 s and 5 points (a double
/// click), else 1. `prev` is (right button, x, y, seconds) of the last press.
pub fn click_count(prev: Option<(bool, f64, f64, f64)>, right: bool, x: f64, y: f64, t: f64) -> i64 {
    match prev {
        Some((r, px, py, pt)) if r == right && (t - pt) >= 0.0 && (t - pt) <= 0.5 && (x - px).abs() <= 5.0 && (y - py).abs() <= 5.0 => 2,
        _ => 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn retina_plus_external() -> Vec<Display> {
        // A 1440x900-point Retina laptop (main) and a 1920x1080 external screen to its right at scale 1.
        vec![Display { x: 0.0, y: 0.0, w: 1440.0, h: 900.0, scale: 2.0 }, Display { x: 1440.0, y: 0.0, w: 1920.0, h: 1080.0, scale: 1.0 }]
    }

    #[test]
    fn displays_match_tauri_physical_numbers() {
        let ds = retina_plus_external();
        assert_eq!(ds[0].phys(), Rect { x: 0, y: 0, w: 2880, h: 1800 });
        assert_eq!(ds[1].phys(), Rect { x: 1440, y: 0, w: 1920, h: 1080 });
        assert_eq!(desk(&ds[..1]), Some(Rect { x: 0, y: 0, w: 2880, h: 1800 }));
        let bad = Display { x: 0.0, y: 0.0, w: 100.0, h: 100.0, scale: f64::NAN };
        assert_eq!(bad.phys(), Rect { x: 0, y: 0, w: 100, h: 100 });
    }

    #[test]
    fn pixels_and_points_round_trip_on_retina() {
        let ds = retina_plus_external();
        assert_eq!(phys_to_pt(&ds, 1440, 900), (720.0, 450.0));
        assert_eq!(rect_to_pt(&ds, Rect { x: 200, y: 100, w: 1600, h: 1000 }), (100.0, 50.0, 800.0, 500.0));
        assert_eq!(rect_to_phys(&ds, 100.0, 50.0, 800.0, 500.0), Rect { x: 200, y: 100, w: 1600, h: 1000 });
        // A window on the external screen keeps scale 1.
        assert_eq!(rect_to_phys(&ds, 1600.0, 100.0, 400.0, 300.0), Rect { x: 1600, y: 100, w: 400, h: 300 });
        // No displays: scale 1.
        assert_eq!(phys_to_pt(&[], 10, 20), (10.0, 20.0));
    }

    #[test]
    fn absolute_inverts_to_absolute() {
        let d = Rect { x: 0, y: 0, w: 2880, h: 1800 };
        for (px, py) in [(0, 0), (1440, 900), (2879, 1799), (17, 1203)] {
            let (ax, ay) = super::super::mouse::to_absolute(d, px, py);
            let (bx, by) = from_absolute(d, ax, ay);
            assert!((bx - px).abs() <= 1 && (by - py).abs() <= 1, "{px},{py} came back as {bx},{by}");
        }
        assert_eq!(from_absolute(Rect { x: 5, y: 5, w: 1, h: 1 }, 40000, 40000), (5, 5));
    }

    #[test]
    fn mac_app_names_become_windows_style_names() {
        assert_eq!(exe_token("Google Chrome"), "chrome");
        assert_eq!(exe_token("Microsoft Edge"), "msedge");
        assert_eq!(exe_token("Brave Browser"), "brave");
        assert_eq!(exe_token("Safari"), "safari");
        assert_eq!(exe_token("EverBetter Notes"), "everbetter notes");
        assert!(super::super::handscreen::is_browser(&exe_token("Google Chrome")));
        assert!(super::super::handscreen::is_browser(&exe_token("Safari")));
        assert!(shell_owner("Dock") && shell_owner("control center") && !shell_owner("Finder"));
    }

    #[test]
    fn windows_keys_map_to_mac_keys() {
        assert_eq!(mac_keys(&["ctrl", "s"]), Some((1, CMD)));
        assert_eq!(mac_keys(&["alt", "n"]), Some((51, CMD)));
        assert_eq!(mac_keys(&["ctrl", "shift", "t"]), Some((17, CMD | SHIFT)));
        assert_eq!(mac_keys(&["enter"]), Some((36, 0)));
        assert_eq!(mac_keys(&["win", "left"]), None);
        assert_eq!(mac_keys(&["ctrl", "s", "a"]), None);
        assert_eq!(mac_keys(&["ctrl"]), None);
        assert_eq!(mac_keys(&["ctrl", "nope"]), None);
    }

    #[test]
    fn double_clicks_need_the_same_button_soon_and_close() {
        assert_eq!(click_count(None, false, 10.0, 10.0, 1.0), 1);
        assert_eq!(click_count(Some((false, 10.0, 10.0, 1.0)), false, 12.0, 11.0, 1.3), 2);
        assert_eq!(click_count(Some((false, 10.0, 10.0, 1.0)), false, 12.0, 11.0, 1.7), 1);
        assert_eq!(click_count(Some((true, 10.0, 10.0, 1.0)), false, 10.0, 10.0, 1.1), 1);
        assert_eq!(click_count(Some((false, 10.0, 10.0, 1.0)), false, 30.0, 10.0, 1.1), 1);
    }
}
