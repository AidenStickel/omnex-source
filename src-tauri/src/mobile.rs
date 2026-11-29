//! Omnex Mobile (release 5.2), the desktop half.
//!
//! The Android app signs in to the same sync server and writes a row to the
//! synced `phone_requests` table. It never writes tasks directly: one computer
//! the owner marks as the phone's host turns each new request into a normal
//! automation task through `task_create`, so every check (project, model,
//! limits, budget, dry run, offline switch) still applies and only one
//! computer ever runs it. The task, its attempts and the answer then sync back
//! to the phone like any other row.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::automation::NewTask;
use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

/// Device-local (the `device.` prefix never syncs), so only this computer hosts.
pub const HOST_SETTING: &str = "device.mobileHost";
const MAX_PER_PASS: i64 = 20;

#[derive(Debug, Clone)]
struct Request {
    id: String,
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
    (!p.is_empty() && !m.is_empty()).then(|| (p.to_string(), m.to_string()))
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

    fn mobile_pending(&self) -> AppResult<Vec<Request>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, title, prompt, project_id, conversation_id, provider_id, model FROM phone_requests
                 WHERE state = 'new' ORDER BY created_at LIMIT ?1",
            )?;
            let rows = st
                .query_map([MAX_PER_PASS], |r| {
                    Ok(Request {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        prompt: r.get(2)?,
                        project_id: r.get(3)?,
                        conversation_id: r.get(4)?,
                        provider_id: r.get(5)?,
                        model: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Picks the model: the phone's choice, else the project's default model,
    /// else the model of the project's most recent conversation.
    fn mobile_model(&self, project_id: &str, req: &Request) -> Option<(String, String)> {
        if let (Some(p), Some(m)) = (blank(req.provider_id.clone()), blank(req.model.clone())) {
            return Some((p, m));
        }
        self.with_conn(|c| {
            let default: Option<String> = c.query_row("SELECT default_model FROM projects WHERE id = ?1", [project_id], |r| r.get(0)).optional()?.flatten();
            if let Some(pm) = default.as_deref().and_then(split_model) {
                return Ok(Some(pm));
            }
            Ok(c.query_row(
                "SELECT provider_id, model FROM conversations WHERE project_id = ?1 ORDER BY updated_at DESC LIMIT 1",
                [project_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?)
        })
        .ok()
        .flatten()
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
        for req in self.mobile_pending()? {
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
        d.with_conn(|c| Ok(c.execute("UPDATE projects SET default_model = 'mock::mock-claude-style' WHERE id = 'default'", [])?)).unwrap();
        request(&d, "r2", "Use the default", None, None);
        d.mobile_accept().unwrap();
        let t = d.task(&state(&d, "r2").1.unwrap()).unwrap();
        assert_eq!((t.provider_id.as_str(), t.model.as_str()), ("mock", "mock-claude-style"));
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
    fn the_host_switch_never_syncs() {
        assert!(crate::sync::is_local_setting(HOST_SETTING));
    }

    #[test]
    fn titles_come_from_the_first_line() {
        assert_eq!(title_for("", "Line one\nLine two"), "Phone: Line one");
        assert_eq!(title_for("Mine", "x"), "Mine");
        assert!(title_for("", &"a".repeat(100)).ends_with('…'));
    }
}
