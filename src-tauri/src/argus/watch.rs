//! Argus brain part 2, Task 8: "Argus, watch me do this". While watching, the owner's own clicks and keys are
//! noted (low-level Windows hooks; Argus's own injected input is ignored) as steps BY NAME: the app that came to the
//! front, the control clicked (UI Automation at the click), the text typed into a named box, and shortcuts. The app
//! names the steps ("call it …") and keeps them as a skill that replays through the screen abilities, so a moved
//! button is found again by its name.
//! Never recorded: anything typed into a password box or a field named like one (passwords, PINs, card numbers,
//! codes), or in a window that looks like a sign-in or payment page. Nothing is saved here; at most 10 minutes and
//! 200 steps, then it stops by itself.

use serde::Serialize;

pub const MAX_STEPS: usize = 200;
pub const MAX_SECS: u64 = 600;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// "app" | "click" | "type" | "keys".
    pub kind: String,
    /// The app, the control's name, or the box typed into.
    pub name: String,
    pub role: String,
    pub window: String,
    pub text: String,
    pub keys: String,
}

/// What happened, already resolved to names (the hook thread does the looking up).
pub enum Ev {
    App(String),
    Click { name: String, kind: String, window: String },
    /// A key went down. `field`: the focused box's name and whether it's secret, looked up when typing starts.
    Key { vk: u32, field: Option<(String, bool)> },
    /// A key came up (modifiers).
    Up(u32),
}

const SECRET: &[&str] = &["password", "passcode", "passphrase", "pin", "cvv", "cvc", "security code", "card number", "credit card", "one time code", "verification code", "2fa", "ssn"];
const SIGN_IN: &[&str] = &["sign in", "log in", "login", "password", "checkout", "payment", "bank"];

fn has(hay: &str, list: &[&str]) -> bool {
    let h = format!(" {} ", hay.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" "));
    list.iter().any(|w| h.contains(&format!(" {w} ")))
}

/// A box Argus must never record typing in.
pub fn secret_field(name: &str, password: bool, window: &str) -> bool {
    password || has(name, SECRET) || has(window, SIGN_IN)
}

/// US keyboard: the character a key types, with or without Shift.
pub fn char_of(vk: u32, shift: bool) -> Option<char> {
    const DIGITS: &str = ")!@#$%^&*(";
    let c = match vk {
        0x41..=0x5A => char::from_u32(vk + if shift { 0 } else { 32 })?,
        0x30..=0x39 if shift => DIGITS.chars().nth((vk - 0x30) as usize)?,
        0x30..=0x39 => char::from_u32(vk)?,
        0x60..=0x69 => char::from_u32(vk - 0x30)?,
        0x20 => ' ',
        _ => {
            let (a, b) = match vk {
                0xBA => (';', ':'),
                0xBB => ('=', '+'),
                0xBC => (',', '<'),
                0xBD => ('-', '_'),
                0xBE => ('.', '>'),
                0xBF => ('/', '?'),
                0xC0 => ('`', '~'),
                0xDB => ('[', '{'),
                0xDC => ('\\', '|'),
                0xDD => (']', '}'),
                0xDE => ('\'', '"'),
                _ => return None,
            };
            if shift { b } else { a }
        }
    };
    Some(c)
}

/// Keys recorded by name (for shortcuts and Enter / Tab / arrows).
pub fn key_name(vk: u32) -> Option<String> {
    Some(match vk {
        0x0D => "enter".into(),
        0x09 => "tab".into(),
        0x1B => "escape".into(),
        0x2E => "delete".into(),
        0x25 => "left".into(),
        0x26 => "up".into(),
        0x27 => "right".into(),
        0x28 => "down".into(),
        0x24 => "home".into(),
        0x23 => "end".into(),
        0x21 => "pageup".into(),
        0x22 => "pagedown".into(),
        0x70..=0x7B => format!("f{}", vk - 0x6F),
        _ => char_of(vk, false).filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_string())?,
    })
}

fn modifier(vk: u32) -> Option<usize> {
    match vk {
        0x10 | 0xA0 | 0xA1 => Some(0), // shift
        0x11 | 0xA2 | 0xA3 => Some(1), // ctrl
        0x12 | 0xA4 | 0xA5 => Some(2), // alt
        0x5B | 0x5C => Some(3),        // win
        _ => None,
    }
}

/// Turns events into steps. Pure: the tests feed it events.
#[derive(Default)]
pub struct Rec {
    pub steps: Vec<Step>,
    /// Typing that was left out (secret boxes) or clicks on things without a name.
    pub skipped: u32,
    buf: String,
    into: String,
    secret: bool,
    window: String,
    mods: [bool; 4],
}

impl Rec {
    fn push(&mut self, s: Step) {
        if self.steps.len() < MAX_STEPS {
            self.steps.push(s);
        }
    }

    /// Typing so far becomes one step (never a secret box's).
    pub fn flush(&mut self) {
        if !self.buf.is_empty() {
            if self.secret {
                self.skipped += 1;
            } else {
                let s = Step { kind: "type".into(), name: self.into.clone(), window: self.window.clone(), text: std::mem::take(&mut self.buf), ..Default::default() };
                self.push(s);
            }
        }
        self.buf.clear();
        self.secret = false;
    }

    /// True when the next key would start typing (the hook thread then looks up the focused box).
    pub fn starts_typing(&self, vk: u32) -> bool {
        self.buf.is_empty() && !self.mods[1] && !self.mods[2] && !self.mods[3] && char_of(vk, false).is_some()
    }

    pub fn feed(&mut self, ev: Ev) {
        match ev {
            Ev::App(name) => {
                self.flush();
                if self.steps.last().is_none_or(|s| !(s.kind == "app" && s.name == name)) {
                    self.window = name.clone();
                    self.push(Step { kind: "app".into(), name, ..Default::default() });
                }
            }
            Ev::Click { name, kind, window } => {
                self.flush();
                if name.trim().is_empty() {
                    self.skipped += 1;
                } else {
                    self.push(Step { kind: "click".into(), name, role: kind, window, ..Default::default() });
                }
            }
            Ev::Up(vk) => {
                if let Some(i) = modifier(vk) {
                    self.mods[i] = false;
                }
            }
            Ev::Key { vk, field } => {
                if let Some(i) = modifier(vk) {
                    self.mods[i] = true;
                    return;
                }
                let [shift, ctrl, alt, win] = self.mods;
                if ctrl || alt || win {
                    self.flush();
                    if let Some(k) = key_name(vk) {
                        let combo = [(ctrl, "ctrl"), (alt, "alt"), (shift, "shift"), (win, "win")].iter().filter(|(on, _)| *on).map(|(_, n)| *n).chain(std::iter::once(k.as_str())).collect::<Vec<_>>().join("+");
                        self.push(Step { kind: "keys".into(), keys: combo, window: self.window.clone(), ..Default::default() });
                    }
                    return;
                }
                if vk == 0x08 {
                    self.buf.pop();
                    return;
                }
                if let Some(c) = char_of(vk, shift) {
                    if self.buf.is_empty() {
                        let (name, secret) = field.unwrap_or_default();
                        self.into = name;
                        self.secret = secret;
                    }
                    if self.secret {
                        // Count the field once; never keep what was typed.
                        self.buf = "•".into();
                    } else if self.buf.chars().count() < 2000 {
                        self.buf.push(c);
                    }
                    return;
                }
                self.flush();
                if let Some(k) = key_name(vk) {
                    self.push(Step { kind: "keys".into(), keys: k, window: self.window.clone(), ..Default::default() });
                }
            }
        }
    }

    pub fn finish(mut self) -> (Vec<Step>, u32) {
        self.flush();
        (self.steps, self.skipped)
    }
}

#[cfg(windows)]
mod os {
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc::{channel, Sender};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::POINT;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::UI::Accessibility::*;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{CallNextHookEx, GetMessageW, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_QUIT};

    use super::{secret_field, Ev, Rec, Step, MAX_SECS};

    enum Raw {
        Click(i32, i32),
        Key(u32, bool),
    }

    static TX: Mutex<Option<Sender<Raw>>> = Mutex::new(None);
    static HOOK_THREAD: AtomicU32 = AtomicU32::new(0);
    /// The worker that turns events into steps; joined when watching ends.
    type Worker = std::thread::JoinHandle<(Vec<Step>, u32)>;
    static RESULT: Mutex<Option<Worker>> = Mutex::new(None);

    fn send(r: Raw) {
        if let Some(tx) = TX.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            let _ = tx.send(r);
        }
    }

    unsafe extern "system" fn mouse(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
        // SAFETY: Windows passes a valid MSLLHOOKSTRUCT for mouse messages; it's only read.
        unsafe {
            if code >= 0 && (w == 0x201 || w == 0x204) {
                let m = &*(l as *const MSLLHOOKSTRUCT);
                if m.flags & 1 == 0 {
                    send(Raw::Click(m.pt.x, m.pt.y));
                }
            }
            CallNextHookEx(std::ptr::null_mut(), code, w, l)
        }
    }

    unsafe extern "system" fn keys(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
        // SAFETY: Windows passes a valid KBDLLHOOKSTRUCT for key messages; it's only read.
        unsafe {
            if code >= 0 {
                let k = &*(l as *const KBDLLHOOKSTRUCT);
                if k.flags & 0x10 == 0 {
                    match w {
                        0x100 | 0x104 => send(Raw::Key(k.vkCode, true)),
                        0x101 | 0x105 => send(Raw::Key(k.vkCode, false)),
                        _ => {}
                    }
                }
            }
            CallNextHookEx(std::ptr::null_mut(), code, w, l)
        }
    }

    fn uia() -> Option<IUIAutomation> {
        // SAFETY: COM is started for this thread; the automation object is released when dropped.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()
        }
    }

    fn at_point(a: &IUIAutomation, x: i32, y: i32) -> (String, String) {
        // SAFETY: plain UI Automation reads of the element under the point.
        unsafe {
            let Ok(e) = a.ElementFromPoint(POINT { x, y }) else { return (String::new(), String::new()) };
            let name = e.CurrentName().map(|b| b.to_string()).unwrap_or_default().chars().take(80).collect();
            let kind = crate::argus::hands_uia::kind_name(e.CurrentControlType().map(|t| t.0).unwrap_or(0)).to_string();
            (name, kind)
        }
    }

    fn focused(a: &IUIAutomation, window: &str) -> (String, bool) {
        // SAFETY: plain UI Automation reads of the focused element.
        unsafe {
            let Ok(e) = a.GetFocusedElement() else { return (String::new(), true) };
            let name: String = e.CurrentName().map(|b| b.to_string()).unwrap_or_default().chars().take(80).collect();
            let pw = e.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(true);
            let secret = secret_field(&name, pw, window);
            (name, secret)
        }
    }

    fn app_of(title: &str, exe: &str) -> String {
        let t = title.rsplit(" - ").next().unwrap_or("").trim();
        if !t.is_empty() && t.len() <= 40 {
            return t.to_string();
        }
        exe.rsplit(['\\', '/']).next().unwrap_or(exe).trim_end_matches(".exe").to_string()
    }

    pub fn start() -> Result<(), String> {
        if HOOK_THREAD.load(Ordering::SeqCst) != 0 {
            return Err("I'm already watching.".into());
        }
        let (tx, rx) = channel::<Raw>();
        *TX.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
        let (ready_tx, ready_rx) = channel::<u32>();
        std::thread::spawn(move || {
            // SAFETY: both hooks are set and removed on this thread, which pumps messages until WM_QUIT.
            unsafe {
                let m = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), std::ptr::null_mut(), 0);
                let k = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keys), std::ptr::null_mut(), 0);
                let _ = ready_tx.send(if m.is_null() || k.is_null() { 0 } else { GetCurrentThreadId() });
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {}
                UnhookWindowsHookEx(m);
                UnhookWindowsHookEx(k);
            }
        });
        let tid = ready_rx.recv_timeout(Duration::from_secs(3)).unwrap_or(0);
        if tid == 0 {
            *TX.lock().unwrap_or_else(|e| e.into_inner()) = None;
            return Err("Windows didn't let me watch the mouse and keyboard.".into());
        }
        HOOK_THREAD.store(tid, Ordering::SeqCst);
        let worker = std::thread::spawn(move || {
            let mut rec = Rec::default();
            let a = uia();
            let started = Instant::now();
            let mut last_app = String::new();
            let note_app = |rec: &mut Rec, last: &mut String| {
                let (_, title, exe, _) = crate::argus::hands_uia::front();
                let own = exe.to_lowercase().ends_with("omnex.exe");
                let name = app_of(&title, &exe);
                if !own && !name.is_empty() && name != *last && !crate::voice3::windows::blocked(&title) {
                    *last = name.clone();
                    rec.feed(Ev::App(name));
                }
                (title, own)
            };
            while let Ok(r) = rx.recv() {
                if started.elapsed().as_secs() > MAX_SECS || rec.steps.len() >= super::MAX_STEPS {
                    stop();
                    break;
                }
                match r {
                    Raw::Click(x, y) => {
                        std::thread::sleep(Duration::from_millis(60));
                        let (title, own) = note_app(&mut rec, &mut last_app);
                        if own {
                            continue;
                        }
                        let (name, kind) = a.as_ref().map(|a| at_point(a, x, y)).unwrap_or_default();
                        rec.feed(Ev::Click { name, kind, window: title });
                    }
                    Raw::Key(vk, true) => {
                        let (title, own) = note_app(&mut rec, &mut last_app);
                        if own {
                            continue;
                        }
                        let field = rec.starts_typing(vk).then(|| a.as_ref().map(|a| focused(a, &title)).unwrap_or((String::new(), true)));
                        rec.feed(Ev::Key { vk, field });
                    }
                    Raw::Key(vk, false) => rec.feed(Ev::Up(vk)),
                }
            }
            rec.finish()
        });
        *RESULT.lock().unwrap_or_else(|e| e.into_inner()) = Some(worker);
        Ok(())
    }

    /// Stops watching; the hook thread ends and the worker finishes.
    pub fn stop() {
        let tid = HOOK_THREAD.swap(0, Ordering::SeqCst);
        if tid != 0 {
            // SAFETY: posts WM_QUIT to the hook thread's own queue.
            unsafe { PostThreadMessageW(tid, WM_QUIT, 0, 0) };
        }
        *TX.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    pub fn finish() -> Result<(Vec<Step>, u32), String> {
        stop();
        let h = RESULT.lock().unwrap_or_else(|e| e.into_inner()).take().ok_or("I wasn't watching.")?;
        h.join().map_err(|_| "Watching stopped with an error.".to_string())
    }

    pub fn watching() -> bool {
        HOOK_THREAD.load(Ordering::SeqCst) != 0
    }
}

#[cfg(windows)]
pub use os::{finish, start, watching};

#[cfg(not(windows))]
pub fn start() -> Result<(), String> {
    Err("Watching and learning works on Windows for now.".into())
}

#[cfg(not(windows))]
pub fn finish() -> Result<(Vec<Step>, u32), String> {
    Err("I wasn't watching.".into())
}

#[cfg(not(windows))]
pub fn watching() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(r: &mut Rec, vk: u32, field: Option<(&str, bool)>) {
        let f = if r.starts_typing(vk) { Some(field.map(|(n, s)| (n.to_string(), s)).unwrap_or_default()) } else { None };
        r.feed(Ev::Key { vk, field: f });
    }

    #[test]
    fn steps_by_name_typing_and_shortcuts() {
        let mut r = Rec::default();
        r.feed(Ev::App("Notepad".into()));
        r.feed(Ev::App("Notepad".into()));
        r.feed(Ev::Click { name: "File".into(), kind: "menuitem".into(), window: "Untitled - Notepad".into() });
        for vk in [0x10, 0x48] {
            key(&mut r, vk, Some(("Text editor", false)));
        }
        r.feed(Ev::Up(0x10));
        for vk in [0x49, 0x20, 0x31, 0x08, 0x32] {
            key(&mut r, vk, Some(("Text editor", false)));
        }
        key(&mut r, 0x11, None);
        key(&mut r, 0x53, None);
        r.feed(Ev::Up(0x11));
        key(&mut r, 0x0D, None);
        r.feed(Ev::Click { name: String::new(), kind: "pane".into(), window: String::new() });
        let (steps, skipped) = r.finish();
        let short: Vec<(String, String)> = steps.iter().map(|s| (s.kind.clone(), format!("{}{}{}", s.name, s.text, s.keys))).collect();
        assert_eq!(short, vec![("app".into(), "Notepad".into()), ("click".into(), "File".into()), ("type".into(), "Text editorHi 2".into()), ("keys".into(), "ctrl+s".into()), ("keys".into(), "enter".into())]);
        assert_eq!(steps[2].name, "Text editor");
        assert_eq!(skipped, 1, "a click on something without a name");
    }

    #[test]
    fn passwords_are_never_recorded() {
        let mut r = Rec::default();
        for vk in [0x41, 0x42, 0x43] {
            key(&mut r, vk, Some(("Password", true)));
        }
        key(&mut r, 0x0D, None);
        let (steps, skipped) = r.finish();
        assert!(steps.iter().all(|s| s.kind != "type"), "{steps:?}");
        assert!(steps.iter().all(|s| !s.text.contains("abc") && !s.text.contains('•')));
        assert_eq!(skipped, 1);
        assert!(secret_field("Enter PIN", false, "App"));
        assert!(secret_field("Email", false, "Sign in - Google Accounts"));
        assert!(secret_field("x", true, "App"));
        assert!(!secret_field("Search", false, "File Explorer"));
    }

    #[test]
    fn keys_become_characters_and_names() {
        assert_eq!(char_of(0x41, false), Some('a'));
        assert_eq!(char_of(0x41, true), Some('A'));
        assert_eq!(char_of(0x31, true), Some('!'));
        assert_eq!(char_of(0xBE, false), Some('.'));
        assert_eq!(char_of(0x70, false), None);
        assert_eq!(key_name(0x71).as_deref(), Some("f2"));
        assert_eq!(key_name(0x53).as_deref(), Some("s"));
    }
}
