//! The one command the Local AI Center panel and the voice use: `onepress_call(op, args)`.
//! Ops: scan (read the PC + online check + plan), plan (re-plan after a checklist, budget or drive change, no
//! network), install (the automatic run in the background), status, settings, history, upgrade (the monthly
//! check's yes / not now) and monthly (run the check now). Progress is sent as `omnex://onepress`.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use super::curated::{Candidate, Curated};
use super::online::{self, Online};
use super::pick::{self, Inputs, Places, Plan};
use super::real::{Net, Real};
use super::specs::{self, Specs};
use super::store::{self, Run, Settings};
use super::{Feature, monthly, writes};
use crate::error::{AppError, AppResult};
use crate::storage::{Db, now_ms};

/// Sent with the run's progress.
pub const EVENT: &str = "omnex://onepress";
/// The Library's folder setting (library.rs).
const LIBRARY_FOLDER: &str = "device.libraryFolder";

/// What a scan found, kept so checklist changes re-plan without reading the PC or the internet again.
#[derive(Clone, Debug, Default)]
struct Scan {
    specs: Specs,
    candidates: Vec<Candidate>,
    online: Online,
    current: BTreeMap<Feature, String>,
    installed: BTreeSet<String>,
    measured: BTreeMap<String, f32>,
    refs: BTreeMap<String, String>,
    omnex_dir: Option<String>,
    library_dir: Option<String>,
    curated_version: u32,
    curated_updated: String,
}

static SCAN: LazyLock<Mutex<Option<Scan>>> = LazyLock::new(|| Mutex::new(None));
static RUN: LazyLock<Mutex<Option<Run>>> = LazyLock::new(|| Mutex::new(None));

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Choices {
    pub off: Vec<Feature>,
    pub budget_gb: Option<f32>,
    pub drive: Option<String>,
    pub delete: Vec<String>,
}

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

fn running() -> bool {
    RUN.lock().ok().and_then(|r| r.as_ref().map(|r| r.status == "running")).unwrap_or(false)
}

/// The run so far: kept for `status`, sent to the panel and saved in the history.
pub(crate) fn progress(app: &AppHandle, run: &Run) {
    if let Ok(mut r) = RUN.lock() {
        *r = Some(run.clone());
    }
    let _ = app.emit(EVENT, run);
    let _ = store::record(&app.state::<Db>(), run);
}

async fn read(app: &AppHandle, with_online: bool) -> Scan {
    let db = app.state::<Db>();
    let (system, slot_installed, slot_active) = crate::model_slots::service::onepress_view(app, true).await;
    let drives = tauri::async_runtime::spawn_blocking(specs::read_drives).await.unwrap_or_default();
    let ollama_dir = tauri::async_runtime::spawn_blocking(specs::read_ollama_dir).await.unwrap_or_default();
    let sp = specs::from_system(&system, drives, &specs::os_name(), &ollama_dir.display().to_string());
    let curated = Curated::builtin();
    let (found, online) = if with_online && !crate::gateway::offline(&db) {
        online::check(&Net, &curated, now_ms()).await
    } else {
        (vec![], Online { status: "skipped".into(), at: now_ms(), ..Default::default() })
    };
    let candidates = online::merge(&curated, &found);
    let lib_folder = crate::library::folder(app).ok();
    let owned: Vec<String> = lib_folder.as_deref().map(|d| crate::library::owned_in(d).into_iter().map(|o| o.file).collect()).unwrap_or_default();
    // Archives already in the Library's default folder stay where they are (no folder change hides them).
    let library_dir = db.setting_get(LIBRARY_FOLDER).ok().flatten().filter(|s| !s.trim().is_empty()).or_else(|| (!owned.is_empty()).then(|| lib_folder.map(|d| d.display().to_string())).flatten());
    let mut installed: BTreeSet<String> = sp.ollama_models.iter().map(|(t, _)| format!("ollama:{}", super::curated::normalize_tag(t))).collect();
    installed.extend(slot_installed.iter().map(|id| format!("slot:{id}")));
    installed.extend(owned.iter().filter_map(|f| writes::library_id(f)));
    let get = |k: &str| db.setting_get(k).ok().flatten();
    let slot = |k: &str| slot_active.get(k).cloned();
    let current = writes::current_of(&get, &slot, writes::router_target(get("router.rules").as_deref()), &owned);
    let measured = store::measured(&db).into_iter().map(|(k, t)| (k, t.tok_s)).collect();
    Scan {
        refs: writes::refs_of(&get),
        // The Installs folder, or the one Omnex already uses by default when it exists (speech files found there stay found).
        omnex_dir: db.setting_get(crate::installs::place::BASE_SETTING).ok().flatten().filter(|s| !s.trim().is_empty()).or_else(|| {
            let base = crate::model_slots::probe::models_base(app, &db);
            base.is_dir().then(|| base.display().to_string())
        }),
        library_dir,
        specs: sp,
        candidates,
        online,
        current,
        installed,
        measured,
        curated_version: curated.version,
        curated_updated: curated.updated,
    }
}

/// A folder on a drive: "G:\" + "OmnexModels".
fn on_drive(mount: &str, name: &str) -> String {
    let sep = if mount.contains('\\') || mount.ends_with(':') { "\\" } else { "/" };
    format!("{}{sep}{name}", mount.trim_end_matches(['\\', '/']))
}

/// The plan for a scan with the owner's choices (and saved settings for what they leave out).
fn plan_of(s: &Scan, ch: &Choices, saved: &Settings) -> Plan {
    let drives = &s.specs.drives;
    let want = ch.drive.clone().or(saved.drive.clone());
    let drive = want.as_deref().and_then(|w| drives.iter().find(|d| d.mount.eq_ignore_ascii_case(w))).or_else(|| specs::roomiest(drives)).cloned().unwrap_or_default();
    let place = |folder: String| {
        let d = specs::drive_of(&folder, drives).cloned().unwrap_or_default();
        (folder, d.mount, d.free_mb)
    };
    let places = Places {
        ollama: place(s.specs.ollama_dir.clone()),
        omnex: place(s.omnex_dir.clone().unwrap_or_else(|| on_drive(&drive.mount, "OmnexModels"))),
        library: place(s.library_dir.clone().unwrap_or_else(|| on_drive(&drive.mount, "OmnexLibrary"))),
    };
    let budget = ch.budget_gb.filter(|g| *g >= 1.0).map(|g| (g * 1024.0) as u64).or(saved.budget_mb()).unwrap_or_else(|| pick::default_budget(drive.free_mb));
    let off: BTreeSet<Feature> = ch.off.iter().copied().collect();
    let exclude = BTreeSet::new();
    let inp = Inputs {
        specs: &s.specs,
        candidates: &s.candidates,
        current: &s.current,
        installed: &s.installed,
        measured: &s.measured,
        off: &off,
        budget_mb: budget,
        drive: drive.mount.clone(),
        places,
        refs: &s.refs,
        exclude: &exclude,
    };
    pick::plan(&inp)
}

fn answer(s: &Scan, plan: &Plan, db: &Db) -> Value {
    json!({
        "specs": s.specs,
        "plan": plan,
        "online": s.online,
        "curatedVersion": s.curated_version,
        "curatedUpdated": s.curated_updated,
        "settings": store::settings(db),
        "monthly": store::monthly(db),
        "run": RUN.lock().ok().and_then(|r| r.clone()),
    })
}

/// Starts the automatic run in the background.
fn start(app: &AppHandle, plan: Plan, delete: BTreeSet<String>, from: &str, scan: &Scan) -> AppResult<()> {
    if running() {
        return Err(err("The setup is already running."));
    }
    let db = app.state::<Db>();
    if crate::gateway::offline(&db) && plan.items.iter().any(|i| i.enabled && i.download_mb > 0) {
        return Err(err("Downloads need internet. Turn off Offline mode first, or untick the features that download."));
    }
    // Files without a folder yet go to the picked drive (Ollama's own folder never changes).
    if scan.omnex_dir.is_none()
        && let Some(d) = plan.dests.iter().find(|d| d.key == "omnex" && d.need_mb > 0)
    {
        db.setting_set(crate::installs::place::BASE_SETTING, &d.folder)?;
    }
    if scan.library_dir.is_none()
        && let Some(d) = plan.dests.iter().find(|d| d.key == "library" && d.need_mb > 0)
    {
        std::fs::create_dir_all(&d.folder)?;
        db.setting_set(LIBRARY_FOLDER, &d.folder)?;
    }
    let r = Run { at: now_ms(), status: "running".into(), total_mb: plan.total_mb, from: from.into(), ..Default::default() };
    progress(app, &r);
    let _ = db.audit("onepress.install", &format!("{} features, {} MB", plan.items.iter().filter(|i| i.enabled).count(), plan.total_mb));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let real = Real { app: app.clone() };
        let mut done = super::run::run(&real, &plan, &delete, r).await;
        done.done_at = now_ms();
        progress(&app, &done);
        let db = app.state::<Db>();
        let mut m = store::monthly(&db);
        m.last_check = done.done_at;
        m.pending.clear();
        let _ = store::set_monthly(&db, &m);
        let fails = done.steps.iter().filter(|s| s.status == "failed").count();
        let swaps = done.steps.iter().filter(|s| s.status == "swapped").count();
        let body = format!("{} features set up{}{}.", done.steps.iter().filter(|s| s.status == "done" || s.status == "swapped").count(), if swaps > 0 { format!(", {swaps} swapped after the real test") } else { String::new() }, if fails > 0 { format!(", {fails} need a look") } else { String::new() });
        crate::notify::push("models", "Local AI setup finished", &body, None, None);
    });
    Ok(())
}

fn last_scan() -> Option<Scan> {
    SCAN.lock().ok().and_then(|s| s.clone())
}

fn keep_scan(s: &Scan) {
    if let Ok(mut g) = SCAN.lock() {
        *g = Some(s.clone());
    }
}

#[tauri::command]
pub async fn onepress_call(app: AppHandle, op: String, args: Option<Value>) -> AppResult<Value> {
    let a = args.unwrap_or(Value::Null);
    let db = app.state::<Db>();
    // A bad checklist must never fall back to "everything": it's an error instead.
    let choices: Choices = if a.is_null() { Choices::default() } else { serde_json::from_value(a.clone()).map_err(|e| err(format!("Bad choices: {e}")))? };
    match op.as_str() {
        "scan" => {
            let s = read(&app, a["online"].as_bool().unwrap_or(true)).await;
            keep_scan(&s);
            let plan = plan_of(&s, &choices, &store::settings(&db));
            Ok(answer(&s, &plan, &db))
        }
        "plan" => {
            let s = match last_scan() {
                Some(s) => s,
                None => {
                    let s = read(&app, false).await;
                    keep_scan(&s);
                    s
                }
            };
            Ok(answer(&s, &plan_of(&s, &choices, &store::settings(&db)), &db))
        }
        "install" => {
            let s = last_scan().ok_or_else(|| err("Press the button to scan this PC first."))?;
            let plan = plan_of(&s, &choices, &store::settings(&db));
            start(&app, plan, choices.delete.into_iter().collect(), a["from"].as_str().unwrap_or("button"), &s)?;
            Ok(json!({ "started": true }))
        }
        "status" => Ok(json!({ "run": RUN.lock().ok().and_then(|r| r.clone()), "running": running() })),
        "settings" => {
            let s: Settings = serde_json::from_value(a["settings"].clone()).map_err(|e| err(e.to_string()))?;
            Ok(serde_json::to_value(store::set_settings(&db, s)?).unwrap_or_default())
        }
        "history" => Ok(json!(store::history(&db))),
        "upgrade" => {
            let mut m = store::monthly(&db);
            if a["yes"].as_bool() != Some(true) {
                m.pending.clear();
                m.last_check = now_ms();
                store::set_monthly(&db, &m)?;
                return Ok(json!({ "snoozed": true }));
            }
            let want: BTreeSet<Feature> = m.pending.iter().filter_map(|u| u.feature).collect();
            if want.is_empty() {
                return Err(err("There's no upgrade waiting."));
            }
            let s = read(&app, true).await;
            keep_scan(&s);
            let off: Vec<Feature> = Feature::ALL.into_iter().filter(|f| !want.contains(f)).collect();
            let plan = plan_of(&s, &Choices { off, ..Default::default() }, &store::settings(&db));
            start(&app, plan, BTreeSet::new(), "monthly", &s)?;
            Ok(json!({ "started": true }))
        }
        "monthly" => Ok(json!(check(&app).await?)),
        _ => Err(err("Unknown one-press request.")),
    }
}

/// The monthly check: a fresh scan with the online check; better picks become one ask-first notice.
async fn check(app: &AppHandle) -> AppResult<Vec<store::Upgrade>> {
    let db = app.state::<Db>();
    let s = read(app, true).await;
    keep_scan(&s);
    let plan = plan_of(&s, &Choices::default(), &store::settings(&db));
    let ups = monthly::upgrades(&plan);
    let mut m = store::monthly(&db);
    m.last_check = now_ms();
    if !ups.is_empty() {
        m.pending = ups.clone();
        m.pending_at = now_ms();
        let (title, body) = monthly::notice(&ups);
        crate::notify::push("models", &title, &body, None, None);
    }
    store::set_monthly(&db, &m)?;
    Ok(ups)
}

/// Called once a minute (automation.rs): runs the monthly check when it's due. Only after the button was used once.
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    let m = store::monthly(&db);
    let on = store::settings(&db).monthly && m.last_check > 0;
    if !monthly::due(on, crate::gateway::offline(&db), m.last_check, m.pending.len(), now_ms()) || running() {
        return;
    }
    let mut m2 = m.clone();
    m2.last_check = now_ms();
    let _ = store::set_monthly(&db, &m2);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = check(&app).await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scan() -> Scan {
        let w = super::super::tests::owner_world();
        Scan { specs: w.specs, candidates: w.candidates, current: w.current, installed: w.installed, curated_version: 1, ..Default::default() }
    }

    #[test]
    fn folders_on_the_picked_drive() {
        assert_eq!(on_drive("G:\\", "OmnexModels"), "G:\\OmnexModels");
        assert_eq!(on_drive("/", "OmnexModels"), "/OmnexModels");
        assert_eq!(on_drive("/Volumes/Big/", "OmnexLibrary"), "/Volumes/Big/OmnexLibrary");
    }

    #[test]
    fn plan_uses_the_choices_then_the_saved_settings() {
        let s = scan();
        let p = plan_of(&s, &Choices::default(), &Settings::default());
        assert_eq!(p.drive, "G:\\", "the drive with the most free space");
        assert_eq!(p.budget_mb, 240_000, "60% of its free space");
        let lib = p.dests.iter().find(|d| d.key == "library").unwrap();
        assert_eq!(lib.folder, "G:\\OmnexLibrary");
        assert_eq!(p.dests.iter().find(|d| d.key == "ollama").unwrap().folder, "G:\\Apps\\Ollama\\models", "Ollama's own folder");
        let saved = Settings { budget_gb: Some(50.0), drive: Some("N:\\".into()), monthly: true };
        let p = plan_of(&s, &Choices::default(), &saved);
        assert_eq!((p.drive.as_str(), p.budget_mb), ("N:\\", 51_200));
        assert_ne!(p.items.iter().find(|i| i.feature == Some(Feature::Knowledge)).unwrap().pick.as_ref().map(|c| c.id.as_str()), Some("library:wikipedia_en_all|maxi"), "115 GB is over a 50 GB budget");
        let p = plan_of(&s, &Choices { off: vec![Feature::Knowledge], budget_gb: Some(500.0), drive: Some("g:\\".into()), ..Default::default() }, &saved);
        assert_eq!((p.drive.as_str(), p.budget_mb, p.total_mb), ("G:\\", 512_000, 0));
    }

    #[test]
    fn choices_parse_strictly() {
        let ok: Choices = serde_json::from_value(json!({ "off": ["knowledge", "image"], "budgetGb": 100, "delete": ["qwen3:8b"], "from": "voice" })).unwrap();
        assert_eq!(ok.off, vec![Feature::Knowledge, Feature::Image]);
        assert!(serde_json::from_value::<Choices>(json!({ "off": ["everything"] })).is_err(), "an unknown feature is an error, never 'install all'");
    }

    #[test]
    fn library_folder_is_created_in_a_temp_dir() {
        let dir = std::env::temp_dir().join(format!("omnex-onepress-{}", std::process::id()));
        let folder = on_drive(&dir.display().to_string(), "OmnexLibrary");
        std::fs::create_dir_all(&folder).unwrap();
        assert!(std::path::Path::new(&folder).is_dir());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
