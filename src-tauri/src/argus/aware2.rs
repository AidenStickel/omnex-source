//! Argus brain part 2, Task 6: awareness for "this" and "that": the clipboard's text, the selected text, recent
//! files, and a light glance at the window in front (its title and its top controls, read with UI Automation).
//! All local, nothing saved; the brain adds it to the note next to the owner's words (never the system prompt).
//! - Selected text: UI Automation's text selection; else a quiet Ctrl+C with the clipboard put back afterwards
//!   (never in a terminal, where Ctrl+C stops a program, and never in a password box).
//! - Nothing is read while a game or full-screen program is in front.

use serde_json::{json, Value};

/// Programs where Ctrl+C would stop something.
pub fn is_terminal(exe: &str) -> bool {
    let e = exe.rsplit(['\\', '/']).next().unwrap_or(exe).to_lowercase();
    ["windowsterminal.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "conhost.exe", "wezterm-gui.exe", "alacritty.exe", "mintty.exe", "bash.exe", "wsl.exe", "openconsole.exe"].contains(&e.as_str())
}

/// The newest names in a folder of shortcuts (Windows' Recent folder), ".lnk" dropped, at most `n`.
pub fn recent_names(mut items: Vec<(String, i64)>, n: usize) -> Vec<String> {
    items.retain(|(name, _)| name.to_lowercase().ends_with(".lnk") && !crate::voice3::windows::blocked(name));
    items.sort_by_key(|x| std::cmp::Reverse(x.1));
    items.into_iter().map(|(name, _)| name[..name.len() - 4].to_string()).filter(|n| !n.trim().is_empty()).take(n).collect()
}

fn recent_files(n: usize) -> Vec<String> {
    let Some(app) = std::env::var_os("APPDATA") else { return vec![] };
    let dir = std::path::PathBuf::from(app).join("Microsoft").join("Windows").join("Recent");
    let items = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| {
                    let t = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
                    (e.file_name().to_string_lossy().to_string(), t)
                })
                .collect()
        })
        .unwrap_or_default();
    recent_names(items, n)
}

#[cfg(windows)]
mod os {
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::UI::Accessibility::*;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_UNICODETEXT: u32 = 13;

    pub fn clipboard_text() -> Option<String> {
        // SAFETY: the clipboard is opened and closed here; the locked memory is read up to its NUL, then unlocked.
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return None;
            }
            let h = GetClipboardData(CF_UNICODETEXT);
            let mut out = None;
            if !h.is_null() {
                let p = GlobalLock(h) as *const u16;
                if !p.is_null() {
                    let mut len = 0usize;
                    while len < 2_000_000 && *p.add(len) != 0 {
                        len += 1;
                    }
                    out = Some(String::from_utf16_lossy(std::slice::from_raw_parts(p, len)));
                    GlobalUnlock(h);
                }
            }
            CloseClipboard();
            out
        }
    }

    pub fn set_clipboard_text(text: &str) -> bool {
        let wide: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
        // SAFETY: a moveable block sized for the text is filled, then handed to the clipboard (which owns it after).
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return false;
            }
            EmptyClipboard();
            let h = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2);
            let mut ok = false;
            if !h.is_null() {
                let p = GlobalLock(h) as *mut u16;
                if !p.is_null() {
                    std::ptr::copy_nonoverlapping(wide.as_ptr(), p, wide.len());
                    GlobalUnlock(h);
                    ok = !SetClipboardData(CF_UNICODETEXT, h).is_null();
                }
            }
            CloseClipboard();
            ok
        }
    }

    /// The focused control's selected text by UI Automation: Ok(None) when it has no text selection to give,
    /// Err when it's a password box.
    pub fn uia_selection() -> Result<Option<String>, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let a: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| e.to_string())?;
            let el = a.GetFocusedElement().map_err(|e| e.to_string())?;
            if el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false) {
                return Err("That's a password box.".into());
            }
            let Ok(tp) = el.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId) else { return Ok(None) };
            let Ok(sel) = tp.GetSelection() else { return Ok(None) };
            let mut out = String::new();
            for i in 0..sel.Length().unwrap_or(0) {
                if let Ok(r) = sel.GetElement(i) {
                    out.push_str(&r.GetText(8000).map(|b| b.to_string()).unwrap_or_default());
                }
            }
            Ok((!out.trim().is_empty()).then_some(out))
        }
    }
}

/// The selected text in the window in front (UI Automation, else a quiet copy), at most 4,000 characters.
#[cfg(windows)]
pub fn selected_text() -> Result<String, String> {
    if let Some(t) = os::uia_selection()? {
        return Ok(t.chars().take(4000).collect());
    }
    let (_, _, exe, _) = super::hands_uia::front();
    if is_terminal(&exe) {
        return Err("Select it and say \"read the clipboard\": copying in a terminal could stop what's running.".into());
    }
    let before = os::clipboard_text();
    let keys = super::hands_input::parse_combo("ctrl+c")?;
    super::hands_input::os::keys(&keys)?;
    std::thread::sleep(std::time::Duration::from_millis(180));
    let got = os::clipboard_text().unwrap_or_default();
    if let Some(b) = before.as_deref() {
        os::set_clipboard_text(b);
    }
    if got.trim().is_empty() || before.as_deref() == Some(got.as_str()) {
        return Err("Nothing is selected.".into());
    }
    Ok(got.chars().take(4000).collect())
}

#[cfg(not(windows))]
pub fn selected_text() -> Result<String, String> {
    Err("Reading the selection works on Windows for now.".into())
}

fn clipboard() -> String {
    #[cfg(windows)]
    {
        os::clipboard_text().unwrap_or_default().chars().take(4000).collect()
    }
    #[cfg(not(windows))]
    {
        String::new()
    }
}

/// The front window's title, program and its first named controls (UI Automation's own order: buttons, boxes and
/// links first), for the always-on screen summary.
fn glance() -> Result<Value, String> {
    let o = super::hands_uia::observe()?;
    let names: Vec<String> = o.elements.iter().filter(|e| !e.name.trim().is_empty() && !e.password).map(|e| e.name.chars().take(40).collect()).take(12).collect();
    let exe = o.exe.rsplit(['\\', '/']).next().unwrap_or("").to_string();
    Ok(json!({ "title": o.title, "exe": exe, "names": names, "uac": o.uac }))
}

/// One awareness request (blocking).
pub fn aware(op: &str, a: &Value) -> Result<Value, String> {
    match op {
        "clipboard" => Ok(json!({ "text": clipboard() })),
        "selection" => Ok(json!({ "text": selected_text()? })),
        "recent" => Ok(json!({ "files": recent_files(a.get("n").and_then(|x| x.as_u64()).unwrap_or(10).min(30) as usize) })),
        "glance" => glance(),
        _ => Err("Unknown awareness request.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminals_never_get_a_quiet_copy() {
        assert!(is_terminal(r"C:\Program Files\WindowsApps\Microsoft.WindowsTerminal\WindowsTerminal.exe"));
        assert!(is_terminal("powershell.exe"));
        assert!(!is_terminal(r"C:\Program Files\Google\Chrome\Application\chrome.exe"));
    }

    #[test]
    fn recent_files_newest_first_without_shortcut_endings() {
        let got = recent_names(vec![("old.docx.lnk".into(), 1), ("new.pdf.lnk".into(), 9), ("desktop.ini".into(), 99), ("EverBetter plan.lnk".into(), 50), ("mid.txt.lnk".into(), 5)], 2);
        assert_eq!(got, vec!["new.pdf".to_string(), "mid.txt".to_string()]);
    }
}
