//! The Tauri commands for "update voice commands": scan, the background AI job, the review kept between
//! windows, learned commands (load, save, switch, remove, export, import) and opening a learned target.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU8;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use super::job::{self, Event, Job, JobStatus, Queue};
use super::names::lower;
use super::open::{resolve_open, OpenPlan};
use super::scan::{default_code_roots, scan_full, Budget};
use super::store;
use super::suggest::{ai_batches, ai_order, editors, plain_commands};
use super::{Candidate, RealFs, ScanInput, Target, FOUND_EVENT, PROGRESS_EVENT, SCAN_KEY};
use crate::error::{AppError, AppResult};
use crate::storage::Db;

#[derive(Deserialize, Default)]
#[serde(default)]
struct ScanPrefs {
    roots: Vec<String>,
    exclude: Vec<String>,
}

fn scan_prefs(db: &Db) -> ScanPrefs {
    db.setting_get(SCAN_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

pub(super) fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

fn drives() -> Vec<PathBuf> {
    if cfg!(windows) { (b'C'..=b'Z').map(|c| PathBuf::from(format!("{}:\\", c as char))).filter(|p| p.is_dir()).collect() } else { Vec::new() }
}

/// A local AI on this computer: the voice control's local model first, then LM Studio, llama.cpp, Ollama.
/// Never a cloud model (a "local" server that isn't on this computer, or a cloud model name, is skipped).
async fn pick_local(app: &AppHandle) -> Option<(String, String, String)> {
    let (preferred, endpoints) = {
        let db = app.state::<Db>();
        let pref = db.setting_get("device.voice.localModel").ok().flatten().unwrap_or_default();
        let eps: Vec<(&'static str, String)> = ["lmstudio", "llamacpp", "ollama"].iter().filter_map(|id| crate::providers::def(id).map(|d| (d.id, crate::gateway::endpoint(&db, d)))).collect();
        (pref, eps)
    };
    let pref = crate::voice::split_model_key(&preferred).map(|(p, m)| (p.to_string(), m.to_string()));
    let mut order = endpoints;
    if let Some((p, _)) = &pref {
        order.sort_by_key(|(id, _)| if id == p { 0 } else { 1 });
    }
    for (pid, ep) in order {
        let Some(d) = crate::providers::def(pid) else { continue };
        let Ok(Ok(models)) = tokio::time::timeout(std::time::Duration::from_secs(4), crate::providers::list_models(d, &ep, None)).await else { continue };
        let usable: Vec<_> = models.into_iter().filter(|m| !m.cloud && !lower(&m.id).contains("embed") && crate::providers::effective_kind(d, &ep, &m.id) == crate::providers::Kind::Local).collect();
        let chosen = pref.as_ref().filter(|(p, _)| p == pid).and_then(|(_, m)| usable.iter().find(|x| &x.id == m)).or_else(|| usable.first());
        if let Some(m) = chosen {
            return Some((pid.to_string(), m.id.clone(), format!("{} · {}", d.label, m.id)));
        }
    }
    None
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub targets: Vec<Target>,
    /// Plain commands for every new thing; the AI's suggestions arrive later (`FOUND_EVENT`).
    pub candidates: Vec<Candidate>,
    /// Which local AI is suggesting ("" = none).
    pub ai: String,
    pub note: Option<String>,
    pub roots: Vec<String>,
    pub took_ms: u64,
    /// Folders listed, and whether the time budget ran out before every folder was seen.
    pub listed: usize,
    pub out_of_budget: bool,
    pub job: Option<JobStatus>,
}

fn emit_event(app: &AppHandle, e: Event) {
    let _ = match e {
        Event::Progress(s) => app.emit(PROGRESS_EVENT, s),
        Event::Found(f) => app.emit(FOUND_EVENT, f),
    };
}

/// Runs the job in the background until it is done, paused or stopped.
fn spawn_runner(app: &AppHandle, id: String, flag: Arc<AtomicU8>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let db = app.state::<Db>();
        let Ok(Some(j)) = job::load_job(&db) else { return };
        let (pid, model) = (j.provider.clone(), j.model.clone());
        let ask = |system: String, user: String| {
            let (app, pid, model) = (app.clone(), pid.clone(), model.clone());
            async move { crate::gateway::one_shot_fast(&app, &pid, &model, &system, &user, 1500).await.map_err(|e| e.to_string()) }
        };
        let emit = |e: Event| emit_event(&app, e);
        let _ = job::run(&db, &id, &flag, ask, &emit).await;
    });
}

/// Scans this computer: plain commands for every thing not in `known` (ids from the last scan) come back at
/// once; with `use_ai`, every new thing then goes to the local AI in the background. `more` = a bigger
/// time budget and deeper folders.
#[tauri::command]
pub async fn voice_commands_scan(app: AppHandle, known: Vec<String>, use_ai: bool, more: Option<bool>) -> AppResult<ScanReport> {
    let started = std::time::Instant::now();
    // A scan without the AI (Omnex looking for new apps by itself) leaves a running review and its AI job alone.
    if use_ai {
        let _ = app.emit(PROGRESS_EVENT, serde_json::json!({ "stage": "scan", "done": 0, "total": 1 }));
        job::stop_any();
    }
    let (prefs, omnex_projects, omnex_chats) = {
        let db = app.state::<Db>();
        let prefs = scan_prefs(&db);
        let projects: Vec<String> = db.projects().map(|v| v.into_iter().map(|p| p.name).collect()).unwrap_or_default();
        let chats: Vec<String> = db.conversations().map(|v| v.into_iter().filter(|c| !c.temporary && !c.archived).map(|c| c.title).collect()).unwrap_or_default();
        (prefs, projects, chats)
    };
    let uninstall: Vec<(String, Option<String>)> = crate::installs::maker::uninstall_list().await.into_iter().map(|a| (a.name, a.icon)).collect();
    let tools: Vec<(String, String)> = crate::installs::maker::statuses().await.into_iter().filter(|s| s.installed == Some(true)).filter_map(|s| Some((s.id, s.path?))).collect();
    let exclude = prefs.exclude.clone();
    let roots_pref = prefs.roots.clone();
    let budget = if more == Some(true) { Budget::more() } else { Budget::normal() };
    let (found, roots) = tokio::task::spawn_blocking(move || {
        let h = home();
        let set: Vec<PathBuf> = roots_pref.iter().map(|r| r.trim()).filter(|r| !r.is_empty()).map(PathBuf::from).collect();
        let roots = if set.is_empty() { default_code_roots(&RealFs, &drives(), h.as_deref()) } else { set };
        let input = ScanInput { code_roots: roots.clone(), home: h, exclude, start_menu: crate::actions::start_menu_apps(), uninstall, tools, omnex_projects, omnex_chats, budget };
        (scan_full(&RealFs, &input), roots.iter().map(|r| r.to_string_lossy().into_owned()).collect::<Vec<_>>())
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?;
    let targets = found.targets;
    let known: HashSet<String> = known.into_iter().collect();
    let new: Vec<Target> = targets.iter().filter(|t| !known.contains(&t.id)).cloned().collect();
    let candidates = plain_commands(&new, &targets);
    let mut ai_label = String::new();
    let mut note = found.out_of_budget.then(|| format!("Stopped looking for projects after {} folders to keep this quick. Press “Include more” to look longer and deeper.", found.listed));
    let mut status = None;
    if use_ai {
        let db = app.state::<Db>();
        job::clear(&db)?;
    }
    if use_ai && !new.is_empty() {
        match pick_local(&app).await {
            None => note = Some("No local AI is running, so these are plain “open” commands. Start LM Studio (or llama.cpp or Ollama) and update again for nicknames and groups.".into()),
            Some((pid, model, label)) => {
                ai_label = label.clone();
                let order = ai_order(&new);
                let queue = Queue { batches: ai_batches(&order), editors: editors(&targets).into_iter().cloned().collect() };
                let j = Job { id: uuid::Uuid::new_v4().to_string(), status: "running".into(), total: queue.batches.len(), things: order.len(), ai: label, provider: pid, model, started_at: crate::storage::now_ms(), ..Default::default() };
                let db = app.state::<Db>();
                job::create(&db, &j, &queue)?;
                let flag = job::claim(&j.id);
                spawn_runner(&app, j.id.clone(), flag);
                status = Some(JobStatus::from(j));
            }
        }
    }
    {
        let db = app.state::<Db>();
        // Counts only, never names or paths.
        let _ = db.audit("voice.scan", &format!("{} targets, {} new, {} plain commands, ai {}", targets.len(), new.len(), candidates.len(), if ai_label.is_empty() { "none" } else { "local" }));
    }
    Ok(ScanReport { targets, candidates, ai: ai_label, note, roots, took_ms: started.elapsed().as_millis() as u64, listed: found.listed, out_of_budget: found.out_of_budget, job: status })
}

/// The AI job now (None when there is none). A job left running when Omnex closed shows as paused.
#[tauri::command]
pub fn voice_scan_job_status(app: AppHandle) -> AppResult<Option<JobStatus>> {
    job::status(&app.state::<Db>())
}

/// pause | resume | stop. Stopping keeps every suggestion made so far.
#[tauri::command]
pub fn voice_scan_job_control(app: AppHandle, action: String) -> AppResult<Option<JobStatus>> {
    let db = app.state::<Db>();
    let Some(mut j) = job::load_job(&db)? else { return Ok(None) };
    let what = match action.as_str() {
        "pause" => job::PAUSE,
        "stop" => job::STOP,
        "resume" => job::RUN,
        _ => return Err(AppError::Invalid("Unknown action.".into())),
    };
    if job::signal(&j.id, what) {
        if what == job::RUN {
            j.status = "running".into();
        }
        return Ok(Some(j.into()));
    }
    // No runner in this run of Omnex: change the saved state, or start one to resume.
    match what {
        job::RUN if j.status != "done" && j.status != "stopped" => {
            j.status = "running".into();
            j.note = None;
            job::save_job(&db, &j)?;
            let flag = job::claim(&j.id);
            spawn_runner(&app, j.id.clone(), flag);
        }
        job::PAUSE if j.status == "running" => {
            j.status = "paused".into();
            job::save_job(&db, &j)?;
        }
        job::STOP if j.status == "running" || j.status == "paused" => {
            j.status = "stopped".into();
            job::save_job(&db, &j)?;
        }
        _ => {}
    }
    let s = JobStatus::from(j);
    let _ = app.emit(PROGRESS_EVENT, s.clone());
    Ok(Some(s))
}

/// Every suggestion the AI made in this job so far.
#[tauri::command]
pub fn voice_scan_job_results(app: AppHandle) -> AppResult<Vec<Candidate>> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        store::ai_all(c)
    })
}

/// The review waiting to be saved (the window's own JSON), so a closed window or a failed save loses nothing.
#[tauri::command]
pub fn voice_scan_pending_get(app: AppHandle) -> AppResult<Option<String>> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        store::state_get(c, "pending")
    })
}

#[tauri::command]
pub fn voice_scan_pending_put(app: AppHandle, review: String) -> AppResult<()> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        store::state_set(c, "pending", &review)
    })
}

/// Forgets the review, and with `job` also the AI job and its suggestions.
#[tauri::command]
pub fn voice_scan_discard(app: AppHandle, job: bool) -> AppResult<()> {
    let db = app.state::<Db>();
    db.with_conn(|c| {
        store::ready(c)?;
        store::state_del(c, "pending")
    })?;
    if job {
        job::stop_any();
        job::clear(&db)?;
    }
    Ok(())
}

/// Every learned command and remembered target (moved in from the old setting the first time).
#[tauri::command]
pub async fn voice_learned_get(app: AppHandle) -> AppResult<String> {
    crate::error::blocking(move || {
        let db = app.state::<Db>();
        let s = db.with_conn(|c| {
            store::ready(c)?;
            store::load(c)
        })?;
        store::js(&s)
    })
    .await
}

/// Replaces the whole list (the window checked every command first). Returns how many were kept.
#[tauri::command]
pub async fn voice_learned_save(app: AppHandle, store: String) -> AppResult<usize> {
    let parsed: store::LearnedStore = serde_json::from_str(&store).map_err(|_| AppError::Invalid("That list of voice commands couldn't be read.".into()))?;
    crate::error::blocking(move || {
        app.state::<Db>().with_conn(|c| {
            store::ready(c)?;
            store::save_all(c, &parsed)
        })
    })
    .await
}

#[tauri::command]
pub fn voice_learned_set_on(app: AppHandle, phrases: Vec<String>, on: bool) -> AppResult<usize> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        store::set_on(c, &phrases, on)
    })
}

#[tauri::command]
pub fn voice_learned_remove(app: AppHandle, phrases: Vec<String>) -> AppResult<usize> {
    app.state::<Db>().with_conn(|c| {
        store::ready(c)?;
        store::remove(c, &phrases)
    })
}

/// Saves every learned command to a JSON file the owner picks. Returns the path (None = cancelled).
#[tauri::command]
pub async fn voice_learned_export(app: AppHandle) -> AppResult<Option<String>> {
    crate::error::blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let s = app.state::<Db>().with_conn(|c| {
            store::ready(c)?;
            store::load(c)
        })?;
        let name = format!("omnex-voice-commands-{}.json", chrono::Local::now().format("%Y-%m-%d"));
        let Some(path) = app.dialog().file().set_title("Export voice commands").set_file_name(&name).add_filter("JSON", &["json"]).blocking_save_file() else { return Ok(None) };
        let path = path.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        let text = serde_json::to_string_pretty(&serde_json::json!({ "omnex": "voice-commands", "v": 1, "commands": s.commands, "targets": s.targets, "scannedAt": s.scanned_at })).map_err(|e| AppError::Invalid(e.to_string()))?;
        std::fs::write(&path, text)?;
        Ok(Some(path.display().to_string()))
    })
    .await
}

/// Reads a JSON file the owner picks (the window checks every command and adds them switched off).
#[tauri::command]
pub async fn voice_learned_import_pick(app: AppHandle) -> AppResult<Option<String>> {
    crate::error::blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let Some(f) = app.dialog().file().set_title("Import voice commands").add_filter("JSON", &["json"]).blocking_pick_file() else { return Ok(None) };
        let p = f.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        if std::fs::metadata(&p)?.len() > 200 * 1024 * 1024 {
            return Err(AppError::Invalid("That file is larger than 200 MB.".into()));
        }
        Ok(Some(std::fs::read_to_string(&p)?))
    })
    .await
}

/// How many Start menu apps there are (a cheap check, every few minutes, for "something new was installed").
#[tauri::command]
pub async fn voice_apps_count() -> AppResult<usize> {
    tokio::task::spawn_blocking(|| crate::actions::start_menu_apps().len()).await.map_err(|e| AppError::Invalid(e.to_string()))
}

/// The code folders Omnex would scan when none are set (for the Settings card's hint).
#[tauri::command]
pub async fn voice_scan_default_roots() -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(|| default_code_roots(&RealFs, &drives(), home().as_deref()).into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))
}

/// Opens a learned target (an app's program file, a folder, or a folder in an editor). Checked again here.
#[tauri::command]
pub async fn voice_learned_open(app: AppHandle, target: String, editor: Option<String>) -> AppResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let db = app.state::<Db>();
    let view = db.with_conn(|c| {
        store::ready(c)?;
        store::open_view(c, &target, editor.as_deref())
    })?;
    let exclude = scan_prefs(&db).exclude;
    let plan = resolve_open(&RealFs, &view, &target, editor.as_deref(), &exclude);
    let _ = db.audit("voice.learned", if plan.is_ok() { "open ok" } else { "open refused" });
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = |p: &Path| p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    match plan.map_err(AppError::Invalid)? {
        OpenPlan::Path(p) => {
            app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))?;
            Ok(format!("Opened {}.", name(&p)))
        }
        OpenPlan::Spawn(exe, args) => {
            let mut c = std::process::Command::new(&exe);
            c.args(&args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            if let Some(dir) = exe.parent() {
                c.current_dir(dir);
            }
            c.spawn().map_err(|e| AppError::Invalid(format!("Couldn't start {}: {e}", name(&exe))))?;
            Ok(match args.iter().find(|a| !a.starts_with('-')) {
                Some(dir) => format!("Opened {} in {}.", name(Path::new(dir)), stem(&exe)),
                None => format!("Opened {}.", stem(&exe)),
            })
        }
    }
}
