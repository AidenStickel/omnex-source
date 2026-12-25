//! N206: Home AI on every device. Your phone and laptop use the home AI on this PC through Omnex's
//! live link (link.rs: signed-in devices only, private addresses only, never an open engine port) or,
//! when the PC can't be reached, through the sync server (mobile.rs relay).
//!
//! - A queue: the home engine has one or two slots (Strata, llama.cpp), so questions from devices
//!   wait their turn and see their place and the expected wait (`queue` events on the live link).
//! - A limit per device: open questions at once and questions per hour.
//! - A lost connection doesn't lose the answer: the slot stays taken until the answer is finished and
//!   saved in the chat, and the phone reads it from there. A device that leaves while still waiting
//!   gives up its place.
//! - Wake-on-LAN: the PC publishes its network card's address with the live-link details, so the
//!   phone can wake it from the same Wi-Fi (the network has to allow it; mobile data can't).
//!
//! No AI is used here.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

use crate::gateway::{ChatEvent, Sink};
use crate::storage::Db;

/// Per computer (device.* never syncs).
pub const SETTING: &str = "device.homeAi";
/// The most questions waiting at once, from all devices together.
pub const MAX_WAITING: usize = 20;
/// Expected answer time before any answer has been timed.
const DEFAULT_ANSWER_SECS: u64 = 30;
/// How often a waiting device hears its place even when it doesn't change.
const UPDATE_EVERY: Duration = Duration::from_secs(10);
/// A question to the home AI sent through the sync server may wait this long for the PC to wake.
pub const HOME_RELAY_MAX_AGE_MS: i64 = 12 * 3_600_000;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    /// Answers the home engine works on at once (1 to 4).
    #[serde(default = "one")]
    pub slots: usize,
    /// Questions one device may have open (answering or waiting) at once.
    #[serde(default = "two")]
    pub per_device_open: usize,
    /// Questions one device may ask in an hour.
    #[serde(default = "sixty")]
    pub per_device_hour: usize,
}

fn one() -> usize {
    1
}
fn two() -> usize {
    2
}
fn sixty() -> usize {
    60
}

impl Default for Limits {
    fn default() -> Self {
        Limits { slots: 1, per_device_open: 2, per_device_hour: 60 }
    }
}

impl Limits {
    pub fn clamped(self) -> Limits {
        Limits { slots: self.slots.clamp(1, 4), per_device_open: self.per_device_open.clamp(1, 10), per_device_hour: self.per_device_hour.clamp(1, 1000) }
    }
}

pub fn load_limits(db: &Db) -> Limits {
    db.setting_get(SETTING).ok().flatten().and_then(|s| serde_json::from_str::<Limits>(&s).ok()).unwrap_or_default().clamped()
}

/// The home AI = a local provider that really runs on this PC (not a remote endpoint or an Ollama cloud model).
pub fn is_home(db: &Db, provider_id: &str, model: &str) -> bool {
    let Some(d) = crate::providers::def(provider_id) else { return false };
    crate::providers::effective_kind(d, &crate::gateway::endpoint(db, d), model) == crate::providers::Kind::Local
}

/// A device's name for the queue: the id the phone sends, cleaned up; "a device" without one.
pub fn device_key(header: Option<&str>) -> String {
    let k: String = header.unwrap_or("").trim().chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':')).take(80).collect();
    if k.is_empty() { "a device".into() } else { k }
}

// ---------------------------------------------------------------- the queue

struct Running {
    ticket: u64,
    device: String,
    started: Instant,
}

struct Waiting {
    ticket: u64,
    device: String,
}

#[derive(Default)]
struct St {
    next: u64,
    running: Vec<Running>,
    waiting: VecDeque<Waiting>,
    /// When each device asked (ms), for the hourly limit.
    asked: HashMap<String, VecDeque<i64>>,
    /// How long recent answers took (ms).
    took: VecDeque<u64>,
}

pub struct HomeQueue {
    st: Mutex<St>,
    limits: Mutex<Limits>,
    changed: tokio::sync::Notify,
}

/// A place in the queue. Dropping it gives the place (or the slot) back.
pub struct Ticket {
    q: Arc<HomeQueue>,
    pub id: u64,
}

impl Drop for Ticket {
    fn drop(&mut self) {
        self.q.leave(self.id);
    }
}

/// Where a question stands. `position` 0: being answered; 1: next.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub position: usize,
    pub ahead: usize,
    pub wait_seconds: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub limits: Limits,
    /// Devices being answered now.
    pub running: Vec<String>,
    /// Devices waiting, first in line first.
    pub waiting: Vec<String>,
    pub answer_seconds: u64,
}

impl HomeQueue {
    pub fn new(limits: Limits) -> Arc<Self> {
        Arc::new(HomeQueue { st: Mutex::new(St::default()), limits: Mutex::new(limits.clamped()), changed: tokio::sync::Notify::new() })
    }

    fn lim(&self) -> Limits {
        *self.limits.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn set_limits(&self, l: Limits) {
        *self.limits.lock().unwrap_or_else(|e| e.into_inner()) = l.clamped();
        let mut st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        Self::promote(&mut st, l.clamped().slots);
        drop(st);
        self.changed.notify_waiters();
    }

    fn promote(st: &mut St, slots: usize) {
        while st.running.len() < slots {
            let Some(w) = st.waiting.pop_front() else { break };
            st.running.push(Running { ticket: w.ticket, device: w.device, started: Instant::now() });
        }
    }

    fn avg_ms(st: &St) -> u64 {
        if st.took.is_empty() { DEFAULT_ANSWER_SECS * 1000 } else { st.took.iter().sum::<u64>() / st.took.len() as u64 }
    }

    /// Joins the queue for `device`, or says why not (a limit).
    pub fn join(self: &Arc<Self>, device: &str, now: i64) -> Result<Ticket, String> {
        let l = self.lim();
        let mut st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        let asked = st.asked.entry(device.to_string()).or_default();
        while asked.front().is_some_and(|t| now - *t >= 3_600_000) {
            asked.pop_front();
        }
        if asked.len() >= l.per_device_hour {
            return Err(format!("This device asked the home AI {} times in the last hour, its limit. Try again later, or raise the limit on your PC (Connections → Home AI for your devices).", l.per_device_hour));
        }
        let open = st.running.iter().filter(|r| r.device == device).count() + st.waiting.iter().filter(|w| w.device == device).count();
        if open >= l.per_device_open {
            return Err(format!("This device already has {open} question{} with the home AI. Wait for an answer first.", if open == 1 { "" } else { "s" }));
        }
        if st.waiting.len() >= MAX_WAITING {
            return Err(format!("The home AI is busy ({MAX_WAITING} questions waiting). Try again in a few minutes."));
        }
        st.asked.get_mut(device).expect("entry above").push_back(now);
        st.next += 1;
        let id = st.next;
        st.waiting.push_back(Waiting { ticket: id, device: device.to_string() });
        Self::promote(&mut st, l.slots);
        drop(st);
        self.changed.notify_waiters();
        Ok(Ticket { q: self.clone(), id })
    }

    pub fn place(&self, id: u64) -> Option<Place> {
        let st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        if st.running.iter().any(|r| r.ticket == id) {
            return Some(Place { position: 0, ahead: 0, wait_seconds: 0 });
        }
        let i = st.waiting.iter().position(|w| w.ticket == id)?;
        let slots = self.lim().slots.max(1);
        // Answers ahead of this one finish `slots` at a time.
        let rounds = (i / slots + 1) as u64;
        Some(Place { position: i + 1, ahead: i + st.running.len(), wait_seconds: rounds * Self::avg_ms(&st) / 1000 })
    }

    fn leave(&self, id: u64) {
        let slots = self.lim().slots;
        let mut st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = st.running.iter().position(|r| r.ticket == id) {
            let r = st.running.remove(i);
            let ms = r.started.elapsed().as_millis() as u64;
            st.took.push_back(ms.max(1));
            while st.took.len() > 20 {
                st.took.pop_front();
            }
        } else {
            st.waiting.retain(|w| w.ticket != id);
        }
        Self::promote(&mut st, slots);
        drop(st);
        self.changed.notify_waiters();
    }

    /// Waits until `t` is being answered. `update` hears the place when it changes (and every 10
    /// seconds); `gone` says the device left. Returns false when it left (or `update` said stop).
    pub async fn turn(&self, t: &Ticket, mut update: impl FnMut(&Place) -> bool, gone: impl Fn() -> bool) -> bool {
        let mut last: Option<(Place, Instant)> = None;
        loop {
            let notified = self.changed.notified();
            let Some(p) = self.place(t.id) else { return false };
            if p.position == 0 {
                return true;
            }
            if gone() {
                return false;
            }
            let due = last.as_ref().is_none_or(|(lp, at)| lp.position != p.position || at.elapsed() >= UPDATE_EVERY);
            if due {
                if !update(&p) {
                    return false;
                }
                last = Some((p, Instant::now()));
            }
            let _ = tokio::time::timeout(Duration::from_millis(500), notified).await;
        }
    }

    pub fn view(&self) -> View {
        let st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        View {
            limits: self.lim(),
            running: st.running.iter().map(|r| r.device.clone()).collect(),
            waiting: st.waiting.iter().map(|w| w.device.clone()).collect(),
            answer_seconds: Self::avg_ms(&st) / 1000,
        }
    }
}

/// The app's queue (limits from the setting, loaded at start and when changed).
pub static HOME: LazyLock<Arc<HomeQueue>> = LazyLock::new(|| HomeQueue::new(Limits::default()));

/// Waits for the home AI, then starts the chat. Returns two streams for the device, in order:
/// first `{"event":"queue","data":Place}` values and then one `{"event":"conversation"...}` (or a
/// `finished` error), then the chat's own events. `start` gets a sink that gives the slot back when
/// the answer finishes (or when the chat ends without one); it returns the conversation event's data.
/// If the device leaves while waiting, `start` is never called.
pub fn queued<S>(ticket: Ticket, start: S) -> (UnboundedReceiver<Value>, UnboundedReceiver<ChatEvent>)
where
    S: FnOnce(Sink) -> Result<Value, String> + Send + 'static,
{
    let (qtx, qrx) = unbounded_channel::<Value>();
    let (ctx, crx) = unbounded_channel::<ChatEvent>();
    tokio::spawn(async move {
        let q = ticket.q.clone();
        let ready = q.turn(&ticket, |p| qtx.send(json!({ "event": "queue", "data": p })).is_ok(), || qtx.is_closed()).await;
        if !ready {
            return; // left while waiting: the ticket drops here and the next device moves up
        }
        let slot = Arc::new(Mutex::new(Some(ticket)));
        let sink: Sink = Arc::new(move |e: ChatEvent| {
            let finished = matches!(e, ChatEvent::Finished { .. });
            let _ = ctx.send(e); // the device may be gone; the answer is saved in the chat anyway
            if finished {
                slot.lock().unwrap_or_else(|e| e.into_inner()).take();
            }
        });
        let _ = match start(sink) {
            Ok(conv) => qtx.send(json!({ "event": "conversation", "data": conv })),
            Err(e) => qtx.send(json!({ "event": "finished", "data": { "status": "error", "error": e, "usage": null } })),
        };
    });
    (qrx, crx)
}

/// Whether a relayed request (sync server) is too old to run. Questions for the home AI may wait for
/// the PC to wake (12 hours); everything else keeps the 10-minute rule (5.12 SRV-27).
pub fn relay_stale(kind: &str, home: bool, age_ms: i64, normal_max_ms: i64) -> bool {
    if kind == "chat" && home { age_ms > HOME_RELAY_MAX_AGE_MS } else { age_ms > normal_max_ms }
}

// ---------------------------------------------------------------- wake-on-LAN details

/// The network card address (MAC) and broadcast address the phone needs to wake this PC.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Wake {
    pub mac: String,
    pub broadcast: String,
}

fn norm_mac(s: &str) -> Option<String> {
    let hex: String = s.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    let seps = s.chars().filter(|c| matches!(c, '-' | ':')).count();
    if hex.len() != 12 || seps != 5 || hex.chars().all(|c| c == '0') {
        return None;
    }
    Some(hex.as_bytes().chunks(2).map(|p| String::from_utf8_lossy(p).to_ascii_uppercase()).collect::<Vec<_>>().join(":"))
}

fn broadcast_of(ip: std::net::Ipv4Addr, mask: std::net::Ipv4Addr) -> String {
    let (i, m) = (u32::from(ip), u32::from(mask));
    std::net::Ipv4Addr::from(i | !m).to_string()
}

fn first_ipv4(s: &str) -> Option<std::net::Ipv4Addr> {
    let t: String = s.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    t.parse().ok()
}

/// From Windows' `ipconfig /all`: the adapter that holds `ip`.
pub fn wake_from_ipconfig(text: &str, ip: &str) -> Option<Wake> {
    let want: std::net::Ipv4Addr = ip.parse().ok()?;
    // Adapters start at a line with no leading space.
    let mut blocks: Vec<Vec<&str>> = Vec::new();
    for line in text.lines() {
        if !line.starts_with(' ') && !line.trim().is_empty() {
            blocks.push(vec![]);
        }
        if let Some(b) = blocks.last_mut() {
            b.push(line);
        }
    }
    for b in blocks {
        let value = |label: &str| b.iter().find(|l| l.trim_start().starts_with(label)).and_then(|l| l.split_once(':').map(|(_, v)| v.trim().to_string()));
        let has_ip = b.iter().any(|l| l.trim_start().starts_with("IPv4 Address") && l.split_once(':').and_then(|(_, v)| first_ipv4(v)) == Some(want));
        if !has_ip {
            continue;
        }
        let mac = norm_mac(&value("Physical Address")?)?;
        let mask = value("Subnet Mask").and_then(|m| first_ipv4(&m)).unwrap_or(std::net::Ipv4Addr::new(255, 255, 255, 0));
        return Some(Wake { mac, broadcast: broadcast_of(want, mask) });
    }
    None
}

/// From `ifconfig` (macOS, Linux net-tools): the interface that holds `ip`.
pub fn wake_from_ifconfig(text: &str, ip: &str) -> Option<Wake> {
    let want: std::net::Ipv4Addr = ip.parse().ok()?;
    let mut blocks: Vec<Vec<&str>> = Vec::new();
    for line in text.lines() {
        if !line.starts_with([' ', '\t']) && !line.trim().is_empty() {
            blocks.push(vec![]);
        }
        if let Some(b) = blocks.last_mut() {
            b.push(line);
        }
    }
    for b in blocks {
        let words: Vec<&str> = b.iter().flat_map(|l| l.split_whitespace()).collect();
        let after = |k: &str| words.iter().position(|w| *w == k).and_then(|i| words.get(i + 1)).copied();
        if after("inet").and_then(|v| v.trim_start_matches("addr:").parse::<std::net::Ipv4Addr>().ok()) != Some(want) {
            continue;
        }
        let mac = after("ether").and_then(norm_mac)?;
        let broadcast = after("broadcast").and_then(|b| b.parse::<std::net::Ipv4Addr>().ok()).map(|b| b.to_string()).or_else(|| {
            let m = after("netmask")?;
            let mask = if let Some(hex) = m.strip_prefix("0x") { std::net::Ipv4Addr::from(u32::from_str_radix(hex, 16).ok()?) } else { m.parse().ok()? };
            Some(broadcast_of(want, mask))
        });
        return Some(Wake { mac, broadcast: broadcast.unwrap_or_else(|| broadcast_of(want, std::net::Ipv4Addr::new(255, 255, 255, 0))) });
    }
    None
}

/// This PC's wake details for its home-network address, or None (no wired/Wi-Fi card found).
pub fn wake_info(ip: &str) -> Option<Wake> {
    let run = |prog: &str, args: &[&str]| -> Option<String> {
        let mut c = std::process::Command::new(prog);
        c.args(args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        c.output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
    };
    if cfg!(windows) {
        return wake_from_ipconfig(&run("ipconfig", &["/all"])?, ip);
    }
    if let Some(w) = run("ifconfig", &[]).and_then(|t| wake_from_ifconfig(&t, ip)) {
        return Some(w);
    }
    // Linux without net-tools: `ip -o -4 addr` names the interface; its address is in /sys.
    let out = run("ip", &["-o", "-4", "addr", "show"])?;
    let line = out.lines().find(|l| l.split_whitespace().any(|w| w.split('/').next() == Some(ip)))?;
    let iface = line.split_whitespace().nth(1)?;
    let mac = norm_mac(std::fs::read_to_string(format!("/sys/class/net/{iface}/address")).ok()?.trim())?;
    let words: Vec<&str> = line.split_whitespace().collect();
    let broadcast = words.iter().position(|w| *w == "brd").and_then(|i| words.get(i + 1)).map(|s| s.to_string()).unwrap_or_else(|| "255.255.255.255".into());
    Some(Wake { mac, broadcast })
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn home_ai_queue() -> View {
    HOME.view()
}

#[tauri::command]
pub fn home_ai_limits_set(db: tauri::State<'_, Db>, limits: Limits) -> crate::error::AppResult<View> {
    let l = limits.clamped();
    db.setting_set(SETTING, &serde_json::to_string(&l).unwrap_or_default())?;
    HOME.set_limits(l);
    let _ = db.audit("home_ai.limits", &format!("{} slot(s), {} open, {}/hour per device", l.slots, l.per_device_open, l.per_device_hour));
    Ok(HOME.view())
}

/// Called at start: the saved limits.
pub fn start(db: &Db) {
    HOME.set_limits(load_limits(db));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::now_ms;

    fn limits(slots: usize) -> Limits {
        Limits { slots, per_device_open: 2, per_device_hour: 60 }
    }

    /// A pretend chat: `start` hands its sink to the test, which then answers.
    fn pretend(tx: tokio::sync::mpsc::UnboundedSender<Sink>, conv: &str) -> impl FnOnce(Sink) -> Result<Value, String> + Send + 'static {
        let conv = conv.to_string();
        move |sink: Sink| {
            let _ = tx.send(sink);
            Ok(json!({ "conversationId": conv, "streamId": "s", "messageId": "m" }))
        }
    }

    fn finish(sink: &Sink) {
        sink(ChatEvent::Delta { text: "home answer".into() });
        sink(ChatEvent::Finished { status: "complete".into(), error: None, usage: None });
    }

    async fn next(rx: &mut UnboundedReceiver<Value>) -> Value {
        tokio::time::timeout(Duration::from_secs(5), rx.recv()).await.expect("an event in time").expect("stream open")
    }

    #[tokio::test]
    async fn two_devices_at_once_take_turns_and_see_the_wait() {
        let q = HomeQueue::new(limits(1));
        let (stx, mut srx) = unbounded_channel::<Sink>();
        let (mut qa, mut ca) = queued(q.join("phone", 0).unwrap(), pretend(stx.clone(), "c-phone"));
        assert_eq!(next(&mut qa).await["event"], "conversation", "the first device starts at once");
        let sink_a = srx.recv().await.unwrap();
        let (mut qb, mut cb) = queued(q.join("laptop", 0).unwrap(), pretend(stx.clone(), "c-laptop"));
        let w = next(&mut qb).await;
        assert_eq!(w["event"], "queue");
        assert_eq!(w["data"]["position"], 1);
        assert_eq!(w["data"]["ahead"], 1);
        assert_eq!(w["data"]["waitSeconds"], DEFAULT_ANSWER_SECS, "the expected wait before any answer was timed");
        assert_eq!(q.view().running, ["phone"]);
        assert_eq!(q.view().waiting, ["laptop"]);
        // The phone's answer finishes: the laptop starts.
        finish(&sink_a);
        assert!(matches!(ca.recv().await, Some(ChatEvent::Delta { .. })));
        let c = next(&mut qb).await;
        assert_eq!((c["event"].as_str(), c["data"]["conversationId"].as_str()), (Some("conversation"), Some("c-laptop")));
        let sink_b = srx.recv().await.unwrap();
        finish(&sink_b);
        assert!(matches!(cb.recv().await, Some(ChatEvent::Delta { .. })));
        assert!(q.view().running.is_empty() && q.view().waiting.is_empty());
    }

    #[tokio::test]
    async fn a_lost_connection_mid_answer_keeps_the_slot_until_the_answer_is_saved() {
        let q = HomeQueue::new(limits(1));
        let (stx, mut srx) = unbounded_channel::<Sink>();
        let (mut qa, ca) = queued(q.join("phone", 0).unwrap(), pretend(stx.clone(), "c1"));
        assert_eq!(next(&mut qa).await["event"], "conversation");
        let sink_a = srx.recv().await.unwrap();
        // The phone drops off mobile data in the middle of the answer.
        drop(qa);
        drop(ca);
        let (mut qb, _cb) = queued(q.join("laptop", 0).unwrap(), pretend(stx.clone(), "c2"));
        assert_eq!(next(&mut qb).await["event"], "queue");
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(q.view().running, ["phone"], "the answer keeps going (the gateway saves it in the chat)");
        sink_a(ChatEvent::Delta { text: "still answering".into() }); // nobody listens: no panic
        finish(&sink_a);
        assert_eq!(next(&mut qb).await["event"], "conversation", "the slot is given back once the answer is done");
    }

    #[tokio::test]
    async fn a_device_that_leaves_while_waiting_gives_up_its_place() {
        let q = HomeQueue::new(limits(1));
        let (stx, mut srx) = unbounded_channel::<Sink>();
        let (mut qa, _ca) = queued(q.join("phone", 0).unwrap(), pretend(stx.clone(), "a"));
        assert_eq!(next(&mut qa).await["event"], "conversation");
        let sink_a = srx.recv().await.unwrap();
        let (mut qb, cb) = queued(q.join("laptop", 0).unwrap(), pretend(stx.clone(), "b"));
        let (mut qc, _cc) = queued(q.join("tablet", 0).unwrap(), pretend(stx.clone(), "c"));
        assert_eq!(next(&mut qb).await["data"]["position"], 1);
        assert_eq!(next(&mut qc).await["data"]["position"], 2);
        drop(qb);
        drop(cb);
        // The tablet moves up without waiting for the 10-second refresh.
        let moved = next(&mut qc).await;
        assert_eq!((moved["event"].as_str(), moved["data"]["position"].as_u64()), (Some("queue"), Some(1)));
        assert_eq!(q.view().waiting, ["tablet"]);
        finish(&sink_a);
        let c = next(&mut qc).await;
        assert_eq!(c["data"]["conversationId"], "c", "the laptop's chat never started");
        let _ = srx.recv().await.unwrap();
        assert!(srx.try_recv().is_err());
    }

    #[tokio::test]
    async fn a_chat_that_fails_to_start_gives_the_slot_back() {
        let q = HomeQueue::new(limits(1));
        let (mut qa, _ca) = queued(q.join("phone", 0).unwrap(), |_sink| Err("Message is empty.".to_string()));
        let e = next(&mut qa).await;
        assert_eq!((e["event"].as_str(), e["data"]["status"].as_str(), e["data"]["error"].as_str()), (Some("finished"), Some("error"), Some("Message is empty.")));
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(q.view().running.is_empty());
        assert!(q.join("phone", 0).is_ok());
    }

    #[test]
    fn each_device_has_its_own_limits() {
        let q = HomeQueue::new(Limits { slots: 1, per_device_open: 2, per_device_hour: 3 });
        let a1 = q.join("phone", 0).unwrap();
        let _a2 = q.join("phone", 0).unwrap();
        let e = q.join("phone", 0).err().unwrap();
        assert!(e.contains("already has 2 questions"), "{e}");
        assert!(q.join("laptop", 0).is_ok(), "another device isn't blocked");
        drop(a1);
        let _a3 = q.join("phone", 1000).unwrap();
        // The hourly limit: a fourth question within the hour is refused, an hour later it's fine again.
        drop(_a3);
        drop(_a2);
        let e = q.join("phone", 2000).err().unwrap();
        assert!(e.contains("3 times in the last hour"), "{e}");
        assert!(q.join("phone", 3_600_001).is_ok());
        // The place estimate grows with the line and shrinks with more slots.
        let q = HomeQueue::new(Limits { slots: 1, per_device_open: 5, per_device_hour: 60 });
        let t: Vec<Ticket> = (0..4).map(|_| q.join("x", 0).unwrap()).collect();
        assert_eq!(q.place(t[0].id).unwrap().position, 0);
        assert_eq!(q.place(t[3].id).unwrap(), Place { position: 3, ahead: 3, wait_seconds: 3 * DEFAULT_ANSWER_SECS });
        q.set_limits(Limits { slots: 2, per_device_open: 5, per_device_hour: 60 });
        assert_eq!(q.place(t[1].id).unwrap().position, 0, "a second slot starts the next one");
        assert_eq!(q.place(t[3].id).unwrap(), Place { position: 2, ahead: 3, wait_seconds: DEFAULT_ANSWER_SECS });
    }

    #[test]
    fn limits_are_kept_sensible_and_old_settings_load() {
        assert_eq!(Limits { slots: 0, per_device_open: 0, per_device_hour: 0 }.clamped(), Limits { slots: 1, per_device_open: 1, per_device_hour: 1 });
        assert_eq!(Limits { slots: 99, per_device_open: 99, per_device_hour: 99_999 }.clamped(), Limits { slots: 4, per_device_open: 10, per_device_hour: 1000 });
        let l: Limits = serde_json::from_str(r#"{"slots":2}"#).unwrap();
        assert_eq!(l, Limits { slots: 2, per_device_open: 2, per_device_hour: 60 });
        assert_eq!(device_key(Some(" phone-1234\n<script> ")), "phone-1234script");
        assert_eq!(device_key(None), "a device");
    }

    #[test]
    fn a_question_for_the_home_ai_waits_for_a_sleeping_pc() {
        let ten = 10 * 60_000;
        assert!(!relay_stale("chat", true, 11 * 60_000, ten), "home AI: the PC may be asleep; wait");
        assert!(!relay_stale("chat", true, 11 * 3_600_000, ten));
        assert!(relay_stale("chat", true, 13 * 3_600_000, ten), "but not forever");
        assert!(relay_stale("chat", false, 11 * 60_000, ten), "cloud chats keep the 10-minute rule");
        assert!(relay_stale("control", true, 11 * 60_000, ten), "controls too");
    }

    #[test]
    fn wake_details_come_from_the_card_that_holds_the_home_address() {
        let ipconfig = "Windows IP Configuration\r\n\r\n   Host Name . . . . . . . . . . . . : PC\r\n\r\nEthernet adapter vEthernet (WSL):\r\n\r\n   Physical Address. . . . . . . . . : 00-15-5D-11-22-33\r\n   IPv4 Address. . . . . . . . . . . : 172.20.0.1(Preferred) \r\n   Subnet Mask . . . . . . . . . . . : 255.255.240.0\r\n\r\nEthernet adapter Ethernet:\r\n\r\n   Description . . . . . . . . . . . : Realtek PCIe GbE\r\n   Physical Address. . . . . . . . . : 2C-F0-5D-AA-BB-CC\r\n   DHCP Enabled. . . . . . . . . . . : Yes\r\n   IPv4 Address. . . . . . . . . . . : 192.168.1.20(Preferred) \r\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\r\n";
        assert_eq!(wake_from_ipconfig(ipconfig, "192.168.1.20"), Some(Wake { mac: "2C:F0:5D:AA:BB:CC".into(), broadcast: "192.168.1.255".into() }));
        assert_eq!(wake_from_ipconfig(ipconfig, "172.20.0.1").unwrap().broadcast, "172.20.15.255");
        assert_eq!(wake_from_ipconfig(ipconfig, "10.0.0.9"), None);
        let mac = "en0: flags=8863<UP,BROADCAST,RUNNING> mtu 1500\n\tether a4:83:e7:01:02:03\n\tinet6 fe80::1%en0 prefixlen 64\n\tinet 192.168.1.30 netmask 0xffffff00 broadcast 192.168.1.255\nlo0: flags=8049<UP,LOOPBACK> mtu 16384\n\tinet 127.0.0.1 netmask 0xff000000\n";
        assert_eq!(wake_from_ifconfig(mac, "192.168.1.30"), Some(Wake { mac: "A4:83:E7:01:02:03".into(), broadcast: "192.168.1.255".into() }));
        let linux = "eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet 10.0.0.7  netmask 255.255.255.0\n        ether 52:54:00:12:34:56  txqueuelen 1000  (Ethernet)\n";
        assert_eq!(wake_from_ifconfig(linux, "10.0.0.7"), Some(Wake { mac: "52:54:00:12:34:56".into(), broadcast: "10.0.0.255".into() }));
        assert_eq!(norm_mac("00-00-00-00-00-00"), None, "an empty address can't wake anything");
        assert_eq!(norm_mac("2cf05daabbcc"), None);
    }

    /// Live check (run by hand): two devices ask the home AI (LM Studio, qwen3.5-4b) at once through
    /// the queue; the second waits, and both get an answer. Needs LM Studio on 127.0.0.1:1234.
    /// `cargo test live_two_devices_share_the_home_ai -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn live_two_devices_share_the_home_ai() {
        let q = HomeQueue::new(limits(1));
        let ask = |question: &'static str| {
            move |sink: Sink| {
                tokio::spawn(async move {
                    let body = json!({ "model": "qwen3.5-4b", "messages": [{ "role": "user", "content": question }], "max_tokens": 40, "temperature": 0, "reasoning_effort": "none" });
                    let c = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(300)).build().unwrap();
                    let v: Value = c.post("http://127.0.0.1:1234/v1/chat/completions").json(&body).send().await.unwrap().json().await.unwrap();
                    sink(ChatEvent::Delta { text: v["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string() });
                    sink(ChatEvent::Finished { status: "complete".into(), error: None, usage: None });
                });
                Ok(json!({ "conversationId": question }))
            }
        };
        let (mut qa, mut ca) = queued(q.join("phone", now_ms()).unwrap(), ask("Say hello in three words."));
        let (mut qb, mut cb) = queued(q.join("laptop", now_ms()).unwrap(), ask("Name one colour."));
        assert_eq!(next(&mut qa).await["event"], "conversation");
        let w = next(&mut qb).await;
        println!("laptop: {w}");
        assert_eq!(w["event"], "queue");
        let mut answers = Vec::new();
        for c in [&mut ca, &mut cb] {
            let mut text = String::new();
            while let Some(e) = tokio::time::timeout(Duration::from_secs(300), c.recv()).await.unwrap() {
                match e {
                    ChatEvent::Delta { text: t } => text.push_str(&t),
                    ChatEvent::Finished { .. } => break,
                    _ => {}
                }
            }
            if answers.is_empty() {
                // The laptop starts only now.
                loop {
                    let e = next(&mut qb).await;
                    if e["event"] == "conversation" {
                        break;
                    }
                }
            }
            println!("answer: {text}");
            answers.push(text);
        }
        assert!(answers.iter().all(|a| !a.trim().is_empty()), "{answers:?}");
    }
}
