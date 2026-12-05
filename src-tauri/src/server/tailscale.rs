//! 5.11: Tailscale inside Omnex. Status comes from `tailscale status --json` and
//! `tailscale serve status --json`; sign-in runs `tailscale login` and opens the sign-in page it prints
//! in an Omnex window. Funnel (public on the internet) is only ever allowed on port 8443 and never for
//! the sync server: 443 is where Tailscale Serve shares the sync server inside the tailnet.

use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, State};

use super::cmd::{self, Out};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

const QUICK: Duration = Duration::from_secs(8);
const SLOW: Duration = Duration::from_secs(30);
/// The only port a public (Funnel) site may use. 443 is the sync server, inside the tailnet only.
pub const FUNNEL_PORT: u16 = 8443;
/// The sync server's gateway on the server PC (Supabase's API gateway).
pub const SYNC_PORT: u16 = 8000;
pub const ADMIN_URL: &str = "https://login.tailscale.com/admin/machines";

pub fn bin() -> Option<PathBuf> {
    crate::watchdog::tailscale_bin().or_else(|| crate::installs::find(if cfg!(windows) { &["tailscale.exe"] } else { &["tailscale"] }, &[]))
}

fn need_bin() -> AppResult<PathBuf> {
    bin().ok_or_else(|| AppError::Invalid("Tailscale isn't installed on this computer. Install it in Server → Tailscale.".into()))
}

async fn ts(args: &[String], t: Duration) -> AppResult<Out> {
    cmd::run(&need_bin()?, args, t).await
}

fn a(list: &[&str]) -> Vec<String> {
    cmd::args(list)
}

// ---------------------------------------------------------------- parsers (pure, tested)

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub id: String,
    pub name: String,
    pub dns_name: String,
    pub ips: Vec<String>,
    pub os: String,
    pub online: bool,
    /// RFC 3339; None while online or never seen.
    pub last_seen: Option<String>,
    pub exit_node: bool,
    pub exit_node_option: bool,
    pub active: bool,
    /// DERP relay region when the connection isn't direct.
    pub relay: String,
    pub direct: bool,
    pub rx_bytes: u64,
    pub tx_bytes: u64,
    pub user: Option<String>,
    pub key_expiry: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct TsStatus {
    pub installed: bool,
    pub version: Option<String>,
    /// Running, Stopped, NeedsLogin, NeedsMachineAuth, Starting, NoState
    pub backend_state: String,
    pub connected: bool,
    pub needs_login: bool,
    pub auth_url: Option<String>,
    pub tailnet: Option<String>,
    pub magic_dns_suffix: Option<String>,
    pub magic_dns: bool,
    pub me: Option<Node>,
    pub peers: Vec<Node>,
    pub health: Vec<String>,
    /// The peer currently used as exit node.
    pub exit_node: Option<String>,
    pub cert_domains: Vec<String>,
    pub user: Option<String>,
}

fn str_of(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or("").trim().to_string()
}

fn time_of(v: &Value, k: &str) -> Option<String> {
    v[k].as_str().filter(|t| !t.is_empty() && !t.starts_with("0001-01-01")).map(String::from)
}

fn node(v: &Value, users: &Value) -> Node {
    let cur = str_of(v, "CurAddr");
    let user = v["UserID"].as_i64().and_then(|id| users[id.to_string()]["LoginName"].as_str().map(String::from));
    let online = v["Online"].as_bool().unwrap_or(false);
    Node {
        id: str_of(v, "ID"),
        name: str_of(v, "HostName"),
        dns_name: str_of(v, "DNSName").trim_end_matches('.').to_string(),
        ips: v["TailscaleIPs"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
        os: str_of(v, "OS"),
        online,
        last_seen: if online { None } else { time_of(v, "LastSeen") },
        exit_node: v["ExitNode"].as_bool().unwrap_or(false),
        exit_node_option: v["ExitNodeOption"].as_bool().unwrap_or(false),
        active: v["Active"].as_bool().unwrap_or(false),
        relay: str_of(v, "Relay"),
        direct: !cur.is_empty(),
        rx_bytes: v["RxBytes"].as_u64().unwrap_or(0),
        tx_bytes: v["TxBytes"].as_u64().unwrap_or(0),
        user,
        key_expiry: time_of(v, "KeyExpiry"),
    }
}

/// `tailscale status --json`
pub fn parse_status(json: &str) -> AppResult<TsStatus> {
    let v: Value = serde_json::from_str(json.trim()).map_err(|_| AppError::Invalid("Tailscale sent an unreadable status.".into()))?;
    let users = &v["User"];
    let backend_state = str_of(&v, "BackendState");
    let me = v["Self"].is_object().then(|| node(&v["Self"], users));
    let mut peers: Vec<Node> = v["Peer"].as_object().map(|o| o.values().map(|p| node(p, users)).collect()).unwrap_or_default();
    peers.sort_by(|x, y| y.online.cmp(&x.online).then(x.name.to_ascii_lowercase().cmp(&y.name.to_ascii_lowercase())));
    let exit_node = peers.iter().find(|p| p.exit_node).map(|p| p.name.clone());
    let health = v["Health"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect()).unwrap_or_default();
    let tn = &v["CurrentTailnet"];
    let suffix = tn["MagicDNSSuffix"].as_str().or(v["MagicDNSSuffix"].as_str()).filter(|s| !s.is_empty()).map(|s| s.trim_end_matches('.').to_string());
    let user = me.as_ref().and_then(|m| m.user.clone());
    Ok(TsStatus {
        installed: true,
        version: v["Version"].as_str().map(|s| s.split('-').next().unwrap_or(s).to_string()),
        connected: backend_state == "Running",
        needs_login: backend_state == "NeedsLogin" || backend_state == "NeedsMachineAuth",
        backend_state,
        auth_url: v["AuthURL"].as_str().filter(|s| !s.is_empty()).map(String::from),
        tailnet: tn["Name"].as_str().filter(|s| !s.is_empty()).map(String::from),
        magic_dns_suffix: suffix,
        magic_dns: tn["MagicDNSEnabled"].as_bool().unwrap_or(false),
        me,
        peers,
        health,
        exit_node,
        cert_domains: v["CertDomains"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
        user,
    })
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ServeEntry {
    pub host: String,
    pub port: u16,
    pub path: String,
    /// What it serves: a proxy target, a folder or a text.
    pub target: String,
    /// Public on the internet (Funnel), not just inside the tailnet.
    pub funnel: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ServeStatus {
    pub entries: Vec<ServeEntry>,
    /// The sync server is shared inside the tailnet (a proxy to port 8000).
    pub sync_shared: bool,
    /// Something is public on a port other than 8443 (never allowed by Omnex).
    pub unsafe_funnel: bool,
}

/// `tailscale serve status --json` (Funnel entries are marked in AllowFunnel).
pub fn parse_serve(json: &str) -> ServeStatus {
    let Ok(v) = serde_json::from_str::<Value>(json.trim()) else { return ServeStatus::default() };
    let funnel = |hp: &str| v["AllowFunnel"][hp].as_bool().unwrap_or(false);
    let mut entries = Vec::new();
    if let Some(web) = v["Web"].as_object() {
        for (hp, conf) in web {
            let (host, port) = hp.rsplit_once(':').map(|(h, p)| (h.to_string(), p.parse().unwrap_or(443))).unwrap_or((hp.clone(), 443));
            if let Some(handlers) = conf["Handlers"].as_object() {
                for (path, h) in handlers {
                    let target = h["Proxy"].as_str().or(h["Path"].as_str()).map(String::from).or_else(|| h["Text"].as_str().map(|t| format!("text: {}", t.chars().take(40).collect::<String>()))).unwrap_or_default();
                    entries.push(ServeEntry { host: host.clone(), port, path: path.clone(), target, funnel: funnel(hp) });
                }
            }
        }
    }
    entries.sort_by(|x, y| x.port.cmp(&y.port).then(x.path.cmp(&y.path)));
    let sync_shared = entries.iter().any(|e| !e.funnel && targets_port(&e.target, SYNC_PORT));
    let unsafe_funnel = entries.iter().any(|e| e.funnel && (e.port != FUNNEL_PORT || targets_port(&e.target, SYNC_PORT)));
    ServeStatus { entries, sync_shared, unsafe_funnel }
}

fn targets_port(target: &str, port: u16) -> bool {
    let t = target.trim_end_matches('/');
    t == port.to_string() || t.ends_with(&format!(":{port}"))
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub tailnet: String,
    pub account: String,
    pub current: bool,
}

/// `tailscale switch --list`: "ID  Tailnet  Account" columns; the current one ends with `*`.
pub fn parse_profiles(text: &str) -> Vec<Profile> {
    static COLS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s{2,}").expect("cols regex"));
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("ID "))
        .filter_map(|l| {
            let cols: Vec<&str> = COLS.split(l).collect();
            if cols.len() < 3 {
                return None;
            }
            let account = cols[2].trim();
            let current = account.ends_with('*');
            Some(Profile { id: cols[0].into(), tailnet: cols[1].into(), account: account.trim_end_matches('*').into(), current })
        })
        .collect()
}

/// The sign-in page `tailscale login` / `up` prints ("To authenticate, visit: https://…").
pub fn parse_login_url(text: &str) -> Option<super::weblogin::LoginLink> {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"https://[^\s]+/a/[A-Za-z0-9]+").expect("login regex"));
    RE.find(text).map(|m| super::weblogin::LoginLink { url: m.as_str().to_string(), code: None, done: false })
}

/// Funnel needs a one-time approval in the admin console; Tailscale prints that page's address.
pub fn parse_approval_url(text: &str) -> Option<String> {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"https://login\.tailscale\.com/f/[^\s]+").expect("approval regex"));
    RE.find(text).map(|m| m.as_str().to_string())
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PingResult {
    pub replies_ms: Vec<f64>,
    /// "DERP(sfo)" or the direct address.
    pub via: Option<String>,
    pub direct: bool,
    pub text: String,
}

/// `tailscale ping`: "pong from desktop (100.64.0.2) via DERP(sfo) in 45ms".
pub fn parse_ping(text: &str) -> PingResult {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"pong from .*? via (\S+) in ([\d.]+)\s*ms").expect("ping regex"));
    let mut r = PingResult { text: text.trim().lines().take(12).collect::<Vec<_>>().join("\n"), ..Default::default() };
    for c in RE.captures_iter(text) {
        r.via = Some(c[1].to_string());
        r.replies_ms.push(c[2].parse().unwrap_or(0.0));
    }
    r.direct = r.via.as_deref().is_some_and(|v| !v.starts_with("DERP"));
    r
}

// ---------------------------------------------------------------- command lines (pure, tested)

/// Peer names, MagicDNS names and Tailscale IPs; never starting with `-`.
pub fn valid_peer(s: &str) -> bool {
    !s.is_empty() && s.len() <= 253 && s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && s.chars().all(|c| c.is_ascii_alphanumeric() || ".-:_".contains(c))
}

pub fn connect_args(on: bool) -> Vec<String> {
    if on { a(&["up"]) } else { a(&["down"]) }
}

pub fn switch_args(id: &str) -> AppResult<Vec<String>> {
    if id.is_empty() || id.len() > 120 || id.starts_with('-') || !id.chars().all(|c| c.is_ascii_alphanumeric() || "._@-+".contains(c)) {
        return Err(AppError::Invalid("That isn't a Tailscale account.".into()));
    }
    Ok(a(&["switch", id]))
}

pub fn exit_node_args(node: Option<&str>) -> AppResult<Vec<String>> {
    match node.map(str::trim).filter(|n| !n.is_empty()) {
        None => Ok(a(&["set", "--exit-node="])),
        Some(n) if valid_peer(n) => Ok(vec!["set".into(), format!("--exit-node={n}")]),
        Some(_) => Err(AppError::Invalid("That isn't a device on your tailnet.".into())),
    }
}

/// Sharing the sync server inside the tailnet (HTTPS on 443 → localhost:8000), or stopping it.
pub fn serve_args(on: bool) -> Vec<String> {
    if on { a(&["serve", "--bg", "--yes", &SYNC_PORT.to_string()]) } else { a(&["serve", "--https=443", "off"]) }
}

/// What a public site may point at: a local port or http://127.0.0.1|localhost:port, never the
/// sync server's port.
pub fn funnel_target(input: &str) -> AppResult<String> {
    let t = input.trim();
    let port: u16 = if let Ok(p) = t.parse::<u16>() {
        p
    } else {
        let u = reqwest::Url::parse(t).map_err(|_| AppError::Invalid("Enter a port on this computer, like 3000.".into()))?;
        if u.scheme() != "http" || !matches!(u.host_str(), Some("127.0.0.1") | Some("localhost")) {
            return Err(AppError::Invalid("A public site can only show something running on this computer (http://127.0.0.1:port).".into()));
        }
        u.port().ok_or_else(|| AppError::Invalid("Add the port, like http://127.0.0.1:3000.".into()))?
    };
    if port == 0 {
        return Err(AppError::Invalid("Enter a port on this computer, like 3000.".into()));
    }
    if port == SYNC_PORT {
        return Err(AppError::Invalid("The sync server is never made public. It stays inside your tailnet.".into()));
    }
    Ok(format!("http://127.0.0.1:{port}"))
}

/// 5.12 (SRV-19): a private share on 8443 (the ntfy phone-notification server) that Funnel would
/// replace, or that turning Funnel off would remove. Funnel and ntfy can't share the port.
pub fn funnel_conflict(s: &ServeStatus) -> Option<String> {
    let private = s.entries.iter().find(|e| e.port == FUNNEL_PORT && !e.funnel)?;
    Some(format!(
        "Port {FUNNEL_PORT} already shares {} privately on your tailnet (phone notifications use it). A public site would replace it, and turning Funnel off would remove it. Move that share first.",
        private.target
    ))
}

/// Public site on 8443 only (`tailscale funnel --https=8443`), or off.
pub fn funnel_args(target: Option<&str>) -> AppResult<Vec<String>> {
    let https = format!("--https={FUNNEL_PORT}");
    Ok(match target {
        Some(t) => vec!["funnel".into(), "--bg".into(), "--yes".into(), https, funnel_target(t)?],
        None => vec!["funnel".into(), https, "off".into()],
    })
}

pub fn ping_args(peer: &str) -> AppResult<Vec<String>> {
    if !valid_peer(peer) {
        return Err(AppError::Invalid("That isn't a device on your tailnet.".into()));
    }
    Ok(a(&["ping", "-c", "3", "--timeout", "5s", peer]))
}

// ---------------------------------------------------------------- reads

pub async fn status() -> TsStatus {
    let Some(b) = bin() else { return TsStatus::default() };
    let (sa, va) = (a(&["status", "--json"]), a(&["version"]));
    let (st, ver) = tokio::join!(cmd::run(&b, &sa, QUICK), cmd::run(&b, &va, QUICK));
    let mut s = match st {
        // `status --json` prints JSON even when stopped or signed out (and then exits non-zero).
        Ok(o) if o.stdout.trim_start().starts_with('{') => parse_status(&o.stdout).unwrap_or_default(),
        Ok(o) => TsStatus { backend_state: if o.message().to_ascii_lowercase().contains("not running") || o.message().contains("failed to connect") { "NotRunning".into() } else { "Unknown".into() }, health: vec![o.message()], ..Default::default() },
        Err(e) => TsStatus { backend_state: "Unknown".into(), health: vec![e.to_string()], ..Default::default() },
    };
    s.installed = true;
    if let Ok(o) = ver
        && let Some(l) = o.stdout.lines().next()
    {
        s.version = Some(l.trim().to_string());
    }
    s
}

#[tauri::command]
pub async fn ts_status() -> AppResult<TsStatus> {
    Ok(status().await)
}

#[tauri::command]
pub async fn ts_serve_status() -> AppResult<ServeStatus> {
    let o = ts(&a(&["serve", "status", "--json"]), QUICK).await?;
    Ok(parse_serve(&o.stdout))
}

#[tauri::command]
pub async fn ts_profiles() -> AppResult<Vec<Profile>> {
    let o = ts(&a(&["switch", "--list"]), QUICK).await?.check("Tailscale couldn't list your accounts")?;
    Ok(parse_profiles(&o.stdout))
}

#[tauri::command]
pub async fn ts_ping(peer: String) -> AppResult<PingResult> {
    let o = ts(&ping_args(peer.trim())?, SLOW).await?;
    let r = parse_ping(&format!("{}\n{}", o.stdout, o.stderr));
    if r.replies_ms.is_empty() && !o.ok {
        return Err(AppError::Invalid(format!("No answer from {}: {}", peer.trim(), o.message())));
    }
    Ok(r)
}

// ---------------------------------------------------------------- actions

fn audit(db: &Db, what: &str) {
    let _ = db.audit("server.tailscale", what);
}

/// Starts a sign-in (also adds another account): the page opens in an Omnex window.
#[tauri::command]
pub async fn ts_login(app: AppHandle, db: State<'_, Db>) -> AppResult<super::weblogin::LoginLink> {
    let c = cmd::command(&need_bin()?, &a(&["login"]));
    let link = super::weblogin::run_cli_login(&app, super::weblogin::TAILSCALE, "Tailscale sign-in", c, parse_login_url).await?;
    audit(&db, "sign-in started");
    Ok(link)
}

#[tauri::command]
pub fn ts_login_cancel(app: AppHandle) {
    super::weblogin::cancel(&app, super::weblogin::TAILSCALE);
    super::weblogin::cancel(&app, super::weblogin::DOCKER);
}

#[tauri::command]
pub async fn ts_logout(app: AppHandle, db: State<'_, Db>) -> AppResult<()> {
    ts(&a(&["logout"]), SLOW).await?.check("Tailscale couldn't sign out")?;
    audit(&db, "signed out");
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn ts_switch(app: AppHandle, db: State<'_, Db>, id: String) -> AppResult<()> {
    ts(&switch_args(id.trim())?, SLOW).await?.check("Tailscale couldn't switch accounts")?;
    audit(&db, &format!("switched to {id}"));
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn ts_connect(app: AppHandle, db: State<'_, Db>, on: bool) -> AppResult<()> {
    ts(&connect_args(on), SLOW).await?.check(if on { "Tailscale couldn't connect" } else { "Tailscale couldn't disconnect" })?;
    audit(&db, if on { "connected" } else { "disconnected" });
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn ts_exit_node(app: AppHandle, db: State<'_, Db>, node: Option<String>) -> AppResult<()> {
    ts(&exit_node_args(node.as_deref())?, SLOW).await?.check("Tailscale couldn't change the exit node")?;
    audit(&db, &format!("exit node {}", node.as_deref().unwrap_or("off")));
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn ts_serve_set(app: AppHandle, db: State<'_, Db>, on: bool) -> AppResult<()> {
    ts(&serve_args(on), SLOW).await?.check("Tailscale Serve didn't accept the change")?;
    audit(&db, if on { "serve sync server on" } else { "serve sync server off" });
    super::changed(&app);
    Ok(())
}

/// Turns the public site on 8443 on (`target`: a local port) or off. Returns the approval page when
/// Funnel still has to be allowed for this tailnet.
#[tauri::command]
pub async fn ts_funnel_set(app: AppHandle, db: State<'_, Db>, target: Option<String>) -> AppResult<Option<String>> {
    let args = funnel_args(target.as_deref())?;
    // 5.12 (SRV-19): 8443 may already carry the private phone-notification server (ntfy).
    if let Ok(o) = ts(&a(&["serve", "status", "--json"]), SLOW).await
        && let Some(why) = funnel_conflict(&parse_serve(&o.stdout))
    {
        return Err(AppError::Invalid(why));
    }
    let o = ts(&args, SLOW).await?;
    if let Some(url) = parse_approval_url(&format!("{}\n{}", o.stdout, o.stderr)) {
        return Ok(Some(url));
    }
    o.check("Tailscale Funnel didn't accept the change")?;
    audit(&db, &format!("funnel {FUNNEL_PORT} {}", target.as_deref().unwrap_or("off")));
    super::changed(&app);
    Ok(None)
}

/// The Tailscale admin console (DNS, HTTPS certificates, devices) in an Omnex window.
#[tauri::command]
pub fn ts_open_admin(app: AppHandle, url: Option<String>) -> AppResult<()> {
    let target = url.filter(|u| u.starts_with("https://login.tailscale.com/")).unwrap_or_else(|| ADMIN_URL.into());
    super::weblogin::open(&app, super::weblogin::TAILSCALE_ADMIN, "Tailscale admin", &target)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Shape recorded from tailscale 1.104 `status --json`, with made-up names and addresses.
    const STATUS: &str = r#"{
      "Version": "1.104.7-tfb3b9b296-g0651cc45e", "BackendState": "Running", "AuthURL": "", "HaveNodeKey": true,
      "TailscaleIPs": ["100.101.1.1", "fd7a:115c:a1e0::1"],
      "Self": {"ID": "n1", "HostName": "server-pc", "DNSName": "server-pc.tail0000.ts.net.", "OS": "windows", "UserID": 7,
               "TailscaleIPs": ["100.101.1.1", "fd7a:115c:a1e0::1"], "CurAddr": "", "Relay": "sfo", "Online": true,
               "LastSeen": "0001-01-01T00:00:00Z", "ExitNode": false, "ExitNodeOption": false, "Active": false,
               "KeyExpiry": "2027-05-01T00:00:00Z"},
      "Health": ["Tailscale can't reach the configured DNS servers."],
      "MagicDNSSuffix": "tail0000.ts.net",
      "CurrentTailnet": {"Name": "owner.github", "MagicDNSSuffix": "tail0000.ts.net", "MagicDNSEnabled": true},
      "CertDomains": ["server-pc.tail0000.ts.net"],
      "Peer": {
        "key1": {"ID": "n2", "HostName": "pixel", "DNSName": "pixel.tail0000.ts.net.", "OS": "android", "UserID": 7,
                 "TailscaleIPs": ["100.101.1.2"], "CurAddr": "192.168.1.20:41641", "Relay": "sfo", "Online": true,
                 "LastSeen": "0001-01-01T00:00:00Z", "ExitNode": false, "ExitNodeOption": false, "Active": true, "RxBytes": 1200, "TxBytes": 3400},
        "key2": {"ID": "n3", "HostName": "MacBook", "DNSName": "macbook.tail0000.ts.net.", "OS": "macOS", "UserID": 7,
                 "TailscaleIPs": ["100.101.1.3"], "CurAddr": "", "Relay": "sea", "Online": false,
                 "LastSeen": "2026-12-04T22:10:00Z", "ExitNode": true, "ExitNodeOption": true, "Active": false}
      },
      "User": {"7": {"ID": 7, "LoginName": "owner@example.com", "DisplayName": "Owner"}}
    }"#;

    #[test]
    fn reads_tailscale_status() {
        let s = parse_status(STATUS).unwrap();
        assert!(s.connected && !s.needs_login);
        assert_eq!(s.version.as_deref(), Some("1.104.7"));
        assert_eq!(s.tailnet.as_deref(), Some("owner.github"));
        assert_eq!(s.magic_dns_suffix.as_deref(), Some("tail0000.ts.net"));
        assert!(s.magic_dns);
        let me = s.me.clone().unwrap();
        assert_eq!((me.name.as_str(), me.dns_name.as_str(), me.os.as_str()), ("server-pc", "server-pc.tail0000.ts.net", "windows"));
        assert_eq!(me.ips, vec!["100.101.1.1", "fd7a:115c:a1e0::1"]);
        assert_eq!(me.last_seen, None);
        assert_eq!(me.user.as_deref(), Some("owner@example.com"));
        assert_eq!(s.user.as_deref(), Some("owner@example.com"));
        assert_eq!(s.peers.len(), 2);
        assert_eq!(s.peers[0].name, "pixel", "online devices first");
        assert!(s.peers[0].direct);
        assert_eq!(s.peers[1].last_seen.as_deref(), Some("2026-12-04T22:10:00Z"));
        assert!(!s.peers[1].direct);
        assert_eq!(s.exit_node.as_deref(), Some("MacBook"));
        assert_eq!(s.health, vec!["Tailscale can't reach the configured DNS servers."]);
        assert_eq!(s.cert_domains, vec!["server-pc.tail0000.ts.net"]);
    }

    #[test]
    fn reads_signed_out_status() {
        let s = parse_status(r#"{"Version":"1.104.7","BackendState":"NeedsLogin","AuthURL":"https://login.tailscale.com/a/abc123","Self":null,"Peer":null,"User":null,"Health":null}"#).unwrap();
        assert!(s.needs_login && !s.connected);
        assert_eq!(s.auth_url.as_deref(), Some("https://login.tailscale.com/a/abc123"));
        assert!(s.me.is_none() && s.peers.is_empty() && s.health.is_empty());
        assert!(parse_status("not json").is_err());
    }

    #[test]
    fn reads_serve_and_funnel_status() {
        let s = parse_serve(r#"{"TCP":{"443":{"HTTPS":true}},"Web":{"server-pc.tail0000.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8000"}}}}}"#);
        assert_eq!(s.entries, vec![ServeEntry { host: "server-pc.tail0000.ts.net".into(), port: 443, path: "/".into(), target: "http://127.0.0.1:8000".into(), funnel: false }]);
        assert!(s.sync_shared && !s.unsafe_funnel);

        let f = parse_serve(r#"{"Web":{"h.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8000"}}},"h.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}},"AllowFunnel":{"h.ts.net:8443":true}}"#);
        assert_eq!(f.entries.len(), 2);
        assert!(f.entries[1].funnel && f.entries[1].port == 8443);
        assert!(f.sync_shared && !f.unsafe_funnel);

        let bad = parse_serve(r#"{"Web":{"h.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8000"}}}},"AllowFunnel":{"h.ts.net:443":true}}"#);
        assert!(bad.unsafe_funnel && !bad.sync_shared, "the sync server made public is flagged");
        assert_eq!(parse_serve("{}"), ServeStatus::default());
        assert_eq!(parse_serve(""), ServeStatus::default());
    }

    #[test]
    fn reads_accounts_login_ping_and_approval() {
        let p = parse_profiles("ID    Tailnet              Account\n59c8  owner.github         owner@example.com*\na1b2  work.example.com     me@work.example.com\n");
        assert_eq!(p.len(), 2);
        assert_eq!(p[0], Profile { id: "59c8".into(), tailnet: "owner.github".into(), account: "owner@example.com".into(), current: true });
        assert!(!p[1].current);

        let l = parse_login_url("\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/1a2b3c4d5e6f\n\n").unwrap();
        assert_eq!(l.url, "https://login.tailscale.com/a/1a2b3c4d5e6f");
        assert!(parse_login_url("Success.").is_none());

        let r = parse_ping("pong from pixel (100.101.1.2) via DERP(sfo) in 45ms\npong from pixel (100.101.1.2) via 192.168.1.20:41641 in 3ms\n");
        assert_eq!(r.replies_ms, vec![45.0, 3.0]);
        assert_eq!(r.via.as_deref(), Some("192.168.1.20:41641"));
        assert!(r.direct);
        assert!(parse_ping("timeout").replies_ms.is_empty());

        assert_eq!(parse_approval_url("Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n https://login.tailscale.com/f/funnel?node=n1\n").as_deref(), Some("https://login.tailscale.com/f/funnel?node=n1"));
    }

    #[test]
    fn tailscale_command_lines() {
        assert_eq!(connect_args(true), vec!["up"]);
        assert_eq!(connect_args(false), vec!["down"]);
        assert_eq!(switch_args("59c8").unwrap(), vec!["switch", "59c8"]);
        assert_eq!(switch_args("me@work.example.com").unwrap(), vec!["switch", "me@work.example.com"]);
        assert!(switch_args("--accept-routes").is_err());
        assert_eq!(exit_node_args(Some("100.101.1.3")).unwrap(), vec!["set", "--exit-node=100.101.1.3"]);
        assert_eq!(exit_node_args(None).unwrap(), vec!["set", "--exit-node="]);
        assert!(exit_node_args(Some("x; rm")).is_err());
        assert_eq!(serve_args(true), vec!["serve", "--bg", "--yes", "8000"]);
        assert_eq!(serve_args(false), vec!["serve", "--https=443", "off"]);
        assert_eq!(ping_args("pixel").unwrap(), vec!["ping", "-c", "3", "--timeout", "5s", "pixel"]);
        assert!(ping_args("-c").is_err());
    }

    #[test]
    fn funnel_never_replaces_the_private_ntfy_share() {
        let ntfy = parse_serve(r#"{"Web":{"pc.tail.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:2586"}}}}}"#);
        assert!(funnel_conflict(&ntfy).unwrap().contains("127.0.0.1:2586"));
        let public = parse_serve(r#"{"Web":{"pc.tail.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}},"AllowFunnel":{"pc.tail.ts.net:8443":true}}"#);
        assert!(funnel_conflict(&public).is_none(), "an existing public site can be changed or turned off");
        assert!(funnel_conflict(&parse_serve("")).is_none());
    }

    #[test]
    fn funnel_is_only_ever_8443_and_never_the_sync_server() {
        assert_eq!(funnel_args(Some("3000")).unwrap(), vec!["funnel", "--bg", "--yes", "--https=8443", "http://127.0.0.1:3000"]);
        assert_eq!(funnel_args(Some("http://localhost:5173")).unwrap()[4], "http://127.0.0.1:5173");
        assert_eq!(funnel_args(None).unwrap(), vec!["funnel", "--https=8443", "off"]);
        assert!(funnel_args(Some("8000")).is_err(), "the sync server stays private");
        assert!(funnel_args(Some("http://127.0.0.1:8000")).is_err());
        assert!(funnel_args(Some("https://example.com")).is_err(), "only things on this computer");
        assert!(funnel_args(Some("0")).is_err());
        assert!(funnel_args(Some("abc")).is_err());
        for args in [funnel_args(Some("3000")).unwrap(), funnel_args(None).unwrap()] {
            assert!(args.iter().any(|a| a == "--https=8443") && !args.iter().any(|a| a == "--https=443"));
        }
    }
}
