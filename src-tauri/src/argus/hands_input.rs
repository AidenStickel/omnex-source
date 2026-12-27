//! Argus Hands: the mouse and keyboard (Windows SendInput, the same API as the hands-free mouse in camera/mouse.rs
//! and voice control's keys in pc.rs). Key names are parsed by a plain function with tests; the sending is
//! Windows-only. Every move remembers where it put the cursor so the stop watcher (hands.rs) can tell the owner's
//! fling to a corner from Argus's own moves.

/// A key Argus may press: its Windows virtual-key code.
pub type Vk = u16;

/// Key names → virtual-key codes (stable Windows numbers, so this table also builds on other systems).
pub fn vk_of(name: &str) -> Option<Vk> {
    let n = name.trim().to_lowercase();
    Some(match n.as_str() {
        "ctrl" | "control" => 0x11,
        "shift" => 0x10,
        "alt" => 0x12,
        "win" | "windows" | "super" => 0x5B,
        "enter" | "return" => 0x0D,
        "escape" | "esc" => 0x1B,
        "tab" => 0x09,
        "space" => 0x20,
        "backspace" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        "up" => 0x26,
        "down" => 0x28,
        "left" => 0x25,
        "right" => 0x27,
        "printscreen" | "prtsc" | "print" => 0x2C,
        "apps" | "menu" => 0x5D,
        _ => {
            if let Some(f) = n.strip_prefix('f').and_then(|d| d.parse::<u16>().ok()).filter(|d| (1..=24).contains(d)) {
                return Some(0x70 + f - 1);
            }
            let mut ch = n.chars();
            match (ch.next(), ch.next()) {
                (Some(c), None) if c.is_ascii_alphanumeric() => c.to_ascii_uppercase() as u16,
                _ => return None,
            }
        }
    })
}

/// "ctrl+shift+m" → codes, at most 4 keys. Refuses Win+R (Run box), Win+X (power menu) and Win+L like pc.rs, and
/// Ctrl+Alt+Del.
pub fn parse_combo(combo: &str) -> Result<Vec<Vk>, String> {
    let names: Vec<String> = combo.split('+').map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    if names.is_empty() || names.len() > 4 {
        return Err("One shortcut at a time, like ctrl+s.".into());
    }
    let codes = names.iter().map(|k| vk_of(k).ok_or_else(|| format!("“{k}” isn't a key Argus can press."))).collect::<Result<Vec<_>, _>>()?;
    let has = |v: Vk| codes.contains(&v);
    // Win+R, Win+X and Win+L themselves (Win+Alt+R is Game Bar's record key, so that one is fine).
    if codes.len() == 2 && has(0x5B) && (has(b'R' as u16) || has(b'X' as u16) || has(b'L' as u16)) {
        return Err("Argus doesn't open the Run box, the power menu or lock the PC with keys.".into());
    }
    if has(0x11) && has(0x12) && has(0x2E) {
        return Err("Argus doesn't press Ctrl+Alt+Delete.".into());
    }
    Ok(codes)
}

/// Is this combo a delete (Delete, Shift+Delete, Ctrl+D in Explorer)? Hard limit: never on its own.
pub fn is_delete_combo(codes: &[Vk]) -> bool {
    codes.contains(&0x2E) || (codes.contains(&0x11) && codes.contains(&(b'D' as u16)) && codes.len() == 2)
}

#[cfg(windows)]
pub mod os {
    use std::sync::Mutex;

    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use super::Vk;

    /// Where Argus last put the cursor (the stop watcher ignores it).
    pub static LAST_MOVE: Mutex<Option<(i32, i32)>> = Mutex::new(None);

    fn send(inputs: &[INPUT]) -> Result<(), String> {
        let n = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
        if n as usize == inputs.len() { Ok(()) } else { Err("Windows blocked the input (an admin window may be in front).".into()) }
    }

    fn mouse(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: i32) -> INPUT {
        INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }

    fn key(vk: Vk, up: bool) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
    }

    fn unicode(c: u16, up: bool) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: 0, wScan: c, dwFlags: KEYEVENTF_UNICODE | if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } }
    }

    pub fn cursor() -> Option<(i32, i32)> {
        let mut p = POINT { x: 0, y: 0 };
        (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x, p.y))
    }

    pub fn desk() -> crate::camera::mouse::Rect {
        unsafe { crate::camera::mouse::Rect { x: GetSystemMetrics(SM_XVIRTUALSCREEN), y: GetSystemMetrics(SM_YVIRTUALSCREEN), w: GetSystemMetrics(SM_CXVIRTUALSCREEN), h: GetSystemMetrics(SM_CYVIRTUALSCREEN) } }
    }

    pub fn move_to(x: i32, y: i32) -> Result<(), String> {
        let (ax, ay) = crate::camera::mouse::to_absolute(desk(), x, y);
        *LAST_MOVE.lock().unwrap_or_else(|e| e.into_inner()) = Some((x, y));
        send(&[mouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, ax, ay, 0)])
    }

    pub fn click(x: i32, y: i32, right: bool, double: bool) -> Result<(), String> {
        move_to(x, y)?;
        std::thread::sleep(std::time::Duration::from_millis(40));
        let (d, u) = if right { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
        let one = [mouse(d, 0, 0, 0), mouse(u, 0, 0, 0)];
        send(&one)?;
        if double {
            std::thread::sleep(std::time::Duration::from_millis(60));
            send(&one)?;
        }
        Ok(())
    }

    pub fn scroll(units: i32) -> Result<(), String> {
        send(&[mouse(MOUSEEVENTF_WHEEL, 0, 0, units)])
    }

    pub fn keys(codes: &[Vk]) -> Result<(), String> {
        let mut v: Vec<INPUT> = codes.iter().map(|c| key(*c, false)).collect();
        v.extend(codes.iter().rev().map(|c| key(*c, true)));
        send(&v)
    }

    pub fn type_text(text: &str) -> Result<(), String> {
        let mut v = Vec::new();
        for c in text.encode_utf16() {
            if c == u16::from(b'\n') {
                v.push(key(0x0D, false));
                v.push(key(0x0D, true));
            } else if c != u16::from(b'\r') {
                v.push(unicode(c, false));
                v.push(unicode(c, true));
            }
        }
        send(&v)
    }

    /// Is this key down right now (the stop watcher's Esc)?
    pub fn key_down(vk: Vk) -> bool {
        (unsafe { GetAsyncKeyState(vk as i32) } as u16 & 0x8000) != 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_names_and_shortcuts() {
        assert_eq!(parse_combo("ctrl+shift+m"), Ok(vec![0x11, 0x10, b'M' as u16]));
        assert_eq!(parse_combo("Win + Alt + G"), Ok(vec![0x5B, 0x12, b'G' as u16]));
        assert_eq!(parse_combo("win+alt+printscreen"), Ok(vec![0x5B, 0x12, 0x2C]));
        assert_eq!(parse_combo("f2"), Ok(vec![0x71]));
        assert!(parse_combo("ctrl+banana").is_err());
        assert!(parse_combo("").is_err());
        assert!(parse_combo("a+b+c+d+e").is_err());
    }

    #[test]
    fn dangerous_shortcuts_are_refused() {
        assert!(parse_combo("win+r").is_err(), "the Run box");
        assert!(parse_combo("win+x").is_err(), "the power menu");
        assert!(parse_combo("win+l").is_err(), "locking");
        assert!(parse_combo("win+alt+r").is_ok(), "Game Bar's record key");
        assert!(parse_combo("ctrl+alt+delete").is_err());
        assert!(is_delete_combo(&parse_combo("shift+delete").unwrap()));
        assert!(is_delete_combo(&parse_combo("ctrl+d").unwrap()));
        assert!(!is_delete_combo(&parse_combo("ctrl+shift+d").unwrap()), "Discord's deafen is not a delete");
    }
}
