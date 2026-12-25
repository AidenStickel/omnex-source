//! Switching models with tests (owner's answer 3).
//!
//! 1. The model in use is scored with its own settings: the graded benchmark (N178) plus the voice-command
//!    test, both with the brain pack in front of each question.
//! 2. The new model is scored with a short, fixed list of settings and prompt styles, one after another,
//!    until it scores at least as well as the old one or the tries run out (at most `MAX_TRIES`).
//! 3. The result says better, same or worse. Only a new model that scores at least as well is offered.
//! 4. Switching keeps the old model and its settings in a rollback slot: one click puts them back.
//!
//! Plain code: no AI decides anything here. `Tester` is the only part that talks to a model.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::evals;
use crate::storage::{new_id, now_ms};

/// The most settings tried on a new model in one switch.
pub const MAX_TRIES: usize = 8;
/// Tries when the owner doesn't pick a number.
pub const DEFAULT_TRIES: usize = 4;
/// Voice control's local AI: switching moves it too.
pub const VOICE_MODEL: &str = "device.voice.localModel";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelRef {
    pub provider_id: String,
    pub model: String,
}

impl ModelRef {
    pub fn key(&self) -> String {
        crate::router::key(&self.provider_id, &self.model)
    }
    pub fn parse(key: &str) -> Option<ModelRef> {
        crate::router::split_key(key).map(|(p, m)| ModelRef { provider_id: p.into(), model: m.into() })
    }
}

/// Settings and prompt style a model is used with.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Tune {
    pub settings: evals::Settings,
    /// "plain" (the pack as it is), "strict" (plus: use the facts, follow the format) or "brief" (a pack
    /// half the size, plus: answer briefly).
    pub style: String,
}

const STRICT: &str = "Use the facts above when they apply. Follow the requested answer format exactly.";
const BRIEF: &str = "Answer briefly.";

impl Tune {
    pub fn style(&self) -> &str {
        match self.style.as_str() {
            "strict" | "brief" => &self.style,
            _ => "plain",
        }
    }
    /// The share of the brain budget this style uses.
    pub fn share(&self) -> f64 {
        if self.style() == "brief" { 0.5 } else { 1.0 }
    }
    /// The text put in front of a question or chat for this style.
    pub fn wrap(&self, pack: &str) -> String {
        let extra = match self.style() {
            "strict" => STRICT,
            "brief" => BRIEF,
            _ => "",
        };
        [pack.trim(), extra].iter().filter(|s| !s.is_empty()).cloned().collect::<Vec<_>>().join("\n\n")
    }
}

/// A model and how it is used.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Choice {
    pub model: ModelRef,
    pub tune: Tune,
}

/// One model's result: graded benchmark plus voice-command test.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Score {
    pub bench_passed: u32,
    pub bench_counted: u32,
    pub voice_passed: u32,
    pub voice_counted: u32,
    /// Answers that never arrived.
    pub errors: u32,
    pub percent: f64,
    pub seconds: f64,
}

impl Score {
    pub fn new(bench: (u32, u32), voice: (u32, u32), errors: u32, seconds: f64) -> Score {
        let counted = bench.1 + voice.1;
        let percent = if counted == 0 { 0.0 } else { ((bench.0 + voice.0) as f64 * 1000.0 / counted as f64).round() / 10.0 };
        Score { bench_passed: bench.0, bench_counted: bench.1, voice_passed: voice.0, voice_counted: voice.1, errors, percent, seconds }
    }
    pub fn counted(&self) -> u32 {
        self.bench_counted + self.voice_counted
    }
}

/// Scores a model. The real one asks the model (tester.rs); tests use fakes.
#[allow(async_fn_in_trait)]
pub trait Tester {
    async fn score(&mut self, m: &ModelRef, tune: &Tune) -> Result<Score, String>;
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Try {
    pub tune: Tune,
    pub score: Option<Score>,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    pub id: String,
    pub from: Option<Choice>,
    pub to: ModelRef,
    pub old: Option<Score>,
    pub tries: Vec<Try>,
    /// Index of the best try.
    pub best: Option<usize>,
    /// "better", "same" or "worse" (or "untested" when no try got a score).
    pub verdict: String,
    /// The switch may go ahead: the new model scored at least as well.
    pub offer: bool,
    pub at: i64,
}

impl Plan {
    pub fn best_try(&self) -> Option<&Try> {
        self.best.and_then(|i| self.tries.get(i))
    }
}

fn tune(thinking: &str, temperature: Option<f64>, style: &str) -> Tune {
    Tune { settings: evals::Settings { thinking: thinking.into(), temperature, max_tokens: 0 }, style: style.into() }
}

/// The settings tried on a new model, in order: the old model's own first, then a fixed list.
pub fn candidates(from: Option<&Tune>) -> Vec<Tune> {
    let mut all: Vec<Tune> = from.cloned().into_iter().collect();
    all.extend([
        tune("off", None, "plain"),
        tune("off", None, "strict"),
        tune("off", Some(0.2), "strict"),
        tune("", None, "plain"),
        tune("low", None, "strict"),
        tune("off", None, "brief"),
        tune("off", Some(0.7), "plain"),
        tune("medium", None, "strict"),
    ]);
    let mut out: Vec<Tune> = Vec::new();
    for t in all {
        if !out.iter().any(|o| o.settings == t.settings && o.style() == t.style()) {
            out.push(t);
        }
    }
    out
}

/// Tests the old and the new model and tunes the new one, at most `max_tries` times.
pub async fn plan<T: Tester>(t: &mut T, from: Option<&Choice>, to: &ModelRef, max_tries: usize) -> Result<Plan, String> {
    let max = max_tries.clamp(1, MAX_TRIES);
    let old = match from {
        Some(c) => Some(t.score(&c.model, &c.tune).await.map_err(|e| format!("The model in use didn't finish its test: {e}"))?),
        None => None,
    };
    let mut tries: Vec<Try> = Vec::new();
    for tn in candidates(from.map(|c| &c.tune)).into_iter().take(max) {
        match t.score(to, &tn).await {
            Err(e) => tries.push(Try { tune: tn, score: None, error: Some(e) }),
            Ok(s) => {
                let good = s.counted() > 0 && old.as_ref().is_none_or(|o| s.percent >= o.percent);
                tries.push(Try { tune: tn, score: Some(s), error: None });
                if good {
                    break;
                }
            }
        }
    }
    let mut best: Option<usize> = None;
    for (i, x) in tries.iter().enumerate() {
        if let Some(s) = x.score.as_ref().filter(|s| s.counted() > 0)
            && best.and_then(|b| tries[b].score.as_ref()).is_none_or(|b| s.percent > b.percent)
        {
            best = Some(i);
        }
    }
    let new = best.and_then(|i| tries[i].score.clone());
    let verdict = match (&old, &new) {
        (_, None) => "untested",
        (None, Some(_)) => "better",
        (Some(o), Some(n)) if n.percent > o.percent => "better",
        (Some(o), Some(n)) if n.percent == o.percent => "same",
        _ => "worse",
    };
    let offer = matches!(verdict, "better" | "same");
    Ok(Plan { id: new_id(), from: from.cloned(), to: to.clone(), old, tries, best, verdict: verdict.into(), offer, at: now_ms() })
}

fn setting_put(c: &Connection, key: &str, value: Option<&str>) -> rusqlite::Result<()> {
    match value {
        Some(v) => c.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            rusqlite::params![key, v, now_ms()],
        )?,
        None => c.execute("DELETE FROM settings WHERE key = ?1", [key])?,
    };
    Ok(())
}

pub fn active(c: &Connection) -> Option<Choice> {
    super::state_get(c, "active").and_then(|s| serde_json::from_str(&s).ok())
}

pub fn previous(c: &Connection) -> Option<Choice> {
    super::state_get(c, "previous").and_then(|s| serde_json::from_str(&s).ok())
}

/// The settings a model was last tuned to (the default when it never was).
pub fn tune_of(c: &Connection, m: &ModelRef) -> Tune {
    super::state_get(c, &format!("tune:{}", m.key())).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| tune("off", None, "plain"))
}

fn js<T: Serialize>(v: &T) -> String {
    serde_json::to_string(v).unwrap_or_default()
}

/// Switches to the plan's best try. Refused when the plan didn't offer it.
pub fn apply(c: &Connection, plan: &Plan) -> Result<Choice, String> {
    if !plan.offer {
        return Err("The new model scored lower, so Omnex stays on the model in use.".into());
    }
    let best = plan.best_try().ok_or("This test has no result to switch to.")?;
    let next = Choice { model: plan.to.clone(), tune: best.tune.clone() };
    let voice_now = super::collect::setting(c, VOICE_MODEL);
    let now = active(c).or_else(|| voice_now.as_deref().and_then(ModelRef::parse).map(|m| Choice { tune: tune_of(c, &m), model: m }));
    let save = || -> rusqlite::Result<()> {
        if let Some(p) = &now {
            super::state_put(c, "previous", &js(p))?;
            super::state_put(c, "previous.voice", voice_now.as_deref().unwrap_or(""))?;
        }
        super::state_put(c, "active", &js(&next))?;
        super::state_put(c, &format!("tune:{}", next.model.key()), &js(&next.tune))?;
        setting_put(c, VOICE_MODEL, Some(&next.model.key()))
    };
    save().map_err(|e| e.to_string())?;
    Ok(next)
}

/// Puts the previous model and its settings back (and the one in use becomes the previous one).
pub fn rollback(c: &Connection) -> Result<Choice, String> {
    let back = previous(c).ok_or("There is no earlier model to go back to.")?;
    let now = active(c);
    let voice_now = super::collect::setting(c, VOICE_MODEL);
    let voice_back = super::state_get(c, "previous.voice").unwrap_or_default();
    let save = || -> rusqlite::Result<()> {
        match &now {
            Some(n) => super::state_put(c, "previous", &js(n))?,
            None => super::state_del(c, "previous")?,
        }
        super::state_put(c, "previous.voice", voice_now.as_deref().unwrap_or(""))?;
        super::state_put(c, "active", &js(&back))?;
        super::state_put(c, &format!("tune:{}", back.model.key()), &js(&back.tune))?;
        setting_put(c, VOICE_MODEL, Some(voice_back.as_str()).filter(|v| !v.is_empty()))
    };
    save().map_err(|e| e.to_string())?;
    Ok(back)
}
