//! N193 tests. Build itself's real job step runs (`selfbuild::run::Ctx::job`); `FakeHands` plays the AI,
//! the build and git, and `FakeExtra` the test-first, phone and "fits on your work" checks. A night passes
//! in a moment on a fake clock.

use super::*;
use crate::improve::{Areas, Clock, Cloud, Env, Loop, Round as Step, decide_change, round, run as run_loop, undo_change};
use crate::selfbuild::Slot;
use crate::selfbuild::run::{Check, Facts, Proposal, Review, Work};
use std::collections::HashMap;
use std::sync::atomic::AtomicI64;
use std::sync::{Arc, Mutex};

const T0: i64 = 1_800_000_000_000;
const HOUR: i64 = 3_600_000;

/// Everything the fakes did. It outlives a "restart", like the real folders and branches.
#[derive(Default)]
struct World {
    /// Jobs the AI worked on, in order.
    worked: Vec<String>,
    /// Commits on `next`, and the job of each.
    next: Vec<String>,
    job_of: HashMap<String, String>,
    /// Jobs on `omnex-kept` (your Omnex, after Approve).
    kept: Vec<String>,
    /// Jobs taken back out of `next`.
    thrown: Vec<String>,
    seq: u64,
    /// Jobs whose change touches a protected file / breaks the build / whose tests pass without the fix /
    /// clash with your own work / can't be kept when you approve.
    protected: HashSet<String>,
    broken: HashSet<String>,
    green: HashSet<String>,
    clash: HashSet<String>,
    no_keep: HashSet<String>,
}

type W = Arc<Mutex<World>>;

struct FakeHands {
    w: W,
}

impl Hands for FakeHands {
    fn find(&mut self) -> Vec<Job> {
        vec![]
    }
    fn think(&mut self, _: &Facts, _: Ai) -> AppResult<Vec<Proposal>> {
        Ok(vec![])
    }
    fn challenge(&mut self, _: &Proposal, _: Ai) -> Option<String> {
        None
    }
    fn prepare(&mut self, job: &Job) -> AppResult<String> {
        Ok(format!("work/{}", job.id))
    }
    fn work(&mut self, job: &Job, _dir: &str, _ai: Ai, goal: &str, _minutes: u32, _stop: &AtomicBool) -> Work {
        assert!(goal.contains("Better means"), "the goal is written before the work");
        self.w.lock().unwrap().worked.push(job.id.clone());
        Work::Done { minutes: 30.0, cost: 0.0 }
    }
    fn check(&mut self, dir: &str, _: &AtomicBool) -> Check {
        let w = self.w.lock().unwrap();
        let job = dir.trim_start_matches("work/");
        if w.protected.contains(job) {
            return Check { pass: true, files: vec!["src/lib/x.ts".into(), "src-tauri/src/approvals.rs".into()], ..Default::default() };
        }
        if w.broken.contains(job) {
            return Check { pass: false, files: vec!["src/lib/x.ts".into()], reasons: vec!["npm run build failed.".into()], tail: vec!["error TS2304".into()] };
        }
        Check { pass: true, files: vec!["src/lib/x.ts".into(), "tests/ui/x.test.mjs".into()], reasons: vec![], tail: vec!["$ npm run build".into(), "ok".into()] }
    }
    fn review(&mut self, _: &Job, _: &str, _: Ai) -> Review {
        Review { ok: true, notes: "OK".into() }
    }
    fn accept(&mut self, job: &Job, _dir: &str) -> AppResult<String> {
        let mut w = self.w.lock().unwrap();
        w.seq += 1;
        let c = format!("{:040x}", w.seq);
        w.next.push(c.clone());
        w.job_of.insert(c.clone(), job.id.clone());
        Ok(c)
    }
    fn discard(&mut self, _: &Job, _: Option<&str>) {}
    fn build(&mut self, _: Slot) -> AppResult<String> {
        Err(AppError::Invalid("not in these tests".into()))
    }
    fn start(&mut self, _: Slot) -> AppResult<Vec<String>> {
        Err(AppError::Invalid("not in these tests".into()))
    }
    fn revert(&mut self, _: &str) -> AppResult<()> {
        Ok(())
    }
    fn clear_old(&mut self, _: Option<Slot>) -> u64 {
        0
    }
    fn log(&mut self, _: &str) {}
    fn keep(&mut self, _: &str) -> AppResult<()> {
        Ok(())
    }
}

struct FakeExtra {
    w: W,
    db: Arc<Db>,
    items: Vec<Job>,
    ready: Result<(), String>,
}

impl FakeExtra {
    fn job_of(&self, commit: &str) -> String {
        self.w.lock().unwrap().job_of.get(commit).cloned().unwrap_or_default()
    }
}

impl Extra for FakeExtra {
    fn ready(&mut self) -> Result<(), String> {
        self.ready.clone()
    }
    fn items(&mut self) -> Vec<Job> {
        self.items.clone()
    }
    fn red(&mut self, commit: &str) -> Red {
        let job = self.job_of(commit);
        if self.w.lock().unwrap().green.contains(&job) {
            Red { new_tests: 1, failed_before: Some(false), note: String::new() }
        } else {
            Red { new_tests: 2, failed_before: Some(true), note: String::new() }
        }
    }
    fn phone(&mut self, _: &str) -> Result<String, String> {
        Ok(String::new())
    }
    fn files(&mut self, _: &str) -> Vec<String> {
        vec!["src/lib/x.ts".into(), "tests/ui/x.test.mjs".into()]
    }
    fn fits(&mut self, commit: &str) -> Result<(), String> {
        let job = self.job_of(commit);
        if self.w.lock().unwrap().clash.contains(&job) { Err("src/lib/x.ts changed on main too".into()) } else { Ok(()) }
    }
    fn keep(&mut self, job: &str) -> AppResult<()> {
        if self.w.lock().unwrap().no_keep.contains(job) {
            return Err(AppError::Invalid("It doesn't fit on your Omnex as it is now.".into()));
        }
        self.db.sb_move(job, &["next", "waiting"], "kept", now_ms())?;
        self.w.lock().unwrap().kept.push(job.to_string());
        Ok(())
    }
    fn unkeep(&mut self, job: &str) -> AppResult<()> {
        self.db.sb_move(job, &["kept"], "waiting", now_ms())?;
        self.w.lock().unwrap().kept.retain(|j| j != job);
        Ok(())
    }
    fn throw(&mut self, job: &str) -> AppResult<()> {
        self.db.sb_move(job, &["next", "waiting"], "undone", now_ms())?;
        self.w.lock().unwrap().thrown.push(job.to_string());
        Ok(())
    }
}

static STOP: AtomicBool = AtomicBool::new(false);

fn db() -> Arc<Db> {
    let db = Db::open_in_memory().unwrap();
    db.improve_init().unwrap();
    db.selfbuild_init().unwrap();
    Arc::new(db)
}

/// Open items of every size, like KNOWN_BUGS.md and Chapter 14.
fn items() -> Vec<Job> {
    vec![
        ideas::job("plan", "N187", "N187 Your AI reads the library", "Chapter 14", 4.0, 0.8, 3.0),
        ideas::job("bug", "CHAT-29", "Chat: big JPEG pictures are blocked", "KNOWN_BUGS.md", 4.0, 0.9, 2.5),
        ideas::job("plan", "N201", "N201 Checks on every change", "Chapter 14", 4.0, 0.8, 1.5),
        ideas::job("plan", "N182", "N182 Any coding agent (ACP)", "Chapter 14", 4.0, 0.8, 5.0),
        ideas::job("bug", "CODE-37", "Code: agents aren't ended by a job object", "KNOWN_BUGS.md", 4.0, 0.9, 2.5),
        ideas::job("plan", "N202", "N202 Speed budgets", "Chapter 14", 4.0, 0.8, 1.5),
    ]
}

fn area(db: &Arc<Db>, w: &W, items: Vec<Job>) -> CodeArea<Arc<Db>> {
    let hw = w.clone();
    CodeArea::new(
        db.clone(),
        Box::new(move || Box::new(FakeHands { w: hw.clone() }) as Box<dyn Hands>),
        Box::new(FakeExtra { w: w.clone(), db: db.clone(), items, ready: Ok(()) }),
        &STOP,
    )
}

fn cloud() -> Env {
    Env { cloud: Cloud { online: true, signed_in: true, used_percent: 10.0, reserve_percent: 40.0, budget_left: None }, home_ready: true }
}

fn one(db: &Db, areas: &Areas, env: Env) -> Step {
    round(db, areas, &env, now_ms(), &AtomicBool::new(false), &|_| {}).unwrap()
}

fn code_changes(db: &Db) -> Vec<crate::improve::Change> {
    db.improve_list(1000).unwrap().into_iter().filter(|c| c.track == "code").collect()
}

struct FakeClock {
    now: AtomicI64,
    stop_at: i64,
}

impl Clock for FakeClock {
    fn now(&self) -> i64 {
        self.now.load(Ordering::SeqCst)
    }
    fn wait(&self, ms: u64, stop: &AtomicBool) {
        self.now.fetch_add(ms as i64, Ordering::SeqCst);
        if self.now() >= self.stop_at {
            stop.store(true, Ordering::SeqCst);
        }
    }
}

fn night(db: &Db, areas: &Areas) -> u32 {
    let clock = FakeClock { now: AtomicI64::new(T0), stop_at: T0 + 10 * HOUR };
    let stop = AtomicBool::new(false);
    let env = cloud;
    run_loop(&Loop { db, areas, clock: &clock, stop: &stop, env: &env, progress: &|_, _| {} }).unwrap()
}

#[test]
fn each_morning_up_to_three_tested_changes_wait_for_you() {
    let db = db();
    let w = W::default();
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    night(&db, &areas);

    // Three changes wait, the smallest items first, and no fourth job was started.
    let waiting = db.improve_waiting().unwrap();
    assert_eq!(waiting.len(), 3, "{:?}", code_changes(&db).iter().map(|c| (&c.title, &c.state, &c.why)).collect::<Vec<_>>());
    assert_eq!(w.lock().unwrap().worked, vec!["plan:N201", "plan:N202", "bug:CHAT-29"], "smallest first, then the most useful");
    for c in &waiting {
        assert!(c.why.contains("Build, UI tests, cargo test and clippy pass"), "{}", c.why);
        assert!(c.why.contains("2 new tests fail without the fix and pass with it"), "{}", c.why);
        assert!(c.why.contains("Review: OK") && c.why.contains("It fits on your own work"), "{}", c.why);
        assert!(c.why.contains("Changes 2 files: src/lib/x.ts, tests/ui/x.test.mjs"), "what changed: {}", c.why);
        assert!(c.proof.practice.tests >= 3 && c.proof.practice.fixed == 1 && c.proof.hidden.tests == 1, "{:?}", c.proof);
    }
    // Merge only after Approve: nothing reached your Omnex yet, and every change sits in Next.
    assert!(w.lock().unwrap().kept.is_empty());
    assert_eq!(db.sb_count(&["next"]).unwrap(), 3);

    // You approve one and reject one.
    let (ok, no) = (&waiting[2], &waiting[1]);
    decide_change(&db, &areas, &ok.id, true).unwrap();
    assert_eq!(w.lock().unwrap().kept, vec!["plan:N201".to_string()], "Approve copies it to omnex-kept");
    assert_eq!(db.improve_get(&ok.id).unwrap().state, "live");
    decide_change(&db, &areas, &no.id, false).unwrap();
    assert_eq!(w.lock().unwrap().thrown, vec!["plan:N202".to_string()], "Reject takes it back out of Next");
    assert_eq!(db.improve_get(&no.id).unwrap().state, "dropped");

    // The next night fills the free places again, never past 3.
    night(&db, &areas);
    assert_eq!(db.improve_waiting().unwrap().len(), 3);
    assert_eq!(w.lock().unwrap().worked.len(), 5);
    assert_eq!(&w.lock().unwrap().worked[3..], ["bug:CODE-37", "plan:N187"], "then the next smallest items");

    // Undo after Approve takes it back off your Omnex.
    undo_change(&db, &areas, &ok.id).unwrap();
    assert!(w.lock().unwrap().kept.is_empty());
    assert_eq!(db.improve_get(&ok.id).unwrap().state, "undone");
}

#[test]
fn a_change_to_a_protected_file_is_thrown_away_and_never_waits() {
    let db = db();
    let w = W::default();
    w.lock().unwrap().protected.insert("plan:N201".into());
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    let Step::Worked { id, state } = one(&db, &areas, cloud()) else { panic!("a round ran") };
    let c = db.improve_get(&id).unwrap();
    assert_eq!(state, "dropped");
    assert!(c.why.contains("src-tauri/src/approvals.rs") && c.why.contains(PROTECTED_WHY), "{}", c.why);
    assert_eq!(db.sb_job("plan:N201").unwrap().state, "thrown", "Build itself threw it away and never tries it again");
    assert!(w.lock().unwrap().next.is_empty() && w.lock().unwrap().kept.is_empty());
}

#[test]
fn a_failing_build_is_dropped_with_its_reason() {
    let db = db();
    let w = W::default();
    w.lock().unwrap().broken.insert("plan:N201".into());
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    let Step::Worked { id, state } = one(&db, &areas, cloud()) else { panic!() };
    let c = db.improve_get(&id).unwrap();
    assert_eq!((state.as_str(), c.why.as_str()), ("dropped", "npm run build failed."));
    assert!(w.lock().unwrap().next.is_empty(), "nothing reached Next");
    assert!(db.improve_waiting().unwrap().is_empty());
    // The next round moves on to the next smallest item instead of trying the same one again.
    let Step::Worked { id, .. } = one(&db, &areas, cloud()) else { panic!() };
    assert_eq!(db.improve_get(&id).unwrap().title, "N202 Speed budgets");
}

#[test]
fn a_conflict_with_your_own_work_is_dropped_and_taken_out_of_next() {
    let db = db();
    let w = W::default();
    w.lock().unwrap().clash.insert("plan:N201".into());
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    let Step::Worked { id, state } = one(&db, &areas, cloud()) else { panic!() };
    let c = db.improve_get(&id).unwrap();
    assert_eq!(state, "dropped");
    assert!(c.why.contains("conflicts with your own work") && c.why.contains("src/lib/x.ts changed on main too"), "{}", c.why);
    assert_eq!(w.lock().unwrap().thrown, vec!["plan:N201".to_string()]);
    assert_eq!(db.sb_job("plan:N201").unwrap().state, "undone");
}

#[test]
fn tests_that_pass_without_the_fix_prove_nothing() {
    let db = db();
    let w = W::default();
    w.lock().unwrap().green.insert("plan:N201".into());
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    let Step::Worked { id, state } = one(&db, &areas, cloud()) else { panic!() };
    assert_eq!(state, "dropped");
    assert!(db.improve_get(&id).unwrap().why.contains("pass without the fix"));
    assert_eq!(w.lock().unwrap().thrown, vec!["plan:N201".to_string()]);
}

#[test]
fn an_approve_that_no_longer_fits_keeps_waiting() {
    let db = db();
    let w = W::default();
    w.lock().unwrap().no_keep.insert("plan:N201".into());
    let areas = Areas::new(vec![Box::new(area(&db, &w, items()))]);
    let Step::Worked { id, state } = one(&db, &areas, cloud()) else { panic!() };
    assert_eq!(state, "waiting");
    assert!(decide_change(&db, &areas, &id, true).unwrap_err().to_string().contains("doesn't fit"));
    assert_eq!(db.improve_get(&id).unwrap().state, "waiting", "it stays for you to decide again");
    assert!(w.lock().unwrap().kept.is_empty());
}

#[test]
fn the_home_ai_gets_only_small_items_and_nothing_runs_when_next_isnt_ready() {
    let db = db();
    let w = W::default();
    let big = vec![items()[0].clone(), items()[3].clone()];
    let areas = Areas::new(vec![Box::new(area(&db, &w, big))]);
    let home = Env { home_ready: true, ..Default::default() };
    assert!(matches!(one(&db, &areas, home), Step::Idle(_)), "M and L items wait for the cloud");
    assert!(w.lock().unwrap().worked.is_empty());

    let w2 = W::default();
    let hw = w2.clone();
    let not_ready = CodeArea::new(
        db.clone(),
        Box::new(move || Box::new(FakeHands { w: hw.clone() }) as Box<dyn Hands>),
        Box::new(FakeExtra { w: w2.clone(), db: db.clone(), items: items(), ready: Err("Set up Omnex Next first.".into()) }),
        &STOP,
    );
    let areas = Areas::new(vec![Box::new(not_ready)]);
    assert!(matches!(one(&db, &areas, cloud()), Step::Idle(_)));
    assert!(w2.lock().unwrap().worked.is_empty());
}

#[test]
fn open_items_come_from_known_bugs_and_chapter_14() {
    let bugs = "# Known bugs\n\n| Area | Issue | Plan |\n|---|---|---|\n\
        | Chat | Big JPEG pictures are blocked (CHAT-29). | Add the jpeg feature |\n\
        | Chat | A WebView2 flag affects every window (CHAT-27). | Owner decision |\n";
    let blueprint = "# 13. Growing\n\n- [ ] 99. **N999** Not this chapter (S, SPEC)\n\n# 14. The work list, in order\n\n\
        - [x] 1. **N174** Real local requests (S, PATCH 0001)\n\
        - [ ] 9. **N182** Any coding agent (ACP) (L, SPEC)\n\
        - [ ] 19. **N192** Improve: knowledge track (M, SPEC)\n\
        - [ ] 29. **N201** Checks on every change (S, SPEC)\n\
        - [ ] 31. **N203** Trust pack (M, NEEDS OWNER)\n\n# 15. Prompts\n\n- [ ] 1. **N998** Also not (S, SPEC)\n";
    let got = smallest(open_items(bugs, blueprint));
    let ids: Vec<&str> = got.iter().map(|j| j.id.as_str()).collect();
    assert_eq!(ids, vec!["plan:N201", "bug:CHAT-29", "plan:N182"], "smallest first; owner decisions, ticked, Improve's own and other chapters left out");
    assert_eq!(got[0].title, "N201 Checks on every change");
    assert_eq!(got[2].size, 5.0);
}

#[test]
fn the_loop_cannot_edit_the_code_track_or_build_itself() {
    for f in ["src-tauri/src/improve/code.rs", "src-tauri/src/improve/code_tests.rs", "src-tauri/src/selfbuild/run.rs", "src-tauri/src/approvals.rs"] {
        assert!(crate::improve::protected(f), "{f}");
    }
}

/// The real checks on a throwaway repository: the test-first check and "fits on your own work".
mod git_checks {
    use super::*;
    use std::path::PathBuf;

    fn repo(name: &str) -> Option<PathBuf> {
        if !git_ok(Path::new("."), &["--version"]) {
            return None;
        }
        let dir = std::env::temp_dir().join("omnex-n193-tests").join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).ok()?;
        git(&dir, &["init", "-q", "-b", "main"]).ok()?;
        let top = git(&dir, &["rev-parse", "--show-toplevel"]).ok()?;
        if std::fs::canonicalize(&top).ok()? != std::fs::canonicalize(&dir).ok()? {
            return None;
        }
        for (k, v) in [("user.name", "Omnex Test"), ("user.email", "test@example.com"), ("commit.gpgsign", "false"), ("core.autocrlf", "false"), ("core.hooksPath", ".no-hooks")] {
            git(&dir, &["config", k, v]).ok()?;
        }
        std::fs::create_dir_all(dir.join("src/lib")).ok()?;
        std::fs::create_dir_all(dir.join("tests/ui")).ok()?;
        std::fs::write(dir.join("src/lib/add.mjs"), "export const add = (a, b) => a - b;\n").ok()?;
        std::fs::write(dir.join("notes.txt"), "one\ntwo\nthree\n").ok()?;
        git(&dir, &["add", "-A"]).ok()?;
        git(&dir, &["commit", "-q", "-m", "init"]).ok()?;
        Some(dir)
    }

    fn commit(dir: &Path, files: &[(&str, &str)], msg: &str) -> String {
        for (f, t) in files {
            std::fs::write(dir.join(f), t).unwrap();
        }
        git(dir, &["add", "-A"]).unwrap();
        git(dir, &["commit", "-q", "-m", msg]).unwrap();
        git(dir, &["rev-parse", "HEAD"]).unwrap()
    }

    const TEST: &str = "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { add } from \"../../src/lib/add.mjs\";\ntest(\"adds\", () => { assert.equal(add(2, 3), 5); });\n";

    #[test]
    fn the_new_test_must_fail_without_the_fix() {
        let Some(dir) = repo("red") else { return };
        if crate::local_server::binary("node").is_none() {
            return;
        }
        let stop = AtomicBool::new(false);
        let scratch = dir.parent().unwrap().join(format!("red-scratch-{}", std::process::id()));
        // A fix with a test that fails on the old code.
        let good = commit(&dir, &[("src/lib/add.mjs", "export const add = (a, b) => a + b;\n"), ("tests/ui/add.test.mjs", TEST)], "fix add");
        let r = red_check(&dir, &scratch, &good, &[], Duration::from_secs(120), &stop);
        assert_eq!((r.new_tests, r.failed_before), (1, Some(true)), "{r:?}");
        assert!(!scratch.exists(), "the scratch folder is removed");
        // A "fix" whose test passes without it.
        let weak = commit(&dir, &[("src/lib/add.mjs", "export const add = (a, b) => a + b; // tidy\n"), ("tests/ui/add2.test.mjs", &TEST.replace("adds", "adds again"))], "tidy");
        let r = red_check(&dir, &scratch, &weak, &[], Duration::from_secs(120), &stop);
        assert_eq!(r.failed_before, Some(false), "{r:?}");
        // No test at all.
        let none = commit(&dir, &[("src/lib/add.mjs", "export const add = (a, b) => b + a;\n")], "no test");
        assert_eq!(red_check(&dir, &scratch, &none, &[], Duration::from_secs(120), &stop).new_tests, 0);
        assert_eq!(git(&dir, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap(), "main", "your branch is untouched");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_change_that_clashes_with_your_own_work_doesnt_fit() {
        let Some(dir) = repo("fits") else { return };
        let base = git(&dir, &["rev-parse", "HEAD"]).unwrap();
        // Next changes line two; you change line two differently on your branch, and line one elsewhere.
        git(&dir, &["checkout", "-q", "-b", "next"]).unwrap();
        let change = commit(&dir, &[("notes.txt", "one\nTWO from next\nthree\n")], "next edit");
        git(&dir, &["checkout", "-q", "main"]).unwrap();
        commit(&dir, &[("notes.txt", "one\ntwo, your words\nthree\n")], "your edit");
        let main_before = git(&dir, &["rev-parse", "main"]).unwrap();
        let e = fits(&dir, "main", &change).unwrap_err();
        assert!(e.contains("notes.txt") || e.contains("doesn't apply"), "{e}");
        assert_eq!(git(&dir, &["rev-parse", "main"]).unwrap(), main_before, "checking writes nothing to your branch");
        // On a branch without the clash it fits.
        git(&dir, &["branch", "clean", &base]).unwrap();
        assert!(fits(&dir, "clean", &change).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
