//! Omnex's portable brain: what Omnex has learned, kept free of any one model, so a new model gets it all.
//!
//! - `collect` reads the four parts from where Omnex already keeps them (Memory, voice commands and fixes,
//!   behavior, proven skills). `pack` ranks them and cuts them to the receiving model's context window.
//! - Every chat gets the parts its system prompt doesn't already have (`chat_block`), cloud models
//!   included, minus anything local only. Offline-only projects and EverBetter never reach a cloud model.
//! - `switch` tests a new model against the one in use and tunes it before switching; `vault` and
//!   `transfer` make the encrypted brain file; `finetune` builds training data and says honestly whether
//!   this PC can train.
//! - Device only: the brain's own tables are not in `sync::TABLES`, so they never reach the Mac.

pub mod collect;
pub mod finetune;
pub mod pack;
pub mod switch;
pub mod tester;
pub mod transfer;
pub mod vault;

#[cfg(test)]
mod tests_pack;
#[cfg(test)]
mod tests_switch;
#[cfg(test)]
mod tests_vault;
#[cfg(test)]
mod tests_finetune;
#[cfg(test)]
mod tests_live;

use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};
use crate::providers::Kind;
use crate::storage::{new_id, now_ms, Db};
use switch::{ModelRef, Plan, Score, Tune};

/// Brain items a chat's system prompt already carries (context.rs), so the brain doesn't repeat them.
const IN_SYSTEM_PROMPT: &[&str] = &["memory", "about", "style", "persona"];
/// Items that help tests and switching but not a chat.
const NOT_FOR_CHATS: &[&str] = &["router-rule", "settings", "proven"];

/// Makes the brain's tables on first use (like `route_results`), so the schema version is untouched.
pub fn ready(c: &Connection) -> AppResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS brain_state (k TEXT PRIMARY KEY, v TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS brain_tests (id TEXT PRIMARY KEY, at INTEGER NOT NULL, provider_id TEXT NOT NULL, model TEXT NOT NULL,
            kind TEXT NOT NULL, tune TEXT NOT NULL, score TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS brain_tests_at ON brain_tests(at);",
    )?;
    if state_get(c, "firstUsed").is_none() {
        state_put(c, "firstUsed", &now_ms().to_string())?;
    }
    Ok(())
}

pub fn state_get(c: &Connection, k: &str) -> Option<String> {
    if !collect::table_exists(c, "brain_state") {
        return None;
    }
    c.query_row("SELECT v FROM brain_state WHERE k = ?1", [k], |r| r.get(0)).optional().ok().flatten()
}

pub fn state_put(c: &Connection, k: &str, v: &str) -> rusqlite::Result<()> {
    c.execute("INSERT INTO brain_state (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v", params![k, v])?;
    Ok(())
}

pub fn state_del(c: &Connection, k: &str) -> rusqlite::Result<()> {
    c.execute("DELETE FROM brain_state WHERE k = ?1", [k])?;
    Ok(())
}

/// One saved test result.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TestRow {
    pub id: String,
    pub at: i64,
    pub provider_id: String,
    pub model: String,
    /// "test", "in use" (the old model in a switch) or "try" (a setting tried on the new one).
    pub kind: String,
    pub tune: Tune,
    pub score: Score,
}

/// Saves a test result; false when it was already there.
pub fn test_add(c: &Connection, t: &TestRow) -> AppResult<bool> {
    let n = c.execute(
        "INSERT OR IGNORE INTO brain_tests (id, at, provider_id, model, kind, tune, score) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![t.id, t.at, t.provider_id, t.model, t.kind, serde_json::to_string(&t.tune).unwrap_or_default(), serde_json::to_string(&t.score).unwrap_or_default()],
    )?;
    Ok(n > 0)
}

/// Every saved result, newest first.
pub fn tests_all(c: &Connection) -> AppResult<Vec<TestRow>> {
    ready(c)?;
    let mut st = c.prepare("SELECT id, at, provider_id, model, kind, tune, score FROM brain_tests ORDER BY at DESC LIMIT 500")?;
    let rows = st.query_map([], |r| {
        Ok(TestRow {
            id: r.get(0)?,
            at: r.get(1)?,
            provider_id: r.get(2)?,
            model: r.get(3)?,
            kind: r.get(4)?,
            tune: serde_json::from_str(&r.get::<_, String>(5)?).unwrap_or_default(),
            score: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_default(),
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn row(m: &ModelRef, kind: &str, tune: &Tune, score: &Score) -> TestRow {
    TestRow { id: new_id(), at: now_ms(), provider_id: m.provider_id.clone(), model: m.model.clone(), kind: kind.into(), tune: tune.clone(), score: score.clone() }
}

/// The pack for a model with `window` tokens of context.
pub fn pack_for(db: &Db, window: u64, cloud: bool, project_id: Option<String>, query: &str, tune: &Tune) -> AppResult<pack::Pack> {
    let items = collect::collect(db)?;
    let budget = (pack::budget_for(window) as f64 * tune.share()) as u64;
    Ok(pack::build(&items, &pack::Audience { cloud, project_id }, budget, query, now_ms()))
}

/// The owner's most used learned voice commands (for the voice-command test).
pub fn learned_phrases(db: &Db) -> Vec<String> {
    let mut items: Vec<pack::Item> = collect::collect(db).unwrap_or_default().into_iter().filter(|i| i.key.starts_with("voice:")).collect();
    items.sort_by(|a, b| b.weight.total_cmp(&a.weight).then_with(|| a.key.cmp(&b.key)));
    items.into_iter().map(|i| i.key.trim_start_matches("voice:").to_string()).collect()
}

/// What a chat gets from the brain that its system prompt doesn't already have, cut to the model's window.
pub fn chat_items(items: Vec<pack::Item>, kind: Kind) -> Vec<pack::Item> {
    items
        .into_iter()
        .filter(|i| !IN_SYSTEM_PROMPT.contains(&i.kind.as_str()) && !NOT_FOR_CHATS.contains(&i.kind.as_str()))
        // Home-AI chats already get Improve's skills and pages (context.rs, N192).
        .filter(|i| !(kind != Kind::Cloud && (i.key.starts_with("skill:") || i.key.starts_with("pages:"))))
        .collect()
}

/// The chat hook (gateway/plan.rs): the brain block for one request, or None.
pub fn chat_block(db: &Db, conversation_id: &str, kind: Kind, model: &ModelRef, window: u64, query: &str) -> Option<String> {
    if db.setting_get("device.brain.inChats").ok().flatten().as_deref() == Some("0") {
        return None;
    }
    let (temporary, _, _) = db.conversation_flags(conversation_id).ok()?;
    if temporary {
        return None;
    }
    let project = if conversation_id.is_empty() { None } else { db.project_of_conversation(conversation_id).ok().flatten() };
    if kind == Kind::Cloud && project.as_ref().is_some_and(|p| p.offline_only) {
        return None;
    }
    let items = chat_items(collect::collect(db).ok()?, kind);
    let tune = db.with_conn(|c| Ok(state_get(c, &format!("tune:{}", model.key())).and_then(|s| serde_json::from_str::<Tune>(&s).ok()))).ok().flatten();
    let share = tune.as_ref().map_or(1.0, Tune::share);
    let budget = (pack::budget_for(window) as f64 * share) as u64;
    let p = pack::build(&items, &pack::Audience { cloud: kind == Kind::Cloud, project_id: project.map(|p| p.id) }, budget, query, now_ms());
    if p.included.is_empty() {
        return None;
    }
    Some(match tune {
        Some(t) => t.wrap(&p.text),
        None => p.text,
    })
}

// ---------- commands ----------

static RUNNING: AtomicBool = AtomicBool::new(false);

struct Busy;
impl Busy {
    fn start() -> AppResult<Busy> {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return Err(AppError::Invalid("A brain test is already running.".into()));
        }
        Ok(Busy)
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

fn model_of(key: &str) -> AppResult<ModelRef> {
    ModelRef::parse(key).ok_or_else(|| AppError::Invalid("Pick a model.".into()))
}

/// What's in the brain, the model in use, the rollback slot, recent tests and the fine-tune offer.
#[tauri::command]
pub fn brain_overview(app: AppHandle) -> AppResult<Value> {
    let db = app.state::<Db>();
    let items = collect::collect(&db)?;
    let in_chats = db.setting_get("device.brain.inChats")?.as_deref() != Some("0");
    let (active, previous, tests, first, pairs) = db.with_conn(|c| {
        let pairs = finetune::build(finetune::sources(c)?, finetune::Dest::Local).pairs.len();
        Ok((switch::active(c), switch::previous(c), tests_all(c)?.into_iter().take(40).collect::<Vec<_>>(), state_get(c, "firstUsed").and_then(|s| s.parse::<i64>().ok()), pairs))
    })?;
    let plan: Option<Plan> = db.with_conn(|c| Ok(state_get(c, "plan.last").and_then(|s| serde_json::from_str(&s).ok())))?;
    Ok(json!({
        "parts": pack::sizes(&items),
        "items": items.len(),
        "inChats": in_chats,
        "active": active,
        "previous": previous,
        "tests": tests,
        "plan": plan,
        "running": RUNNING.load(Ordering::SeqCst),
        "finetune": {"pairs": pairs, "offer": finetune::offer(pairs, first, now_ms()), "minPairs": finetune::MIN_PAIRS, "minDays": finetune::MIN_DAYS},
    }))
}

/// The pack a model would get now, and every item in the brain.
#[tauri::command]
pub fn brain_pack(app: AppHandle, model_key: Option<String>, cloud: Option<bool>, query: Option<String>) -> AppResult<Value> {
    let db = app.state::<Db>();
    let m = model_key.as_deref().and_then(ModelRef::parse);
    let d = m.as_ref().and_then(|m| crate::providers::def(&m.provider_id));
    let window = match (&m, d) {
        (Some(m), Some(d)) => crate::gateway::cached_context(&app, d, &m.model),
        _ => 0,
    };
    let cloud = cloud.unwrap_or_else(|| d.is_some_and(|d| d.kind == Kind::Cloud));
    let tune = m.as_ref().map(|m| db.with_conn(|c| Ok(switch::tune_of(c, m)))).transpose()?.unwrap_or_default();
    let p = pack_for(&db, window, cloud, None, query.as_deref().unwrap_or(""), &tune)?;
    let mut items = collect::collect(&db)?;
    items.truncate(1_000);
    Ok(json!({"pack": p, "window": window, "items": items}))
}

async fn tester(app: &AppHandle, repeats: Option<u32>) -> tester::AppTester {
    let sandbox = tauri::async_runtime::spawn_blocking(crate::evals::Sandbox::find).await.unwrap_or_else(|_| crate::evals::Sandbox::none());
    tester::AppTester { app: app.clone(), repeats: repeats.unwrap_or(1), sandbox }
}

/// Tests one model with its own settings (graded benchmark + voice-command test) and saves the result.
#[tauri::command]
pub async fn brain_test(app: AppHandle, model_key: String, repeats: Option<u32>) -> AppResult<TestRow> {
    let m = model_of(&model_key)?;
    let _busy = Busy::start()?;
    let tune = app.state::<Db>().with_conn(|c| {
        ready(c)?;
        Ok(switch::tune_of(c, &m))
    })?;
    let mut t = tester(&app, repeats).await;
    let s = switch::Tester::score(&mut t, &m, &tune).await.map_err(AppError::Invalid)?;
    let r = row(&m, "test", &tune, &s);
    app.state::<Db>().with_conn(|c| test_add(c, &r))?;
    Ok(r)
}

/// "Switch with tests": tests the model in use and the new one, tunes the new one, and keeps the plan.
#[tauri::command]
pub async fn brain_switch(app: AppHandle, model_key: String, tries: Option<usize>, repeats: Option<u32>) -> AppResult<Plan> {
    let to = model_of(&model_key)?;
    let _busy = Busy::start()?;
    let from = app.state::<Db>().with_conn(|c| {
        ready(c)?;
        let voice = collect::setting(c, switch::VOICE_MODEL).and_then(|k| ModelRef::parse(&k));
        Ok(switch::active(c).or_else(|| voice.map(|m| switch::Choice { tune: switch::tune_of(c, &m), model: m })))
    })?;
    let mut t = tester(&app, repeats).await;
    let plan = switch::plan(&mut t, from.as_ref(), &to, tries.unwrap_or(switch::DEFAULT_TRIES)).await.map_err(AppError::Invalid)?;
    let db = app.state::<Db>();
    db.with_conn(|c| {
        if let (Some(f), Some(s)) = (&plan.from, &plan.old) {
            test_add(c, &row(&f.model, "in use", &f.tune, s))?;
        }
        for x in &plan.tries {
            if let Some(s) = &x.score {
                test_add(c, &row(&plan.to, "try", &x.tune, s))?;
            }
        }
        state_put(c, "plan.last", &serde_json::to_string(&plan).unwrap_or_default())?;
        Ok(())
    })?;
    let _ = db.audit("brain.switch.test", &format!("{} {}", plan.to.key(), plan.verdict));
    Ok(plan)
}

/// "switch" goes ahead with the last tested plan (only when it was offered); "rollback" puts the earlier
/// model back.
#[tauri::command]
pub fn brain_use(app: AppHandle, action: String, plan_id: Option<String>) -> AppResult<switch::Choice> {
    let db = app.state::<Db>();
    let done = db.with_conn(|c| {
        ready(c)?;
        let r = match action.as_str() {
            "switch" => {
                let plan: Plan = state_get(c, "plan.last").and_then(|s| serde_json::from_str(&s).ok()).ok_or_else(|| AppError::Invalid("Test the new model first.".into()))?;
                if plan_id.as_deref().is_some_and(|id| id != plan.id) {
                    return Err(AppError::Invalid("That test is out of date. Test again.".into()));
                }
                switch::apply(c, &plan)
            }
            "rollback" => switch::rollback(c),
            _ => Err("Unknown action.".into()),
        };
        r.map_err(AppError::Invalid)
    })?;
    let _ = db.audit(&format!("brain.{action}"), &done.model.key());
    Ok(done)
}

/// Export or import the encrypted brain file. The file is picked in a native dialog, never by a path
/// from the window.
#[tauri::command]
pub async fn brain_file(app: AppHandle, action: String, password: String) -> AppResult<Value> {
    vault::check_password(&password)?;
    match action.as_str() {
        "export" => {
            let Some(file) = app.dialog().file().set_title("Save the Omnex brain").set_file_name("omnex-brain.omnexbrain").add_filter("Omnex brain", &["omnexbrain"]).blocking_save_file() else {
                return Ok(json!({"cancelled": true}));
            };
            let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
            let plain = app.state::<Db>().with_conn(|c| serde_json::to_vec(&transfer::gather(c)?).map_err(|e| AppError::Invalid(e.to_string())))?;
            let sealed = crate::error::blocking(move || vault::seal(&plain, &password)).await?;
            std::fs::write(&path, sealed)?;
            let _ = app.state::<Db>().audit("brain.export", "");
            Ok(json!({"path": path.display().to_string()}))
        }
        "import" => {
            let Some(file) = app.dialog().file().set_title("Import an Omnex brain").add_filter("Omnex brain", &["omnexbrain"]).blocking_pick_file() else {
                return Ok(json!({"cancelled": true}));
            };
            let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
            if std::fs::metadata(&path)?.len() > vault::MAX_FILE as u64 {
                return Err(AppError::Invalid("This file is too big to be an Omnex brain file.".into()));
            }
            let bytes = std::fs::read(&path)?;
            let plain = crate::error::blocking(move || vault::open(&bytes, &password)).await?;
            let f: transfer::BrainFile = serde_json::from_slice(&plain).map_err(|_| AppError::Invalid("This brain file is damaged.".into()))?;
            let r = app.state::<Db>().with_conn(|c| transfer::restore(c, &f))?;
            let _ = app.state::<Db>().audit("brain.import", &format!("{} memories, {} voice commands", r.memories, r.voice_commands));
            Ok(serde_json::to_value(r).unwrap_or_default())
        }
        _ => Err(AppError::Invalid("Unknown action.".into())),
    }
}

/// Fine-tune: "status" (training pairs and whether this PC can train) or "export" (writes train.jsonl,
/// train.txt and README.txt into a folder the owner picks). `dest` "local" includes offline-only projects.
#[tauri::command]
pub async fn brain_finetune(app: AppHandle, action: String, dest: Option<String>) -> AppResult<Value> {
    let dest = if dest.as_deref() == Some("local") { finetune::Dest::Local } else { finetune::Dest::Cloud };
    let trainer = app.state::<Db>().setting_get("device.brain.trainer")?;
    let hw = crate::error::blocking(move || Ok(finetune::detect(trainer))).await?;
    let feas = finetune::feasibility(&hw);
    let ds = app.state::<Db>().with_conn(|c| Ok(finetune::build(finetune::sources(c)?, dest)))?;
    if action == "export" {
        if ds.pairs.is_empty() {
            return Err(AppError::Invalid("There are no approved chats, voice commands or fixes to train on yet.".into()));
        }
        let Some(dir) = app.dialog().file().set_title("Pick a folder for the training data").blocking_pick_folder() else {
            return Ok(json!({"cancelled": true}));
        };
        let dir = dir.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        std::fs::write(dir.join("train.jsonl"), finetune::jsonl(&ds))?;
        std::fs::write(dir.join("train.txt"), finetune::plain(&ds))?;
        std::fs::write(dir.join("README.txt"), finetune::handoff(&ds, &feas, dest))?;
        let _ = app.state::<Db>().audit("brain.finetune.export", &format!("{} pairs", ds.pairs.len()));
        return Ok(json!({"folder": dir.display().to_string(), "pairs": ds.pairs.len()}));
    }
    Ok(json!({"hardware": hw, "feasibility": feas, "pairs": ds.pairs.len(), "skipped": ds.skipped}))
}
