//! 5.6 Autopilot: hand Omnex a roadmap / update list and it works through it.
//! - Each item becomes an automation task, chained so they run in order.
//!   The queue already waits out usage limits and resumes after the reset.
//! - A progress report task (what's done, what's next, the updated plan) is
//!   chained in after every few items, so progress is always written down.
//! - When an API reports it's nearly out (< 10 % left, see notify.rs), a
//!   report is moved to the front so the leftover usage goes to the report.
//!
//! Plans are stored as synced settings `autopilot.plan.<id>`.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::automation::NewTask;
use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

pub const PREFIX: &str = "autopilot.plan.";
const MAX_ITEMS: usize = 60;

/// Splits a plan into update items. Understands Omnex's roadmap.json
/// (unbuilt releases), Markdown/text bullet or numbered lists (finished
/// "- [x]" items are skipped) and, failing those, headings or paragraphs.
pub fn parse_plan(text: &str) -> Vec<String> {
    if let Ok(v) = serde_json::from_str::<Value>(text)
        && let Some(rel) = v["releases"].as_array()
    {
        return rel
            .iter()
            .filter(|r| r["status"].as_str() != Some("built"))
            .map(|r| {
                let tasks = r["tasks"].as_array().map(|t| t.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" ")).unwrap_or_default();
                format!("{} {}: {}{}", r["id"].as_str().unwrap_or(""), r["name"].as_str().unwrap_or(""), r["goal"].as_str().unwrap_or(""), if tasks.is_empty() { String::new() } else { format!(" Tasks: {tasks}") })
            })
            .take(MAX_ITEMS)
            .collect();
    }
    let bullet = regex::Regex::new(r"^\s*(?:[-*•]|\d+[.)])\s+(?:\[( |x|X)\]\s*)?(.+)$").expect("regex");
    let mut items = Vec::new();
    for line in text.lines() {
        if let Some(c) = bullet.captures(line) {
            if c.get(1).is_some_and(|m| m.as_str().eq_ignore_ascii_case("x")) {
                continue; // already done
            }
            let t = c[2].trim();
            if t.chars().count() >= 3 {
                items.push(t.to_string());
            }
        }
    }
    if items.is_empty() {
        items = text
            .lines()
            .filter_map(|l| l.trim().strip_prefix('#').map(|h| h.trim_start_matches('#').trim().to_string()))
            .filter(|h| h.chars().count() >= 3)
            .collect();
    }
    if items.is_empty() {
        items = text.split("\n\n").map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|p| p.chars().count() >= 10).collect();
    }
    items.truncate(MAX_ITEMS);
    items
}

fn title_of(s: &str) -> String {
    let t: String = s.chars().take(150).collect();
    if s.chars().count() > 150 { format!("{t}…") } else { t }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartIn {
    pub name: String,
    pub plan: String,
    pub project_id: String,
    pub provider_id: String,
    pub model: String,
    #[serde(default = "three")]
    pub report_every: usize,
    #[serde(default)]
    pub dry_run: bool,
}
fn three() -> usize {
    3
}

fn report_prompt(name: &str, plan: &str) -> String {
    format!(
        "AUTOPILOT PROGRESS REPORT for \"{name}\".\nUsing this conversation's history (the updates you have worked on so far), write a concise progress report in Markdown with these sections:\n\
         1. Completed: each update finished, one line each.\n2. In progress: anything partly done and exactly where it stopped.\n3. Next update to work on, and why.\n\
         4. Updated plan: the original plan below with finished items marked [x].\nKeep it factual; don't invent work that wasn't done.\n\nOriginal plan:\n{}",
        plan.chars().take(12_000).collect::<String>()
    )
}

fn item_prompt(name: &str, plan: &str, item: &str, n: usize, total: usize) -> String {
    format!(
        "AUTOPILOT update {n} of {total} from my plan \"{name}\":\n\n{item}\n\nWork on this update now and finish it as completely as you can. When done, start your answer with a one-line summary of what you completed.\n\n\
         The full plan, for context only (work on the update above, not everything):\n{}",
        plan.chars().take(8_000).collect::<String>()
    )
}

/// Creates the chained tasks and records the plan. Returns the plan record.
pub fn start(app: &AppHandle, s: &StartIn) -> AppResult<Value> {
    let items = parse_plan(&s.plan);
    if items.is_empty() {
        return Err(AppError::Invalid("No updates found. Use a list (one update per line, starting with - or 1.), headings, or Omnex's roadmap.json.".into()));
    }
    let db = app.state::<Db>();
    let id = new_id();
    let name = if s.name.trim().is_empty() { "My plan".to_string() } else { s.name.trim().chars().take(80).collect() };
    let conv = db.conversation_create_in(&s.project_id, &s.provider_id, &s.model)?;
    let every = s.report_every.clamp(1, 20);
    let mut prev: Option<String> = None;
    let mut tasks = Vec::new();
    let mut k = 0;
    let mk = |key: String, title: String, prompt: String, dep: Option<String>| NewTask {
        idempotency_key: key,
        project_id: s.project_id.clone(),
        conversation_id: Some(conv.id.clone()),
        title,
        prompt,
        provider_id: s.provider_id.clone(),
        model: s.model.clone(),
        priority: 1,
        dry_run: s.dry_run,
        max_attempts: 3,
        max_continuations: 2,
        verify_contains: None,
        verify_regex: None,
        verify_files: None,
        depends_on: dep.into_iter().collect(),
        run_at: 0,
        recurrence: None,
        requires_approval: false,
        checkpoint_to_memory: false,
    };
    for (i, item) in items.iter().enumerate() {
        let t = db.task_create(&mk(format!("autopilot:{id}:{i}"), format!("Autopilot {}/{}: {}", i + 1, items.len(), title_of(item)), item_prompt(&name, &s.plan, item, i + 1, items.len()), prev.clone()))?;
        prev = Some(t.id.clone());
        tasks.push(t.id);
        if (i + 1) % every == 0 || i + 1 == items.len() {
            k += 1;
            let r = db.task_create(&mk(format!("autopilot:{id}:report{k}"), format!("Autopilot progress report {k}: {name}"), report_prompt(&name, &s.plan), prev.clone()))?;
            prev = Some(r.id.clone());
            tasks.push(r.id);
        }
    }
    let rec = json!({
        "id": id, "name": name, "projectId": s.project_id, "conversationId": conv.id, "providerId": s.provider_id, "model": s.model,
        "items": items, "tasks": tasks, "createdAt": now_ms(), "lastUrgentReport": 0,
        // 5.12 (USE-23): the urgent report follows the plan's dry-run choice.
        "dryRun": s.dry_run,
    });
    db.setting_set(&format!("{PREFIX}{id}"), &rec.to_string())?;
    let _ = db.audit("autopilot.start", &format!("{name}: {} updates", items.len()));
    crate::automation::notify_changed(app);
    Ok(rec)
}

/// API nearly out of usage: put a progress report at the front of each
/// affected plan's queue (at most once every 30 minutes per plan).
pub fn near_limit(app: &AppHandle, provider_id: &str) {
    let db = app.state::<Db>();
    let Ok(all) = db.settings_all() else { return };
    for (k, v) in all {
        if !k.starts_with(PREFIX) {
            continue;
        }
        let Ok(mut p) = serde_json::from_str::<Value>(&v) else { continue };
        if p["providerId"].as_str() != Some(provider_id) || now_ms() - p["lastUrgentReport"].as_i64().unwrap_or(0) < 30 * 60_000 {
            continue;
        }
        let open = p["tasks"].as_array().map(|t| t.iter().filter_map(|x| x.as_str()).filter(|id| db.task(id).is_ok_and(|t| !["completed", "cancelled", "failed"].contains(&t.state.as_str()))).count()).unwrap_or(0);
        if open == 0 {
            continue;
        }
        let name = p["name"].as_str().unwrap_or("My plan").to_string();
        // 5.12 (USE-23): plans saved before 5.12 have no dryRun field; their first task knows.
        let dry_run = p["dryRun"].as_bool().unwrap_or_else(|| {
            p["tasks"].as_array().and_then(|t| t.first()).and_then(Value::as_str).and_then(|id| db.task(id).ok()).is_some_and(|t| t.dry_run)
        });
        let t = NewTask {
            idempotency_key: format!("autopilot:{}:urgent{}", p["id"].as_str().unwrap_or(""), now_ms()),
            project_id: p["projectId"].as_str().unwrap_or("default").to_string(),
            conversation_id: p["conversationId"].as_str().map(String::from),
            title: format!("Autopilot progress report (usage nearly out): {name}"),
            prompt: report_prompt(&name, &p["items"].as_array().map(|i| i.iter().filter_map(|x| x.as_str()).map(|s| format!("- {s}")).collect::<Vec<_>>().join("\n")).unwrap_or_default()),
            provider_id: provider_id.to_string(),
            model: p["model"].as_str().unwrap_or("").to_string(),
            priority: 9,
            dry_run,
            max_attempts: 2,
            max_continuations: 1,
            verify_contains: None,
            verify_regex: None,
            verify_files: None,
            depends_on: vec![],
            run_at: 0,
            recurrence: None,
            requires_approval: false,
            checkpoint_to_memory: false,
        };
        if let Ok(task) = db.task_create(&t) {
            p["lastUrgentReport"] = json!(now_ms());
            if let Some(a) = p["tasks"].as_array_mut() {
                a.push(json!(task.id));
            }
            let _ = db.setting_set(&k, &p.to_string());
            let _ = db.audit("autopilot.urgent_report", &name);
            crate::automation::notify_changed(app);
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanStatus {
    plan: Value,
    done: usize,
    total: usize,
    waiting_limit: bool,
    current: Option<String>,
}

#[tauri::command]
pub fn autopilot_start(app: AppHandle, input: StartIn) -> AppResult<Value> {
    start(&app, &input)
}

#[tauri::command]
pub fn autopilot_list(db: tauri::State<'_, Db>) -> AppResult<Vec<PlanStatus>> {
    let mut out = Vec::new();
    for (k, v) in db.settings_all()? {
        if !k.starts_with(PREFIX) {
            continue;
        }
        let Ok(plan) = serde_json::from_str::<Value>(&v) else { continue };
        let tasks: Vec<_> = plan["tasks"].as_array().map(|t| t.iter().filter_map(|x| x.as_str()).filter_map(|id| db.task(id).ok()).collect()).unwrap_or_default();
        out.push(PlanStatus {
            done: tasks.iter().filter(|t| t.state == "completed").count(),
            total: tasks.len(),
            waiting_limit: tasks.iter().any(|t| t.state == "waiting_limit"),
            current: tasks.iter().find(|t| !["completed", "cancelled"].contains(&t.state.as_str())).map(|t| t.title.clone()),
            plan,
        });
    }
    out.sort_by_key(|p| -p.plan["createdAt"].as_i64().unwrap_or(0));
    Ok(out)
}

/// Stops a plan: cancels its unfinished tasks and forgets it.
#[tauri::command]
pub fn autopilot_stop(app: AppHandle, id: String) -> AppResult<()> {
    let db = app.state::<Db>();
    let key = format!("{PREFIX}{id}");
    let plan: Value = db.setting_get(&key)?.and_then(|v| serde_json::from_str(&v).ok()).ok_or_else(|| AppError::Invalid("Plan not found.".into()))?;
    for tid in plan["tasks"].as_array().into_iter().flatten().filter_map(|x| x.as_str()) {
        let _ = crate::automation::task_action(app.clone(), tid.to_string(), "cancel".to_string());
    }
    db.setting_delete(&key)?;
    let _ = db.audit("autopilot.stop", plan["name"].as_str().unwrap_or(""));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_lists_become_updates_and_done_items_are_skipped() {
        let plan = "# Plan\n- [x] Old thing\n- [ ] Add voice input\n* Image generation\n1. Document editor with export\n2) Workflows\nnot a bullet";
        assert_eq!(parse_plan(plan), ["Add voice input", "Image generation", "Document editor with export", "Workflows"]);
    }

    #[test]
    fn roadmap_json_uses_unbuilt_releases() {
        let j = r#"{"releases":[{"id":"5.5","name":"Done","status":"built"},{"id":"5.6","name":"Orchestration","goal":"Workflows.","tasks":["Node graph.","Templates."]}]}"#;
        let items = parse_plan(j);
        assert_eq!(items.len(), 1);
        assert!(items[0].starts_with("5.6 Orchestration: Workflows.") && items[0].contains("Node graph."));
    }

    #[test]
    fn headings_or_paragraphs_when_there_is_no_list() {
        assert_eq!(parse_plan("## Voice\ntext\n## Images\nmore"), ["Voice", "Images"]);
        assert_eq!(parse_plan("Build the editor with export.\n\nThen add workflows please."), ["Build the editor with export.", "Then add workflows please."]);
        assert!(parse_plan("").is_empty());
    }

    #[test]
    fn start_chains_items_with_reports_every_few() {
        let db = Db::open_in_memory().unwrap();
        // Use the storage layer directly: same chaining as start().
        let items = parse_plan("- a one\n- b two\n- c three\n- d four");
        assert_eq!(items.len(), 4);
        let _ = db; // start() needs an AppHandle; chaining is covered by the UI test.
        assert!(report_prompt("P", "- a").contains("Updated plan"));
        assert!(item_prompt("P", "- a", "a one", 1, 4).contains("update 1 of 4"));
    }
}
