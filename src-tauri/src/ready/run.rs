//! Ready on open: runs the start plan. Each chain runs in order (the voice model before its API, Ollama before
//! its models); the chains run side by side. An item that already runs is skipped, a start waits for its port
//! (or process) with a time limit, and every process a start made is remembered by id and name, so closing
//! Omnex stops only those (plus what the Close list names). The computer is behind `Host`, so tests use a fake.

use std::future::Future;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use super::plan::{self, Group, Item, Launch, OpenCfg, Proc, Started};

/// One row's state in the boot checklist.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Off,
    Waiting,
    Starting,
    /// It was running before Omnex opened (left alone).
    Running,
    /// Omnex started it and it answers.
    Started,
    /// A model that was already loaded.
    Loaded,
    Failed,
    /// Not set up on this computer (the detail says what to do).
    Missing,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub key: String,
    pub group: Group,
    pub name: String,
    pub state: State,
    pub detail: String,
}

/// The computer, as the start plan sees it.
pub trait Host: Sync {
    fn port_open(&self, port: u16) -> impl Future<Output = bool> + Send;
    fn procs(&self) -> Vec<Proc>;
    /// The process listening on a port.
    fn port_pid(&self, port: u16) -> impl Future<Output = Option<u32>> + Send;
    /// Starts a program detached with no console window; returns its process id when it has one.
    fn spawn(&self, l: &Launch) -> Result<Option<u32>, String>;
    fn sleep(&self, ms: u64) -> impl Future<Output = ()> + Send;
    /// Ollama's downloaded models (never downloads one).
    fn models_available(&self) -> impl Future<Output = Result<Vec<String>, String>> + Send;
    /// Ollama's models in memory now.
    fn models_loaded(&self) -> impl Future<Output = Vec<String>> + Send;
    /// A tiny request that loads one model and keeps it loaded.
    fn warm(&self, model: &str) -> impl Future<Output = Result<(), String>> + Send;
}

/// One step of a chain.
#[derive(Debug, Clone, PartialEq)]
pub enum Task {
    Start { item: Item, launch: Result<Launch, String> },
    Warm { key: &'static str, model: String },
}

/// Called with every row after each change (the page's checklist).
pub type Notify = Box<dyn Fn(&[Row]) + Send + Sync>;

/// The live checklist, what Omnex started and the models it loaded.
pub struct Board {
    rows: Mutex<Vec<Row>>,
    started: Mutex<Vec<Started>>,
    warmed: Mutex<Vec<String>>,
    running: AtomicBool,
    notify: Notify,
}

impl Board {
    pub fn new(notify: Notify) -> Board {
        Board { rows: Mutex::new(vec![]), started: Mutex::new(vec![]), warmed: Mutex::new(vec![]), running: AtomicBool::new(false), notify }
    }
    pub fn rows(&self) -> Vec<Row> {
        self.rows.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    pub fn started(&self) -> Vec<Started> {
        self.started.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    pub fn warmed(&self) -> Vec<String> {
        self.warmed.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    pub fn busy(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
    /// Forgets started items (after they were stopped).
    pub fn forget(&self, keys: &[&str]) {
        self.started.lock().unwrap_or_else(|e| e.into_inner()).retain(|s| !keys.contains(&s.key.as_str()));
        if keys.contains(&"ollama") {
            self.warmed.lock().unwrap_or_else(|e| e.into_inner()).clear();
        }
    }
    fn set(&self, key: &str, state: State, detail: impl Into<String>) {
        let rows = {
            let mut r = self.rows.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(row) = r.iter_mut().find(|x| x.key == key) {
                row.state = state;
                row.detail = detail.into();
            }
            r.clone()
        };
        (self.notify)(&rows);
    }
    /// The row is still waiting or starting.
    pub fn pending(&self, key: &str) -> bool {
        self.rows.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|r| r.key == key && matches!(r.state, State::Waiting | State::Starting))
    }
    fn remember(&self, s: Started) {
        let mut v = self.started.lock().unwrap_or_else(|e| e.into_inner());
        v.retain(|x| x.key != s.key);
        if !s.procs.is_empty() {
            v.push(s);
        }
    }
}

/// What the models wait for before loading.
pub const VOICE_FIRST: &str = "orpheus-model";

pub fn warm_name(key: &str) -> &'static str {
    if key == "warm-quick" { "Quick brain" } else { "Smart brain" }
}

/// The plan: the first rows (Off or Waiting) and the chains to run.
pub fn build(cfg: &OpenCfg, ollama_port: u16, launch: &dyn Fn(&str) -> Result<Launch, String>) -> (Vec<Row>, Vec<Vec<Task>>) {
    let mut rows = Vec::new();
    let mut chains: Vec<Vec<Task>> = Vec::new();
    let chain_of = |keys: &[&str], rows: &mut Vec<Row>, all: &[Item]| {
        let mut c = Vec::new();
        for k in keys {
            let item = all.iter().find(|i| i.key == *k).cloned().expect("known item");
            let on = plan::wanted(k, cfg);
            rows.push(Row { key: k.to_string(), group: item.group, name: item.name.into(), state: if on { State::Waiting } else { State::Off }, detail: if on { String::new() } else { "Turned off in Settings → Startup.".into() } });
            if on {
                c.push(Task::Start { launch: launch(k), item });
            }
        }
        c
    };
    let all = plan::items(ollama_port);
    for keys in [&["speech"][..], &["orpheus-model", "orpheus-api"], &["ollama"], &["docker"], &["tailscale"], &["lights"]] {
        let mut c = chain_of(keys, &mut rows, &all);
        if keys == ["ollama"] {
            for (key, model) in [("warm-quick", &cfg.quick_model), ("warm-smart", &cfg.smart_model)] {
                let on = cfg.on && cfg.preload;
                rows.push(Row { key: key.into(), group: Group::Brain, name: format!("{} ({model})", warm_name(key)), state: if on { State::Waiting } else { State::Off }, detail: String::new() });
                if on {
                    c.push(Task::Warm { key, model: model.clone() });
                }
            }
        }
        if !c.is_empty() {
            chains.push(c);
        }
    }
    (rows, chains)
}

async fn up<H: Host>(h: &H, item: &Item) -> bool {
    let open = match item.port {
        Some(p) => h.port_open(p).await,
        None => false,
    };
    plan::is_running(item, open, &h.procs())
}

/// Starts one item unless it already runs. True when it runs at the end.
pub async fn start_one<H: Host>(h: &H, b: &Board, item: &Item, launch: &Result<Launch, String>) -> bool {
    let ours_alive = {
        let procs = h.procs();
        b.started().iter().any(|s| s.key == item.key && s.procs.iter().any(|p| procs.contains(p)))
    };
    if up(h, item).await {
        b.set(item.key, if ours_alive { State::Started } else { State::Running }, if ours_alive { "Started by Omnex." } else { "Already running." });
        return true;
    }
    let launch = match launch {
        Ok(l) => l,
        Err(e) => {
            b.set(item.key, State::Missing, e.clone());
            return false;
        }
    };
    b.set(item.key, State::Starting, "Starting…");
    let before = h.procs();
    let child = match h.spawn(launch) {
        Ok(pid) => pid,
        Err(e) => {
            b.set(item.key, State::Failed, e);
            return false;
        }
    };
    let mut ok = false;
    for _ in 0..item.wait_secs * 2 {
        h.sleep(500).await;
        if up(h, item).await {
            ok = true;
            break;
        }
    }
    // Remember every process this start made: the launcher, the port's owner and new processes of its names.
    let after = h.procs();
    let named = |pid: u32| after.iter().find(|(p, _)| *p == pid).cloned();
    let mut procs: Vec<Proc> = plan::new_procs(&before, &after, item.procs);
    if let Some(p) = child.and_then(named) {
        procs.push(p);
    }
    if let Some(port) = item.port
        && let Some(p) = h.port_pid(port).await.and_then(named).filter(|p| !before.contains(p))
    {
        procs.push(p);
    }
    procs.sort();
    procs.dedup();
    b.remember(Started { key: item.key.into(), procs });
    if ok {
        b.set(item.key, State::Started, "Started.");
    } else {
        let what = item.port.map(|p| format!("didn't answer on port {p}")).unwrap_or_else(|| "didn't start".into());
        b.set(item.key, State::Failed, format!("It {what} within {} seconds.", item.wait_secs));
    }
    ok
}

fn has_model(list: &[String], m: &str) -> bool {
    list.iter().any(|x| x == m || (!m.contains(':') && x == &format!("{m}:latest")))
}

/// Loads one model (a tiny request with keep-alive) unless it's loaded. True when it's in memory at the end.
pub async fn warm_one<H: Host>(h: &H, b: &Board, key: &str, model: &str) -> bool {
    let have = match h.models_available().await {
        Ok(v) => v,
        Err(e) => {
            b.set(key, State::Failed, e);
            return false;
        }
    };
    if !has_model(&have, model) {
        b.set(key, State::Missing, format!("{model} isn't downloaded. Get it in Installs → Brains (Omnex never downloads by itself)."));
        return false;
    }
    if has_model(&h.models_loaded().await, model) {
        b.set(key, State::Loaded, "Already loaded.");
        return true;
    }
    b.set(key, State::Starting, "Loading into memory…");
    match h.warm(model).await {
        Ok(()) => {
            b.warmed.lock().unwrap_or_else(|e| e.into_inner()).push(model.to_string());
            b.set(key, State::Started, "Loaded.");
            true
        }
        Err(e) => {
            b.set(key, State::Failed, e);
            false
        }
    }
}

/// Runs one chain; a step that failed makes the steps after it fail with the reason.
async fn run_chain<H: Host>(h: &H, b: &Board, chain: &[Task]) {
    let mut blocked: Option<String> = None;
    for t in chain {
        let (key, name) = match t {
            Task::Start { item, .. } => (item.key, item.name.to_string()),
            Task::Warm { key, model } => (*key, model.clone()),
        };
        if let Some(why) = &blocked {
            b.set(key, State::Failed, format!("Waits for {why}, which didn't start."));
            continue;
        }
        let ok = match t {
            Task::Start { item, launch } => start_one(h, b, item, launch).await,
            Task::Warm { key, model } => {
                // The graphics card goes to Argus's voice first (the voice lab's order: started after the home AI,
                // Orpheus can land on the processor and speak far too slowly), so models wait for it, at most 2 minutes.
                for _ in 0..240 {
                    if !b.pending(VOICE_FIRST) {
                        break;
                    }
                    h.sleep(500).await;
                }
                warm_one(h, b, key, model).await
            }
        };
        if !ok && matches!(t, Task::Start { .. }) {
            blocked = Some(name);
        }
    }
}

/// Runs the whole plan (once at a time). False when a run was already going.
pub async fn run_all<H: Host>(h: &H, b: &Board, rows: Vec<Row>, chains: Vec<Vec<Task>>) -> bool {
    if b.running.swap(true, Ordering::SeqCst) {
        return false;
    }
    *b.rows.lock().unwrap_or_else(|e| e.into_inner()) = rows.clone();
    (b.notify)(&rows);
    futures_util::future::join_all(chains.iter().map(|c| run_chain(h, b, c))).await;
    b.running.store(false, Ordering::SeqCst);
    (b.notify)(&b.rows());
    true
}

#[cfg(test)]
#[path = "run_tests.rs"]
mod tests;
