//! 5.11: Docker inside Omnex. Everything reads from the docker command line (`--format '{{json .}}'`,
//! one JSON object per line) and every action is the command the owner would type, built by small
//! pure functions the tests check. Docker Desktop's engine starts and stops with `docker desktop
//! start/stop`, so its window never has to open; Docker Hub sign-in uses `docker login`.
//! Container environment values are never read back (they hold the server's keys).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use tauri::{ipc::Channel, AppHandle, State};

use super::cmd::{self, Out};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

const QUICK: Duration = Duration::from_secs(10);
const SLOW: Duration = Duration::from_secs(30);
const LONG: Duration = Duration::from_secs(30 * 60);

/// Accepted in Server → Docker before Omnex installs Docker Desktop (time in ms; this computer only).
pub const LICENSE_SETTING: &str = "device.dockerLicenseAcceptedAt";
pub const LICENSE_URL: &str = "https://www.docker.com/legal/docker-subscription-service-agreement/";

// ---------------------------------------------------------------- finding docker

pub fn bin() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["docker.exe"] } else { &["docker"] };
    let extra = [
        std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("Docker").join("Docker").join("resources").join("bin")),
        Some(PathBuf::from("/usr/local/bin")),
        Some(PathBuf::from("/opt/homebrew/bin")),
        Some(PathBuf::from("/Applications/Docker.app/Contents/Resources/bin")),
    ];
    crate::installs::find(names, &extra)
}

fn need_bin() -> AppResult<PathBuf> {
    bin().ok_or_else(|| AppError::Invalid("Docker isn't installed on this computer. Install it in Server → Docker.".into()))
}

async fn docker(args: &[String], t: Duration) -> AppResult<Out> {
    cmd::run(&need_bin()?, args, t).await
}

fn a(list: &[&str]) -> Vec<String> {
    cmd::args(list)
}

// ---------------------------------------------------------------- parsers (pure, tested)

fn json_lines(text: &str) -> impl Iterator<Item = Value> + '_ {
    text.lines().filter_map(|l| serde_json::from_str::<Value>(l.trim()).ok()).filter(Value::is_object)
}

fn s(v: &Value, k: &str) -> String {
    match &v[k] {
        Value::String(x) => x.trim().to_string(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Container {
    pub id: String,
    pub name: String,
    pub image: String,
    /// running, exited, restarting, paused, created, dead
    pub state: String,
    /// "Up 3 minutes (healthy)"
    pub status: String,
    /// healthy, unhealthy, starting, or None when the image has no health check.
    pub health: Option<String>,
    pub ports: Vec<String>,
    /// Compose project and service, from the container's labels.
    pub project: Option<String>,
    pub service: Option<String>,
    pub created: String,
    pub running_for: String,
}

/// Health from docker's HealthStatus field (newer docker) or the "(healthy)" note in Status.
pub fn health_of(status: &str, explicit: &str) -> Option<String> {
    let e = explicit.trim().to_ascii_lowercase();
    if !e.is_empty() && e != "none" && e != "<none>" {
        return Some(e);
    }
    let st = status.to_ascii_lowercase();
    if st.contains("(unhealthy)") {
        Some("unhealthy".into())
    } else if st.contains("(healthy)") {
        Some("healthy".into())
    } else if st.contains("health: starting") {
        Some("starting".into())
    } else {
        None
    }
}

/// One label's value. Labels come as "k=v,k=v" and some values contain commas (the compose file
/// list), so this finds the key at a label boundary and reads up to the next comma.
pub fn label(labels: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=");
    let mut from = 0;
    while let Some(i) = labels[from..].find(&needle) {
        let at = from + i;
        if at == 0 || labels.as_bytes()[at - 1] == b',' {
            let v = labels[at + needle.len()..].split(',').next().unwrap_or("");
            return (!v.is_empty()).then(|| v.to_string());
        }
        from = at + needle.len();
    }
    None
}

/// "0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp, 3000/tcp" → ["8000→8000/tcp", "3000/tcp"].
pub fn simplify_ports(p: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for part in p.split(',').map(str::trim).filter(|x| !x.is_empty()) {
        let short = match part.split_once("->") {
            Some((host, inner)) => {
                let (addr, port) = host.rsplit_once(':').unwrap_or(("", host));
                if addr.is_empty() || addr == "0.0.0.0" || addr == "[::]" || addr == "::" { format!("{port}→{inner}") } else { format!("{addr}:{port}→{inner}") }
            }
            None => part.to_string(),
        };
        if !out.contains(&short) {
            out.push(short);
        }
    }
    out
}

/// `docker ps -a --format '{{json .}}'`
pub fn parse_ps(text: &str) -> Vec<Container> {
    let mut list: Vec<Container> = json_lines(text)
        .map(|v| {
            let labels = s(&v, "Labels");
            let status = s(&v, "Status");
            Container {
                id: s(&v, "ID"),
                name: s(&v, "Names").split(',').next().unwrap_or("").to_string(),
                image: s(&v, "Image"),
                state: s(&v, "State").to_ascii_lowercase(),
                health: health_of(&status, &s(&v, "HealthStatus")),
                status,
                ports: simplify_ports(&s(&v, "Ports")),
                project: label(&labels, "com.docker.compose.project"),
                service: label(&labels, "com.docker.compose.service"),
                created: s(&v, "CreatedAt"),
                running_for: s(&v, "RunningFor"),
            }
        })
        .filter(|c| !c.id.is_empty())
        .collect();
    list.sort_by(|x, y| x.project.cmp(&y.project).then(x.name.cmp(&y.name)));
    list
}

/// "0.49%" → 0.49 ("--" or junk → 0).
pub fn parse_pct(t: &str) -> f64 {
    t.trim().trim_end_matches('%').trim().parse().unwrap_or(0.0)
}

/// "36.72MiB" → bytes. Docker uses binary units for memory and decimal ones for network and disk.
pub fn parse_size(t: &str) -> f64 {
    let t = t.trim();
    let split = t.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(t.len());
    let (num, unit) = t.split_at(split);
    let n: f64 = num.parse().unwrap_or(0.0);
    let m = match unit.trim() {
        "" | "B" => 1.0,
        "kB" | "KB" | "k" => 1e3,
        "MB" | "M" => 1e6,
        "GB" | "G" => 1e9,
        "TB" => 1e12,
        "KiB" => 1024.0,
        "MiB" => 1024.0 * 1024.0,
        "GiB" => 1024.0 * 1024.0 * 1024.0,
        "TiB" => 1024.0f64.powi(4),
        _ => 0.0,
    };
    n * m
}

/// "36.72MiB / 15.56GiB" → (bytes, bytes).
pub fn parse_pair(t: &str) -> (f64, f64) {
    let (x, y) = t.split_once('/').unwrap_or((t, ""));
    (parse_size(x), parse_size(y))
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
    pub id: String,
    pub name: String,
    pub cpu_pct: f64,
    pub mem_bytes: f64,
    pub mem_limit: f64,
    pub mem_pct: f64,
    pub net_rx: f64,
    pub net_tx: f64,
    pub block_read: f64,
    pub block_write: f64,
    pub pids: u32,
}

/// `docker stats --no-stream --format '{{json .}}'`
pub fn parse_stats(text: &str) -> Vec<Stat> {
    json_lines(text)
        .map(|v| {
            let (mem_bytes, mem_limit) = parse_pair(&s(&v, "MemUsage"));
            let (net_rx, net_tx) = parse_pair(&s(&v, "NetIO"));
            let (block_read, block_write) = parse_pair(&s(&v, "BlockIO"));
            Stat {
                id: s(&v, "ID"),
                name: s(&v, "Name"),
                cpu_pct: parse_pct(&s(&v, "CPUPerc")),
                mem_bytes,
                mem_limit,
                mem_pct: parse_pct(&s(&v, "MemPerc")),
                net_rx,
                net_tx,
                block_read,
                block_write,
                pids: s(&v, "PIDs").parse().unwrap_or(0),
            }
        })
        .filter(|x| !x.name.is_empty())
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    pub id: String,
    pub repository: String,
    pub tag: String,
    pub size: String,
    pub size_bytes: f64,
    pub created: String,
    pub containers: u32,
    /// What `docker pull` / `docker rmi` take: repo:tag, or the id when untagged.
    pub reference: String,
}

pub fn image_reference(repository: &str, tag: &str, id: &str) -> String {
    if repository.is_empty() || repository == "<none>" {
        id.to_string()
    } else if tag.is_empty() || tag == "<none>" {
        repository.to_string()
    } else {
        format!("{repository}:{tag}")
    }
}

/// `docker images --format '{{json .}}'`
pub fn parse_images(text: &str) -> Vec<Image> {
    let mut list: Vec<Image> = json_lines(text)
        .map(|v| {
            let size = s(&v, "Size");
            let reference = image_reference(&s(&v, "Repository"), &s(&v, "Tag"), &s(&v, "ID"));
            Image {
                reference,
                id: s(&v, "ID"),
                repository: s(&v, "Repository"),
                tag: s(&v, "Tag"),
                size_bytes: parse_size(&size),
                size,
                created: s(&v, "CreatedSince"),
                containers: s(&v, "Containers").parse().unwrap_or(0),
            }
        })
        .filter(|i| !i.id.is_empty())
        .collect();
    list.sort_by(|x, y| x.repository.cmp(&y.repository).then(x.tag.cmp(&y.tag)));
    list
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub name: String,
    pub driver: String,
    pub project: Option<String>,
}

/// `docker volume ls --format '{{json .}}'`
pub fn parse_volumes(text: &str) -> Vec<Volume> {
    json_lines(text)
        .map(|v| Volume { name: s(&v, "Name"), driver: s(&v, "Driver"), project: label(&s(&v, "Labels"), "com.docker.compose.project") })
        .filter(|v| !v.name.is_empty())
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ComposeProject {
    pub name: String,
    pub status: String,
    pub running: u32,
    pub total: u32,
    pub config_files: Vec<String>,
    /// The Omnex sync server (Supabase plus the Omnex overlay).
    pub omnex: bool,
}

/// "exited(2), running(3)" → (running 3, total 5).
pub fn count_status(st: &str) -> (u32, u32) {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"([a-z]+)\((\d+)\)").expect("status regex"));
    let mut running = 0;
    let mut total = 0;
    for c in RE.captures_iter(st) {
        let n: u32 = c[2].parse().unwrap_or(0);
        total += n;
        if &c[1] == "running" {
            running += n;
        }
    }
    (running, total)
}

/// `docker compose ls -a --format json` (one JSON array).
pub fn parse_compose_ls(text: &str) -> Vec<ComposeProject> {
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(text.trim()) else { return Vec::new() };
    items
        .iter()
        .map(|v| {
            let status = s(v, "Status");
            let (running, total) = count_status(&status);
            let config_files: Vec<String> = s(v, "ConfigFiles").split(',').map(str::trim).filter(|f| !f.is_empty()).map(String::from).collect();
            let name = s(v, "Name");
            let omnex = config_files.iter().any(|f| f.replace('\\', "/").ends_with("/docker-compose.omnex.yml"));
            ComposeProject { name, status, running, total, config_files, omnex }
        })
        .filter(|p| !p.name.is_empty())
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Inspect {
    pub id: String,
    pub name: String,
    pub image: String,
    pub created: String,
    pub started_at: String,
    pub finished_at: String,
    pub state: String,
    pub exit_code: i64,
    pub restart_count: i64,
    pub restart_policy: String,
    pub health: Option<String>,
    /// The last few health-check results (newest last).
    pub health_log: Vec<String>,
    pub mounts: Vec<String>,
    pub ports: Vec<String>,
    pub networks: Vec<String>,
    /// How many environment variables are set. Their values are never read back.
    pub env_count: usize,
}

/// `docker inspect <id>` (a JSON array with one object).
pub fn parse_inspect(text: &str) -> Option<Inspect> {
    let v: Value = serde_json::from_str(text.trim()).ok()?;
    let v = if v.is_array() { v.get(0)?.clone() } else { v };
    let st = &v["State"];
    let health = st["Health"]["Status"].as_str().map(String::from);
    let health_log = st["Health"]["Log"]
        .as_array()
        .map(|l| l.iter().rev().take(3).rev().map(|e| format!("exit {} · {}", e["ExitCode"], e["Output"].as_str().unwrap_or("").trim().chars().take(160).collect::<String>())).collect())
        .unwrap_or_default();
    let mounts = v["Mounts"]
        .as_array()
        .map(|m| m.iter().map(|x| format!("{} → {}", x["Name"].as_str().filter(|n| !n.is_empty()).or(x["Source"].as_str()).unwrap_or("?"), x["Destination"].as_str().unwrap_or("?"))).collect())
        .unwrap_or_default();
    let mut ports: Vec<String> = v["NetworkSettings"]["Ports"]
        .as_object()
        .map(|o| {
            o.iter()
                .map(|(inner, binds)| match binds.as_array().and_then(|b| b.first()) {
                    Some(b) => format!("{}→{inner}", b["HostPort"].as_str().unwrap_or("?")),
                    None => inner.clone(),
                })
                .collect()
        })
        .unwrap_or_default();
    ports.sort();
    let networks = v["NetworkSettings"]["Networks"].as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default();
    Some(Inspect {
        id: v["Id"].as_str().unwrap_or("").chars().take(12).collect(),
        name: v["Name"].as_str().unwrap_or("").trim_start_matches('/').to_string(),
        image: v["Config"]["Image"].as_str().unwrap_or("").to_string(),
        created: v["Created"].as_str().unwrap_or("").to_string(),
        started_at: st["StartedAt"].as_str().unwrap_or("").to_string(),
        finished_at: st["FinishedAt"].as_str().unwrap_or("").to_string(),
        state: st["Status"].as_str().unwrap_or("").to_string(),
        exit_code: st["ExitCode"].as_i64().unwrap_or(0),
        restart_count: v["RestartCount"].as_i64().unwrap_or(0),
        restart_policy: v["HostConfig"]["RestartPolicy"]["Name"].as_str().unwrap_or("").to_string(),
        health,
        health_log,
        mounts,
        ports,
        networks,
        env_count: v["Config"]["Env"].as_array().map(Vec::len).unwrap_or(0),
    })
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct DiskUse {
    pub kind: String,
    pub count: String,
    pub active: String,
    pub size: String,
    pub reclaimable: String,
}

/// `docker system df --format '{{json .}}'`
pub fn parse_df(text: &str) -> Vec<DiskUse> {
    json_lines(text)
        .map(|v| DiskUse { kind: s(&v, "Type"), count: s(&v, "TotalCount"), active: s(&v, "Active"), size: s(&v, "Size"), reclaimable: s(&v, "Reclaimable") })
        .filter(|d| !d.kind.is_empty())
        .collect()
}

/// `docker version --format '{{json .}}'` → (client, engine, context). The engine part is null
/// (and the command fails) while the engine is stopped; the client part is still printed.
pub fn parse_version(text: &str) -> (Option<String>, Option<String>, Option<String>) {
    let Some(v) = text.lines().find_map(|l| serde_json::from_str::<Value>(l.trim()).ok()) else { return (None, None, None) };
    let client = v["Client"]["Version"].as_str().map(String::from);
    let server = v["Server"]["Version"].as_str().map(String::from);
    let ctx = v["Client"]["Context"].as_str().map(String::from);
    (client, server, ctx)
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HubAuth {
    pub signed_in: bool,
    pub username: Option<String>,
    pub plan: Option<String>,
}

/// `docker desktop auth status --format json` (Docker Desktop never prints the token).
pub fn parse_hub_auth(text: &str) -> Option<HubAuth> {
    let v: Value = serde_json::from_str(text.trim()).ok()?;
    let signed_in = v["loggedIn"].as_bool()?;
    let nz = |k: &str| v[k].as_str().map(str::trim).filter(|x| !x.is_empty()).map(String::from);
    Some(HubAuth { signed_in, username: if signed_in { nz("username") } else { None }, plan: if signed_in { nz("plan") } else { None } })
}

/// Docker's web sign-in prints a one-time code and the page to type it on.
pub fn parse_device_login(text: &str) -> Option<super::weblogin::LoginLink> {
    static CODE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)confirmation code is:?\s*([A-Z0-9]{4}-[A-Z0-9]{4})").expect("code regex"));
    static URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"https://[^\s]+").expect("url regex"));
    let code = CODE.captures(text)?.get(1)?.as_str().to_ascii_uppercase();
    let url = URL.find(text)?.as_str().trim_end_matches(['.', ',', ')']).to_string();
    let sep = if url.contains('?') { '&' } else { '?' };
    Some(super::weblogin::LoginLink { url: format!("{url}{sep}user_code={code}"), code: Some(code), done: false })
}

// ---------------------------------------------------------------- command lines (pure, tested)

/// Container ids and names: letters, digits, `_ . -`, never starting with `-` (no option injection).
pub fn valid_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
}

/// Image references also allow `/ : @` (registry/repo:tag@sha256:…).
pub fn valid_image(s: &str) -> bool {
    !s.is_empty() && s.len() <= 255 && s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-:/@".contains(c))
}

pub fn container_args(action: &str, id: &str) -> AppResult<Vec<String>> {
    if !valid_name(id) {
        return Err(AppError::Invalid("That isn't a container name.".into()));
    }
    Ok(match action {
        "start" => a(&["start", id]),
        "stop" => a(&["stop", id]),
        "restart" => a(&["restart", id]),
        // Stops it first if it runs. Named volumes (the server's data) are kept.
        "remove" => a(&["rm", "--force", id]),
        _ => return Err(AppError::Invalid("Unknown container action.".into())),
    })
}

pub fn logs_args(id: &str, tail: u32) -> AppResult<Vec<String>> {
    if !valid_name(id) {
        return Err(AppError::Invalid("That isn't a container name.".into()));
    }
    Ok(a(&["logs", "--follow", "--timestamps", "--tail", &tail.clamp(10, 5000).to_string(), id]))
}

pub fn image_args(action: &str, reference: &str) -> AppResult<Vec<String>> {
    if !valid_image(reference) {
        return Err(AppError::Invalid("That isn't an image name.".into()));
    }
    Ok(match action {
        "pull" => a(&["pull", reference]),
        "remove" => a(&["rmi", reference]),
        _ => return Err(AppError::Invalid("Unknown image action.".into())),
    })
}

/// The commands for one compose action on a project Docker already knows (its files come from
/// `docker compose ls`, never from the page). `down` never removes volumes, so data stays.
pub fn compose_args(p: &ComposeProject, action: &str) -> AppResult<Vec<Vec<String>>> {
    if !valid_name(&p.name) {
        return Err(AppError::Invalid("That isn't a compose project.".into()));
    }
    let mut base = a(&["compose", "-p", &p.name]);
    for f in &p.config_files {
        base.push("-f".into());
        base.push(f.clone());
    }
    let with = |extra: &[&str]| {
        let mut v = base.clone();
        v.extend(extra.iter().map(|x| x.to_string()));
        v
    };
    if p.config_files.is_empty() && matches!(action, "up" | "update") {
        return Err(AppError::Invalid("Docker doesn't know this project's files; start it from its folder once.".into()));
    }
    Ok(match action {
        "up" => vec![with(&["up", "-d"])],
        "down" => vec![with(&["down"])],
        "restart" => vec![with(&["restart"])],
        // Update: newer images, then recreate the containers that changed.
        "update" => vec![with(&["pull"]), with(&["up", "-d"])],
        _ => return Err(AppError::Invalid("Unknown compose action.".into())),
    })
}

pub fn engine_args(action: &str) -> AppResult<Vec<String>> {
    Ok(match action {
        "start" => a(&["desktop", "start", "--detach"]),
        "stop" => a(&["desktop", "stop", "--detach"]),
        "restart" => a(&["desktop", "restart", "--detach"]),
        _ => return Err(AppError::Invalid("Unknown engine action.".into())),
    })
}

/// Docker Hub user names: letters, digits, `. _ -` (organizations for access tokens too).
pub fn valid_user(u: &str) -> bool {
    (1..=64).contains(&u.len()) && u.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && u.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

/// The token goes to standard input, never on the command line.
pub fn login_args(user: &str) -> AppResult<Vec<String>> {
    if !valid_user(user) {
        return Err(AppError::Invalid("Enter your Docker Hub user name.".into()));
    }
    Ok(a(&["login", "--username", user, "--password-stdin"]))
}

// ---------------------------------------------------------------- engine (also used at startup)

/// Starts Docker's engine in the background (no Docker Desktop window): `docker desktop start`.
/// Falls back to opening Docker Desktop itself when its command-line plugin is missing (older
/// versions). Blocking; returns true when a start was requested.
pub fn start_engine_blocking() -> AppResult<bool> {
    if let Some(b) = bin() {
        let mut c = std::process::Command::new(&b);
        c.args(engine_args("start")?).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        if c.status().map(|s| s.success()).unwrap_or(false) {
            return Ok(true);
        }
    }
    crate::docker_app::open_desktop_app()
}

// ---------------------------------------------------------------- reads

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DockerInfo {
    pub installed: bool,
    pub cli_path: Option<String>,
    pub desktop_installed: bool,
    /// The engine answers (containers can run).
    pub engine_running: bool,
    pub client_version: Option<String>,
    pub engine_version: Option<String>,
    pub context: Option<String>,
    /// From `docker desktop status`: running, stopped, starting… (None without the plugin).
    pub desktop_status: Option<String>,
    pub auto_start: bool,
    pub license_accepted: bool,
    pub license_url: String,
    pub hub: Option<HubAuth>,
    pub disk: Vec<DiskUse>,
    /// winget (Windows) or Homebrew (Mac) is available for the install button.
    pub can_install: bool,
}

/// Fast check used by the overview and tracking: (installed, engine running).
pub async fn engine_up() -> (bool, bool) {
    let Some(b) = bin() else { return (crate::docker_app::desktop_app().is_some(), false) };
    let up = cmd::run(&b, &a(&["version", "--format", "{{.Server.Version}}"]), QUICK).await.map(|o| o.ok && o.stdout.trim().chars().next().is_some_and(|c| c.is_ascii_digit())).unwrap_or(false);
    (true, up)
}

pub async fn containers() -> AppResult<Vec<Container>> {
    let o = docker(&a(&["ps", "-a", "--format", "{{json .}}"]), SLOW).await?.check("Docker couldn't list containers")?;
    Ok(parse_ps(&o.stdout))
}

pub async fn stats() -> AppResult<Vec<Stat>> {
    let o = docker(&a(&["stats", "--no-stream", "--format", "{{json .}}"]), SLOW).await?.check("Docker couldn't read container stats")?;
    Ok(parse_stats(&o.stdout))
}

pub async fn compose_projects() -> AppResult<Vec<ComposeProject>> {
    let o = docker(&a(&["compose", "ls", "-a", "--format", "json"]), SLOW).await?.check("Docker couldn't list compose projects")?;
    Ok(parse_compose_ls(&o.stdout))
}

#[tauri::command]
pub async fn docker_info(db: State<'_, Db>) -> AppResult<DockerInfo> {
    let auto_start = crate::docker_app::enabled(&db);
    let license_accepted = db.setting_get(LICENSE_SETTING).ok().flatten().is_some_and(|v| !v.is_empty());
    let mut info = DockerInfo {
        desktop_installed: crate::docker_app::desktop_app().is_some(),
        auto_start,
        license_accepted,
        license_url: LICENSE_URL.into(),
        can_install: super::install::installer_available(),
        ..Default::default()
    };
    let Some(b) = bin() else {
        info.installed = info.desktop_installed;
        return Ok(info);
    };
    info.installed = true;
    info.cli_path = Some(b.display().to_string());
    let (va, da, ha) = (a(&["version", "--format", "{{json .}}"]), a(&["desktop", "status", "--format", "json"]), a(&["desktop", "auth", "status", "--format", "json"]));
    let (ver, desk, hub) = tokio::join!(cmd::run(&b, &va, QUICK), cmd::run(&b, &da, QUICK), cmd::run(&b, &ha, QUICK));
    if let Ok(o) = ver {
        let (c, s, ctx) = parse_version(&o.stdout);
        info.client_version = c;
        info.engine_running = s.is_some();
        info.engine_version = s;
        info.context = ctx;
    }
    if let Ok(o) = desk
        && o.ok
    {
        info.desktop_status = serde_json::from_str::<Value>(o.stdout.trim()).ok().and_then(|v| v["Status"].as_str().map(|x| x.to_ascii_lowercase()));
    }
    if let Ok(o) = hub
        && o.ok
    {
        info.hub = parse_hub_auth(&o.stdout);
    }
    if info.engine_running
        && let Ok(o) = cmd::run(&b, &a(&["system", "df", "--format", "{{json .}}"]), SLOW).await
    {
        info.disk = parse_df(&o.stdout);
    }
    Ok(info)
}

#[tauri::command]
pub async fn docker_containers() -> AppResult<Vec<Container>> {
    containers().await
}

#[tauri::command]
pub async fn docker_stats() -> AppResult<Vec<Stat>> {
    stats().await
}

#[tauri::command]
pub async fn docker_inspect(id: String) -> AppResult<Inspect> {
    if !valid_name(&id) {
        return Err(AppError::Invalid("That isn't a container name.".into()));
    }
    let o = docker(&a(&["inspect", &id]), QUICK).await?.check("Docker couldn't read that container")?;
    parse_inspect(&o.stdout).ok_or_else(|| AppError::Invalid("Docker sent an unreadable answer.".into()))
}

#[tauri::command]
pub async fn docker_images() -> AppResult<Vec<Image>> {
    let o = docker(&a(&["images", "--format", "{{json .}}"]), SLOW).await?.check("Docker couldn't list images")?;
    Ok(parse_images(&o.stdout))
}

#[tauri::command]
pub async fn docker_volumes() -> AppResult<Vec<Volume>> {
    let o = docker(&a(&["volume", "ls", "--format", "{{json .}}"]), SLOW).await?.check("Docker couldn't list volumes")?;
    Ok(parse_volumes(&o.stdout))
}

#[tauri::command]
pub async fn docker_compose_list() -> AppResult<Vec<ComposeProject>> {
    compose_projects().await
}

// ---------------------------------------------------------------- actions

fn audit(db: &Db, what: &str) {
    let _ = db.audit("server.docker", what);
}

#[tauri::command]
pub async fn docker_container_action(app: AppHandle, db: State<'_, Db>, id: String, action: String) -> AppResult<()> {
    let args = container_args(&action, &id)?;
    docker(&args, SLOW).await?.check(&format!("Docker couldn't {action} {id}"))?;
    audit(&db, &format!("{action} {id}"));
    super::changed(&app);
    Ok(())
}

/// Runs a sequence of docker commands, streaming each output line to the page.
async fn run_streamed(steps: Vec<Vec<String>>, on_line: &Channel<String>) -> AppResult<()> {
    let b = need_bin()?;
    for args in steps {
        let _ = on_line.send(format!("$ docker {}", args.join(" ")));
        let c = cmd::command(&b, &args);
        let (ok, tail) = cmd::stream(c, LONG, |l| {
            let _ = on_line.send(l.to_string());
        })
        .await?;
        if !ok {
            return Err(AppError::Invalid(tail.last().cloned().unwrap_or_else(|| "Docker reported an error.".into())));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn docker_image_action(app: AppHandle, db: State<'_, Db>, reference: String, action: String, on_line: Channel<String>) -> AppResult<()> {
    let args = image_args(&action, &reference)?;
    run_streamed(vec![args], &on_line).await?;
    audit(&db, &format!("image {action} {reference}"));
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn docker_compose_action(app: AppHandle, db: State<'_, Db>, name: String, action: String, on_line: Channel<String>) -> AppResult<()> {
    let p = compose_projects().await?.into_iter().find(|p| p.name == name).ok_or_else(|| AppError::Invalid(format!("Docker doesn't know a compose project called {name}.")))?;
    let steps = compose_args(&p, &action)?;
    run_streamed(steps, &on_line).await?;
    audit(&db, &format!("compose {action} {name}"));
    super::changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn docker_engine(app: AppHandle, db: State<'_, Db>, action: String) -> AppResult<()> {
    let args = engine_args(&action)?;
    if action == "start" {
        tauri::async_runtime::spawn_blocking(start_engine_blocking).await.map_err(|e| AppError::Invalid(e.to_string()))??;
    } else {
        docker(&args, Duration::from_secs(90)).await?.check(&format!("Docker couldn't {action}"))?;
    }
    audit(&db, &format!("engine {action}"));
    super::changed(&app);
    Ok(())
}

static LOGS: LazyLock<Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Follows a container's log: lines go to `on_line` until `docker_logs_stop` or the page closes.
#[tauri::command]
pub async fn docker_logs(id: String, tail: Option<u32>, on_line: Channel<String>) -> AppResult<()> {
    let args = logs_args(&id, tail.unwrap_or(300))?;
    let b = need_bin()?;
    let (stop_tx, mut stop_rx) = tokio::sync::oneshot::channel::<()>();
    if let Some(old) = LOGS.lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), stop_tx) {
        let _ = old.send(());
    }
    let c = cmd::command(&b, &args);
    tauri::async_runtime::spawn(async move {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        let follow = cmd::stream(c, Duration::from_secs(24 * 3600), move |l| {
            let _ = tx.send(l.to_string());
        });
        tokio::pin!(follow);
        loop {
            tokio::select! {
                line = rx.recv() => match line {
                    Some(l) => if on_line.send(l).is_err() { break },
                    None => break,
                },
                _ = &mut follow => {
                    while let Ok(l) = rx.try_recv() { let _ = on_line.send(l); }
                    break;
                }
                _ = &mut stop_rx => break,
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn docker_logs_stop(id: String) {
    if let Some(tx) = LOGS.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
        let _ = tx.send(());
    }
}

/// Docker Hub sign-in with a user name and a personal access token (Docker Hub → Account settings
/// → Personal access tokens). The token is passed on standard input and is not stored by Omnex.
#[tauri::command]
pub async fn docker_hub_login(app: AppHandle, db: State<'_, Db>, username: String, token: String) -> AppResult<()> {
    let token = token.trim().to_string();
    if token.is_empty() || token.contains(['\n', '\r']) {
        return Err(AppError::Invalid("Paste your Docker Hub access token.".into()));
    }
    let args = login_args(username.trim())?;
    cmd::run_stdin(&need_bin()?, &args, &token, SLOW).await?.check("Docker Hub didn't accept that")?;
    audit(&db, &format!("hub sign-in {}", username.trim()));
    super::changed(&app);
    Ok(())
}

/// Docker Hub's web sign-in (a one-time code) in an Omnex window.
#[tauri::command]
pub async fn docker_hub_login_web(app: AppHandle) -> AppResult<super::weblogin::LoginLink> {
    let c = cmd::command(&need_bin()?, &a(&["login"]));
    super::weblogin::run_cli_login(&app, super::weblogin::DOCKER, "Docker Hub sign-in", c, parse_device_login).await
}

#[tauri::command]
pub async fn docker_hub_logout(app: AppHandle, db: State<'_, Db>) -> AppResult<()> {
    docker(&a(&["logout"]), SLOW).await?.check("Docker couldn't sign out")?;
    audit(&db, "hub sign-out");
    super::changed(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Recorded from docker 29 (`docker ps -a --format '{{json .}}'`), shortened; one line uses the
    // older format without HealthStatus.
    const PS: &str = r#"{"Command":"\"/bin/sh /docker-ent…\"","CreatedAt":"2026-11-27 23:53:52 -0800 PST","HealthStatus":"healthy","ID":"25e04faf0104","Image":"envoyproxy/envoy:v1.39.6","Labels":"com.docker.compose.config-hash=410648,com.docker.compose.project.config_files=N:\\srv\\supabase\\docker\\docker-compose.yml,N:\\srv\\docker-compose.omnex.yml,com.docker.compose.project=supabase,com.docker.compose.service=api-gw","Names":"supabase-envoy","Ports":"0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp","RunningFor":"7 days ago","State":"running","Status":"Up 3 minutes (healthy)"}
{"CreatedAt":"2026-11-27 23:53:52 -0800 PST","ID":"2ce1683fc457","Image":"supabase/studio:2026.11.23","Labels":"com.docker.compose.project=supabase,com.docker.compose.service=studio","Names":"supabase-studio","Ports":"3000/tcp","RunningFor":"7 days ago","State":"running","Status":"Up 2 hours (unhealthy)"}
{"CreatedAt":"2026-11-20 09:00:00 -0800 PST","HealthStatus":"","ID":"aa11bb22cc33","Image":"binwiederhier/ntfy","Labels":"","Names":"ntfy","Ports":"127.0.0.1:8090->80/tcp","RunningFor":"2 weeks ago","State":"exited","Status":"Exited (0) 3 days ago"}
not json
"#;

    #[test]
    fn reads_docker_ps() {
        let c = parse_ps(PS);
        assert_eq!(c.len(), 3);
        let ntfy = &c[0];
        assert_eq!((ntfy.name.as_str(), ntfy.state.as_str(), ntfy.health.clone(), ntfy.project.clone()), ("ntfy", "exited", None, None));
        assert_eq!(ntfy.ports, vec!["127.0.0.1:8090→80/tcp"]);
        let envoy = c.iter().find(|x| x.name == "supabase-envoy").unwrap();
        assert_eq!(envoy.health.as_deref(), Some("healthy"));
        assert_eq!(envoy.project.as_deref(), Some("supabase"));
        assert_eq!(envoy.service.as_deref(), Some("api-gw"));
        assert_eq!(envoy.ports, vec!["8000→8000/tcp"]);
        let studio = c.iter().find(|x| x.name == "supabase-studio").unwrap();
        assert_eq!(studio.health.as_deref(), Some("unhealthy"), "health read from the Status text on older docker");
        assert_eq!(studio.ports, vec!["3000/tcp"]);
    }

    #[test]
    fn labels_with_commas_in_values() {
        let l = "com.docker.compose.project.config_files=a.yml,b.yml,com.docker.compose.project=supabase,x.com.docker.compose.service=no,com.docker.compose.service=db";
        assert_eq!(label(l, "com.docker.compose.project").as_deref(), Some("supabase"));
        assert_eq!(label(l, "com.docker.compose.service").as_deref(), Some("db"));
        assert_eq!(label(l, "missing"), None);
        assert_eq!(label("", "com.docker.compose.project"), None);
    }

    #[test]
    fn health_from_either_field() {
        assert_eq!(health_of("Up 1 minute (health: starting)", "").as_deref(), Some("starting"));
        assert_eq!(health_of("Up 1 minute", "unhealthy").as_deref(), Some("unhealthy"));
        assert_eq!(health_of("Up 1 minute", ""), None);
    }

    const STATS: &str = r#"{"BlockIO":"100MB / 69.6kB","CPUPerc":"0.49%","Container":"25e04faf0104204d","ID":"25e04faf0104","MemPerc":"0.23%","MemUsage":"36.72MiB / 15.56GiB","Name":"supabase-envoy","NetIO":"2.56MB / 1.08MB","PIDs":"30"}
{"BlockIO":"0B / 0B","CPUPerc":"--","ID":"aa11bb22cc33","MemPerc":"--","MemUsage":"0B / 0B","Name":"ntfy","NetIO":"0B / 0B","PIDs":"0"}"#;

    #[test]
    fn reads_docker_stats() {
        let s = parse_stats(STATS);
        assert_eq!(s.len(), 2);
        assert!((s[0].cpu_pct - 0.49).abs() < 1e-9);
        assert!((s[0].mem_bytes - 36.72 * 1024.0 * 1024.0).abs() < 1.0);
        assert!((s[0].mem_limit - 15.56 * 1024.0f64.powi(3)).abs() < 10.0);
        assert!((s[0].net_rx - 2.56e6).abs() < 1.0);
        assert!((s[0].block_write - 69.6e3).abs() < 1e-6);
        assert_eq!(s[0].pids, 30);
        assert_eq!((s[1].cpu_pct, s[1].mem_bytes), (0.0, 0.0), "stopped containers show --");
    }

    #[test]
    fn sizes_in_both_unit_systems() {
        assert_eq!(parse_size("0B"), 0.0);
        assert_eq!(parse_size("1.5kB"), 1500.0);
        assert_eq!(parse_size("2KiB"), 2048.0);
        assert_eq!(parse_size("1.76GB"), 1.76e9);
        assert_eq!(parse_size("junk"), 0.0);
        assert_eq!(parse_pct(" 12.5% "), 12.5);
    }

    #[test]
    fn reads_images_volumes_compose_and_df() {
        let imgs = parse_images(
            r#"{"Containers":"1","CreatedSince":"8 days ago","ID":"f3b520dbbb6c","Repository":"supabase/supavisor","Size":"1.76GB","Tag":"2.10.2"}
{"Containers":"N/A","CreatedSince":"7 days ago","ID":"874299b207a9","Repository":"<none>","Size":"125MB","Tag":"<none>"}"#,
        );
        assert_eq!(imgs.len(), 2);
        assert_eq!(imgs[0].reference, "874299b207a9", "untagged images are referenced by id");
        assert_eq!(imgs[1].reference, "supabase/supavisor:2.10.2");
        assert_eq!((imgs[1].containers, imgs[1].size_bytes), (1, 1.76e9));

        let vols = parse_volumes(r#"{"Driver":"local","Labels":"com.docker.compose.project=supabase,com.docker.compose.volume=db-config","Name":"supabase_db-config"}"#);
        assert_eq!(vols, vec![Volume { name: "supabase_db-config".into(), driver: "local".into(), project: Some("supabase".into()) }]);

        let cp = parse_compose_ls(r#"[{"Name":"supabase","Status":"running(11)","ConfigFiles":"N:\\srv\\supabase\\docker\\docker-compose.yml,N:\\srv\\docker-compose.omnex.yml"},{"Name":"other","Status":"exited(2), running(1)","ConfigFiles":"/x/compose.yml"}]"#);
        assert_eq!(cp.len(), 2);
        assert_eq!((cp[0].running, cp[0].total, cp[0].omnex, cp[0].config_files.len()), (11, 11, true, 2));
        assert_eq!((cp[1].running, cp[1].total, cp[1].omnex), (1, 3, false));
        assert!(parse_compose_ls("not json").is_empty());

        let df = parse_df(r#"{"Active":"11","Reclaimable":"112.4MB (1%)","Size":"9.116GB","TotalCount":"12","Type":"Images"}"#);
        assert_eq!(df[0].kind, "Images");
        assert_eq!(df[0].reclaimable, "112.4MB (1%)");
    }

    #[test]
    fn reads_inspect_without_environment_values() {
        let j = r#"[{"Id":"25e04faf0104abcdef","Name":"/supabase-db","Created":"2026-11-27T07:53:52Z","RestartCount":2,
          "State":{"Status":"running","ExitCode":0,"StartedAt":"2026-12-05T01:00:00Z","FinishedAt":"0001-01-01T00:00:00Z",
            "Health":{"Status":"healthy","Log":[{"ExitCode":0,"Output":"ok 1"},{"ExitCode":0,"Output":"ok 2"},{"ExitCode":0,"Output":"ok 3"},{"ExitCode":1,"Output":"fail 4\n"}]}},
          "HostConfig":{"RestartPolicy":{"Name":"unless-stopped"}},
          "Config":{"Image":"supabase/postgres:15","Env":["POSTGRES_PASSWORD=secret","PGPORT=5432"]},
          "Mounts":[{"Name":"supabase_db-config","Source":"/var/lib/docker/volumes/x","Destination":"/etc/postgresql-custom"},{"Name":"","Source":"N:\\srv\\volumes\\db\\data","Destination":"/var/lib/postgresql/data"}],
          "NetworkSettings":{"Ports":{"5432/tcp":null,"8000/tcp":[{"HostIp":"0.0.0.0","HostPort":"8000"}]},"Networks":{"supabase_default":{}}}}]"#;
        let i = parse_inspect(j).unwrap();
        assert_eq!((i.id.as_str(), i.name.as_str(), i.restart_count, i.restart_policy.as_str()), ("25e04faf0104", "supabase-db", 2, "unless-stopped"));
        assert_eq!(i.health.as_deref(), Some("healthy"));
        assert_eq!(i.health_log.len(), 3);
        assert_eq!(i.health_log[2], "exit 1 · fail 4");
        assert_eq!(i.mounts[0], "supabase_db-config → /etc/postgresql-custom");
        assert_eq!(i.ports, vec!["5432/tcp", "8000→8000/tcp"]);
        assert_eq!(i.env_count, 2);
        assert!(!format!("{i:?}").contains("secret"), "environment values are never kept");
        assert!(parse_inspect("[]").is_none());
    }

    #[test]
    fn reads_version_with_engine_stopped() {
        let up = r#"{"Client":{"Version":"29.10.1","Context":"desktop-linux"},"Server":{"Version":"29.10.1"}}"#;
        assert_eq!(parse_version(up), (Some("29.10.1".into()), Some("29.10.1".into()), Some("desktop-linux".into())));
        let down = "{\"Client\":{\"Version\":\"29.10.1\",\"Context\":\"desktop-linux\"},\"Server\":null}\n";
        assert_eq!(parse_version(down).1, None);
        assert_eq!(parse_version(""), (None, None, None));
    }

    #[test]
    fn reads_docker_hub_status() {
        let s = parse_hub_auth(r#"{"loggedIn":true,"username":"omnexdev","email":"x@example.com","plan":"personal","organizations":[],"mustLogIn":false,"isBusinessEnforced":false}"#).unwrap();
        assert_eq!(s, HubAuth { signed_in: true, username: Some("omnexdev".into()), plan: Some("personal".into()) });
        let out = parse_hub_auth(r#"{"loggedIn":false,"username":"","email":"","plan":""}"#).unwrap();
        assert!(!out.signed_in && out.username.is_none());
        assert!(parse_hub_auth("pretty text").is_none());
    }

    #[test]
    fn reads_the_web_sign_in_code() {
        let text = "\n\x1b[1mUSING WEB-BASED LOGIN\x1b[0m\nTo sign in with credentials on the command line, use 'docker login -u <username>'\n\nYour one-time device confirmation code is: \x1b[1mHQWZ-KTPF\x1b[0m\n\x1b[1mPress ENTER\x1b[0m to open your browser or submit your device code here: \x1b[4mhttps://login.docker.com/activate\x1b[0m\n";
        let l = parse_device_login(&cmd::strip_ansi(text)).unwrap();
        assert_eq!(l.code.as_deref(), Some("HQWZ-KTPF"));
        assert_eq!(l.url, "https://login.docker.com/activate?user_code=HQWZ-KTPF");
        assert!(parse_device_login("Your one-time device confirmation code is: HQWZ-KTPF").is_none(), "waits for the address too");
    }

    #[test]
    fn container_command_lines() {
        assert_eq!(container_args("start", "supabase-db").unwrap(), vec!["start", "supabase-db"]);
        assert_eq!(container_args("stop", "25e04faf0104").unwrap(), vec!["stop", "25e04faf0104"]);
        assert_eq!(container_args("restart", "supabase-db").unwrap(), vec!["restart", "supabase-db"]);
        assert_eq!(container_args("remove", "ntfy").unwrap(), vec!["rm", "--force", "ntfy"]);
        assert!(container_args("start", "--privileged").is_err(), "no option injection");
        assert!(container_args("start", "a b").is_err());
        assert!(container_args("exec", "ntfy").is_err());
        assert_eq!(logs_args("ntfy", 5).unwrap(), vec!["logs", "--follow", "--timestamps", "--tail", "10", "ntfy"]);
    }

    #[test]
    fn image_and_engine_command_lines() {
        assert_eq!(image_args("pull", "supabase/postgres:15.8.1").unwrap(), vec!["pull", "supabase/postgres:15.8.1"]);
        assert_eq!(image_args("remove", "874299b207a9").unwrap(), vec!["rmi", "874299b207a9"]);
        assert!(image_args("pull", "-q").is_err());
        assert_eq!(engine_args("start").unwrap(), vec!["desktop", "start", "--detach"]);
        assert_eq!(engine_args("stop").unwrap(), vec!["desktop", "stop", "--detach"]);
        assert!(engine_args("purge").is_err());
    }

    #[test]
    fn compose_command_lines_keep_data() {
        let p = ComposeProject { name: "supabase".into(), config_files: vec!["N:\\srv\\docker-compose.yml".into(), "N:\\srv\\docker-compose.omnex.yml".into()], omnex: true, ..Default::default() };
        let base = ["compose", "-p", "supabase", "-f", "N:\\srv\\docker-compose.yml", "-f", "N:\\srv\\docker-compose.omnex.yml"];
        let with = |x: &[&str]| base.iter().chain(x.iter()).map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(compose_args(&p, "up").unwrap(), vec![with(&["up", "-d"])]);
        assert_eq!(compose_args(&p, "down").unwrap(), vec![with(&["down"])]);
        assert_eq!(compose_args(&p, "update").unwrap(), vec![with(&["pull"]), with(&["up", "-d"])]);
        assert!(compose_args(&p, "down").unwrap().iter().flatten().all(|a| a != "-v" && a != "--volumes"), "down never deletes volumes");
        assert!(compose_args(&p, "rm").is_err());
        let bare = ComposeProject { name: "x".into(), ..Default::default() };
        assert!(compose_args(&bare, "up").is_err());
        assert_eq!(compose_args(&bare, "down").unwrap(), vec![vec!["compose", "-p", "x", "down"]]);
    }

    #[test]
    fn docker_hub_command_lines() {
        assert_eq!(login_args("omnex-dev").unwrap(), vec!["login", "--username", "omnex-dev", "--password-stdin"]);
        assert!(login_args("").is_err());
        assert!(login_args("-p").is_err());
        assert!(login_args("me@example.com").is_err());
    }
}
