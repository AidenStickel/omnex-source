//! Omnex Mobile (release 5.2), the desktop half.
//!
//! The Android app signs in to the same sync server and writes a row to the
//! synced `phone_requests` table. It never writes tasks directly: one computer
//! the owner marks as the phone's host turns each new request into a normal
//! automation task through `task_create`, so every check (project, model,
//! limits, budget, dry run, offline switch) still applies and only one
//! computer ever runs it. The task, its attempts and the answer then sync back
//! to the phone like any other row.
//!
//! 5.4 (Omnex Mobile 2.0) adds two more request kinds for when the phone is
//! not on the live link (link.rs): `chat` (a relayed chat turn; the answer
//! syncs back as a normal message) and `control` (pause automation, approve a
//! task, start a local server...). The host also publishes a status snapshot
//! (`mobile.pcStatus`) and statistics (`mobile.stats`) as synced settings.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

use crate::automation::NewTask;
use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

/// N206: (id, kind, provider, model, created_at) of a relayed request past the 10-minute mark.
type OldRelay = (String, String, Option<String>, Option<String>, i64);

/// Device-local (the `device.` prefix never syncs), so only this computer hosts.
pub const HOST_SETTING: &str = "device.mobileHost";
const MAX_PER_PASS: i64 = 20;
/// 5.12 (SRV-27): relayed chats and controls older than this are never run.
const RELAY_MAX_AGE_MS: i64 = 10 * 60_000;

#[derive(Debug, Clone)]
struct Request {
    id: String,
    payload: Option<String>,
    title: String,
    prompt: String,
    project_id: Option<String>,
    conversation_id: Option<String>,
    provider_id: Option<String>,
    model: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileStatus {
    pub host: bool,
    pub waiting: i64,
    pub accepted: i64,
    pub rejected: i64,
    pub last_at: Option<i64>,
    pub automation_on: bool,
    pub dry_run: bool,
}

fn blank(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// "provider::model" → (provider, model).
fn split_model(v: &str) -> Option<(String, String)> {
    let (p, m) = v.split_once("::")?;
    (!p.is_empty() && !m.is_empty() && !crate::providers::is_removed(p)).then(|| (p.to_string(), m.to_string()))
}

/// Title shown in the task list: the phone's title, or the prompt's first line.
pub fn title_for(title: &str, prompt: &str) -> String {
    let t = title.trim();
    if !t.is_empty() {
        return t.chars().take(200).collect();
    }
    let first = prompt.trim().lines().next().unwrap_or("").trim();
    let short: String = first.chars().take(60).collect();
    if first.chars().count() > 60 { format!("Phone: {short}…") } else { format!("Phone: {short}") }
}

impl Db {
    pub fn mobile_is_host(&self) -> bool {
        self.setting_get(HOST_SETTING).ok().flatten().as_deref() == Some("1")
    }

    /// 5.12 (SRV-27): chats and controls the phone queued while no host was on expire after
    /// `RELAY_MAX_AGE_MS`, so a stale "automation on" or "Allow" never runs days later.
    /// N206: a question for the home AI may wait up to 12 hours for the PC to wake (home_queue::relay_stale).
    pub fn mobile_expire_stale(&self, now: i64) -> AppResult<usize> {
        let device = self.device_id();
        let old: Vec<OldRelay> = self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, kind, provider_id, model, created_at FROM phone_requests WHERE state = 'new' AND kind IN ('chat', 'control') AND created_at < ?1")?;
            let rows = st.query_map([now - RELAY_MAX_AGE_MS], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;
        let mut n = 0;
        for (id, kind, provider, model, at) in old {
            let home = kind == "chat" && crate::home_queue::is_home(self, provider.as_deref().unwrap_or(""), model.as_deref().unwrap_or(""));
            if !crate::home_queue::relay_stale(&kind, home, now - at, RELAY_MAX_AGE_MS) {
                continue;
            }
            let why = if home {
                "Expired: your PC wasn't on to answer within 12 hours. Send it again if you still want it."
            } else {
                "Expired: no computer was on to run it within 10 minutes. Send it again if you still want it."
            };
            n += self.with_conn(|c| {
                Ok(c.execute(
                    "UPDATE phone_requests SET state = 'rejected', result = '{}', reason = ?1, handled_by = ?2, updated_at = ?3 WHERE id = ?4 AND state = 'new'",
                    params![why, device, now, id],
                )?)
            })?;
        }
        Ok(n)
    }

    fn mobile_pending(&self, kind: &str) -> AppResult<Vec<Request>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, title, prompt, project_id, conversation_id, provider_id, model, kind, payload FROM phone_requests
                 WHERE state = 'new' AND kind = ?2 ORDER BY created_at LIMIT ?1",
            )?;
            let rows = st
                .query_map(params![MAX_PER_PASS, kind], |r| {
                    Ok(Request {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        prompt: r.get(2)?,
                        project_id: r.get(3)?,
                        conversation_id: r.get(4)?,
                        provider_id: r.get(5)?,
                        model: r.get(6)?,
                        payload: r.get(8)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Picks the model: the phone's choice, else the project's default model,
    /// else the model of the project's most recent conversation, else the local smart model (Argus → Mind).
    /// Smart pick and the removed Mock AI never reach a task: they become the local smart model.
    fn mobile_model(&self, project_id: &str, req: &Request) -> Option<(String, String)> {
        let found = if let (Some(p), Some(m)) = (blank(req.provider_id.clone()), blank(req.model.clone())) {
            Some((p, m))
        } else {
            self.with_conn(|c| {
                let default: Option<String> = c.query_row("SELECT default_model FROM projects WHERE id = ?1", [project_id], |r| r.get(0)).optional()?.flatten();
                if let Some(pm) = default.as_deref().and_then(split_model) {
                    return Ok(Some(pm));
                }
                Ok(c.query_row(
                    "SELECT provider_id, model FROM conversations WHERE project_id = ?1 AND provider_id NOT IN ('mock', 'smart') ORDER BY updated_at DESC LIMIT 1",
                    [project_id],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                )
                .optional()?)
            })
            .ok()
            .flatten()
        };
        let (p, m) = found.filter(|(p, _)| !crate::providers::is_removed(p)).unwrap_or_else(|| (crate::providers::SMART_PICK_PROVIDER.into(), "local".into()));
        Some(crate::providers::resolve_smart(&p, &m, |k| self.setting_get(k).ok().flatten(), true))
    }

    fn mobile_finish(&self, id: &str, state: &str, task_id: Option<&str>, reason: Option<&str>) -> AppResult<()> {
        let device = self.device_id();
        self.with_conn(|c| {
            c.execute(
                "UPDATE phone_requests SET state = ?2, task_id = ?3, reason = ?4, handled_by = ?5, updated_at = ?6 WHERE id = ?1 AND state = 'new'",
                params![id, state, task_id, reason, device, now_ms()],
            )?;
            Ok(())
        })
    }

    /// Turns new phone requests into tasks. Does nothing unless this computer
    /// is the phone's host. Returns how many requests were handled.
    pub fn mobile_accept(&self) -> AppResult<usize> {
        if !self.mobile_is_host() {
            return Ok(0);
        }
        let mut handled = 0;
        for req in self.mobile_pending("task")? {
            let project_id = blank(req.project_id.clone()).unwrap_or_else(|| "default".to_string());
            let result = match self.mobile_model(&project_id, &req) {
                None => Err(AppError::Invalid("Choose a model on the phone, or set a default model for the project.".into())),
                Some((provider_id, model)) => self.task_create(&NewTask {
                    idempotency_key: format!("phone:{}", req.id),
                    project_id,
                    conversation_id: blank(req.conversation_id.clone()),
                    title: title_for(&req.title, &req.prompt),
                    prompt: req.prompt.clone(),
                    provider_id,
                    model,
                    priority: 1,
                    // The global dry-run switch and the automation on/off switch still apply.
                    dry_run: false,
                    max_attempts: 3,
                    max_continuations: 2,
                    verify_contains: None,
                    verify_regex: None,
                    verify_files: None,
                    depends_on: Vec::new(),
                    run_at: 0,
                    recurrence: None,
                    requires_approval: false,
                    checkpoint_to_memory: false,
                }),
            };
            match result {
                Ok(task) => {
                    self.mobile_finish(&req.id, "accepted", Some(&task.id), None)?;
                    self.audit("mobile.accepted", &format!("{} → task {}", req.id, task.id))?;
                }
                Err(e) => {
                    let reason = e.to_string();
                    self.mobile_finish(&req.id, "rejected", None, Some(&reason))?;
                    self.audit("mobile.rejected", &format!("{}: {reason}", req.id))?;
                }
            }
            handled += 1;
        }
        Ok(handled)
    }

    pub fn mobile_status(&self) -> AppResult<MobileStatus> {
        let (waiting, accepted, rejected, last_at) = self.with_conn(|c| {
            let n = |s: &str| c.query_row("SELECT COUNT(*) FROM phone_requests WHERE state = ?1", [s], |r| r.get::<_, i64>(0));
            let last: Option<i64> = c.query_row("SELECT MAX(created_at) FROM phone_requests", [], |r| r.get(0))?;
            Ok((n("new")?, n("accepted")?, n("rejected")?, last))
        })?;
        Ok(MobileStatus {
            host: self.mobile_is_host(),
            waiting,
            accepted,
            rejected,
            last_at,
            automation_on: crate::automation::enabled(self),
            dry_run: crate::automation::global_dry_run(self),
        })
    }
}

// ---------------------------------------------------------------- 5.4 Mobile 2.0

impl Db {
    fn mobile_result(&self, id: &str, state: &str, result: &Value, reason: Option<&str>) -> AppResult<()> {
        let device = self.device_id();
        self.with_conn(|c| {
            c.execute(
                "UPDATE phone_requests SET state = ?2, result = ?3, reason = ?4, handled_by = ?5, updated_at = ?6 WHERE id = ?1",
                params![id, state, result.to_string(), reason, device, now_ms()],
            )?;
            Ok(())
        })
    }
}

pub fn device_name() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "This computer".into())
}

/// Uses an existing conversation, or starts one in the project (General by default).
pub fn ensure_conversation(app: &AppHandle, id: Option<&str>, project: Option<&str>, provider_id: &str, model: &str) -> AppResult<String> {
    let db = app.state::<Db>();
    if let Some(id) = id.filter(|s| !s.trim().is_empty()) {
        return Ok(db.conversation(id)?.id);
    }
    Ok(db.conversation_create_in(project.filter(|s| !s.trim().is_empty()).unwrap_or("default"), provider_id, model)?.id)
}

/// 5.12: the options of a chat relayed through the sync server, read as JSON fields.
pub struct RelayOptions {
    pub privacy: crate::gateway::Privacy,
    pub web: bool,
    pub phone: Option<Value>,
    pub image: Option<(String, String)>,
    /// N206: the phone's device id, for the home AI's per-device limits.
    pub device: Option<String>,
}

pub fn relay_options(payload: Option<&str>) -> RelayOptions {
    let v: Value = payload.and_then(|p| serde_json::from_str(p).ok()).unwrap_or(Value::Null);
    RelayOptions {
        privacy: match v["privacy"].as_str() {
            Some("allow") => crate::gateway::Privacy::Allow,
            Some("redact") => crate::gateway::Privacy::Redact,
            _ => crate::gateway::Privacy::Check,
        },
        web: v["web"].as_bool() == Some(true),
        phone: v.get("phone").filter(|p| !p.is_null()).cloned(),
        image: v["image"]["name"].as_str().zip(v["image"]["data"].as_str()).map(|(n, d)| (n.to_string(), d.to_string())),
        device: v["device"].as_str().map(str::to_string),
    }
}

/// N204 (MOB-29): tasks in the synced snapshot (was 40; the live link already showed 100).
pub const PHONE_TASKS: usize = 100;

const TASK_ACTIONS: &[&str] = &["approve", "cancel", "retry", "pause", "resume"];
const SERVERS: &[&str] = &["ollama", "lmstudio"];

/// PC controls from the phone (live link or relay). Only these actions exist.
pub async fn execute_control(app: &AppHandle, a: &Value) -> AppResult<Value> {
    let db = app.state::<Db>();
    let kind = a["type"].as_str().unwrap_or("");
    let _ = db.audit("mobile.control", &a.to_string().chars().take(200).collect::<String>());
    match kind {
        "automation" => {
            crate::automation::automation_set(app.clone(), a["enabled"].as_bool(), a["dryRun"].as_bool())?;
            Ok(json!(crate::automation::automation_status(app.clone())?))
        }
        "task" => {
            let action = a["action"].as_str().unwrap_or("");
            if !TASK_ACTIONS.contains(&action) {
                return Err(AppError::Invalid("Unknown task action.".into()));
            }
            let id = a["id"].as_str().ok_or_else(|| AppError::Invalid("Missing task.".into()))?;
            Ok(json!(crate::automation::task_action(app.clone(), id.to_string(), action.to_string())?))
        }
        "server" => {
            let p = a["provider"].as_str().unwrap_or("");
            let action = a["action"].as_str().unwrap_or("");
            if !SERVERS.contains(&p) || !["start", "stop"].contains(&action) {
                return Err(AppError::Invalid("Unknown server action.".into()));
            }
            crate::local_server::local_server_control(app.clone(), p.to_string(), action.to_string()).await?;
            Ok(json!({ "ok": true }))
        }
        // 5.6: run a saved workflow from the phone.
        "workflow" => {
            let id = a["id"].as_str().ok_or_else(|| AppError::Invalid("Missing workflow.".into()))?;
            crate::workflows::run_saved(app, id, a["input"].as_str().map(String::from))
        }
        // 5.8.4 (N107): Allow or Deny a Claude Code permission prompt from the phone.
        "approval" => {
            let id = a["id"].as_str().ok_or_else(|| AppError::Invalid("Missing request.".into()))?;
            let allow = a["allow"].as_bool().unwrap_or(false);
            crate::approvals::agent_permission_decide(id.to_string(), allow)?;
            publish_status_soon(app);
            Ok(json!({ "ok": true, "allow": allow }))
        }
        // 5.9: continue a chat on the PC (from the phone).
        "openChat" => {
            let id = a["id"].as_str().ok_or_else(|| AppError::Invalid("Missing chat.".into()))?;
            crate::handoff_devices::open_chat_here(app, id)?;
            Ok(json!({ "ok": true }))
        }
        // N208: Stop, Keep and Undo for Build itself from the phone.
        "selfBuild" => {
            let v = crate::selfbuild::app::phone_control(app, a).await?;
            publish_status_soon(app);
            Ok(v)
        }
        // N204: Improve's Start, Stop, Approve and Reject from the phone.
        "improve" => {
            let v = crate::improve_phone::phone_control(app, a).await?;
            publish_status_soon(app);
            Ok(v)
        }
        "emergencyStop" => {
            crate::automation::automation_emergency_stop(app.clone())?;
            Ok(json!({ "ok": true }))
        }
        _ => Err(AppError::Invalid("Unknown control.".into())),
    }
}

static MODEL_CACHE: Mutex<Option<(i64, Value)>> = Mutex::new(None);

/// Every model the PC can reach, grouped Local / Subscriptions / API keys. Cached 60 s.
pub async fn model_catalog(app: &AppHandle) -> AppResult<Value> {
    if let Some((at, v)) = MODEL_CACHE.lock().unwrap_or_else(|e| e.into_inner()).clone()
        && now_ms() - at < 60_000
    {
        return Ok(v);
    }
    let mut out = Vec::new();
    for p in crate::gateway::provider_status_list(app.clone()).await? {
        let def = crate::providers::def(&p.id);
        let group = match (p.kind, def.map(crate::providers::is_subscription)) {
            (_, Some(true)) => "subscription",
            (crate::providers::Kind::Local, _) => "local",
            _ => "api",
        };
        let models = if p.available && !p.blocked_by_offline {
            crate::gateway::provider_models(app.clone(), p.id.clone(), false).await.unwrap_or_default()
        } else {
            Vec::new()
        };
        out.push(json!({
            "providerId": p.id, "label": p.label, "group": group, "available": p.available && !p.blocked_by_offline,
            "detail": p.detail, "models": models.iter().filter(|m| !m.cloud).take(60).map(|m| json!({ "id": m.id, "label": m.label })).collect::<Vec<_>>(),
        }));
    }
    let v = json!(out);
    *MODEL_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((now_ms(), v.clone()));
    Ok(v)
}

/// Everything the phone's Home and PC screens show.
pub async fn pc_status(app: &AppHandle) -> AppResult<Value> {
    let db = app.state::<Db>();
    let automation = crate::automation::automation_status(app.clone())?;
    let mut tasks = db.tasks()?;
    tasks.truncate(PHONE_TASKS);
    let mut servers = Vec::new();
    for (id, label, default) in [("ollama", "Ollama", 11434u16), ("lmstudio", "LM Studio", 1234), ("omniroute", "OmniRoute", 20128)] {
        if !crate::providers::enabled(id) {
            continue;
        }
        let port = if id == "omniroute" {
            reqwest::Url::parse(&crate::gateway::endpoint(&db, crate::providers::def(id).unwrap())).ok().and_then(|u| u.port()).unwrap_or(default)
        } else {
            crate::installs::runtime_port(app, id, default)
        };
        let status = crate::local_server::local_server_status(id.to_string()).unwrap_or(json!({}));
        servers.push(json!({ "id": id, "label": label, "running": crate::installs::port_open(port).await, "installed": status["installed"], "managed": status["managed"] }));
    }
    Ok(json!({
        "name": device_name(),
        "device": db.device_id(),
        "version": app.package_info().version.to_string(),
        "at": now_ms(),
        "automation": automation,
        "tasks": tasks,
        "servers": servers,
        "limits": db.limits_active()?,
        "hardware": crate::local_center::local_hardware().unwrap_or(json!({})),
        "notifications": db.notifications(15)?,
        "link": crate::link::enabled(&db),
        // 5.8.4 (N107): agents, their permission prompts and the plan meters on the phone.
        "agents": crate::telemetry::agents_snapshot().into_iter().filter(|a| now_ms() - a.updated_at < 6 * 3_600_000).take(20).collect::<Vec<_>>(),
        "approvals": crate::approvals::agent_permissions(),
        "approvalsOn": db.setting_get(crate::approvals::SETTING)?.as_deref() == Some("1"),
        "plans": crate::insights::last_plans(),
        // N208: the Build itself card.
        "selfBuild": crate::selfbuild::app::phone_card(&db),
        // N204: Improve's status and the changes waiting for you.
        "improve": crate::improve_phone::phone_card(&db),
        // Phone companion: his mood, where he is and his latest alerts (the animation itself only over the live link).
        "companion": crate::companion::phone::brief(),
    }))
}

/// 5.12 (SRV-18): the phone treats a snapshot older than 3 minutes as stale, so an unchanged one is
/// republished every 2 minutes (not every minute); a changed one at once.
const STATUS_HEARTBEAT_MS: i64 = 2 * 60_000;

/// Whether a new snapshot is worth syncing: its content (without `at`) changed, or the heartbeat is due.
pub fn status_worth_publishing(old: Option<&str>, new: &Value, now: i64) -> bool {
    let Some(mut old) = old.and_then(|o| serde_json::from_str::<Value>(o).ok()) else { return true };
    let old_at = old.get("at").and_then(Value::as_i64).unwrap_or(0);
    let mut new = new.clone();
    for v in [&mut old, &mut new] {
        if let Some(m) = v.as_object_mut() {
            m.remove("at");
        }
    }
    old != new || now - old_at >= STATUS_HEARTBEAT_MS
}

fn publish_status(db: &Db, v: &Value) {
    let old = db.setting_get("mobile.pcStatus").ok().flatten();
    if status_worth_publishing(old.as_deref(), v, now_ms()) {
        let _ = db.setting_set("mobile.pcStatus", &v.to_string());
    }
}

/// 5.8.4 (N107): republish the phone's snapshot now (an approval appeared or was answered),
/// instead of waiting for the next minute.
pub fn publish_status_soon(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if !app.state::<Db>().mobile_is_host() {
            return;
        }
        if let Ok(v) = pc_status(&app).await {
            let _ = app.state::<Db>().setting_set("mobile.pcStatus", &v.to_string());
            crate::cloud::sync_now(app.clone());
            // N204: wake the phone so the approval or notice arrives at once.
            crate::push::wake_soon(&app);
        }
    });
}

/// Handles relayed chats and controls from the phone (host only). Tasks are
/// handled by `Db::mobile_accept`.
pub fn accept_all(app: &AppHandle) -> AppResult<usize> {
    let db = app.state::<Db>();
    let mut n = db.mobile_accept()?;
    if !db.mobile_is_host() {
        return Ok(n);
    }
    n += db.mobile_expire_stale(now_ms())?;
    for req in db.mobile_pending("chat")? {
        n += 1;
        let (provider, model) = match (req.provider_id.clone(), req.model.clone()) {
            (Some(p), Some(m)) if !p.is_empty() && !m.is_empty() => {
                // Smart pick and the removed Mock AI answer on the local smart model (Argus → Mind).
                let p = if crate::providers::is_removed(&p) { crate::providers::SMART_PICK_PROVIDER.to_string() } else { p };
                crate::providers::resolve_smart(&p, &m, |k| db.setting_get(k).ok().flatten(), true)
            }
            _ => {
                db.mobile_result(&req.id, "rejected", &json!({}), Some("Choose a model on the phone."))?;
                continue;
            }
        };
        let conv = match ensure_conversation(app, req.conversation_id.as_deref(), req.project_id.as_deref(), &provider, &model) {
            Ok(c) => c,
            Err(e) => {
                db.mobile_result(&req.id, "rejected", &json!({}), Some(&e.to_string()))?;
                continue;
            }
        };
        let (app2, rid, conv2) = (app.clone(), req.id.clone(), conv.clone());
        // 5.12: read the payload's fields, not substrings anywhere in it (calendar text could contain "allow").
        let opts = relay_options(req.payload.as_deref());
        let privacy = opts.privacy;
        let message_id = Arc::new(Mutex::new(String::new()));
        let mid = message_id.clone();
        let sink: crate::gateway::Sink = Arc::new(move |e| {
            if let crate::gateway::ChatEvent::Finished { status, error, .. } = e {
                let db = app2.state::<Db>();
                let m = mid.lock().unwrap_or_else(|e| e.into_inner()).clone();
                let _ = db.mobile_result(&rid, "accepted", &json!({ "conversationId": conv2, "messageId": m, "status": status, "error": error }), None);
            }
        });
        // 5.9: location and calendar shared from the phone ride in the payload as {"phone":{...}}.
        if let Some(p) = &opts.phone {
            crate::phonectx::stash(&conv, p);
        }
        // 5.6: a photo sent through the sync server rides in the payload as {"image":{name,data}}.
        // 5.12: attached before the web branch too, so web research keeps the photo.
        let atts: Vec<String> = opts.image.as_ref().and_then(|(n, d)| crate::images::attach_from_phone(app, n, d).ok()).into_iter().collect();
        // 5.6: {"web":true} in the payload researches the web first (async), then chats.
        if opts.web {
            db.mobile_result(&req.id, "accepted", &json!({ "conversationId": conv, "status": "researching" }), None)?;
            let (app3, rid, conv3, prompt) = (app.clone(), req.id.clone(), conv.clone(), req.prompt.clone());
            tauri::async_runtime::spawn(async move {
                let db = app3.state::<Db>();
                let started = match crate::gateway::research_for(&app3, &conv3, &prompt, privacy).await {
                    Ok(_) => crate::gateway::begin_chat(&app3, &conv3, &provider, &model, &prompt, privacy, &atts, sink),
                    Err(e) => Err(e),
                };
                match started {
                    Ok((_, m)) => {
                        *message_id.lock().unwrap_or_else(|e| e.into_inner()) = m.clone();
                        let _ = db.mobile_result(&rid, "accepted", &json!({ "conversationId": conv3, "messageId": m, "status": "streaming" }), None);
                    }
                    Err(e) => {
                        let _ = db.mobile_result(&rid, "rejected", &json!({ "conversationId": conv3 }), Some(&e.to_string()));
                    }
                }
            });
            continue;
        }
        // N206: questions for the home AI wait their turn in the queue (one or two answers at a time).
        if crate::home_queue::is_home(&db, &provider, &model) {
            let device = crate::home_queue::device_key(opts.device.as_deref());
            match crate::home_queue::HOME.join(&device, now_ms()) {
                Err(why) => db.mobile_result(&req.id, "rejected", &json!({ "conversationId": conv }), Some(&why))?,
                Ok(ticket) => {
                    db.mobile_result(&req.id, "accepted", &json!({ "conversationId": conv, "status": "queued" }), None)?;
                    let (app3, rid, conv3, prompt) = (app.clone(), req.id.clone(), conv.clone(), req.prompt.clone());
                    tauri::async_runtime::spawn(async move {
                        let (a, c, p, m) = (app3.clone(), conv3.clone(), provider.clone(), model.clone());
                        let (mut events, _chat) = crate::home_queue::queued(ticket, move |release| {
                            let both: crate::gateway::Sink = Arc::new(move |e: crate::gateway::ChatEvent| {
                                sink(e.clone());
                                release(e);
                            });
                            crate::gateway::begin_chat(&a, &c, &p, &m, &prompt, privacy, &atts, both)
                                .map(|(s, mid)| json!({ "conversationId": c, "streamId": s, "messageId": mid }))
                                .map_err(|e| e.to_string())
                        });
                        let db = app3.state::<Db>();
                        while let Some(v) = events.recv().await {
                            match v["event"].as_str() {
                                Some("queue") => {
                                    let _ = db.mobile_result(&rid, "accepted", &json!({ "conversationId": conv3, "status": "queued", "place": v["data"] }), None);
                                }
                                Some("conversation") => {
                                    let m = v["data"]["messageId"].as_str().unwrap_or("").to_string();
                                    *message_id.lock().unwrap_or_else(|e| e.into_inner()) = m.clone();
                                    let _ = db.mobile_result(&rid, "accepted", &json!({ "conversationId": conv3, "messageId": m, "status": "streaming" }), None);
                                }
                                _ => {
                                    let why = v["data"]["error"].as_str().unwrap_or("The home AI couldn't start.").to_string();
                                    let _ = db.mobile_result(&rid, "rejected", &json!({ "conversationId": conv3 }), Some(&why));
                                }
                            }
                        }
                    });
                }
            }
            continue;
        }
        match crate::gateway::begin_chat(app, &conv, &provider, &model, &req.prompt, privacy, &atts, sink) {
            Ok((_, m)) => {
                *message_id.lock().unwrap_or_else(|e| e.into_inner()) = m.clone();
                db.mobile_result(&req.id, "accepted", &json!({ "conversationId": conv, "messageId": m, "status": "streaming" }), None)?;
            }
            Err(e) => db.mobile_result(&req.id, "rejected", &json!({ "conversationId": conv }), Some(&e.to_string()))?,
        }
    }
    for req in db.mobile_pending("control")? {
        n += 1;
        let action: Value = serde_json::from_str(req.payload.as_deref().unwrap_or("{}")).unwrap_or(json!({}));
        let (app2, rid) = (app.clone(), req.id.clone());
        // Mark it taken now so a second pass doesn't repeat it, then run it.
        db.mobile_result(&req.id, "accepted", &json!({ "status": "running" }), None)?;
        tauri::async_runtime::spawn(async move {
            let db = app2.state::<Db>();
            match execute_control(&app2, &action).await {
                Ok(v) => { let _ = db.mobile_result(&rid, "accepted", &json!({ "status": "done", "value": v }), None); }
                Err(e) => { let _ = db.mobile_result(&rid, "rejected", &json!({ "status": "failed" }), Some(&e.to_string())); }
            }
        });
    }
    Ok(n)
}

/// Background loop (host only): keeps the live link in step with the settings
/// and publishes the status snapshot every minute and statistics every 10 minutes.
pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut tick: u64 = 0;
        let mut last_error = String::new(); // 5.12 (CORE-25): audit a link error once, not every minute
        loop {
            let host = app.state::<Db>().mobile_is_host();
            match crate::link::sync_state(&app).await {
                Err(e) if e.to_string() != last_error => {
                    last_error = e.to_string();
                    let _ = app.state::<Db>().audit("mobile.link.error", &last_error);
                }
                Err(_) => {}
                Ok(_) => last_error.clear(),
            }
            // 5.6: scheduled workflows set on this computer.
            crate::workflows::tick(&app);
            if tick.is_multiple_of(10) {
                let _ = crate::fleet::publish(&app);
            }
            if host {
                if let Ok(v) = pc_status(&app).await {
                    publish_status(&app.state::<Db>(), &v);
                }
                if tick.is_multiple_of(10) {
                    let db = app.state::<Db>();
                    let mut stats = serde_json::Map::new();
                    for r in ["month", "7d", "30d", "all"] {
                        let (f, t) = crate::usage::range(r, None, None);
                        if let Ok(rep) = db.usage_report(f, t) {
                            stats.insert(r.to_string(), json!(rep));
                        }
                    }
                    stats.insert("at".into(), json!(now_ms()));
                    let _ = db.setting_set("mobile.stats", &Value::Object(stats).to_string());
                    // The phone's model picker in server mode (no live link).
                    if let Ok(models) = model_catalog(&app).await {
                        let _ = app.state::<Db>().setting_set("mobile.models", &json!({ "at": now_ms(), "providers": models }).to_string());
                    }
                }
            }
            tick += 1;
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
        }
    });
}

#[tauri::command]
pub async fn mobile_link_status(app: AppHandle) -> AppResult<Value> {
    crate::link::sync_state(&app).await
}

#[tauri::command]
pub async fn mobile_link_set(app: AppHandle, enabled: bool, port: Option<u16>) -> AppResult<Value> {
    let db = app.state::<Db>();
    db.setting_set(crate::link::ENABLED_SETTING, if enabled { "1" } else { "0" })?;
    if let Some(p) = port {
        if p < 1024 {
            return Err(AppError::Invalid("Use a port from 1024 to 65535.".into()));
        }
        db.setting_set(crate::link::PORT_SETTING, &p.to_string())?;
    }
    crate::link::sync_state(&app).await
}

#[tauri::command]
pub fn mobile_status(db: State<'_, Db>) -> AppResult<MobileStatus> {
    db.mobile_status()
}

#[tauri::command]
pub fn mobile_set_host(app: AppHandle, host: bool) -> AppResult<MobileStatus> {
    let db = app.state::<Db>();
    db.setting_set(HOST_SETTING, if host { "1" } else { "0" })?;
    db.audit("mobile.host", if host { "on" } else { "off" })?;
    if host {
        db.mobile_accept()?;
    }
    db.mobile_status()
}

/// Opens the public releases page, where each release carries the Android APK.
#[tauri::command]
pub fn mobile_open_download(app: AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url("https://github.com/AidenStickel/Omnex/releases/latest", None::<&str>)
        .map_err(|e| AppError::Invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Db {
        let d = Db::open_in_memory().unwrap();
        d.setting_set("device.id", "pc-1").unwrap();
        d
    }

    fn request(d: &Db, id: &str, prompt: &str, provider: Option<&str>, model: Option<&str>) {
        d.with_conn(|c| {
            c.execute(
                "INSERT INTO phone_requests (id, title, prompt, provider_id, model, state, created_at, updated_at) VALUES (?1, '', ?2, ?3, ?4, 'new', 1, 1)",
                params![id, prompt, provider, model],
            )?;
            Ok(())
        })
        .unwrap();
    }

    fn state(d: &Db, id: &str) -> (String, Option<String>, Option<String>) {
        d.with_conn(|c| Ok(c.query_row("SELECT state, task_id, reason FROM phone_requests WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?))
            .unwrap()
    }

    /// 5.12 (MOB-19, MOB-20): relayed chat options are fields, not substrings of the whole payload.
    #[test]
    fn relayed_chat_options_are_read_as_fields() {
        use crate::gateway::Privacy;
        let calendar = r#"{"privacy":"check","web":false,"phone":{"events":[{"title":"allow"},{"title":"\"web\":true"}]}}"#;
        let o = relay_options(Some(calendar));
        assert!(o.privacy == Privacy::Check, "an event titled 'allow' doesn't skip the privacy check");
        assert!(!o.web);
        assert!(o.phone.is_some());
        let o = relay_options(Some(r#"{"privacy":"allow","web":true,"image":{"name":"a.jpg","data":"QUJD"}}"#));
        assert!(o.privacy == Privacy::Allow && o.web);
        assert_eq!(o.image, Some(("a.jpg".to_string(), "QUJD".to_string())), "the photo is kept with web research on");
        assert!(relay_options(Some(r#"{"privacy":"redact"}"#)).privacy == Privacy::Redact);
        let none = relay_options(None);
        assert!(none.privacy == Privacy::Check && !none.web && none.phone.is_none() && none.image.is_none());
        assert!(relay_options(Some("not json")).privacy == Privacy::Check);
    }

    #[test]
    fn unchanged_status_waits_for_the_heartbeat() {
        let old = json!({ "at": 1_000, "name": "PC", "tasks": [] }).to_string();
        let same = json!({ "at": 61_000, "name": "PC", "tasks": [] });
        assert!(!status_worth_publishing(Some(&old), &same, 61_000), "only the time changed");
        assert!(status_worth_publishing(Some(&old), &same, 1_000 + STATUS_HEARTBEAT_MS), "heartbeat");
        let changed = json!({ "at": 61_000, "name": "PC", "tasks": [1] });
        assert!(status_worth_publishing(Some(&old), &changed, 61_000));
        assert!(status_worth_publishing(None, &same, 61_000));
    }

    #[test]
    fn stale_relayed_controls_expire() {
        let d = db();
        let now = 100 * 60_000;
        for (id, kind, at) in [("old-control", "control", 1), ("old-chat", "chat", 1), ("fresh-control", "control", now - 60_000), ("old-task", "task", 1)] {
            d.with_conn(|c| {
                c.execute(
                    "INSERT INTO phone_requests (id, title, prompt, kind, payload, state, created_at, updated_at) VALUES (?1, '', '', ?2, '{\"type\":\"automation\",\"enabled\":true}', 'new', ?3, ?3)",
                    params![id, kind, at],
                )?;
                Ok(())
            })
            .unwrap();
        }
        assert_eq!(d.mobile_expire_stale(now).unwrap(), 2);
        assert_eq!(state(&d, "old-control").0, "rejected");
        assert!(state(&d, "old-chat").2.unwrap().starts_with("Expired"));
        assert_eq!(state(&d, "fresh-control").0, "new", "recent requests still run");
        assert_eq!(state(&d, "old-task").0, "new", "queued tasks aren't time-critical");
    }

    /// N206: a question for the home AI waits for a sleeping PC (12 hours); cloud chats keep 10 minutes.
    #[test]
    fn home_ai_questions_wait_for_a_sleeping_pc() {
        let d = db();
        let now = 20 * 3_600_000;
        for (id, provider, at) in [("home-30m", "lmstudio", now - 30 * 60_000), ("home-13h", "lmstudio", now - 13 * 3_600_000), ("cloud-30m", "openai", now - 30 * 60_000)] {
            d.with_conn(|c| {
                c.execute(
                    "INSERT INTO phone_requests (id, title, prompt, kind, provider_id, model, state, created_at, updated_at) VALUES (?1, '', 'hi', 'chat', ?2, 'qwen3.5-4b', 'new', ?3, ?3)",
                    params![id, provider, at],
                )?;
                Ok(())
            })
            .unwrap();
        }
        assert_eq!(d.mobile_expire_stale(now).unwrap(), 2);
        assert_eq!(state(&d, "home-30m").0, "new", "the PC may be asleep; it answers when it wakes");
        assert!(state(&d, "home-13h").2.unwrap().contains("12 hours"));
        assert!(state(&d, "cloud-30m").2.unwrap().contains("10 minutes"));
        assert_eq!(relay_options(Some(r#"{"device":"phone-1"}"#)).device.as_deref(), Some("phone-1"));
    }

    #[test]
    fn requests_wait_until_this_computer_is_the_host() {
        let d = db();
        request(&d, "r1", "Summarize my week", Some("mock"), Some("mock-claude-style"));
        assert_eq!(d.mobile_accept().unwrap(), 0);
        assert_eq!(state(&d, "r1").0, "new");
        d.setting_set(HOST_SETTING, "1").unwrap();
        assert_eq!(d.mobile_accept().unwrap(), 1);
        let (st, task, _) = state(&d, "r1");
        assert_eq!(st, "accepted");
        let t = d.task(&task.unwrap()).unwrap();
        assert_eq!(t.prompt, "Summarize my week");
        assert_eq!(t.title, "Phone: Summarize my week");
        assert_eq!(t.state, "queued");
        assert!(!t.dry_run);
        // Handled once: a second pass does nothing and creates no duplicate task.
        assert_eq!(d.mobile_accept().unwrap(), 0);
        assert_eq!(d.tasks().unwrap().len(), 1);
    }

    #[test]
    fn invalid_requests_are_rejected_with_a_reason() {
        let d = db();
        d.setting_set(HOST_SETTING, "1").unwrap();
        request(&d, "bad-model", "Hello", Some("no-such-provider"), Some("x"));
        request(&d, "blank", "   ", Some("mock"), Some("mock-claude-style"));
        d.mobile_accept().unwrap();
        let (st, task, reason) = state(&d, "bad-model");
        assert_eq!((st.as_str(), task), ("rejected", None));
        assert!(reason.unwrap().contains("model"));
        assert_eq!(state(&d, "blank").0, "rejected");
        assert!(d.tasks().unwrap().is_empty());
    }

    #[test]
    fn falls_back_to_the_project_default_model() {
        let d = db();
        d.setting_set(HOST_SETTING, "1").unwrap();
        d.with_conn(|c| Ok(c.execute("UPDATE projects SET default_model = 'ollama::llama3.2' WHERE id = 'default'", [])?)).unwrap();
        request(&d, "r2", "Use the default", None, None);
        d.mobile_accept().unwrap();
        let t = d.task(&state(&d, "r2").1.unwrap()).unwrap();
        assert_eq!((t.provider_id.as_str(), t.model.as_str()), ("ollama", "llama3.2"));
    }

    #[test]
    fn a_saved_mock_ai_falls_back_to_the_local_smart_model() {
        let d = db();
        d.setting_set(HOST_SETTING, "1").unwrap();
        d.setting_set("argus.mind.localModel", "ollama::qwen4:35b-a3b").unwrap();
        d.with_conn(|c| Ok(c.execute("UPDATE projects SET default_model = 'mock::mock-claude-style' WHERE id = 'default'", [])?)).unwrap();
        request(&d, "r3", "Old default", None, None);
        request(&d, "r4", "Old phone pick", Some("mock"), Some("mock-slow"));
        request(&d, "r5", "Smart pick", Some("smart"), Some("local"));
        d.mobile_accept().unwrap();
        for id in ["r3", "r4", "r5"] {
            let t = d.task(&state(&d, id).1.unwrap()).unwrap();
            assert_eq!((t.provider_id.as_str(), t.model.as_str()), ("ollama", "qwen4:35b-a3b"), "{id}");
        }
    }

    #[test]
    fn a_request_synced_from_the_phone_is_accepted_and_synced_back() {
        let d = db();
        d.setting_set(HOST_SETTING, "1").unwrap();
        let data: serde_json::Map<String, serde_json::Value> = serde_json::from_value(serde_json::json!({
            "title": "", "prompt": "Queued on my phone", "provider_id": "mock", "model": "mock-claude-style",
            "state": "new", "created_at": 5, "updated_at": 5
        }))
        .unwrap();
        let row = crate::sync::Incoming { tbl: "phone_requests".into(), key: "p1".into(), data: Some(data), deleted: false, ts: 5, device: "phone-abc".into(), seq: 1 };
        let rep = d.sync_apply(&[row], &|_, _, _| {}).unwrap();
        assert_eq!(rep.applied, 1);
        assert_eq!(d.mobile_accept().unwrap(), 1);
        let out = d.sync_outgoing(100, 1 << 20).unwrap();
        let req = out.iter().find(|r| r.tbl == "phone_requests" && r.key == "p1").expect("accepted request is pushed back");
        assert_eq!(req.data.as_ref().unwrap()["state"], "accepted");
        assert!(out.iter().any(|r| r.tbl == "tasks"), "the new task syncs too");
    }

    #[test]
    fn chat_and_control_requests_are_never_turned_into_tasks() {
        let d = db();
        d.setting_set(HOST_SETTING, "1").unwrap();
        d.with_conn(|c| {
            c.execute("INSERT INTO phone_requests (id, prompt, provider_id, model, kind, payload, state, created_at, updated_at) VALUES ('c1', 'hi', 'mock', 'mock-claude-style', 'chat', NULL, 'new', 1, 1)", [])?;
            c.execute(r#"INSERT INTO phone_requests (id, prompt, kind, payload, state, created_at, updated_at) VALUES ('k1', '-', 'control', '{"type":"emergencyStop"}', 'new', 1, 1)"#, [])?;
            Ok(())
        })
        .unwrap();
        assert_eq!(d.mobile_accept().unwrap(), 0);
        assert!(d.tasks().unwrap().is_empty());
        assert_eq!(d.mobile_pending("chat").unwrap().len(), 1);
        assert_eq!(d.mobile_pending("control").unwrap()[0].payload.as_deref(), Some(r#"{"type":"emergencyStop"}"#));
        assert_eq!(d.mobile_pending("task").unwrap().len(), 0);
    }

    #[test]
    fn only_known_task_actions_and_servers_are_allowed() {
        assert!(TASK_ACTIONS.contains(&"approve") && !TASK_ACTIONS.contains(&"delete") && !TASK_ACTIONS.contains(&"run_real"));
        // 5.5: OmniRoute is switched off (providers::DISABLED).
        assert_eq!(SERVERS, &["ollama", "lmstudio"]);
    }

    #[test]
    fn the_host_switch_never_syncs() {
        assert!(crate::sync::is_local_setting(HOST_SETTING));
    }

    #[test]
    fn the_phone_snapshot_holds_as_many_tasks_as_the_live_link() {
        // N204 (MOB-29): was 40; the live link shows up to 100.
        assert_eq!(PHONE_TASKS, 100);
    }

    #[test]
    fn titles_come_from_the_first_line() {
        assert_eq!(title_for("", "Line one\nLine two"), "Phone: Line one");
        assert_eq!(title_for("Mine", "x"), "Mine");
        assert!(title_for("", &"a".repeat(100)).ends_with('…'));
    }
}
