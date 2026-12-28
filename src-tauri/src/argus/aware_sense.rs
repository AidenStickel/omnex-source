//! Argus awareness: the cheap local signals the watcher (aware.rs) reads, as pure parsers with tests plus the
//! Windows readers. No screenshots, no vision model, no scanning of other machines:
//!   - build tools finishing (their exit code, read from a handle held while they ran),
//!   - crashes and hangs Windows logged (Application Error 1000, Application Hang 1002),
//!   - the internet dropping and coming back (a TCP connect to three public resolvers, nothing sent),
//!   - a new device on the home network (this PC's own neighbor table, `arp -a`: no packets sent by Omnex),
//!   - drive health (`Get-PhysicalDisk`: Healthy / Warning / Unhealthy),
//!   - the visible text of a terminal in front (UI Automation, read only).

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

// ------------------------------------------------------------------ build tools

/// Programs that run builds and tests. `node` counts only for build or test scripts.
const BUILD_TOOLS: &[&str] = &["cargo", "msbuild", "dotnet", "ninja", "make", "mingw32-make", "cmake", "go", "gradle", "mvn", "node"];

/// Which build tool this program is (None = not one, or a background check an editor runs).
pub fn build_tool(name: &str, cmd: &str, parent: &str) -> Option<&'static str> {
    let stem = super::daylog::exe_stem(name);
    let tool = BUILD_TOOLS.iter().find(|t| **t == stem)?;
    let c = cmd.to_lowercase();
    let p = super::daylog::exe_stem(parent);
    // rust-analyzer's and editors' background checks, and a tool started by another build tool.
    if p.contains("rust-analyzer") || c.contains("--message-format=json") || BUILD_TOOLS.iter().any(|t| *t == p && *t != "node") {
        return None;
    }
    match *tool {
        "node" => (regex::Regex::new(r#"npm(-cli\.js)?"?\s+(run\s+)?(build|test)\b|vite(\.js)?\s+build|\btsc(\.js)?\b|webpack|jest|vitest\s+run"#).ok()?.is_match(&c)).then_some("npm"),
        "dotnet" | "go" => [" build", " test", " publish"].iter().any(|w| c.contains(w)).then_some(*tool),
        "cmake" => c.contains("--build").then_some("cmake"),
        t => Some(t),
    }
}

/// "cargo build --release" from a full command line (program name without its folder, at most 80 characters).
pub fn short_cmd(cmd: &str) -> String {
    let mut parts = cmd.split_whitespace();
    let first = parts.next().map(|p| super::daylog::exe_stem(p.trim_matches('"'))).unwrap_or_default();
    let rest: Vec<&str> = parts.filter(|p| !p.contains(['\\', '/']) || p.starts_with('-')).take(6).collect();
    let s = if rest.is_empty() { first } else { format!("{first} {}", rest.join(" ")) };
    s.chars().take(80).collect()
}

// ------------------------------------------------------------------ crashes

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Crash {
    pub record: u64,
    /// "crash" (1000) or "hang" (1002).
    pub kind: &'static str,
    /// The program's file name ("game.exe").
    pub app: String,
}

/// Events from `wevtutil qe Application /f:xml` (several <Event> elements, no root).
pub fn parse_crashes(xml: &str) -> Vec<Crash> {
    let wrapped = format!("<r>{}</r>", xml.trim().trim_start_matches("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
    let Ok(doc) = roxmltree::Document::parse(&wrapped) else { return vec![] };
    let mut out = vec![];
    for ev in doc.root_element().children().filter(|n| n.has_tag_name("Event")) {
        let find = |name: &str| ev.descendants().find(|n| n.has_tag_name(name));
        let id = find("EventID").and_then(|n| n.text()).and_then(|t| t.trim().parse::<u32>().ok());
        let record = find("EventRecordID").and_then(|n| n.text()).and_then(|t| t.trim().parse::<u64>().ok());
        let app = ev.descendants().find(|n| n.has_tag_name("Data")).and_then(|n| n.text()).unwrap_or("").trim().to_string();
        let kind = match id {
            Some(1000) => "crash",
            Some(1002) => "hang",
            _ => continue,
        };
        let low = app.to_lowercase();
        if let Some(record) = record
            && !app.is_empty()
            && !["werfault.exe", "svchost.exe", "searchhost.exe", "runtimebroker.exe"].contains(&low.as_str())
        {
            out.push(Crash { record, kind, app });
        }
    }
    out
}

// ------------------------------------------------------------------ the internet

/// Up / down with a little patience: two failed checks in a row = down; one good check = up again.
#[derive(Debug, Default, Clone)]
pub struct Net {
    pub up: Option<bool>,
    fails: u32,
    down_since: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetChange {
    pub up: bool,
    /// How long it was down (when it came back).
    pub down_secs: i64,
}

impl Net {
    pub fn step(&mut self, ok: bool, now: i64) -> Option<NetChange> {
        if ok {
            self.fails = 0;
            let was = self.up.replace(true);
            return (was == Some(false)).then(|| NetChange { up: true, down_secs: ((now - self.down_since) / 1000).max(0) });
        }
        self.fails += 1;
        if self.fails < 2 || self.up == Some(false) {
            return None;
        }
        let was = self.up.replace(false);
        self.down_since = now;
        // The first look after start-up being offline is no "drop".
        (was == Some(true)).then_some(NetChange { up: false, down_secs: 0 })
    }
}

/// Three public resolvers; a TCP connect only (nothing is sent).
pub const PROBES: [&str; 3] = ["1.1.1.1:443", "8.8.8.8:53", "9.9.9.9:443"];

pub fn internet_up() -> bool {
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;
    PROBES.iter().filter_map(|p| p.parse::<SocketAddr>().ok()).any(|a| TcpStream::connect_timeout(&a, Duration::from_millis(2500)).is_ok())
}

// ------------------------------------------------------------------ devices on the network

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Neighbor {
    pub ip: String,
    pub mac: String,
}

fn private_ip(ip: &str) -> bool {
    let o: Vec<u8> = ip.split('.').filter_map(|x| x.parse().ok()).collect();
    if o.len() != 4 || o[3] == 255 || o[3] == 0 {
        return false;
    }
    o[0] == 10 || (o[0] == 192 && o[1] == 168) || (o[0] == 172 && (16..=31).contains(&o[1]))
}

fn real_mac(mac: &str) -> bool {
    let m = mac.to_lowercase();
    m.len() == 17 && !m.starts_with("ff-ff-ff") && !m.starts_with("01-00-5e") && !m.starts_with("33-33") && m != "00-00-00-00-00-00"
}

/// The dynamic entries of `arp -a` on private networks (multicast and broadcast left out).
pub fn parse_arp(out: &str) -> Vec<Neighbor> {
    let mut v = vec![];
    for line in out.lines() {
        let f: Vec<&str> = line.split_whitespace().collect();
        if f.len() >= 3 && f[2].eq_ignore_ascii_case("dynamic") && private_ip(f[0]) && real_mac(f[1]) {
            v.push(Neighbor { ip: f[0].into(), mac: f[1].to_lowercase() });
        }
    }
    v
}

/// New devices since the last look (by hardware address). The first look only learns what's there.
pub fn new_devices(seen: &mut BTreeSet<String>, now: &[Neighbor], first: bool) -> Vec<Neighbor> {
    let mut fresh = vec![];
    for n in now {
        if seen.insert(n.mac.clone()) && !first {
            fresh.push(n.clone());
        }
    }
    fresh
}

// ------------------------------------------------------------------ drive health

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealth {
    pub name: String,
    /// "Healthy", "Warning", "Unhealthy" or "Unknown".
    pub health: String,
    pub status: String,
}

/// `Get-PhysicalDisk | Select FriendlyName,HealthStatus,OperationalStatus | ConvertTo-Json` (one object or a list;
/// the statuses come as words or as numbers depending on the PowerShell version).
pub fn parse_disks(json: &str) -> Vec<DiskHealth> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json.trim()) else { return vec![] };
    let list = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else { vec![v] };
    let word = |x: &serde_json::Value, nums: &[(i64, &str)]| match x {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Number(n) => nums.iter().find(|(k, _)| Some(*k) == n.as_i64()).map(|(_, w)| (*w).to_string()).unwrap_or_else(|| "Unknown".into()),
        serde_json::Value::Array(a) => a.first().map(|f| f.as_str().unwrap_or("").to_string()).unwrap_or_default(),
        _ => "Unknown".into(),
    };
    list.iter()
        .filter_map(|d| {
            let name = d.get("FriendlyName")?.as_str()?.trim().to_string();
            Some(DiskHealth {
                name,
                health: word(d.get("HealthStatus").unwrap_or(&serde_json::Value::Null), &[(0, "Healthy"), (1, "Warning"), (2, "Unhealthy"), (5, "Unknown")]),
                status: word(d.get("OperationalStatus").unwrap_or(&serde_json::Value::Null), &[(2, "OK")]),
            })
        })
        .collect()
}

/// A drive worth a word: not Healthy, or Windows predicts it will fail.
pub fn disk_trouble(d: &DiskHealth) -> bool {
    !(d.health.eq_ignore_ascii_case("healthy") || d.health.eq_ignore_ascii_case("unknown")) || d.status.to_lowercase().contains("predictive")
}

// ------------------------------------------------------------------ tools that show text worth reading

/// Terminals: the only windows whose text the watcher reads. Code editors are left out (their visible text is source
/// code, where "error: string" is no failure); builds run inside them are caught by the build tool's exit code.
const DEV_TOOLS: &[&str] = &["windowsterminal", "cmd", "powershell", "pwsh", "openconsole", "conhost", "wezterm-gui", "alacritty", "mintty", "tabby", "warp", "hyper"];
pub fn is_dev_tool(stem: &str) -> bool {
    DEV_TOOLS.contains(&stem)
}

/// The last `max` characters (whole lines) of a text.
pub fn tail(text: &str, max: usize) -> String {
    let t = text.trim_end();
    if t.len() <= max {
        return t.to_string();
    }
    let mut cut = t.len() - max;
    while !t.is_char_boundary(cut) {
        cut += 1;
    }
    let rest = &t[cut..];
    rest.split_once('\n').map(|(_, r)| r).unwrap_or(rest).to_string()
}

// ------------------------------------------------------------------ Windows readers

#[cfg(windows)]
mod os {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;

    fn run(prog: &str, args: &[&str]) -> String {
        std::process::Command::new(prog).args(args).creation_flags(NO_WINDOW).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
    }

    /// Crashes and hangs in the last `secs` seconds, newest first.
    pub fn crashes(secs: u64) -> String {
        let q = format!("*[System[(EventID=1000 or EventID=1002) and TimeCreated[timediff(@SystemTime) <= {}]]]", secs * 1000);
        run("wevtutil", &["qe", "Application", "/c:10", "/rd:true", "/f:xml", &format!("/q:{q}")])
    }

    pub fn arp() -> String {
        run("arp", &["-a"])
    }

    pub fn disks() -> String {
        run("powershell", &["-NoProfile", "-NonInteractive", "-Command", "Get-PhysicalDisk | Select-Object FriendlyName,HealthStatus,OperationalStatus | ConvertTo-Json -Compress"])
    }

    /// The text on screen in the focused part of the window in front (a terminal's visible lines), else the names
    /// of its controls. Read only, at most 6,000 characters.
    pub fn visible_text() -> String {
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
        use windows::Win32::UI::Accessibility::*;
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let Ok(a): windows::core::Result<IUIAutomation> = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) else { return String::new() };
            if let Ok(f) = a.GetFocusedElement()
                && let Ok(tp) = f.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
                && let Ok(ranges) = tp.GetVisibleRanges()
            {
                let mut out = String::new();
                for i in 0..ranges.Length().unwrap_or(0).min(8) {
                    if let Ok(r) = ranges.GetElement(i)
                        && let Ok(t) = r.GetText(6000)
                    {
                        out.push_str(&t.to_string());
                        out.push('\n');
                    }
                }
                if !out.trim().is_empty() {
                    return out.chars().take(6000).collect();
                }
            }
        }
        super::super::hands_uia::observe().map(|o| o.elements.iter().map(|e| e.name.as_str()).filter(|n| !n.is_empty()).collect::<Vec<_>>().join("\n").chars().take(6000).collect()).unwrap_or_default()
    }
}

#[cfg(not(windows))]
mod os {
    pub fn crashes(_secs: u64) -> String {
        String::new()
    }
    pub fn arp() -> String {
        String::new()
    }
    pub fn disks() -> String {
        String::new()
    }
    pub fn visible_text() -> String {
        String::new()
    }
}

pub use os::{arp, crashes, disks, visible_text};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_tools_but_not_background_checks() {
        assert_eq!(build_tool("cargo.exe", "cargo build --release", "pwsh.exe"), Some("cargo"));
        assert_eq!(build_tool("cargo.exe", "cargo check --workspace --message-format=json-diagnostic-rendered-ansi", "code.exe"), None);
        assert_eq!(build_tool("cargo.exe", "cargo build", "rust-analyzer.exe"), None);
        assert_eq!(build_tool("cargo.exe", "cargo build", "cargo.exe"), None, "a tool under another build tool counts once");
        assert_eq!(build_tool("node.exe", r#""C:\Program Files\nodejs\node.exe" "C:\npm\npm-cli.js" run build"#, "cmd.exe"), Some("npm"));
        assert_eq!(build_tool("node.exe", "node server.js", "cmd.exe"), None);
        assert_eq!(build_tool("dotnet.exe", "dotnet build", "pwsh.exe"), Some("dotnet"));
        assert_eq!(build_tool("dotnet.exe", "dotnet MyApp.dll", "pwsh.exe"), None);
        assert_eq!(build_tool("chrome.exe", "chrome", "explorer.exe"), None);
        assert_eq!(short_cmd(r#""C:\Users\x\.cargo\bin\cargo.exe" build --release"#), "cargo build --release");
    }

    #[test]
    fn crashes_and_hangs_from_the_event_log() {
        let xml = r#"<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Application Error'/><EventID>1000</EventID><EventRecordID>4242</EventRecordID></System><EventData><Data>Game-Win64-Shipping.exe</Data><Data>1.0.0</Data></EventData></Event>
<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>1002</EventID><EventRecordID>4243</EventRecordID></System><EventData><Data>notepad.exe</Data></EventData></Event>
<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>1000</EventID><EventRecordID>4244</EventRecordID></System><EventData><Data>WerFault.exe</Data></EventData></Event>"#;
        let c = parse_crashes(xml);
        assert_eq!(c, vec![Crash { record: 4242, kind: "crash", app: "Game-Win64-Shipping.exe".into() }, Crash { record: 4243, kind: "hang", app: "notepad.exe".into() }]);
        assert!(parse_crashes("").is_empty());
        assert!(parse_crashes("not xml <").is_empty());
    }

    #[test]
    fn internet_drop_needs_two_failures_and_reports_the_downtime() {
        let mut n = Net::default();
        assert_eq!(n.step(true, 0), None, "the first good look is no change");
        assert_eq!(n.step(false, 30_000), None, "one failure is patience");
        assert_eq!(n.step(false, 60_000), Some(NetChange { up: false, down_secs: 0 }));
        assert_eq!(n.step(false, 90_000), None, "said once");
        assert_eq!(n.step(true, 240_000), Some(NetChange { up: true, down_secs: 180 }));
        let mut cold = Net::default();
        cold.step(false, 0);
        assert_eq!(cold.step(false, 30_000), None, "offline at start-up is no drop");
        assert_eq!(cold.step(true, 60_000).map(|c| c.up), Some(true));
    }

    #[test]
    fn new_devices_from_the_neighbor_table() {
        let out = "Interface: 192.168.1.20 --- 0x7\n  Internet Address      Physical Address      Type\n  192.168.1.1           aa-bb-cc-dd-ee-01     dynamic\n  192.168.1.33          AA-BB-CC-DD-EE-02     dynamic\n  192.168.1.255         ff-ff-ff-ff-ff-ff     static\n  224.0.0.22            01-00-5e-00-00-16     static\n  8.8.8.8               aa-bb-cc-dd-ee-03     dynamic\n";
        let n = parse_arp(out);
        assert_eq!(n.iter().map(|x| x.ip.as_str()).collect::<Vec<_>>(), ["192.168.1.1", "192.168.1.33"]);
        assert_eq!(n[1].mac, "aa-bb-cc-dd-ee-02");
        let mut seen = BTreeSet::new();
        assert!(new_devices(&mut seen, &n, true).is_empty(), "the first look learns");
        let more = parse_arp("  192.168.1.40          aa-bb-cc-dd-ee-09     dynamic\n  192.168.1.1           aa-bb-cc-dd-ee-01     dynamic");
        assert_eq!(new_devices(&mut seen, &more, false), vec![Neighbor { ip: "192.168.1.40".into(), mac: "aa-bb-cc-dd-ee-09".into() }]);
        assert!(new_devices(&mut seen, &more, false).is_empty(), "never twice");
    }

    #[test]
    fn drive_health() {
        let one = r#"{"FriendlyName":"Samsung SSD 980","HealthStatus":"Healthy","OperationalStatus":"OK"}"#;
        assert_eq!(parse_disks(one).len(), 1);
        assert!(!disk_trouble(&parse_disks(one)[0]));
        let many = r#"[{"FriendlyName":"WD Blue","HealthStatus":1,"OperationalStatus":["Predictive Failure"]},{"FriendlyName":"NVMe","HealthStatus":0,"OperationalStatus":2}]"#;
        let d = parse_disks(many);
        assert_eq!((d[0].health.as_str(), d[0].status.as_str()), ("Warning", "Predictive Failure"));
        assert!(disk_trouble(&d[0]));
        assert!(!disk_trouble(&d[1]));
        assert!(parse_disks("").is_empty());
    }

    #[test]
    fn text_tails() {
        assert_eq!(tail("a\nb\nc", 100), "a\nb\nc");
        assert_eq!(tail("first line\nsecond\nthird", 12), "third", "cut at a whole line");
        assert!(is_dev_tool("windowsterminal") && !is_dev_tool("chrome"));
        assert!(!is_dev_tool("code"), "an editor shows source code, not build output");
    }
}
