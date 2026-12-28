use super::*;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use crate::ready::plan::QUICK_DEFAULT;
use std::sync::atomic::AtomicUsize;

/// What a start does: ticks until it answers (u32::MAX: never), its port, the processes it adds, the launcher's id.
type Effect = (u32, Option<u16>, Vec<Proc>, Option<u32>);
/// A start still coming up: ticks left, port, processes.
type Pending = (u32, Option<u16>, Vec<Proc>);

/// A pretend computer: ports, processes, and what each start does after some half-second ticks.
#[derive(Default)]
struct Fake {
    open: Mutex<HashSet<u16>>,
    procs: Mutex<Vec<Proc>>,
    owners: Mutex<HashMap<u16, u32>>,
    effects: HashMap<String, Effect>,
    pending: Mutex<Vec<Pending>>,
    /// Whether Argus's voice model answered when each model loaded.
    voice_up_at_warm: Mutex<Vec<bool>>,
    spawned: Mutex<Vec<String>>,
    sleeps: AtomicUsize,
    models: Vec<String>,
    loaded: Mutex<Vec<String>>,
    warm_fails: bool,
}

fn prog(l: &Launch) -> String {
    match l {
        Launch::Run { program, args, .. } => args.last().cloned().filter(|a| a.ends_with(".cmd")).unwrap_or_else(|| program.display().to_string()),
        Launch::Docker => "docker".into(),
    }
}

fn apply(f: &Fake, port: Option<u16>, add: Vec<Proc>) {
    if let Some(p) = port {
        f.open.lock().unwrap().insert(p);
        if let Some(first) = add.first() {
            f.owners.lock().unwrap().insert(p, first.0);
        }
    }
    f.procs.lock().unwrap().extend(add);
}

impl Host for Fake {
    async fn port_open(&self, port: u16) -> bool {
        self.open.lock().unwrap().contains(&port)
    }
    fn procs(&self) -> Vec<Proc> {
        self.procs.lock().unwrap().clone()
    }
    async fn port_pid(&self, port: u16) -> Option<u32> {
        self.owners.lock().unwrap().get(&port).copied()
    }
    fn spawn(&self, l: &Launch) -> Result<Option<u32>, String> {
        let p = prog(l);
        self.spawned.lock().unwrap().push(p.clone());
        let Some((ticks, port, add, launcher)) = self.effects.get(&p).cloned() else { return Err(format!("couldn't start {p}")) };
        if let Some(l) = launcher {
            self.procs.lock().unwrap().push((l, "cmd".into()));
        }
        if ticks == 0 {
            apply(self, port, add);
        } else if ticks != u32::MAX {
            self.pending.lock().unwrap().push((ticks, port, add));
        }
        Ok(launcher)
    }
    async fn sleep(&self, _ms: u64) {
        self.sleeps.fetch_add(1, Ordering::SeqCst);
        let due: Vec<(Option<u16>, Vec<Proc>)> = {
            let mut p = self.pending.lock().unwrap();
            p.iter_mut().for_each(|x| x.0 -= 1);
            let due = p.iter().filter(|x| x.0 == 0).map(|x| (x.1, x.2.clone())).collect();
            p.retain(|x| x.0 > 0);
            due
        };
        for (port, add) in due {
            apply(self, port, add);
        }
    }
    async fn models_available(&self) -> Result<Vec<String>, String> {
        if self.open.lock().unwrap().contains(&11434) { Ok(self.models.clone()) } else { Err("Ollama isn't answering.".into()) }
    }
    async fn models_loaded(&self) -> Vec<String> {
        self.loaded.lock().unwrap().clone()
    }
    async fn warm(&self, model: &str) -> Result<(), String> {
        let voice = self.open.lock().unwrap().contains(&8094);
        self.voice_up_at_warm.lock().unwrap().push(voice);
        if self.warm_fails {
            return Err("Ollama ran out of memory.".into());
        }
        self.loaded.lock().unwrap().push(model.into());
        Ok(())
    }
}

fn script(name: &str) -> Launch {
    let p = PathBuf::from(if cfg!(windows) { r"G:\lab" } else { "/lab" }).join(name);
    Launch::Run { program: PathBuf::from("cmd.exe"), args: vec!["/d".into(), "/c".into(), p.display().to_string()], env: vec![], dir: None }
}

fn key_of(l: &Launch) -> String {
    prog(l)
}

fn board() -> (Board, std::sync::Arc<AtomicUsize>) {
    let n = std::sync::Arc::new(AtomicUsize::new(0));
    let c = n.clone();
    (Board::new(Box::new(move |_| {
        c.fetch_add(1, Ordering::SeqCst);
    })), n)
}

fn cfg(pairs: &[(&str, &str)]) -> OpenCfg {
    let m: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    OpenCfg::read(&|k: &str| m.get(k).cloned())
}

fn launches(k: &str) -> Result<Launch, String> {
    match k {
        "speech" => Ok(script("speech.cmd")),
        "orpheus-model" => Ok(script("model.cmd")),
        "orpheus-api" => Ok(script("api.cmd")),
        "ollama" => Ok(script("ollama.cmd")),
        "docker" => Ok(Launch::Docker),
        "tailscale" => Err("Tailscale isn't installed.".into()),
        _ => Ok(script("lights.cmd")),
    }
}

fn state(b: &Board, k: &str) -> (State, String) {
    let r = b.rows().into_iter().find(|r| r.key == k).unwrap();
    (r.state, r.detail)
}

#[tokio::test]
async fn skips_what_runs_starts_the_rest_and_remembers_what_it_started() {
    let mut f = Fake { models: vec![QUICK_DEFAULT.into(), "qwen4:35b-a3b".into()], ..Default::default() };
    // The owner's speech server and SignalRGB are already running.
    f.open.lock().unwrap().insert(8081);
    f.procs.lock().unwrap().extend([(5, "whisper-server".to_string()), (6, "signalrgb".to_string())]);
    f.effects.insert(key_of(&script("model.cmd")), (3, Some(8094), vec![(40, "llama-server".into())], Some(39)));
    f.effects.insert(key_of(&script("api.cmd")), (2, Some(8095), vec![(42, "node".into())], Some(41)));
    f.effects.insert(key_of(&script("ollama.cmd")), (1, Some(11434), vec![(51, "ollama".into()), (50, "ollama app".into())], Some(49)));
    f.effects.insert("docker".into(), (4, None, vec![(60, "docker desktop".into())], None));
    let (b, notes) = board();
    let (rows, chains) = build(&cfg(&[]), 11434, &launches);
    assert!(run_all(&f, &b, rows, chains).await);
    assert_eq!(state(&b, "speech").0, State::Running);
    assert_eq!(state(&b, "lights").0, State::Running);
    for k in ["orpheus-model", "orpheus-api", "ollama", "docker", "warm-quick", "warm-smart"] {
        assert_eq!(state(&b, k).0, State::Started, "{k}");
    }
    assert_eq!(state(&b, "tailscale"), (State::Missing, "Tailscale isn't installed.".into()));
    let spawned = f.spawned.lock().unwrap().clone();
    assert!(!spawned.iter().any(|s| s.contains("speech") || s.contains("lights")), "running ones are never started again");
    assert_eq!(b.warmed(), vec![QUICK_DEFAULT.to_string(), "qwen4:35b-a3b".to_string()], "quick first, then smart");
    assert_eq!(*f.voice_up_at_warm.lock().unwrap(), vec![true, true], "the graphics card goes to Argus's voice first");
    let started = b.started();
    let of = |k: &str| started.iter().find(|s| s.key == k).map(|s| s.procs.clone()).unwrap_or_default();
    assert_eq!(of("ollama"), vec![(49, "cmd".to_string()), (50, "ollama app".to_string()), (51, "ollama".to_string())]);
    assert_eq!(of("orpheus-model"), vec![(39, "cmd".to_string()), (40, "llama-server".to_string())]);
    assert!(of("speech").is_empty() && of("lights").is_empty(), "nothing of the owner's is ours");
    assert!(notes.load(Ordering::SeqCst) > 5, "the checklist hears every change");
    // A second run starts nothing new.
    let before = f.spawned.lock().unwrap().len();
    let (rows, chains) = build(&cfg(&[]), 11434, &launches);
    run_all(&f, &b, rows, chains).await;
    assert_eq!(f.spawned.lock().unwrap().len(), before);
    assert_eq!(state(&b, "ollama").0, State::Started, "still ours");
}

#[tokio::test]
async fn a_start_that_never_answers_times_out_and_blocks_what_needs_it() {
    let mut f = Fake::default();
    f.effects.insert(key_of(&script("model.cmd")), (u32::MAX, Some(8094), vec![], Some(39)));
    let (b, _) = board();
    let c = cfg(&[("device.startup.speech", "0"), ("device.startup.ollama", "0"), ("device.startup.preload", "0"), ("device.startup.docker", "0"), ("device.startup.tailscale", "0"), ("device.startup.lights", "0")]);
    let (rows, chains) = build(&c, 11434, &launches);
    assert_eq!(rows.iter().filter(|r| r.state == State::Off).count(), 7, "switched-off rows say so");
    run_all(&f, &b, rows, chains).await;
    let (s, d) = state(&b, "orpheus-model");
    assert_eq!(s, State::Failed);
    assert!(d.contains("port 8094") && d.contains("90 seconds"), "{d}");
    assert_eq!(f.sleeps.load(Ordering::SeqCst), 180, "90 s in half-second checks, then it gives up");
    let (s, d) = state(&b, "orpheus-api");
    assert_eq!(s, State::Failed);
    assert!(d.contains("Waits for"), "{d}");
    assert_eq!(f.spawned.lock().unwrap().len(), 1, "the API isn't started without its model");
    assert!(b.started().iter().any(|s| s.key == "orpheus-model"), "its launcher is still remembered, to stop on close");
}

#[tokio::test]
async fn models_already_loaded_or_not_downloaded_are_never_loaded_or_downloaded() {
    let f = Fake { models: vec![QUICK_DEFAULT.into()], ..Default::default() };
    f.open.lock().unwrap().insert(11434);
    f.loaded.lock().unwrap().push(QUICK_DEFAULT.into());
    let (b, _) = board();
    let only_brain = cfg(&[("device.startup.speech", "0"), ("device.startup.orpheus", "0"), ("device.startup.docker", "0"), ("device.startup.tailscale", "0"), ("device.startup.lights", "0")]);
    let (rows, chains) = build(&only_brain, 11434, &launches);
    run_all(&f, &b, rows, chains).await;
    assert_eq!(state(&b, "ollama").0, State::Running);
    assert_eq!(state(&b, "warm-quick").0, State::Loaded);
    let (s, d) = state(&b, "warm-smart");
    assert_eq!(s, State::Missing);
    assert!(d.contains("isn't downloaded"));
    assert!(b.warmed().is_empty(), "only models Omnex loaded are unloaded on close");
    // A load that fails says why.
    let f2 = Fake { models: vec![QUICK_DEFAULT.into()], warm_fails: true, ..Default::default() };
    f2.open.lock().unwrap().insert(11434);
    let (b2, _) = board();
    let (rows, chains) = build(&only_brain, 11434, &launches);
    run_all(&f2, &b2, rows, chains).await;
    assert_eq!(state(&b2, "warm-quick"), (State::Failed, "Ollama ran out of memory.".into()));
}

#[tokio::test]
async fn a_failed_spawn_and_a_busy_board_are_handled() {
    let f = Fake::default(); // no effects: every spawn fails
    let (b, _) = board();
    let c = cfg(&[("device.startup.orpheus", "0"), ("device.startup.ollama", "0"), ("device.startup.preload", "0"), ("device.startup.docker", "0"), ("device.startup.tailscale", "0"), ("device.startup.lights", "0")]);
    let (rows, chains) = build(&c, 11434, &launches);
    b.running.store(true, Ordering::SeqCst);
    assert!(!run_all(&f, &b, rows.clone(), chains.clone()).await, "one run at a time");
    b.running.store(false, Ordering::SeqCst);
    run_all(&f, &b, rows, chains).await;
    let (s, d) = state(&b, "speech");
    assert_eq!(s, State::Failed);
    assert!(d.contains("couldn't start"));
    assert!(!b.busy());
    b.forget(&["speech"]);
    assert!(b.started().is_empty());
}
