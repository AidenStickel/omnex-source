//! Argus Guardian, security (owner's answer 7b). Read-only looks at this PC; nothing is changed or uploaded:
//! - Startup items: the Run and RunOnce keys (`reg query`), the two Startup folders, services and enabled
//!   scheduled tasks (one PowerShell call, JSON out). Compared with a baseline saved on the first look.
//! - Signatures of new items and new programs (`Get-AuthenticodeSignature`, which also knows Windows' catalog
//!   signatures). Paths go to PowerShell in an environment variable, never inside the script text.
//! - Failed sign-ins: event 4625 in the Security log (`wevtutil`). Reading it needs Omnex run as administrator;
//!   without that the answer is "denied" and the window says so.
#![cfg_attr(not(windows), allow(dead_code))] // Readers used only by the Windows-only callers; tests use them everywhere.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StartupItem {
    pub key: String,
    pub kind: String,
    pub name: String,
    pub command: String,
    pub path: String,
    pub sig: String,
    pub signer: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FailedSignin {
    pub at: i64,
    pub user: String,
    pub kind: String,
    pub from: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Signins {
    pub access: String,
    pub failed: Vec<FailedSignin>,
}

/// Saved between looks (guardian/startup.json).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct StartupStore {
    pub baseline: HashSet<String>,
    pub reported: HashSet<String>,
    /// Signatures already checked, by item key: (sig, signer).
    pub sigs: HashMap<String, (String, String)>,
}

// ---------- parsing ----------

/// `reg query` output → (value name, data). "(Default)" with no data is skipped.
pub fn parse_reg_query(out: &str) -> Vec<(String, String)> {
    out.lines()
        .filter(|l| l.starts_with("    "))
        .filter_map(|l| {
            let i = l.find("    REG_")?;
            let name = l[..i].trim();
            let rest = &l[i + 4..];
            let data = rest.find("    ").map(|j| rest[j..].trim()).unwrap_or("");
            (!name.is_empty() && !data.is_empty()).then(|| (name.to_string(), data.to_string()))
        })
        .collect()
}

fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(a) = rest.find('%') {
        let Some(b) = rest[a + 1..].find('%') else { break };
        let var = &rest[a + 1..a + 1 + b];
        out.push_str(&rest[..a]);
        match std::env::var(var) {
            Ok(v) if !var.is_empty() => out.push_str(&v),
            _ => out.push_str(&rest[a..a + b + 2]),
        }
        rest = &rest[a + b + 2..];
    }
    out.push_str(rest);
    out
}

/// The program a command line starts: the quoted part, else up to ".exe", else the first word. Environment
/// variables are filled in and the kernel's "\??\" and "\SystemRoot\" spellings made plain.
pub fn exe_from_command(cmd: &str) -> String {
    let c = expand_env(cmd.trim());
    let p = if let Some(r) = c.strip_prefix('"') {
        r.split('"').next().unwrap_or("").to_string()
    } else if let Some(i) = c.to_ascii_lowercase().find(".exe") {
        c[..i + 4].to_string()
    } else {
        c.split_whitespace().next().unwrap_or("").to_string()
    };
    let p = p.strip_prefix(r"\??\").unwrap_or(&p).to_string();
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    if let Some(r) = p.strip_prefix(r"\SystemRoot\") {
        return format!(r"{root}\{r}");
    }
    if p.to_ascii_lowercase().starts_with(r"system32\") {
        return format!(r"{root}\{p}");
    }
    p
}

pub fn item(kind: &str, name: &str, command: &str) -> StartupItem {
    let path = exe_from_command(command);
    // Tasks are keyed by what they run, not their changing arguments.
    let what = if kind == "task" { path.clone() } else { command.to_string() };
    StartupItem { key: format!("{kind}|{name}|{what}").to_ascii_lowercase(), kind: kind.into(), name: name.into(), command: command.into(), path, sig: String::new(), signer: String::new() }
}

#[derive(Deserialize)]
struct PsItem {
    k: String,
    n: String,
    #[serde(default)]
    d: Option<String>,
    #[serde(default)]
    p: Option<String>,
}

/// The PowerShell services-and-tasks JSON → items.
pub fn parse_ps_items(json: &str) -> Vec<StartupItem> {
    let list: Vec<PsItem> = match serde_json::from_str::<serde_json::Value>(json.trim()) {
        Ok(serde_json::Value::Array(a)) => a.into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect(),
        Ok(v @ serde_json::Value::Object(_)) => serde_json::from_value(v).ok().into_iter().collect(),
        _ => vec![],
    };
    list.into_iter()
        .filter(|x| x.k == "service" || x.k == "task")
        .map(|x| {
            let shown = x.d.filter(|d| !d.trim().is_empty()).unwrap_or_else(|| x.n.clone());
            let mut it = item(&x.k, &x.n, x.p.as_deref().unwrap_or(""));
            it.name = shown;
            it
        })
        .collect()
}

/// What changed since the baseline. The first look saves everything as the baseline and reports nothing.
/// Returns (first, fresh = new since the last look, pending = every item not in the baseline).
pub fn diff(store: &mut StartupStore, current: &[StartupItem], have_store: bool) -> (bool, Vec<StartupItem>, Vec<StartupItem>) {
    if !have_store {
        store.baseline = current.iter().map(|i| i.key.clone()).collect();
        store.reported.clear();
        return (true, vec![], vec![]);
    }
    let pending: Vec<StartupItem> = current.iter().filter(|i| !store.baseline.contains(&i.key)).cloned().collect();
    let fresh: Vec<StartupItem> = pending.iter().filter(|i| !store.reported.contains(&i.key)).cloned().collect();
    let now: HashSet<&String> = pending.iter().map(|i| &i.key).collect();
    // Items that went away stop being "reported", so they're news again if they come back.
    store.reported.retain(|k| now.contains(k));
    store.sigs.retain(|k, _| now.contains(k));
    store.reported.extend(fresh.iter().map(|i| i.key.clone()));
    (false, fresh, pending)
}

/// "CN=Microsoft Windows, O=Microsoft Corporation, L=Redmond" → "Microsoft Windows".
pub fn signer_name(subject: &str) -> String {
    let part = |tag: &str| subject.split(", ").find_map(|p| p.strip_prefix(tag)).map(|s| s.trim_matches('"').to_string());
    part("CN=").or_else(|| part("O=")).unwrap_or_default()
}

/// `Get-AuthenticodeSignature` results ([{p, s, n}]) → lower-case path → (sig, signer).
pub fn parse_sigs(json: &str) -> HashMap<String, (String, String)> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).unwrap_or(serde_json::Value::Null);
    let list = match v {
        serde_json::Value::Array(a) => a,
        o @ serde_json::Value::Object(_) => vec![o],
        _ => vec![],
    };
    list.iter()
        .filter_map(|x| {
            let p = x.get("p")?.as_str()?.to_ascii_lowercase();
            let s = match x.get("s").and_then(|s| s.as_str()).unwrap_or("") {
                "Valid" => "signed",
                "NotSigned" | "HashMismatch" | "NotTrusted" => "unsigned",
                _ => "unknown",
            };
            let n = x.get("n").and_then(|n| n.as_str()).map(signer_name).unwrap_or_default();
            Some((p, (s.to_string(), if s == "signed" { n } else { String::new() })))
        })
        .collect()
}

/// Programs that are new since the last look; the first look only fills `seen`. Build tools' throwaway
/// programs (Rust `target` folders, build scripts, node_modules, Cargo's own folders) are never news.
pub fn new_paths(seen: &mut HashSet<String>, current: &[String], first: bool) -> Vec<String> {
    let mut out = Vec::new();
    for p in current {
        let l = p.to_ascii_lowercase();
        if l.is_empty() || seen.contains(&l) {
            continue;
        }
        seen.insert(l.clone());
        let noise = l.contains(r"\target\") || l.contains(r"\target-") || l.contains(r"\node_modules\") || l.contains(r"\.cargo\") || l.contains(r"\.rustup\") || l.rsplit('\\').next().is_some_and(|f| f.starts_with("build-script-"));
        if !first && !noise {
            out.push(p.clone());
        }
    }
    out
}

fn logon_kind(t: &str) -> &'static str {
    match t.trim() {
        "2" => "at the PC",
        "3" => "over the network",
        "7" => "unlocking",
        "8" => "over the network",
        "10" => "Remote Desktop",
        "11" => "at the PC (cached)",
        _ => "other",
    }
}

/// `wevtutil qe Security /f:xml` output (one <Event> after another) → failed sign-ins.
pub fn parse_signins(xml: &str) -> Vec<FailedSignin> {
    let wrapped = format!("<r>{}</r>", xml.trim().trim_start_matches("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
    let Ok(doc) = roxmltree::Document::parse(&wrapped) else { return vec![] };
    doc.root_element()
        .children()
        .filter(|n| n.has_tag_name("Event") || n.tag_name().name() == "Event")
        .filter_map(|ev| {
            let at = ev.descendants().find(|n| n.tag_name().name() == "TimeCreated")?.attribute("SystemTime")?;
            let at = chrono::DateTime::parse_from_rfc3339(at).ok()?.timestamp_millis();
            let data = |name: &str| ev.descendants().find(|n| n.tag_name().name() == "Data" && n.attribute("Name") == Some(name)).and_then(|n| n.text()).unwrap_or("").trim().to_string();
            let from = [data("IpAddress"), data("WorkstationName")].into_iter().find(|s| !s.is_empty() && s != "-" && s != "::1" && s != "127.0.0.1").unwrap_or_default();
            let user = data("TargetUserName");
            Some(FailedSignin { at, user: if user == "-" { String::new() } else { user }, kind: logon_kind(&data("LogonType")).into(), from })
        })
        .collect()
}

// ---------- this PC ----------

#[cfg(windows)]
fn run(prog: &str, args: &[&str], env: Option<(&str, &str)>) -> Option<std::process::Output> {
    use std::os::windows::process::CommandExt;
    let mut c = std::process::Command::new(prog);
    c.args(args).creation_flags(0x0800_0000); // no console window
    if let Some((k, v)) = env {
        c.env(k, v);
    }
    c.output().ok()
}

#[cfg(windows)]
const PS_ITEMS: &str = "$ErrorActionPreference='SilentlyContinue';$s=@(Get-CimInstance Win32_Service|ForEach-Object{[pscustomobject]@{k='service';n=$_.Name;d=$_.DisplayName;p=$_.PathName}});$t=@(Get-ScheduledTask|Where-Object{$_.State -ne 'Disabled'}|ForEach-Object{[pscustomobject]@{k='task';n=($_.TaskPath+$_.TaskName);d=$_.TaskName;p=((@($_.Actions)|ForEach-Object{$_.Execute+' '+$_.Arguments}) -join '; ')}});ConvertTo-Json -InputObject @($s+$t) -Compress";

#[cfg(windows)]
const PS_SIGS: &str = "$ErrorActionPreference='SilentlyContinue';$o=@($env:OMNEX_GUARDIAN_PATHS -split \"`n\"|Where-Object{$_}|ForEach-Object{if(Test-Path -LiteralPath $_){$g=Get-AuthenticodeSignature -LiteralPath $_;[pscustomobject]@{p=$_;s=$g.Status.ToString();n=$g.SignerCertificate.Subject}}else{[pscustomobject]@{p=$_;s='Missing';n=''}}});ConvertTo-Json -InputObject $o -Compress";

/// Every startup item on this PC.
#[cfg(windows)]
pub fn collect() -> (Vec<StartupItem>, Option<String>) {
    let mut out = Vec::new();
    let keys = [
        (r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "run"),
        (r"HKCU\Software\Microsoft\Windows\CurrentVersion\RunOnce", "runonce"),
        (r"HKLM\Software\Microsoft\Windows\CurrentVersion\Run", "run"),
        (r"HKLM\Software\Microsoft\Windows\CurrentVersion\RunOnce", "runonce"),
        (r"HKLM\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "run"),
    ];
    for (k, kind) in keys {
        if let Some(o) = run("reg", &["query", k], None) {
            for (n, d) in parse_reg_query(&String::from_utf8_lossy(&o.stdout)) {
                out.push(item(kind, &n, &d));
            }
        }
    }
    let folders = [std::env::var("APPDATA").ok().map(|a| format!(r"{a}\Microsoft\Windows\Start Menu\Programs\Startup")), std::env::var("ProgramData").ok().map(|a| format!(r"{a}\Microsoft\Windows\Start Menu\Programs\StartUp"))];
    for dir in folders.into_iter().flatten() {
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !name.eq_ignore_ascii_case("desktop.ini") {
                let mut it = item("folder", &name, &e.path().display().to_string());
                it.path = e.path().display().to_string();
                out.push(it);
            }
        }
    }
    let mut note = None;
    match run("powershell", &["-NoProfile", "-NonInteractive", "-Command", PS_ITEMS], None) {
        Some(o) if o.status.success() => out.extend(parse_ps_items(&String::from_utf8_lossy(&o.stdout))),
        _ => note = Some("Couldn't list services and scheduled tasks this time.".to_string()),
    }
    (out, note)
}

#[cfg(not(windows))]
pub fn collect() -> (Vec<StartupItem>, Option<String>) {
    (vec![], Some("Startup checks work on Windows.".into()))
}

/// Signatures for up to 40 files: lower-case path → (sig, signer).
#[cfg(windows)]
pub fn signatures(paths: &[String]) -> HashMap<String, (String, String)> {
    let list: Vec<&str> = paths.iter().map(String::as_str).filter(|p| !p.is_empty() && !p.contains('\n')).take(40).collect();
    if list.is_empty() {
        return HashMap::new();
    }
    let joined = list.join("\n");
    run("powershell", &["-NoProfile", "-NonInteractive", "-Command", PS_SIGS], Some(("OMNEX_GUARDIAN_PATHS", &joined))).map(|o| parse_sigs(&String::from_utf8_lossy(&o.stdout))).unwrap_or_default()
}

#[cfg(not(windows))]
pub fn signatures(_paths: &[String]) -> HashMap<String, (String, String)> {
    HashMap::new()
}

/// Failed sign-ins in the last `hours`.
#[cfg(windows)]
pub fn signins(hours: u32) -> Signins {
    let q = format!("*[System[(EventID=4625) and TimeCreated[timediff(@SystemTime) <= {}]]]", u64::from(hours.clamp(1, 168)) * 3_600_000);
    let q = format!("/q:{q}");
    match run("wevtutil", &["qe", "Security", &q, "/f:xml", "/rd:true", "/c:50"], None) {
        Some(o) if o.status.success() => Signins { access: "ok".into(), failed: parse_signins(&String::from_utf8_lossy(&o.stdout)) },
        _ => Signins { access: "denied".into(), failed: vec![] },
    }
}

#[cfg(not(windows))]
pub fn signins(_hours: u32) -> Signins {
    Signins { access: "none".into(), failed: vec![] }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_run_keys() {
        let out = "\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    OneDrive    REG_SZ    \"C:\\Users\\x\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe\" /background\r\n    Signal RGB    REG_EXPAND_SZ    %LOCALAPPDATA%\\VortxEngine\\SignalRgbLauncher.exe --silent\r\n    (Default)    REG_SZ    \r\n";
        let r = parse_reg_query(out);
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].0, "OneDrive");
        assert!(r[0].1.ends_with("/background"));
        assert_eq!(r[1].0, "Signal RGB");
        assert!(parse_reg_query("ERROR: The system was unable to find the specified registry key or value.").is_empty());
    }

    #[test]
    fn program_from_a_command_line() {
        assert_eq!(exe_from_command(r#""C:\Program Files\App\app.exe" --flag"#), r"C:\Program Files\App\app.exe");
        assert_eq!(exe_from_command(r"C:\Program Files\Thing\thing.EXE -k x"), r"C:\Program Files\Thing\thing.EXE");
        assert_eq!(exe_from_command(r"\??\C:\Windows\system32\drivers\x.sys"), r"C:\Windows\system32\drivers\x.sys");
        assert!(exe_from_command(r"System32\svchost.exe -k netsvcs").to_ascii_lowercase().ends_with(r"\system32\svchost.exe"));
        assert_eq!(exe_from_command("%NO_SUCH_VAR_X%\\a.exe"), "%NO_SUCH_VAR_X%\\a.exe");
        assert_eq!(exe_from_command(""), "");
    }

    #[test]
    fn services_and_tasks_from_powershell() {
        let j = r#"[{"k":"service","n":"Foo","d":"Foo Updater","p":"\"C:\\foo\\foo.exe\" -s"},{"k":"task","n":"\\GoogleUpdate","d":"GoogleUpdate","p":"C:\\g\\gu.exe /c 123"},{"k":"bad","n":"x"}]"#;
        let items = parse_ps_items(j);
        assert_eq!(items.len(), 2);
        assert_eq!((items[0].name.as_str(), items[0].path.as_str()), ("Foo Updater", r"C:\foo\foo.exe"));
        assert_eq!(items[1].key, r"task|\googleupdate|c:\g\gu.exe", "tasks keyed by the program, not its arguments");
        assert_eq!(parse_ps_items(r#"{"k":"service","n":"One","p":"a.exe"}"#).len(), 1, "a single object");
        assert!(parse_ps_items("not json").is_empty());
    }

    #[test]
    fn baseline_then_new_items_once() {
        let a = item("run", "A", "a.exe");
        let b = item("service", "B", "b.exe");
        let mut st = StartupStore::default();
        let (first, fresh, pending) = diff(&mut st, std::slice::from_ref(&a), false);
        assert!(first && fresh.is_empty() && pending.is_empty(), "the first look only saves the baseline");
        let (first, fresh, pending) = diff(&mut st, &[a.clone(), b.clone()], true);
        assert!(!first);
        assert_eq!(fresh, vec![b.clone()]);
        assert_eq!(pending.len(), 1);
        let (_, fresh, pending) = diff(&mut st, &[a.clone(), b.clone()], true);
        assert!(fresh.is_empty(), "said once");
        assert_eq!(pending.len(), 1, "still waiting for the owner's OK");
        // Removed, then back: news again.
        diff(&mut st, std::slice::from_ref(&a), true);
        let (_, fresh, _) = diff(&mut st, &[a, b], true);
        assert_eq!(fresh.len(), 1);
    }

    #[test]
    fn signatures_and_signers() {
        let j = r#"[{"p":"C:\\A.exe","s":"Valid","n":"CN=Microsoft Windows, O=Microsoft Corporation, L=Redmond"},{"p":"C:\\b.exe","s":"NotSigned","n":null},{"p":"C:\\c.exe","s":"Missing","n":""}]"#;
        let m = parse_sigs(j);
        assert_eq!(m["c:\\a.exe"], ("signed".to_string(), "Microsoft Windows".to_string()));
        assert_eq!(m["c:\\b.exe"].0, "unsigned");
        assert_eq!(m["c:\\c.exe"].0, "unknown");
        assert_eq!(signer_name("O=\"Acme Inc.\""), "Acme Inc.");
        assert_eq!(signer_name(""), "");
    }

    #[test]
    fn new_programs_skip_build_tools() {
        let mut seen = HashSet::new();
        assert!(new_paths(&mut seen, &[r"C:\A\a.exe".into()], true).is_empty(), "the first look fills the list");
        let now = vec![r"C:\A\a.exe".into(), r"C:\Temp\evil.exe".into(), r"N:\code\x\target\debug\omnex.exe".into(), r"G:\t\build-script-build.exe".into(), String::new()];
        assert_eq!(new_paths(&mut seen, &now, false), vec![r"C:\Temp\evil.exe".to_string()]);
        assert!(new_paths(&mut seen, &now, false).is_empty(), "news once");
    }

    #[test]
    fn failed_signins_from_the_security_log() {
        let xml = r#"<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>4625</EventID><TimeCreated SystemTime='2026-12-27T20:10:11.1234567Z'/></System><EventData><Data Name='TargetUserName'>Owner</Data><Data Name='LogonType'>2</Data><Data Name='IpAddress'>127.0.0.1</Data><Data Name='WorkstationName'>DESK</Data></EventData></Event><Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><TimeCreated SystemTime='2026-12-27T20:09:00Z'/></System><EventData><Data Name='TargetUserName'>admin</Data><Data Name='LogonType'>10</Data><Data Name='IpAddress'>203.0.113.9</Data></EventData></Event>"#;
        let f = parse_signins(xml);
        assert_eq!(f.len(), 2);
        assert_eq!((f[0].user.as_str(), f[0].kind.as_str(), f[0].from.as_str()), ("Owner", "at the PC", "DESK"));
        assert_eq!(f[0].at, chrono::DateTime::parse_from_rfc3339("2026-12-27T20:10:11.1234567Z").unwrap().timestamp_millis());
        assert_eq!((f[1].kind.as_str(), f[1].from.as_str()), ("Remote Desktop", "203.0.113.9"));
        assert!(parse_signins("").is_empty());
        assert!(parse_signins("garbage <").is_empty());
    }
}
