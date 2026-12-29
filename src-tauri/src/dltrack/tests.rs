//! The tracker end to end on the shared list: one at a time, cancel, pause, a source's own pause,
//! nesting and a dropped download. The list is shared, so these tests take turns.

use super::model::State;
use super::*;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

static TURNS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn spec(key: &str) -> Spec {
    Spec::new("file", "test", key, key).total(100)
}

fn history_state(key: &str) -> Option<State> {
    hub::with(|h| h.history.iter().find(|j| j.key == format!("test:{key}")).map(|j| j.state))
}

fn live_id(key: &str) -> Option<String> {
    hub::with(|h| h.jobs.iter().find(|j| j.key == format!("test:{key}")).map(|j| j.id.clone()))
}

async fn until(f: impl Fn() -> bool) {
    for _ in 0..200 {
        if f() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("timed out");
}

#[tokio::test]
async fn one_download_at_a_time_and_each_one_is_recorded() {
    let _t = TURNS.lock().await;
    let first_running = Arc::new(AtomicBool::new(false));
    let release = Arc::new(tokio::sync::Notify::new());
    let (fr, rel) = (first_running.clone(), release.clone());
    let a = tokio::spawn(track(spec("one-a"), async move {
        fr.store(true, Ordering::SeqCst);
        add(40).await?;
        rel.notified().await;
        add(60).await?;
        Ok::<_, String>(7)
    }));
    until(|| first_running.load(Ordering::SeqCst)).await;
    let b_started = Arc::new(AtomicBool::new(false));
    let bs = b_started.clone();
    let b = tokio::spawn(track(spec("one-b"), async move {
        bs.store(true, Ordering::SeqCst);
        Ok::<_, String>(())
    }));
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(!b_started.load(Ordering::SeqCst), "b waits in Up next");
    let id = live_id("one-a").unwrap();
    assert_eq!(hub::with(|h| h.job_mut(&id).map(|j| (j.done, j.state))), Some((40, State::Running)));
    release.notify_one();
    assert_eq!(a.await.unwrap(), Ok(7));
    b.await.unwrap().unwrap();
    assert_eq!(history_state("one-a"), Some(State::Done));
    assert_eq!(history_state("one-b"), Some(State::Done));
}

#[tokio::test]
async fn cancel_stops_a_running_download_and_errors_are_failures() {
    let _t = TURNS.lock().await;
    let task = tokio::spawn(track(spec("cancel"), async {
        for _ in 0..10_000 {
            add(1).await?;
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        Ok::<(), String>(())
    }));
    until(|| live_id("cancel").is_some_and(|id| hub::with(|h| h.job_mut(&id).is_some_and(|j| j.done > 0)))).await;
    commands::downloads_control(live_id("cancel").unwrap(), "cancel".into()).unwrap();
    assert_eq!(task.await.unwrap(), Err(STOPPED_TEXT.to_string()));
    assert_eq!(history_state("cancel"), Some(State::Cancelled));

    let r = track(spec("fail"), async { Err::<(), String>("The site answered 404.".into()) }).await;
    assert!(r.is_err());
    let err = hub::with(|h| h.history.iter().find(|j| j.key == "test:fail").and_then(|j| j.error.clone()));
    assert_eq!(history_state("fail"), Some(State::Failed));
    assert_eq!(err.as_deref(), Some("The site answered 404."));
}

#[tokio::test]
async fn pause_holds_the_bytes_until_resume() {
    let _t = TURNS.lock().await;
    let gate = Arc::new(tokio::sync::Notify::new());
    let g = gate.clone();
    let task = tokio::spawn(track(spec("pause"), async move {
        add(10).await?;
        g.notified().await;
        add(10).await?; // waits here while paused
        Ok::<_, String>(())
    }));
    until(|| live_id("pause").is_some_and(|id| hub::with(|h| h.job_mut(&id).is_some_and(|j| j.done == 10)))).await;
    let id = live_id("pause").unwrap();
    commands::downloads_control(id.clone(), "pause".into()).unwrap();
    gate.notify_one();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(!task.is_finished(), "paused");
    assert_eq!(hub::with(|h| h.job_mut(&id).map(|j| j.state)), Some(State::Paused));
    commands::downloads_control(id, "resume".into()).unwrap();
    task.await.unwrap().unwrap();
    assert_eq!(history_state("pause"), Some(State::Done));
}

#[tokio::test]
async fn a_sources_own_stop_is_paused_nesting_runs_once_and_a_drop_is_cancelled() {
    let _t = TURNS.lock().await;
    let r = track(spec("own").stopped_text("Stopped. Part kept."), async { Err::<(), String>("Stopped. Part kept.".into()) }).await;
    assert!(r.is_err());
    assert_eq!(history_state("own"), Some(State::Paused));

    let r = track(spec("outer"), async { track(spec("inner"), async { Ok::<_, String>(1) }).await }).await;
    assert_eq!(r, Ok(1));
    assert_eq!(history_state("outer"), Some(State::Done));
    assert_eq!(history_state("inner"), None, "the inner one isn't a second download");

    let task = tokio::spawn(track(spec("drop"), async {
        std::future::pending::<()>().await;
        Ok::<(), String>(())
    }));
    until(|| live_id("drop").is_some()).await;
    task.abort();
    let _ = task.await;
    assert_eq!(history_state("drop"), Some(State::Cancelled));
    assert!(hub::with(|h| h.jobs.is_empty()), "nothing left in the queue");
}

#[tokio::test]
async fn the_window_can_run_its_own_download() {
    let _t = TURNS.lock().await;
    let id = commands::downloads_begin("update".into(), "updater".into(), "5.13.0".into(), "Omnex 5.13.0".into(), Some(1000)).await.unwrap();
    commands::downloads_report(id.clone(), 500, None);
    assert_eq!(hub::with(|h| h.job_mut(&id).map(|j| (j.done, j.total, j.pausable))), Some((500, Some(1000), false)));
    commands::downloads_end(id, true, None);
    assert_eq!(hub::with(|h| h.history.iter().find(|j| j.key == "updater:5.13.0").map(|j| j.state)), Some(State::Done));
    assert!(commands::downloads_begin("x".into(), "updater".into(), "k".into(), "n".into(), None).await.is_err());
}
