//! "Hey Omnex" from the phone (phone voice update): `POST /v1/voice` on the live link.
//!
//! The phone hears its wake phrase on the phone itself, records one short command and sends it here.
//! This computer then does what desktop voice control does:
//! 1. Hearing: the whisper.cpp server on this computer (speech.rs, the same path as N207 senses).
//! 2. Understanding and doing: the window's voice pipeline (src/lib/voice/phone.ts): the built-in
//!    commands first (zero tokens), then the local AI, with the same refusals and confirm rules.
//!    Risky steps are not run: the phone gets `status: "confirm"` and a `confirmId`, and only a
//!    second request with that id and `yes: true` runs them. PC actions keep pc.rs's own checks.
//! 3. Speaking: the owner's main voice (the local speech server, `clone:omnex-justin` by default)
//!    when it answers within `MAIN_BUDGET`, else the Kokoro fast twin (bm_george). Never a cloud voice.
//!
//! Some steps make more sense on the phone (timers): those come back in `phoneActions` for the phone
//! to run. Nothing here is saved; the audit log notes only that a phone voice command ran.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

/// 8 seconds of 16 kHz mono 16-bit audio plus the WAV header (the phone stops at about 6 s).
pub const MAX_AUDIO: usize = 8 * 16_000 * 2 + 44;
/// Base64 of `MAX_AUDIO`, plus room for the rest of the request.
pub const MAX_BODY: usize = MAX_AUDIO * 4 / 3 + 16 * 1024;
pub const MAX_TEXT: usize = 500;
/// How long the main voice may take before the fast twin speaks instead.
pub const MAIN_BUDGET: Duration = Duration::from_secs(8);
/// How long the window may take to understand and run a command.
pub const WINDOW_BUDGET: Duration = Duration::from_secs(30);
/// Kokoro v1.0 speaker id of bm_george (voice_tts::KOKORO_V1_VOICES).
pub const FAST_SID: u32 = 26;
pub const EVENT: &str = "omnex://phone-voice";

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VoiceIn {
    /// Base64 WAV, 16 kHz mono.
    pub audio: Option<String>,
    /// Typed instead of spoken (or the phone's own speech-to-text).
    pub text: Option<String>,
    /// Answer to a confirm question.
    pub confirm_id: Option<String>,
    pub yes: Option<bool>,
    /// "main" (default), "fast" or "none".
    pub voice: Option<String>,
}

/// What the window's voice pipeline did (src/lib/voice/phone.ts → `phone_voice_answer`).
#[derive(Debug, Deserialize, Serialize, Default, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    /// "done", "confirm", "ask", "nothing" or "error".
    pub status: String,
    #[serde(default)]
    pub reply: String,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub phone_actions: Vec<Value>,
    #[serde(default)]
    pub confirm_id: Option<String>,
    #[serde(default)]
    pub via: String,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceOut {
    pub heard: String,
    pub status: String,
    pub reply: String,
    pub actions: Vec<String>,
    pub phone_actions: Vec<Value>,
    pub confirm_id: Option<String>,
    pub via: String,
    /// Base64 audio of the spoken reply, when a voice spoke it.
    pub audio: Option<String>,
    pub audio_mime: Option<String>,
    /// "main" or "fast": which voice spoke.
    pub voice: Option<String>,
    pub timings: Timings,
}

#[derive(Debug, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Timings {
    pub hear_ms: u64,
    pub think_ms: u64,
    pub speak_ms: u64,
    pub total_ms: u64,
}

/// Audio as (mime, bytes).
pub type Audio = (String, Vec<u8>);

/// The parts that touch whisper, the window and the voices (faked in tests).
pub trait Backend {
    fn transcribe(&self, wav: Vec<u8>) -> impl Future<Output = AppResult<String>> + Send;
    fn run(&self, text: &str, confirm: Option<(&str, bool)>) -> impl Future<Output = AppResult<Turn>> + Send;
    fn speak_main(&self, text: &str) -> impl Future<Output = AppResult<Audio>> + Send;
    fn speak_fast(&self, text: &str) -> impl Future<Output = AppResult<Audio>> + Send;
}

/// A request error with its HTTP status.
#[derive(Debug, PartialEq)]
pub struct Refused(pub u16, pub String);

fn refuse(code: u16, msg: impl Into<String>) -> Refused {
    Refused(code, msg.into())
}

/// Checks and decodes the phone's WAV.
pub fn decode_audio(b64: &str) -> Result<Vec<u8>, Refused> {
    if b64.len() > MAX_AUDIO * 4 / 3 + 8 {
        return Err(refuse(413, "That recording is too long. Commands can be up to about 6 seconds."));
    }
    let wav = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| refuse(400, "The recording was damaged."))?;
    if wav.len() < 44 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err(refuse(400, "The recording is empty or not a WAV file."));
    }
    if wav.len() > MAX_AUDIO {
        return Err(refuse(413, "That recording is too long. Commands can be up to about 6 seconds."));
    }
    Ok(wav)
}

/// Text that reads well and stays short on a phone speaker.
pub fn speakable(reply: &str) -> String {
    let t = crate::senses::spoken_text(reply);
    if t.chars().count() <= 400 {
        return t;
    }
    let cut: String = t.chars().take(400).collect();
    match cut.rfind(['.', '!', '?']) {
        Some(i) if i > 80 => cut[..=i].to_string(),
        _ => format!("{}…", cut.trim_end()),
    }
}

/// The main voice within its budget, else the fast twin. Returns the audio and which voice spoke.
pub async fn speak_with<B: Backend>(b: &B, text: &str, want: &str, budget: Duration) -> Option<(Audio, &'static str)> {
    if want == "none" || text.trim().is_empty() {
        return None;
    }
    if want != "fast"
        && let Ok(Ok(a)) = tokio::time::timeout(budget, b.speak_main(text)).await
    {
        return Some((a, "main"));
    }
    b.speak_fast(text).await.ok().map(|a| (a, "fast"))
}

/// What was heard and what the window did, with the hearing and thinking times (also used by the
/// streamed route, phone_voice_stream.rs).
pub struct Understood {
    pub heard: String,
    pub turn: Turn,
    pub timings: Timings,
}

/// Hear (or take the typed text or the confirm answer), then understand and do.
pub async fn understand<B: Backend>(b: &B, req: &VoiceIn) -> Result<Understood, Refused> {
    let mut t = Timings::default();
    let confirm = match (&req.confirm_id, req.yes) {
        (Some(id), Some(yes)) if !id.trim().is_empty() && id.len() <= 64 => Some((id.trim().to_string(), yes)),
        (Some(_), _) => return Err(refuse(400, "A confirm answer needs its id and yes or no.")),
        _ => None,
    };
    let heard = if confirm.is_some() {
        String::new()
    } else if let Some(text) = req.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if text.chars().count() > MAX_TEXT {
            return Err(refuse(413, "That command is too long."));
        }
        text.to_string()
    } else if let Some(a) = req.audio.as_deref() {
        let wav = decode_audio(a)?;
        let h = Instant::now();
        let heard = b.transcribe(wav).await.map_err(|e| refuse(503, e.to_string()))?;
        t.hear_ms = h.elapsed().as_millis() as u64;
        heard.trim().to_string()
    } else {
        return Err(refuse(400, "Send a recording or text."));
    };
    let th = Instant::now();
    let turn = if confirm.is_none() && crate::senses::spoken_text(&heard).is_empty() {
        Turn { status: "nothing".into(), reply: "I didn't catch that.".into(), ..Default::default() }
    } else {
        match b.run(&heard, confirm.as_ref().map(|(id, yes)| (id.as_str(), *yes))).await {
            Ok(turn) => turn,
            Err(e) => Turn { status: "error".into(), reply: e.to_string(), ..Default::default() },
        }
    };
    t.think_ms = th.elapsed().as_millis() as u64;
    Ok(Understood { heard, turn, timings: t })
}

/// One phone voice turn: hear, understand and do, speak.
pub async fn process<B: Backend>(b: &B, req: VoiceIn, budget: Duration) -> Result<VoiceOut, Refused> {
    let start = Instant::now();
    let Understood { heard, turn, timings: mut t } = understand(b, &req).await?;
    let sp = Instant::now();
    let say = speakable(&turn.reply);
    let spoken = speak_with(b, &say, req.voice.as_deref().unwrap_or("main"), budget).await;
    t.speak_ms = if spoken.is_some() { sp.elapsed().as_millis() as u64 } else { 0 };
    t.total_ms = start.elapsed().as_millis() as u64;
    let (audio, audio_mime, voice) = match spoken {
        Some(((mime, bytes), v)) => (Some(base64::engine::general_purpose::STANDARD.encode(bytes)), Some(mime), Some(v.to_string())),
        None => (None, None, None),
    };
    Ok(VoiceOut {
        heard,
        status: turn.status,
        reply: turn.reply,
        actions: turn.actions,
        phone_actions: turn.phone_actions,
        confirm_id: turn.confirm_id,
        via: turn.via,
        audio,
        audio_mime,
        voice,
        timings: t,
    })
}

// ---------- the real backend ----------

type Waiters = Mutex<HashMap<String, tokio::sync::oneshot::Sender<Turn>>>;
static WAITING: std::sync::LazyLock<Waiters> = std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

/// A data URL ("data:audio/wav;base64,...") → (mime, bytes).
pub fn from_data_url(url: &str) -> AppResult<Audio> {
    let rest = url.strip_prefix("data:").ok_or_else(|| AppError::Invalid("The voice sent no audio.".into()))?;
    let (mime, b64) = rest.split_once(";base64,").ok_or_else(|| AppError::Invalid("The voice sent no audio.".into()))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| AppError::Invalid("The voice's audio was damaged.".into()))?;
    Ok((mime.to_string(), bytes))
}

/// The main voice's speech server and voice (this computer's settings).
pub fn main_voice(app: &AppHandle) -> (String, String) {
    let db = app.state::<Db>();
    let get = |k: &str| db.setting_get(k).ok().flatten().filter(|v| !v.trim().is_empty());
    (get("device.voice.serverUrl").unwrap_or_else(|| "http://127.0.0.1:8095".into()), get("device.voice.serverVoice").unwrap_or_else(|| "clone:omnex-justin".into()))
}

pub struct Real {
    pub app: AppHandle,
}

impl Backend for Real {
    async fn transcribe(&self, wav: Vec<u8>) -> AppResult<String> {
        let db = self.app.state::<Db>();
        crate::speech::transcribe_local(&db, wav, 60).await
    }

    async fn run(&self, text: &str, confirm: Option<(&str, bool)>) -> AppResult<Turn> {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (tx, rx) = tokio::sync::oneshot::channel();
        WAITING.lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), tx);
        let payload = json!({ "id": id, "text": text, "confirmId": confirm.map(|c| c.0), "yes": confirm.map(|c| c.1) });
        let sent = match self.app.get_webview_window("main") {
            Some(w) => w.emit(EVENT, payload),
            None => self.app.emit(EVENT, payload),
        };
        if sent.is_err() {
            WAITING.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
            return Err(AppError::Invalid("The Omnex window on your PC isn't open.".into()));
        }
        let out = tokio::time::timeout(WINDOW_BUDGET, rx).await;
        WAITING.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
        match out {
            Ok(Ok(turn)) => Ok(turn),
            _ => Err(AppError::Invalid("Omnex on your PC didn't answer in time. Is the Omnex window signed in and open (it may be hidden)?".into())),
        }
    }

    async fn speak_main(&self, text: &str) -> AppResult<Audio> {
        let (url, voice) = main_voice(&self.app);
        from_data_url(&crate::voice::voice_speak_server(url, voice, text.to_string(), 1.0, None, None).await?)
    }

    async fn speak_fast(&self, text: &str) -> AppResult<Audio> {
        from_data_url(&crate::voice_tts::voice_tts_local(self.app.clone(), text.to_string(), FAST_SID, 1.0, None).await?)
    }
}

/// The window's answer to a phone voice turn (src/lib/voice/phone.ts).
#[tauri::command]
pub fn phone_voice_answer(id: String, turn: Turn) -> AppResult<()> {
    if let Some(tx) = WAITING.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
        let _ = tx.send(turn);
    }
    Ok(())
}

/// `POST /v1/voice` (link.rs).
pub async fn handle(app: &AppHandle, body: Value) -> Result<Value, Refused> {
    let req: VoiceIn = serde_json::from_value(body).map_err(|_| refuse(400, "That voice request wasn't understood."))?;
    let out = process(&Real { app: app.clone() }, req, MAIN_BUDGET).await?;
    let _ = app.state::<Db>().audit("phone.voice", &format!("{} {}", out.status, out.voice.as_deref().unwrap_or("silent")));
    Ok(serde_json::to_value(out).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// Fake whisper, window and voices. `pending` holds a step waiting for "confirm".
    #[derive(Default)]
    struct Fake {
        heard: String,
        main_delay_ms: u64,
        main_fails: bool,
        runs: AtomicU32,
        transcribed: AtomicU32,
        pending: Mutex<Option<String>>,
        done: Mutex<Vec<String>>,
    }

    impl Backend for Fake {
        async fn transcribe(&self, wav: Vec<u8>) -> AppResult<String> {
            assert!(wav.starts_with(b"RIFF"));
            self.transcribed.fetch_add(1, Ordering::SeqCst);
            Ok(self.heard.clone())
        }
        async fn run(&self, text: &str, confirm: Option<(&str, bool)>) -> AppResult<Turn> {
            self.runs.fetch_add(1, Ordering::SeqCst);
            if let Some((id, yes)) = confirm {
                let p = self.pending.lock().unwrap().take();
                return Ok(match (p, id, yes) {
                    (Some(step), "c1", true) => {
                        self.done.lock().unwrap().push(step.clone());
                        Turn { status: "done".into(), reply: "Locked.".into(), actions: vec![step], ..Default::default() }
                    }
                    (Some(_), "c1", false) => Turn { status: "done".into(), reply: "Cancelled. Nothing was done.".into(), ..Default::default() },
                    _ => Turn { status: "error".into(), reply: "That question has expired.".into(), ..Default::default() },
                });
            }
            Ok(match text.to_lowercase().as_str() {
                "open notes" => {
                    self.done.lock().unwrap().push("Open Notes".into());
                    Turn { status: "done".into(), reply: "Opened Notes.".into(), actions: vec!["Open Notes".into()], via: "built-in".into(), ..Default::default() }
                }
                "lock my pc" => {
                    *self.pending.lock().unwrap() = Some("Lock the computer".into());
                    Turn { status: "confirm".into(), reply: "This will lock the computer. Say confirm or cancel.".into(), confirm_id: Some("c1".into()), actions: vec!["Lock the computer".into()], ..Default::default() }
                }
                "set a timer for 5 minutes" => Turn { status: "done".into(), reply: "Timer set for 5 minutes on your phone.".into(), phone_actions: vec![json!({ "kind": "timer", "seconds": 300 })], ..Default::default() },
                _ => Turn { status: "nothing".into(), reply: "I didn't understand that.".into(), ..Default::default() },
            })
        }
        async fn speak_main(&self, text: &str) -> AppResult<Audio> {
            tokio::time::sleep(Duration::from_millis(self.main_delay_ms)).await;
            if self.main_fails {
                return Err(AppError::Invalid("speech server off".into()));
            }
            Ok(("audio/wav".into(), format!("RIFFmain:{text}").into_bytes()))
        }
        async fn speak_fast(&self, text: &str) -> AppResult<Audio> {
            Ok(("audio/wav".into(), format!("RIFFfast:{text}").into_bytes()))
        }
    }

    fn wav(seconds: f64) -> String {
        let n = (seconds * 16_000.0) as usize * 2;
        let mut b = vec![0u8; 44 + n];
        b[..4].copy_from_slice(b"RIFF");
        b[8..12].copy_from_slice(b"WAVE");
        base64::engine::general_purpose::STANDARD.encode(b)
    }

    fn audio_text(out: &VoiceOut) -> String {
        String::from_utf8(base64::engine::general_purpose::STANDARD.decode(out.audio.as_deref().unwrap()).unwrap()).unwrap()
    }

    const FAST: Duration = Duration::from_millis(200);

    #[tokio::test]
    async fn a_spoken_built_in_command_runs_and_replies_in_the_main_voice() {
        let f = Fake { heard: " Open notes ".into(), ..Default::default() };
        let out = process(&f, VoiceIn { audio: Some(wav(2.0)), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.heard, "Open notes");
        assert_eq!(out.status, "done");
        assert_eq!(out.actions, vec!["Open Notes"]);
        assert_eq!(out.via, "built-in");
        assert_eq!(out.voice.as_deref(), Some("main"));
        assert_eq!(out.audio_mime.as_deref(), Some("audio/wav"));
        assert_eq!(audio_text(&out), "RIFFmain:Opened Notes.");
        assert_eq!(*f.done.lock().unwrap(), vec!["Open Notes"]);
    }

    #[tokio::test]
    async fn a_slow_or_missing_main_voice_falls_back_to_the_fast_twin() {
        let slow = Fake { heard: "open notes".into(), main_delay_ms: 2_000, ..Default::default() };
        let out = process(&slow, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.voice.as_deref(), Some("fast"));
        assert_eq!(audio_text(&out), "RIFFfast:Opened Notes.");
        let off = Fake { heard: "open notes".into(), main_fails: true, ..Default::default() };
        let out = process(&off, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.voice.as_deref(), Some("fast"));
        let quiet = Fake::default();
        let out = process(&quiet, VoiceIn { text: Some("open notes".into()), voice: Some("none".into()), ..Default::default() }, FAST).await.unwrap();
        assert!(out.audio.is_none() && out.voice.is_none(), "voice none: text only");
        assert_eq!(quiet.transcribed.load(Ordering::SeqCst), 0, "typed text skips whisper");
    }

    #[tokio::test]
    async fn risky_steps_wait_for_a_confirm_round_trip() {
        let f = Fake { heard: "lock my pc".into(), ..Default::default() };
        let out = process(&f, VoiceIn { audio: Some(wav(1.5)), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.status, "confirm");
        assert_eq!(out.confirm_id.as_deref(), Some("c1"));
        assert!(f.done.lock().unwrap().is_empty(), "nothing runs before the confirm");
        let out = process(&f, VoiceIn { confirm_id: Some("c1".into()), yes: Some(true), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.status, "done");
        assert_eq!(*f.done.lock().unwrap(), vec!["Lock the computer"]);
        assert_eq!(f.transcribed.load(Ordering::SeqCst), 1, "a confirm answer needs no audio");
        // A second yes (replay) does nothing.
        let out = process(&f, VoiceIn { confirm_id: Some("c1".into()), yes: Some(true), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.status, "error");
        assert_eq!(f.done.lock().unwrap().len(), 1);
        // "cancel" runs nothing.
        let g = Fake { heard: "lock my pc".into(), ..Default::default() };
        process(&g, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }, FAST).await.unwrap();
        let out = process(&g, VoiceIn { confirm_id: Some("c1".into()), yes: Some(false), ..Default::default() }, FAST).await.unwrap();
        assert!(out.reply.contains("Nothing was done"));
        assert!(g.done.lock().unwrap().is_empty());
        assert_eq!(process(&g, VoiceIn { confirm_id: Some("c1".into()), ..Default::default() }, FAST).await.unwrap_err().0, 400);
    }

    #[tokio::test]
    async fn phone_side_steps_come_back_to_the_phone() {
        let f = Fake::default();
        let out = process(&f, VoiceIn { text: Some("set a timer for 5 minutes".into()), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.phone_actions, vec![json!({ "kind": "timer", "seconds": 300 })]);
    }

    #[tokio::test]
    async fn recordings_and_text_are_size_capped() {
        let f = Fake { heard: "open notes".into(), ..Default::default() };
        assert!(process(&f, VoiceIn { audio: Some(wav(7.5)), ..Default::default() }, FAST).await.is_ok());
        assert_eq!(process(&f, VoiceIn { audio: Some(wav(9.0)), ..Default::default() }, FAST).await.unwrap_err().0, 413);
        assert_eq!(process(&f, VoiceIn { audio: Some("!!!".into()), ..Default::default() }, FAST).await.unwrap_err().0, 400);
        let not_wav = base64::engine::general_purpose::STANDARD.encode([1u8; 100]);
        assert_eq!(process(&f, VoiceIn { audio: Some(not_wav), ..Default::default() }, FAST).await.unwrap_err().0, 400);
        assert_eq!(process(&f, VoiceIn { text: Some("x".repeat(MAX_TEXT + 1)), ..Default::default() }, FAST).await.unwrap_err().0, 413);
        assert_eq!(process(&f, VoiceIn::default(), FAST).await.unwrap_err().0, 400);
        const _: () = assert!(MAX_BODY < crate::link::BODY_LIMIT);
    }

    #[tokio::test]
    async fn silence_is_not_sent_to_the_window() {
        let f = Fake { heard: "  ".into(), ..Default::default() };
        let out = process(&f, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }, FAST).await.unwrap();
        assert_eq!(out.status, "nothing");
        assert_eq!(f.runs.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn long_replies_are_cut_at_a_sentence() {
        let long = format!("{} Last part that is cut.", "This is a sentence. ".repeat(30));
        let s = speakable(&long);
        assert!(s.chars().count() <= 400);
        assert!(s.ends_with('.'));
        assert_eq!(speakable("**Done.**"), "Done.");
    }

    #[test]
    fn data_urls_become_audio_bytes() {
        let (mime, b) = from_data_url("data:audio/wav;base64,UklGRg==").unwrap();
        assert_eq!(mime, "audio/wav");
        assert_eq!(b, b"RIFF");
        assert!(from_data_url("nope").is_err());
    }

    #[tokio::test]
    async fn window_answers_reach_the_waiting_request() {
        let (tx, rx) = tokio::sync::oneshot::channel();
        WAITING.lock().unwrap().insert("t1".into(), tx);
        phone_voice_answer("t1".into(), Turn { status: "done".into(), reply: "Ok".into(), ..Default::default() }).unwrap();
        assert_eq!(rx.await.unwrap().reply, "Ok");
        phone_voice_answer("unknown".into(), Turn::default()).unwrap();
    }
}
