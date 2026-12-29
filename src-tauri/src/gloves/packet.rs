//! The glove wire format (docs/gloves/PROTOCOL.md): small JSON datagrams on UDP port 9876. Everything a glove
//! sends is checked here before Omnex uses it, because anything on the network can send a datagram: size cap,
//! UTF-8 JSON object, version 1, a short safe id, L or R, exactly five finite finger values, sane optional fields.
//! Commands back to a glove (buzz, pattern, welcome) are encoded here too. Pure and tested.

use serde::Serialize;
use serde_json::{Map, Value};

/// The UDP port gloves send to (and Omnex listens on).
pub const PORT: u16 = 9876;
/// Bigger datagrams are rejected unread (a full packet with every optional field is about 260 bytes).
pub const MAX_PACKET: usize = 512;
/// The haptic patterns a glove plays (the firmware knows the same names).
pub const PATTERNS: &[&str] = &["click", "grab", "drop", "ok", "error", "pair"];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub id: String,
    pub hand: String,
    pub seq: u32,
    /// The glove's own clock (ms since it started).
    pub t: u64,
    /// Thumb, index, middle, ring, pinky: 0 = straight, 1 = fully curled.
    pub fingers: [f32; 5],
    /// Spread between neighbor fingers (thumb-index, index-middle, middle-ring, ring-pinky), 0..1.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub splay: Option<[f32; 4]>,
    /// Orientation quaternion w, x, y, z (normalized here).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quat: Option<[f32; 4]>,
    /// Acceleration in m/s² (x, y, z).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accel: Option<[f32; 3]>,
    /// Battery percent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub battery: Option<u8>,
    /// Physical buttons (bit 0 = first button).
    pub buttons: u8,
    /// Fingertip touch pads against the thumb: bit 0 index, 1 middle, 2 ring, 3 pinky.
    pub touch: u8,
    /// Wi-Fi signal (dBm) the glove sees.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rssi: Option<i16>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hello {
    pub id: String,
    pub hand: String,
    pub name: Option<String>,
    pub fw: Option<String>,
    pub battery: Option<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Packet {
    Hello(Hello),
    Data(Frame),
}

/// A glove id: 1–32 characters of letters, digits and `_ - . :`.
pub fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':'))
}

fn num(o: &Map<String, Value>, k: &str) -> Result<Option<f64>, &'static str> {
    match o.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n.as_f64().filter(|v| v.is_finite()).map(Some).ok_or("bad number"),
        Some(_) => Err("bad number"),
    }
}

fn int_in(o: &Map<String, Value>, k: &str, lo: f64, hi: f64) -> Result<Option<i64>, &'static str> {
    match num(o, k)? {
        None => Ok(None),
        Some(v) if v.fract() == 0.0 && v >= lo && v <= hi => Ok(Some(v as i64)),
        Some(_) => Err("number out of range"),
    }
}

/// A fixed-length array of finite numbers, each inside [lo, hi].
fn arr<const N: usize>(o: &Map<String, Value>, k: &str, lo: f64, hi: f64) -> Result<Option<[f64; N]>, &'static str> {
    let Some(v) = o.get(k).filter(|v| !v.is_null()) else { return Ok(None) };
    let a = v.as_array().ok_or("not an array")?;
    if a.len() != N {
        return Err("wrong array length");
    }
    let mut out = [0f64; N];
    for (i, x) in a.iter().enumerate() {
        let f = x.as_f64().filter(|f| f.is_finite()).ok_or("bad array value")?;
        if f < lo || f > hi {
            return Err("array value out of range");
        }
        out[i] = f;
    }
    Ok(Some(out))
}

fn short_text(o: &Map<String, Value>, k: &str) -> Option<String> {
    o.get(k).and_then(Value::as_str).map(|s| s.chars().filter(|c| !c.is_control()).take(32).collect::<String>()).filter(|s| !s.trim().is_empty())
}

/// Reads one datagram. Every rejection says why (only used for counting; never shown with the packet).
pub fn parse(bytes: &[u8]) -> Result<Packet, &'static str> {
    if bytes.is_empty() || bytes.len() > MAX_PACKET {
        return Err("size");
    }
    let text = std::str::from_utf8(bytes).map_err(|_| "not UTF-8")?;
    let v: Value = serde_json::from_str(text).map_err(|_| "not JSON")?;
    let o = v.as_object().ok_or("not an object")?;
    if int_in(o, "v", 1.0, 1.0)? != Some(1) {
        return Err("version");
    }
    let id = o.get("id").and_then(Value::as_str).filter(|s| valid_id(s)).ok_or("id")?.to_string();
    let hand = match o.get("hand").and_then(Value::as_str) {
        Some("L") => "L",
        Some("R") => "R",
        _ => return Err("hand"),
    }
    .to_string();
    let battery = int_in(o, "battery", 0.0, 100.0)?.map(|b| b as u8);
    if o.get("type").and_then(Value::as_str) == Some("hello") {
        return Ok(Packet::Hello(Hello { id, hand, name: short_text(o, "name"), fw: short_text(o, "fw"), battery }));
    }
    // Slightly outside 0..1 is sensor noise (clamped); far outside is a broken or hostile packet.
    let f = arr::<5>(o, "fingers", -0.05, 1.05)?.ok_or("fingers")?;
    let clamp = |x: f64| x.clamp(0.0, 1.0) as f32;
    let fingers = f.map(clamp);
    let splay = arr::<4>(o, "splay", -0.05, 1.05)?.map(|a| a.map(clamp));
    let quat = match arr::<4>(o, "quat", -1.5, 1.5)? {
        None => None,
        Some(q) => {
            let n = q.iter().map(|x| x * x).sum::<f64>().sqrt();
            if !(0.5..=1.5).contains(&n) {
                return Err("quat");
            }
            Some(q.map(|x| (x / n) as f32))
        }
    };
    let accel = arr::<3>(o, "accel", -200.0, 200.0)?.map(|a| a.map(|x| x as f32));
    Ok(Packet::Data(Frame {
        id,
        hand,
        seq: int_in(o, "seq", 0.0, u32::MAX as f64)?.unwrap_or(0) as u32,
        t: int_in(o, "t", 0.0, 9_007_199_254_740_991.0)?.unwrap_or(0) as u64,
        fingers,
        splay,
        quat,
        accel,
        battery,
        buttons: int_in(o, "buttons", 0.0, 255.0)?.unwrap_or(0) as u8,
        touch: int_in(o, "touch", 0.0, 15.0)?.unwrap_or(0) as u8,
        rssi: int_in(o, "rssi", -127.0, 0.0)?.map(|r| r as i16),
    }))
}

/// A packet that arrived out of order (older than the last one) is dropped, unless the glove restarted
/// (its counter jumped far back or wrapped).
pub fn is_newer(last: u32, seq: u32) -> bool {
    let back = last.wrapping_sub(seq);
    seq != last && !(1..1000).contains(&back)
}

/// `{"v":1,"cmd":"buzz","ms":…,"strength":…}`: ms is kept within 1–2000, strength within 0–1.
pub fn encode_buzz(ms: u32, strength: f32) -> String {
    let ms = ms.clamp(1, 2000);
    let s = if strength.is_finite() { strength.clamp(0.0, 1.0) } else { 0.0 };
    format!("{{\"v\":1,\"cmd\":\"buzz\",\"ms\":{ms},\"strength\":{:.2}}}", s)
}

/// `{"v":1,"cmd":"pattern","name":…}` for a known pattern only.
pub fn encode_pattern(name: &str) -> Option<String> {
    PATTERNS.contains(&name).then(|| format!("{{\"v\":1,\"cmd\":\"pattern\",\"name\":\"{name}\"}}"))
}

/// The reply to a paired glove's hello: from now on it sends its data to the address this came from.
pub fn encode_welcome() -> String {
    format!("{{\"v\":1,\"cmd\":\"welcome\",\"port\":{PORT}}}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data(extra: &str) -> String {
        format!(r#"{{"v":1,"id":"glove-R1","hand":"R","seq":7,"t":1234,"fingers":[0,0.25,0.5,0.75,1]{extra}}}"#)
    }

    #[test]
    fn reads_a_full_data_packet() {
        let p = parse(data(r#","splay":[0.1,0.2,0.3,0.4],"quat":[1,0,0,0],"accel":[0,9.8,0],"battery":87,"buttons":1,"touch":3,"rssi":-60"#).as_bytes()).unwrap();
        let Packet::Data(f) = p else { panic!("not data") };
        assert_eq!(f.id, "glove-R1");
        assert_eq!(f.hand, "R");
        assert_eq!((f.seq, f.t), (7, 1234));
        assert_eq!(f.fingers, [0.0, 0.25, 0.5, 0.75, 1.0]);
        assert_eq!(f.splay, Some([0.1, 0.2, 0.3, 0.4]));
        assert_eq!(f.accel, Some([0.0, 9.8, 0.0]));
        assert_eq!((f.battery, f.buttons, f.touch, f.rssi), (Some(87), 1, 3, Some(-60)));
        // A packet without a type is data; unknown keys are ignored.
        assert!(matches!(parse(data(r#","future":"field""#).as_bytes()), Ok(Packet::Data(_))));
    }

    #[test]
    fn quaternions_are_normalized_or_rejected() {
        assert_eq!(parse(data(r#","quat":[2,0,0,0]"#).as_bytes()), Err("array value out of range"));
        assert_eq!(parse(data(r#","quat":[0.1,0,0,0]"#).as_bytes()), Err("quat"));
        let Ok(Packet::Data(f)) = parse(data(r#","quat":[1.2,0,0,0],"battery":87,"touch":3"#).as_bytes()) else { panic!() };
        assert_eq!(f.quat, Some([1.0, 0.0, 0.0, 0.0]));
        assert_eq!((f.battery, f.touch), (Some(87), 3));
    }

    #[test]
    fn reads_a_hello() {
        let p = parse(br#"{"v":1,"type":"hello","id":"glove-L1","hand":"L","name":"Left\nglove","fw":"1.0.0","battery":55}"#).unwrap();
        assert_eq!(p, Packet::Hello(Hello { id: "glove-L1".into(), hand: "L".into(), name: Some("Leftglove".into()), fw: Some("1.0.0".into()), battery: Some(55) }));
    }

    #[test]
    fn noise_is_clamped_but_wild_values_are_rejected() {
        let Ok(Packet::Data(f)) = parse(br#"{"v":1,"id":"a","hand":"L","fingers":[-0.04,1.04,0.5,0.5,0.5]}"#) else { panic!() };
        assert_eq!(f.fingers[0], 0.0);
        assert_eq!(f.fingers[1], 1.0);
        assert!(parse(br#"{"v":1,"id":"a","hand":"L","fingers":[5,0,0,0,0]}"#).is_err());
        assert!(parse(br#"{"v":1,"id":"a","hand":"L","fingers":[1e309,0,0,0,0]}"#).is_err());
    }

    #[test]
    fn bad_and_hostile_packets_are_rejected() {
        let bad: &[&[u8]] = &[
            b"",
            b"\xff\xfe\x00",
            b"not json",
            b"[1,2,3]",
            br#"{"v":2,"id":"a","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"id":"a","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"has space","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"a<script>","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","hand":"L","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"a","hand":"X","fingers":[0,0,0,0,0]}"#,
            br#"{"v":1,"id":"a","hand":"L"}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0]}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0,0]}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":["0",0,0,0,0]}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"seq":-1}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"seq":1.5}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"battery":101}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"touch":16}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"accel":[0,0,999]}"#,
            br#"{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"rssi":5}"#,
        ];
        for b in bad {
            assert!(parse(b).is_err(), "accepted {:?}", String::from_utf8_lossy(b));
        }
        // Huge: over the size cap, rejected before it is read.
        let huge = format!(r#"{{"v":1,"id":"a","hand":"L","fingers":[0,0,0,0,0],"pad":"{}"}}"#, "x".repeat(600));
        assert_eq!(parse(huge.as_bytes()), Err("size"));
        // Deep nesting inside the cap is still just a bad packet.
        let deep = format!("{}{}", "[".repeat(250), "]".repeat(250));
        assert!(parse(deep.as_bytes()).is_err());
    }

    #[test]
    fn sequence_order() {
        assert!(is_newer(5, 6));
        assert!(!is_newer(6, 6));
        assert!(!is_newer(6, 5), "late packet");
        assert!(is_newer(50_000, 3), "the glove restarted");
        assert!(is_newer(u32::MAX, 0), "wrapped");
    }

    #[test]
    fn commands_are_encoded_within_limits() {
        assert_eq!(encode_buzz(120, 0.8), r#"{"v":1,"cmd":"buzz","ms":120,"strength":0.80}"#);
        assert_eq!(encode_buzz(0, 5.0), r#"{"v":1,"cmd":"buzz","ms":1,"strength":1.00}"#);
        assert_eq!(encode_buzz(99_999, f32::NAN), r#"{"v":1,"cmd":"buzz","ms":2000,"strength":0.00}"#);
        assert_eq!(encode_pattern("grab").as_deref(), Some(r#"{"v":1,"cmd":"pattern","name":"grab"}"#));
        assert_eq!(encode_pattern("\"};rm"), None);
        assert_eq!(encode_welcome(), r#"{"v":1,"cmd":"welcome","port":9876}"#);
        for p in [encode_buzz(40, 0.5), encode_pattern("ok").unwrap(), encode_welcome()] {
            assert!(serde_json::from_str::<Value>(&p).is_ok());
        }
    }
}
