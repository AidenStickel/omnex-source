//! The UDP listener (one background thread, std only). It blocks in `recv_from` with a half-second timeout, so
//! with no glove it wakes twice a second to check its stop flag and costs nothing else. Paired gloves' frames go
//! out at most 60 times a second (the newest of each glove); the Found list goes out when it changes and once a
//! second while any glove is talking. The simulated glove is a second thread that sends real packets to the
//! listener from 127.0.0.1, so the whole path is the same as with hardware.

use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::hub::{FrameOut, Hub, Outcome};
use super::packet::MAX_PACKET;

/// At most one frames event every 16 ms (~60 a second).
pub const EMIT_EVERY: Duration = Duration::from_millis(16);
const IDLE_WAKE: Duration = Duration::from_millis(500);

pub enum Out {
    Frames(Vec<FrameOut>),
    List,
}

pub type Sink = Arc<dyn Fn(Out) + Send + Sync>;

pub struct Listener {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    sock: UdpSocket,
    pub local: SocketAddr,
}

impl Listener {
    /// Sends one command to each address (errors are ignored: a glove that went away just misses its buzz).
    pub fn send(&self, msg: &str, to: &[SocketAddr]) -> usize {
        to.iter().filter(|a| self.sock.send_to(msg.as_bytes(), a).is_ok()).count()
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

/// Binds `bind` (for example 127.0.0.1:9876 or 0.0.0.0:9876) and starts the thread.
pub fn spawn(bind: &str, hub: Arc<Mutex<Hub>>, sink: Sink) -> std::io::Result<Listener> {
    let sock = UdpSocket::bind(bind)?;
    sock.set_read_timeout(Some(IDLE_WAKE))?;
    let local = sock.local_addr()?;
    let rx = sock.try_clone()?;
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::Builder::new().name("omnex-gloves".into()).spawn(move || run(rx, hub, sink, flag))?;
    Ok(Listener { stop, thread: Some(thread), sock, local })
}

fn run(sock: UdpSocket, hub: Arc<Mutex<Hub>>, sink: Sink, stop: Arc<AtomicBool>) {
    // One byte more than the cap, so an oversized datagram is seen as oversized (not cut to fit).
    let mut buf = [0u8; MAX_PACKET + 1];
    let mut last_emit = Instant::now() - EMIT_EVERY;
    let mut last_list = Instant::now();
    let mut dirty = false;
    let mut wait = IDLE_WAKE;
    while !stop.load(Ordering::SeqCst) {
        let got = sock.recv_from(&mut buf);
        let now = Instant::now();
        let mut list_now = false;
        // Windows reports an oversized datagram as an error (other systems cut it, and the parser rejects it);
        // a "connection reset" only means a glove we buzzed has gone away.
        if let Err(e) = &got
            && !matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut | std::io::ErrorKind::ConnectionReset)
            && let Ok(mut h) = hub.lock()
        {
            h.rejected += 1;
        }
        // An error that keeps coming back right away must not spin the processor.
        if got.as_ref().is_err_and(|e| !matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut)) {
            std::thread::sleep(Duration::from_millis(2));
        }
        if let Ok((n, from)) = got {
            let (outcome, reply) = match hub.lock() {
                Ok(mut h) => h.on_datagram(&buf[..n], from, now),
                Err(_) => return,
            };
            if let Some(r) = reply {
                let _ = sock.send_to(r.as_bytes(), from);
            }
            match outcome {
                Outcome::Frame => dirty = true,
                Outcome::Listed => (dirty, list_now) = (true, true),
                _ => {}
            }
        }
        if dirty && now.duration_since(last_emit) >= EMIT_EVERY {
            let frames = hub.lock().map(|h| h.frames(now)).unwrap_or_default();
            if !frames.is_empty() {
                sink(Out::Frames(frames));
            }
            dirty = false;
            last_emit = now;
        }
        let active = hub.lock().map(|h| h.active(now)).unwrap_or(false);
        if list_now || (active && now.duration_since(last_list) >= Duration::from_secs(1)) {
            sink(Out::List);
            last_list = now;
        }
        // Wake in time to send a held-back frame; otherwise sleep until a packet or the stop check.
        let next = if dirty { EMIT_EVERY.saturating_sub(now.duration_since(last_emit)).max(Duration::from_millis(1)) } else { IDLE_WAKE };
        if next != wait {
            let _ = sock.set_read_timeout(Some(next));
            wait = next;
        }
    }
}

/// The simulated pair of gloves: open hand, pinch (index), open, fist, open with a slow wave, every 6 seconds.
pub struct Sim {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for Sim {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

/// The fingers at `ms` into the cycle (thumb → pinky) and the touch pads (bit 0 = index against the thumb).
pub fn sim_fingers(ms: u64, phase: u64) -> ([f32; 5], u8) {
    let t = (ms + phase) % 6000;
    let wob = ((ms as f32) / 350.0).sin() * 0.03;
    let ease = |from: f32, to: f32, k: f32| from + (to - from) * k.clamp(0.0, 1.0);
    let open = [0.05, 0.04, 0.05, 0.06, 0.05];
    let pinch = [0.55, 0.6, 0.12, 0.1, 0.1];
    let fist = [0.8, 0.92, 0.94, 0.93, 0.9];
    let mix = |a: [f32; 5], b: [f32; 5], k: f32| [0, 1, 2, 3, 4].map(|i| (ease(a[i], b[i], k) + wob).clamp(0.0, 1.0));
    match t {
        0..=1499 => (mix(open, open, 0.0), 0),
        1500..=1699 => (mix(open, pinch, (t - 1500) as f32 / 200.0), 0),
        1700..=2399 => (mix(pinch, pinch, 0.0), 1),
        2400..=2599 => (mix(pinch, open, (t - 2400) as f32 / 200.0), 0),
        2600..=2999 => (mix(open, open, 0.0), 0),
        3000..=3249 => (mix(open, fist, (t - 3000) as f32 / 250.0), 0),
        3250..=4399 => (mix(fist, fist, 0.0), 0),
        4400..=4649 => (mix(fist, open, (t - 4400) as f32 / 250.0), 0),
        _ => (mix(open, open, 0.0), 0),
    }
}

pub fn sim_packet(id: &str, hand: &str, seq: u32, ms: u64, phase: u64) -> String {
    let (f, touch) = sim_fingers(ms, phase);
    let a = (ms as f32) / 2000.0;
    let (w, z) = ((a / 2.0).cos(), (a / 2.0).sin() * 0.3);
    let n = (w * w + z * z).sqrt();
    format!(
        r#"{{"v":1,"id":"{id}","hand":"{hand}","seq":{seq},"t":{ms},"fingers":[{:.3},{:.3},{:.3},{:.3},{:.3}],"quat":[{:.4},0,0,{:.4}],"battery":87,"touch":{touch},"rssi":-48}}"#,
        f[0], f[1], f[2], f[3], f[4], w / n, z / n
    )
}

/// Starts the simulated gloves (sim-L and sim-R) sending to `to` at 60 Hz. Buzz commands they get are kept in
/// the hub (`sim_buzz`) so the Settings card can show that the haptic test reached them.
pub fn spawn_sim(to: SocketAddr, hub: Arc<Mutex<Hub>>) -> std::io::Result<Sim> {
    let sock = UdpSocket::bind("127.0.0.1:0")?;
    sock.set_nonblocking(true)?;
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::Builder::new().name("omnex-glove-sim".into()).spawn(move || {
        let start = Instant::now();
        let mut seq: u32 = 0;
        let mut buf = [0u8; 256];
        while !flag.load(Ordering::SeqCst) {
            let ms = start.elapsed().as_millis() as u64;
            seq = seq.wrapping_add(1);
            for (id, hand, phase) in [("sim-L", "L", 3000u64), ("sim-R", "R", 0u64)] {
                let _ = sock.send_to(sim_packet(id, hand, seq, ms, phase).as_bytes(), to);
            }
            while let Ok((n, _)) = sock.recv_from(&mut buf) {
                let text = String::from_utf8_lossy(&buf[..n]).to_string();
                if let Ok(mut h) = hub.lock() {
                    h.sim_buzz = Some(text);
                }
            }
            std::thread::sleep(Duration::from_millis(16));
        }
    })?;
    Ok(Sim { stop, thread: Some(thread) })
}

#[cfg(test)]
mod tests {
    use super::super::hub::Paired;
    use super::super::packet;
    use super::*;

    type Seen = Arc<Mutex<Vec<Vec<FrameOut>>>>;

    fn collector() -> (Sink, Seen, Arc<Mutex<u32>>) {
        let frames = Arc::new(Mutex::new(Vec::new()));
        let lists = Arc::new(Mutex::new(0));
        let (f, l) = (frames.clone(), lists.clone());
        let sink: Sink = Arc::new(move |o| match o {
            Out::Frames(v) => f.lock().unwrap().push(v),
            Out::List => *l.lock().unwrap() += 1,
        });
        (sink, frames, lists)
    }

    fn wait_for(ok: impl Fn() -> bool) -> bool {
        let end = Instant::now() + Duration::from_secs(3);
        while Instant::now() < end {
            if ok() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        ok()
    }

    #[test]
    fn a_paired_glove_streams_and_gets_its_buzz() {
        let hub = Arc::new(Mutex::new(Hub::new(vec![Paired { id: "glove-R1".into(), hand: "R".into(), name: String::new() }])));
        let (sink, frames, lists) = collector();
        let l = spawn("127.0.0.1:0", hub.clone(), sink).unwrap();
        let glove = UdpSocket::bind("127.0.0.1:0").unwrap();
        glove.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        // Hello: a paired glove is welcomed back.
        glove.send_to(br#"{"v":1,"type":"hello","id":"glove-R1","hand":"R"}"#, l.local).unwrap();
        let mut buf = [0u8; 128];
        let (n, _) = glove.recv_from(&mut buf).unwrap();
        assert_eq!(&buf[..n], packet::encode_welcome().as_bytes());
        for seq in 1..=30u32 {
            let p = format!(r#"{{"v":1,"id":"glove-R1","hand":"R","seq":{seq},"fingers":[0.1,0.2,0.3,0.4,0.5]}}"#);
            glove.send_to(p.as_bytes(), l.local).unwrap();
            std::thread::sleep(Duration::from_millis(2));
        }
        assert!(wait_for(|| frames.lock().unwrap().iter().flatten().any(|f| f.frame.seq == 30)), "the newest frame arrives");
        let n_events = frames.lock().unwrap().len();
        assert!(n_events < 30, "throttled: {n_events} events for 30 packets in ~60 ms");
        assert!(*lists.lock().unwrap() >= 1);
        // Buzz back to the glove.
        let to = hub.lock().unwrap().targets("R", Instant::now());
        assert_eq!(l.send(&packet::encode_buzz(80, 0.5), &to), 1);
        let (n, _) = glove.recv_from(&mut buf).unwrap();
        assert_eq!(&buf[..n], packet::encode_buzz(80, 0.5).as_bytes());
    }

    #[test]
    fn unpaired_and_oversized_packets_never_reach_the_window() {
        let hub = Arc::new(Mutex::new(Hub::default()));
        let (sink, frames, lists) = collector();
        let l = spawn("127.0.0.1:0", hub.clone(), sink).unwrap();
        let other = UdpSocket::bind("127.0.0.1:0").unwrap();
        for seq in 1..=10u32 {
            other.send_to(format!(r#"{{"v":1,"id":"stranger","hand":"L","seq":{seq},"fingers":[1,1,1,1,1]}}"#).as_bytes(), l.local).unwrap();
        }
        other.send_to(&vec![b' '; 2000], l.local).unwrap();
        assert!(wait_for(|| *lists.lock().unwrap() >= 1), "the stranger is listed as found");
        std::thread::sleep(Duration::from_millis(80));
        assert!(frames.lock().unwrap().is_empty(), "but its fingers never go out");
        assert!(hub.lock().unwrap().rejected >= 1, "the oversized packet was rejected");
        drop(l); // stops and joins the thread within half a second
    }

    #[test]
    fn the_simulator_feeds_the_listener() {
        let hub = Arc::new(Mutex::new(Hub::default()));
        hub.lock().unwrap().sim = true;
        let (sink, frames, _) = collector();
        let l = spawn("127.0.0.1:0", hub.clone(), sink).unwrap();
        let sim = spawn_sim(l.local, hub.clone()).unwrap();
        assert!(wait_for(|| frames.lock().unwrap().iter().flatten().any(|f| f.frame.id == "sim-L") && frames.lock().unwrap().iter().flatten().any(|f| f.frame.id == "sim-R")));
        let to = hub.lock().unwrap().targets("L", Instant::now());
        l.send(&packet::encode_pattern("click").unwrap(), &to);
        assert!(wait_for(|| hub.lock().unwrap().sim_buzz.as_ref().is_some_and(|m| m.contains("click"))));
        drop(sim);
    }

    #[test]
    fn the_simulated_cycle_opens_pinches_and_makes_a_fist() {
        let (open, t0) = sim_fingers(500, 0);
        let (pinch, t1) = sim_fingers(2000, 0);
        let (fist, _) = sim_fingers(4000, 0);
        assert!(open.iter().all(|f| *f < 0.15));
        assert_eq!((t0, t1), (0, 1));
        assert!(pinch[1] > 0.5 && pinch[2] < 0.2);
        assert!(fist.iter().all(|f| *f > 0.75));
        assert!(packet::parse(sim_packet("sim-R", "R", 1, 2000, 0).as_bytes()).is_ok());
    }
}
