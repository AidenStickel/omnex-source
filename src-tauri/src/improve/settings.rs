//! N191: the settings track of Improve. It finds faster and better engine settings by itself.
//!
//! - `allowed` lists the settings Improve may change for each engine, and their safe values.
//! - Each idea moves one setting one step (`SettingsArea::idea`). Ideas that were dropped or undone are not
//!   tried again from the same starting point. No AI proposes anything here.
//! - Each test batch asks the same graded questions (evals.rs) with the live settings and with the test
//!   copy, back to back, in alternating order, and the engine always ends on the live settings.
//! - A start option (context, GPU layers, batch size) needs a restart. Before a restart with test settings,
//!   a marker is saved; if Omnex or the engine crashes, the last good settings come back by themselves
//!   (`ready` on the next start, or right away in `test`/`set_live`).
//! - Settings that travel with each request (thinking) need no restart. Chats use the live value through
//!   `chat_thinking_off` unless the chat picked a thinking level itself.
//!
//! The real engine today is the llama.cpp server on this computer (`LlamaServer`). It can't be restarted
//! by Omnex until the engine manager (N175) lands, so only request settings are offered for it now;
//! `Engine::can_restart` is where N175 plugs in.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Deref;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::{Area, Idea, Pair, STOPPED, Track, Trial, Worker};
use crate::error::{AppError, AppResult};
use crate::evals::{self, EvalItem};
use crate::storage::{Db, now_ms};

/// Setting name -> value. Sorted, so the same settings always give the same JSON in the log.
pub type Settings = BTreeMap<String, String>;

/// One setting Improve may change, with its safe values from low to high.
pub struct Knob {
    pub key: &'static str,
    pub label: &'static str,
    pub values: &'static [&'static str],
    /// A start option: changing it restarts the engine.
    pub restart: bool,
}

const CONTEXT: &[&str] = &["4096", "8192", "16384", "32768", "65536"];
const THINKING: &[&str] = &["off", "on"];
const GPU_LAYERS: &[&str] = &["0", "8", "16", "24", "32", "48", "99"];
const BATCH: &[&str] = &["256", "512", "1024", "2048"];

/// The settings Improve may change, and their safe values, for each engine.
pub fn allowed(engine: &str) -> Vec<Knob> {
    let k = |key, label, values, restart| Knob { key, label, values, restart };
    match engine {
        // llama.cpp and Strata: --ctx-size, --n-gpu-layers and --batch-size are start options; thinking
        // travels with each request (chat_template_kwargs.enable_thinking).
        "llamacpp" | "strata" => vec![
            k("context", "Context", CONTEXT, true),
            k("thinking", "Thinking", THINKING, false),
            k("gpu_layers", "GPU layers", GPU_LAYERS, true),
            k("batch", "Batch size", BATCH, true),
        ],
        // Ollama takes all four with each request (num_ctx, think, num_gpu, num_batch) and reloads by itself.
        "ollama" => vec![
            k("context", "Context", CONTEXT, false),
            k("thinking", "Thinking", THINKING, false),
            k("gpu_layers", "GPU layers", GPU_LAYERS, false),
            k("batch", "Batch size", BATCH, false),
        ],
        // LM Studio keeps these in its own window; it takes none of them per request yet.
        _ => vec![],
    }
}

/// Ok when every setting is one Improve may change, at a safe value.
pub fn safe(engine: &str, s: &Settings) -> Result<(), String> {
    let knobs = allowed(engine);
    for (key, v) in s {
        let Some(k) = knobs.iter().find(|k| k.key == key) else {
            return Err(format!("{key} isn't a setting Improve may change."));
        };
        if !k.values.contains(&v.as_str()) {
            return Err(format!("{} {v} is outside the safe range.", k.label));
        }
    }
    Ok(())
}

pub fn parse(raw: &str) -> AppResult<Settings> {
    serde_json::from_str(raw).map_err(|_| AppError::Invalid("These aren't settings Improve wrote.".into()))
}

pub fn to_json(s: &Settings) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

/// A value as the page shows it: 8192 -> 8K, 99 GPU layers -> all.
fn shown(key: &str, v: &str) -> String {
    match (key, v.parse::<u32>()) {
        ("context", Ok(n)) if n >= 1024 => format!("{}K", n / 1024),
        ("gpu_layers", Ok(99)) => "all".into(),
        _ => v.into(),
    }
}

/// One answer from the engine.
#[derive(Clone, Debug, Default)]
pub struct Answer {
    pub text: String,
    pub ms: u64,
    /// Stopped at its length limit or time limit: it fails.
    pub cut_off: bool,
}

/// The home engine, as the settings track sees it.
pub trait Engine: Send {
    /// The engine id used by `allowed`.
    fn kind(&self) -> &'static str;
    /// Ok when it answers now, or a plain reason. Must be quick.
    fn ready(&mut self) -> Result<(), String>;
    /// What it runs with when Improve has changed nothing, for each setting it can report.
    fn defaults(&self) -> Settings;
    /// Whether Omnex can restart it with other start options (the engine manager started it, N175).
    fn can_restart(&self) -> bool;
    /// Restarts with these settings and waits until it answers. Err when it crashes or never gets ready.
    fn restart(&mut self, s: &Settings) -> AppResult<()>;
    /// One question. Request settings travel with it; start options are whatever is loaded.
    fn ask(&mut self, prompt: &str, s: &Settings) -> AppResult<Answer>;
    /// These settings are now live (chats use them from here on).
    fn now_live(&mut self, _s: &Settings) {}
}

/// improve_state keys (this computer only).
const LIVE: &str = "settings.live";
const TRIAL: &str = "settings.trial";
const TURN: &str = "settings.turn";
const GROUP: &str = "settings";

/// Which side of a test failed.
enum Fail {
    Now(String),
    New(String),
}

pub struct SettingsArea<D: Deref<Target = Db> + Send> {
    db: D,
    engine: Box<dyn Engine>,
    /// Start options on the engine now. None = unknown (after a crash), so the next load restarts it.
    loaded: Option<Settings>,
    /// Where the next batch of questions starts, per idea and group.
    cursor: HashMap<(String, bool), usize>,
    batches: u32,
}

impl<D: Deref<Target = Db> + Send> SettingsArea<D> {
    pub fn new(db: D, engine: Box<dyn Engine>) -> Self {
        let set: Vec<EvalItem> = evals::starter(GROUP).into_iter().map(|s| s.item).collect();
        let _ = db.evals_seed(&set);
        let mut a = Self { db, engine, loaded: None, cursor: HashMap::new(), batches: 0 };
        // Without a marker the engine runs the live settings; with one, `ready` restarts it first.
        if a.trial().is_none() {
            a.loaded = Some(a.start_part(&a.current()));
        }
        let live = a.current();
        a.engine.now_live(&live);
        a
    }

    /// The settings offered for this engine now.
    fn knobs(&self) -> Vec<Knob> {
        let defaults = self.engine.defaults();
        let restart = self.engine.can_restart();
        allowed(self.engine.kind()).into_iter().filter(|k| (restart || !k.restart) && defaults.contains_key(k.key)).collect()
    }

    /// The live settings: the engine's own values, with what Improve kept on top.
    pub fn current(&self) -> Settings {
        let knobs = self.knobs();
        let defaults = self.engine.defaults();
        let mut s: Settings = defaults.into_iter().filter(|(k, _)| knobs.iter().any(|x| x.key == k)).collect();
        if let Some(live) = self.db.improve_state_get(LIVE).ok().flatten().and_then(|raw| parse(&raw).ok()) {
            for (k, v) in live {
                if knobs.iter().any(|x| x.key == k && x.values.contains(&v.as_str())) {
                    s.insert(k, v);
                }
            }
        }
        s
    }

    fn start_part(&self, s: &Settings) -> Settings {
        let knobs = self.knobs();
        s.iter().filter(|(k, _)| knobs.iter().any(|x| x.key == k.as_str() && x.restart)).map(|(k, v)| (k.clone(), v.clone())).collect()
    }

    fn trial(&self) -> Option<String> {
        self.db.improve_state_get(TRIAL).ok().flatten().filter(|v| !v.is_empty())
    }

    fn set_trial(&self, s: Option<&Settings>) {
        let _ = self.db.improve_state_set(TRIAL, &s.map(to_json).unwrap_or_default());
    }

    /// Puts these start options on the engine, restarting it only when they differ from what is loaded.
    fn load(&mut self, s: &Settings) -> Result<(), String> {
        let want = self.start_part(s);
        if self.loaded.as_ref() == Some(&want) {
            return Ok(());
        }
        if want.is_empty() {
            self.loaded = Some(want);
            self.set_trial(None);
            return Ok(());
        }
        let live = self.start_part(&self.current());
        if want != live {
            // Saved before the restart, so a crash of Omnex brings the live settings back on the next start.
            self.set_trial(Some(&want));
        }
        self.loaded = None;
        self.engine.restart(s).map_err(|e| e.to_string())?;
        self.loaded = Some(want.clone());
        if want == live {
            self.set_trial(None);
        }
        Ok(())
    }

    fn back_to_live(&mut self) -> Result<(), String> {
        let live = self.current();
        self.load(&live)
    }

    fn side(&mut self, s: &Settings, items: &[EvalItem]) -> Result<Vec<(bool, u64)>, String> {
        self.load(s)?;
        let mut out = Vec::with_capacity(items.len());
        for it in items {
            let a = self.engine.ask(&it.prompt, s).map_err(|e| e.to_string())?;
            out.push((!a.cut_off && evals::grade(&it.grader, &it.expected, &a.text), a.ms));
        }
        Ok(out)
    }

    /// Changes not worth trying again from the same start: dropped on their results, or undone by the owner.
    fn tried(&self) -> AppResult<HashSet<(String, String)>> {
        self.db.with_conn(|c| {
            let mut q = c.prepare("SELECT before, after, why FROM improve_changes WHERE track = ?1 AND state IN ('dropped', 'undone')")?;
            let rows = q.query_map([Track::Settings.id()], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
            let mut out = HashSet::new();
            for row in rows {
                let (before, after, why) = row?;
                // Cut off by Stop or by a change in the area: that says nothing about the idea.
                if why != STOPPED && !why.starts_with("Something else") {
                    out.insert((before, after));
                }
            }
            Ok(out)
        })
    }
}

impl<D: Deref<Target = Db> + Send> Area for SettingsArea<D> {
    fn track(&self) -> Track {
        Track::Settings
    }

    fn ready(&mut self) -> Result<(), String> {
        self.engine.ready()?;
        if self.knobs().is_empty() {
            return Err("This home AI has no settings Improve can change yet.".into());
        }
        if self.trial().is_some() || self.loaded.is_none() {
            self.back_to_live().map_err(|e| format!("The engine didn't come back with the last good settings ({e}). Improve keeps trying."))?;
        }
        Ok(())
    }

    fn idea(&mut self, _: &Worker) -> AppResult<Option<Idea>> {
        self.cursor.clear();
        self.batches = 0;
        let knobs = self.knobs();
        if knobs.is_empty() {
            return Ok(None);
        }
        let live = self.current();
        let before = to_json(&live);
        let tried = self.tried()?;
        let turn: usize = self.db.improve_state_get(TURN)?.and_then(|v| v.parse().ok()).unwrap_or(0);
        // Up first on even laps, down first on odd ones.
        let steps: [isize; 2] = if (turn / knobs.len()).is_multiple_of(2) { [1, -1] } else { [-1, 1] };
        for i in 0..knobs.len() {
            let k = &knobs[(turn + i) % knobs.len()];
            let Some(now) = live.get(k.key) else { continue };
            let Some(at) = k.values.iter().position(|v| v == now) else { continue };
            for d in steps {
                let Some(next) = at.checked_add_signed(d).and_then(|j| k.values.get(j)) else { continue };
                let mut s = live.clone();
                s.insert(k.key.into(), (*next).into());
                let after = to_json(&s);
                if tried.contains(&(before.clone(), after.clone())) {
                    continue;
                }
                self.db.improve_state_set(TURN, &(turn + i + 1).to_string())?;
                return Ok(Some(Idea {
                    title: format!("{}: {} → {}", k.label, shown(k.key, now), shown(k.key, next)),
                    before,
                    after,
                    files: vec![],
                    private: false,
                }));
            }
        }
        Ok(None)
    }

    fn test(&mut self, idea: &Idea, _: &Worker, hidden: bool, n: usize) -> AppResult<Vec<Trial>> {
        let kind = self.engine.kind();
        let (before, after) = (parse(&idea.before)?, parse(&idea.after)?);
        safe(kind, &before).and_then(|_| safe(kind, &after)).map_err(AppError::Invalid)?;
        let key = (format!("{}>{}", idea.before, idea.after), hidden);
        let start = self.cursor.get(&key).copied().unwrap_or(0);
        let batch: Vec<EvalItem> = self.db.evals_items(GROUP, hidden)?.into_iter().skip(start).take(n).collect();
        if batch.is_empty() {
            return Ok(vec![]);
        }
        self.cursor.insert(key, start + batch.len());
        self.batches += 1;
        // Alternate which side goes first, so a warm cache never favors one side.
        let measured = if self.batches.is_multiple_of(2) {
            self.side(&after, &batch).map_err(Fail::New).and_then(|new| self.side(&before, &batch).map_err(Fail::Now).map(|now| (now, new)))
        } else {
            self.side(&before, &batch).map_err(Fail::Now).and_then(|now| self.side(&after, &batch).map_err(Fail::New).map(|new| (now, new)))
        };
        // The engine always ends on the live settings, whatever happened.
        let back = self.back_to_live();
        match (measured, back) {
            (Ok((now, new)), Ok(())) => Ok(batch
                .iter()
                .zip(now.into_iter().zip(new))
                .map(|(it, ((now_pass, now_ms), (new_pass, new_ms)))| Trial {
                    item: it.short_id().to_string(),
                    // A must-pass question may never break: one the live settings already fail can't break.
                    pair: Pair { now_pass, new_pass, now_ms, new_ms, must_pass: it.must_pass && now_pass },
                })
                .collect()),
            (Err(Fail::New(e)), Ok(())) => Err(AppError::Invalid(format!("these settings crashed the engine ({e}). The last good settings are back."))),
            (Err(Fail::Now(e)), Ok(())) => Err(AppError::Invalid(format!("the home AI stopped answering ({e})."))),
            (_, Err(e)) => Err(AppError::Invalid(format!("the engine stopped and didn't come back with the last good settings ({e}). Improve keeps trying."))),
        }
    }

    fn set_live(&mut self, value: &str) -> AppResult<()> {
        let s = parse(value)?;
        safe(self.engine.kind(), &s).map_err(AppError::Invalid)?;
        if let Err(e) = self.load(&s) {
            return Err(AppError::Invalid(match self.back_to_live() {
                Ok(()) => format!("The engine didn't start with these settings ({e}), so the last good ones are back."),
                Err(b) => format!("The engine didn't start with these settings ({e}) or with the last good ones ({b}). Improve keeps trying."),
            }));
        }
        self.db.improve_state_set(LIVE, &to_json(&s))?;
        self.set_trial(None);
        self.engine.now_live(&s);
        Ok(())
    }
}

// ---------- the app side: the llama.cpp server on this computer ----------

/// Lets an area reach the app's database for as long as the app runs.
pub struct AppDb(pub AppHandle);

impl Deref for AppDb {
    type Target = Db;
    fn deref(&self) -> &Db {
        self.0.state::<Db>().inner()
    }
}

/// Longest answer per question, and the longest wait for one (the starter kit uses the same 8,192).
const ANSWER_TOKENS: u64 = 8_192;
const ASK_TIMEOUT: Duration = Duration::from_secs(300);
/// A check of the server is reused this long.
const PROBE_FRESH_MS: i64 = 15_000;
const NOT_RUNNING: &str = "Start the llama.cpp server (AI & Setup, Connections) and Improve will tune it.";

/// (endpoint, model) of the server, or why it can't be used.
type Found = Result<(String, String), String>;

/// The last check of the server.
struct Probe {
    at: i64,
    result: Found,
}

static PROBE: Mutex<Option<Probe>> = Mutex::new(None);
static PROBING: AtomicBool = AtomicBool::new(false);
/// The live thinking setting for chats (the chat's own choice wins).
static CHAT_THINKING_OFF: AtomicBool = AtomicBool::new(false);

fn probe_get() -> Option<(i64, Found)> {
    super::lock(&PROBE).as_ref().map(|p| (p.at, p.result.clone()))
}

fn probe_now(app: &AppHandle) -> Found {
    let db = app.state::<Db>();
    let def = crate::providers::def("llamacpp").ok_or(NOT_RUNNING)?;
    let ep = crate::gateway::endpoint(&db, def).trim_end_matches('/').to_string();
    if !crate::providers::is_loopback(&ep) {
        return Err("Improve tunes a home AI on this computer only, and the llama.cpp server address points to another computer.".into());
    }
    let key = crate::gateway::key_for(&db, def).ok().flatten();
    tauri::async_runtime::block_on(async move {
        let c = reqwest::Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
        let mut r = c.get(format!("{ep}/models"));
        if let Some(k) = &key {
            r = r.bearer_auth(k);
        }
        let resp = r.send().await.map_err(|_| NOT_RUNNING.to_string())?;
        let status = resp.status();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err("The llama.cpp server asks for a key. Add it under AI & Setup, Connections.".to_string());
        }
        if !status.is_success() {
            return Err(format!("The llama.cpp server answered {status}."));
        }
        let v: Value = resp.json().await.map_err(|_| "The llama.cpp server sent something Improve can't read.".to_string())?;
        let model = v.pointer("/data/0/id").and_then(Value::as_str).ok_or("The llama.cpp server has no model loaded yet.")?;
        Ok((ep, model.to_string()))
    })
}

/// Checks the server now if the last check is old. Blocks: call it from the Improve thread only.
pub fn refresh(app: &AppHandle) {
    if probe_get().is_some_and(|(at, _)| now_ms() - at < PROBE_FRESH_MS) {
        return;
    }
    let result = probe_now(app);
    *super::lock(&PROBE) = Some(Probe { at: now_ms(), result });
}

/// Whether the home AI answered a recent check (for `real_env`).
pub fn home_ready() -> bool {
    probe_get().is_some_and(|(at, r)| r.is_ok() && now_ms() - at < 8 * PROBE_FRESH_MS)
}

/// The chat hook: true when Improve found that thinking off works better and the chat didn't pick a level.
pub fn chat_thinking_off(provider_id: &str) -> bool {
    provider_id == "llamacpp" && CHAT_THINKING_OFF.load(Ordering::SeqCst)
}

/// One graded question as a llama.cpp request. No prompt cache, so neither side gets a head start.
pub fn llama_body(model: &str, prompt: &str, s: &Settings) -> Value {
    let mut b = json!({
        "model": model,
        "messages": [{ "role": "user", "content": prompt }],
        "stream": false,
        "max_tokens": ANSWER_TOKENS,
        "cache_prompt": false,
        "seed": 7,
    });
    if s.get("thinking").map(String::as_str) == Some("off") {
        b["chat_template_kwargs"] = json!({ "enable_thinking": false });
    }
    b
}

/// The answer text, and whether it stopped at its length limit.
pub fn parse_reply(v: &Value) -> (String, bool) {
    let text = v.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or_default().to_string();
    (text, v.pointer("/choices/0/finish_reason").and_then(Value::as_str) == Some("length"))
}

/// The llama.cpp server (or Strata) set up under Connections, when it runs on this computer.
pub struct LlamaServer {
    app: AppHandle,
}

impl LlamaServer {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

impl Engine for LlamaServer {
    fn kind(&self) -> &'static str {
        "llamacpp"
    }

    fn ready(&mut self) -> Result<(), String> {
        let last = probe_get();
        // Never waits here (the page asks often); an old check is renewed in the background.
        if last.as_ref().is_none_or(|(at, _)| now_ms() - at >= PROBE_FRESH_MS) && !PROBING.swap(true, Ordering::SeqCst) {
            let app = self.app.clone();
            std::thread::spawn(move || {
                let result = probe_now(&app);
                *super::lock(&PROBE) = Some(Probe { at: now_ms(), result });
                PROBING.store(false, Ordering::SeqCst);
            });
        }
        match last {
            Some((_, r)) => r.map(|_| ()),
            None => Err("Checking the llama.cpp server…".into()),
        }
    }

    fn defaults(&self) -> Settings {
        // Thinking is on unless a request turns it off (what chats do today).
        Settings::from([("thinking".to_string(), "on".to_string())])
    }

    fn can_restart(&self) -> bool {
        false
    }

    fn restart(&mut self, _: &Settings) -> AppResult<()> {
        Err(AppError::Invalid("Restarting the engine needs the engine manager.".into()))
    }

    fn ask(&mut self, prompt: &str, s: &Settings) -> AppResult<Answer> {
        let (ep, model) = probe_get().and_then(|(_, r)| r.ok()).ok_or_else(|| AppError::Invalid(NOT_RUNNING.into()))?;
        let key = {
            let db = self.app.state::<Db>();
            crate::providers::def("llamacpp").and_then(|d| crate::gateway::key_for(&db, d).ok().flatten())
        };
        let body = llama_body(&model, prompt, s);
        tauri::async_runtime::block_on(async move {
            let c = reqwest::Client::builder().timeout(ASK_TIMEOUT).build().map_err(|e| AppError::Invalid(e.to_string()))?;
            let mut r = c.post(format!("{ep}/chat/completions")).json(&body);
            if let Some(k) = &key {
                r = r.bearer_auth(k);
            }
            let t0 = Instant::now();
            let resp = match r.send().await {
                Ok(x) => x,
                // An endless answer: it fails, and the time counts.
                Err(e) if e.is_timeout() => return Ok(Answer { text: String::new(), ms: t0.elapsed().as_millis() as u64, cut_off: true }),
                Err(_) => return Err(AppError::Invalid("the llama.cpp server stopped answering".into())),
            };
            if !resp.status().is_success() {
                return Err(AppError::Invalid(format!("the llama.cpp server answered {}", resp.status())));
            }
            let v: Value = match resp.json().await {
                Ok(v) => v,
                Err(e) if e.is_timeout() => return Ok(Answer { text: String::new(), ms: t0.elapsed().as_millis() as u64, cut_off: true }),
                Err(_) => return Err(AppError::Invalid("the llama.cpp server sent something Improve can't read".into())),
            };
            let (text, cut_off) = parse_reply(&v);
            Ok(Answer { text, ms: t0.elapsed().as_millis() as u64, cut_off })
        })
    }

    fn now_live(&mut self, s: &Settings) {
        CHAT_THINKING_OFF.store(s.get("thinking").map(String::as_str) == Some("off"), Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Areas, Env, Round, gain, protected, round, undo_change};
    use super::*;
    use std::sync::Arc;

    /// What the fake engine has loaded. Shared, so it outlives a "crash" of Omnex like a real process.
    #[derive(Default)]
    struct State {
        loaded: Settings,
        alive: bool,
        restarts: u32,
        asked: u32,
        published: Vec<Settings>,
        /// Omnex "dies" (a panic) on a question asked with these start options.
        die_with: Option<(&'static str, &'static str)>,
    }

    #[derive(Clone, Copy)]
    struct Rules {
        restart: bool,
        crash: fn(&Settings) -> bool,
        pass: fn(&Settings, &str) -> bool,
        ms: fn(&Settings) -> u64,
    }

    const START: [&str; 3] = ["context", "gpu_layers", "batch"];

    fn defaults() -> Settings {
        [("context", "8192"), ("thinking", "on"), ("gpu_layers", "99"), ("batch", "512")].into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    struct Fake {
        st: Arc<Mutex<State>>,
        rules: Rules,
        answers: HashMap<String, (String, String)>,
    }

    fn fake(rules: Rules) -> (Fake, Arc<Mutex<State>>) {
        let mut s = State { alive: true, ..Default::default() };
        s.loaded = defaults().into_iter().filter(|(k, _)| START.contains(&k.as_str())).collect();
        let st = Arc::new(Mutex::new(s));
        (again(&st, rules), st)
    }

    /// A new Omnex talking to the same engine.
    fn again(st: &Arc<Mutex<State>>, rules: Rules) -> Fake {
        let answers = evals::starter("settings").into_iter().map(|s| (s.item.prompt.clone(), (s.item.short_id().to_string(), s.sample))).collect();
        Fake { st: st.clone(), rules, answers }
    }

    impl Engine for Fake {
        fn kind(&self) -> &'static str {
            "llamacpp"
        }
        fn ready(&mut self) -> Result<(), String> {
            Ok(())
        }
        fn defaults(&self) -> Settings {
            defaults()
        }
        fn can_restart(&self) -> bool {
            self.rules.restart
        }
        fn restart(&mut self, s: &Settings) -> AppResult<()> {
            let mut st = self.st.lock().unwrap();
            st.restarts += 1;
            if (self.rules.crash)(s) {
                st.alive = false;
                return Err(AppError::Invalid("the engine exited while loading".into()));
            }
            st.alive = true;
            st.loaded = s.iter().filter(|(k, _)| START.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect();
            Ok(())
        }
        fn ask(&mut self, prompt: &str, s: &Settings) -> AppResult<Answer> {
            let mut st = self.st.lock().unwrap();
            if !st.alive {
                return Err(AppError::Invalid("connection refused".into()));
            }
            st.asked += 1;
            // What the engine really uses: its loaded start options and the request's own settings.
            let mut eff = st.loaded.clone();
            for (k, v) in s.iter().filter(|(k, _)| !START.contains(&k.as_str())) {
                eff.insert(k.clone(), v.clone());
            }
            if let Some((k, v)) = st.die_with
                && eff.get(k).map(String::as_str) == Some(v)
            {
                drop(st);
                panic!("Omnex closed during a test");
            }
            let (id, sample) = self.answers.get(prompt).cloned().expect("a built-in question");
            let pass = (self.rules.pass)(&eff, &id);
            Ok(Answer { text: if pass { sample } else { "I don't know.".into() }, ms: (self.rules.ms)(&eff), cut_off: false })
        }
        fn now_live(&mut self, s: &Settings) {
            self.st.lock().unwrap().published.push(s.clone());
        }
    }

    fn is(s: &Settings, k: &str, v: &str) -> bool {
        s.get(k).map(String::as_str) == Some(v)
    }

    const PLAIN: Rules = Rules { restart: true, crash: |_| false, pass: |_, _| true, ms: |_| 1000 };

    fn area(db: &Arc<Db>, f: Fake) -> SettingsArea<Arc<Db>> {
        SettingsArea::new(db.clone(), Box::new(f))
    }

    fn db() -> Arc<Db> {
        let db = Db::open_in_memory().unwrap();
        db.improve_init().unwrap();
        Arc::new(db)
    }

    fn env() -> Env {
        Env { home_ready: true, ..Default::default() }
    }

    fn one_round(db: &Db, areas: &Areas) -> Round {
        round(db, areas, &env(), 1_800_000_000_000, &AtomicBool::new(false), &|_| {}).unwrap()
    }

    fn settings_of(db: &Db) -> Settings {
        db.improve_state_get(LIVE).unwrap().map(|r| parse(&r).unwrap()).unwrap_or_default()
    }

    #[test]
    fn every_engine_lists_its_settings_and_safe_values() {
        let llama = allowed("llamacpp");
        let keys: Vec<&str> = llama.iter().map(|k| k.key).collect();
        assert_eq!(keys, ["context", "thinking", "gpu_layers", "batch"], "the four from the spec: context, thinking, offload, batch");
        assert!(llama.iter().filter(|k| k.key != "thinking").all(|k| k.restart), "llama.cpp start options need a restart");
        assert!(allowed("ollama").iter().all(|k| !k.restart), "Ollama takes every setting per request");
        assert!(allowed("lmstudio").is_empty() && allowed("anything").is_empty());
        assert_eq!(allowed("strata").len(), 4);
        for k in llama {
            assert!(k.values.len() >= 2, "{}", k.key);
        }
        assert!(safe("llamacpp", &defaults()).is_ok());
        let mut s = defaults();
        s.insert("context".into(), "1000000".into());
        assert!(safe("llamacpp", &s).is_err(), "outside the safe range");
        let mut s = defaults();
        s.insert("rope_scale".into(), "8".into());
        assert!(safe("llamacpp", &s).is_err(), "not a setting Improve may change");
        assert!(safe("lmstudio", &Settings::from([("thinking".into(), "off".into())])).is_err());
    }

    #[test]
    fn ideas_change_one_setting_one_step_and_skip_what_failed() {
        let db = db();
        let (f, _) = fake(PLAIN);
        let mut a = area(&db, f);
        let mut seen = HashSet::new();
        while let Some(i) = a.idea(&Worker::Home).unwrap() {
            let (b, n) = (parse(&i.before).unwrap(), parse(&i.after).unwrap());
            assert_eq!(b, defaults(), "every idea starts from the live settings");
            let diff: Vec<&String> = n.keys().filter(|k| b[*k] != n[*k]).collect();
            assert_eq!(diff.len(), 1, "one setting at a time: {}", i.title);
            let k = allowed("llamacpp").into_iter().find(|k| k.key == diff[0]).unwrap();
            let pos = |v: &str| k.values.iter().position(|x| *x == v).unwrap() as isize;
            assert_eq!((pos(&n[diff[0]]) - pos(&b[diff[0]])).abs(), 1, "one step: {}", i.title);
            assert!(i.files.is_empty() && !i.private);
            assert!(seen.insert(i.after.clone()), "never the same idea twice: {}", i.title);
            let id = db.improve_propose(Track::Settings, &i.title, &i.before, &i.after).unwrap();
            db.improve_finish(&id, Track::Settings, &super::super::Verdict::Drop("No clear gain".into())).unwrap();
        }
        // context 8K: 4K and 16K; thinking on: off; GPU layers all: 48; batch 512: 256 and 1024.
        assert_eq!(seen.len(), 6);
        assert!(seen.iter().any(|s| s.contains("\"16384\"")) && seen.iter().any(|s| s.contains("\"off\"")));

        // An engine Omnex can't restart only gets request settings.
        let db = self::db();
        let (f, _) = fake(Rules { restart: false, ..PLAIN });
        let mut a = area(&db, f);
        let i = a.idea(&Worker::Home).unwrap().unwrap();
        assert_eq!(i.title, "Thinking: on → off");
        let id = db.improve_propose(Track::Settings, &i.title, &i.before, &i.after).unwrap();
        db.improve_finish(&id, Track::Settings, &super::super::Verdict::Drop(STOPPED.into())).unwrap();
        assert!(a.idea(&Worker::Home).unwrap().is_some(), "a test cut off by Stop is tried again");
    }

    #[test]
    fn a_setting_that_crashes_the_engine_is_dropped_and_the_last_good_settings_come_back() {
        let db = db();
        let rules = Rules { crash: |s| is(s, "context", "16384"), ..PLAIN };
        let (f, st) = fake(rules);
        let areas = Areas::new(vec![Box::new(area(&db, f))]);
        let Round::Worked { id, state } = one_round(&db, &areas) else { panic!("a round ran") };
        assert_eq!(state, "dropped");
        let c = db.improve_get(&id).unwrap();
        assert_eq!(c.title, "Context: 8K → 16K");
        assert!(c.why.contains("crashed the engine") && c.why.contains("last good settings are back"), "{}", c.why);
        {
            let st = st.lock().unwrap();
            assert!(st.alive, "the engine runs again");
            assert!(is(&st.loaded, "context", "8192") && is(&st.loaded, "batch", "512"), "on the last good settings: {:?}", st.loaded);
            assert_eq!(st.restarts, 2, "one try, one restore");
        }
        assert!(db.improve_state_get(TRIAL).unwrap().unwrap_or_default().is_empty(), "no restore is pending");
        assert!(settings_of(&db).is_empty(), "nothing went live");
        // The loop goes on with another setting and never tries the crash again from here.
        let Round::Worked { id: next, .. } = one_round(&db, &areas) else { panic!() };
        assert_ne!(db.improve_get(&next).unwrap().title, "Context: 8K → 16K");
    }

    #[test]
    fn a_setting_that_is_faster_but_less_correct_is_dropped() {
        let db = db();
        let rules = Rules {
            restart: false,
            pass: |s, id| !(is(s, "thinking", "off") && ["find", "sum", "pens", "day"].iter().any(|w| id.contains(w))),
            ms: |s| if is(s, "thinking", "off") { 400 } else { 1000 },
            ..PLAIN
        };
        let (f, st) = fake(rules);
        let areas = Areas::new(vec![Box::new(area(&db, f))]);
        let Round::Worked { id, state } = one_round(&db, &areas) else { panic!() };
        let c = db.improve_get(&id).unwrap();
        assert_eq!((c.title.as_str(), state.as_str()), ("Thinking: on → off", "dropped"), "{}", c.why);
        assert!(c.proof.practice.broke >= 5 && c.proof.practice.new_ms < c.proof.practice.now_ms, "{:?}", c.proof);
        assert_eq!(c.proof.hidden.tests, 0, "a practice loss never reaches the hidden questions");
        assert!(settings_of(&db).is_empty());
        assert_eq!(st.lock().unwrap().published, vec![Settings::from([("thinking".into(), "on".into())])], "chats keep thinking on");
    }

    #[test]
    fn faster_with_the_same_score_goes_live_shows_the_gain_and_undo_puts_it_back() {
        let db = db();
        let rules = Rules { ms: |s| if is(s, "batch", "1024") { 700 } else { 1000 }, ..PLAIN };
        let (f, st) = fake(rules);
        let areas = Areas::new(vec![Box::new(area(&db, f))]);
        let mut kept = None;
        for _ in 0..6 {
            if let Round::Worked { id, state } = one_round(&db, &areas)
                && state == "live"
            {
                kept = Some(id);
                break;
            }
        }
        let c = db.improve_get(&kept.expect("the faster batch size was kept")).unwrap();
        assert_eq!(c.title, "Batch size: 512 → 1024");
        assert!(c.why.contains("less waiting") && c.why.contains("Hidden check"), "{}", c.why);
        assert_eq!((c.proof.practice.broke, c.proof.practice.fixed), (0, 0));
        assert!(c.proof.practice.tests >= 20 && c.proof.hidden.tests == 10, "{:?}", c.proof);
        assert!(is(&st.lock().unwrap().loaded, "batch", "1024"), "the engine runs the kept setting");
        assert!(is(&settings_of(&db), "batch", "1024"));
        let results: i64 = db.with_conn(|x| Ok(x.query_row("SELECT COUNT(*) FROM eval_results WHERE change_id = ?1", [&c.id], |r| r.get(0))?)).unwrap();
        assert_eq!(results, 2 * (c.proof.practice.tests + c.proof.hidden.tests) as i64, "every answer is stored on both sides");

        // The page's measured gain: +43% speed with the same score.
        let g = gain(&db.improve_live(Track::Settings).unwrap()).unwrap();
        assert_eq!((g.kept, g.score), (1, 0));
        assert!((g.speed_percent - 42.9).abs() < 0.1, "{g:?}");

        undo_change(&db, &areas, &c.id).unwrap();
        assert!(is(&st.lock().unwrap().loaded, "batch", "512"), "Undo restarts the engine with the old value");
        assert!(is(&settings_of(&db), "batch", "512"));
        assert!(gain(&db.improve_live(Track::Settings).unwrap()).is_none());
    }

    #[test]
    fn if_omnex_closes_mid_test_the_last_good_settings_come_back_on_the_next_start() {
        let db = db();
        let (f, st) = fake(PLAIN);
        st.lock().unwrap().die_with = Some(("context", "16384"));
        let areas = Areas::new(vec![Box::new(area(&db, f))]);
        let cut = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| one_round(&db, &areas)));
        assert!(cut.is_err(), "Omnex closed during the test");
        assert!(is(&st.lock().unwrap().loaded, "context", "16384"), "the engine was left on the test copy");
        assert!(!db.improve_state_get(TRIAL).unwrap().unwrap_or_default().is_empty(), "the marker says so");

        st.lock().unwrap().die_with = None;
        let mut next = area(&db, again(&st, PLAIN));
        next.ready().unwrap();
        assert!(is(&st.lock().unwrap().loaded, "context", "8192"), "the last good settings are back by themselves");
        assert!(db.improve_state_get(TRIAL).unwrap().unwrap_or_default().is_empty());
        let restarts = st.lock().unwrap().restarts;
        next.ready().unwrap();
        assert_eq!(st.lock().unwrap().restarts, restarts, "only once");
    }

    #[test]
    fn going_live_with_settings_that_fail_keeps_the_last_good_ones() {
        let db = db();
        let (f, st) = fake(Rules { crash: |s| is(s, "gpu_layers", "48"), ..PLAIN });
        let mut a = area(&db, f);
        let mut bad = defaults();
        bad.insert("gpu_layers".into(), "48".into());
        assert!(a.set_live(&to_json(&bad)).unwrap_err().to_string().contains("last good ones are back"));
        assert!(is(&st.lock().unwrap().loaded, "gpu_layers", "99") && st.lock().unwrap().alive);
        assert!(settings_of(&db).is_empty());

        let restarts = st.lock().unwrap().restarts;
        let mut unsafe_value = defaults();
        unsafe_value.insert("context".into(), "999999".into());
        assert!(a.set_live(&to_json(&unsafe_value)).is_err());
        assert!(a.set_live("not settings").is_err());
        assert_eq!(st.lock().unwrap().restarts, restarts, "an unsafe value never reaches the engine");

        let mut good = defaults();
        good.insert("thinking".into(), "off".into());
        a.set_live(&to_json(&good)).unwrap();
        assert_eq!(st.lock().unwrap().restarts, restarts, "a request setting needs no restart");
        assert_eq!(st.lock().unwrap().published.last(), Some(&good), "chats get the new value");
    }

    #[test]
    fn the_loop_cannot_edit_the_settings_rules_or_the_tests() {
        for f in ["src-tauri/src/evals.rs", "src-tauri/src/improve/settings.rs", "SRC-TAURI/src/Improve/Settings.rs"] {
            assert!(protected(f), "{f}");
        }
    }

    #[test]
    fn requests_and_replies_for_the_llama_cpp_server() {
        let off = Settings::from([("thinking".to_string(), "off".to_string())]);
        let b = llama_body("qwen", "2+2?", &off);
        assert_eq!(b["chat_template_kwargs"]["enable_thinking"], false);
        assert_eq!((b["cache_prompt"].as_bool(), b["stream"].as_bool()), (Some(false), Some(false)));
        assert_eq!(b["messages"][0]["content"], "2+2?");
        assert!(llama_body("qwen", "x", &defaults()).get("chat_template_kwargs").is_none(), "thinking on sends nothing extra");
        let (t, cut) = parse_reply(&json!({"choices": [{"message": {"content": "4"}, "finish_reason": "stop"}]}));
        assert_eq!((t.as_str(), cut), ("4", false));
        assert!(parse_reply(&json!({"choices": [{"message": {"content": "1 2 3"}, "finish_reason": "length"}]})).1, "cut off at the limit");
        assert_eq!(parse_reply(&json!({})).0, "");
        assert!(!chat_thinking_off("lmstudio"), "only the tuned server");
    }

    #[test]
    fn chats_use_the_live_thinking_setting_unless_they_pick_one() {
        use crate::providers::ChatRequest;
        let mut req = ChatRequest { model: "m".into(), system: None, messages: vec![], max_tokens: 0, session: None, thinking: String::new() };
        CHAT_THINKING_OFF.store(true, Ordering::SeqCst);
        let off = crate::providers::openai::body("llamacpp", &req);
        req.thinking = "high".into();
        let picked = crate::providers::openai::body("llamacpp", &req);
        req.thinking = String::new();
        let other = crate::providers::openai::body("lmstudio", &req);
        CHAT_THINKING_OFF.store(false, Ordering::SeqCst);
        assert_eq!(off["chat_template_kwargs"]["enable_thinking"], false);
        assert!(picked.get("chat_template_kwargs").is_none() && picked["reasoning_effort"] == "high", "the chat's own choice wins");
        assert!(other.get("chat_template_kwargs").is_none());
    }

    #[test]
    fn the_gain_adds_up_only_changes_in_use() {
        use super::super::{Change, Proof, Tally};
        let ch = |state: &str, now_ms, new_ms, fixed, broke| Change {
            id: "x".into(),
            track: "settings".into(),
            title: "t".into(),
            before: "{}".into(),
            after: "{}".into(),
            state: state.into(),
            why: String::new(),
            created_at: 0,
            proof: Proof { practice: Tally { tests: 20, fixed, broke, same: 20 - fixed - broke, now_ms, new_ms }, hidden: Tally::default() },
        };
        assert!(gain(&[]).is_none());
        let g = gain(&[ch("live", 1000, 800, 0, 0), ch("live", 1000, 800, 3, 1), ch("dropped", 1000, 100, 0, 0)]).unwrap();
        assert_eq!((g.kept, g.score), (2, 2));
        assert!((g.speed_percent - 56.3).abs() < 0.1, "1.25 x 1.25 = +56%: {g:?}");
    }
}
