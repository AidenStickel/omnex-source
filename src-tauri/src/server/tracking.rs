//! 5.11: server tracking. Once a minute Omnex samples the host (CPU, memory, disk), the containers
//! (`docker stats`), the sync server's answer time and Tailscale, and stores them in the shared
//! metrics history (ai "server"; raw for 2 hours, per minute for 8 days, per hour for a year), so the
//! Tracking tab draws them over time and works out uptime. A problem seen in two samples in a row
//! becomes an incident: it goes to the Inbox (`notify::push`) and is closed when it clears.
//! Read-only: tracking never changes Docker or Tailscale.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::error::AppResult;
use crate::storage::{now_ms, Db};

/// "0" turns tracking off on this computer.
pub const ENABLED: &str = "device.serverTracking";
const SAVED: &str = "device.serverIncidents";
pub const EVERY_SECS: u64 = 60;
/// A problem has to show up in this many samples in a row before it counts (no alerts for blips).
pub const OPEN_AFTER: u32 = 2;
pub const SAMPLE_EVENT: &str = "omnex://server-sample";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Incident {
    pub key: String,
    pub title: String,
    pub detail: String,
    pub started_at: i64,
    pub resolved_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiskSample {
    pub mount: String,
    pub used_pct: f64,
    pub free_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContainerSample {
    pub name: String,
    pub state: String,
    pub status: String,
    pub health: Option<String>,
    /// Part of the Omnex sync server's compose project.
    pub omnex: bool,
    pub cpu_pct: f64,
    pub mem_bytes: f64,
}

/// One sample: what the Tracking tab shows as "now", and what incidents are worked out from.
#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub at: i64,
    /// This computer runs the Omnex sync server (its compose project is here).
    pub hosts: bool,
    pub host_cpu: f64,
    pub mem_used: u64,
    pub mem_total: u64,
    pub host_uptime_secs: u64,
    pub disks: Vec<DiskSample>,
    pub sync_url: String,
    pub sync_up: Option<bool>,
    pub latency_ms: Option<f64>,
    /// None when Docker isn't installed.
    pub engine: Option<bool>,
    pub containers: Vec<ContainerSample>,
    /// None when Tailscale isn't installed.
    pub tailscale: Option<bool>,
    /// Hours since the newest server backup (None: no backups found).
    pub backup_age_h: Option<f64>,
}

// ---------------------------------------------------------------- pure (tested)

fn gb(b: u64) -> String {
    format!("{:.1} GB", b as f64 / 1e9)
}

/// The problems in one sample: (key, title, detail).
pub fn problems(s: &Snapshot) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    let mut add = |k: String, t: String, d: String| out.push((k, t, d));
    if !s.sync_url.is_empty() && s.sync_up == Some(false) {
        add("sync".into(), "Sync server not reachable".into(), format!("{} didn't answer. Phones and other computers can't sync.", s.sync_url));
    }
    if s.hosts && s.engine == Some(false) {
        add("engine".into(), "Docker engine stopped".into(), "The sync server runs in Docker on this computer. Start the engine in Server → Docker.".into());
    }
    if s.engine == Some(true) {
        for c in s.containers.iter().filter(|c| c.omnex) {
            if c.state != "running" {
                add(format!("container:{}", c.name), format!("{} isn't running", c.name), format!("{} ({}).", c.status, c.state));
            } else if c.health.as_deref() == Some("unhealthy") {
                add(format!("container:{}", c.name), format!("{} is unhealthy", c.name), format!("Its health check fails: {}.", c.status));
            }
        }
    }
    if s.hosts && s.tailscale == Some(false) {
        add("tailscale".into(), "Tailscale disconnected".into(), "Phones and other computers reach the sync server through Tailscale.".into());
    }
    for d in s.disks.iter().filter(|d| d.used_pct >= 90.0) {
        add(format!("disk:{}", d.mount), format!("Disk {} almost full", d.mount), format!("{:.0}% used, {} free.", d.used_pct, gb(d.free_bytes)));
    }
    if s.hosts
        && let Some(h) = s.backup_age_h.filter(|h| *h > 48.0)
    {
        add("backup".into(), "No recent server backup".into(), format!("The newest backup is {:.0} days old.", h / 24.0));
    }
    out
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tracker {
    pub open: Vec<Incident>,
    pub history: Vec<Incident>,
    /// key → (samples in a row, first seen)
    #[serde(skip)]
    seen: HashMap<String, (u32, i64)>,
    /// 5.12 (SRV-21): open incident key → clean samples in a row.
    #[serde(skip)]
    clean: HashMap<String, u32>,
}

/// 5.12 (SRV-21): an open incident closes only after this many clean samples in a row.
pub const CLOSE_AFTER: u32 = 3;
/// 5.12 (SRV-21): a problem that comes back this soon after it closed reopens quietly (no new alert).
pub const REOPEN_QUIET_MS: i64 = 15 * 60_000;

impl Tracker {
    /// Feeds one sample's problems; returns the incidents that opened and the ones that cleared.
    pub fn step(&mut self, at: i64, found: &[(String, String, String)]) -> (Vec<Incident>, Vec<Incident>) {
        let keys: HashSet<&str> = found.iter().map(|f| f.0.as_str()).collect();
        let mut opened = Vec::new();
        for (k, t, d) in found {
            let e = self.seen.entry(k.clone()).or_insert((0, at));
            e.0 += 1;
            let first = e.1;
            self.clean.remove(k);
            if let Some(i) = self.open.iter_mut().find(|i| &i.key == k) {
                i.detail = d.clone();
            } else if e.0 >= OPEN_AFTER {
                // Back within the quiet window: reopen the same incident without a new alert.
                if let Some(pos) = self.history.iter().position(|i| &i.key == k && i.resolved_at.is_some_and(|r| at - r <= REOPEN_QUIET_MS)) {
                    let mut inc = self.history.remove(pos);
                    inc.resolved_at = None;
                    inc.detail = d.clone();
                    self.open.push(inc);
                } else {
                    let inc = Incident { key: k.clone(), title: t.clone(), detail: d.clone(), started_at: first, resolved_at: None };
                    self.open.push(inc.clone());
                    opened.push(inc);
                }
            }
        }
        self.seen.retain(|k, _| keys.contains(k.as_str()));
        for i in self.open.iter().filter(|i| !keys.contains(i.key.as_str())) {
            *self.clean.entry(i.key.clone()).or_insert(0) += 1;
        }
        let clean = &self.clean;
        let (still, gone): (Vec<Incident>, Vec<Incident>) =
            std::mem::take(&mut self.open).into_iter().partition(|i| keys.contains(i.key.as_str()) || clean.get(&i.key).copied().unwrap_or(0) < CLOSE_AFTER);
        self.open = still;
        let mut resolved = Vec::new();
        for mut g in gone {
            self.clean.remove(&g.key);
            g.resolved_at = Some(at);
            self.history.insert(0, g.clone());
            resolved.push(g);
        }
        self.history.truncate(100);
        (opened, resolved)
    }
}

// ---------------------------------------------------------------- sampling

static TRACKER: LazyLock<Mutex<Tracker>> = LazyLock::new(|| Mutex::new(Tracker::default()));
static LAST: Mutex<Option<Snapshot>> = Mutex::new(None);
static SYS: Mutex<Option<sysinfo::System>> = Mutex::new(None);

fn host(selfhost: Option<&std::path::Path>) -> (f64, u64, u64, u64, Vec<DiskSample>) {
    let (mut cpu, mut used, mut total) = (0.0, 0, 0);
    if let Ok(mut g) = SYS.lock() {
        if g.is_none() {
            *g = sysinfo::System::new().ok();
            if let Some(s) = g.as_mut() {
                s.refresh_cpu_usage();
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        if let Some(s) = g.as_mut() {
            // Usage since the last sample (a minute ago), so a one-second spike doesn't dominate.
            s.refresh_cpu_usage();
            s.refresh_memory();
            cpu = s.global_cpu_usage() as f64;
            used = s.used_memory();
            total = s.total_memory();
        }
    }
    let uptime = sysinfo::System::uptime().unwrap_or(0);
    let mut wanted: Vec<String> = vec![if cfg!(windows) { format!("{}\\", std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into())) } else { "/".into() }];
    let mut disks = Vec::new();
    if let Ok(list) = sysinfo::Disks::new_with_refreshed_list() {
        if let Some(p) = selfhost {
            let p = p.display().to_string().to_ascii_lowercase();
            if let Some(m) = list.iter().map(|d| d.mount_point().display().to_string()).filter(|m| p.starts_with(&m.to_ascii_lowercase())).max_by_key(String::len) {
                wanted.push(m);
            }
        }
        for d in list.iter() {
            let m = d.mount_point().display().to_string();
            if wanted.iter().any(|w| w.eq_ignore_ascii_case(&m)) && !disks.iter().any(|x: &DiskSample| x.mount.eq_ignore_ascii_case(&m)) && d.total_space() > 0 {
                let free = d.available_space();
                disks.push(DiskSample { mount: m, used_pct: (1.0 - free as f64 / d.total_space() as f64) * 100.0, free_bytes: free });
            }
        }
    }
    (cpu, used, total, uptime, disks)
}

async fn latency(url: &str) -> (Option<bool>, Option<f64>) {
    if url.is_empty() {
        return (None, None);
    }
    let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(8)).build() else { return (None, None) };
    let t = std::time::Instant::now();
    match client.get(format!("{}/auth/v1/health", url.trim_end_matches('/'))).send().await {
        Ok(r) if r.status().as_u16() < 500 => (Some(true), Some(t.elapsed().as_secs_f64() * 1000.0)),
        _ => (Some(false), None),
    }
}

/// Takes one sample (no incidents, no history): also used by the page before the first tick.
pub async fn collect(app: &AppHandle) -> Snapshot {
    let db = app.state::<Db>();
    // 5.12 (SRV-22): probe the sync server only when signed in to it and not offline.
    let sync_url = crate::cloud::signed_in_url(app).filter(|_| !crate::gateway::offline(&db)).unwrap_or_default();
    let ((sync_up, latency_ms), (docker_installed, engine_up), ts) = tokio::join!(latency(&sync_url), super::docker::engine_up(), super::tailscale::status());
    let mut s = Snapshot { at: now_ms(), sync_url, sync_up, latency_ms, ..Default::default() };
    if docker_installed {
        s.engine = Some(engine_up);
    }
    if ts.installed {
        s.tailscale = Some(ts.connected);
    }
    if engine_up {
        let (ps, st, cp) = tokio::join!(super::docker::containers(), super::docker::stats(), super::docker::compose_projects());
        let omnex: Vec<String> = cp.unwrap_or_default().into_iter().filter(|p| p.omnex).map(|p| p.name).collect();
        s.hosts = !omnex.is_empty();
        // 5.12 (SRV-20): remember it, so Docker auto-start and the watchdog know this is the server PC.
        if s.hosts && db.setting_get(crate::docker_app::HOSTS_SETTING).ok().flatten().as_deref() != Some("1") {
            let _ = db.setting_set(crate::docker_app::HOSTS_SETTING, "1");
        }
        let stats = st.unwrap_or_default();
        s.containers = ps
            .unwrap_or_default()
            .into_iter()
            .map(|c| {
                let x = stats.iter().find(|x| x.name == c.name);
                ContainerSample {
                    omnex: c.project.as_ref().is_some_and(|p| omnex.contains(p)),
                    cpu_pct: x.map(|x| x.cpu_pct).unwrap_or(0.0),
                    mem_bytes: x.map(|x| x.mem_bytes).unwrap_or(0.0),
                    name: c.name,
                    state: c.state,
                    status: c.status,
                    health: c.health,
                }
            })
            .collect();
    } else if docker_installed {
        // Engine stopped: this is still the server PC if its selfhost folder was set or found before.
        s.hosts = db.setting_get(super::backups::DIR_SETTING).ok().flatten().is_some_and(|d| !d.is_empty()) || db.setting_get(crate::docker_app::HOSTS_SETTING).ok().flatten().as_deref() == Some("1");
    }
    let selfhost = if s.hosts { super::backups::selfhost_dir(&db).await } else { None };
    if let Some(d) = &selfhost {
        s.backup_age_h = super::backups::group(&list_backups(d)).first().map(|b| (s.at - b.at) as f64 / 3_600_000.0);
    }
    let sh = selfhost.clone();
    if let Ok((cpu, used, total, up, disks)) = tauri::async_runtime::spawn_blocking(move || host(sh.as_deref())).await {
        s.host_cpu = cpu;
        s.mem_used = used;
        s.mem_total = total;
        s.host_uptime_secs = up;
        s.disks = disks;
    }
    s
}

fn list_backups(dir: &std::path::Path) -> Vec<(String, u64, i64)> {
    let Ok(rd) = std::fs::read_dir(dir.join("backups")) else { return Vec::new() };
    rd.flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !name.starts_with("omnex-db-") {
                return None;
            }
            let m = e.metadata().ok()?;
            let at = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
            Some((name, m.len(), at))
        })
        .collect()
}

fn record(s: &Snapshot) {
    let at = s.at;
    let gauge = |at: i64, ai: &str, account: &str, metric: &str, value: f64| crate::metrics::gauge(at, ai, account, metric, value, "server-tracking");
    gauge(at, "server", "host", "server.cpu", s.host_cpu);
    if s.mem_total > 0 {
        gauge(at, "server", "host", "server.mem", s.mem_used as f64 / s.mem_total as f64 * 100.0);
    }
    for d in &s.disks {
        gauge(at, "server", &d.mount, "server.disk", d.used_pct);
    }
    if let Some(up) = s.sync_up {
        gauge(at, "server", "sync", "server.up", if up { 1.0 } else { 0.0 });
    }
    if let Some(ms) = s.latency_ms {
        gauge(at, "server", "sync", "server.latency", ms);
    }
    if let Some(up) = s.engine {
        gauge(at, "server", "docker", "server.up", if up { 1.0 } else { 0.0 });
    }
    if let Some(up) = s.tailscale {
        gauge(at, "server", "tailscale", "server.up", if up { 1.0 } else { 0.0 });
    }
    if s.engine == Some(true) {
        let (mut cpu, mut mem) = (0.0, 0.0);
        for c in s.containers.iter().filter(|c| c.state == "running") {
            gauge(at, "server", &c.name, "server.cpu", c.cpu_pct);
            gauge(at, "server", &c.name, "server.mem", c.mem_bytes / 1_048_576.0);
            cpu += c.cpu_pct;
            mem += c.mem_bytes / 1_048_576.0;
        }
        gauge(at, "server", "containers", "server.cpu", cpu);
        gauge(at, "server", "containers", "server.mem", mem);
    }
}

fn save(db: &Db, t: &Tracker) {
    if let Ok(j) = serde_json::to_string(t) {
        let _ = db.setting_set(SAVED, &j);
    }
}

async fn tick(app: &AppHandle) {
    let s = collect(app).await;
    record(&s);
    let found = problems(&s);
    let (opened, resolved) = {
        let mut t = TRACKER.lock().unwrap_or_else(|e| e.into_inner());
        let r = t.step(s.at, &found);
        if !r.0.is_empty() || !r.1.is_empty() {
            save(&app.state::<Db>(), &t);
        }
        r
    };
    for i in &opened {
        crate::notify::push("server", &format!("Server: {}", i.title), &i.detail, None, None);
    }
    for i in &resolved {
        let mins = ((i.resolved_at.unwrap_or(s.at) - i.started_at) / 60_000).max(1);
        crate::notify::push_with("server", &format!("Server: fixed: {}", i.title), &format!("Back to normal after {mins} min."), None, None, false);
    }
    let _ = app.emit(SAMPLE_EVENT, &s);
    *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(s);
}

pub fn enabled(db: &Db) -> bool {
    db.setting_get(ENABLED).ok().flatten().as_deref() != Some("0")
}

/// Starts the once-a-minute sampler (once per run).
pub fn start(app: AppHandle) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(t) = app.state::<Db>().setting_get(SAVED).ok().flatten().and_then(|j| serde_json::from_str::<Tracker>(&j).ok()) {
        *TRACKER.lock().unwrap_or_else(|e| e.into_inner()) = t;
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(20));
        loop {
            if enabled(&app.state::<Db>()) {
                tauri::async_runtime::block_on(tick(&app));
            }
            std::thread::sleep(Duration::from_secs(EVERY_SECS));
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackingInfo {
    pub enabled: bool,
    pub every_secs: u64,
    pub last: Option<Snapshot>,
    pub open: Vec<Incident>,
    pub history: Vec<Incident>,
}

pub fn incidents() -> (Vec<Incident>, Vec<Incident>) {
    let t = TRACKER.lock().unwrap_or_else(|e| e.into_inner());
    (t.open.clone(), t.history.clone())
}

/// The latest sample (taken now if the sampler hasn't run yet) and the incidents.
#[tauri::command]
pub async fn server_tracking(app: AppHandle, fresh: Option<bool>) -> AppResult<TrackingInfo> {
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if last.is_none() || fresh == Some(true) {
        let s = collect(&app).await;
        *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(s.clone());
        last = Some(s);
    }
    let (open, history) = incidents();
    Ok(TrackingInfo { enabled: enabled(&app.state::<Db>()), every_secs: EVERY_SECS, last, open, history })
}

#[tauri::command]
pub fn server_tracking_set(db: State<'_, Db>, enabled: bool) -> AppResult<()> {
    db.setting_set(ENABLED, if enabled { "1" } else { "0" })
}

/// Clears the list of past (resolved) incidents.
#[tauri::command]
pub fn server_incidents_clear(db: State<'_, Db>) -> AppResult<()> {
    let mut t = TRACKER.lock().unwrap_or_else(|e| e.into_inner());
    t.history.clear();
    save(&db, &t);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap() -> Snapshot {
        Snapshot {
            at: 1_000,
            hosts: true,
            sync_url: "https://server-pc.tail0000.ts.net".into(),
            sync_up: Some(true),
            engine: Some(true),
            tailscale: Some(true),
            containers: vec![
                ContainerSample { name: "supabase-db".into(), state: "running".into(), status: "Up 2 hours (healthy)".into(), health: Some("healthy".into()), omnex: true, ..Default::default() },
                ContainerSample { name: "other".into(), state: "exited".into(), status: "Exited (1)".into(), omnex: false, ..Default::default() },
            ],
            disks: vec![DiskSample { mount: "C:\\".into(), used_pct: 50.0, free_bytes: 100_000_000_000 }],
            backup_age_h: Some(10.0),
            ..Default::default()
        }
    }

    #[test]
    fn a_healthy_server_has_no_problems() {
        assert!(problems(&snap()).is_empty(), "containers outside the server's project don't count");
    }

    #[test]
    fn finds_each_kind_of_problem() {
        let mut s = snap();
        s.sync_up = Some(false);
        s.tailscale = Some(false);
        s.containers[0].health = Some("unhealthy".into());
        s.disks[0].used_pct = 95.0;
        s.backup_age_h = Some(73.0);
        let keys: Vec<String> = problems(&s).into_iter().map(|p| p.0).collect();
        assert_eq!(keys, vec!["sync", "container:supabase-db", "tailscale", "disk:C:\\", "backup"]);

        let mut stopped = snap();
        stopped.engine = Some(false);
        let keys: Vec<String> = problems(&stopped).into_iter().map(|p| p.0).collect();
        assert_eq!(keys, vec!["engine"], "with the engine stopped, container states aren't trusted");

        let mut laptop = snap();
        laptop.hosts = false;
        laptop.tailscale = Some(false);
        laptop.backup_age_h = Some(500.0);
        assert!(problems(&laptop).is_empty(), "another computer doesn't alert for the server PC's Tailscale or backups");
    }

    #[test]
    fn incidents_open_after_two_samples_and_close_when_clear() {
        let mut t = Tracker::default();
        let p = vec![("sync".to_string(), "Sync server not reachable".to_string(), "x".to_string())];
        let (o, r) = t.step(1_000, &p);
        assert!(o.is_empty() && r.is_empty(), "one bad sample is a blip");
        let (o, _) = t.step(61_000, &p);
        assert_eq!(o.len(), 1);
        assert_eq!(o[0].started_at, 1_000, "starts when it was first seen");
        let (o, _) = t.step(121_000, &p);
        assert!(o.is_empty(), "no repeat alert while it stays open");
        assert_eq!(t.open.len(), 1);
        let (_, r) = t.step(181_000, &[]);
        assert!(r.is_empty(), "one clean sample doesn't close it");
        t.step(241_000, &[]);
        let (_, r) = t.step(301_000, &[]);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].resolved_at, Some(301_000));
        assert!(t.open.is_empty());
        assert_eq!(t.history.len(), 1);
        // Back within 15 minutes: the same incident reopens with no new alert.
        t.step(361_000, &p);
        let (o, _) = t.step(421_000, &p);
        assert!(o.is_empty() && t.open.len() == 1 && t.history.is_empty());
        assert_eq!(t.open[0].started_at, 1_000);

        // A blip, then fine, then a blip: never opens.
        let mut t = Tracker::default();
        t.step(1, &p);
        t.step(2, &[]);
        let (o, _) = t.step(3, &p);
        assert!(o.is_empty());

        // Flapping every other sample: one alert, and it stays open (no "fixed" every few minutes).
        let mut t = Tracker::default();
        let mut alerts = (0, 0);
        for i in 0..20 {
            let (o, r) = t.step(i * 60_000, if i % 2 == 0 || i < 2 { &p[..] } else { &[] });
            alerts.0 += o.len();
            alerts.1 += r.len();
        }
        assert_eq!(alerts, (1, 0));
    }

    #[test]
    fn tracker_round_trips_through_settings() {
        let mut t = Tracker::default();
        let p = vec![("engine".to_string(), "Docker engine stopped".to_string(), "x".to_string())];
        t.step(1, &p);
        t.step(2, &p);
        let j = serde_json::to_string(&t).unwrap();
        let back: Tracker = serde_json::from_str(&j).unwrap();
        assert_eq!(back.open, t.open);
    }
}
