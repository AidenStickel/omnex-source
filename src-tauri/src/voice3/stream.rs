//! Voice control 3: live words. While the owner speaks, the window sends small pieces of audio (16 kHz float32)
//! to the streaming Nemotron model in sherpa-onnx's online websocket server (port 8084, started by hearing.rs)
//! and shows its partial text. Measured: partials every 110–220 ms, about 0.3 s behind speech; the final text
//! arrives about 90 ms after the end. On this computer only.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Channel;
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

use crate::error::{AppError, AppResult};

#[derive(Serialize, Clone, Debug)]
pub struct Partial {
    pub text: String,
    #[serde(rename = "final")]
    pub is_final: bool,
}

enum Cmd {
    Audio(Vec<u8>),
    End(oneshot::Sender<String>),
    Cancel,
}

static SESSIONS: Mutex<Option<HashMap<u64, mpsc::UnboundedSender<Cmd>>>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);
/// A stream left open (the window went away) ends by itself.
const MAX_STREAM: Duration = Duration::from_secs(30);

fn sessions<R>(f: impl FnOnce(&mut HashMap<u64, mpsc::UnboundedSender<Cmd>>) -> R) -> R {
    let mut g = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(HashMap::new))
}

/// The text so far from the server's messages: each segment's latest text, joined in order.
#[derive(Default)]
pub struct Joiner {
    segs: std::collections::BTreeMap<i64, String>,
}

impl Joiner {
    /// Takes one JSON message; returns (text so far, this was the last message).
    pub fn take(&mut self, json: &str) -> (String, bool) {
        let v: Value = serde_json::from_str(json).unwrap_or_default();
        let seg = v["segment"].as_i64().unwrap_or(0);
        if let Some(t) = v["text"].as_str() {
            let t = t.trim();
            if !t.is_empty() || !self.segs.contains_key(&seg) {
                self.segs.insert(seg, t.to_string());
            }
        }
        (self.text(), v["is_eof"].as_bool().unwrap_or(false))
    }
    pub fn text(&self) -> String {
        self.segs.values().filter(|s| !s.is_empty()).cloned().collect::<Vec<_>>().join(" ")
    }
}

#[tauri::command]
pub async fn hearing_stream_start(app: tauri::AppHandle, on_event: Channel<Partial>) -> AppResult<u64> {
    // The owner picked whisper.cpp for live words in the model slots: no live stream.
    let off = { super::hearing::live_off(&tauri::Manager::state::<crate::storage::Db>(&app)) };
    if off || !crate::installs::port_open(super::hearing::LIVE_PORT).await {
        return Err(AppError::Invalid("Live words aren't running.".into()));
    }
    let (ws, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}", super::hearing::LIVE_PORT)).await.map_err(|e| AppError::Invalid(e.to_string()))?;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, mut rx) = mpsc::unbounded_channel::<Cmd>();
    sessions(|s| s.insert(id, tx));
    tokio::spawn(async move {
        let (mut sink, mut source) = ws.split();
        let mut join = Joiner::default();
        let mut reply: Option<oneshot::Sender<String>> = None;
        let deadline = tokio::time::sleep(MAX_STREAM);
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                cmd = rx.recv(), if reply.is_none() => match cmd {
                    Some(Cmd::Audio(b)) => {
                        if sink.send(Message::Binary(b.into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Cmd::End(r)) => {
                        reply = Some(r);
                        if sink.send(Message::Text("Done".into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Cmd::Cancel) | None => break,
                },
                msg = source.next() => match msg {
                    Some(Ok(Message::Text(t))) => {
                        if t.as_str() == "Done!" {
                            break;
                        }
                        let (text, eof) = join.take(t.as_str());
                        let _ = on_event.send(Partial { text, is_final: eof });
                        if eof {
                            break;
                        }
                    }
                    Some(Ok(_)) => {}
                    _ => break,
                },
                _ = &mut deadline => break,
            }
        }
        if let Some(r) = reply {
            let _ = r.send(join.text());
        }
        let _ = sink.close().await;
        sessions(|s| s.remove(&id));
    });
    Ok(id)
}

/// A piece of audio: base64 of float32 little-endian samples at 16 kHz.
#[tauri::command]
pub async fn hearing_stream_push(id: u64, b64: String) -> AppResult<()> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).map_err(|_| AppError::Invalid("Bad audio.".into()))?;
    if bytes.len() % 4 != 0 || bytes.len() > 64 * 1024 {
        return Err(AppError::Invalid("Bad audio.".into()));
    }
    let tx = sessions(|s| s.get(&id).cloned()).ok_or_else(|| AppError::Invalid("That stream has ended.".into()))?;
    tx.send(Cmd::Audio(bytes)).map_err(|_| AppError::Invalid("That stream has ended.".into()))
}

/// Ends a stream; with `wait`, returns its final text (within 1.5 s).
#[tauri::command]
pub async fn hearing_stream_end(id: u64, wait: bool) -> AppResult<String> {
    let Some(tx) = sessions(|s| s.get(&id).cloned()) else { return Ok(String::new()) };
    if !wait {
        let _ = tx.send(Cmd::Cancel);
        return Ok(String::new());
    }
    let (r, rx) = oneshot::channel();
    if tx.send(Cmd::End(r)).is_err() {
        return Ok(String::new());
    }
    Ok(tokio::time::timeout(Duration::from_millis(1500), rx).await.ok().and_then(Result::ok).unwrap_or_default())
}
