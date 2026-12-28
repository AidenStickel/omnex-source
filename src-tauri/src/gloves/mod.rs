//! Smart gloves (spec docs/superpowers/specs/2026-12-27-gloves.md, protocol docs/gloves/PROTOCOL.md). DIY
//! gloves (an ESP32, five finger sensors, optional IMU and buzz motor) send small JSON packets over UDP to port
//! 9876. The camera keeps tracking where the hands are; the gloves say what the fingers do.
//!
//! - packet.rs: the wire format, checked (size, JSON, ids, ranges) and the commands back (buzz, pattern, welcome).
//! - hub.rs: pairing, found gloves, flood and sequence rules (pure).
//! - net.rs: the listener thread and the simulated gloves.
//!
//! The listener binds 127.0.0.1 only (for the simulators; no firewall prompt) unless the owner turns on
//! "Gloves over Wi-Fi", which binds every network (Windows may ask about the firewall once). Settings are
//! `device.` keys: this PC only, never synced. Events: `omnex://glove` (paired gloves' fingers, ≤ 60 a
//! second) and `omnex://glove-list` (the Found list, when it changes and once a second while gloves talk).

pub mod hub;
pub mod net;
pub mod packet;

use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::Db;
use hub::{GloveInfo, Hub};

pub const FRAME_EVENT: &str = "omnex://glove";
pub const LIST_EVENT: &str = "omnex://glove-list";
pub const ON_KEY: &str = "device.gloves.on";
pub const WIFI_KEY: &str = "device.gloves.wifi";
pub const SIM_KEY: &str = "device.gloves.sim";
pub const PAIRED_KEY: &str = "device.gloves.paired";

#[derive(Default)]
pub struct Gloves {
    hub: Arc<Mutex<Hub>>,
    listener: Mutex<Option<net::Listener>>,
    sim: Mutex<Option<net::Sim>>,
    cfg: Mutex<Cfg>,
    error: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cfg {
    pub on: bool,
    pub wifi: bool,
    pub sim: bool,
}

impl Default for Cfg {
    fn default() -> Self {
        Cfg { on: true, wifi: false, sim: false }
    }
}

/// The address to bind: every network with Wi-Fi on, else this PC only.
pub fn bind_addr(wifi: bool) -> String {
    format!("{}:{}", if wifi { "0.0.0.0" } else { "127.0.0.1" }, packet::PORT)
}

/// What the Settings card shows.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GloveStatus {
    pub on: bool,
    pub wifi: bool,
    pub sim: bool,
    pub listening: bool,
    pub bind: String,
    pub port: u16,
    pub error: Option<String>,
    pub rejected: u64,
    pub gloves: Vec<GloveInfo>,
    pub sim_buzz: Option<String>,
}

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

fn status_of(g: &Gloves) -> GloveStatus {
    let cfg = *g.cfg.lock().unwrap_or_else(|e| e.into_inner());
    let l = g.listener.lock().unwrap_or_else(|e| e.into_inner());
    let h = g.hub.lock().unwrap_or_else(|e| e.into_inner());
    GloveStatus {
        on: cfg.on,
        wifi: cfg.wifi,
        sim: cfg.sim,
        listening: l.is_some(),
        bind: l.as_ref().map(|l| l.local.to_string()).unwrap_or_default(),
        port: packet::PORT,
        error: g.error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        rejected: h.rejected,
        gloves: h.list(Instant::now()),
        sim_buzz: h.sim_buzz.clone(),
    }
}

/// (Re)starts the listener and the simulator to match `cfg`.
fn apply(app: &AppHandle, g: &Gloves, cfg: Cfg) {
    *g.cfg.lock().unwrap_or_else(|e| e.into_inner()) = cfg;
    g.hub.lock().unwrap_or_else(|e| e.into_inner()).sim = cfg.sim && cfg.on;
    // Stop first (the simulator sends to the listener's port), then start what's wanted.
    let old_sim = g.sim.lock().unwrap_or_else(|e| e.into_inner()).take();
    drop(old_sim);
    let want = cfg.on.then(|| bind_addr(cfg.wifi));
    // The old listener is stopped outside the lock: its thread may be waiting for that lock in the sink.
    let old = {
        let mut slot = g.listener.lock().unwrap_or_else(|e| e.into_inner());
        let same = matches!((&*slot, &want), (Some(l), Some(w)) if l.local.to_string() == *w);
        if same { None } else { Some(slot.take()) }
    };
    let restart = old.is_some();
    drop(old);
    let mut slot = g.listener.lock().unwrap_or_else(|e| e.into_inner());
    let mut error = None;
    if restart
        && let Some(addr) = want
    {
        let a = app.clone();
        let sink: net::Sink = Arc::new(move |o| match o {
            net::Out::Frames(frames) => {
                let _ = a.emit(FRAME_EVENT, serde_json::json!({ "frames": frames }));
            }
            net::Out::List => {
                let _ = a.emit(LIST_EVENT, status_of(&a.state::<Gloves>()));
            }
        });
        match net::spawn(&addr, g.hub.clone(), sink) {
            Ok(l) => *slot = Some(l),
            Err(e) => error = Some(format!("Couldn't listen on port {} ({e}). Another program may be using it.", packet::PORT)),
        }
    }
    if cfg.on && cfg.sim
        && let Some(l) = slot.as_ref()
    {
        let to = std::net::SocketAddr::from(([127, 0, 0, 1], l.local.port()));
        match net::spawn_sim(to, g.hub.clone()) {
            Ok(s) => *g.sim.lock().unwrap_or_else(|e| e.into_inner()) = Some(s),
            Err(e) => error = Some(format!("The simulated glove couldn't start ({e}).")),
        }
    }
    drop(slot);
    *g.error.lock().unwrap_or_else(|e| e.into_inner()) = error;
}

fn read_cfg(db: &Db) -> Cfg {
    let flag = |k: &str, d: bool| db.setting_get(k).ok().flatten().map(|v| v == "1").unwrap_or(d);
    Cfg { on: flag(ON_KEY, true), wifi: flag(WIFI_KEY, false), sim: flag(SIM_KEY, false) }
}

/// At start-up: load the paired list and start listening (this PC only unless Gloves over Wi-Fi is on).
pub fn start(app: &AppHandle) {
    let g = Gloves::default();
    let db = app.state::<Db>();
    let paired = hub::decode_paired(db.setting_get(PAIRED_KEY).ok().flatten().as_deref());
    let cfg = read_cfg(&db);
    *g.hub.lock().unwrap_or_else(|e| e.into_inner()) = Hub::new(paired);
    app.manage(g);
    apply(app, &app.state::<Gloves>(), cfg);
}

fn save_paired(db: &Db, g: &Gloves) -> AppResult<()> {
    let list = g.hub.lock().unwrap_or_else(|e| e.into_inner()).paired.clone();
    db.setting_set(PAIRED_KEY, &serde_json::to_string(&list).map_err(|e| err(e.to_string()))?)
}

#[tauri::command]
pub fn gloves_status(g: State<Gloves>) -> GloveStatus {
    status_of(&g)
}

/// Turns gloves, Gloves over Wi-Fi or the simulated glove on or off (saved on this PC).
#[tauri::command]
pub fn gloves_set(app: AppHandle, g: State<Gloves>, db: State<Db>, on: Option<bool>, wifi: Option<bool>, sim: Option<bool>) -> AppResult<GloveStatus> {
    let mut cfg = *g.cfg.lock().unwrap_or_else(|e| e.into_inner());
    for (key, v, slot) in [(ON_KEY, on, &mut cfg.on), (WIFI_KEY, wifi, &mut cfg.wifi), (SIM_KEY, sim, &mut cfg.sim)] {
        if let Some(v) = v {
            *slot = v;
            db.setting_set(key, if v { "1" } else { "0" })?;
        }
    }
    apply(&app, &g, cfg);
    db.audit("gloves.set", &format!("on={} wifi={} sim={}", cfg.on, cfg.wifi, cfg.sim))?;
    Ok(status_of(&g))
}

#[tauri::command]
pub fn gloves_pair(app: AppHandle, g: State<Gloves>, db: State<Db>, id: String, name: Option<String>) -> AppResult<GloveStatus> {
    g.hub.lock().unwrap_or_else(|e| e.into_inner()).pair(&id, name.as_deref().unwrap_or("")).map_err(err)?;
    save_paired(&db, &g)?;
    db.audit("gloves.pair", &id)?;
    // Say hello back now (the glove also gets a welcome with its next hello) and buzz it so the owner feels it.
    if let Some(l) = g.listener.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let to = g.hub.lock().unwrap_or_else(|e| e.into_inner()).targets(&id, Instant::now());
        l.send(&packet::encode_welcome(), &to);
        if let Some(p) = packet::encode_pattern("pair") {
            l.send(&p, &to);
        }
    }
    let s = status_of(&g);
    let _ = app.emit(LIST_EVENT, &s);
    Ok(s)
}

#[tauri::command]
pub fn gloves_unpair(app: AppHandle, g: State<Gloves>, db: State<Db>, id: String) -> AppResult<GloveStatus> {
    g.hub.lock().unwrap_or_else(|e| e.into_inner()).unpair(&id);
    save_paired(&db, &g)?;
    db.audit("gloves.unpair", &id)?;
    let s = status_of(&g);
    let _ = app.emit(LIST_EVENT, &s);
    Ok(s)
}

/// Buzzes `target` ("L", "R", "both" or a glove id): `pattern` when given, else `ms` at `strength`.
/// Returns how many gloves it went to.
#[tauri::command]
pub fn gloves_buzz(g: State<Gloves>, target: String, ms: Option<u32>, strength: Option<f32>, pattern: Option<String>) -> AppResult<usize> {
    let msg = match pattern.as_deref() {
        Some(p) => packet::encode_pattern(p).ok_or_else(|| err("Unknown buzz pattern."))?,
        None => packet::encode_buzz(ms.unwrap_or(60), strength.unwrap_or(0.8)),
    };
    let to = g.hub.lock().unwrap_or_else(|e| e.into_inner()).targets(&target, Instant::now());
    Ok(g.listener.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|l| l.send(&msg, &to)).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn localhost_unless_wifi() {
        assert_eq!(bind_addr(false), "127.0.0.1:9876");
        assert_eq!(bind_addr(true), "0.0.0.0:9876");
        assert_eq!(Cfg::default(), Cfg { on: true, wifi: false, sim: false });
    }
}
