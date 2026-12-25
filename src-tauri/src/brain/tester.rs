//! The real `Tester`: the graded benchmark (N178) and a voice-command test, each question with the brain
//! pack in front, run through evals.rs on a home model. Graded by code only (no AI judge). Only home
//! models are tested: nothing is spent and nothing leaves the PC.

use std::sync::atomic::AtomicBool;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::switch::{ModelRef, Score, Tester, Tune};
use crate::evals::{self, Check, Question, RunCtx, Sandbox, Target};
use crate::storage::{new_id, Db};

fn tool(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({"type": "function", "function": {"name": name, "description": description, "parameters": {"type": "object", "properties": properties, "required": required}}})
}

fn escape(s: &str) -> String {
    regex::escape(s.trim())
}

/// The voice-command test: fixed requests plus up to four of the owner's own learned commands. Each one
/// passes when the model calls the right voice action with the right argument.
pub fn voice_questions(learned: &[String]) -> Vec<Question> {
    let tools = vec![
        tool("open_app", "Opens an app on the computer.", json!({"name": {"type": "string"}}), &["name"]),
        tool("set_volume", "Sets the speaker volume, 0 to 100.", json!({"level": {"type": "number"}}), &["level"]),
        tool("search_web", "Searches the web.", json!({"query": {"type": "string"}}), &["query"]),
        tool("set_timer", "Starts a timer.", json!({"minutes": {"type": "number"}}), &["minutes"]),
        tool("run_command", "Runs one of the owner's saved voice commands by its phrase.", json!({"phrase": {"type": "string"}}), &["phrase"]),
    ];
    let ask = |said: &str| format!("You control the owner's computer by voice. Call exactly one tool for what they said: \"{said}\"");
    let q = |id: &str, said: &str, name: &str, args: &[(&str, &str)]| Question {
        id: format!("voice-{id}"),
        group: "voice".into(),
        prompt: ask(said),
        check: Check::Tool { name: name.into(), args: args.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect() },
        tools: tools.clone(),
        builtin: true,
    };
    let mut all = vec![
        q("open", "open spotify", "open_app", &[("name", "spotify")]),
        q("volume", "turn the volume down to twenty", "set_volume", &[("level", "20")]),
        q("search", "search the web for the weather in Paris", "search_web", &[("query", "paris")]),
        q("timer", "start a five minute timer", "set_timer", &[("minutes", "5")]),
    ];
    for (n, phrase) in learned.iter().filter(|p| !p.trim().is_empty()).take(4).enumerate() {
        all.push(q(&format!("mine-{n}"), &format!("please {}", phrase.trim()), "run_command", &[("phrase", &escape(phrase))]));
    }
    all
}

/// Puts the pack in front of every question.
pub fn with_pack(questions: Vec<Question>, prefix: &str) -> Vec<Question> {
    if prefix.trim().is_empty() {
        return questions;
    }
    questions.into_iter().map(|mut q| {
        q.prompt = format!("{prefix}\n\n---\n\n{}", q.prompt);
        q
    }).collect()
}

/// Score from graded rows: voice questions apart from the benchmark.
pub fn score_of(rows: &[evals::Row]) -> Score {
    let counted = |voice: bool| rows.iter().filter(move |r| !r.skipped && r.question_id.starts_with("voice-") == voice);
    let bench = (counted(false).filter(|r| r.pass).count() as u32, counted(false).count() as u32);
    let voice = (counted(true).filter(|r| r.pass).count() as u32, counted(true).count() as u32);
    let errors = rows.iter().filter(|r| r.note.starts_with("No answer")).count() as u32;
    let seconds = (rows.iter().map(|r| r.ms).sum::<u64>() as f64 / 100.0).round() / 10.0;
    Score::new(bench, voice, errors, seconds)
}

pub struct AppTester {
    pub app: AppHandle,
    pub repeats: u32,
    pub sandbox: Sandbox,
}

impl Tester for AppTester {
    async fn score(&mut self, m: &ModelRef, tune: &Tune) -> Result<Score, String> {
        let (wire, questions) = {
            let db = self.app.state::<Db>();
            let wire = evals::wire_for(&db, &m.provider_id, &m.model).map_err(|e| e.to_string())?;
            let window = crate::providers::def(&m.provider_id).map(|d| crate::gateway::cached_context(&self.app, d, &m.model)).unwrap_or(0);
            let pack = super::pack_for(&db, window, false, None, "", tune).map_err(|e| e.to_string())?;
            let learned = super::learned_phrases(&db);
            let mut qs = evals::builtin();
            qs.extend(evals::saved_questions(&db).map_err(|e| e.to_string())?);
            qs.extend(voice_questions(&learned));
            (wire, with_pack(qs, &tune.wrap(&pack.text)))
        };
        let client = crate::providers::http().clone();
        let cancel = AtomicBool::new(false);
        let ctx = RunCtx { client: &client, sandbox: &self.sandbox, timeout: Duration::from_secs(180), repeats: self.repeats.clamp(1, 3), cancel: &cancel };
        let target = Target { provider_id: m.provider_id.clone(), model: m.model.clone(), settings: tune.settings.clone() };
        let rows = evals::run_target(&ctx, &wire, &new_id(), &target, &questions, &mut |_| {}).await;
        if rows.iter().all(|r| r.note.starts_with("No answer")) {
            return Err(rows.first().map(|r| r.note.clone()).unwrap_or_else(|| "No questions ran.".into()));
        }
        Ok(score_of(&rows))
    }
}
