//! The automatic run with a fake PC: nothing downloads, nothing installs. Covers the order, verification, settings
//! writes, the real-test swap rule, deletion only after a yes, and the logic grader.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use super::Feature;
use super::logic::{self, Brain, BrainTest};
use super::run::{self, Installer};
use super::store::Run;
use super::tests::{item, owner_world, World, laptop};

#[derive(Default)]
struct Fake {
    have: Mutex<BTreeSet<String>>,
    settings: Mutex<BTreeMap<String, String>>,
    calls: Mutex<Vec<String>>,
    /// Tag → (tok/s, logic out of 10).
    results: BTreeMap<String, (f32, u32)>,
    fail_pull: BTreeSet<String>,
    broken_setting: Option<String>,
}

impl Fake {
    fn log(&self, s: String) {
        self.calls.lock().unwrap().push(s);
    }
    fn calls(&self) -> Vec<String> {
        self.calls.lock().unwrap().clone()
    }
}

impl Installer for Fake {
    async fn has(&self, tag: &str) -> bool {
        self.have.lock().unwrap().iter().any(|t| super::curated::normalize_tag(t) == super::curated::normalize_tag(tag))
    }
    async fn pull(&self, tag: &str) -> Result<(), String> {
        self.log(format!("pull {tag}"));
        if self.fail_pull.contains(tag) {
            return Err("network down".into());
        }
        self.have.lock().unwrap().insert(tag.into());
        Ok(())
    }
    async fn slot(&self, slot: &str, model: &str) -> Result<String, String> {
        self.log(format!("slot {slot}={model}"));
        Ok("Switched.".into())
    }
    async fn library(&self, reference: &str) -> Result<String, String> {
        self.log(format!("library {reference}"));
        Ok(String::new())
    }
    fn get(&self, key: &str) -> Option<String> {
        self.settings.lock().unwrap().get(key).cloned()
    }
    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        self.log(format!("set {key}={value}"));
        if self.broken_setting.as_deref() != Some(key) {
            self.settings.lock().unwrap().insert(key.into(), value.into());
        }
        Ok(())
    }
    async fn test(&self, tag: &str) -> BrainTest {
        self.log(format!("test {tag}"));
        let (tok_s, logic) = self.results.get(tag).copied().unwrap_or((100.0, 10));
        BrainTest { model: tag.into(), tok_s, logic, total: 10, ..Default::default() }
    }
    async fn delete(&self, tag: &str) -> Result<(), String> {
        self.log(format!("delete {tag}"));
        Ok(())
    }
    async fn image_engine(&self) -> Option<String> {
        None
    }
    fn report(&self, _: &Run) {}
}

fn laptop_world() -> World {
    let mut w = World::new(laptop());
    w.budget_mb = 40_000;
    w
}

#[tokio::test]
async fn run_installs_writes_and_verifies_each_feature() {
    let w = laptop_world();
    let plan = w.plan();
    let fake = Fake::default();
    let r = run::run(&fake, &plan, &BTreeSet::new(), Run::default()).await;
    assert_eq!(r.status, "done", "{:#?}", r.steps);
    let calls = fake.calls();
    let quick = item(&plan, Feature::Quick).pick.clone().unwrap().reference;
    let pull_at = calls.iter().position(|c| *c == format!("pull {quick}")).expect("quick brain pulled");
    let set_at = calls.iter().position(|c| *c == format!("set argus.quickModel={quick}")).expect("Talk's quick model set");
    let test_at = calls.iter().position(|c| *c == format!("test {quick}")).expect("quick brain tested");
    assert!(pull_at < set_at && set_at < test_at, "{calls:?}");
    assert!(calls.contains(&format!("slot thinking=ollama:{quick}")));
    assert!(calls.iter().any(|c| c.starts_with("slot hearing=")));
    assert!(calls.iter().any(|c| c.starts_with("slot speaking=")));
    assert!(calls.iter().any(|c| c.starts_with("set kb.embedModel=")));
    assert!(calls.iter().any(|c| c.starts_with("library ")));
    assert!(calls.iter().any(|c| c.starts_with("set router.rules=")), "coding router rule");
    assert!(!calls.iter().any(|c| c.starts_with("delete")), "nothing deleted without a yes");
    // Each pulled model is pulled once even when two features share it.
    let mut pulls: Vec<&String> = calls.iter().filter(|c| c.starts_with("pull ")).collect();
    let n = pulls.len();
    pulls.dedup();
    assert_eq!(pulls.len(), n);
    assert!(r.steps.iter().filter(|s| s.feature.is_some() && s.feature != Some(Feature::Image)).all(|s| s.status == "done"), "{:#?}", r.steps);
}

#[tokio::test]
async fn a_slow_or_weak_brain_is_swapped_for_the_next_best() {
    let w = laptop_world();
    let plan = w.plan();
    let quick = item(&plan, Feature::Quick).pick.clone().unwrap();
    let next = item(&plan, Feature::Quick).ranked.iter().find(|c| c.runtime == "ollama").unwrap().clone();
    let mut fake = Fake::default();
    // Measured at a fifth of its estimate: badly underperforms.
    fake.results.insert(quick.reference.clone(), (quick.fit.tok_s.unwrap() * 0.2, 10));
    let r = run::run(&fake, &plan, &BTreeSet::new(), Run::default()).await;
    let s = r.steps.iter().find(|s| s.feature == Some(Feature::Quick)).unwrap();
    assert_eq!(s.status, "swapped", "{s:?}");
    assert!(s.line.contains(&next.name) && s.line.contains("under half"), "{}", s.line);
    assert_eq!(fake.get("argus.quickModel").as_deref(), Some(next.reference.as_str()), "the swap writes the new model");
    // Weak logic swaps too.
    let mut fake = Fake::default();
    fake.results.insert(quick.reference.clone(), (quick.fit.tok_s.unwrap(), 3));
    let r = run::run(&fake, &plan, &BTreeSet::new(), Run::default()).await;
    let s = r.steps.iter().find(|s| s.feature == Some(Feature::Quick)).unwrap();
    assert_eq!(s.status, "swapped");
    assert!(s.line.contains("logic"), "{}", s.line);
}

#[tokio::test]
async fn failures_are_reported_not_hidden() {
    let w = laptop_world();
    let plan = w.plan();
    let embed = item(&plan, Feature::Embed).pick.clone().unwrap().reference;
    let fake = Fake { fail_pull: [embed.clone()].into_iter().collect(), broken_setting: Some("argus.hardModel".into()), ..Default::default() };
    let r = run::run(&fake, &plan, &BTreeSet::new(), Run::default()).await;
    assert_eq!(r.status, "partly");
    let e = r.steps.iter().find(|s| s.feature == Some(Feature::Embed)).unwrap();
    assert_eq!(e.status, "failed");
    assert!(e.line.contains("network down"));
    let smart = r.steps.iter().find(|s| s.feature == Some(Feature::Smart)).unwrap();
    assert!(smart.status == "failed" || smart.status == "swapped", "a setting that doesn't save is a failure: {smart:?}");
    assert!(fake.calls().iter().all(|c| !c.starts_with("set kb.embedModel")), "no setting points at a model that didn't download");
}

#[tokio::test]
async fn old_models_are_deleted_only_with_their_own_yes() {
    let mut w = owner_world();
    w.current.insert(Feature::Smart, "ollama:qwen3:8b".into());
    w.current.insert(Feature::Quick, "ollama:qwen3:0.6b".into());
    w.specs.ollama_models.push(("qwen3:0.6b".into(), 520));
    w.installed.insert("ollama:qwen3:0.6b".into());
    let plan = w.plan();
    let tags: BTreeSet<String> = plan.deletable.iter().map(|d| d.tag.clone()).collect();
    assert!(tags.contains("qwen3:8b"), "{tags:?}");
    let fake = Fake { have: Mutex::new(w.specs.ollama_models.iter().map(|(t, _)| t.clone()).collect()), ..Default::default() };
    let yes: BTreeSet<String> = ["qwen3:8b".to_string(), "not-in-the-plan:1b".into()].into_iter().collect();
    let _ = run::run(&fake, &plan, &yes, Run::default()).await;
    let deletes: Vec<String> = fake.calls().into_iter().filter(|c| c.starts_with("delete")).collect();
    assert_eq!(deletes, vec!["delete qwen3:8b".to_string()], "only what was offered and ticked");
}

#[tokio::test]
async fn kept_brains_are_not_retested_and_unticked_features_are_left_alone() {
    let mut w = owner_world();
    w.off = [Feature::Knowledge, Feature::Image].into_iter().collect();
    let plan = w.plan();
    let fake = Fake { have: Mutex::new(w.specs.ollama_models.iter().map(|(t, _)| t.clone()).collect()), ..Default::default() };
    let r = run::run(&fake, &plan, &BTreeSet::new(), Run::default()).await;
    let calls = fake.calls();
    assert!(!calls.iter().any(|c| c.starts_with("pull")), "everything is on this PC: {calls:?}");
    assert!(!calls.iter().any(|c| c.starts_with("library")), "Library unticked");
    assert!(!calls.iter().any(|c| c.starts_with("test ")), "kept brains already work here");
    assert!(calls.contains(&"slot eyes=ollama:qwen4:35b-a3b:eyes".to_string()), "vision moves to the smart brain");
    assert!(!r.steps.iter().any(|s| s.feature == Some(Feature::Knowledge)));
}

// ---------- the logic test ----------

struct Canned(Vec<&'static str>, Mutex<usize>);

impl Brain for Canned {
    async fn chat(&self, _: &str, user: &str, _: u32) -> Result<(String, f32), String> {
        if user == logic::SPEED_PROMPT {
            return Ok(("The sky is blue because...".into(), 42.5));
        }
        if user == "Say hi." {
            return Ok(("Hi".into(), 0.0));
        }
        let mut i = self.1.lock().unwrap();
        let a = self.0.get(*i).copied().unwrap_or("");
        *i += 1;
        Ok((a.into(), 40.0))
    }
}

#[test]
fn logic_grader_checks_answers_with_code() {
    let right = ["391", "Yes", "{\"city\": \"Paris\", \"n\": 29}", "pause_music", "lights", "apple, mango, pear", "6:15 pm", "4520", "Descend", "No, a whale is a mammal."];
    for (i, a) in right.iter().enumerate() {
        assert!(logic::grade(i, a), "Q{} should accept {a}", i + 1);
    }
    let wrong = ["392", "No", "{\"city\": \"Lyon\", \"n\": 29}", "play_music", "glow_red", "pear, apple, mango", "6:05 pm", "300", "climb", "Yes, it swims."];
    for (i, a) in wrong.iter().enumerate() {
        assert!(!logic::grade(i, a), "Q{} should reject {a}", i + 1);
    }
    assert!(logic::grade(0, "<think>17*23 is...</think>391"));
}

#[tokio::test]
async fn brain_test_measures_speed_and_logic() {
    let b = Canned(vec!["391", "yes", "{\"city\":\"Paris\",\"n\":29}", "pause_music", "lights", "apple,mango,pear", "6:15 pm", "4,520", "descend", "Yes, a whale is a fish"], Mutex::new(0));
    let t = logic::test_brain(&b, "qwen3:1.7b", 7).await;
    assert_eq!((t.tok_s, t.logic, t.total), (42.5, 9, 10));
    assert_eq!(t.misses.len(), 1);
    assert_eq!(logic::verdict(Feature::Quick, &t, Some(60.0)), "pass");
    assert_eq!(logic::verdict(Feature::Quick, &t, Some(100.0)), "slow");
    assert_eq!(logic::verdict(Feature::Smart, &BrainTest { logic: 7, total: 10, tok_s: 10.0, ..Default::default() }, Some(12.0)), "weak");
    assert_eq!(logic::verdict(Feature::Smart, &BrainTest { error: Some("x".into()), ..Default::default() }, None), "error");
}

#[test]
fn ollama_answers_parse() {
    let v = serde_json::json!({ "eval_count": 142, "eval_duration": 1_000_000_000u64 });
    assert_eq!(super::real::tok_s(&v), 142.0);
    let tags = serde_json::json!({ "models": [{ "name": "bge-m3:latest" }, { "name": "qwen3:1.7b" }] });
    assert!(super::real::tags_have(&tags, "bge-m3"));
    assert!(super::real::tags_have(&tags, "qwen3:1.7b"));
    assert!(!super::real::tags_have(&tags, "qwen3:4b"));
}

#[tokio::test]
async fn a_thinking_slot_that_keeps_its_model_is_a_note_not_a_swap() {
    struct SlotFails(Fake);
    impl Installer for SlotFails {
        async fn has(&self, t: &str) -> bool { self.0.has(t).await }
        async fn pull(&self, t: &str) -> Result<(), String> { self.0.pull(t).await }
        async fn slot(&self, slot: &str, model: &str) -> Result<String, String> {
            if slot == "thinking" { Err("it scored lower than the old model".into()) } else { self.0.slot(slot, model).await }
        }
        async fn library(&self, r: &str) -> Result<String, String> { self.0.library(r).await }
        fn get(&self, k: &str) -> Option<String> { self.0.get(k) }
        fn set(&self, k: &str, v: &str) -> Result<(), String> { self.0.set(k, v) }
        async fn test(&self, t: &str) -> BrainTest { self.0.test(t).await }
        async fn delete(&self, t: &str) -> Result<(), String> { self.0.delete(t).await }
        async fn image_engine(&self) -> Option<String> { None }
        fn report(&self, _: &Run) {}
    }
    let plan = laptop_world().plan();
    let quick = item(&plan, Feature::Quick).pick.clone().unwrap();
    let ins = SlotFails(Fake::default());
    let r = run::run(&ins, &plan, &BTreeSet::new(), Run::default()).await;
    let s = r.steps.iter().find(|s| s.feature == Some(Feature::Quick)).unwrap();
    assert_eq!(s.status, "done", "{s:?}");
    assert!(s.line.contains("Voice control kept its model"), "{}", s.line);
    assert_eq!(ins.0.get("argus.quickModel").as_deref(), Some(quick.reference.as_str()));
    let img = r.steps.iter().find(|s| s.feature == Some(Feature::Image)).unwrap();
    assert_eq!(img.status, "skipped", "no image engine here: a step for the owner");
}
