//! Phone as a second camera for the PC (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md).
//!
//! Transport: the phone posts JPEG pictures, one HTTPS request each, over the existing private live link
//! (`POST /v1/camera/frame`, link.rs). The link's guard already admits only private networks and a phone that
//! is paired with a code or signed in to the same Omnex account, and the TLS certificate is pinned by the phone.
//! The phone sends the next picture when the PC answered the last one (so a slow network never piles up frames)
//! and at most `FPS` a second; the answer says whether the PC still wants pictures.
//!
//! The PC wants them only while its Camera source is "Phone camera" and something uses the camera: the window
//! (src/lib/camera/phoneCam.ts) polls `phone_cam_frame` ~15 times a second, which keeps a lease alive; when it
//! stops (camera off, Force camera off, the window closed) the lease runs out in `LEASE_MS` and the phone is told
//! to stop. Only the newest picture is kept, in memory; nothing is written to disk.

use std::sync::Mutex;

use serde_json::{Value, json};

use crate::error::AppResult;
use crate::storage::now_ms;

/// Largest picture accepted (a 1280 × 720 JPEG at quality 80 is ~150 KB).
pub const MAX_FRAME: usize = 2 * 1024 * 1024;
/// Pictures a second the phone is asked for.
pub const FPS: u32 = 12;
/// Picture width the phone is asked for (it keeps its aspect ratio).
pub const WIDTH: u32 = 640;
/// How long the PC keeps wanting pictures after the window last asked for one.
pub const LEASE_MS: i64 = 4000;
/// The phone counts as connected while pictures arrived this recently.
pub const CONNECTED_MS: i64 = 3000;

#[derive(Default)]
pub struct Cam {
    want: bool,
    lease: i64,
    frame: Vec<u8>,
    seq: u64,
    last_at: i64,
    fps: f64,
    device: String,
    started: i64,
}

static CAM: Mutex<Cam> = Mutex::new(Cam { want: false, lease: 0, frame: Vec::new(), seq: 0, last_at: 0, fps: 0.0, device: String::new(), started: 0 });

fn cam() -> std::sync::MutexGuard<'static, Cam> {
    CAM.lock().unwrap_or_else(|e| e.into_inner())
}

/// A JPEG picture of an acceptable size (pure, tested).
pub fn check_frame(b: &[u8]) -> Result<(), &'static str> {
    if b.len() < 4 {
        return Err("That isn't a picture.");
    }
    if b.len() > MAX_FRAME {
        return Err("That picture is too big.");
    }
    if b[0] != 0xFF || b[1] != 0xD8 {
        return Err("Send JPEG pictures.");
    }
    Ok(())
}

impl Cam {
    /// The PC wants pictures right now (the window asked within the lease).
    pub fn wanted(&self, now: i64) -> bool {
        self.want && now - self.lease < LEASE_MS
    }

    /// The window turned the phone camera on or off.
    pub fn set_want(&mut self, on: bool, now: i64) {
        if on && !self.wanted(now) {
            self.started = now;
            self.fps = 0.0;
        }
        self.want = on;
        self.lease = if on { now } else { 0 };
        if !on {
            self.frame.clear();
        }
    }

    /// A picture from the phone. Kept only while it's wanted; returns whether the phone should go on.
    pub fn accept(&mut self, bytes: &[u8], device: &str, now: i64) -> Result<bool, &'static str> {
        check_frame(bytes)?;
        if !self.wanted(now) {
            return Ok(false);
        }
        if self.last_at > 0 {
            let dt = (now - self.last_at).max(1) as f64 / 1000.0;
            let inst = (1.0 / dt).min(60.0);
            self.fps = if self.fps == 0.0 { inst } else { self.fps * 0.8 + inst * 0.2 };
        }
        self.frame.clear();
        self.frame.extend_from_slice(bytes);
        self.seq += 1;
        self.last_at = now;
        self.device = device.chars().take(64).collect();
        Ok(true)
    }

    /// The newest picture after `after`: 8 bytes of its number (little-endian) then the JPEG; empty when there is
    /// none newer. Asking renews the lease.
    pub fn take_after(&mut self, after: u64, now: i64) -> Vec<u8> {
        if self.want {
            self.lease = now;
        }
        if self.seq <= after || self.frame.is_empty() {
            return Vec::new();
        }
        let mut out = Vec::with_capacity(8 + self.frame.len());
        out.extend_from_slice(&self.seq.to_le_bytes());
        out.extend_from_slice(&self.frame);
        out
    }

    pub fn info(&self, now: i64) -> Value {
        let connected = self.last_at > 0 && now - self.last_at < CONNECTED_MS && self.wanted(now);
        json!({
            "want": self.wanted(now),
            "connected": connected,
            "fps": if connected { (self.fps * 10.0).round() / 10.0 } else { 0.0 },
            "lastAt": self.last_at,
            "seq": self.seq,
            "device": self.device,
            "since": self.started,
        })
    }
}

/// What the phone is asked for (GET /v1/camera).
pub fn ask() -> Value {
    json!({ "want": cam().wanted(now_ms()), "fps": FPS, "width": WIDTH, "quality": 70 })
}

/// A picture from the phone (POST /v1/camera/frame).
pub fn receive(bytes: &[u8], device: &str) -> Result<Value, &'static str> {
    let on = cam().accept(bytes, device, now_ms())?;
    Ok(json!({ "want": on, "fps": FPS, "width": WIDTH }))
}

/// The window: start or stop wanting the phone's camera.
#[tauri::command]
pub fn phone_cam_want(app: tauri::AppHandle, on: bool) -> AppResult<Value> {
    use tauri::Manager;
    let now = now_ms();
    let was = cam().wanted(now);
    cam().set_want(on, now);
    if on && !was {
        let _ = app.state::<crate::storage::Db>().audit("camera.phone.start", "");
    }
    Ok(cam().info(now))
}

/// The window: the newest phone picture after `after` (see `Cam::take_after`).
#[tauri::command]
pub fn phone_cam_frame(after: u64) -> AppResult<tauri::ipc::Response> {
    Ok(tauri::ipc::Response::new(cam().take_after(after, now_ms())))
}

/// The window: whether the phone is connected, its frame rate and name.
#[tauri::command]
pub fn phone_cam_info() -> AppResult<Value> {
    Ok(cam().info(now_ms()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jpeg(n: usize) -> Vec<u8> {
        let mut v = vec![0xFF, 0xD8, 0xFF, 0xE0];
        v.resize(n.max(4), 0x11);
        v
    }

    #[test]
    fn only_jpeg_pictures_of_a_sane_size_are_accepted() {
        assert!(check_frame(&jpeg(1000)).is_ok());
        assert_eq!(check_frame(b"PNG").unwrap_err(), "That isn't a picture.");
        assert_eq!(check_frame(&[0x89, b'P', b'N', b'G', 0, 0]).unwrap_err(), "Send JPEG pictures.");
        assert_eq!(check_frame(&jpeg(MAX_FRAME + 1)).unwrap_err(), "That picture is too big.");
    }

    #[test]
    fn pictures_are_kept_only_while_the_pc_wants_them() {
        let mut c = Cam::default();
        assert_eq!(c.accept(&jpeg(100), "Pixel", 1000), Ok(false), "not wanted: the phone is told to stop");
        assert!(c.take_after(0, 1000).is_empty());
        c.set_want(true, 2000);
        assert_eq!(c.accept(&jpeg(100), "Pixel", 2100), Ok(true));
        let got = c.take_after(0, 2150);
        assert_eq!(u64::from_le_bytes(got[..8].try_into().unwrap()), 1);
        assert_eq!(&got[8..10], &[0xFF, 0xD8]);
        assert!(c.take_after(1, 2160).is_empty(), "nothing newer than picture 1");
        c.set_want(false, 2200);
        assert!(c.take_after(0, 2210).is_empty(), "turning it off drops the picture");
        assert_eq!(c.accept(&jpeg(100), "Pixel", 2300), Ok(false));
    }

    #[test]
    fn the_lease_runs_out_when_the_window_stops_asking() {
        let mut c = Cam::default();
        c.set_want(true, 0);
        assert!(c.wanted(LEASE_MS - 1));
        // Polling renews it.
        c.take_after(0, 3000);
        assert!(c.wanted(3000 + LEASE_MS - 1));
        assert!(!c.wanted(3000 + LEASE_MS), "no poll for the lease time: the phone is told to stop");
        assert_eq!(c.accept(&jpeg(50), "P", 3000 + LEASE_MS + 10), Ok(false));
    }

    #[test]
    fn frame_rate_and_connection_are_reported() {
        let mut c = Cam::default();
        c.set_want(true, 0);
        for k in 0..20 {
            c.take_after(0, k * 100);
            c.accept(&jpeg(50), "Pixel 9", k * 100).unwrap();
        }
        let i = c.info(1950);
        assert_eq!(i["connected"], true);
        assert_eq!(i["device"], "Pixel 9");
        let fps = i["fps"].as_f64().unwrap();
        assert!((fps - 10.0).abs() < 0.5, "about 10 pictures a second, got {fps}");
        assert_eq!(c.info(1900 + CONNECTED_MS + 1)["connected"], false, "nothing for 3 s: not connected");
    }
}
