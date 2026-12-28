//! What Omnex knows about gloves: the paired list, every glove seen lately, and the rules for each datagram.
//! Pairing gates everything: an unpaired glove only shows up under "Found" (so the owner can pair it); its finger
//! data never reaches the window. Simulated gloves (ids starting `sim-`) count only while "Simulate a glove" is on
//! and only from this PC. A flood from one address is cut at 400 packets a second. Pure (no sockets), tested.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::packet::{self, Frame, Packet};

/// Packets per second one address may send before the rest of that second is dropped.
pub const FLOOD_LIMIT: u32 = 400;
/// At most this many gloves are remembered as seen (the oldest unpaired one makes room).
pub const MAX_SEEN: usize = 16;
/// A glove not heard from for this long leaves the Found list.
pub const FORGET_AFTER: Duration = Duration::from_secs(30);
/// Frames older than this are not sent to the window (the window's own freshness limit is 150 ms).
pub const FRAME_FRESH: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paired {
    pub id: String,
    pub hand: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct Seen {
    pub id: String,
    pub hand: String,
    pub name: Option<String>,
    pub fw: Option<String>,
    pub addr: SocketAddr,
    pub last: Instant,
    pub frame: Option<Frame>,
    pub seq: Option<u32>,
    pub battery: Option<u8>,
    pub rate: f32,
    count: u32,
    window: Instant,
}

/// One glove as the Settings card lists it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GloveInfo {
    pub id: String,
    pub hand: String,
    pub name: String,
    pub fw: String,
    pub paired: bool,
    pub sim: bool,
    pub battery: Option<u8>,
    /// Packets a second.
    pub rate: f32,
    /// Milliseconds since the last packet (None = paired but not seen since Omnex started).
    pub age_ms: Option<u64>,
    pub addr: String,
    pub rssi: Option<i16>,
}

/// One paired glove's latest fingers, as the window gets them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameOut {
    #[serde(flatten)]
    pub frame: Frame,
    pub rate: f32,
    pub age_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// A paired glove's new fingers.
    Frame,
    /// Something the Found list shows changed (a new glove, a hello).
    Listed,
    /// Seen, nothing new to show.
    Quiet,
    Rejected,
}

#[derive(Default)]
pub struct Hub {
    pub paired: Vec<Paired>,
    pub seen: HashMap<String, Seen>,
    pub sim: bool,
    pub rejected: u64,
    /// The last command a simulated glove received (for the haptic test without hardware).
    pub sim_buzz: Option<String>,
    flood: HashMap<IpAddr, (Instant, u32)>,
}

impl Hub {
    pub fn new(paired: Vec<Paired>) -> Self {
        Hub { paired, ..Default::default() }
    }

    pub fn is_sim(id: &str) -> bool {
        id.starts_with("sim-")
    }

    pub fn is_paired(&self, id: &str) -> bool {
        if Self::is_sim(id) {
            return self.sim;
        }
        self.paired.iter().any(|p| p.id == id)
    }

    fn flooded(&mut self, ip: IpAddr, now: Instant) -> bool {
        if self.flood.len() > 64 && !self.flood.contains_key(&ip) {
            self.flood.retain(|_, (t, _)| now.duration_since(*t) < Duration::from_secs(1));
            if self.flood.len() > 64 {
                return true;
            }
        }
        let e = self.flood.entry(ip).or_insert((now, 0));
        if now.duration_since(e.0) >= Duration::from_secs(1) {
            *e = (now, 0);
        }
        e.1 += 1;
        e.1 > FLOOD_LIMIT
    }

    fn make_room(&mut self, now: Instant) {
        self.seen.retain(|_, s| now.duration_since(s.last) < FORGET_AFTER);
        while self.seen.len() >= MAX_SEEN {
            let oldest = self.seen.values().filter(|s| !self.paired.iter().any(|p| p.id == s.id)).min_by_key(|s| s.last).map(|s| s.id.clone());
            match oldest {
                Some(id) => self.seen.remove(&id),
                None => break,
            };
        }
    }

    /// One datagram from `from`. Returns what changed and, for a paired glove's hello, the welcome to send back.
    pub fn on_datagram(&mut self, bytes: &[u8], from: SocketAddr, now: Instant) -> (Outcome, Option<String>) {
        if self.flooded(from.ip(), now) {
            self.rejected += 1;
            return (Outcome::Rejected, None);
        }
        let Ok(p) = packet::parse(bytes) else {
            self.rejected += 1;
            return (Outcome::Rejected, None);
        };
        let (id, hand) = match &p {
            Packet::Hello(h) => (h.id.clone(), h.hand.clone()),
            Packet::Data(f) => (f.id.clone(), f.hand.clone()),
        };
        // A simulated glove only from this PC, and only while simulating.
        if Self::is_sim(&id) && (!from.ip().is_loopback() || !self.sim) {
            self.rejected += 1;
            return (Outcome::Rejected, None);
        }
        let new = !self.seen.contains_key(&id);
        if new {
            self.make_room(now);
            if self.seen.len() >= MAX_SEEN {
                self.rejected += 1;
                return (Outcome::Rejected, None);
            }
        }
        let s = self.seen.entry(id.clone()).or_insert_with(|| Seen { id: id.clone(), hand: hand.clone(), name: None, fw: None, addr: from, last: now, frame: None, seq: None, battery: None, rate: 0.0, count: 0, window: now });
        s.addr = from;
        s.hand = hand;
        s.last = now;
        s.count += 1;
        let span = now.duration_since(s.window);
        if span >= Duration::from_secs(1) {
            s.rate = s.count as f32 / span.as_secs_f32();
            s.count = 0;
            s.window = now;
        }
        let paired = self.is_paired(&id);
        match p {
            Packet::Hello(h) => {
                let s = self.seen.get_mut(&id).expect("just added");
                s.name = h.name.or(s.name.take());
                s.fw = h.fw.or(s.fw.take());
                if h.battery.is_some() {
                    s.battery = h.battery;
                }
                (Outcome::Listed, paired.then(packet::encode_welcome))
            }
            Packet::Data(f) => {
                let s = self.seen.get_mut(&id).expect("just added");
                if let Some(last) = s.seq
                    && !packet::is_newer(last, f.seq)
                {
                    return (Outcome::Quiet, None);
                }
                s.seq = Some(f.seq);
                if f.battery.is_some() {
                    s.battery = f.battery;
                }
                s.frame = Some(f);
                if new {
                    (Outcome::Listed, None)
                } else if paired {
                    (Outcome::Frame, None)
                } else {
                    (Outcome::Quiet, None)
                }
            }
        }
    }

    /// The latest fresh frame of every paired glove.
    pub fn frames(&self, now: Instant) -> Vec<FrameOut> {
        let mut out: Vec<FrameOut> = self
            .seen
            .values()
            .filter(|s| self.is_paired(&s.id) && now.duration_since(s.last) < FRAME_FRESH)
            .filter_map(|s| s.frame.clone().map(|frame| FrameOut { frame, rate: s.rate, age_ms: now.duration_since(s.last).as_millis() as u64 }))
            .collect();
        out.sort_by(|a, b| a.frame.id.cmp(&b.frame.id));
        out
    }

    /// Paired gloves first (seen or not), then the others seen lately.
    pub fn list(&self, now: Instant) -> Vec<GloveInfo> {
        let info = |s: Option<&Seen>, id: &str, hand: &str, name: &str| GloveInfo {
            id: id.to_string(),
            hand: s.map(|s| s.hand.clone()).unwrap_or_else(|| hand.to_string()),
            name: if !name.is_empty() { name.to_string() } else { s.and_then(|s| s.name.clone()).unwrap_or_default() },
            fw: s.and_then(|s| s.fw.clone()).unwrap_or_default(),
            paired: self.is_paired(id),
            sim: Self::is_sim(id),
            battery: s.and_then(|s| s.battery),
            rate: s.map(|s| if now.duration_since(s.last) > Duration::from_secs(2) { 0.0 } else { (s.rate * 10.0).round() / 10.0 }).unwrap_or(0.0),
            age_ms: s.map(|s| now.duration_since(s.last).as_millis() as u64),
            addr: s.map(|s| s.addr.ip().to_string()).unwrap_or_default(),
            rssi: s.and_then(|s| s.frame.as_ref().and_then(|f| f.rssi)),
        };
        let mut out: Vec<GloveInfo> = self.paired.iter().map(|p| info(self.seen.get(&p.id), &p.id, &p.hand, &p.name)).collect();
        let mut rest: Vec<&Seen> = self.seen.values().filter(|s| !self.paired.iter().any(|p| p.id == s.id) && now.duration_since(s.last) < FORGET_AFTER).collect();
        rest.sort_by(|a, b| a.id.cmp(&b.id));
        out.extend(rest.into_iter().map(|s| info(Some(s), &s.id, &s.hand, "")));
        out
    }

    /// Where a command for `who` goes: "L", "R", "both" or a glove id; only paired gloves heard in the last 5 s.
    pub fn targets(&self, who: &str, now: Instant) -> Vec<SocketAddr> {
        self.seen
            .values()
            .filter(|s| self.is_paired(&s.id) && now.duration_since(s.last) < Duration::from_secs(5))
            .filter(|s| who == "both" || s.hand == who || s.id == who)
            .map(|s| s.addr)
            .collect()
    }

    /// Anything heard in the last few seconds (the listener sends the Found list once a second while so).
    pub fn active(&self, now: Instant) -> bool {
        self.seen.values().any(|s| now.duration_since(s.last) < Duration::from_secs(5))
    }

    pub fn pair(&mut self, id: &str, name: &str) -> Result<(), &'static str> {
        if !packet::valid_id(id) || Self::is_sim(id) {
            return Err("That glove can't be paired.");
        }
        let hand = self.seen.get(id).map(|s| s.hand.clone()).ok_or("That glove isn't on the Found list right now.")?;
        let name: String = name.chars().filter(|c| !c.is_control()).take(32).collect();
        self.paired.retain(|p| p.id != id);
        self.paired.push(Paired { id: id.to_string(), hand, name });
        Ok(())
    }

    pub fn unpair(&mut self, id: &str) -> bool {
        let before = self.paired.len();
        self.paired.retain(|p| p.id != id);
        before != self.paired.len()
    }
}

/// The stored paired list (bad JSON or bad entries = nothing paired).
pub fn decode_paired(raw: Option<&str>) -> Vec<Paired> {
    let list: Vec<Paired> = raw.and_then(|r| serde_json::from_str(r).ok()).unwrap_or_default();
    list.into_iter().filter(|p| packet::valid_id(&p.id) && !Hub::is_sim(&p.id) && (p.hand == "L" || p.hand == "R")).take(MAX_SEEN).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn addr(s: &str) -> SocketAddr {
        s.parse().unwrap()
    }
    fn data(id: &str, hand: &str, seq: u32, f: f32) -> Vec<u8> {
        format!(r#"{{"v":1,"id":"{id}","hand":"{hand}","seq":{seq},"fingers":[{f},{f},{f},{f},{f}],"battery":80}}"#).into_bytes()
    }
    fn hello(id: &str, hand: &str) -> Vec<u8> {
        format!(r#"{{"v":1,"type":"hello","id":"{id}","hand":"{hand}","name":"My glove","fw":"1.0.0"}}"#).into_bytes()
    }

    #[test]
    fn unpaired_gloves_are_found_but_never_drive_anything() {
        let mut h = Hub::default();
        let t = Instant::now();
        let a = addr("192.168.1.50:4210");
        assert_eq!(h.on_datagram(&hello("glove-R1", "R"), a, t), (Outcome::Listed, None), "no welcome for an unpaired glove");
        assert_eq!(h.on_datagram(&data("glove-R1", "R", 1, 0.5), a, t).0, Outcome::Quiet);
        assert_eq!(h.on_datagram(&data("glove-R1", "R", 2, 0.5), a, t).0, Outcome::Quiet);
        assert!(h.frames(t).is_empty());
        assert!(h.targets("R", t).is_empty(), "no buzz to an unpaired glove");
        let l = h.list(t);
        assert_eq!(l.len(), 1);
        assert!(!l[0].paired);
        assert_eq!(l[0].name, "My glove");
        assert_eq!(l[0].battery, Some(80));

        h.pair("glove-R1", "Right").unwrap();
        assert_eq!(h.on_datagram(&hello("glove-R1", "R"), a, t).1.as_deref(), Some(r#"{"v":1,"cmd":"welcome","port":9876}"#));
        assert_eq!(h.on_datagram(&data("glove-R1", "R", 3, 0.7), a, t).0, Outcome::Frame);
        let f = h.frames(t);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].frame.fingers, [0.7; 5]);
        assert_eq!(h.targets("R", t), vec![a]);
        assert_eq!(h.targets("both", t), vec![a]);
        assert!(h.targets("L", t).is_empty());
        assert_eq!(h.list(t)[0].name, "Right");

        assert!(h.unpair("glove-R1"));
        assert_eq!(h.on_datagram(&data("glove-R1", "R", 4, 0.7), a, t).0, Outcome::Quiet);
        assert!(h.frames(t).is_empty());
    }

    #[test]
    fn late_packets_floods_and_garbage_are_dropped() {
        let mut h = Hub::new(vec![Paired { id: "g".into(), hand: "L".into(), name: String::new() }]);
        let t = Instant::now();
        let a = addr("10.0.0.2:5000");
        h.on_datagram(&data("g", "L", 10, 0.1), a, t);
        assert_eq!(h.on_datagram(&data("g", "L", 9, 0.9), a, t).0, Outcome::Quiet, "older than the last");
        assert_eq!(h.frames(t)[0].frame.fingers, [0.1; 5]);
        assert_eq!(h.on_datagram(b"garbage", a, t).0, Outcome::Rejected);
        let flood = addr("10.0.0.9:1");
        let mut last = Outcome::Quiet;
        for i in 0..(FLOOD_LIMIT + 5) {
            last = h.on_datagram(&data("x", "R", i + 1, 0.0), flood, t).0;
        }
        assert_eq!(last, Outcome::Rejected);
        // The next second it may send again.
        assert_ne!(h.on_datagram(&data("x", "R", 1000, 0.0), flood, t + Duration::from_millis(1001)).0, Outcome::Rejected);
    }

    #[test]
    fn many_fake_ids_cannot_fill_memory() {
        let mut h = Hub::new(vec![Paired { id: "mine".into(), hand: "R".into(), name: String::new() }]);
        let t = Instant::now();
        h.on_datagram(&data("mine", "R", 1, 0.0), addr("10.0.0.3:1"), t);
        for i in 0..100 {
            h.on_datagram(&data(&format!("fake{i}"), "L", 1, 0.0), addr(&format!("10.0.1.{}:1", i + 1)), t + Duration::from_millis(i));
        }
        assert!(h.seen.len() <= MAX_SEEN);
        assert!(h.seen.contains_key("mine"), "the paired glove is never evicted");
    }

    #[test]
    fn simulated_gloves_only_from_this_pc_while_simulating() {
        let mut h = Hub::default();
        let t = Instant::now();
        assert_eq!(h.on_datagram(&data("sim-R", "R", 1, 0.0), addr("127.0.0.1:6000"), t).0, Outcome::Rejected, "sim off");
        h.sim = true;
        assert_eq!(h.on_datagram(&data("sim-R", "R", 1, 0.0), addr("192.168.1.9:6000"), t).0, Outcome::Rejected, "not from this PC");
        assert_eq!(h.on_datagram(&data("sim-R", "R", 1, 0.0), addr("127.0.0.1:6000"), t).0, Outcome::Listed);
        assert_eq!(h.on_datagram(&data("sim-R", "R", 2, 0.4), addr("127.0.0.1:6000"), t).0, Outcome::Frame);
        assert!(h.list(t)[0].sim);
        assert!(h.pair("sim-R", "").is_err(), "simulated gloves aren't stored as paired");
    }

    #[test]
    fn frames_go_stale_and_the_list_forgets() {
        let mut h = Hub::new(vec![Paired { id: "g".into(), hand: "L".into(), name: "Left".into() }]);
        let t = Instant::now();
        h.on_datagram(&data("g", "L", 1, 0.0), addr("10.0.0.2:1"), t);
        h.on_datagram(&data("other", "R", 1, 0.0), addr("10.0.0.4:1"), t);
        assert_eq!(h.frames(t + Duration::from_millis(400)).len(), 1);
        assert!(h.frames(t + Duration::from_millis(600)).is_empty());
        let later = t + FORGET_AFTER + Duration::from_secs(1);
        let l = h.list(later);
        assert_eq!(l.len(), 1, "the paired glove stays listed; the other is forgotten");
        assert_eq!(l[0].rate, 0.0);
        assert!(!h.active(later));
    }

    #[test]
    fn pairing_needs_a_found_glove_and_the_stored_list_is_checked() {
        let mut h = Hub::default();
        assert!(h.pair("nobody", "").is_err());
        let p = decode_paired(Some(r#"[{"id":"g1","hand":"L","name":"Left"},{"id":"bad id","hand":"L"},{"id":"sim-L","hand":"L"},{"id":"g2","hand":"Q"}]"#));
        assert_eq!(p, vec![Paired { id: "g1".into(), hand: "L".into(), name: "Left".into() }]);
        assert!(decode_paired(Some("not json")).is_empty());
        assert!(decode_paired(None).is_empty());
    }
}
