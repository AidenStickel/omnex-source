//! N193: the Omnex code track of Improve. It writes improvements to Omnex and waits for your approval.
//!
//! It reuses Build itself (N208) for the work, so there is one way Omnex changes its own code:
//! - Each idea is the smallest open item from KNOWN_BUGS.md or Chapter 14 of the blueprint (`open_items`),
//!   in a fresh git worktree from the `next` branch, never your own branch.
//! - Build itself's job step does the work (`selfbuild::run::Ctx::job`): the AI writes a failing test
//!   first, then the fix; the build, the UI tests, cargo test and clippy run; weakened tests are refused;
//!   a second AI reviews the change in a new chat; protected files are never accepted.
//! - On top of that this track checks that the new tests fail without the fix (`Red`), runs the phone
//!   checks when the phone app changed, and checks that the change still fits on your own work.
//! - A change that passes waits for you (Approve or Reject on the Improve page). Approve copies it to
//!   `omnex-kept` for your Omnex; you merge that branch when you like. Reject takes it back out of Next.
//!   Nothing is ever pushed or published.
//! - At most 3 changes wait at once; then this track rests until you decide.
//!
//! Plain code decides. The AI only writes and reviews the change.

use std::collections::HashSet;
use std::ops::Deref;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use super::{Area, Idea, Pair, PROTECTED_WHY, STOPPED, Track, Trial, Verdict, Worker};
use crate::error::{AppError, AppResult};
use crate::selfbuild::ideas::{self, Job, Sources};
use crate::selfbuild::run::{self, Ai, Ctx, Hands, Round};
use crate::storage::{Db, now_ms};

/// Changes waiting for you before this track rests.
pub const MAX_WAITING: usize = 3;
/// An item whose change was dropped is tried again after this long.
pub const RETRY_MS: i64 = 7 * 86_400_000;
/// Blueprint items this track never takes: Improve itself and Build itself.
const OWN: &[&str] = &["N190", "N191", "N192", "N193", "N194", "N208"];

/// Set while a job runs, so Build itself doesn't start on the same folders (see `selfbuild::app::toggle`).
static BUSY: AtomicBool = AtomicBool::new(false);

pub fn busy() -> bool {
    BUSY.load(Ordering::SeqCst)
}

struct Busy;

impl Busy {
    fn start() -> Busy {
        BUSY.store(true, Ordering::SeqCst);
        Busy
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
    }
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

/// Open items: KNOWN_BUGS.md (Build itself's own reading, without the ones only you can settle) and the
/// unticked items of Chapter 14 of the blueprint (S = 1.5, M = 3, L = 5), without items that need you.
pub fn open_items(known_bugs: &str, blueprint: &str) -> Vec<Job> {
    static ITEM: OnceLock<Regex> = OnceLock::new();
    let mut out: Vec<Job> = ideas::find(&Sources { known_bugs: known_bugs.into(), ..Default::default() }).into_iter().filter(|j| j.kind == "bug").collect();
    let chapter = blueprint.split("\n# 14.").nth(1).map(|c| c.split("\n# ").next().unwrap_or(c)).unwrap_or("");
    for c in re(&ITEM, r"(?m)^- \[ \] \d+\. \*\*(N\d+)\*\* (.+?) \(([SML])(?:, ([^)]*))?\)\s*$").captures_iter(chapter) {
        let (id, title, size, label) = (&c[1], c[2].trim(), &c[3], c.get(4).map(|m| m.as_str()).unwrap_or(""));
        if OWN.contains(&id) || label.to_uppercase().contains("NEEDS OWNER") {
            continue;
        }
        let size = match size {
            "S" => 1.5,
            "M" => 3.0,
            _ => 5.0,
        };
        out.push(ideas::job("plan", id, &format!("{id} {title}"), &format!("Chapter 14 of the blueprint ({label})."), 4.0, 0.8, size));
    }
    out
}

/// The smallest first, then the most useful.
pub fn smallest(mut jobs: Vec<Job>) -> Vec<Job> {
    jobs.sort_by(|a, b| a.size.total_cmp(&b.size).then(b.score.total_cmp(&a.score)).then(a.id.cmp(&b.id)));
    jobs
}

/// What a change's value says: which Build itself job, and whether it is in your Omnex (`omnex-kept`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Value {
    pub job: String,
    pub kept: bool,
}

fn value(job: &str, kept: bool) -> String {
    serde_json::to_string(&Value { job: job.into(), kept }).unwrap_or_default()
}

fn parse(raw: &str) -> AppResult<Value> {
    serde_json::from_str(raw).map_err(|_| AppError::Invalid("This isn't a change Improve wrote.".into()))
}

/// Whether the new tests fail without the fix.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Red {
    /// Tests the change adds.
    pub new_tests: u32,
    /// Some(true): the new tests fail on the code before the fix. Some(false): they pass there, so they
    /// prove nothing. None: they sit beside the code they test, so they can't run without the fix.
    pub failed_before: Option<bool>,
    pub note: String,
}

/// The steps Build itself doesn't take for this track.
pub trait Extra: Send {
    /// Ok when this track can work now (Next is set up, Build itself is off), or a plain reason. Must be quick.
    fn ready(&mut self) -> Result<(), String>;
    /// Open items in Next's copy of the source.
    fn items(&mut self) -> Vec<Job>;
    /// The test-first check on a commit in `next`.
    fn red(&mut self, commit: &str) -> Red;
    /// The phone checks, when the commit changed the phone app. Ok says what ran; Err = they failed or couldn't run.
    fn phone(&mut self, commit: &str) -> Result<String, String>;
    /// Files the commit changed.
    fn files(&mut self, commit: &str) -> Vec<String>;
    /// Whether the commit still applies on your own work. Err says what clashes.
    fn fits(&mut self, commit: &str) -> Result<(), String>;
    /// Approve: the job's change goes to `omnex-kept`.
    fn keep(&mut self, job: &str) -> AppResult<()>;
    /// Undo after Approve: it comes back off `omnex-kept`.
    fn unkeep(&mut self, job: &str) -> AppResult<()>;
    /// Reject, or a failed check after the job: it comes back out of `next`.
    fn throw(&mut self, job: &str) -> AppResult<()>;
}

/// How the last job went.
#[derive(Clone, Debug, Default)]
struct Done {
    job: String,
    /// Why it can't stay (None = every check passed).
    failed: Option<String>,
    red: Red,
    commit: String,
    files: Vec<String>,
    phone: String,
    review: String,
    tested: bool,
}

/// Makes Build itself's outside steps with its settings as they are now.
pub type MakeHands = Box<dyn FnMut() -> Box<dyn Hands> + Send>;

pub struct CodeArea<D: Deref<Target = Db> + Send> {
    db: D,
    hands: MakeHands,
    extra: Box<dyn Extra>,
    stop: &'static AtomicBool,
    done: Option<Done>,
}

impl<D: Deref<Target = Db> + Send> CodeArea<D> {
    pub fn new(db: D, hands: MakeHands, extra: Box<dyn Extra>, stop: &'static AtomicBool) -> Self {
        let _ = db.selfbuild_init();
        Self { db, hands, extra, stop, done: None }
    }

    /// Items dropped recently, or tried by Build itself already.
    fn tried(&self, now: i64) -> AppResult<HashSet<String>> {
        let mut out = self.db.sb_tried()?;
        let rows: Vec<(String, String, i64)> = self.db.with_conn(|c| {
            let mut q = c.prepare("SELECT before, why, created_at FROM improve_changes WHERE track = ?1")?;
            let v = q.query_map([Track::Code.id()], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })?;
        for (before, why, at) in rows {
            if why == STOPPED || why.starts_with("Something else") || now - at >= RETRY_MS {
                continue;
            }
            if let Ok(v) = parse(&before) {
                out.insert(v.job);
            }
        }
        Ok(out)
    }

    fn waiting(&self) -> AppResult<usize> {
        Ok(self.db.improve_waiting()?.iter().filter(|c| c.track == Track::Code.id()).count())
    }

    /// The AI for this job: the cloud only within Build itself's daily limits, else the home AI.
    fn ai(&self, worker: &Worker, now: i64) -> AppResult<Ai> {
        let cfg = self.db.sb_config()?;
        let cloud_ok = self.db.sb_num("claude_today")? < cfg.claude_per_day as i64 && now >= self.db.sb_num("limited_until")?;
        Ok(if *worker == Worker::Cloud && cloud_ok { Ai::Cloud } else { Ai::Home })
    }

    /// Runs the job through Build itself's step, then this track's own checks.
    fn work(&mut self, job: Job, worker: &Worker) -> AppResult<Done> {
        let now = now_ms();
        let ai = self.ai(worker, now)?;
        let cfg = self.db.sb_config()?;
        let say = |_: &str| {};
        let _busy = Busy::start();
        let mut hands = (self.hands)();
        let round = {
            let mut ctx = Ctx { db: &self.db, hands: &mut *hands, cfg: &cfg, stop: self.stop, say: &say };
            ctx.job(job.clone(), ai, now)?
        };
        let Round::Worked { state, .. } = round else {
            return Err(AppError::Invalid("Build itself didn't run the job.".into()));
        };
        let row = self.db.sb_job(&job.id)?;
        let mut d = Done { job: job.id.clone(), commit: row.commit_id.clone(), tested: true, ..Default::default() };
        d.review = row.proof.rsplit("Review:").next().filter(|_| row.proof.contains("Review:")).map(|s| s.trim().to_string()).unwrap_or_default();
        if state != "next" {
            let why = if row.why.contains("Build itself may never touch") {
                row.why.replace("Build itself may never touch", PROTECTED_WHY)
            } else if self.stop.load(Ordering::SeqCst) || row.why.contains("turned off") {
                STOPPED.to_string()
            } else {
                row.why.trim_start_matches("Failed twice. ").to_string()
            };
            d.failed = Some(why);
            return Ok(d);
        }
        // In `next` now. This track's own checks; a failure takes it back out.
        d.files = self.extra.files(&row.commit_id);
        d.red = self.extra.red(&row.commit_id);
        let fail = if d.red.new_tests == 0 {
            Some("It adds no test, so nothing shows the fix works.".to_string())
        } else if d.red.failed_before == Some(false) {
            Some("The new tests pass without the fix too, so they don't show it.".to_string())
        } else {
            match self.extra.phone(&row.commit_id) {
                Ok(note) => {
                    d.phone = note;
                    None
                }
                Err(e) => Some(format!("The phone checks failed: {e}")),
            }
        };
        if let Some(why) = fail {
            if let Err(e) = self.extra.throw(&job.id) {
                d.failed = Some(format!("{why} It couldn't be taken out of Next: {e}"));
            } else {
                d.failed = Some(why);
            }
        }
        Ok(d)
    }
}

impl<D: Deref<Target = Db> + Send> Area for CodeArea<D> {
    fn track(&self) -> Track {
        Track::Code
    }

    fn ready(&mut self) -> Result<(), String> {
        self.extra.ready()
    }

    fn idea(&mut self, worker: &Worker) -> AppResult<Option<Idea>> {
        self.done = None;
        // You stay in charge: no new work while 3 changes wait for you.
        if self.waiting()? >= MAX_WAITING {
            return Ok(None);
        }
        let now = now_ms();
        let tried = self.tried(now)?;
        let home = self.ai(worker, now)? == Ai::Home;
        let pick = smallest(self.extra.items()).into_iter().find(|j| !tried.contains(&j.id) && (!home || j.size <= run::HOME_SIZE));
        Ok(pick.map(|j| Idea {
            title: j.title.clone(),
            before: value(&j.id, false),
            after: value(&j.id, true),
            // Files aren't known until the work is done; Build itself refuses protected ones.
            files: vec![],
            private: false,
        }))
    }

    fn test(&mut self, idea: &Idea, worker: &Worker, hidden: bool, _n: usize) -> AppResult<Vec<Trial>> {
        let v = parse(&idea.after)?;
        let must = |item: &str, ok: bool| Trial { item: item.into(), pair: Pair { now_pass: true, new_pass: ok, now_ms: 0, new_ms: 0, must_pass: true } };
        if hidden {
            let Some(d) = self.done.as_mut().filter(|d| d.job == v.job && d.failed.is_none()) else {
                return Ok(vec![]);
            };
            // Last: does it still fit on your own work?
            let commit = d.commit.clone();
            if let Err(e) = self.extra.fits(&commit) {
                let why = format!("It conflicts with your own work: {e}");
                let why = match self.extra.throw(&v.job) {
                    Ok(()) => why,
                    Err(t) => format!("{why} It couldn't be taken out of Next: {t}"),
                };
                if let Some(d) = self.done.as_mut() {
                    d.failed = Some(why);
                }
                return Ok(vec![must("fits", false)]);
            }
            return Ok(vec![must("fits", true)]);
        }
        if self.done.as_ref().is_some_and(|d| d.job == v.job && d.tested) {
            return Ok(vec![]);
        }
        let job = self.extra.items().into_iter().find(|j| j.id == v.job).ok_or_else(|| AppError::Invalid("This item isn't open any more.".into()))?;
        let d = self.work(job, worker)?;
        let ok = d.failed.is_none();
        let mut out = vec![must("checks", ok)];
        if ok {
            // The test-first step: the new tests fail before the fix and pass after it.
            out.push(Trial { item: "test-first".into(), pair: Pair { now_pass: false, new_pass: true, now_ms: 0, new_ms: 0, must_pass: false } });
            out.push(must("review", true));
        }
        self.done = Some(d);
        Ok(out)
    }

    fn set_live(&mut self, value: &str) -> AppResult<()> {
        let v = parse(value)?;
        let row = self.db.sb_job(&v.job)?;
        match (v.kept, row.state.as_str()) {
            (true, "kept") | (false, "next" | "waiting") => Ok(()),
            (true, _) => self.extra.keep(&v.job),
            (false, _) => self.extra.unkeep(&v.job),
        }
    }

    fn verdict(&mut self, trials: &[Trial], _max_pairs: usize, hidden: bool) -> Verdict {
        if let Some(why) = self.done.as_ref().and_then(|d| d.failed.clone()) {
            return Verdict::Drop(why);
        }
        if trials.iter().any(|t| t.pair.must_pass && !t.pair.new_pass) {
            return Verdict::Drop("A check failed.".into());
        }
        if hidden {
            return if trials.is_empty() { Verdict::Drop("It wasn't checked against your own work.".into()) } else { Verdict::Keep("It fits on your own work.".into()) };
        }
        let d = self.done.clone().unwrap_or_default();
        if !trials.iter().any(|t| t.pair.new_pass && !t.pair.now_pass) {
            return Verdict::Drop("Nothing shows the fix works.".into());
        }
        let red = match d.red.failed_before {
            Some(true) => format!("{} new tests fail without the fix and pass with it.", d.red.new_tests),
            _ => format!("{} new tests pass ({}).", d.red.new_tests, if d.red.note.is_empty() { "they sit beside the code they test" } else { d.red.note.as_str() }),
        };
        let review = if d.review.is_empty() { String::new() } else { format!(" Review: {}.", d.review.trim_end_matches('.')) };
        let phone = if d.phone.is_empty() { String::new() } else { format!(" {}", d.phone) };
        let files = match d.files.len() {
            0 => String::new(),
            n => format!(" Changes {n} file{}: {}.", if n == 1 { "" } else { "s" }, d.files.iter().take(6).cloned().collect::<Vec<_>>().join(", ")),
        };
        Verdict::Keep(format!("Build, UI tests, cargo test and clippy pass.{phone} {red}{review}{files}"))
    }

    fn reject(&mut self, after: &str) -> AppResult<()> {
        let v = parse(after)?;
        self.extra.throw(&v.job)
    }
}

// ---------- the real checks (plain git and the project's own test commands) ----------

use std::path::Path;
use std::time::Duration;

use crate::code::git::{git, git_ok};
use crate::code::proof;

/// Files `commit` changed (against its parent).
pub fn changed_files(repo: &Path, commit: &str) -> Vec<String> {
    git(repo, &["diff", "--name-only", &format!("{commit}^"), commit]).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(str::to_string).collect()
}

/// The command that runs a test file's tests, and the folder it runs in.
fn runner_for(test_file: &str) -> Option<(&'static str, &'static str)> {
    if test_file.starts_with("tests/ui/") {
        Some((".", "node --test \"tests/ui/*.test.mjs\""))
    } else if test_file.starts_with("src-tauri/") && test_file.ends_with(".rs") {
        Some(("src-tauri", "cargo test"))
    } else if test_file.starts_with("mobile/") && test_file.ends_with(".dart") {
        Some(("mobile", "flutter test"))
    } else {
        None
    }
}

/// The test-first check: the commit's test files on the code before the fix must fail. `scratch` is a folder
/// this may make and remove (a detached worktree). Tests that sit beside the code they test can't be run
/// without the fix, so then only the number of new tests counts.
pub fn red_check(repo: &Path, scratch: &Path, commit: &str, env: &[(String, String)], timeout: Duration, stop: &AtomicBool) -> Red {
    let files = changed_files(repo, commit);
    let (mut before, mut after) = (0u32, 0u32);
    for f in &files {
        let at = |rev: &str| git(repo, &["show", &format!("{rev}:{f}")]).ok().map(|t| proof::count(&t).tests).unwrap_or(0);
        before += at(&format!("{commit}^"));
        after += at(commit);
    }
    let new_tests = after.saturating_sub(before);
    let tests: Vec<&String> = files.iter().filter(|f| proof::is_test_path(f) && runner_for(f).is_some()).collect();
    let code: Vec<&String> = files.iter().filter(|f| !proof::is_test_path(f)).collect();
    if new_tests == 0 || tests.is_empty() || code.is_empty() {
        return Red { new_tests, failed_before: None, note: "they sit beside the code they test".into() };
    }
    let _ = git(repo, &["worktree", "remove", "--force", &scratch.to_string_lossy()]);
    let _ = std::fs::remove_dir_all(scratch);
    if git(repo, &["worktree", "add", "--detach", &scratch.to_string_lossy(), &format!("{commit}^")]).is_err() {
        return Red { new_tests, failed_before: None, note: "the code before the fix couldn't be checked out".into() };
    }
    let mut args = vec!["checkout", commit, "--"];
    args.extend(tests.iter().map(|f| f.as_str()));
    let mut runners: Vec<(&str, &str)> = tests.iter().filter_map(|f| runner_for(f)).collect();
    runners.sort();
    runners.dedup();
    let red = if git(scratch, &args).is_err() {
        Red { new_tests, failed_before: None, note: "the new tests couldn't be put on the code before the fix".into() }
    } else {
        let mut failed = false;
        let mut note = String::new();
        for (dir, cmd) in runners {
            match proof::run_check(&scratch.join(dir), cmd, env, timeout, stop) {
                Ok(r) if r.timed_out || r.cancelled => note = format!("{cmd} didn't finish on the code before the fix"),
                Ok(r) if r.exit != Some(0) => failed = true,
                Ok(_) => {}
                Err(e) => note = format!("{cmd} couldn't run: {e}"),
            }
        }
        Red { new_tests, failed_before: if failed { Some(true) } else if note.is_empty() { Some(false) } else { None }, note }
    };
    let _ = git(repo, &["worktree", "remove", "--force", &scratch.to_string_lossy()]);
    let _ = std::fs::remove_dir_all(scratch);
    let _ = git(repo, &["worktree", "prune"]);
    red
}

/// Whether `commit` still applies on `target` (your own work) without a conflict. Writes nothing to any branch.
pub fn fits(repo: &Path, target: &str, commit: &str) -> Result<(), String> {
    let parent = format!("{commit}^");
    if git_ok(repo, &["merge-tree", "--write-tree", "--merge-base", &parent, target, commit]) {
        return Ok(());
    }
    // Which files clash (git 2.40 or newer prints them).
    let names = git(repo, &["merge-tree", "--write-tree", "--name-only", "--merge-base", &parent, target, commit]).err().map(|e| e.to_string()).unwrap_or_default();
    let clash: Vec<&str> = names.lines().skip(1).map(str::trim).filter(|l| !l.is_empty() && !l.contains(' ')).take(5).collect();
    Err(if clash.is_empty() { format!("it doesn't apply cleanly on {target}") } else { format!("{} changed on {target} too", clash.join(", ")) })
}

/// The phone checks: `flutter test` in the phone app, when the commit changed it.
pub fn phone_check(repo: &Path, scratch: &Path, commit: &str, env: &[(String, String)], timeout: Duration, stop: &AtomicBool) -> Result<String, String> {
    if !changed_files(repo, commit).iter().any(|f| f.starts_with("mobile/")) {
        return Ok(String::new());
    }
    let names: &[&str] = if cfg!(windows) { &["flutter.bat", "flutter.exe"] } else { &["flutter"] };
    let found = std::env::var_os("PATH").is_some_and(|v| std::env::split_paths(&v).any(|d| names.iter().any(|n| d.join(n).is_file())));
    if !found {
        return Err("Flutter isn't installed on this computer, so the phone checks couldn't run".into());
    }
    let _ = git(repo, &["worktree", "remove", "--force", &scratch.to_string_lossy()]);
    let _ = std::fs::remove_dir_all(scratch);
    git(repo, &["worktree", "add", "--detach", &scratch.to_string_lossy(), commit]).map_err(|e| e.to_string())?;
    let r = proof::run_check(&scratch.join("mobile"), "flutter test", env, timeout, stop);
    let _ = git(repo, &["worktree", "remove", "--force", &scratch.to_string_lossy()]);
    let _ = std::fs::remove_dir_all(scratch);
    match r {
        Ok(r) if r.exit == Some(0) => Ok("The phone checks pass.".into()),
        Ok(r) => Err(r.tail.last().cloned().unwrap_or_else(|| "flutter test failed".into())),
        Err(e) => Err(e.to_string()),
    }
}

// ---------- the app side ----------

/// Build itself's real steps, with its settings as they are now (the page can change them any time).
pub fn app_hands(app: tauri::AppHandle) -> MakeHands {
    Box::new(move || {
        use tauri::Manager;
        let cfg = app.state::<Db>().sb_config().unwrap_or_default();
        let data = app.path().app_data_dir().unwrap_or_default();
        let home = crate::versions::data_dir(app.path()).map(|d| d.join("code").join(crate::code::home::CONFIG_DIR)).unwrap_or_default();
        Box::new(crate::selfbuild::app::RealHands::new(cfg, data, home)) as Box<dyn Hands>
    })
}

/// This track in the app: Next's folder from Build itself's settings, and Build itself's Keep and Undo.
pub struct AppExtra {
    app: tauri::AppHandle,
    items: Option<(std::time::Instant, Vec<Job>)>,
}

impl AppExtra {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app, items: None }
    }
    fn db(&self) -> tauri::State<'_, Db> {
        use tauri::Manager;
        self.app.state::<Db>()
    }
    fn paths(&self) -> crate::selfbuild::Paths {
        let cfg = self.db().sb_config().unwrap_or_default();
        crate::selfbuild::Paths::of(Path::new(cfg.folder.trim()))
    }
    /// Build files go in Next's own folder; signing keys never reach a check.
    fn env(&self) -> Vec<(String, String)> {
        let p = self.paths();
        vec![("CARGO_TARGET_DIR".into(), p.target.to_string_lossy().into_owned()), (crate::versions::DATA_ENV.into(), p.data.to_string_lossy().into_owned())]
    }
}

impl Extra for AppExtra {
    fn ready(&mut self) -> Result<(), String> {
        if std::env::var_os(crate::versions::DATA_ENV).is_some_and(|v| !v.is_empty()) {
            return Err("Omnex code improves only from your normal Omnex, not a test copy.".into());
        }
        let db = self.db();
        if db.sb_on().unwrap_or(false) {
            return Err("Build itself is on and already works on Omnex code in Next. This area waits while it runs.".into());
        }
        if !self.paths().src.join(".git").exists() {
            return Err("Set up Omnex Next on the Build itself page first. This area works in its folder, never in yours.".into());
        }
        Ok(())
    }

    fn items(&mut self) -> Vec<Job> {
        if let Some((at, v)) = &self.items
            && at.elapsed() < Duration::from_secs(30 * 60)
        {
            return v.clone();
        }
        let src = self.paths().src;
        let read = |f: &str| std::fs::read_to_string(src.join(f)).map(|t| t.replace('\r', "")).unwrap_or_default();
        let v = open_items(&read("KNOWN_BUGS.md"), &read("docs/blueprint/BLUEPRINT.md"));
        self.items = Some((std::time::Instant::now(), v.clone()));
        v
    }

    fn red(&mut self, commit: &str) -> Red {
        let p = self.paths();
        red_check(&p.src, &p.work.join("red-check"), commit, &self.env(), Duration::from_secs(45 * 60), &super::STOP)
    }

    fn phone(&mut self, commit: &str) -> Result<String, String> {
        let p = self.paths();
        phone_check(&p.src, &p.work.join("phone-check"), commit, &self.env(), Duration::from_secs(20 * 60), &super::STOP)
    }

    fn files(&mut self, commit: &str) -> Vec<String> {
        changed_files(&self.paths().src, commit)
    }

    fn fits(&mut self, commit: &str) -> Result<(), String> {
        let cfg = self.db().sb_config().unwrap_or_default();
        let p = self.paths();
        // Your Omnex is your own branch plus what you kept; the kept branch is made from your branch.
        let kept = git_ok(&p.src, &["show-ref", "--verify", "--quiet", &format!("refs/heads/{}", crate::selfbuild::KEPT_BRANCH)]);
        let target = if kept { crate::selfbuild::KEPT_BRANCH.to_string() } else { cfg.owner_branch.trim().to_string() };
        fits(&p.src, &target, commit)
    }

    fn keep(&mut self, job: &str) -> AppResult<()> {
        crate::selfbuild::app::keep(&self.db(), job)
    }

    fn unkeep(&mut self, job: &str) -> AppResult<()> {
        crate::selfbuild::app::undo(&self.db(), job)
    }

    fn throw(&mut self, job: &str) -> AppResult<()> {
        let db = self.db();
        match db.sb_job(job)?.state.as_str() {
            "next" | "waiting" => crate::selfbuild::app::undo(&db, job),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
#[path = "code_tests.rs"]
mod tests;
