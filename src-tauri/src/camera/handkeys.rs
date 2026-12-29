//! Camera: the hands on update's extra mouse and key steps (src/lib/camera/handsplus/*), sent through
//! `handscreen_input` with an op word so no new command is registered: "right" (a right-click at x, y that snaps to
//! the control there), "rright" (no snap), "wheel:<lines>" and "zoom:<steps>" (Ctrl + wheel) at x, y (x < 0: where
//! the cursor is), "keys:<combo>" (press and let go), "keydown:<combo>" / "keyup:<combo>" (Alt-Tab held while you
//! pick). Only while hands on screen or mouse mode is armed; key names go through Argus's own parser (it refuses
//! Win+R, Win+X, Win+L and Ctrl+Alt+Delete). Windows only for now; elsewhere these ops say so.
#![cfg_attr(not(windows), allow(dead_code))]

use tauri::AppHandle;

use super::err;
use crate::error::AppResult;

#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Right { snap: bool },
    Wheel(f64),
    Zoom(i32),
    Keys(Vec<u16>),
    KeyDown(Vec<u16>),
    KeyUp(Vec<u16>),
}

/// The op words this module answers (anything else is hands on screen's own).
pub fn owns(op: &str) -> bool {
    op == "right" || op == "rright" || ["wheel:", "zoom:", "keys:", "keydown:", "keyup:"].iter().any(|p| op.starts_with(p))
}

/// The op word → what to do (None: not one of ours, or a number / key combo that doesn't read).
pub fn parse(op: &str) -> Option<Op> {
    let combo = |s: &str| crate::argus::hands_input::parse_combo(s).ok();
    match op {
        "right" => return Some(Op::Right { snap: true }),
        "rright" => return Some(Op::Right { snap: false }),
        _ => {}
    }
    let (word, arg) = op.split_once(':')?;
    match word {
        "wheel" => arg.parse::<f64>().ok().filter(|v| v.is_finite() && *v != 0.0).map(|v| Op::Wheel(v.clamp(-10.0, 10.0))),
        "zoom" => arg.parse::<i32>().ok().filter(|v| *v != 0).map(|v| Op::Zoom(v.clamp(-10, 10))),
        "keys" => combo(arg).map(Op::Keys),
        "keydown" => combo(arg).map(Op::KeyDown),
        "keyup" => combo(arg).map(Op::KeyUp),
        _ => None,
    }
}

/// Runs one op (blocking parts off the main thread).
pub async fn input(app: &AppHandle, op: &str, x: i32, y: i32) -> AppResult<()> {
    if !(super::handscreen::armed() || super::mouse::is_armed()) {
        return Err(err("Hands on is off."));
    }
    let what = parse(op).ok_or_else(|| err("Unknown hands action."))?;
    run(app, what, x, y).await
}

#[cfg(windows)]
async fn run(app: &AppHandle, what: Op, x: i32, y: i32) -> AppResult<()> {
    let d = super::mouse::desk(app).ok_or_else(|| err("No screen found."))?;
    let at = (x >= 0 || y >= 0).then_some((x, y));
    let at = match (&what, at) {
        (Op::Right { snap: true }, Some((x, y))) => {
            let sc = super::handscreen::screens(app);
            Some(tauri::async_runtime::spawn_blocking(move || super::snap_live::tap(x, y, &sc, Some(d))).await.unwrap_or((x, y)))
        }
        (_, a) => a,
    };
    if let Some((px, py)) = at {
        let (ax, ay) = super::mouse::to_absolute(d, px, py);
        os::move_abs(ax, ay);
    }
    match what {
        Op::Right { .. } => os::right_click(),
        Op::Wheel(lines) => os::wheel(super::mouse::wheel_units(lines)),
        Op::Zoom(steps) => os::zoom(steps),
        Op::Keys(k) => os::keys(&k, true, true),
        Op::KeyDown(k) => os::keys(&k, true, false),
        Op::KeyUp(k) => os::keys(&k, false, true),
    }
    Ok(())
}

#[cfg(not(windows))]
async fn run(_app: &AppHandle, _what: Op, _x: i32, _y: i32) -> AppResult<()> {
    Err(err("This hands action works on Windows for now."))
}

#[cfg(windows)]
mod os {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;

    fn send(inputs: &[INPUT]) {
        // SAFETY: a slice of fully built INPUT structs, its length and the struct size.
        unsafe {
            SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        }
    }

    fn mouse(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: i32) -> INPUT {
        INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }

    fn key(vk: u16, up: bool) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
    }

    pub fn move_abs(ax: i32, ay: i32) {
        send(&[mouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, ax, ay, 0)]);
    }

    pub fn right_click() {
        send(&[mouse(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0), mouse(MOUSEEVENTF_RIGHTUP, 0, 0, 0)]);
    }

    pub fn wheel(units: i32) {
        if units != 0 {
            send(&[mouse(MOUSEEVENTF_WHEEL, 0, 0, units)]);
        }
    }

    /// Ctrl held for the wheel notches (zoom in most apps), then let go.
    pub fn zoom(steps: i32) {
        let mut v = vec![key(0x11, false)];
        for _ in 0..steps.unsigned_abs() {
            v.push(mouse(MOUSEEVENTF_WHEEL, 0, 0, if steps > 0 { 120 } else { -120 }));
        }
        v.push(key(0x11, true));
        send(&v);
    }

    /// Keys down in order and / or up in reverse order.
    pub fn keys(k: &[u16], down: bool, up: bool) {
        let mut v = Vec::new();
        if down {
            v.extend(k.iter().map(|&c| key(c, false)));
        }
        if up {
            v.extend(k.iter().rev().map(|&c| key(c, true)));
        }
        send(&v);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn op_words_read() {
        assert!(owns("right") && owns("zoom:2") && owns("keydown:alt") && !owns("click") && !owns("down"));
        assert_eq!(parse("right"), Some(Op::Right { snap: true }));
        assert_eq!(parse("rright"), Some(Op::Right { snap: false }));
        assert_eq!(parse("wheel:-2.5"), Some(Op::Wheel(-2.5)));
        assert_eq!(parse("wheel:99"), Some(Op::Wheel(10.0)));
        assert_eq!(parse("zoom:-3"), Some(Op::Zoom(-3)));
        assert_eq!(parse("keys:ctrl+c"), Some(Op::Keys(vec![0x11, b'C' as u16])));
        assert_eq!(parse("keydown:alt"), Some(Op::KeyDown(vec![0x12])));
        assert_eq!(parse("keyup:alt"), Some(Op::KeyUp(vec![0x12])));
        assert_eq!(parse("keys:win+ctrl+right"), Some(Op::Keys(vec![0x5B, 0x11, 0x27])));
    }

    #[test]
    fn bad_and_dangerous_ops_are_refused() {
        for op in ["wheel:", "wheel:x", "wheel:0", "zoom:0", "zoom:1.5", "keys:", "keys:win+r", "keys:ctrl+alt+delete", "keys:a+b+c+d+e", "nope:1", "right:"] {
            assert_eq!(parse(op), None, "{op}");
        }
    }
}
