//! 5.11 Omnex in Chrome: the Omnex extension for Chrome, Edge, Brave, Arc, Opera and Vivaldi.
//!
//! - bridge.rs: one local server on 127.0.0.1:47319 for the extension (native messaging relay or a paired
//!   WebSocket) and the Code-session MCP relay; `omnex.exe --chrome-host` and `--chrome-mcp` modes.
//! - engine.rs: browser tasks (Claude or ChatGPT one step at a time), approvals, schedules, page watching.
//! - assist.rs: everything the side panel asks for (page tools, writing help, saving, highlights, voice).
//! - install.rs: copying the extension and registering the native host with every browser.
//! - safety.rs: rules that hold whatever the AI says.
//!
//! State lives in `<data>/chrome/state.json` and never syncs. The design: docs/superpowers/specs/2026-12-05-omnex-in-chrome-design.md.

pub mod assist;
pub mod bridge;
pub mod engine;
pub mod install;
pub mod safety;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};

pub const EXT_ID: &str = "kacaoaagbkmjanognjoohlbjebfchnlm";
pub const HOST_NAME: &str = "com.omnex.bridge";
pub const EVENT: &str = "omnex://chrome";

static APP: OnceLock<AppHandle> = OnceLock::new();
static STORE: Mutex<Option<Store>> = Mutex::new(None);

pub fn invalid(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

pub fn app() -> Option<&'static AppHandle> {
    APP.get()
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// "native" (default) or "ws".
    pub mode: String,
    /// Only Claude or ChatGPT drive the browser (safety::PROVIDERS).
    pub provider: String,
    pub model: String,
    /// "me" (I sign in), "chrome" (Chrome's password manager), "manager" (1Password, Bitwarden…).
    pub sign_in: String,
    /// 5.12 (BRW-27): the password manager's fill shortcut (shown on the sign-in card), e.g. Ctrl+Shift+L.
    pub password_manager: String,
    /// 5.12 (BRW-01): private details on pages (emails, phone numbers…): "redact" (default) swaps them for
    /// placeholders before the AI sees them; "allow" sends them as they are.
    pub privacy: String,
    /// 5.12 (BRW-31): close the tabs a task opened when it ends.
    pub close_tabs: bool,
    /// "ptt", "talk" or "off".
    pub voice: String,
    /// Browsing memory: off until the owner turns it on.
    pub memory: bool,
    /// 5.14 (N189): Learn from pages I read. Off until the owner turns it on.
    pub learn_pages: bool,
    /// "listed" (only sites I list, the default) or "all" (every site except blocked ones).
    pub learn_scope: String,
    /// The sites to learn from when the scope is "listed".
    pub learn_sites: Vec<String>,
    /// Sites allowed one by one out of the blocked kinds.
    pub allowed: Vec<String>,
    /// Extra sites the owner blocked.
    pub blocked: Vec<String>,
    pub max_tasks: u32,
    /// Code sessions get the browser tools (a connector in Skills and connectors, too).
    pub code_tools: bool,
    /// Form-fill profile (never passwords or card numbers).
    pub profile: Value,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            mode: "native".into(),
            provider: "claude-cli".into(),
            model: "sonnet".into(),
            sign_in: "me".into(),
            password_manager: String::new(),
            privacy: "redact".into(),
            close_tabs: true,
            voice: "ptt".into(),
            memory: false,
            learn_pages: false,
            learn_scope: "listed".into(),
            learn_sites: vec![],
            allowed: vec![],
            blocked: vec![],
            max_tasks: 4,
            code_tools: true,
            profile: json!({}),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcut {
    pub id: String,
    pub name: String,
    /// What to do, in plain words (also the task goal).
    pub goal: String,
    /// Recorded steps: {kind, label, text?, url?}. Given to the AI as the plan to follow.
    pub steps: Vec<Value>,
    /// Other shortcuts run first, in order (chaining).
    pub chain: Vec<String>,
    pub created: i64,
    /// 5.12 (BRW-17): the slash word ("invoice" for /invoice), without the slash.
    pub trigger: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Schedule {
    pub id: String,
    pub name: String,
    pub goal: String,
    pub shortcut_id: Option<String>,
    pub when: crate::routine::When,
    pub enabled: bool,
    pub last_run: i64,
    /// "" (use `when`), "hourly" or "once" (at `once_at`).
    pub repeat: String,
    pub once_at: i64,
}

impl Default for Schedule {
    fn default() -> Self {
        Schedule { id: String::new(), name: String::new(), goal: String::new(), shortcut_id: None, when: crate::routine::When { every: "daily".into(), at: "09:00".into(), weekday: 0 }, enabled: true, last_run: 0, repeat: String::new(), once_at: 0 }
    }
}

/// A task in the shape the extension's side panel reads (extension/sidepanel.js).
pub fn ext_task(t: &Task) -> Value {
    let pending = t.pending.as_ref().map(|p| {
        json!({
            "kind": p.kind, "text": p.text, "reason": p.text, "question": if p.kind == "ask" { p.text.clone() } else { String::new() },
            "item": p.item, "total": p.total, "cardLast4": p.card, "site": p.host,
            "method": if p.kind == "signin" { settings().sign_in } else { String::new() },
        })
    });
    // 5.12 (BRW-23): `shot` is the screenshot's file name; the panel fetches it with task.shot.
    let steps: Vec<Value> = t.steps.iter().enumerate().map(|(i, s)| json!({"n": i + 1, "action": s.action, "text": s.detail, "thought": s.thought, "ok": s.ok, "msg": s.msg, "url": s.url, "shot": s.shot})).collect();
    json!({
        "id": t.id, "taskId": t.id, "goal": t.goal, "status": t.status, "tabId": t.tab_id, "source": t.source,
        "ai": {"provider": t.provider, "model": t.model}, "started": t.created, "updated": t.updated,
        "result": if t.status == "failed" { String::new() } else { t.result.clone() },
        "error": if t.status == "failed" { t.result.clone() } else { String::new() },
        "steps": steps, "pending": pending,
    })
}

/// 5.14 (N189): "listed" unless "all", and the listed sites as plain hosts without repeats.
pub fn tidy_learn(s: &mut Settings) {
    if s.learn_scope != "all" {
        s.learn_scope = "listed".into();
    }
    let mut sites: Vec<String> = Vec::new();
    for h in s.learn_sites.iter().map(|h| safety::host_of(h)) {
        if !h.is_empty() && !sites.contains(&h) {
            sites.push(h);
        }
    }
    sites.truncate(200);
    s.learn_sites = sites;
}

/// Settings in the shape the extension reads (its own key names).
pub fn ext_settings() -> Value {
    let s = settings();
    json!({
        "mode": s.mode,
        "signinMethod": if s.sign_in == "me" { "self" } else { s.sign_in.as_str() },
        "passwordManager": s.password_manager,
        "privacy": s.privacy,
        "voice": if s.voice == "ptt" { "push" } else { s.voice.as_str() },
        "browsingMemory": s.memory,
        "learnPages": s.learn_pages,
        "learnScope": s.learn_scope,
        "learnSites": s.learn_sites,
        "learnNever": crate::learn::never_lists(),
        "blocked": safety::KINDS.iter().map(|(id, l)| json!({"id": id, "label": l})).collect::<Vec<_>>(),
        "allowedSites": s.allowed,
        "blockedSites": s.blocked,
        "codeTools": s.code_tools,
        "maxTasks": s.max_tasks,
        "ai": {"provider": s.provider, "model": s.model},
    })
}

/// 5.12 (BRW-18): a schedule in the shape the side panel reads (repeat, time, at, enabled).
pub fn ext_schedule(x: &Schedule) -> Value {
    let repeat = if x.repeat.is_empty() { x.when.every.clone() } else { x.repeat.clone() };
    let at = (x.repeat == "once" && x.once_at > 0).then(|| chrono::DateTime::from_timestamp_millis(x.once_at).map(|d| d.to_rfc3339())).flatten();
    json!({
        "id": x.id, "name": x.name, "goal": x.goal, "shortcutId": x.shortcut_id, "enabled": x.enabled, "lastRun": x.last_run,
        "repeat": repeat, "time": if x.repeat.is_empty() { x.when.at.clone() } else { String::new() }, "weekday": x.when.weekday, "at": at,
    })
}

/// 5.12 (BRW-18): a watch in the shape the side panel reads (everyMinutes; never the stored page text).
pub fn ext_watch(w: &Watch) -> Value {
    json!({
        "id": w.id, "name": w.name, "url": w.url, "selector": w.selector, "everyMinutes": w.every_min, "enabled": w.enabled,
        "lastCheck": w.last_check, "lastChange": w.last_change,
    })
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Watch {
    pub id: String,
    pub name: String,
    pub url: String,
    /// Optional: only this part of the page (CSS selector).
    pub selector: String,
    pub every_min: u32,
    pub enabled: bool,
    pub last_check: i64,
    pub last_hash: String,
    pub last_text: String,
    pub last_change: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Highlight {
    pub id: String,
    pub url: String,
    pub title: String,
    pub text: String,
    pub note: String,
    pub color: String,
    pub anchor: Value,
    pub at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Step {
    pub at: i64,
    pub thought: String,
    pub action: String,
    pub detail: String,
    pub ok: bool,
    pub msg: String,
    pub url: String,
    /// File name of a screenshot in <data>/chrome/shots/<task>/ (when one was taken).
    pub shot: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Pending {
    /// "risky", "buy", "signin", "blocked" or "ask".
    pub kind: String,
    pub text: String,
    pub item: String,
    pub total: String,
    pub card: String,
    pub host: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Task {
    pub id: String,
    pub goal: String,
    /// "panel", "chat", "code", "automation", "phone", "schedule".
    pub source: String,
    /// "queued", "running", "waiting", "done", "failed", "stopped".
    pub status: String,
    pub steps: Vec<Step>,
    pub pending: Option<Pending>,
    pub tab_id: Option<i64>,
    pub provider: String,
    pub model: String,
    pub shortcut_id: Option<String>,
    pub result: String,
    pub created: i64,
    pub updated: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Store {
    pub settings: Settings,
    pub shortcuts: Vec<Shortcut>,
    pub schedules: Vec<Schedule>,
    pub watches: Vec<Watch>,
    pub highlights: Vec<Highlight>,
    pub tasks: Vec<Task>,
    /// SHA-256 of WebSocket pairing tokens (before 5.12; moved into `pairs` on load).
    pub paired: Vec<String>,
    /// 5.12 (BRW-20): paired WebSocket tokens with when they were made, so they expire and can be revoked.
    pub pairs: Vec<Pair>,
    /// 5.12 (BRW-40): the browser that connected last ("edge", "chrome"…), opened when a task needs one.
    pub last_browser: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Pair {
    pub hash: String,
    pub created: i64,
}

pub fn dir() -> AppResult<PathBuf> {
    let app = app().ok_or_else(|| invalid("Omnex is still starting."))?;
    let d = crate::versions::data_dir(app.path()).map_err(|e| invalid(e.to_string()))?.join("chrome");
    std::fs::create_dir_all(&d).map_err(|e| invalid(e.to_string()))?;
    Ok(d)
}

fn load() -> Store {
    let mut s: Store = dir().ok().and_then(|d| std::fs::read_to_string(d.join("state.json")).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    migrate(&mut s, now_ms());
    s
}

/// Older stores: pairing tokens without a date start their 90 days now.
fn migrate(s: &mut Store, now: i64) {
    for h in s.paired.drain(..) {
        if !s.pairs.iter().any(|p| p.hash == h) {
            s.pairs.push(Pair { hash: h, created: now });
        }
    }
}

/// Runs `f` on the store and saves it (soon, in the background).
pub fn with<T>(f: impl FnOnce(&mut Store) -> T) -> T {
    let mut g = STORE.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        *g = Some(load());
    }
    let s = g.as_mut().expect("store loaded");
    let out = f(s);
    // Keep the last 200 tasks.
    if s.tasks.len() > 200 {
        let cut = s.tasks.len() - 200;
        s.tasks.drain(0..cut);
    }
    drop(g);
    save_soon();
    out
}

/// 5.12 (BRW-16): reads the store without writing it (the phone polls `state` every few seconds).
pub fn read<T>(f: impl FnOnce(&Store) -> T) -> T {
    let mut g = STORE.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        *g = Some(load());
    }
    f(g.as_ref().expect("store loaded"))
}

static DIRTY: AtomicBool = AtomicBool::new(false);
static SAVER: AtomicBool = AtomicBool::new(false);

/// 5.12 (BRW-16): changes are written at most every 400 ms, in one compact file, off the caller's thread.
fn save_soon() {
    DIRTY.store(true, Ordering::SeqCst);
    if app().is_none() || SAVER.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_millis(400));
        if DIRTY.swap(false, Ordering::SeqCst) {
            save_now();
            continue;
        }
        SAVER.store(false, Ordering::SeqCst);
        // A change that landed between the check and the reset still gets saved.
        if !DIRTY.load(Ordering::SeqCst) || SAVER.swap(true, Ordering::SeqCst) {
            break;
        }
    });
}

fn save_now() {
    let text = read(|s| serde_json::to_string(s).ok());
    if let (Ok(d), Some(t)) = (dir(), text) {
        let tmp = d.join("state.json.tmp");
        if std::fs::write(&tmp, t).is_ok() {
            let _ = std::fs::rename(&tmp, d.join("state.json"));
        }
    }
}

pub fn settings() -> Settings {
    read(|s| s.settings.clone())
}

/// 5.12 (BRW-01): text on its way to the browser AI. With Private details on "redact" (and the privacy
/// firewall on), emails, phone numbers and the like become placeholders; returns the text and whether the
/// owner allowed sending private details as they are.
pub fn ai_text(red: &mut safety::Redactor, text: &str) -> (String, bool) {
    if settings().privacy == "allow" {
        return (text.to_string(), true);
    }
    let firewall = app().map(|a| crate::gateway::firewall_on(&a.state::<crate::storage::Db>())).unwrap_or(true);
    if !firewall {
        return (text.to_string(), false);
    }
    (red.protect(text), false)
}

/// Tells the Omnex window and the extension that something changed.
pub fn changed(what: &str, data: Value) {
    if let Some(a) = app() {
        let _ = a.emit(EVENT, json!({ "what": what, "data": data }));
    }
    if what == "task"
        && let Ok(t) = serde_json::from_value::<Task>(data.clone())
    {
        bridge::event("task.update", json!({ "task": ext_task(&t) }));
    }
    if what == "settings" {
        bridge::event("settings.changed", ext_settings());
    }
}

/// Starts the local server, the schedule and watch loop, and refreshes the installed extension folder.
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    with(|s| {
        for t in s.tasks.iter_mut() {
            if ["queued", "running", "waiting"].contains(&t.status.as_str()) {
                t.status = "stopped".into();
                t.pending = None;
                t.result = "Omnex closed while this task ran.".into();
            }
        }
    });
    bridge::start();
    engine::start_ticker();
    install::refresh_quietly();
}

fn arr<T: for<'de> Deserialize<'de>>(v: &Value, key: &str) -> AppResult<T> {
    serde_json::from_value(v.get(key).cloned().unwrap_or(Value::Null)).map_err(|e| invalid(format!("Bad {key}: {e}")))
}

fn s(v: &Value, key: &str) -> String {
    v.get(key).and_then(|x| x.as_str()).unwrap_or("").trim().to_string()
}

/// Everything the Omnex window and the phone can ask for. `remote` is true for the phone link.
pub async fn dispatch(action: Value, remote: bool) -> AppResult<Value> {
    let kind = s(&action, "type");
    match kind.as_str() {
        "state" => {
            let st = read(|s| {
                let mut tasks = s.tasks.clone();
                tasks.reverse();
                json!({
                    "settings": s.settings, "shortcuts": s.shortcuts, "schedules": s.schedules, "watches": s.watches,
                    "highlights": s.highlights.len(), "tasks": tasks.into_iter().take(60).collect::<Vec<_>>(),
                })
            });
            let mut st = st;
            st["browsers"] = json!(bridge::browsers());
            st["kinds"] = json!(safety::KINDS.iter().map(|(id, l)| json!({"id": id, "label": l})).collect::<Vec<_>>());
            st["install"] = install::status();
            st["port"] = json!(bridge::PORT);
            Ok(st)
        }
        "settingsSet" => {
            if remote {
                return Err(invalid("Change browser settings on the computer."));
            }
            let mut next: Settings = arr(&action, "settings")?;
            if !safety::PROVIDERS.contains(&next.provider.as_str()) {
                return Err(invalid("Only Claude or ChatGPT can drive the browser."));
            }
            next.max_tasks = next.max_tasks.clamp(1, 12);
            next.allowed = next.allowed.iter().map(|h| safety::host_of(h)).filter(|h| !h.is_empty()).collect();
            next.blocked = next.blocked.iter().map(|h| safety::host_of(h)).filter(|h| !h.is_empty()).collect();
            if next.privacy != "allow" {
                next.privacy = "redact".into();
            }
            next.password_manager = next.password_manager.trim().chars().take(40).collect();
            tidy_learn(&mut next);
            with(|s| s.settings = next.clone());
            // 5.12 (BRW-26): only the extension-shaped settings.changed event reaches the extension.
            changed("settings", json!(next));
            Ok(json!(next))
        }
        "taskStart" => {
            let goal = s(&action, "goal");
            let source = if remote { "phone".to_string() } else { action.get("source").and_then(|x| x.as_str()).unwrap_or("app").to_string() };
            let t = engine::start(goal, &source, action.get("shortcutId").and_then(|x| x.as_str()).map(str::to_string), None, None)?;
            Ok(json!(t))
        }
        "taskDecide" => {
            engine::decide(&s(&action, "id"), action.get("allow").and_then(|x| x.as_bool()).unwrap_or(false), action.get("text").and_then(|x| x.as_str()).map(str::to_string), remote)?;
            Ok(json!({"ok": true}))
        }
        "taskStop" => {
            engine::stop(&s(&action, "id"));
            Ok(json!({"ok": true}))
        }
        "taskClear" => {
            with(|s| s.tasks.retain(|t| ["queued", "running", "waiting"].contains(&t.status.as_str())));
            changed("tasks", json!(null));
            Ok(json!({"ok": true}))
        }
        "shortcutSave" => Ok(json!(assist::shortcut_save(arr(&action, "shortcut")?)?)),
        "shortcutDelete" => {
            let id = s(&action, "id");
            with(|s| s.shortcuts.retain(|x| x.id != id));
            changed("shortcuts", json!(null));
            Ok(json!({"ok": true}))
        }
        "scheduleSave" => Ok(json!(assist::schedule_save(arr(&action, "schedule")?)?)),
        // 5.12 (BRW-18): turning a schedule on or off never re-checks its time (a fired one-time schedule).
        "scheduleEnable" => {
            let id = s(&action, "id");
            let on = action.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false);
            let found = with(|s| s.schedules.iter_mut().find(|x| x.id == id).map(|x| x.enabled = on).is_some());
            if !found {
                return Err(invalid("That schedule is gone."));
            }
            changed("schedules", json!(null));
            Ok(json!({"ok": true}))
        }
        "scheduleDelete" => {
            let id = s(&action, "id");
            with(|s| s.schedules.retain(|x| x.id != id));
            changed("schedules", json!(null));
            Ok(json!({"ok": true}))
        }
        "watchSave" => Ok(json!(assist::watch_save(arr(&action, "watch")?)?)),
        "watchDelete" => {
            let id = s(&action, "id");
            with(|s| s.watches.retain(|x| x.id != id));
            changed("watches", json!(null));
            Ok(json!({"ok": true}))
        }
        "siteAllow" => {
            // 5.12 (BRW-39): browser settings stay on the computer.
            if remote {
                return Err(invalid("Allow sites on the computer."));
            }
            let h = safety::host_of(&s(&action, "host"));
            with(|s| {
                if !h.is_empty() && !s.settings.allowed.contains(&h) {
                    s.settings.allowed.push(h.clone());
                }
                s.settings.blocked.retain(|b| *b != h);
            });
            changed("settings", json!(settings()));
            Ok(json!({"ok": true}))
        }
        // 5.14 (N189): pages learned from browsing, and Forget. Browsing stays on the computer.
        "learned" => {
            if remote {
                return Err(invalid("See learned pages on the computer."));
            }
            let app = app().ok_or_else(|| invalid("Omnex is still starting."))?;
            Ok(json!(app.state::<crate::storage::Db>().learned()?))
        }
        "learnForget" => {
            if remote {
                return Err(invalid("Forget learned pages on the computer."));
            }
            let app = app().ok_or_else(|| invalid("Omnex is still starting."))?;
            let n = app.state::<crate::storage::Db>().learn_forget(&crate::learn::forget_from(&action)?)?;
            changed("learned", json!(null));
            Ok(json!({ "removed": n }))
        }
        "pairCode" => {
            if remote {
                return Err(invalid("Pair the extension on the computer."));
            }
            Ok(json!({ "code": bridge::new_pair_code(), "port": bridge::PORT }))
        }
        // 5.12 (BRW-20): forget every paired WebSocket browser and drop their links.
        "unpairAll" => {
            if remote {
                return Err(invalid("Unpair browsers on the computer."));
            }
            let n = with(|s| {
                let n = s.pairs.len() + s.paired.len();
                s.pairs.clear();
                s.paired.clear();
                n
            });
            bridge::drop_ws();
            Ok(json!({ "ok": true, "removed": n }))
        }
        "install" => {
            if remote {
                return Err(invalid("Install the extension on the computer."));
            }
            install::install(action.get("browser").and_then(|x| x.as_str()))
        }
        "openBrowser" => {
            if remote {
                return Err(invalid("Open the browser on the computer."));
            }
            install::open_browser(action.get("browser").and_then(|x| x.as_str()))
        }
        "openFolder" => {
            if remote {
                return Err(invalid("Open the folder on the computer."));
            }
            let p = install::ext_dir()?;
            let _ = std::process::Command::new(if cfg!(windows) { "explorer" } else { "open" }).arg(&p).spawn();
            Ok(json!({ "path": p }))
        }
        "shot" => {
            // A screenshot from a task's log, as a data URL for the window.
            let task = s(&action, "task");
            let name = s(&action, "name");
            if task.contains(['/', '\\', '.']) || name.contains(['/', '\\']) || name.contains("..") {
                return Err(invalid("Bad screenshot name."));
            }
            let b = std::fs::read(dir()?.join("shots").join(task).join(name)).map_err(|e| invalid(e.to_string()))?;
            use base64::Engine;
            Ok(json!({ "url": format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)) }))
        }
        _ => Err(invalid(format!("Unknown browser action {kind}."))),
    }
}

#[tauri::command]
pub async fn chrome_call(action: Value) -> AppResult<Value> {
    dispatch(action, false).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedules_and_watches_reach_the_panel_in_its_shape() {
        let daily = Schedule { id: "a".into(), goal: "g".into(), when: crate::routine::When { every: "weekdays".into(), at: "07:30".into(), weekday: 0 }, ..Default::default() };
        let v = ext_schedule(&daily);
        assert_eq!(v["repeat"], "weekdays");
        assert_eq!(v["time"], "07:30");
        let once = Schedule { repeat: "once".into(), once_at: 1_900_000_000_000, ..Default::default() };
        let v = ext_schedule(&once);
        assert_eq!(v["repeat"], "once");
        assert!(v["at"].as_str().unwrap().starts_with("2030-"));
        let w = Watch { every_min: 15, last_text: "secret page text".into(), ..Default::default() };
        let v = ext_watch(&w);
        assert_eq!(v["everyMinutes"], 15);
        assert!(v.get("lastText").is_none());
    }

    #[test]
    fn old_pairing_tokens_get_a_date_and_new_fields_have_defaults() {
        let mut s: Store = serde_json::from_value(json!({"paired": ["abc"], "shortcuts": [{"id": "1", "name": "x", "trigger": "invoice"}]})).unwrap();
        migrate(&mut s, 42);
        assert_eq!(s.pairs, vec![Pair { hash: "abc".into(), created: 42 }]);
        assert!(s.paired.is_empty());
        assert_eq!(s.shortcuts[0].trigger, "invoice");
        assert_eq!(s.settings.privacy, "redact");
        assert!(s.settings.close_tabs);
        assert!(!s.settings.learn_pages, "N189: Learn from pages I read starts off");
        assert_eq!(s.settings.learn_scope, "listed", "and only on sites the owner lists");
    }

    #[test]
    fn learn_settings_are_tidied() {
        let mut s = Settings { learn_scope: "everything!".into(), learn_sites: vec!["https://www.Docs.rs/serde".into(), "docs.rs".into(), " ".into(), "tauri.app".into()], ..Default::default() };
        tidy_learn(&mut s);
        assert_eq!(s.learn_scope, "listed");
        assert_eq!(s.learn_sites, vec!["docs.rs", "tauri.app"]);
        s.learn_scope = "all".into();
        tidy_learn(&mut s);
        assert_eq!(s.learn_scope, "all");
    }
}
