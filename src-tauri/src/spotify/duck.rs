//! Spotify's own volume on this PC, through Windows' per-app audio sessions (Spotify.exe in the volume mixer): instant
//! and no network. Ducking (owner's answer 7): while Argus listens or speaks Spotify drops to the ducking level (25%
//! of where it was by default), then comes back to exactly where it was. Also the local fallback for "Spotify volume"
//! when Spotify isn't connected. Windows only; elsewhere it says so.

use std::sync::Mutex;

/// The level while ducked: `pct` percent of the level before.
pub fn ducked_level(before: f32, pct: u8) -> f32 {
    (before.clamp(0.0, 1.0) * (pct.min(100) as f32 / 100.0) * 1000.0).round() / 1000.0
}

/// What was there before ducking (None = not ducked).
static BEFORE: Mutex<Option<f32>> = Mutex::new(None);

/// Ducking state change: answers the level to set now (None = nothing to do). `cur` is Spotify's level now.
pub fn duck_step(before: &mut Option<f32>, on: bool, cur: f32, pct: u8) -> Option<f32> {
    match (on, *before) {
        (true, None) => {
            *before = Some(cur);
            Some(ducked_level(cur, pct))
        }
        (false, Some(b)) => {
            *before = None;
            Some(b)
        }
        _ => None,
    }
}

/// Is this program Spotify? ("C:\\…\\Spotify.exe")
#[cfg_attr(not(windows), allow(dead_code))] // used on Windows only (Linux CI)
pub fn is_spotify(exe: &str) -> bool {
    exe.rsplit(['\\', '/']).next().is_some_and(|f| f.eq_ignore_ascii_case("spotify.exe"))
}

#[cfg(windows)]
fn exe_of(pid: u32) -> String {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    // SAFETY: a query-only handle, closed right after; the buffer's length is passed in and updated.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return String::new();
        }
        let mut buf = [0u16; 520];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
        CloseHandle(h);
        if ok == 0 { String::new() } else { String::from_utf16_lossy(&buf[..len as usize]) }
    }
}

/// Runs `f` on every Spotify audio session on every active output. Answers how many there were.
#[cfg(windows)]
fn each_session(mut f: impl FnMut(&windows::Win32::Media::Audio::ISimpleAudioVolume)) -> Result<usize, String> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::{eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};
    let err = |e: windows::core::Error| format!("Couldn't reach Spotify's volume ({}).", e.message());
    // SAFETY: plain COM calls on this thread, balanced by CoUninitialize.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let out = (|| -> Result<usize, String> {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(err)?;
            let devs = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).map_err(err)?;
            let mut n = 0;
            for d in 0..devs.GetCount().map_err(err)? {
                let Ok(dev) = devs.Item(d) else { continue };
                let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
                let Ok(list) = mgr.GetSessionEnumerator() else { continue };
                for i in 0..list.GetCount().unwrap_or(0) {
                    let Ok(ctl) = list.GetSession(i) else { continue };
                    let Ok(c2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                    let pid = c2.GetProcessId().unwrap_or(0);
                    if pid == 0 || !is_spotify(&exe_of(pid)) {
                        continue;
                    }
                    if let Ok(v) = ctl.cast::<ISimpleAudioVolume>() {
                        f(&v);
                        n += 1;
                    }
                }
            }
            Ok(n)
        })();
        CoUninitialize();
        out
    }
}

/// Spotify's mixer level now (0..1), None when Spotify has no sound session.
#[cfg(windows)]
pub fn get() -> Result<Option<f32>, String> {
    let mut lvl = None;
    // SAFETY: GetMasterVolume on a live session interface.
    each_session(|v| {
        if lvl.is_none() {
            lvl = unsafe { v.GetMasterVolume() }.ok();
        }
    })?;
    Ok(lvl)
}

#[cfg(windows)]
pub fn set(level: f32) -> Result<usize, String> {
    let l = level.clamp(0.0, 1.0);
    // SAFETY: SetMasterVolume on a live session interface; no event context.
    each_session(|v| {
        let _ = unsafe { v.SetMasterVolume(l, std::ptr::null()) };
    })
}

#[cfg(not(windows))]
pub fn get() -> Result<Option<f32>, String> {
    Err("Spotify's volume on this PC needs Windows.".into())
}
#[cfg(not(windows))]
pub fn set(_level: f32) -> Result<usize, String> {
    Err("Spotify's volume on this PC needs Windows.".into())
}

/// Duck (on) or restore (off). Answers whether Spotify is ducked now.
pub fn duck(on: bool, pct: u8) -> Result<bool, String> {
    let mut b = BEFORE.lock().unwrap_or_else(|p| p.into_inner());
    let cur = if on && b.is_none() { get()?.unwrap_or(1.0) } else { 0.0 };
    if let Some(l) = duck_step(&mut b, on, cur, pct) {
        set(l)?;
    }
    Ok(b.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duck_math() {
        assert_eq!(ducked_level(0.8, 25), 0.2);
        assert_eq!(ducked_level(1.0, 0), 0.0);
        assert_eq!(ducked_level(2.0, 50), 0.5, "kept in range");
    }

    #[test]
    fn duck_then_restore_exactly() {
        let mut b = None;
        assert_eq!(duck_step(&mut b, true, 0.6, 25), Some(0.15));
        assert_eq!(duck_step(&mut b, true, 0.15, 25), None, "ducking twice doesn't go lower");
        assert_eq!(duck_step(&mut b, false, 0.15, 25), Some(0.6), "back to where it was");
        assert_eq!(duck_step(&mut b, false, 0.6, 25), None);
    }

    #[test]
    fn spotify_only() {
        assert!(is_spotify(r"C:\Users\x\AppData\Roaming\Spotify\Spotify.exe"));
        assert!(is_spotify("spotify.EXE"));
        assert!(!is_spotify(r"C:\x\SpotifyWidget.exe"));
        assert!(!is_spotify("chrome.exe"));
    }
}
