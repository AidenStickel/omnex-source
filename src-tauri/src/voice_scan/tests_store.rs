//! Tests for learned-command storage (thousands of rows, the one-time move from the old setting) and the
//! background AI job (pause, resume, stop, a restart, the AI going away).

use super::job::{self, Event, Job, Queue};
use super::store::{self, LearnedCommand, LearnedStore, Moved, StoredStep};
use super::*;
use crate::storage::Db;
use std::sync::atomic::{AtomicU8, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

fn cmd(i: usize, on: bool) -> LearnedCommand {
    let mut args = BTreeMap::new();
    args.insert("target".to_string(), serde_json::json!(format!("project:n:/code/p{i}")));
    args.insert("label".to_string(), serde_json::json!(format!("Project {i}")));
    LearnedCommand { phrase: format!("open project number {i}"), kind: "project".into(), steps: vec![StoredStep { action: "open_target".into(), args }], targets: vec![format!("project:n:/code/p{i}")], source: "plain".into(), on, extra: BTreeMap::new() }
}

fn big_store(n: usize) -> LearnedStore {
    let commands: Vec<LearnedCommand> = (0..n).map(|i| cmd(i, i % 3 != 0)).collect();
    let targets = (0..n)
        .map(|i| {
            let id = format!("project:n:/code/p{i}");
            (id.clone(), Target { id, kind: "project".into(), name: format!("p{i}"), path: format!("N:/code/p{i}"), ..Default::default() })
        })
        .collect();
    LearnedStore { v: 1, commands, targets, scanned_at: 42 }
}

fn db() -> Db {
    let db = Db::open_in_memory().unwrap();
    db.with_conn(store::ready).unwrap();
    db
}

#[test]
fn ten_thousand_learned_commands_save_load_and_switch_quickly() {
    let db = db();
    let s = big_store(10_000);
    let t = Instant::now();
    assert_eq!(db.with_conn(|c| store::save_all(c, &s)).unwrap(), 10_000);
    let saved_ms = t.elapsed().as_millis();
    let t = Instant::now();
    let back = db.with_conn(|c| store::load(c)).unwrap();
    let loaded_ms = t.elapsed().as_millis();
    println!("10,000 commands: saved in {saved_ms} ms, loaded in {loaded_ms} ms");
    assert_eq!(back, s, "every command and target comes back, in order");
    assert!(saved_ms < 5_000 && loaded_ms < 5_000, "saved {saved_ms} ms, loaded {loaded_ms} ms");
    assert_eq!(db.with_conn(|c| store::counts(c)).unwrap(), (10_000, 6_666));
    // Bulk switch and remove.
    let all: Vec<String> = s.commands.iter().map(|c| c.phrase.clone()).collect();
    assert_eq!(db.with_conn(|c| store::set_on(c, &all, true)).unwrap(), 10_000);
    assert_eq!(db.with_conn(|c| store::counts(c)).unwrap(), (10_000, 10_000));
    assert_eq!(db.with_conn(|c| store::remove(c, &all[..2_500])).unwrap(), 2_500);
    assert_eq!(db.with_conn(|c| store::counts(c)).unwrap(), (7_500, 7_500));
    // Opening one target loads just its rows, fast, and only from switched-on commands.
    let t = Instant::now();
    let view = db.with_conn(|c| store::open_view(c, "project:n:/code/p9000", None)).unwrap();
    println!("open check among 7,500 rows: {} ms", t.elapsed().as_millis());
    assert_eq!(view.commands.len(), 1);
    assert!(view.targets.contains_key("project:n:/code/p9000"));
    db.with_conn(|c| store::set_on(c, &["open project number 9000".to_string()], false)).unwrap();
    assert!(db.with_conn(|c| store::open_view(c, "project:n:/code/p9000", None)).unwrap().commands.is_empty());
    // A phrase that only contains the id as part of a longer id is not a match.
    assert!(db.with_conn(|c| store::open_view(c, "project:n:/code/p900", None)).unwrap().commands.iter().all(|c| c.steps[0].args["target"] == "project:n:/code/p900"));
}

#[test]
fn saving_drops_unusable_commands() {
    let db = db();
    let mut s = big_store(3);
    s.commands.push(LearnedCommand { phrase: "".into(), ..cmd(9, true) });
    s.commands.push(LearnedCommand { phrase: "open project number 1".into(), ..cmd(9, true) }); // repeated phrase
    s.commands.push(LearnedCommand { steps: vec![], ..cmd(10, true) });
    s.commands.push(LearnedCommand { steps: vec![StoredStep::default(); MAX_STEPS + 1], ..cmd(11, true) });
    assert_eq!(db.with_conn(|c| store::save_all(c, &s)).unwrap(), 3);
}

fn put_setting(db: &Db, value: &str) {
    // Straight into the table: bigger than any setting cap, like a list saved before the move.
    db.with_conn(|c| {
        c.execute("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?1, ?2, 0)", [LEARNED_KEY, value])?;
        Ok(())
    })
    .unwrap();
}

fn setting(db: &Db) -> Option<String> {
    db.setting_get(LEARNED_KEY).unwrap()
}

#[test]
fn the_old_setting_moves_into_the_table_once_and_is_cleared_after_checking() {
    let db = Db::open_in_memory().unwrap();
    let old = big_store(3_000);
    let json = serde_json::to_string(&old).unwrap();
    assert!(json.len() > 512 * 1024, "bigger than the old setting cap ({} bytes)", json.len());
    put_setting(&db, &json);
    db.with_conn(store::ready).unwrap();
    assert_eq!(setting(&db), None, "cleared once the copy checked out");
    let back = db.with_conn(|c| store::load(c)).unwrap();
    assert_eq!(back.commands.len(), 3_000);
    assert_eq!(back.commands, old.commands);
    assert_eq!(back.scanned_at, 42);
    // Only once: a setting written later (an older Omnex) is not moved again on its own.
    put_setting(&db, &serde_json::to_string(&big_store(1)).unwrap());
    db.with_conn(store::ready).unwrap();
    assert!(setting(&db).is_some());
}

#[test]
fn an_unreadable_setting_is_left_alone_and_nothing_breaks() {
    let db = Db::open_in_memory().unwrap();
    put_setting(&db, "{not json");
    db.with_conn(|c| {
        store::ready(c)?;
        Ok(())
    })
    .unwrap();
    assert_eq!(setting(&db).as_deref(), Some("{not json"), "never delete what couldn't be read");
    assert!(db.with_conn(|c| store::load(c)).unwrap().commands.is_empty());
    // And the move function says so.
    assert_eq!(db.with_conn(store::migrate_setting).unwrap(), Moved::KeptUnreadable);
}

#[test]
fn the_move_keeps_commands_already_in_the_table() {
    let db = db();
    let mut first = big_store(2);
    first.commands[0].on = false;
    db.with_conn(|c| store::save_all(c, &first)).unwrap();
    let mut old = big_store(4);
    old.commands[0].on = true; // the table's copy wins
    put_setting(&db, &serde_json::to_string(&old).unwrap());
    assert_eq!(db.with_conn(store::migrate_setting).unwrap(), Moved::Copied(4));
    let back = db.with_conn(|c| store::load(c)).unwrap();
    assert_eq!(back.commands.len(), 4);
    assert!(!back.commands[0].on);
    assert_eq!(setting(&db), None);
}

// ---------- the AI job ----------

/// The job runner is one per Omnex (a global); these tests take turns.
static SERIAL: Mutex<()> = Mutex::new(());

fn turn() -> std::sync::MutexGuard<'static, ()> {
    SERIAL.lock().unwrap_or_else(|e| e.into_inner())
}

fn targets(n: usize) -> Vec<Target> {
    (0..n).map(|i| Target { id: format!("project:p{i}"), kind: "project".into(), name: format!("Project {i}"), path: format!("/p{i}"), ..Default::default() }).collect()
}

fn new_job(db: &Db, n: usize) -> Job {
    let order = ai_order(&targets(n));
    let queue = Queue { batches: ai_batches(&order), editors: vec![] };
    let j = Job { id: uuid::Uuid::new_v4().to_string(), status: "running".into(), total: queue.batches.len(), things: n, ai: "test".into(), ..Default::default() };
    job::create(db, &j, &queue).unwrap();
    j
}

/// An AI that answers "go <thing 1>" for the first thing in each batch, counting calls.
fn answer(user: &str) -> String {
    let name = user.lines().nth(1).and_then(|l| l.split(" | ").nth(2)).unwrap_or("x").to_lowercase();
    format!(r#"{{"commands":[{{"phrase":"go {name}","steps":[{{"do":"open","target":"t1"}}]}}]}}"#)
}

fn block_on<F: std::future::Future>(f: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
}

#[test]
fn the_ai_job_sends_every_thing_and_saves_after_each_batch() {
    let _turn = turn();
    let db = db();
    let j = new_job(&db, 1_000); // 67 batches; the old limit was 20
    let flag = job::claim(&j.id);
    let calls = AtomicUsize::new(0);
    let events = Mutex::new(Vec::new());
    let emit = |e: Event| events.lock().unwrap().push(matches!(e, Event::Found(_)));
    let ask = |_s: String, u: String| {
        calls.fetch_add(1, Ordering::SeqCst);
        async move { Ok::<_, String>(answer(&u)) }
    };
    let t = Instant::now();
    block_on(job::run(&db, &j.id, &flag, ask, &emit)).unwrap();
    println!("67 batches in {} ms (fake AI)", t.elapsed().as_millis());
    let done = job::load_job(&db).unwrap().unwrap();
    assert_eq!((done.status.as_str(), done.done, done.total, done.found), ("done", 67, 67, 67));
    assert_eq!(calls.load(Ordering::SeqCst), 67);
    let found = db.with_conn(|c| store::ai_all(c)).unwrap();
    assert_eq!(found.len(), 67);
    assert_eq!(found[0].phrase, "go project 0");
    assert_eq!(found[66].phrase, "go project 990");
    assert!(!job::alive(&j.id), "the runner let go when it finished");
    assert_eq!(events.lock().unwrap().iter().filter(|f| **f).count(), 67);
}

#[test]
fn pause_resume_after_a_restart_and_stop_keep_what_is_done() {
    let _turn = turn();
    let db = db();
    let j = new_job(&db, 150); // 10 batches
    let flag = job::claim(&j.id);
    let calls = AtomicUsize::new(0);
    let flag_ref: &AtomicU8 = &flag;
    // Pause after the third answer.
    let ask = |_s: String, u: String| {
        if calls.fetch_add(1, Ordering::SeqCst) == 2 {
            flag_ref.store(job::PAUSE, Ordering::SeqCst);
        }
        async move { Ok::<_, String>(answer(&u)) }
    };
    block_on(job::run(&db, &j.id, &flag, ask, &|_| {})).unwrap();
    let paused = job::load_job(&db).unwrap().unwrap();
    assert_eq!((paused.status.as_str(), paused.done), ("paused", 3));
    assert_eq!(db.with_conn(|c| store::ai_all(c)).unwrap().len(), 3, "finished batches are kept");
    // "Restart": a job saved as running with no runner shows as paused.
    let mut running = paused.clone();
    running.status = "running".into();
    job::save_job(&db, &running).unwrap();
    assert_eq!(job::status(&db).unwrap().unwrap().job.status, "paused");
    // Resume goes on from batch 4, then Stop after two more keeps all five.
    let flag = job::claim(&j.id);
    let flag_ref: &AtomicU8 = &flag;
    let calls = AtomicUsize::new(0);
    let ask = |_s: String, u: String| {
        if calls.fetch_add(1, Ordering::SeqCst) == 1 {
            flag_ref.store(job::STOP, Ordering::SeqCst);
        }
        async move { Ok::<_, String>(answer(&u)) }
    };
    block_on(job::run(&db, &j.id, &flag, ask, &|_| {})).unwrap();
    let stopped = job::load_job(&db).unwrap().unwrap();
    assert_eq!((stopped.status.as_str(), stopped.done), ("stopped", 5));
    let found = db.with_conn(|c| store::ai_all(c)).unwrap();
    assert_eq!(found.iter().map(|c| c.phrase.as_str()).collect::<Vec<_>>(), vec!["go project 0", "go project 15", "go project 30", "go project 45", "go project 60"]);
}

#[test]
fn when_the_ai_goes_away_the_job_pauses_instead_of_skipping_everything() {
    let _turn = turn();
    let db = db();
    let j = new_job(&db, 150);
    let flag = job::claim(&j.id);
    let calls = AtomicUsize::new(0);
    // Answers the first two batches, then nothing.
    let ask = |_s: String, u: String| {
        let n = calls.fetch_add(1, Ordering::SeqCst);
        async move { if n < 2 { Ok(answer(&u)) } else { Err("connection refused".to_string()) } }
    };
    block_on(job::run(&db, &j.id, &flag, ask, &|_| {})).unwrap();
    let s = job::load_job(&db).unwrap().unwrap();
    assert_eq!(s.status, "paused");
    assert_eq!((s.done, s.failed), (3, 1), "one batch skipped, the next waits for Resume");
    assert!(s.note.unwrap_or_default().contains("stopped answering"));
}

#[test]
fn a_new_scan_replaces_the_old_job() {
    let _turn = turn();
    let db = db();
    let old = new_job(&db, 60);
    let flag = job::claim(&old.id);
    let newer = Mutex::new(None);
    let ask = |_s: String, u: String| {
        // While the first batch is out, a new scan starts.
        let mut n = newer.lock().unwrap();
        if n.is_none() {
            *n = Some(new_job(&db, 30));
        }
        async move { Ok::<_, String>(answer(&u)) }
    };
    block_on(job::run(&db, &old.id, &flag, ask, &|_| {})).unwrap();
    let now = job::load_job(&db).unwrap().unwrap();
    assert_eq!(now.id, newer.lock().unwrap().as_ref().unwrap().id);
    assert_eq!(now.done, 0, "the old runner wrote nothing into the new job");
    assert!(db.with_conn(|c| store::ai_all(c)).unwrap().is_empty());
}
