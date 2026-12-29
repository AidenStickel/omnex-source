//! Switch with a quick task test, before/after, and one-click rollback. Shared by every slot; the
//! portable brain's "test a model / switch with tests / rollback" for Thinking can call `switch_with`
//! with its own tester (it hadn't landed in overhaul when this was written).
//!
//! Rules: a new model that fails its test (error, or under MIN_SCORE right) is never switched to; the old
//! one stays. A worse result asks first (`force`). A model that can't be tested here yet is switched
//! to with a note. The backup takes over only when the main fails (Auto.on_failure, on by default).

use serde::{Deserialize, Serialize};

use super::Slot;
use super::catalog::Model;
use super::rank::Measured;
use super::state::State;

/// The share of tasks a new model must get right.
pub const MIN_SCORE: f32 = 0.6;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TestResult {
    pub model: String,
    pub passed: u32,
    pub total: u32,
    /// Average time per task in ms.
    pub ms: u32,
    pub error: Option<String>,
    /// No test exists for this runtime yet.
    pub skipped: bool,
    pub notes: Vec<String>,
}

impl TestResult {
    pub fn score(&self) -> f32 {
        if self.total == 0 { 0.0 } else { self.passed as f32 / self.total as f32 }
    }
    pub fn failed(&self) -> bool {
        self.error.is_some() || (!self.skipped && self.total > 0 && self.score() < MIN_SCORE)
    }
    pub fn untested(note: &str, model: &str) -> TestResult {
        TestResult { model: model.into(), skipped: true, notes: vec![note.into()], ..Default::default() }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Better,
    #[default]
    Same,
    Worse,
    Failed,
    Untested,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SwitchReport {
    pub slot: Option<Slot>,
    pub from: Option<String>,
    pub to: String,
    pub before: Option<TestResult>,
    pub after: TestResult,
    pub verdict: Verdict,
    pub applied: bool,
    /// Worse than the old model: switch only after the owner says yes.
    pub needs_confirm: bool,
    pub message: String,
    pub at: i64,
}

/// A quick task test for one slot (real ones in testers.rs, fakes in the tests).
pub(crate) trait Tester {
    async fn test(&self, slot: Slot, m: &Model) -> TestResult;
}

pub fn verdict(before: Option<&TestResult>, after: &TestResult) -> Verdict {
    if after.failed() {
        return Verdict::Failed;
    }
    if after.skipped {
        return Verdict::Untested;
    }
    let Some(b) = before.filter(|b| !b.skipped && b.error.is_none() && b.total > 0) else { return Verdict::Better };
    let d = after.score() - b.score();
    let faster = b.ms > 0 && (after.ms as f32) < b.ms as f32 * 0.85;
    let slower = b.ms > 0 && (after.ms as f32) > b.ms as f32 * 1.3;
    if d > 0.05 || (d >= -0.02 && faster) {
        Verdict::Better
    } else if d < -0.05 || (d <= 0.02 && slower) {
        Verdict::Worse
    } else {
        Verdict::Same
    }
}

fn line(r: &TestResult) -> String {
    if r.skipped {
        return "not tested".into();
    }
    if let Some(e) = &r.error {
        return format!("failed ({e})");
    }
    format!("{}/{} right, {} ms each", r.passed, r.total, r.ms)
}

fn remember(state: &mut State, r: &TestResult, now: i64) {
    if !r.skipped && r.error.is_none() && r.total > 0 {
        state.measured.insert(r.model.clone(), Measured { ms: r.ms, score: r.score(), at: now });
    }
}

/// Tests the current and the new model, then switches when the rules allow.
pub(crate) async fn switch_with<T: Tester>(state: &mut State, slot: Slot, from: Option<&Model>, to: &Model, tester: &T, force: bool, now: i64) -> SwitchReport {
    let before = match from {
        Some(f) if f.id != to.id => Some(tester.test(slot, f).await),
        _ => None,
    };
    let after = tester.test(slot, to).await;
    let v = verdict(before.as_ref(), &after);
    let old = from.map(|f| f.name.clone()).unwrap_or_else(|| "the old model".into());
    let (applied, needs_confirm, message) = match v {
        Verdict::Failed => (false, false, format!("Kept {old}: {} {}.", to.name, line(&after))),
        Verdict::Worse if !force => (false, true, format!("{} did worse than {old} ({} vs {}). Switch anyway?", to.name, line(&after), before.as_ref().map(line).unwrap_or_default())),
        Verdict::Untested => (true, false, format!("Switched to {}. It couldn't be tested here yet; {old} is one click away.", to.name)),
        _ => (true, false, format!("Switched to {} ({}). {old} is one click away.", to.name, line(&after))),
    };
    for r in before.iter().chain(std::iter::once(&after)) {
        remember(state, r, now);
    }
    if applied {
        state.set_main(slot, &to.id);
    }
    let report = SwitchReport { slot: Some(slot), from: from.map(|f| f.id.clone()), to: to.id.clone(), before, after, verdict: v, applied, needs_confirm, message, at: now };
    state.reports.insert(slot, report.clone());
    report
}

/// Puts the previous main back (one click).
pub fn rollback(state: &mut State, slot: Slot) -> Result<String, String> {
    let prev = state.pick(slot).previous.ok_or("There's no earlier model to go back to.")?;
    state.set_main(slot, &prev);
    Ok(prev)
}

/// The main failed: the backup takes over (when allowed). Returns the model now in use and the note.
pub fn report_failure(state: &mut State, slot: Slot, error: &str, names: &dyn Fn(&str) -> String) -> Option<(String, String)> {
    if !state.auto.on_failure {
        return None;
    }
    let p = state.picks.get_mut(&slot)?;
    let backup = p.backup.clone()?;
    if p.on_backup {
        p.note = Some(format!("{} and its backup {} both failed: {error}", names(&p.main), names(&backup)));
        return None;
    }
    p.on_backup = true;
    let note = format!("{} is using {} because {} failed: {error}", slot.label(), names(&backup), names(&p.main));
    p.note = Some(note.clone());
    Some((backup, note))
}

/// The main works again: back to it.
pub fn report_ok(state: &mut State, slot: Slot) -> bool {
    match state.picks.get_mut(&slot) {
        Some(p) if p.on_backup => {
            p.on_backup = false;
            p.note = None;
            true
        }
        _ => false,
    }
}
