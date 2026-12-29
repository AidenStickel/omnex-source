//! CRT Bot on the phone (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md): remote check-in
//! and the hand-off between the PC and the phone.
//!
//! - The companion window reports what he is doing every few seconds (`companion_phone_report`: his state, mood,
//!   asleep, shown, on the phone, when the camera last saw you); the main window's status watcher adds his alerts
//!   (`companion_phone_alert`). Both live in memory only.
//! - The phone reads it over the live link (`GET /v1/companion`): what he's doing, his mood, the last time you were
//!   at the desk (the camera's last sighting or the PC's idle time, whichever is later) and his recent alerts.
//! - The phone pokes him (`POST /v1/companion` {op: poke | wave | hi}) and he acts it out on the PC, or hands him
//!   over ({op: handoff}: he walks off the PC's screen and shows up on the phone; {op: back}: he walks back in).
//!   Pokes and the hand-off each have an on / off setting (Companion page → Phone), and pokes are rate-limited.
//! - A camera game on the phone "linked to the PC" mirrors its moves there ({op: play, anim: rps_rock…}; only the
//!   game animations in `GAME_ANIMS`).

use std::collections::VecDeque;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::AppResult;
use crate::storage::{Db, now_ms};

/// Main → companion window: a command for it (the same event the voice commands use).
pub const TELL_EVENT: &str = "omnex://companion-tell";
pub const POKES_KEY: &str = "companion.phonePokes";
pub const HANDOFF_KEY: &str = "companion.phoneHandoff";
pub const ALERTS_KEY: &str = "companion.phoneAlerts";
/// A report older than this means the companion window stopped (closed, or Omnex is busy).
pub const STALE_MS: i64 = 15_000;
/// Pokes allowed in `POKE_WINDOW_MS`.
pub const POKE_MAX: usize = 6;
pub const POKE_WINDOW_MS: i64 = 30_000;
const ALERTS_KEPT: usize = 30;
/// The animations a phone camera game may play on the PC (CRT Bot's camera-game moves).
pub const GAME_ANIMS: &[&str] = &[
    "countdown", "rps_rock", "rps_paper", "rps_scissors", "windance", "soreloser", "tiegame", "simonpoint", "trophy", "thumbsup", "facepalm", "clap",
    "shrug", "victory", "pointing",
];

/// What the companion window says about him.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Report {
    /// The animation state ("idle", "typing", "rps_rock", "emo_sad"…).
    pub state: String,
    /// The mood he is in and how strong (0..1).
    pub emo: Option<String>,
    pub k: f64,
    pub asleep: bool,
    pub visible: bool,
    /// He walked over to the phone (hand-off).
    pub on_phone: bool,
    /// When the camera last saw you (ms, 0 = not since start).
    pub seen_at: i64,
    /// A short line for what he is up to ("typing along", "watching you play").
    pub doing: String,
    /// His mode (focus, game, party, night) if any.
    pub mode: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub id: u64,
    pub at: i64,
    pub kind: String,
    pub say: String,
    pub urgent: bool,
}

#[derive(Default)]
pub struct Store {
    report: Option<(i64, Report)>,
    alerts: VecDeque<Alert>,
    next_id: u64,
    pokes: VecDeque<i64>,
    last_poke: Option<(i64, String)>,
}

static STORE: Mutex<Store> = Mutex::new(Store { report: None, alerts: VecDeque::new(), next_id: 1, pokes: VecDeque::new(), last_poke: None });

fn store() -> std::sync::MutexGuard<'static, Store> {
    STORE.lock().unwrap_or_else(|e| e.into_inner())
}

/// What the phone may ask for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PhoneOp {
    Poke,
    Wave,
    Hi,
    Handoff,
    Back,
    /// A phone camera game's move, mirrored on the PC.
    Play(&'static str),
}

impl PhoneOp {
    pub fn parse(body: &Value) -> Result<PhoneOp, &'static str> {
        match body.get("op").and_then(Value::as_str).unwrap_or("") {
            "poke" => Ok(PhoneOp::Poke),
            "wave" => Ok(PhoneOp::Wave),
            "hi" => Ok(PhoneOp::Hi),
            "handoff" => Ok(PhoneOp::Handoff),
            "back" => Ok(PhoneOp::Back),
            "play" => {
                let a = body.get("anim").and_then(Value::as_str).unwrap_or("");
                GAME_ANIMS.iter().find(|g| **g == a).map(|g| PhoneOp::Play(g)).ok_or("That isn't one of CRT Bot's game moves.")
            }
            _ => Err("Send op: poke, wave, hi, handoff, back or play."),
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            PhoneOp::Poke => "poke",
            PhoneOp::Wave => "wave",
            PhoneOp::Hi => "hi",
            PhoneOp::Handoff => "handoff",
            PhoneOp::Back => "back",
            PhoneOp::Play(_) => "play",
        }
    }
    fn is_poke(self) -> bool {
        matches!(self, PhoneOp::Poke | PhoneOp::Wave | PhoneOp::Hi)
    }
}

/// Whether a poke may go through: the setting, then at most `POKE_MAX` in `POKE_WINDOW_MS` (pure, tested).
pub fn may_poke(enabled: bool, recent: &VecDeque<i64>, now: i64) -> Result<(), &'static str> {
    if !enabled {
        return Err("Pokes from the phone are off. Turn them on in Omnex → Companion → Phone.");
    }
    if recent.iter().filter(|t| now - **t < POKE_WINDOW_MS).count() >= POKE_MAX {
        return Err("That's a lot of pokes! Give him a few seconds.");
    }
    Ok(())
}

/// The last time you were at the desk: the camera's last sighting or the last keyboard / mouse use (pure).
pub fn last_desk(seen_at: i64, idle_secs: u64, now: i64) -> (i64, &'static str) {
    let typed = now - (idle_secs as i64) * 1000;
    if seen_at > typed { (seen_at, "camera") } else { (typed, "keyboard") }
}

impl Store {
    pub fn report(&mut self, r: Report, now: i64) {
        self.report = Some((now, r));
    }

    /// Adds an alert (the same line again within a minute is one alert).
    pub fn alert(&mut self, kind: &str, say: &str, urgent: bool, now: i64) -> Option<u64> {
        let say: String = say.trim().chars().take(240).collect();
        if say.is_empty() || self.alerts.iter().any(|a| a.say == say && now - a.at < 60_000) {
            return None;
        }
        let id = self.next_id.max(1);
        self.next_id = id + 1;
        self.alerts.push_back(Alert { id, at: now, kind: kind.chars().take(24).collect(), say, urgent });
        while self.alerts.len() > ALERTS_KEPT {
            self.alerts.pop_front();
        }
        Some(id)
    }

    pub fn note_poke(&mut self, op: PhoneOp, now: i64) {
        self.pokes.push_back(now);
        while self.pokes.front().is_some_and(|t| now - *t >= POKE_WINDOW_MS) {
            self.pokes.pop_front();
        }
        self.last_poke = Some((now, op.name().to_string()));
    }

    /// The check-in the phone shows (pure, tested). `open`: the companion window exists.
    pub fn status(&self, now: i64, idle_secs: u64, open: bool) -> Value {
        let fresh = self.report.as_ref().filter(|(at, _)| open && now - at < STALE_MS);
        let r = fresh.map(|(_, r)| r.clone()).unwrap_or_default();
        let (desk_at, desk_by) = last_desk(r.seen_at, idle_secs, now);
        let alerts: Vec<&Alert> = self.alerts.iter().rev().take(10).collect();
        json!({
            "on": fresh.is_some(),
            "state": if fresh.is_some() { r.state.as_str() } else { "off" },
            "emo": r.emo,
            "k": r.k,
            "asleep": r.asleep,
            "visible": r.visible,
            "where": if r.on_phone { "phone" } else { "pc" },
            "doing": r.doing,
            "mode": r.mode,
            "deskAt": desk_at,
            "deskBy": desk_by,
            "idleSecs": idle_secs,
            "alerts": alerts,
            "lastPoke": self.last_poke.as_ref().map(|(at, op)| json!({ "at": at, "op": op })),
            "at": now,
        })
    }

    /// The small part that goes into the synced PC status (no animation state: it changes too often to sync).
    pub fn brief(&self, now: i64) -> Value {
        let r = self.report.as_ref().filter(|(at, _)| now - at < STALE_MS).map(|(_, r)| r);
        json!({
            "on": r.is_some(),
            "emo": r.and_then(|r| r.emo.clone()),
            "where": if r.is_some_and(|r| r.on_phone) { "phone" } else { "pc" },
            "alerts": self.alerts.iter().rev().take(5).map(|a| json!({ "id": a.id, "at": a.at, "say": a.say, "urgent": a.urgent })).collect::<Vec<_>>(),
        })
    }
}

fn setting_on(app: &AppHandle, key: &str) -> bool {
    app.state::<Db>().setting_get(key).ok().flatten().as_deref() != Some("0")
}

fn window_open(app: &AppHandle) -> bool {
    app.get_webview_window(super::LABEL).is_some()
}

/// GET /v1/companion.
pub fn check_in(app: &AppHandle) -> Value {
    let idle = crate::voice3::extras::idle_secs();
    store().status(now_ms(), idle, window_open(app))
}

/// For the synced PC status (mobile.rs).
pub fn brief() -> Value {
    store().brief(now_ms())
}

/// POST /v1/companion: a poke, wave, hi, hand-off or return from the phone. Err = (HTTP status, why).
pub fn from_phone(app: &AppHandle, body: &Value) -> Result<Value, (u16, String)> {
    let op = PhoneOp::parse(body).map_err(|e| (400, e.to_string()))?;
    let now = now_ms();
    if op.is_poke() {
        let enabled = setting_on(app, POKES_KEY);
        may_poke(enabled, &store().pokes, now).map_err(|e| (429, e.to_string()))?;
    }
    if op == PhoneOp::Handoff && !setting_on(app, HANDOFF_KEY) {
        return Err((409, "Hand-off to the phone is off. Turn it on in Omnex → Companion → Phone.".into()));
    }
    if !window_open(app) {
        return Err((409, "CRT Bot is off on your PC. Turn him on in Omnex → Companion.".into()));
    }
    if op.is_poke() {
        store().note_poke(op, now);
    }
    let arg = match op {
        PhoneOp::Play(a) => format!("play:{a}"),
        _ => op.name().to_string(),
    };
    app.emit(TELL_EVENT, json!({ "op": "phone", "arg": arg })).map_err(|e| (500, e.to_string()))?;
    if !matches!(op, PhoneOp::Play(_)) {
        let _ = app.state::<Db>().audit("mobile.companion", op.name());
    }
    Ok(json!({ "ok": true, "op": op.name() }))
}

/// The companion window: what he is doing now (every few seconds and on changes).
#[tauri::command]
pub fn companion_phone_report(report: Report) -> AppResult<()> {
    store().report(report, now_ms());
    Ok(())
}

/// The main window's status watcher: one of his alerts, for the phone (when "Alerts on the phone" is on).
#[tauri::command]
pub fn companion_phone_alert(app: AppHandle, kind: String, say: String, urgent: Option<bool>) -> AppResult<bool> {
    if !setting_on(&app, ALERTS_KEY) {
        return Ok(false);
    }
    Ok(store().alert(&kind, &say, urgent.unwrap_or(false), now_ms()).is_some())
}

/// The Companion page's Phone card: the same check-in the phone sees.
#[tauri::command]
pub fn companion_phone_status(app: AppHandle) -> AppResult<Value> {
    Ok(check_in(&app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_ops_are_accepted() {
        assert_eq!(PhoneOp::parse(&json!({ "op": "poke" })), Ok(PhoneOp::Poke));
        assert_eq!(PhoneOp::parse(&json!({ "op": "hi" })), Ok(PhoneOp::Hi));
        assert_eq!(PhoneOp::parse(&json!({ "op": "handoff" })), Ok(PhoneOp::Handoff));
        assert!(PhoneOp::parse(&json!({ "op": "reset" })).is_err(), "nothing else from the phone");
        assert!(PhoneOp::parse(&json!({})).is_err());
        assert!(PhoneOp::Wave.is_poke() && !PhoneOp::Back.is_poke());
        assert_eq!(PhoneOp::parse(&json!({ "op": "play", "anim": "rps_rock" })), Ok(PhoneOp::Play("rps_rock")));
        assert!(PhoneOp::parse(&json!({ "op": "play", "anim": "shutdown" })).is_err(), "only game moves");
        assert!(!PhoneOp::Play("trophy").is_poke(), "game moves aren't rate-limited as pokes");
    }

    #[test]
    fn pokes_respect_the_setting_and_a_rate_limit() {
        let mut s = Store::default();
        assert!(may_poke(false, &s.pokes, 0).unwrap_err().contains("off"));
        for k in 0..POKE_MAX as i64 {
            assert!(may_poke(true, &s.pokes, k * 1000).is_ok());
            s.note_poke(PhoneOp::Poke, k * 1000);
        }
        assert!(may_poke(true, &s.pokes, 6000).is_err(), "six in a few seconds is enough");
        assert!(may_poke(true, &s.pokes, POKE_WINDOW_MS + 1000).is_ok(), "the oldest dropped out of the window");
        assert_eq!(s.last_poke.as_ref().map(|(_, o)| o.as_str()), Some("poke"));
    }

    #[test]
    fn the_last_time_at_the_desk_is_the_camera_or_the_keyboard_whichever_is_later() {
        assert_eq!(last_desk(0, 60, 100_000), (40_000, "keyboard"));
        assert_eq!(last_desk(90_000, 60, 100_000), (90_000, "camera"));
        assert_eq!(last_desk(10_000, 30, 100_000), (70_000, "keyboard"));
    }

    #[test]
    fn a_stale_or_closed_companion_reads_as_off() {
        let mut s = Store::default();
        s.report(Report { state: "typing".into(), emo: Some("focused".into()), k: 0.6, visible: true, ..Default::default() }, 1000);
        let v = s.status(5000, 3, true);
        assert_eq!(v["on"], true);
        assert_eq!(v["state"], "typing");
        assert_eq!(v["emo"], "focused");
        assert_eq!(v["where"], "pc");
        assert_eq!(s.status(1000 + STALE_MS, 3, true)["state"], "off", "no report for 15 s");
        assert_eq!(s.status(5000, 3, false)["on"], false, "window closed");
    }

    #[test]
    fn alerts_are_kept_newest_first_without_repeats() {
        let mut s = Store::default();
        assert!(s.alert("near", "Claude is at 90% of its 5-hour limit.", false, 1000).is_some());
        assert!(s.alert("near", "Claude is at 90% of its 5-hour limit.", false, 20_000).is_none(), "same line within a minute");
        assert!(s.alert("done", "Your job finished.", false, 30_000).is_some());
        assert!(s.alert("x", "   ", false, 30_000).is_none());
        let v = s.status(31_000, 0, true);
        assert_eq!(v["alerts"][0]["say"], "Your job finished.");
        assert_eq!(v["alerts"][1]["kind"], "near");
        assert!(v["alerts"][0]["id"].as_u64() > v["alerts"][1]["id"].as_u64());
        for k in 0..40 {
            s.alert("done", &format!("job {k}"), false, 100_000 + k);
        }
        assert_eq!(s.alerts.len(), ALERTS_KEPT);
        let b = s.brief(100_100);
        assert_eq!(b["alerts"].as_array().unwrap().len(), 5);
        assert_eq!(b["alerts"][0]["say"], "job 39");
    }

    #[test]
    fn the_hand_off_shows_where_he_is() {
        let mut s = Store::default();
        s.report(Report { state: "moving".into(), on_phone: true, ..Default::default() }, 0);
        assert_eq!(s.status(10, 0, true)["where"], "phone");
        assert_eq!(s.brief(10)["where"], "phone");
        assert!(s.brief(10).get("state").is_none(), "the synced part leaves out the fast-changing animation");
    }
}
