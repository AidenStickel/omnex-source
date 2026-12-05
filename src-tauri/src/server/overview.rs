//! 5.11: the Server page's Overview: the sync server (reachable, answer time), Docker (engine,
//! containers), Tailscale (connected, devices, Serve), the phone link, the last backup and what needs
//! attention, gathered in parallel in one call.

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::storage::{now_ms, Db};

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncPart {
    pub url: String,
    pub reachable: Option<bool>,
    pub latency_ms: Option<f64>,
    pub tailnet: bool,
    /// The server's gateway answers on this computer (localhost:8000).
    pub local_gateway: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DockerPart {
    pub installed: bool,
    pub engine_running: bool,
    pub containers: u32,
    pub running: u32,
    pub unhealthy: Vec<String>,
    /// Server containers that aren't running.
    pub stopped: Vec<String>,
    pub project: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TailscalePart {
    pub installed: bool,
    pub state: String,
    pub connected: bool,
    pub name: Option<String>,
    pub dns_name: Option<String>,
    pub peers_online: u32,
    pub peers: u32,
    pub health: Vec<String>,
    pub serve_on: Option<bool>,
    pub unsafe_funnel: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkPart {
    /// This computer runs phone prompts and the live link.
    pub host: bool,
    pub running: bool,
    pub port: Option<u16>,
    /// The always-on PC other devices use (when it isn't this one).
    pub server_pc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupPart {
    pub found: bool,
    pub count: usize,
    pub last_at: Option<i64>,
    pub scheduled: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    /// bad, warn, info
    pub level: String,
    pub title: String,
    pub detail: String,
    /// The Server tab that fixes it.
    pub tab: String,
    /// A one-click repair (`watchdog_fix`): docker, serve, tailscale_up.
    pub fix: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub at: i64,
    /// This computer runs the Omnex sync server.
    pub hosts: bool,
    pub sync: SyncPart,
    pub docker: DockerPart,
    pub tailscale: TailscalePart,
    pub link: LinkPart,
    pub backups: BackupPart,
    pub alerts: Vec<Alert>,
    pub incidents: Vec<super::tracking::Incident>,
}

fn alert(level: &str, title: impl Into<String>, detail: impl Into<String>, tab: &str, fix: Option<&str>) -> Alert {
    Alert { level: level.into(), title: title.into(), detail: detail.into(), tab: tab.into(), fix: fix.map(String::from) }
}

/// What needs attention, worst first (pure, tested).
pub fn alerts(o: &Overview, now: i64) -> Vec<Alert> {
    let mut v = Vec::new();
    let d = &o.docker;
    let t = &o.tailscale;
    if o.sync.url.is_empty() {
        v.push(alert("info", "No sync server set up", "Connect this computer to your server in the Sync server tab.", "sync", None));
    } else if o.sync.reachable == Some(false) {
        let fix = if o.hosts && d.installed && !d.engine_running { Some("docker") } else { None };
        v.push(alert("bad", "Sync server not reachable", format!("{} didn't answer, so nothing syncs.", o.sync.url), "sync", fix));
    }
    if o.hosts && d.installed && !d.engine_running {
        v.push(alert("bad", "Docker engine is stopped", "The sync server runs in Docker on this computer.", "docker", Some("docker")));
    }
    if !d.stopped.is_empty() {
        v.push(alert("bad", format!("{} server container{} not running", d.stopped.len(), if d.stopped.len() == 1 { "" } else { "s" }), d.stopped.join(", "), "docker", None));
    }
    if !d.unhealthy.is_empty() {
        v.push(alert("warn", format!("{} container{} unhealthy", d.unhealthy.len(), if d.unhealthy.len() == 1 { "" } else { "s" }), d.unhealthy.join(", "), "docker", None));
    }
    if !t.installed && o.sync.tailnet {
        v.push(alert("bad", "Tailscale isn't installed", "Your sync server is on your tailnet; this computer needs Tailscale to reach it.", "tailscale", None));
    } else if t.installed && !t.connected {
        let level = if o.hosts || o.sync.tailnet { "bad" } else { "warn" };
        let fix = if t.state == "Stopped" { Some("tailscale_up") } else { None };
        v.push(alert(level, "Tailscale isn't connected", if t.state == "NeedsLogin" { "Sign in to Tailscale.".to_string() } else { format!("Tailscale is {}.", t.state) }, "tailscale", fix));
    }
    if o.hosts && t.connected && o.sync.tailnet && t.serve_on == Some(false) {
        v.push(alert("bad", "Tailscale Serve is off", "The server runs, but your other devices can't reach it.", "tailscale", Some("serve")));
    }
    if t.unsafe_funnel {
        v.push(alert("bad", "Something is public on the internet", "Only port 8443 may be public, and never the sync server. Check Funnel in the Tailscale tab.", "tailscale", None));
    }
    for h in t.health.iter().take(2) {
        v.push(alert("warn", "Tailscale", h.clone(), "tailscale", None));
    }
    if o.hosts {
        match o.backups.last_at {
            None => v.push(alert("warn", "No server backups yet", "Back up the server now and turn on the nightly backup.", "backups", None)),
            Some(at) if now - at > 48 * 3_600_000 => v.push(alert("warn", "No recent server backup", format!("The newest backup is {} days old.", (now - at) / 86_400_000), "backups", None)),
            _ => {}
        }
        if !o.backups.scheduled {
            v.push(alert("info", "Nightly backups are off", "Turn them on in the Backups tab.", "backups", None));
        }
    }
    if o.link.host && !o.link.running {
        v.push(alert("warn", "Phone live link is off", "Phones still work through the sync server, without streaming.", "devices", None));
    }
    let rank = |l: &str| match l {
        "bad" => 0,
        "warn" => 1,
        _ => 2,
    };
    v.sort_by_key(|a| rank(&a.level));
    v
}

async fn local_gateway() -> bool {
    let Ok(c) = reqwest::Client::builder().timeout(Duration::from_secs(3)).build() else { return false };
    matches!(c.get(format!("http://127.0.0.1:{}/auth/v1/health", super::tailscale::SYNC_PORT)).send().await, Ok(r) if r.status().as_u16() < 500)
}

async fn sync_part(url: String, probe: bool) -> SyncPart {
    let tailnet = crate::watchdog::is_tailnet(&url);
    let (reach, local) = tokio::join!(
        async {
            // Offline mode: no network call; the alert for an unreachable server doesn't show.
            if url.is_empty() || !probe {
                return (None, None);
            }
            let Ok(c) = reqwest::Client::builder().timeout(Duration::from_secs(6)).build() else { return (None, None) };
            let t = std::time::Instant::now();
            match c.get(format!("{}/auth/v1/health", url.trim_end_matches('/'))).send().await {
                Ok(r) if r.status().as_u16() < 500 => (Some(true), Some(t.elapsed().as_secs_f64() * 1000.0)),
                _ => (Some(false), None),
            }
        },
        local_gateway()
    );
    SyncPart { url, reachable: reach.0, latency_ms: reach.1, tailnet, local_gateway: local }
}

async fn docker_part() -> DockerPart {
    let (installed, up) = super::docker::engine_up().await;
    let mut d = DockerPart { installed, engine_running: up, ..Default::default() };
    if !up {
        return d;
    }
    let (ps, cp) = tokio::join!(super::docker::containers(), super::docker::compose_projects());
    let project = cp.unwrap_or_default().into_iter().find(|p| p.omnex).map(|p| p.name);
    let ps = ps.unwrap_or_default();
    d.containers = ps.len() as u32;
    d.running = ps.iter().filter(|c| c.state == "running").count() as u32;
    if let Some(p) = &project {
        // 5.12 (SRV-32): only the server stack's containers count, like tracking.
        d.unhealthy = ps.iter().filter(|c| c.project.as_ref() == Some(p) && c.health.as_deref() == Some("unhealthy")).map(|c| c.name.clone()).collect();
        d.stopped = ps.iter().filter(|c| c.project.as_ref() == Some(p) && c.state != "running").map(|c| c.name.clone()).collect();
    }
    d.project = project;
    d
}

async fn tailscale_part() -> TailscalePart {
    let s = super::tailscale::status().await;
    let mut t = TailscalePart {
        installed: s.installed,
        connected: s.connected,
        name: s.me.as_ref().map(|m| m.name.clone()),
        dns_name: s.me.as_ref().map(|m| m.dns_name.clone()).filter(|d| !d.is_empty()),
        peers_online: s.peers.iter().filter(|p| p.online).count() as u32,
        peers: s.peers.len() as u32,
        health: s.health.clone(),
        state: s.backend_state,
        ..Default::default()
    };
    if s.connected
        && let Some(b) = super::tailscale::bin()
        && let Ok(o) = super::cmd::run(&b, &super::cmd::args(&["serve", "status", "--json"]), Duration::from_secs(6)).await
    {
        let sv = super::tailscale::parse_serve(&o.stdout);
        t.serve_on = Some(sv.sync_shared);
        t.unsafe_funnel = sv.unsafe_funnel;
    }
    t
}

#[tauri::command]
pub async fn server_overview(app: AppHandle) -> AppResult<Overview> {
    let db = app.state::<Db>();
    // 5.12 (SRV-22): no session means no sync server in use (the built-in address is only a default).
    let url = crate::cloud::signed_in_url(&app).unwrap_or_default();
    let probe = !crate::gateway::offline(&db);
    let link = {
        let me = db.device_id();
        let server_pc = crate::code::remote::server(&db).filter(|i| i["device"].as_str() != Some(me.as_str())).and_then(|i| i["name"].as_str().map(String::from));
        let port = crate::link::running_port();
        LinkPart { host: db.mobile_is_host(), running: port.is_some(), port, server_pc }
    };
    let (sync, docker, tailscale) = tokio::join!(sync_part(url, probe), docker_part(), tailscale_part());
    let hosts = docker.project.is_some() || (docker.installed && sync.local_gateway);
    let backups = if hosts {
        let b = super::backups::info(&db).await;
        BackupPart { found: b.dir.is_some(), count: b.items.len(), last_at: b.last_at, scheduled: b.schedule.on }
    } else {
        BackupPart::default()
    };
    let (open, _) = super::tracking::incidents();
    let mut o = Overview { at: now_ms(), hosts, sync, docker, tailscale, link, backups, alerts: Vec::new(), incidents: open };
    o.alerts = alerts(&o, o.at);
    Ok(o)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 86_400_000;

    fn healthy() -> Overview {
        Overview {
            at: 10 * DAY,
            hosts: true,
            sync: SyncPart { url: "https://server-pc.tail0000.ts.net".into(), reachable: Some(true), latency_ms: Some(40.0), tailnet: true, local_gateway: true },
            docker: DockerPart { installed: true, engine_running: true, containers: 11, running: 11, project: Some("supabase".into()), ..Default::default() },
            tailscale: TailscalePart { installed: true, state: "Running".into(), connected: true, serve_on: Some(true), peers: 2, peers_online: 1, ..Default::default() },
            link: LinkPart { host: true, running: true, port: Some(20130), server_pc: None },
            backups: BackupPart { found: true, count: 3, last_at: Some(10 * DAY - 3_600_000), scheduled: true },
            ..Default::default()
        }
    }

    #[test]
    fn a_healthy_server_needs_nothing() {
        let o = healthy();
        assert!(alerts(&o, o.at).is_empty());
    }

    #[test]
    fn docker_stopped_offers_the_repair_and_comes_first() {
        let mut o = healthy();
        o.docker.engine_running = false;
        o.sync.reachable = Some(false);
        o.backups.scheduled = false;
        let a = alerts(&o, o.at);
        assert_eq!(a[0].title, "Sync server not reachable");
        assert_eq!(a[0].fix.as_deref(), Some("docker"));
        assert_eq!(a[1].title, "Docker engine is stopped");
        assert_eq!(a.last().unwrap().level, "info");
    }

    #[test]
    fn tailscale_and_serve_problems() {
        let mut o = healthy();
        o.tailscale.serve_on = Some(false);
        let a = alerts(&o, o.at);
        assert_eq!((a[0].title.as_str(), a[0].fix.as_deref()), ("Tailscale Serve is off", Some("serve")));

        let mut o = healthy();
        o.tailscale.connected = false;
        o.tailscale.state = "Stopped".into();
        let a = alerts(&o, o.at);
        assert_eq!((a[0].title.as_str(), a[0].fix.as_deref(), a[0].level.as_str()), ("Tailscale isn't connected", Some("tailscale_up"), "bad"));

        let mut o = healthy();
        o.tailscale.unsafe_funnel = true;
        assert!(alerts(&o, o.at).iter().any(|a| a.title == "Something is public on the internet"));
    }

    /// Read-only probe of this machine (`cargo test probe_this_machine -- --ignored --nocapture`):
    /// runs only docker/tailscale read commands through the real parsers and prints counts, never
    /// names, addresses or accounts.
    #[test]
    #[ignore = "probes this machine (read-only)"]
    fn probe_this_machine() {
        tauri::async_runtime::block_on(async {
            let (installed, up) = super::super::docker::engine_up().await;
            println!("docker installed={installed} engine={up}");
            if up {
                let ps = super::super::docker::containers().await.unwrap();
                let st = super::super::docker::stats().await.unwrap();
                let cp = super::super::docker::compose_projects().await.unwrap();
                let healthy = ps.iter().filter(|c| c.health.as_deref() == Some("healthy")).count();
                let in_project = ps.iter().filter(|c| c.project.is_some()).count();
                println!("containers={} running={} healthy={healthy} in_compose={in_project}", ps.len(), ps.iter().filter(|c| c.state == "running").count());
                println!("stats={} cpu_total={:.1}% mem_total={:.0} MiB", st.len(), st.iter().map(|s| s.cpu_pct).sum::<f64>(), st.iter().map(|s| s.mem_bytes).sum::<f64>() / 1_048_576.0);
                println!("compose projects={} omnex={} running/total={:?}", cp.len(), cp.iter().filter(|p| p.omnex).count(), cp.iter().map(|p| (p.running, p.total)).collect::<Vec<_>>());
                assert!(ps.iter().all(|c| !c.id.is_empty() && !c.name.is_empty()));
                assert_eq!(st.iter().filter(|s| ps.iter().any(|c| c.name == s.name)).count(), st.len(), "stats match container names");
            }
            let ts = super::super::tailscale::status().await;
            println!("tailscale installed={} state={} connected={} peers={} online={} health={}", ts.installed, ts.backend_state, ts.connected, ts.peers.len(), ts.peers.iter().filter(|p| p.online).count(), ts.health.len());
            if ts.connected {
                let b = super::super::tailscale::bin().unwrap();
                let o = super::super::cmd::run(&b, &super::super::cmd::args(&["serve", "status", "--json"]), Duration::from_secs(6)).await.unwrap();
                let sv = super::super::tailscale::parse_serve(&o.stdout);
                println!("serve entries={} sync_shared={} unsafe_funnel={}", sv.entries.len(), sv.sync_shared, sv.unsafe_funnel);
                let o = super::super::cmd::run(&b, &super::super::cmd::args(&["switch", "--list"]), Duration::from_secs(6)).await.unwrap();
                println!("tailscale accounts={}", super::super::tailscale::parse_profiles(&o.stdout).len());
            }
        });
    }

    #[test]
    fn backups_and_link() {
        let mut o = healthy();
        o.backups.last_at = Some(o.at - 3 * DAY);
        o.link.running = false;
        let titles: Vec<String> = alerts(&o, o.at).into_iter().map(|a| a.title).collect();
        assert_eq!(titles, vec!["No recent server backup", "Phone live link is off"]);

        let mut laptop = healthy();
        laptop.hosts = false;
        laptop.backups = BackupPart::default();
        laptop.link.host = false;
        assert!(alerts(&laptop, laptop.at).is_empty(), "other computers don't nag about the server PC's backups");

        let mut fresh = healthy();
        fresh.sync.url = String::new();
        assert_eq!(alerts(&fresh, fresh.at)[0].title, "No sync server set up");
    }
}
