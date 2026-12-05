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
    /// "me" (I sign in), "chrome" (Chrome's password manager), "manager" (1Password, Bitwardenâ€¦).
    pub sign_in: String,
    /// "ptt", "talk" or "off".
    pub voice: String,
    /// Browsing memory: off until the owner turns it on.
    pub memory: bool,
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
            voice: "ptt".into(),
            memory: false,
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
    let steps: Vec<Value> = t.steps.iter().enumerate().map(|(i, s)| json!({"n": i + 1, "action": s.action, "text": s.detail, "thought": s.thought, "ok": s.ok, "msg": s.msg, "url": s.url})).collect();
    json!({
        "id": t.id, "taskId": t.id, "goal": t.goal, "status": t.status, "tabId": t.tab_id, "source": t.source,
        "ai": {"provider": t.provider, "model": t.model}, "started": t.created, "updated": t.updated,
        "result": if t.status == "failed" { String::new() } else { t.result.clone() },
        "error": if t.status == "failed" { t.result.clone() } else { String::new() },
        "steps": steps, "pending": pending,
    })
}

/// Settings in the shape the extension reads (its own key names).
pub fn ext_settings() -> Value {
    let s = settings();
    json!({
        "mode": s.mode,
        "signinMethod": if s.sign_in == "me" { "self" } else { s.sign_in.as_str() },
        "passwordManager": "",
        "voice": if s.voice == "ptt" { "push" } else { s.voice.as_str() },
        "browsingMemory": s.memory,
        "blocked": safety::KINDS.iter().map(|(id, l)| json!({"id": id, "label": l})).collect::<Vec<_>>(),
        "allowedSites": s.allowed,
        "blockedSites": s.blocked,
        "codeTools": s.code_tools,
        "maxTasks": s.max_tasks,
        "ai": {"provider": s.provider, "model": s.model},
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
    /// SHA-256 of WebSocket pairing tokens.
    pub paired: Vec<String>,
}

pub fn dir() -> AppResult<PathBuf> {
    let app = app().ok_or_else(|| invalid("Omnex is still starting."))?;
    let d = crate::versions::data_dir(app.path()).map_err(|e| invalid(e.to_string()))?.join("chrome");
    std::fs::create_dir_all(&d).map_err(|e| invalid(e.to_string()))?;
    Ok(d)
}

fn load() -> Store {
    dir().ok().and_then(|d| std::fs::read_to_string(d.join("state.json")).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// Runs `f` on the store and saves it.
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
    if let Ok(d) = dir()
        && let Ok(t) = serde_json::to_string_pretty(&*s)
    {
        let tmp = d.join("state.json.tmp");
        if std::fs::write(&tmp, t).is_ok() {
            let _ = std::fs::rename(&tmp, d.join("state.json"));
        }
    }
    out
}

pub fn settings() -> Settings {
    with(|s| s.settings.clone())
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
            let st = with(|s| {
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
            with(|s| s.settings = next.clone());
            bridge::event("settings", json!(next));
            changed("settings", json!(next));
            Ok(json!(next))
        }
        "taskStart" => {
            let goal = s(&action, "goal");
            let source = if remote { "phone".to_string() } else { action.get("source").and_then(|x| x.as_str()).unwrap_or("app").to_string() };
            let t = engine::start(goal, &source, action.get("shortcutId").and_then(|x| x.as_str()).map(str::to_string), None)?;
            Ok(json!(t))
        }
        "taskDecide" => {
            engine::decide(&s(&action, "id"), action.get("allow").and_then(|x| x.as_bool()).unwrap_or(false), action.get("text").and_then(|x| x.as_str()).map(str::to_string))?;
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
        "pairCode" => {
            if remote {
                return Err(invalid("Pair the extension on the computer."));
            }
            Ok(json!({ "code": bridge::new_pair_code(), "port": bridge::PORT }))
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
