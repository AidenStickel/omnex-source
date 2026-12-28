//! The real test after install (owner's answer 2): speed (tokens a second while writing ~150 words) and 10 short
//! logic questions with answers checked by plain code, the same as the Dec 27 bench (aitest.py). A model that runs at
//! less than half its estimate or fails the logic bar is swapped for the next-best fit.

use serde::{Deserialize, Serialize};

use super::Feature;

pub const SPEED_PROMPT: &str = "Write about 150 words on why the sky is blue.";
pub const SPEED_TOKENS: u32 = 220;
pub const ANSWER_TOKENS: u32 = 80;

/// The 10 questions (aitest.py). Answers are checked by `grade`.
pub const QUIZ: [&str; 10] = [
    "What is 17*23? Answer with just the number.",
    "If all bloops are razzies and all razzies are lazzies, are all bloops lazzies? Answer yes or no.",
    "Reply with only valid JSON: {\"city\": the capital of France, \"n\": the number of days in February in a leap year}",
    "Map the request to exactly one action from this list: play_music, pause_music, open_app, set_timer, weather, lights. Request: 'could you stop the song for a sec'. Answer with only the action.",
    "Map the request to exactly one action from this list: play_music, pause_music, open_app, set_timer, weather, lights. Request: 'make the room glow red'. Answer with only the action.",
    "Sort these words alphabetically and reply comma-separated, nothing else: pear, apple, mango",
    "A train leaves at 3:40 pm and the trip takes 2 hours 35 minutes. When does it arrive? Answer only like 6:15 pm.",
    "Extract the number of steps walked today from: 'I walked 4,520 steps today and 300 yesterday.' Reply with the number only, no commas.",
    "What is the opposite of 'ascend'? Answer with one word.",
    "Is a whale a fish? Answer yes or no, then one short reason.",
];

/// Lowercase letters, digits, ':', ',' and spaces (aitest.py's norm).
pub fn norm(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, ':' | ',' | ' ')).collect::<String>().trim().to_string()
}

/// The answer without a model's hidden thinking.
pub fn strip_think(s: &str) -> &str {
    s.rsplit("</think>").next().unwrap_or(s).trim()
}

/// Whether the answer to question `i` is right.
pub fn grade(i: usize, answer: &str) -> bool {
    let o = strip_think(answer);
    let n = norm(o);
    match i {
        0 => o.contains("391"),
        1 => n.starts_with("yes"),
        2 => {
            let (Some(a), Some(b)) = (o.find('{'), o.rfind('}')) else { return false };
            let Ok(j) = serde_json::from_str::<serde_json::Value>(&o[a..=b.max(a)]) else { return false };
            j["city"].as_str().is_some_and(|c| c.eq_ignore_ascii_case("paris")) && (j["n"].as_i64() == Some(29) || j["n"].as_str() == Some("29"))
        }
        3 => o.to_lowercase().contains("pause_music") || o.to_lowercase().contains("pause music"),
        4 => n.contains("lights"),
        5 => n.replace(' ', "").starts_with("apple,mango,pear"),
        6 => o.contains("6:15"),
        7 => o.replace(',', "").contains("4520"),
        8 => n.contains("descend"),
        9 => n.starts_with("no"),
        _ => false,
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct BrainTest {
    pub model: String,
    pub tok_s: f32,
    pub logic: u32,
    pub total: u32,
    pub misses: Vec<String>,
    pub error: Option<String>,
    pub at: i64,
}

/// Logic answers a feature needs right out of 10.
pub fn logic_bar(f: Feature) -> u32 {
    match f {
        Feature::Quick => 6,
        Feature::Vision => 6,
        _ => 8,
    }
}

/// "pass", "slow" (under half the estimate), "weak" (under the logic bar) or "error".
pub fn verdict(f: Feature, t: &BrainTest, est_tok_s: Option<f32>) -> &'static str {
    if t.error.is_some() || t.total == 0 {
        return "error";
    }
    if t.logic < logic_bar(f) {
        return "weak";
    }
    if est_tok_s.is_some_and(|e| e > 0.0 && t.tok_s < e * 0.5) {
        return "slow";
    }
    "pass"
}

/// Plain words for a verdict.
pub fn why(f: Feature, t: &BrainTest, est: Option<f32>) -> String {
    match verdict(f, t, est) {
        "error" => format!("its test failed ({})", t.error.clone().unwrap_or_else(|| "no answer".into())),
        "weak" => format!("it got {} of {} logic questions right (needs {})", t.logic, t.total, logic_bar(f)),
        "slow" => format!("it ran at {:.0} tok/s, under half the ~{:.0} expected", t.tok_s, est.unwrap_or(0.0)),
        _ => format!("{:.0} tok/s and {}/{} logic", t.tok_s, t.logic, t.total),
    }
}

/// A chat with a local model: the text and the generation speed (tok/s, 0 when unknown).
pub(crate) trait Brain {
    async fn chat(&self, model: &str, user: &str, max_tokens: u32) -> Result<(String, f32), String>;
}

/// Runs the speed prompt and the 10 questions (a warm-up first so loading time doesn't count).
pub(crate) async fn test_brain<B: Brain>(b: &B, model: &str, now: i64) -> BrainTest {
    let mut t = BrainTest { model: model.into(), at: now, ..Default::default() };
    if let Err(e) = b.chat(model, "Say hi.", 8).await {
        t.error = Some(e);
        return t;
    }
    match b.chat(model, SPEED_PROMPT, SPEED_TOKENS).await {
        Ok((_, tps)) => t.tok_s = (tps * 10.0).round() / 10.0,
        Err(e) => {
            t.error = Some(e);
            return t;
        }
    }
    for (i, q) in QUIZ.iter().enumerate() {
        t.total += 1;
        match b.chat(model, q, ANSWER_TOKENS).await {
            Ok((o, _)) if grade(i, &o) => t.logic += 1,
            Ok((o, _)) => t.misses.push(format!("Q{}: {}", i + 1, o.trim().chars().take(50).collect::<String>())),
            Err(e) => t.misses.push(format!("Q{}: {e}", i + 1)),
        }
    }
    t
}
