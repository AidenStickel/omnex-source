//! The real quick task tests, each capped at 30 s:
//! - Thinking: the portable brain's voice-command test (brain/tester.rs: tool calls graded by code, the
//!   brain in front of each question), then voice-command parses (pick the right action) until 30 s.
//! - Hearing, Live words: 20 command clips spoken by the natural voice, written back by the model.
//! - Wake word: 3 "Hey Omnex" clips and 2 that must not wake it.
//! - Speaking, Fast voice: 10 lines through the local gate (real WAV, sensible length, not silent).
//! - Eyes: 3 one-color pictures ("what color is this?").
//!
//! Hearing models that run in sherpa-onnx are tested once voice control's recognizer can run them.

use std::time::{Duration, Instant};

use base64::Engine;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::Slot;
use super::catalog::{Model, Source};
use super::switch::{TestResult, Tester};
use crate::storage::Db;

pub const LIMIT: Duration = Duration::from_secs(30);

/// Spoken command → the action it should become.
pub const COMMANDS: [(&str, &str); 20] = [
    ("open settings", "open_page"),
    ("go to my notes", "open_page"),
    ("switch to dark mode", "set_theme"),
    ("turn on light mode", "set_theme"),
    ("what time is it", "tell_time"),
    ("what's the date today", "tell_date"),
    ("set a timer for five minutes", "timer"),
    ("remind me in ten minutes to stretch", "reminder"),
    ("cancel my timers", "timers_cancel"),
    ("open notepad", "open_app"),
    ("open youtube dot com", "open_website"),
    ("search the web for rust tutorials", "web_search"),
    ("turn the volume up", "volume"),
    ("pause the music", "media"),
    ("take a screenshot", "screenshot"),
    ("lock the computer", "power"),
    ("make a new note saying buy milk", "new_note"),
    ("ask claude to summarize my day", "send_message"),
    ("go offline", "set_offline"),
    ("what is twelve times eight", "calc"),
];

pub const SAY_LINES: [&str; 10] = [
    "Done.",
    "Opening your notes now.",
    "The timer is set for five minutes.",
    "It's half past three in the afternoon.",
    "I couldn't find that file, sorry.",
    "Your build passed with no warnings.",
    "Switching to the fast preset.",
    "Good morning! You have two reminders today.",
    "The download finished and the test passed.",
    "Should I send that message?",
];

const COLORS: [(&str, [u8; 3]); 3] = [("red", [220, 20, 20]), ("blue", [20, 40, 220]), ("green", [20, 180, 40])];

/// Lowercase words without punctuation, numbers as digits stay as they are.
pub fn words(s: &str) -> Vec<String> {
    s.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '\'').filter(|w| !w.is_empty()).map(|w| w.trim_matches('\'').to_string()).collect()
}

/// Word error rate between what was said and what the model wrote (0 = perfect).
pub fn wer(expected: &str, got: &str) -> f32 {
    let (a, b) = (words(expected), words(got));
    if a.is_empty() {
        return if b.is_empty() { 0.0 } else { 1.0 };
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, wa) in a.iter().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, wb) in b.iter().enumerate() {
            cur[j + 1] = (prev[j] + usize::from(wa != wb)).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()] as f32 / a.len() as f32
}

/// The local gate for a spoken line: a real WAV, a sensible length for the words, not silence.
pub fn wav_check(wav: &[u8], text: &str) -> Result<f32, String> {
    if wav.len() < 44 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err("not a WAV file".into());
    }
    let rate = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]).max(1) as f32;
    let channels = u16::from_le_bytes([wav[22], wav[23]]).max(1) as f32;
    let data_at = wav.windows(4).position(|w| w == b"data").map(|p| p + 8).unwrap_or(44).min(wav.len());
    let samples: Vec<i16> = wav[data_at..].as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c)).collect();
    let secs = samples.len() as f32 / rate / channels;
    let n = words(text).len().max(1) as f32;
    if secs < n / 5.0 || secs > n / 0.8 + 1.5 {
        return Err(format!("{secs:.1} s of audio for {n} words"));
    }
    let rms = (samples.iter().map(|s| (*s as f32 / 32768.0).powi(2)).sum::<f32>() / samples.len().max(1) as f32).sqrt();
    if rms < 0.005 {
        return Err("silent".into());
    }
    Ok(secs)
}

/// A one-color PNG for the Eyes test.
pub fn color_png(rgb: [u8; 3]) -> Vec<u8> {
    let img = image::RgbImage::from_pixel(64, 64, image::Rgb(rgb));
    let mut out = std::io::Cursor::new(Vec::new());
    let _ = img.write_to(&mut out, image::ImageFormat::Png);
    out.into_inner()
}

/// The answer names the expected action (thinking blocks dropped).
pub fn picked(answer: &str, expected: &str) -> bool {
    let a = answer.rsplit("</think>").next().unwrap_or(answer).to_lowercase();
    a.split(|c: char| !(c.is_alphanumeric() || c == '_')).any(|w| w == expected)
}

fn data_url_bytes(url: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::STANDARD.decode(url.split_once(',')?.1).ok()
}

pub struct RealTester {
    pub app: AppHandle,
    /// The slot's settings (Ollama gets context, card layers and threads from them).
    pub settings: super::settings::ModelSettings,
}

impl RealTester {
    async fn chat(&self, m: &Model, content: Value, max_tokens: u32) -> Result<String, String> {
        let provider = if m.source == Source::Ollama { "ollama" } else { "lmstudio" };
        let ep = crate::local_center::base(&self.app.state::<Db>(), provider).map_err(|e| e.to_string())?;
        let (url, body) = if provider == "ollama" {
            // Ollama's own API takes the settings; pictures go as base64 in "images".
            let (text, images): (String, Vec<String>) = match &content {
                Value::Array(parts) => (
                    parts.iter().filter_map(|p| p["text"].as_str()).collect(),
                    parts.iter().filter_map(|p| p["image_url"]["url"].as_str().and_then(|u| u.split_once(',')).map(|x| x.1.to_string())).collect(),
                ),
                v => (v.as_str().unwrap_or("").to_string(), vec![]),
            };
            let mut options = super::settings::ollama_options(&self.settings);
            options["temperature"] = json!(0);
            options["num_predict"] = json!(max_tokens);
            (format!("{ep}/api/chat"), json!({ "model": m.reference, "messages": [{ "role": "user", "content": text, "images": images }], "stream": false, "think": false, "options": options }))
        } else {
            (format!("{ep}/v1/chat/completions"), json!({ "model": m.reference, "messages": [{ "role": "user", "content": content }], "max_tokens": max_tokens, "temperature": 0, "stream": false }))
        };
        let r = crate::providers::http().post(url).json(&body).timeout(LIMIT).send().await.map_err(|_| format!("{} didn't answer", if provider == "ollama" { "Ollama" } else { "LM Studio" }))?;
        if !r.status().is_success() {
            return Err(format!("the server answered {}", r.status()));
        }
        let v: Value = r.json().await.map_err(|e| e.to_string())?;
        let text = v["choices"][0]["message"]["content"].as_str().or_else(|| v["message"]["content"].as_str());
        Ok(text.unwrap_or("").to_string())
    }

    /// The portable brain's voice-command questions (reused from brain/tester.rs) with the brain pack in front.
    async fn brain_voice(&self, m: &Model, r: &mut TestResult) -> Result<(), String> {
        let provider = if m.source == Source::Ollama { "ollama" } else { "lmstudio" };
        let (wire, questions) = {
            let db = self.app.state::<Db>();
            let wire = crate::evals::wire_for(&db, provider, &m.reference).map_err(|e| e.to_string())?;
            let window = crate::providers::def(provider).map(|d| crate::gateway::cached_context(&self.app, d, &m.reference)).unwrap_or(0);
            let tune = crate::brain::switch::Tune::default();
            let pack = crate::brain::pack_for(&db, window, false, None, "", &tune).map_err(|e| e.to_string())?;
            let qs = crate::brain::tester::voice_questions(&crate::brain::learned_phrases(&db));
            (wire, crate::brain::tester::with_pack(qs, &tune.wrap(&pack.text)))
        };
        let sandbox = crate::evals::Sandbox::none();
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let client = crate::providers::http().clone();
        let ctx = crate::evals::RunCtx { client: &client, sandbox: &sandbox, timeout: Duration::from_secs(15), repeats: 1, cancel: &cancel };
        let target = crate::evals::Target { provider_id: provider.into(), model: m.reference.clone(), settings: Default::default() };
        let rows = crate::evals::run_target(&ctx, &wire, &crate::storage::new_id(), &target, &questions, &mut |_| {}).await;
        let ran: Vec<_> = rows.iter().filter(|x| !x.skipped).collect();
        if !ran.is_empty() && ran.iter().all(|x| x.note.starts_with("No answer")) {
            return Err(ran[0].note.clone());
        }
        r.total += ran.len() as u32;
        r.passed += ran.iter().filter(|x| x.pass).count() as u32;
        r.ms = (ran.iter().map(|x| x.ms).sum::<u64>() / ran.len().max(1) as u64) as u32;
        r.notes.push(format!("Brain voice test: {}/{} right.", ran.iter().filter(|x| x.pass).count(), ran.len()));
        Ok(())
    }

    async fn speak(&self, m: &Model, text: &str) -> Result<Vec<u8>, String> {
        let url = if m.runtime == "kokoro" {
            let sid = m.voice.as_deref().and_then(|v| crate::voice_tts::KOKORO_V1_VOICES.iter().position(|x| *x == v)).unwrap_or(3) as u32;
            crate::voice_tts::voice_tts_local(self.app.clone(), text.into(), sid, 1.0, None).await
        } else {
            crate::voice::voice_speak_server(m.endpoint.clone().unwrap_or_default(), m.voice.clone().unwrap_or_default(), text.into(), 1.0, None, None).await
        };
        url.map_err(|e| e.to_string()).and_then(|u| data_url_bytes(&u).ok_or("no audio".into()))
    }

    /// A clip of `text` in the natural voice (fast, on this PC) for the hearing tests; the computer's own voice without it.
    async fn clip(&self, text: &str) -> Result<Vec<u8>, String> {
        let kokoro = Model { runtime: "kokoro".into(), voice: Some("af_heart".into()), ..Default::default() };
        match self.speak(&kokoro, text).await {
            Ok(b) => Ok(b),
            // No Kokoro yet: this computer's own voice makes the clips instead (owner, 2026-12-25).
            Err(e) => super::sysvoice::clip(text).await.map_err(|e2| format!("{e} The built-in voice didn't work either: {e2}.")),
        }
    }

    async fn hear(&self, m: &Model, wav: Vec<u8>) -> Result<String, String> {
        if m.runtime == "sherpa-onnx" && m.reference.contains("parakeet") {
            // Voice control 3's recognizer: the Parakeet server it runs on this PC (started on demand).
            if !crate::installs::port_open(crate::voice3::hearing::PARAKEET_PORT).await {
                crate::voice3::hearing::ensure(&self.app).await;
            }
            let (rate, samples) = crate::voice3::hearing::wav_to_f32(&wav)?;
            return crate::voice3::hearing::parakeet(crate::voice3::hearing::PARAKEET_PORT, rate, &samples).await.map(|r| r.0);
        }
        if m.runtime != "whisper.cpp" {
            return Err("untested".into());
        }
        crate::speech::transcribe_local(&self.app.state::<Db>(), wav, 30).await.map_err(|e| e.to_string())
    }
}

impl RealTester {
    /// Voice extras: the hearing benchmark. Each case is a past command with the owner's own recording, or
    /// this PC's built-in voice saying it when there is none; right when the model writes it back closely.
    pub async fn bench_hearing(&self, m: &Model, cases: &[(String, Option<Vec<u8>>)]) -> TestResult {
        let parakeet = m.runtime == "sherpa-onnx" && m.reference.contains("parakeet");
        if m.runtime != "whisper.cpp" && !parakeet {
            return TestResult::untested("This model runs in voice control's new recognizer; it can't be benchmarked here yet.", &m.id);
        }
        let mut r = TestResult { model: m.id.clone(), ..Default::default() };
        let start = Instant::now();
        for (text, wav) in cases {
            let clip = match wav {
                Some(w) => w.clone(),
                None => match super::sysvoice::clip(text).await {
                    Ok(c) => c,
                    Err(e) => {
                        r.error = Some(format!("couldn't make test clips: {e}"));
                        break;
                    }
                },
            };
            timed(&mut r, async { self.hear(m, clip).await.map(|got| wer(text, &got) <= 0.2) }).await;
            if r.error.is_some() || start.elapsed() > 2 * LIMIT {
                break;
            }
        }
        r
    }
}

async fn timed<F: std::future::Future<Output = Result<bool, String>>>(r: &mut TestResult, f: F) {
    let t = Instant::now();
    match f.await {
        Ok(ok) => {
            r.total += 1;
            r.passed += u32::from(ok);
            r.ms = ((r.ms as u64 * (r.total as u64 - 1) + t.elapsed().as_millis() as u64) / r.total as u64) as u32;
        }
        Err(e) if r.total == 0 => r.error = Some(e),
        Err(e) => {
            r.total += 1;
            r.notes.push(e);
        }
    }
}

impl Tester for RealTester {
    async fn test(&self, slot: Slot, m: &Model) -> TestResult {
        let mut r = TestResult { model: m.id.clone(), ..Default::default() };
        let start = Instant::now();
        let over = |r: &mut TestResult| {
            let late = start.elapsed() > LIMIT;
            if late {
                r.notes.push("Stopped at 30 s.".into());
            }
            late
        };
        match slot {
            Slot::Thinking => {
                if let Err(e) = self.brain_voice(m, &mut r).await {
                    r.notes.push(format!("The brain's voice test didn't run: {e}"));
                }
                let ids: Vec<&str> = COMMANDS.iter().map(|c| c.1).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
                for (said, want) in COMMANDS {
                    let q = format!("/no_think Pick the one action for this voice command. Reply with only the action id.\nActions: {}\nCommand: \"{said}\"", ids.join(", "));
                    timed(&mut r, async { self.chat(m, json!(q), 300).await.map(|a| picked(&a, want)) }).await;
                    if r.error.is_some() || over(&mut r) {
                        break;
                    }
                }
            }
            Slot::Eyes => {
                for (name, rgb) in COLORS {
                    let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(color_png(rgb)));
                    let content = json!([{ "type": "text", "text": "/no_think What single color fills this picture? Answer with one word." }, { "type": "image_url", "image_url": { "url": url } }]);
                    timed(&mut r, async { self.chat(m, content, 200).await.map(|a| a.to_lowercase().contains(name)) }).await;
                    if r.error.is_some() || over(&mut r) {
                        break;
                    }
                }
            }
            Slot::Speaking | Slot::FastVoice => {
                for line in SAY_LINES {
                    timed(&mut r, async { self.speak(m, line).await.and_then(|w| wav_check(&w, line).map(|_| true)) }).await;
                    if r.error.is_some() || over(&mut r) {
                        break;
                    }
                }
            }
            Slot::Hearing | Slot::LiveWords | Slot::Wake => {
                let parakeet = m.runtime == "sherpa-onnx" && m.reference.contains("parakeet") && slot != Slot::Wake;
                if m.runtime != "whisper.cpp" && !parakeet {
                    return TestResult::untested("This model runs in voice control's new recognizer; it is tested there once that is installed.", &m.id);
                }
                let cases: Vec<(String, bool)> = if slot == Slot::Wake {
                    ["hey omnex", "hey omnex open settings", "hey omnex", "hey alexa", "the weather today"].iter().enumerate().map(|(i, s)| (s.to_string(), i < 3)).collect()
                } else {
                    COMMANDS.iter().map(|c| (c.0.to_string(), true)).collect()
                };
                for (text, wake) in cases {
                    let clip = match self.clip(&text).await {
                        Ok(c) => c,
                        Err(e) => {
                            r.error = Some(format!("couldn't make test clips: {e}"));
                            break;
                        }
                    };
                    timed(&mut r, async {
                        let got = self.hear(m, clip).await?;
                        Ok(if slot == Slot::Wake { got.to_lowercase().contains("omnex") == wake } else { wer(&text, &got) <= 0.2 })
                    })
                    .await;
                    if r.error.is_some() || over(&mut r) {
                        break;
                    }
                }
                r.notes.push(if parakeet { "Tested through voice control's Parakeet recognizer.".into() } else { "Tested through the running whisper speech server.".into() });
            }
        }
        r
    }
}
