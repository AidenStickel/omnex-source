//! Phone voice 9.5: faster spoken replies. `POST /v1/voice/stream` on the live link answers with
//! server-sent events instead of one JSON body, so the phone starts speaking while the rest arrives:
//!
//! 1. `turn`: what was heard and done (the same fields as `/v1/voice`, without audio), sent as soon
//!    as the window has answered, so the phone shows the reply and runs its phone steps at once.
//! 2. `audio`: pieces of the spoken reply (`{mime, b64}`), in order, as the voice makes them.
//!    Very short replies ("Opened Notes.") use the Kokoro fast voice, which answers in one quick piece.
//!    Longer replies stream from the owner's main voice (the gated Orpheus clone API on :8095 streams;
//!    other servers send one piece). When the main voice sends nothing within `FIRST_AUDIO`, or fails,
//!    the fast voice speaks instead, so the phone is never left silent.
//! 3. `end`: which voice spoke and the timings (`firstAudioMs` is how long the voice took to start).
//!
//! `POST /v1/voice/hear` only transcribes (whisper on this computer) and runs nothing: the phone uses
//! it to check a phone command ("call Mom", "set an alarm") with accurate text before doing it itself.
//! Same checks as `/v1/voice` (phone_voice.rs): size caps, confirm round trips, never a cloud voice.

use std::convert::Infallible;
use std::time::{Duration, Instant};

use axum::Json;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use base64::Engine;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};
use tokio::sync::mpsc;

use crate::error::{AppError, AppResult};
use crate::phone_voice::{Backend, Real, Refused, Understood, VoiceIn, VoiceOut, decode_audio, speakable, understand};
use crate::storage::Db;

/// How long the main voice may take to send its first sound before the fast voice speaks instead.
pub const FIRST_AUDIO: Duration = Duration::from_millis(2500);
/// Replies this short (words and characters) are spoken by the fast voice: it starts sooner.
pub const SHORT_WORDS: usize = 8;
pub const SHORT_CHARS: usize = 60;
/// Most audio one reply may stream (a 400-character reply is well under this).
pub const MAX_STREAM: usize = 24 * 1024 * 1024;
/// The main voice's raw stream: 24 kHz, 16-bit, mono.
pub const PCM_MIME: &str = "audio/L16;rate=24000;channels=1";

/// Which voice speaks a reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pick {
    Silent,
    Fast,
    Main,
}

/// Short replies (and "fast") get the fast voice; "none" and empty replies stay silent.
pub fn pick_voice(text: &str, want: &str) -> Pick {
    let t = text.trim();
    if want == "none" || t.is_empty() {
        return Pick::Silent;
    }
    if want == "fast" || (t.split_whitespace().count() <= SHORT_WORDS && t.chars().count() <= SHORT_CHARS) {
        return Pick::Fast;
    }
    Pick::Main
}

/// Whether a speech server streams (the gated clone API on port 8095, like library.ts `serverChain`).
pub fn streams(url: &str) -> bool {
    url.trim().trim_end_matches('/').ends_with(":8095")
}

/// One server-sent event for the phone.
#[derive(Debug, Clone, PartialEq)]
pub enum Piece {
    Turn(Value),
    Audio { mime: String, b64: String },
    End(Value),
}

impl Piece {
    pub fn name(&self) -> &'static str {
        match self {
            Piece::Turn(_) => "turn",
            Piece::Audio { .. } => "audio",
            Piece::End(_) => "end",
        }
    }

    pub fn data(&self) -> Value {
        match self {
            Piece::Turn(v) | Piece::End(v) => v.clone(),
            Piece::Audio { mime, b64 } => json!({ "mime": mime, "b64": b64 }),
        }
    }

    fn event(&self) -> Event {
        Event::default().event(self.name()).json_data(self.data()).unwrap_or_else(|_| Event::default().event(self.name()).data("{}"))
    }
}

/// Streamed speech: the main voice's audio as (mime, pieces). The fast voice comes from `Backend`.
pub trait Streamer: Backend {
    fn main_stream(&self, text: &str) -> impl Future<Output = AppResult<(String, mpsc::Receiver<AppResult<Vec<u8>>>)>> + Send;
    /// Whether the main voice already has these words ready (the :8095 instant reply cache).
    fn has_cached(&self, text: &str) -> impl Future<Output = bool> + Send;
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// The fast voice in one piece. Returns whether it spoke.
async fn fast_into<S: Streamer>(b: &S, text: &str, tx: &mpsc::Sender<Piece>) -> bool {
    match b.speak_fast(text).await {
        Ok((mime, bytes)) if !bytes.is_empty() => tx.send(Piece::Audio { mime, b64: b64(&bytes) }).await.is_ok(),
        _ => false,
    }
}

/// Speaks [text] into [tx]. Returns which voice spoke and how long its first sound took (ms).
pub async fn speak_into<S: Streamer>(b: &S, text: &str, want: &str, first_audio: Duration, tx: &mpsc::Sender<Piece>) -> (Option<&'static str>, u64) {
    let start = Instant::now();
    let ms = |s: Instant| s.elapsed().as_millis() as u64;
    let mut pick = pick_voice(text, want);
    // A short reply the main voice has ready plays at once in the owner's voice.
    if pick == Pick::Fast && want != "fast" && b.has_cached(text).await {
        pick = Pick::Main;
    }
    match pick {
        Pick::Silent => (None, 0),
        Pick::Fast => {
            if fast_into(b, text, tx).await { (Some("fast"), ms(start)) } else { (None, 0) }
        }
        Pick::Main => {
            // The stream must open and send its first piece within the budget.
            let opened = tokio::time::timeout(first_audio, async {
                let (mime, mut rx) = b.main_stream(text).await?;
                match rx.recv().await {
                    Some(Ok(first)) if !first.is_empty() => Ok((mime, first, rx)),
                    Some(Err(e)) => Err(e),
                    _ => Err(AppError::Invalid("The main voice sent no audio.".into())),
                }
            })
            .await;
            let Ok(Ok((mime, first, mut rx))) = opened else {
                return if fast_into(b, text, tx).await { (Some("fast"), ms(start)) } else { (None, 0) };
            };
            let first_ms = ms(start);
            let mut total = first.len();
            if tx.send(Piece::Audio { mime: mime.clone(), b64: b64(&first) }).await.is_err() {
                return (Some("main"), first_ms);
            }
            // Once it has started, a failure only ends the reply early (the phone plays what came).
            while let Some(Ok(chunk)) = rx.recv().await {
                total += chunk.len();
                if total > MAX_STREAM || tx.send(Piece::Audio { mime: mime.clone(), b64: b64(&chunk) }).await.is_err() {
                    break;
                }
            }
            (Some("main"), first_ms)
        }
    }
}

/// The streamed turn after hearing and doing: `turn`, then `audio` pieces, then `end`.
pub async fn run_stream<S: Streamer>(b: &S, u: Understood, want: &str, first_audio: Duration, tx: mpsc::Sender<Piece>, start: Instant) {
    let mut t = u.timings;
    let say = speakable(&u.turn.reply);
    t.total_ms = start.elapsed().as_millis() as u64;
    let out = VoiceOut {
        heard: u.heard,
        status: u.turn.status,
        reply: u.turn.reply,
        actions: u.turn.actions,
        phone_actions: u.turn.phone_actions,
        confirm_id: u.turn.confirm_id,
        via: u.turn.via,
        audio: None,
        audio_mime: None,
        voice: None,
        timings: t,
    };
    if tx.send(Piece::Turn(serde_json::to_value(&out).unwrap_or_default())).await.is_err() {
        return;
    }
    let sp = Instant::now();
    let (voice, first_ms) = speak_into(b, &say, want, first_audio, &tx).await;
    let speak_ms = if voice.is_some() { sp.elapsed().as_millis() as u64 } else { 0 };
    let _ = tx.send(Piece::End(json!({ "voice": voice, "firstAudioMs": first_ms, "speakMs": speak_ms, "totalMs": start.elapsed().as_millis() as u64 }))).await;
}

/// Only what was said (no window, no voice).
pub async fn hear_only<B: Backend>(b: &B, req: &VoiceIn) -> Result<String, Refused> {
    let a = req.audio.as_deref().ok_or_else(|| Refused(400, "Send a recording.".into()))?;
    let wav = decode_audio(a)?;
    let heard = b.transcribe(wav).await.map_err(|e| Refused(503, e.to_string()))?;
    Ok(heard.trim().to_string())
}

/// The events as an SSE response (keep-alives every 15 s, like the chat stream).
pub fn sse(rx: mpsc::Receiver<Piece>) -> Response {
    let body = futures_util::stream::unfold(rx, |mut rx| async move {
        let p = rx.recv().await?;
        Some((Ok::<_, Infallible>(p.event()), rx))
    });
    Sse::new(body).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))).into_response()
}

fn refused(r: Refused) -> Response {
    (StatusCode::from_u16(r.0).unwrap_or(StatusCode::BAD_REQUEST), Json(json!({ "error": r.1 }))).into_response()
}

// ---------- the real streamed voice ----------

impl Streamer for Real {
    async fn main_stream(&self, text: &str) -> AppResult<(String, mpsc::Receiver<AppResult<Vec<u8>>>)> {
        let (url, voice) = crate::phone_voice::main_voice(&self.app);
        let (tx, rx) = mpsc::channel(32);
        if !streams(&url) {
            let (mime, bytes) = self.speak_main(text).await?;
            let _ = tx.send(Ok(bytes)).await;
            return Ok((mime, rx));
        }
        let base = crate::voice::server_base(&url).map_err(AppError::Invalid)?;
        // Justin's voice on demand: load the model first when it was unloaded for being idle (clone_voice).
        if crate::clone_voice::is_clone_target(&base, &voice) {
            let _use = crate::clone_voice::Use::begin(true);
            crate::clone_voice::get_ready(&base, &voice, text, None, false).await.map_err(AppError::Invalid)?;
        }
        // Raw 24 kHz 16-bit mono: the phone plays it as it arrives (VOICE-API.md, `stream`).
        let mut body = crate::voice_library::stream_body(&voice, text, 1.0);
        body["response_format"] = json!("pcm");
        let r = crate::providers::http()
            .post(format!("{base}/v1/audio/speech"))
            .json(&body)
            .timeout(Duration::from_secs(120))
            .send()
            .await
            .map_err(|_| AppError::Invalid(format!("The speech server at {base} didn't answer.")))?;
        if !r.status().is_success() {
            return Err(AppError::Invalid(format!("The speech server answered {}.", r.status())));
        }
        let ct = r.headers().get("content-type").and_then(|h| h.to_str().ok()).unwrap_or("").to_string();
        let mime = if ct.contains("wav") { "audio/wav".to_string() } else { PCM_MIME.to_string() };
        tauri::async_runtime::spawn(async move {
            let mut r = r;
            loop {
                let next = match r.chunk().await {
                    Ok(Some(c)) => Ok(c.to_vec()),
                    Ok(None) => break,
                    Err(e) => Err(AppError::Invalid(format!("The speech server's audio stopped: {e}"))),
                };
                let stop = next.is_err();
                if tx.send(next).await.is_err() || stop {
                    break;
                }
            }
        });
        Ok((mime, rx))
    }

    async fn has_cached(&self, text: &str) -> bool {
        let (url, voice) = crate::phone_voice::main_voice(&self.app);
        let Ok(base) = crate::voice::server_base(&url) else { return false };
        if !streams(&url) {
            return false;
        }
        let r = crate::providers::http().get(format!("{base}/v1/cache/lookup")).query(&[("text", text), ("tone", "auto"), ("voice", voice.as_str())]).timeout(Duration::from_millis(400)).send().await;
        match r {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok().is_some_and(|v| v["hit"] == true),
            _ => false,
        }
    }
}

/// `POST /v1/voice/stream` (link.rs).
pub async fn handle(app: &AppHandle, body: Value) -> Response {
    let Ok(req) = serde_json::from_value::<VoiceIn>(body) else {
        return refused(Refused(400, "That voice request wasn't understood.".into()));
    };
    let start = Instant::now();
    let real = Real { app: app.clone() };
    let u = match understand(&real, &req).await {
        Ok(u) => u,
        Err(r) => return refused(r),
    };
    let _ = app.state::<Db>().audit("phone.voice", &format!("{} streamed", u.turn.status));
    let want = req.voice.unwrap_or_else(|| "main".into());
    let (tx, rx) = mpsc::channel(64);
    tauri::async_runtime::spawn(async move { run_stream(&real, u, &want, FIRST_AUDIO, tx, start).await });
    sse(rx)
}

/// `POST /v1/voice/hear` (link.rs).
pub async fn handle_hear(app: &AppHandle, body: Value) -> Response {
    let Ok(req) = serde_json::from_value::<VoiceIn>(body) else {
        return refused(Refused(400, "That voice request wasn't understood.".into()));
    };
    match hear_only(&Real { app: app.clone() }, &req).await {
        Ok(heard) => Json(json!({ "heard": heard })).into_response(),
        Err(r) => refused(r),
    }
}

#[cfg(test)]
mod tests;
