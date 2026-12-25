//! Voice Studio engines: request bodies for the local speech servers and the local AI (LM Studio).
//! All of them run on this computer and cost nothing. ElevenLabs (paid) goes through elevenlabs.rs from
//! the page, only when the owner picks it.

use serde_json::{json, Value};

/// The voice lab's quality-gated clone API (Orpheus 3B pretrained on the GPU): clone:… and char:… voices.
pub const ORPHEUS_CLONE_URL: &str = "http://127.0.0.1:8095";
/// The fine-tuned Orpheus voices (tara, leah, jess, leo, dan, mia, zac, zoe).
pub const ORPHEUS_FT_URL: &str = "http://127.0.0.1:8091";
pub const CHATTERBOX_URL: &str = "http://127.0.0.1:8092";
pub const LM_URL: &str = "http://127.0.0.1:1234";
pub const LM_MODEL: &str = "qwen3.5-4b";
pub const FT_VOICES: &[&str] = &["tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe"];

/// Which Orpheus server speaks a voice.
pub fn orpheus_url(voice: &str) -> &'static str {
    if FT_VOICES.contains(&voice) { ORPHEUS_FT_URL } else { ORPHEUS_CLONE_URL }
}

/// Engines that change speed themselves; for the others the studio changes tempo with ffmpeg afterwards.
pub fn engine_does_speed(engine: &str) -> bool {
    engine == "kokoro"
}

/// The OpenAI-style speech request. Orpheus ignores speed; Chatterbox takes expressiveness from energy.
pub fn speech_body(engine: &str, voice: &str, text: &str, energy: f64) -> Value {
    match engine {
        "chatterbox" => json!({ "model": "chatterbox", "input": text, "voice": voice, "response_format": "wav", "exaggeration": ((0.25 + energy.clamp(0.0, 1.0) * 0.6) * 100.0).round() / 100.0, "cfg_weight": 0.5 }),
        _ => json!({ "model": "orpheus", "input": text, "voice": voice, "response_format": "wav" }),
    }
}

/// A chat request for LM Studio: no reasoning (faster, and the owner's setting stays untouched).
pub fn llm_body(model: &str, system: &str, user: &str, max_tokens: u32) -> Value {
    json!({
        "model": model,
        "messages": [{ "role": "system", "content": system }, { "role": "user", "content": user }],
        "temperature": 0.7,
        "max_tokens": max_tokens.clamp(16, 4000),
        "reasoning_effort": "none",
        "stream": false,
    })
}

/// The answer text, with any <think> block removed.
pub fn llm_text(v: &Value) -> Option<String> {
    let t = v.pointer("/choices/0/message/content").and_then(Value::as_str)?;
    let re = regex::Regex::new(r"(?s)<think>.*?</think>").expect("think regex");
    let out = re.replace_all(t, "").trim().to_string();
    (!out.is_empty()).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voices_go_to_the_right_server() {
        assert_eq!(orpheus_url("clone:omnex-justin"), ORPHEUS_CLONE_URL);
        assert_eq!(orpheus_url("char:atlas"), ORPHEUS_CLONE_URL);
        assert_eq!(orpheus_url("tara"), ORPHEUS_FT_URL);
        for u in [ORPHEUS_CLONE_URL, ORPHEUS_FT_URL, CHATTERBOX_URL, LM_URL] {
            assert!(crate::providers::is_loopback(u), "{u} must stay on this computer");
        }
    }

    #[test]
    fn speech_bodies() {
        let o = speech_body("orpheus", "clone:omnex-justin", "Hi <laugh>", 0.5);
        assert_eq!(o["voice"], "clone:omnex-justin");
        assert_eq!(o["response_format"], "wav");
        assert!(o.get("speed").is_none());
        let c = speech_body("chatterbox", "me", "Hi", 1.0);
        assert_eq!(c["exaggeration"], 0.85);
        assert!(engine_does_speed("kokoro") && !engine_does_speed("orpheus") && !engine_does_speed("chatterbox"));
    }

    #[test]
    fn local_ai_requests_turn_reasoning_off() {
        let b = llm_body(LM_MODEL, "sys", "user", 999_999);
        assert_eq!(b["reasoning_effort"], "none");
        assert_eq!(b["model"], "qwen3.5-4b");
        assert_eq!(b["max_tokens"], 4000);
        assert_eq!(b["messages"][1]["content"], "user");
        let ans = json!({"choices": [{"message": {"content": "<think>hmm</think>\n1. Hello"}}]});
        assert_eq!(llm_text(&ans).unwrap(), "1. Hello");
        assert_eq!(llm_text(&json!({})), None);
    }
}
