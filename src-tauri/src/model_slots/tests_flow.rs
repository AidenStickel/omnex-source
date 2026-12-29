//! The switch-test flow (better / worse / failing / untestable / rollback) and the download flow
//! (ask → progress → checksum → test → switch) with fake testers and fetchers.

use std::collections::HashMap;
use std::sync::Mutex;

use super::Slot;
use super::catalog::{Catalog, Model};
use super::download::{Fetched, Fetcher, Job, Stage, eta, offer, run};
use super::state::State;
use super::switch::{TestResult, Tester, Verdict, rollback, switch_with, verdict};

struct Fake(HashMap<String, TestResult>);

impl Tester for Fake {
    async fn test(&self, _slot: Slot, m: &Model) -> TestResult {
        self.0.get(&m.id).cloned().unwrap_or_else(|| TestResult::untested("no test", &m.id))
    }
}

fn res(id: &str, passed: u32, ms: u32) -> (String, TestResult) {
    (id.into(), TestResult { model: id.into(), passed, total: 20, ms, ..Default::default() })
}

fn model(id: &str) -> Model {
    Catalog::builtin().get(id).cloned().unwrap()
}

fn block<F: std::future::Future>(f: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
}

#[test]
fn verdicts_compare_right_answers_then_speed() {
    let r = |p, ms| TestResult { passed: p, total: 20, ms, ..Default::default() };
    assert_eq!(verdict(Some(&r(15, 900)), &r(19, 1200)), Verdict::Better);
    assert_eq!(verdict(Some(&r(18, 900)), &r(18, 500)), Verdict::Better, "same answers, much faster");
    assert_eq!(verdict(Some(&r(19, 900)), &r(14, 900)), Verdict::Worse);
    assert_eq!(verdict(Some(&r(18, 900)), &r(18, 1500)), Verdict::Worse, "same answers, much slower");
    assert_eq!(verdict(Some(&r(18, 900)), &r(18, 950)), Verdict::Same);
    assert_eq!(verdict(Some(&r(18, 900)), &r(10, 300)), Verdict::Failed, "under 60% right never switches");
    assert_eq!(verdict(None, &TestResult { error: Some("down".into()), ..Default::default() }), Verdict::Failed);
    assert_eq!(verdict(None, &TestResult::untested("x", "m")), Verdict::Untested);
    assert_eq!(verdict(None, &r(18, 900)), Verdict::Better, "nothing to compare with");
}

#[test]
fn a_better_model_switches_and_the_old_one_stays_a_click_away() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    let tester = Fake([res("lmstudio:qwen3.5-4b", 16, 900), res("lmstudio:qwen3-8b", 19, 1400)].into_iter().collect());
    let rep = block(switch_with(&mut st, Slot::Thinking, Some(&model("lmstudio:qwen3.5-4b")), &model("lmstudio:qwen3-8b"), &tester, false, 42));
    assert_eq!(rep.verdict, Verdict::Better);
    assert!(rep.applied && !rep.needs_confirm);
    assert_eq!(rep.before.as_ref().unwrap().passed, 16, "before and after are both shown");
    assert_eq!(rep.after.passed, 19);
    assert!(rep.message.contains("one click away"));
    assert_eq!(st.pick(Slot::Thinking).main, "lmstudio:qwen3-8b");
    assert_eq!(st.measured.get("lmstudio:qwen3-8b").unwrap().ms, 1400, "measured numbers replace the estimate");
    assert_eq!(st.reports.get(&Slot::Thinking).unwrap().to, "lmstudio:qwen3-8b");
    assert_eq!(rollback(&mut st, Slot::Thinking).unwrap(), "lmstudio:qwen3.5-4b");
    assert_eq!(st.pick(Slot::Thinking).main, "lmstudio:qwen3.5-4b");
}

#[test]
fn a_worse_model_asks_first_and_a_failing_one_is_never_switched_to() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    let tester = Fake([res("lmstudio:qwen3.5-4b", 18, 900), res("ollama:qwen3:0.6b", 13, 250), ("lmstudio:qwen3-1.7b".into(), TestResult { model: "lmstudio:qwen3-1.7b".into(), error: Some("LM Studio didn't answer".into()), ..Default::default() })].into_iter().collect());
    let from = model("lmstudio:qwen3.5-4b");
    let worse = block(switch_with(&mut st, Slot::Thinking, Some(&from), &model("ollama:qwen3:0.6b"), &tester, false, 1));
    assert_eq!(worse.verdict, Verdict::Worse);
    assert!(!worse.applied && worse.needs_confirm);
    assert!(worse.message.ends_with("Switch anyway?"));
    assert_eq!(st.pick(Slot::Thinking).main, "lmstudio:qwen3.5-4b", "nothing changed yet");
    let forced = block(switch_with(&mut st, Slot::Thinking, Some(&from), &model("ollama:qwen3:0.6b"), &tester, true, 2));
    assert!(forced.applied, "the owner said yes");
    assert_eq!(st.pick(Slot::Thinking).main, "ollama:qwen3:0.6b");
    let failed = block(switch_with(&mut st, Slot::Thinking, Some(&model("ollama:qwen3:0.6b")), &model("lmstudio:qwen3-1.7b"), &tester, true, 3));
    assert_eq!(failed.verdict, Verdict::Failed);
    assert!(!failed.applied, "even when forced");
    assert!(failed.message.starts_with("Kept Qwen3 0.6B"));
    assert_eq!(st.pick(Slot::Thinking).main, "ollama:qwen3:0.6b");
}

#[test]
fn a_model_that_cant_be_tested_here_yet_switches_with_a_note() {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    let rep = block(switch_with(&mut st, Slot::Hearing, Some(&model("parakeet-tdt-0.6b")), &model("distil-whisper-large-v3.5"), &Fake(HashMap::new()), false, 1));
    assert_eq!(rep.verdict, Verdict::Untested);
    assert!(rep.applied && rep.message.contains("couldn't be tested"));
}

struct FakeFetch {
    verified: bool,
    fail: Option<&'static str>,
}

impl Fetcher for FakeFetch {
    async fn fetch(&self, _m: &Model, on: &(dyn Fn(u64, u64) + Sync)) -> Result<Fetched, String> {
        if let Some(e) = self.fail {
            return Err(e.into());
        }
        for done in [0u64, 100, 250, 500] {
            on(done, 500);
        }
        Ok(Fetched { verified: self.verified, note: String::new() })
    }
}

fn flow(fetch: FakeFetch, tester: &Fake) -> (Job, Vec<Job>, State) {
    let c = Catalog::builtin();
    let mut st = State::fresh(&c);
    st.set_main(Slot::Hearing, "whisper-base-en");
    let seen = Mutex::new(Vec::new());
    let clock = Mutex::new(0i64);
    let now = || {
        let mut t = clock.lock().unwrap();
        *t += 1000;
        *t
    };
    let job = Job { id: "j1".into(), slot: Some(Slot::Hearing), model: "whisper-large-v3-turbo-q5".into(), ..Default::default() };
    let done = block(run(job, &mut st, Some(&model("whisper-base-en")), &model("whisper-large-v3-turbo-q5"), &fetch, tester, &now, &|j: &Job| seen.lock().unwrap().push(j.clone())));
    (done, seen.into_inner().unwrap(), st)
}

#[test]
fn download_asks_then_shows_progress_checks_tests_and_switches() {
    let o = offer(&model("whisper-large-v3-turbo-q5"), r"G:\OmnexModels\whisper.cpp\models", 50_000);
    assert!(o.question.starts_with("Download Whisper large-v3-turbo (q5) (574 MB) through a verified download (official SHA-256) to G:\\OmnexModels"));
    assert!(o.enough_space);
    assert!(!offer(&model("lmstudio:qwen3-30b-a3b"), "LM Studio's models folder", 10_000).enough_space);
    assert!(offer(&model("lmstudio:qwen3-30b-a3b"), "x", 10_000).question.contains("18.6 GB"));

    let tester = Fake([res("whisper-base-en", 15, 450), res("whisper-large-v3-turbo-q5", 19, 380)].into_iter().collect());
    let (done, seen, st) = flow(FakeFetch { verified: true, fail: None }, &tester);
    let stages: Vec<Stage> = seen.iter().map(|j| j.stage).collect();
    assert_eq!(stages.first(), Some(&Stage::Downloading));
    assert!(stages.contains(&Stage::Checking) && stages.contains(&Stage::Testing));
    assert_eq!(done.stage, Stage::Done);
    let mid = seen.iter().find(|j| j.done_bytes == 250).unwrap();
    assert_eq!(mid.pct, 50.0);
    assert!(mid.eta_s.is_some(), "time left shows once there is a rate");
    assert!(seen.iter().any(|j| j.line.contains("official SHA-256")));
    assert!(done.report.as_ref().unwrap().applied);
    assert_eq!(st.pick(Slot::Hearing).main, "whisper-large-v3-turbo-q5");
    assert_eq!(st.pick(Slot::Hearing).previous.as_deref(), Some("whisper-base-en"));
}

#[test]
fn a_bad_checksum_or_failed_download_never_switches() {
    let tester = Fake([res("whisper-large-v3-turbo-q5", 19, 380)].into_iter().collect());
    let (done, _, st) = flow(FakeFetch { verified: false, fail: None }, &tester);
    assert_eq!(done.stage, Stage::Failed);
    assert!(done.line.contains("didn't match the official file"));
    assert_eq!(st.pick(Slot::Hearing).main, "whisper-base-en");
    let (done, _, _) = flow(FakeFetch { verified: true, fail: Some("connection reset") }, &tester);
    assert_eq!(done.stage, Stage::Failed);
    assert!(done.line.contains("connection reset"));
    let bad = Fake([res("whisper-large-v3-turbo-q5", 5, 380)].into_iter().collect());
    let (done, _, st) = flow(FakeFetch { verified: true, fail: None }, &bad);
    assert_eq!(done.stage, Stage::Failed, "downloaded, but it failed its test");
    assert_eq!(st.pick(Slot::Hearing).main, "whisper-base-en");
}

#[test]
fn time_left() {
    assert_eq!(eta(0, 100, 1000), None);
    assert_eq!(eta(50, 100, 1000), Some(1));
    assert_eq!(eta(25, 100, 1000), Some(3));
    assert_eq!(eta(100, 100, 1000), Some(0));
}
