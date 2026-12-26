//! What Omnex remembers about local skills: per-skill switches (on, trusted, favorite, risky allowed,
//! idle runs), each model's tool test, the per-project skill sets and the run log (time, tokens, success
//! and every step). Learning from runs (which version and runner mode to use next time) is plain counting.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// The most runs kept.
pub const MAX_RUNS: usize = 300;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TestResult {
    pub model: String,
    /// "yes" | "partly" | "no"
    pub result: String,
    pub note: String,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SkillState {
    pub enabled: bool,
    pub trusted: bool,
    pub favorite: bool,
    /// A risky skill stays blocked until the owner allows it.
    pub allow_risky: bool,
    /// "watched" (run only while watched, default) or "idle" (queue heavy runs for when the PC is idle).
    pub background: String,
    pub tags: Vec<String>,
    pub category: String,
    pub test: Option<TestResult>,
    /// The local AI's plain-words summary of what the skill really does.
    pub review: Option<String>,
}

impl Default for SkillState {
    fn default() -> Self {
        SkillState { enabled: true, trusted: false, favorite: false, allow_risky: false, background: "watched".into(), tags: vec![], category: String::new(), test: None, review: None }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelCap {
    /// The model called the test tool correctly.
    pub tools: bool,
    pub note: String,
    pub at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct State {
    pub skills: BTreeMap<String, SkillState>,
    /// "provider::model" -> tool test.
    pub models: BTreeMap<String, ModelCap>,
    /// Project id -> skill names on in that project (absent = every enabled skill).
    pub sets: BTreeMap<String, Vec<String>>,
    pub starter_done: bool,
    pub last_update_check: i64,
}

impl State {
    pub fn skill(&self, name: &str) -> SkillState {
        self.skills.get(name).cloned().unwrap_or_default()
    }
    pub fn skill_mut(&mut self, name: &str) -> &mut SkillState {
        self.skills.entry(name.to_string()).or_default()
    }
}

/// One step of a run, as the step log shows it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Step {
    pub ms: u64,
    /// "info" | "model" | "tool" | "script" | "ask" | "step" | "error" | "done"
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct RunRec {
    pub id: String,
    pub skill: String,
    pub model: String,
    /// "chat" | "companion" | "voice" | "automation" | "code" | "test"
    pub source: String,
    /// "full" | "short" | "steps"
    pub variant: String,
    pub ok: bool,
    pub ms: u64,
    pub tokens: u64,
    pub at: i64,
    pub error: Option<String>,
    pub outputs: Vec<String>,
    pub steps: Vec<Step>,
}

pub fn load<T: for<'a> Deserialize<'a> + Default>(path: &Path) -> T {
    std::fs::read(path).ok().filter(|b| b.len() < 16 * 1024 * 1024).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save<T: Serialize>(path: &Path, v: &T) -> std::io::Result<()> {
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(v).unwrap_or_default())?;
    std::fs::rename(tmp, path)
}

/// Adds a run, keeping the newest `MAX_RUNS`.
pub fn push(runs: &mut Vec<RunRec>, r: RunRec) {
    runs.push(r);
    if runs.len() > MAX_RUNS {
        let cut = runs.len() - MAX_RUNS;
        runs.drain(..cut);
    }
}

/// Per skill + model: runs, successes, average time and tokens (for "compare models").
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelStat {
    pub model: String,
    pub runs: usize,
    pub ok: usize,
    pub avg_ms: u64,
    pub avg_tokens: u64,
    pub last_at: i64,
}

pub fn stats(runs: &[RunRec], skill: &str) -> Vec<ModelStat> {
    let mut by: BTreeMap<String, ModelStat> = BTreeMap::new();
    for r in runs.iter().filter(|r| r.skill == skill && r.source != "test") {
        let s = by.entry(r.model.clone()).or_insert(ModelStat { model: r.model.clone(), runs: 0, ok: 0, avg_ms: 0, avg_tokens: 0, last_at: 0 });
        s.avg_ms = (s.avg_ms * s.runs as u64 + r.ms) / (s.runs as u64 + 1);
        s.avg_tokens = (s.avg_tokens * s.runs as u64 + r.tokens) / (s.runs as u64 + 1);
        s.runs += 1;
        s.ok += r.ok as usize;
        s.last_at = s.last_at.max(r.at);
    }
    let mut v: Vec<ModelStat> = by.into_values().collect();
    v.sort_by(|a, b| (b.ok * 1000 / b.runs.max(1)).cmp(&(a.ok * 1000 / a.runs.max(1))).then(b.runs.cmp(&a.runs)));
    v
}

/// Which version and runner mode to use for a skill on a model, learned from its last runs there.
/// No history: the short version for heavy skills or models without tool calling, and the step-by-step
/// runner for heavy skills on models without tool calling. With history: a version that failed 2 of its
/// last 3 runs moves down a level (full -> short -> steps); one that worked twice in a row stays.
pub fn choose(runs: &[RunRec], skill: &str, model: &str, heavy: bool, tools_ok: Option<bool>) -> String {
    let order = ["full", "short", "steps"];
    let mine: Vec<&RunRec> = runs.iter().filter(|r| r.skill == skill && r.model == model && r.source != "test").collect();
    let start = if heavy && tools_ok == Some(false) {
        "steps"
    } else if heavy || tools_ok == Some(false) {
        "short"
    } else {
        "full"
    };
    let Some(last) = mine.last() else { return start.into() };
    let mut v = if order.contains(&last.variant.as_str()) { last.variant.as_str() } else { start };
    let recent: Vec<&&RunRec> = mine.iter().rev().filter(|r| r.variant == v).take(3).collect();
    let fails = recent.iter().filter(|r| !r.ok).count();
    if fails >= 2 {
        let i = order.iter().position(|x| *x == v).unwrap_or(0);
        v = order[(i + 1).min(order.len() - 1)];
    }
    v.into()
}

/// Turns a test answer into "yes" / "partly" / "no".
pub fn grade_test(finished: bool, answer: &str, expect: &str, had_errors: bool) -> &'static str {
    let a = answer.trim();
    if !finished || a.is_empty() {
        return "no";
    }
    let expect_ok = expect.trim().is_empty() || a.to_lowercase().contains(&expect.trim().to_lowercase());
    if expect_ok && !had_errors && a.chars().count() >= 20 { "yes" } else { "partly" }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(skill: &str, model: &str, variant: &str, ok: bool, ms: u64, tokens: u64) -> RunRec {
        RunRec { skill: skill.into(), model: model.into(), variant: variant.into(), ok, ms, tokens, source: "chat".into(), ..Default::default() }
    }

    #[test]
    fn the_log_keeps_the_newest_runs() {
        let mut v = vec![];
        for i in 0..(MAX_RUNS + 5) {
            push(&mut v, RunRec { id: i.to_string(), ..Default::default() });
        }
        assert_eq!(v.len(), MAX_RUNS);
        assert_eq!(v[0].id, "5");
    }

    #[test]
    fn stats_compare_models() {
        let runs = vec![run("pdf", "a", "full", true, 1000, 100), run("pdf", "a", "full", false, 3000, 300), run("pdf", "b", "full", true, 500, 50), run("other", "a", "full", true, 1, 1), RunRec { source: "test".into(), ..run("pdf", "c", "full", true, 1, 1) }];
        let s = stats(&runs, "pdf");
        assert_eq!(s.len(), 2, "test runs don't count");
        assert_eq!((s[0].model.as_str(), s[0].runs, s[0].ok), ("b", 1, 1));
        assert_eq!((s[1].model.as_str(), s[1].runs, s[1].ok, s[1].avg_ms, s[1].avg_tokens), ("a", 2, 1, 2000, 200));
    }

    #[test]
    fn choosing_the_version_learns_from_runs() {
        assert_eq!(choose(&[], "s", "m", false, Some(true)), "full");
        assert_eq!(choose(&[], "s", "m", true, Some(true)), "short");
        assert_eq!(choose(&[], "s", "m", false, Some(false)), "short");
        assert_eq!(choose(&[], "s", "m", true, Some(false)), "steps");
        let two_fails = vec![run("s", "m", "full", false, 0, 0), run("s", "m", "full", true, 0, 0), run("s", "m", "full", false, 0, 0)];
        assert_eq!(choose(&two_fails, "s", "m", false, Some(true)), "short");
        let short_fails = vec![run("s", "m", "short", false, 0, 0), run("s", "m", "short", false, 0, 0)];
        assert_eq!(choose(&short_fails, "s", "m", false, Some(true)), "steps");
        let works = vec![run("s", "m", "short", true, 0, 0), run("s", "m", "short", true, 0, 0)];
        assert_eq!(choose(&works, "s", "m", false, Some(true)), "short", "a version that works stays");
        assert_eq!(choose(&two_fails, "s", "other-model", false, Some(true)), "full", "per model");
    }

    #[test]
    fn test_grades() {
        assert_eq!(grade_test(false, "x", "", false), "no");
        assert_eq!(grade_test(true, "  ", "", false), "no");
        assert_eq!(grade_test(true, "Here is a five bullet summary of it.", "summary", false), "yes");
        assert_eq!(grade_test(true, "Here is a five bullet list of it.", "summary", false), "partly");
        assert_eq!(grade_test(true, "Here is a five bullet summary of it.", "", true), "partly");
        assert_eq!(grade_test(true, "short", "", false), "partly");
    }

    #[test]
    fn state_defaults_and_round_trip() {
        let mut st = State::default();
        assert!(st.skill("x").enabled && !st.skill("x").trusted);
        st.skill_mut("x").trusted = true;
        let dir = std::env::temp_dir().join(format!("omnex-skill-state-{}", std::process::id()));
        let p = dir.join("state.json");
        save(&p, &st).unwrap();
        let back: State = load(&p);
        assert_eq!(back, st);
        let missing: State = load(&dir.join("nope.json"));
        assert_eq!(missing, State::default());
        let _ = std::fs::remove_dir_all(dir);
    }
}
