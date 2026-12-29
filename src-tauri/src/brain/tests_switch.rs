//! Switching with fake models: better is offered, worse stays, tuning is bounded, rollback restores.

use std::collections::HashMap;

use super::switch::*;
use super::*;
use crate::storage::Db;

/// A fake model bench: a score per model, raised by `bonus` for one prompt style.
struct Fake {
    base: HashMap<String, f64>,
    /// (model, style) -> extra points
    bonus: HashMap<(String, String), f64>,
    calls: Vec<(String, Tune)>,
    fail: Option<String>,
}

impl Fake {
    fn new(models: &[(&str, f64)]) -> Fake {
        Fake { base: models.iter().map(|(m, s)| (m.to_string(), *s)).collect(), bonus: HashMap::new(), calls: vec![], fail: None }
    }
}

impl Tester for Fake {
    async fn score(&mut self, m: &ModelRef, tune: &Tune) -> Result<Score, String> {
        self.calls.push((m.model.clone(), tune.clone()));
        if self.fail.as_deref() == Some(m.model.as_str()) {
            return Err("it didn't answer".into());
        }
        let pct = self.base[&m.model] + self.bonus.get(&(m.model.clone(), tune.style().to_string())).copied().unwrap_or(0.0);
        let passed = pct.round() as u32;
        Ok(Score::new((passed, 100), (0, 0), 0, 1.0))
    }
}

fn model(m: &str) -> ModelRef {
    ModelRef { provider_id: "lmstudio".into(), model: m.into() }
}

fn choice(m: &str) -> Choice {
    Choice { model: model(m), tune: Tune { settings: Default::default(), style: "plain".into() } }
}

fn run<F: std::future::Future>(f: F) -> F::Output {
    tauri::async_runtime::block_on(f)
}

#[test]
fn a_better_model_is_offered_after_one_try() {
    let mut f = Fake::new(&[("old", 60.0), ("new", 75.0)]);
    let p = run(plan(&mut f, Some(&choice("old")), &model("new"), 4)).unwrap();
    assert_eq!(p.verdict, "better");
    assert!(p.offer);
    assert_eq!(p.tries.len(), 1, "it scored at least as well on the first try, so tuning stops");
    assert_eq!(f.calls[0].0, "old", "the model in use is tested first, with its own settings");
    assert_eq!(f.calls[1].1, choice("old").tune, "the new model starts from the old model's settings");
}

#[test]
fn a_worse_model_is_not_offered_and_tuning_is_bounded() {
    let mut f = Fake::new(&[("old", 80.0), ("new", 50.0)]);
    let p = run(plan(&mut f, Some(&choice("old")), &model("new"), 3)).unwrap();
    assert_eq!(p.verdict, "worse");
    assert!(!p.offer);
    assert_eq!(p.tries.len(), 3, "exactly the number of tries asked for");
    assert_eq!(f.calls.len(), 4, "old once + three tries");
    let p = run(plan(&mut Fake::new(&[("old", 80.0), ("new", 50.0)]), Some(&choice("old")), &model("new"), 999)).unwrap();
    assert_eq!(p.tries.len(), MAX_TRIES, "never more than MAX_TRIES");
    let p = run(plan(&mut Fake::new(&[("old", 80.0), ("new", 50.0)]), Some(&choice("old")), &model("new"), 0)).unwrap();
    assert_eq!(p.tries.len(), 1, "at least one try");
    // Applying a worse plan is refused.
    let db = Db::open_in_memory().unwrap();
    db.with_conn(|c| {
        ready(c)?;
        assert!(apply(c, &p).is_err());
        assert!(active(c).is_none());
        Ok(())
    })
    .unwrap();
}

#[test]
fn tuning_finds_the_style_that_catches_up() {
    let mut f = Fake::new(&[("old", 70.0), ("new", 65.0)]);
    f.bonus.insert(("new".into(), "strict".into()), 6.0);
    let p = run(plan(&mut f, Some(&choice("old")), &model("new"), 6)).unwrap();
    assert_eq!(p.verdict, "better");
    let best = p.best_try().unwrap();
    assert_eq!(best.tune.style(), "strict");
    assert_eq!(p.tries.len(), 3, "old's settings (plain), off+plain (same, skipped), off+strict wins: stops there");
    let distinct: std::collections::HashSet<String> = candidates(None).iter().map(|t| serde_json::to_string(t).unwrap()).collect();
    assert_eq!(distinct.len(), candidates(None).len(), "no setting is tried twice");
}

#[test]
fn equal_scores_count_as_at_least_as_good() {
    let p = run(plan(&mut Fake::new(&[("old", 70.0), ("new", 70.0)]), Some(&choice("old")), &model("new"), 4)).unwrap();
    assert_eq!((p.verdict.as_str(), p.offer, p.tries.len()), ("same", true, 1));
}

#[test]
fn failures_are_reported_not_hidden() {
    let mut f = Fake::new(&[("old", 70.0), ("new", 90.0)]);
    f.fail = Some("new".into());
    let p = run(plan(&mut f, Some(&choice("old")), &model("new"), 2)).unwrap();
    assert_eq!(p.verdict, "untested");
    assert!(!p.offer && p.tries.iter().all(|t| t.error.is_some()));
    let mut f = Fake::new(&[("old", 70.0), ("new", 90.0)]);
    f.fail = Some("old".into());
    assert!(run(plan(&mut f, Some(&choice("old")), &model("new"), 2)).is_err(), "the model in use must finish its test");
    // No model in use yet: any scored model is offered.
    let p = run(plan(&mut Fake::new(&[("new", 10.0)]), None, &model("new"), 2)).unwrap();
    assert!(p.offer && p.old.is_none());
}

#[test]
fn switching_keeps_the_old_model_one_click_away() {
    let db = Db::open_in_memory().unwrap();
    db.setting_set(VOICE_MODEL, "lmstudio::old").unwrap();
    let mut f = Fake::new(&[("old", 60.0), ("new", 75.0)]);
    let p = run(plan(&mut f, Some(&choice("old")), &model("new"), 4)).unwrap();
    db.with_conn(|c| {
        ready(c)?;
        assert!(rollback(c).is_err(), "nothing to go back to yet");
        let now = apply(c, &p).unwrap();
        assert_eq!(now.model, model("new"));
        assert_eq!(active(c).unwrap().model, model("new"));
        assert_eq!(previous(c).unwrap().model, model("old"));
        assert_eq!(collect::setting(c, VOICE_MODEL).as_deref(), Some("lmstudio::new"), "voice control moves to the new model");
        assert_eq!(tune_of(c, &model("new")), p.best_try().unwrap().tune, "the tuned settings are kept for that model");
        let back = rollback(c).unwrap();
        assert_eq!(back.model, model("old"));
        assert_eq!(active(c).unwrap().model, model("old"));
        assert_eq!(collect::setting(c, VOICE_MODEL).as_deref(), Some("lmstudio::old"), "rollback restores voice control's model");
        assert_eq!(previous(c).unwrap().model, model("new"), "and the new one is one click away again");
        rollback(c).unwrap();
        assert_eq!(active(c).unwrap().model, model("new"));
        Ok(())
    })
    .unwrap();
}

#[test]
fn styles_wrap_the_pack() {
    let t = |s: &str| Tune { settings: Default::default(), style: s.into() };
    assert_eq!(t("plain").wrap("PACK"), "PACK");
    assert!(t("strict").wrap("PACK").starts_with("PACK\n\n") && t("strict").wrap("PACK").contains("format exactly"));
    assert_eq!(t("brief").share(), 0.5);
    assert_eq!(t("weird").style(), "plain");
    assert_eq!(t("strict").wrap(""), "Use the facts above when they apply. Follow the requested answer format exactly.");
}

#[test]
fn voice_questions_grade_the_right_action() {
    use crate::evals::{grade_check, Answer, Sandbox};
    let qs = tester::voice_questions(&["open godot".into(), "start the stream (obs)".into()]);
    assert_eq!(qs.len(), 6);
    let call = |name: &str, args: serde_json::Value| Answer { calls: vec![(name.into(), args)], ..Default::default() };
    let q = |id: &str| qs.iter().find(|q| q.id == id).unwrap();
    assert!(grade_check(q("voice-open"), &call("open_app", serde_json::json!({"name": "Spotify"})), &Sandbox::none()).pass);
    assert!(!grade_check(q("voice-open"), &call("search_web", serde_json::json!({"query": "spotify"})), &Sandbox::none()).pass);
    assert!(grade_check(q("voice-mine-1"), &call("run_command", serde_json::json!({"phrase": "start the stream (obs)"})), &Sandbox::none()).pass, "phrases are matched literally");
    let packed = tester::with_pack(qs.clone(), "PACK");
    assert!(packed.iter().all(|q| q.prompt.starts_with("PACK\n\n---\n\n")));
    // Scores split the benchmark from the voice test.
    let r = |id: &str, pass: bool| crate::evals::Row { batch: "b".into(), question_id: id.into(), group: "g".into(), run: 0, provider_id: "p".into(), model: "m".into(), settings: Default::default(), pass, skipped: false, note: String::new(), answer: String::new(), ms: 500, tokens: None, at: 0 };
    let s = tester::score_of(&[r("math", true), r("json", false), r("voice-open", true)]);
    assert_eq!((s.bench_passed, s.bench_counted, s.voice_passed, s.voice_counted), (1, 2, 1, 1));
    assert_eq!(s.percent, 66.7);
}
