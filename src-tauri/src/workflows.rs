//! 5.6 Workflows (engine): an AI team as a graph. Nodes are steps (a role
//! with instructions and an optional model); edges say which steps must
//! finish first. Running a workflow turns it into automation tasks in one
//! conversation, each depending on its incoming steps, so every step sees the
//! earlier steps' answers and the queue's limits/retries/resets all apply.
//! The node-graph canvas (frontend) edits the same JSON.

use std::collections::{HashMap, VecDeque};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::automation::NewTask;
use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub id: String,
    pub title: String,
    pub instructions: String,
    /// "provider::model"; empty = the workflow's default model.
    #[serde(default)]
    pub model: String,
    /// Canvas position.
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Graph {
    pub name: String,
    pub nodes: Vec<Node>,
    /// (from, to): `to` runs after `from`.
    pub edges: Vec<(String, String)>,
}

/// Steps in an order where every step comes after the steps it depends on.
/// Errors on unknown node ids or a cycle.
pub fn order(g: &Graph) -> AppResult<Vec<String>> {
    if g.nodes.is_empty() {
        return Err(AppError::Invalid("Add at least one step.".into()));
    }
    if g.nodes.len() > 40 {
        return Err(AppError::Invalid("A workflow can have up to 40 steps.".into()));
    }
    let ids: Vec<&str> = g.nodes.iter().map(|n| n.id.as_str()).collect();
    let mut indeg: HashMap<&str, usize> = ids.iter().map(|i| (*i, 0)).collect();
    for (a, b) in &g.edges {
        if !indeg.contains_key(a.as_str()) || !indeg.contains_key(b.as_str()) || a == b {
            return Err(AppError::Invalid("A connection points to a step that doesn't exist.".into()));
        }
        *indeg.get_mut(b.as_str()).unwrap() += 1;
    }
    let mut q: VecDeque<&str> = ids.iter().copied().filter(|i| indeg[i] == 0).collect();
    let mut out = Vec::new();
    while let Some(n) = q.pop_front() {
        out.push(n.to_string());
        for (a, b) in &g.edges {
            if a == n {
                let d = indeg.get_mut(b.as_str()).unwrap();
                *d -= 1;
                if *d == 0 {
                    q.push_back(b.as_str());
                }
            }
        }
    }
    if out.len() != ids.len() {
        return Err(AppError::Invalid("The steps loop back on themselves. Remove a connection so the work flows one way.".into()));
    }
    Ok(out)
}

fn node(id: &str, title: &str, instructions: &str, x: f64, y: f64) -> Node {
    Node { id: id.into(), title: title.into(), instructions: instructions.into(), model: String::new(), x, y }
}
fn e(a: &str, b: &str) -> (String, String) {
    (a.into(), b.into())
}

/// The four built-in AI teams.
pub fn templates() -> Vec<Graph> {
    vec![
        Graph {
            name: "Research squad".into(),
            nodes: vec![
                node("search", "Searcher", "Find the key facts, sources and open questions for the request. List sources with links when you have them.", 40.0, 80.0),
                node("read", "Reader", "Read what the Searcher found and pull out the evidence that matters, with which source says what.", 260.0, 80.0),
                node("write", "Writer", "Write a clear, well-structured answer from the evidence, citing sources inline.", 480.0, 80.0),
                node("check", "Fact-checker", "Check the Writer's answer against the evidence. Fix anything unsupported and give the final version.", 700.0, 80.0),
            ],
            edges: vec![e("search", "read"), e("read", "write"), e("write", "check")],
        },
        Graph {
            name: "Code crew".into(),
            nodes: vec![
                node("plan", "Planner", "Break the request into a short implementation plan: files, functions, risks.", 40.0, 80.0),
                node("code", "Coder", "Implement the plan. Show complete code for each changed file.", 260.0, 80.0),
                node("test", "Tester", "Write tests for the Coder's work and list edge cases it misses.", 480.0, 20.0),
                node("review", "Reviewer", "Review the code and tests for bugs, security and clarity; give the final corrected version.", 700.0, 80.0),
            ],
            edges: vec![e("plan", "code"), e("code", "test"), e("code", "review"), e("test", "review")],
        },
        Graph {
            name: "Content studio".into(),
            nodes: vec![
                node("idea", "Idea", "Come up with 3 angles for the request and pick the strongest.", 40.0, 80.0),
                node("outline", "Outline", "Outline the piece for the chosen angle.", 260.0, 80.0),
                node("draft", "Draft", "Write the full draft from the outline.", 480.0, 80.0),
                node("edit", "Editor", "Tighten and polish the draft; give the final version.", 700.0, 40.0),
                node("image", "Image brief", "Write a detailed image-generation prompt that would illustrate the piece.", 700.0, 160.0),
            ],
            edges: vec![e("idea", "outline"), e("outline", "draft"), e("draft", "edit"), e("draft", "image")],
        },
        Graph {
            name: "Inbox triage".into(),
            nodes: vec![
                node("read", "Reader", "Summarize each message in the request in one line: who, what, how urgent.", 40.0, 80.0),
                node("sort", "Sorter", "Sort them into: reply today, reply this week, no reply needed, and why.", 260.0, 80.0),
                node("draft", "Drafter", "Draft short replies for the 'reply today' messages. They are drafts for me to approve, never sent.", 480.0, 80.0),
            ],
            edges: vec![e("read", "sort"), e("sort", "draft")],
        },
    ]
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunIn {
    pub graph: Graph,
    /// What the team should work on.
    pub input: String,
    pub project_id: String,
    /// Default "provider::model" for steps without their own.
    pub model: String,
    #[serde(default)]
    pub dry_run: bool,
}

/// Settings → Automation → Autonomy: how much a workflow may do on its own.
/// "ask" = every step waits for your approval; "limits" (default) = runs on its
/// own within your budget, privacy firewall and allowed folders.
/// 5.12 (USE-33): the old "full" option did the same as "limits" (workflow steps are
/// chat prompts, never file or command steps), so it was removed and reads as "limits".
pub const AUTONOMY: &str = "automation.autonomy";
pub fn autonomy(db: &Db) -> String {
    match db.setting_get(AUTONOMY).ok().flatten().as_deref() {
        Some("ask") => "ask".into(),
        _ => "limits".into(),
    }
}

/// Queues the workflow as chained tasks. Returns {runId, conversationId, tasks}.
pub fn run(app: &AppHandle, r: &RunIn) -> AppResult<Value> {
    let steps = order(&r.graph)?;
    if r.input.trim().is_empty() {
        return Err(AppError::Invalid("Tell the team what to work on.".into()));
    }
    let split = |m: &str| -> AppResult<(String, String)> {
        let (p, m) = m.split_once("::").ok_or_else(|| AppError::Invalid("Choose a model.".into()))?;
        Ok((p.to_string(), m.to_string()))
    };
    let (dp, dm) = split(&r.model)?;
    // 5.12 (USE-27): check every step's AI before creating anything, so a bad step
    // can't leave a half-queued run behind.
    let by_id_check: HashMap<&str, &Node> = r.graph.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    for sid in &steps {
        let n = by_id_check[sid.as_str()];
        let (p, m) = if n.model.contains("::") { split(&n.model)? } else { (dp.clone(), dm.clone()) };
        if crate::providers::def(&p).is_none() || m.trim().is_empty() {
            return Err(AppError::Invalid(format!("Step \"{}\" has no valid model. Choose one, then run again.", n.title)));
        }
    }
    let db = app.state::<Db>();
    let conv = db.conversation_create_in(&r.project_id, &dp, &dm)?;
    let run_id = new_id();
    let ask = autonomy(&db) == "ask";
    let by_id: HashMap<&str, &Node> = r.graph.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut task_of: HashMap<String, String> = HashMap::new();
    for (i, sid) in steps.iter().enumerate() {
        let n = by_id[sid.as_str()];
        let (p, m) = if n.model.contains("::") { split(&n.model)? } else { (dp.clone(), dm.clone()) };
        let deps: Vec<String> = r.graph.edges.iter().filter(|(_, b)| b == sid).filter_map(|(a, _)| task_of.get(a).cloned()).collect();
        let before: Vec<&str> = r.graph.edges.iter().filter(|(_, b)| b == sid).map(|(a, _)| by_id[a.as_str()].title.as_str()).collect();
        let prompt = format!(
            "WORKFLOW \"{}\", step {} of {}: you are the {}.\n{}\n\n{}The task for the whole team:\n{}",
            r.graph.name,
            i + 1,
            steps.len(),
            n.title,
            n.instructions,
            if before.is_empty() { String::new() } else { format!("Build on the earlier answers in this conversation from: {}.\n\n", before.join(", ")) },
            r.input.trim()
        );
        let t = db.task_create(&NewTask {
            idempotency_key: format!("workflow:{run_id}:{sid}"),
            project_id: r.project_id.clone(),
            conversation_id: Some(conv.id.clone()),
            title: format!("{}: {}", r.graph.name.chars().take(60).collect::<String>(), n.title.chars().take(80).collect::<String>()),
            prompt,
            provider_id: p,
            model: m,
            priority: 1,
            dry_run: r.dry_run,
            max_attempts: 3,
            max_continuations: 2,
            verify_contains: None,
            verify_regex: None,
            verify_files: None,
            depends_on: deps,
            run_at: 0,
            recurrence: None,
            requires_approval: ask,
            checkpoint_to_memory: false,
        })?;
        task_of.insert(sid.clone(), t.id);
    }
    let _ = db.audit("workflow.run", &format!("{} ({} steps)", r.graph.name, steps.len()));
    crate::automation::notify_changed(app);
    Ok(json!({ "runId": run_id, "conversationId": conv.id, "tasks": steps.iter().map(|s| task_of[s].clone()).collect::<Vec<_>>(), "at": now_ms() }))
}

// ---------------------------------------------------------------- saved workflows

pub const DEF_PREFIX: &str = "workflow.def.";

/// A saved workflow (synced setting `workflow.def.<id>`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Def {
    #[serde(default)]
    pub id: String,
    pub graph: Graph,
    #[serde(default)]
    pub input: String,
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_project")]
    pub project_id: String,
    /// "HH:MM" local time; empty = no schedule.
    #[serde(default)]
    pub schedule_time: String,
    /// "daily" or "weekdays".
    #[serde(default)]
    pub schedule_days: String,
    /// The computer that runs the schedule (the one where it was set).
    #[serde(default)]
    pub schedule_device: String,
    #[serde(default)]
    pub last_scheduled_run: String,
    #[serde(default)]
    pub updated_at: i64,
}
fn default_project() -> String {
    "default".into()
}

pub fn list(db: &Db) -> AppResult<Vec<Def>> {
    let mut v: Vec<Def> = db
        .settings_all()?
        .into_iter()
        .filter(|(k, _)| k.starts_with(DEF_PREFIX))
        .filter_map(|(_, v)| serde_json::from_str(&v).ok())
        .collect();
    v.sort_by_key(|d| d.graph.name.to_lowercase());
    Ok(v)
}

pub fn save(db: &Db, mut d: Def) -> AppResult<Def> {
    order(&d.graph)?;
    if d.graph.name.trim().is_empty() {
        return Err(AppError::Invalid("Give the workflow a name.".into()));
    }
    if !d.schedule_time.is_empty() {
        let ok = d.schedule_time.len() == 5
            && d.schedule_time[..2].parse::<u32>().is_ok_and(|h| h < 24)
            && &d.schedule_time[2..3] == ":"
            && d.schedule_time[3..].parse::<u32>().is_ok_and(|m| m < 60);
        if !ok {
            return Err(AppError::Invalid("Schedule time must look like 07:30.".into()));
        }
        if !["daily", "weekdays"].contains(&d.schedule_days.as_str()) {
            d.schedule_days = "daily".into();
        }
        if d.model.is_empty() || d.input.trim().is_empty() {
            return Err(AppError::Invalid("A scheduled workflow needs a model and what to work on.".into()));
        }
        d.schedule_device = db.device_id();
    }
    if d.id.is_empty() {
        d.id = new_id();
    }
    d.updated_at = now_ms();
    db.setting_set(&format!("{DEF_PREFIX}{}", d.id), &serde_json::to_string(&d).map_err(|e| AppError::Invalid(e.to_string()))?)?;
    Ok(d)
}

/// Runs a saved workflow, optionally with a different task text.
pub fn run_saved(app: &AppHandle, id: &str, input: Option<String>) -> AppResult<Value> {
    let db = app.state::<Db>();
    let d: Def = db
        .setting_get(&format!("{DEF_PREFIX}{id}"))?
        .and_then(|v| serde_json::from_str(&v).ok())
        .ok_or_else(|| AppError::Invalid("Workflow not found.".into()))?;
    run(app, &RunIn { graph: d.graph, input: input.filter(|s| !s.trim().is_empty()).unwrap_or(d.input), project_id: d.project_id, model: d.model, dry_run: false })
}

/// True when a schedule is due at local time `now` and hasn't run today.
pub fn due(d: &Def, me: &str, now: chrono::DateTime<chrono::Local>) -> bool {
    use chrono::Datelike;
    if d.schedule_time.is_empty() || d.schedule_device != me {
        return false;
    }
    if d.schedule_days == "weekdays" && matches!(now.weekday(), chrono::Weekday::Sat | chrono::Weekday::Sun) {
        return false;
    }
    let today = now.format("%Y-%m-%d").to_string();
    d.last_scheduled_run != today && now.format("%H:%M").to_string() >= d.schedule_time
}

/// Called every minute (mobile::start loop): starts due schedules on this computer.
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    let me = db.device_id();
    let now = chrono::Local::now();
    let Ok(defs) = list(&db) else { return };
    // 5.12 (USE-24, USE-06): no scheduled runs while Automation is off or stopped, so no
    // backlog of chats and queued tasks builds up. Each skipped day is noted once.
    let off = !crate::automation::enabled(&db) || crate::automation::halted(&db);
    for mut d in defs {
        if !due(&d, &me, now) {
            continue;
        }
        if off {
            d.last_scheduled_run = now.format("%Y-%m-%d").to_string();
            let _ = db.setting_set(&format!("{DEF_PREFIX}{}", d.id), &serde_json::to_string(&d).unwrap_or_default());
            let _ = db.audit("workflow.schedule", &format!("{}: skipped (Automation is off)", d.graph.name));
            continue;
        }
        d.last_scheduled_run = now.format("%Y-%m-%d").to_string();
        let _ = db.setting_set(&format!("{DEF_PREFIX}{}", d.id), &serde_json::to_string(&d).unwrap_or_default());
        let res = run(app, &RunIn { graph: d.graph.clone(), input: d.input.clone(), project_id: d.project_id.clone(), model: d.model.clone(), dry_run: false });
        let _ = db.audit("workflow.schedule", &format!("{}: {}", d.graph.name, if res.is_ok() { "started" } else { "failed" }));
    }
}

#[tauri::command]
pub fn workflow_list(db: tauri::State<'_, Db>) -> AppResult<Vec<Def>> {
    list(&db)
}

#[tauri::command]
pub fn workflow_save(db: tauri::State<'_, Db>, def: Def) -> AppResult<Def> {
    save(&db, def)
}

#[tauri::command]
pub fn workflow_delete(db: tauri::State<'_, Db>, id: String) -> AppResult<()> {
    db.setting_delete(&format!("{DEF_PREFIX}{id}"))
}

#[tauri::command]
pub fn workflow_run_saved(app: AppHandle, id: String, input: Option<String>) -> AppResult<Value> {
    run_saved(&app, &id, input)
}

#[tauri::command]
pub fn workflow_templates() -> Vec<Graph> {
    templates()
}

#[tauri::command]
pub fn workflow_run(app: AppHandle, input: RunIn) -> AppResult<Value> {
    run(&app, &input)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn templates_are_valid_graphs() {
        let t = templates();
        assert_eq!(t.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), ["Research squad", "Code crew", "Content studio", "Inbox triage"]);
        for g in &t {
            assert_eq!(order(g).unwrap().len(), g.nodes.len(), "{}", g.name);
        }
    }

    #[test]
    fn order_respects_dependencies_and_parallel_branches() {
        let code = &templates()[1];
        let o = order(code).unwrap();
        let pos = |id: &str| o.iter().position(|x| x == id).unwrap();
        assert!(pos("plan") < pos("code") && pos("code") < pos("test") && pos("test") < pos("review"));
    }

    #[test]
    fn saved_workflows_validate_and_round_trip() {
        let db = Db::open_in_memory().unwrap();
        let g = templates()[0].clone();
        let d = save(&db, Def { id: String::new(), graph: g.clone(), input: "Topic".into(), model: "mock::m".into(), project_id: "default".into(), schedule_time: String::new(), schedule_days: String::new(), schedule_device: String::new(), last_scheduled_run: String::new(), updated_at: 0 }).unwrap();
        assert!(!d.id.is_empty());
        assert_eq!(list(&db).unwrap()[0].graph, g);
        let mut bad = d.clone();
        bad.schedule_time = "25:00".into();
        assert!(save(&db, bad).is_err());
        let mut sched = d.clone();
        sched.schedule_time = "07:30".into();
        sched.schedule_days = "weekdays".into();
        let s = save(&db, sched).unwrap();
        assert_eq!(s.schedule_device, db.device_id());
        assert!(!crate::sync::is_local_setting(AUTONOMY), "autonomy syncs");
    }

    #[test]
    fn schedules_run_once_a_day_on_their_own_computer() {
        use chrono::TimeZone;
        let mut d = Def { id: "x".into(), graph: templates()[3].clone(), input: "i".into(), model: "mock::m".into(), project_id: "default".into(), schedule_time: "07:30".into(), schedule_days: "daily".into(), schedule_device: "me".into(), last_scheduled_run: String::new(), updated_at: 0 };
        let monday_8 = chrono::Local.with_ymd_and_hms(2026, 11, 30, 8, 0, 0).unwrap();
        let monday_7 = chrono::Local.with_ymd_and_hms(2026, 11, 30, 7, 0, 0).unwrap();
        assert!(due(&d, "me", monday_8));
        assert!(!due(&d, "me", monday_7), "not before the time");
        assert!(!due(&d, "other-pc", monday_8), "only on the computer that set it");
        d.last_scheduled_run = "2026-11-30".into();
        assert!(!due(&d, "me", monday_8), "once a day");
        d.last_scheduled_run = String::new();
        d.schedule_days = "weekdays".into();
        let sunday = chrono::Local.with_ymd_and_hms(2026, 11, 29, 9, 0, 0).unwrap();
        assert!(!due(&d, "me", sunday));
    }

    #[test]
    fn cycles_and_bad_edges_are_rejected() {
        let mut g = templates()[0].clone();
        g.edges.push(e("check", "search"));
        assert!(order(&g).unwrap_err().to_string().contains("loop"));
        let mut g2 = templates()[0].clone();
        g2.edges.push(e("search", "nope"));
        assert!(order(&g2).is_err());
        let g3 = Graph { name: "x".into(), nodes: vec![], edges: vec![] };
        assert!(order(&g3).is_err());
    }
}
