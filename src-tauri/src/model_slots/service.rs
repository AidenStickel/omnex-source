//! The one command the UI and voice use: `model_slots_call(op, args)`. One command keeps lib.rs small.
//!
//! Ops: board, offer, switch, download, jobs, use, rollback, backup, priority, preset, presetSave,
//! presetDelete, settings, auto, benchmark, failed, ok, dismiss, weekly, startServer.
//! Omnex loads a model in LM Studio / Ollama only for a model the owner picked (its test loads it),
//! never unloads anything, and asks before starting their servers (`needsServer` in the answer).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::board::{self, Board};
use super::catalog::{Catalog, Model, Source};
use super::download::{self, Job, Stage};
use super::fetch::{RealFetcher, destination};
use super::rank::Preset;
use super::settings::ModelSettings;
use super::state::{self, State};
use super::switch::{self, Tester, switch_with};
use super::testers::RealTester;
use super::{Slot, adapter, plan, probe, weekly};
use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

static JOBS: LazyLock<Mutex<HashMap<String, Job>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// One switch or download at a time, so two tests never fight over the card.
pub(super) static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

fn slot_arg(a: &Value) -> AppResult<Slot> {
    a["slot"].as_str().and_then(Slot::parse).ok_or_else(|| err("Pick a slot: thinking, hearing, speaking, wake, liveWords, fastVoice or eyes."))
}

fn str_arg<'a>(a: &'a Value, k: &str) -> &'a str {
    a[k].as_str().unwrap_or("").trim()
}

fn jobs() -> Vec<Job> {
    let mut v: Vec<Job> = JOBS.lock().map(|j| j.values().cloned().collect()).unwrap_or_default();
    v.sort_by(|a, b| a.id.cmp(&b.id));
    v
}

pub(super) async fn board_now(app: &AppHandle, fresh: bool) -> (Catalog, Board, State) {
    let c = Catalog::builtin();
    let sys = probe::read(app, fresh).await;
    let st = state::load(&app.state::<Db>(), &c);
    let b = board::build(&c, &sys, &st, jobs());
    (c, b, st)
}

fn model_in(b: &Board, slot: Slot, id: &str) -> Option<Model> {
    b.slots.iter().find(|s| s.slot == Some(slot)).and_then(|s| s.recs.iter().find(|r| r.model.id == id).map(|r| r.model.clone()))
}

fn current_in(b: &Board, slot: Slot) -> Option<Model> {
    b.slots.iter().find(|s| s.slot == Some(slot)).and_then(|s| s.main.clone())
}

/// The LM Studio / Ollama server a model needs, when it isn't answering.
fn needs_server(b: &Board, m: &Model) -> Option<&'static str> {
    match m.source {
        Source::Lmstudio if !b.system.lmstudio_up => Some("lmstudio"),
        Source::Ollama if !b.system.ollama_up => Some("ollama"),
        _ => None,
    }
}

fn save_apply(db: &Db, st: &State, c: &Catalog, slot: Slot) -> AppResult<Vec<String>> {
    state::save(db, st)?;
    match st.active(slot).and_then(|id| adapter::model_for(&id, c)) {
        Some(m) => adapter::apply(db, slot, &m),
        None => Ok(vec![]),
    }
}

async fn do_switch(app: &AppHandle, slot: Slot, id: &str, force: bool) -> AppResult<Value> {
    let (c, b, mut st) = board_now(app, true).await;
    let to = model_in(&b, slot, id).ok_or_else(|| err("That model isn't a choice for this slot."))?;
    if !to.installed {
        return Ok(json!({ "needsDownload": true }));
    }
    if let Some(p) = needs_server(&b, &to) {
        return Ok(json!({ "needsServer": p }));
    }
    let _busy = BUSY.lock().await;
    let from = current_in(&b, slot);
    let report = switch_with(&mut st, slot, from.as_ref(), &to, &tester(app, &b, slot), force, now_ms()).await;
    let changed = save_apply(&app.state::<Db>(), &st, &c, slot)?;
    let _ = app.state::<Db>().audit("modelSlots.switch", &format!("{} → {} ({:?})", slot.key(), id, report.verdict));
    Ok(json!({ "report": report, "changed": changed }))
}

/// The real tester with the slot's settings.
pub(super) fn tester(app: &AppHandle, b: &Board, slot: Slot) -> RealTester {
    let settings = b.slots.iter().find(|v| v.slot == Some(slot)).map(|v| v.settings.clone()).unwrap_or_default();
    RealTester { app: app.clone(), settings }
}

fn start_download(app: &AppHandle, slot: Slot, m: Model, from: Option<Model>, t: RealTester) -> String {
    let id = format!("{}-{}", now_ms(), slot.key());
    let job = Job { id: id.clone(), slot: Some(slot), model: m.id.clone(), line: "Starting…".into(), ..Default::default() };
    if let Ok(mut j) = JOBS.lock() {
        j.retain(|_, x| !matches!(x.stage, Stage::Done | Stage::Failed) || j_len_ok(x));
        j.insert(id.clone(), job.clone());
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _busy = BUSY.lock().await;
        let c = Catalog::builtin();
        let db = app.state::<Db>();
        let mut st = state::load(&db, &c);
        let fetcher = RealFetcher { app: app.clone(), base: probe::models_base(&app, &db) };
        let update = |j: &Job| {
            if let Ok(mut all) = JOBS.lock() {
                all.insert(j.id.clone(), j.clone());
            }
        };
        let done = download::run(job, &mut st, from.as_ref(), &m, &fetcher, &t, &now_ms, &update).await;
        probe::forget();
        if done.report.as_ref().is_some_and(|r| r.applied) {
            let _ = save_apply(&db, &st, &c, slot);
        } else {
            let _ = state::save(&db, &st);
        }
    });
    id
}

fn j_len_ok(j: &Job) -> bool {
    j.id.split('-').next().and_then(|t| t.parse::<i64>().ok()).is_some_and(|t| now_ms() - t < 3_600_000)
}

/// Main failing → backup, by a cheap health look (servers answering, models present).
fn health_fallback(db: &Db, c: &Catalog, b: &Board, st: &mut State) -> bool {
    let mut changed = false;
    for v in &b.slots {
        let (Some(slot), Some(main)) = (v.slot, v.main.as_ref()) else { continue };
        let server_down = main.endpoint.as_deref().and_then(board::port_of).is_some_and(|p| !b.system.ports_up.contains(&p)) && matches!(main.runtime.as_str(), "orpheus-server" | "chatterbox-server");
        let runtime_down = needs_server(b, main).is_some();
        let names = |id: &str| adapter::model_for(id, c).map(|m| m.name).unwrap_or_else(|| id.to_string());
        if (server_down || runtime_down) && !v.on_backup {
            let why = if server_down { "its server isn't running" } else { "LM Studio / Ollama isn't running" };
            if switch::report_failure(st, slot, why, &names).is_some() {
                changed = true;
                let _ = save_apply(db, st, c, slot);
            }
        } else if !server_down && !runtime_down && v.on_backup && switch::report_ok(st, slot) {
            changed = true;
            let _ = save_apply(db, st, c, slot);
        }
    }
    changed
}

async fn weekly_check(app: &AppHandle) -> AppResult<Value> {
    let (c, b, mut st) = board_now(app, false).await;
    let now = now_ms();
    let ranked = b.slots.iter().filter_map(|s| s.slot.map(|k| (k, s.recs.clone()))).collect();
    let mut notes = weekly::better_notes(&ranked, &st.weekly.dismissed, now);
    let db = app.state::<Db>();
    if !crate::gateway::offline(&db) {
        let known: Vec<String> = c.models.iter().flat_map(|m| [m.reference.clone(), m.name.clone()]).collect();
        for slot in Slot::ALL {
            let Some(task) = weekly::hub_task(slot) else { continue };
            let list = crate::hf_hub::hf_browse(app.state::<Db>(), String::new(), task.into(), "trendingScore".into(), slot == Slot::Thinking).await.unwrap_or_default();
            let ids: Vec<String> = list.iter().filter_map(|v| v["id"].as_str().map(str::to_string)).take(5).collect();
            notes.extend(weekly::hub_note(slot, &ids, &known, &st.weekly.dismissed, now));
        }
    }
    st.weekly.last_check = now;
    st.weekly.notes = notes.clone();
    state::save(&db, &st)?;
    Ok(json!(notes))
}

#[tauri::command]
pub async fn model_slots_call(app: AppHandle, op: String, args: Option<Value>) -> AppResult<Value> {
    let a = args.unwrap_or(Value::Null);
    let db = app.state::<Db>();
    let c = Catalog::builtin();
    let ok = |v: Value| -> AppResult<Value> { Ok(v) };
    match op.as_str() {
        "board" => {
            let (c, mut b, mut st) = board_now(&app, a["fresh"].as_bool().unwrap_or(false)).await;
            // The portable brain (or Settings) moved voice control's model: the Thinking slot follows.
            let voice_key = db.setting_get("device.voice.localModel").ok().flatten().unwrap_or_default();
            if st.adopt_thinking(&voice_key) {
                state::save(&db, &st)?;
                b = board::build(&c, &b.system, &st, jobs());
            }
            let gaming = b.presets.iter().find(|p| p.builtin && p.name == "Gaming").map(|p| p.picks.clone()).unwrap_or_default();
            let installed = |id: &str| b.slots.iter().flat_map(|v| v.recs.iter()).any(|r| r.model.id == id && r.model.installed);
            let swapped = st.game_swap(b.system.game_mode, &gaming, &installed);
            for s in &swapped {
                save_apply(&db, &st, &c, *s)?;
            }
            if health_fallback(&db, &c, &b, &mut st) || !swapped.is_empty() {
                b = board::build(&c, &b.system, &st, jobs());
            }
            if weekly::due(st.weekly.last_check, now_ms()) {
                let app2 = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = weekly_check(&app2).await;
                });
            }
            ok(serde_json::to_value(b).unwrap_or_default())
        }
        "offer" => {
            let slot = slot_arg(&a)?;
            let (_, b, _) = board_now(&app, false).await;
            let m = model_in(&b, slot, str_arg(&a, "model")).ok_or_else(|| err("That model isn't a choice for this slot."))?;
            let base = probe::models_base(&app, &db);
            let dest = destination(&base, &m);
            if dest.is_empty() {
                return ok(json!({ "unavailable": format!("Omnex can't download {} by itself yet. {}", m.name, m.note) }));
            }
            ok(json!({ "offer": download::offer(&m, &dest, b.system.disk_free_mb) }))
        }
        "switch" => do_switch(&app, slot_arg(&a)?, str_arg(&a, "model"), a["force"].as_bool().unwrap_or(false)).await,
        "download" => {
            let slot = slot_arg(&a)?;
            let (_, b, _) = board_now(&app, false).await;
            let m = model_in(&b, slot, str_arg(&a, "model")).ok_or_else(|| err("That model isn't a choice for this slot."))?;
            if crate::gateway::offline(&db) {
                return Err(err("Downloads need internet. Turn off Offline mode first."));
            }
            ok(json!({ "job": start_download(&app, slot, m, current_in(&b, slot), tester(&app, &b, slot)) }))
        }
        "jobs" => ok(json!(jobs())),
        // What a slot runs now (voice control's recognizer reads this; falls back to its default on null).
        "use" => ok(json!(adapter::current(&db, slot_arg(&a)?))),
        "rollback" => {
            let slot = slot_arg(&a)?;
            let mut st = state::load(&db, &c);
            let back = switch::rollback(&mut st, slot).map_err(err)?;
            let changed = save_apply(&db, &st, &c, slot)?;
            ok(json!({ "model": back, "changed": changed }))
        }
        "backup" => {
            let slot = slot_arg(&a)?;
            let mut st = state::load(&db, &c);
            st.picks.entry(slot).or_default().backup = Some(str_arg(&a, "model").to_string()).filter(|m| !m.is_empty());
            state::save(&db, &st)?;
            ok(json!(true))
        }
        "priority" => {
            let mut st = state::load(&db, &c);
            st.priority = match a["promote"].as_str().and_then(Slot::parse) {
                Some(s) => plan::promote(&st.priority, s),
                None => a["order"].as_array().map(|o| o.iter().filter_map(|s| s.as_str().and_then(Slot::parse)).collect()).unwrap_or_else(|| plan::VOICE_PRIORITY.to_vec()),
            };
            state::save(&db, &st)?;
            ok(json!(st.priority))
        }
        "preset" => apply_preset(&app, str_arg(&a, "name")).await,
        "presetSave" => {
            let name = str_arg(&a, "name");
            if name.is_empty() || name.len() > 40 {
                return Err(err("Give the preset a short name."));
            }
            let mut st = state::load(&db, &c);
            let picks = Slot::ALL.into_iter().map(|s| (s, st.pick(s).main)).filter(|p| !p.1.is_empty()).collect();
            st.presets.retain(|p| !p.name.eq_ignore_ascii_case(name));
            st.presets.push(Preset { name: name.into(), builtin: false, about: "Your preset.".into(), picks });
            state::save(&db, &st)?;
            ok(json!(true))
        }
        "presetDelete" => {
            let mut st = state::load(&db, &c);
            st.presets.retain(|p| !p.name.eq_ignore_ascii_case(str_arg(&a, "name")));
            state::save(&db, &st)?;
            ok(json!(true))
        }
        "settings" => {
            let slot = slot_arg(&a)?;
            let s: ModelSettings = serde_json::from_value(a["settings"].clone()).unwrap_or_default();
            let mut st = state::load(&db, &c);
            st.picks.entry(slot).or_default().settings = s;
            state::save(&db, &st)?;
            ok(json!(true))
        }
        "auto" => {
            let mut st = state::load(&db, &c);
            for (k, v) in [("onFailure", &mut st.auto.on_failure), ("gameMode", &mut st.auto.game_mode), ("byDifficulty", &mut st.auto.by_difficulty)] {
                if let Some(b) = a[k].as_bool() {
                    *v = b;
                }
            }
            state::save(&db, &st)?;
            ok(serde_json::to_value(&st.auto).unwrap_or_default())
        }
        "benchmark" => {
            let slot = slot_arg(&a)?;
            let (_, b, mut st) = board_now(&app, false).await;
            let m = model_in(&b, slot, str_arg(&a, "model")).ok_or_else(|| err("That model isn't a choice for this slot."))?;
            if let Some(p) = needs_server(&b, &m) {
                return ok(json!({ "needsServer": p }));
            }
            let _busy = BUSY.lock().await;
            let r = tester(&app, &b, slot).test(slot, &m).await;
            if !r.skipped && r.error.is_none() && r.total > 0 {
                st.measured.insert(m.id.clone(), super::rank::Measured { ms: r.ms, score: r.score(), at: now_ms() });
                state::save(&db, &st)?;
            }
            ok(json!(r))
        }
        "failed" | "ok" => {
            let slot = slot_arg(&a)?;
            let mut st = state::load(&db, &c);
            let names = |id: &str| adapter::model_for(id, &c).map(|m| m.name).unwrap_or_else(|| id.to_string());
            let note = if op == "failed" { switch::report_failure(&mut st, slot, str_arg(&a, "error"), &names).map(|x| x.1) } else { switch::report_ok(&mut st, slot).then(|| "Back on the main model.".to_string()) };
            save_apply(&db, &st, &c, slot)?;
            ok(json!({ "note": note }))
        }
        "dismiss" => {
            let mut st = state::load(&db, &c);
            st.weekly.dismissed.push(str_arg(&a, "id").to_string());
            state::save(&db, &st)?;
            ok(json!(true))
        }
        "weekly" => weekly_check(&app).await,
        "startServer" => {
            let p = str_arg(&a, "provider");
            if !["lmstudio", "ollama"].contains(&p) {
                return Err(err("Only LM Studio or Ollama."));
            }
            crate::local_server::local_server_control(app.clone(), p.into(), "start".into()).await?;
            probe::forget();
            ok(json!(true))
        }
        _ => Err(err("Unknown model slots request.")),
    }
}

/// Applies a preset's models that are on this PC at once, then tests each change in the background and
/// puts back any that fails (the owner sees the reports on the board).
async fn apply_preset(app: &AppHandle, name: &str) -> AppResult<Value> {
    let (c, b, mut st) = board_now(app, false).await;
    let p = super::rank::match_preset(name, &b.presets).cloned().ok_or_else(|| err(format!("There's no preset called “{name}”.")))?;
    let db = app.state::<Db>();
    let mut changed = Vec::new();
    let mut missing = Vec::new();
    for (slot, id) in &p.picks {
        match model_in(&b, *slot, id) {
            Some(m) if m.installed && st.pick(*slot).main != m.id => {
                st.set_main(*slot, &m.id);
                changed.push((*slot, current_in(&b, *slot), m));
            }
            Some(m) if !m.installed => missing.push(m.name),
            _ => {}
        }
    }
    st.active_preset = Some(p.name.clone());
    state::save(&db, &st)?;
    for (slot, _, _) in &changed {
        let _ = save_apply(&db, &st, &c, *slot);
    }
    let count = changed.len();
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let _busy = BUSY.lock().await;
        for (slot, from, m) in changed {
            let r = tester(&app2, &b, slot).test(slot, &m).await;
            let db = app2.state::<Db>();
            let mut st = state::load(&db, &c);
            if r.failed() && from.is_some() {
                let _ = switch::rollback(&mut st, slot);
            }
            let rep = switch::SwitchReport { slot: Some(slot), from: from.map(|f| f.id), to: m.id.clone(), verdict: switch::verdict(None, &r), applied: !r.failed(), message: if r.failed() { format!("{} failed its test, so the old model is back.", m.name) } else { format!("{} passed its test.", m.name) }, after: r, at: now_ms(), ..Default::default() };
            st.reports.insert(slot, rep);
            let _ = save_apply(&db, &st, &c, slot);
        }
    });
    Ok(json!({ "preset": p.name, "changed": count, "missing": missing }))
}

/// One-press setup (onepress/real.rs): puts `model` in a slot and waits. Downloads it through the verified
/// downloads when it isn't on this PC, tests it on this PC and switches only when it passes (the same steps as the
/// Models sheet). Ok(message) when the slot uses it.
pub(crate) async fn setup_slot(app: &AppHandle, slot: Slot, model: &str) -> Result<String, String> {
    probe::forget();
    let (c, b, mut st) = board_now(app, true).await;
    let to = model_in(&b, slot, model).ok_or_else(|| format!("{model} isn't a choice for {}", slot.label()))?;
    if st.active(slot).as_deref() == Some(to.id.as_str()) && to.installed {
        return Ok(format!("{} already uses {}.", slot.label(), to.name));
    }
    if let Some(p) = needs_server(&b, &to) {
        return Err(format!("{} isn't running", if p == "ollama" { "Ollama" } else { "LM Studio" }));
    }
    let from = current_in(&b, slot);
    let t = tester(app, &b, slot);
    let db = app.state::<Db>();
    let report = if to.installed {
        let _busy = BUSY.lock().await;
        switch_with(&mut st, slot, from.as_ref(), &to, &t, false, now_ms()).await
    } else {
        if crate::gateway::offline(&db) {
            return Err("downloads need internet (Offline mode is on)".into());
        }
        let _busy = BUSY.lock().await;
        let fetcher = RealFetcher { app: app.clone(), base: probe::models_base(app, &db) };
        let job = Job { id: format!("{}-{}", now_ms(), slot.key()), slot: Some(slot), model: to.id.clone(), ..Default::default() };
        let done = download::run(job, &mut st, from.as_ref(), &to, &fetcher, &t, &now_ms, &|_| {}).await;
        probe::forget();
        match done.report {
            Some(r) => r,
            None => {
                let _ = state::save(&db, &st);
                return Err(done.line);
            }
        }
    };
    if report.applied {
        save_apply(&db, &st, &c, slot).map_err(|e| e.to_string())?;
        let _ = db.audit("modelSlots.onepress", &format!("{} → {}", slot.key(), to.id));
        Ok(report.message)
    } else {
        let _ = state::save(&db, &st);
        Err(if report.message.is_empty() { format!("{} didn't pass its test here", to.name) } else { report.message })
    }
}

/// One-press setup: this PC's reading, the slot models on this PC (ids) and each slot's active model.
pub(crate) async fn onepress_view(app: &AppHandle, fresh: bool) -> (super::detect::System, Vec<String>, std::collections::BTreeMap<String, String>) {
    let (_, b, st) = board_now(app, fresh).await;
    let installed = b.slots.iter().flat_map(|v| v.recs.iter()).filter(|r| r.model.installed).map(|r| r.model.id.clone()).collect();
    let active = Slot::ALL.into_iter().filter_map(|s| st.active(s).map(|id| (s.key().to_string(), id))).collect();
    (b.system, installed, active)
}
