use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use axum::Router;
use axum::routing::post;

use super::*;
use crate::phone_voice::{Audio, Turn};

/// Fake whisper, window and voices. The main voice streams `pieces` after `main_delay_ms`.
#[derive(Default)]
struct Fake {
    heard: String,
    reply: String,
    main_delay_ms: u64,
    main_fails: bool,
    pieces: Vec<&'static str>,
    cached: bool,
    runs: AtomicU32,
    fast_calls: AtomicU32,
}

impl Backend for Fake {
    async fn transcribe(&self, _wav: Vec<u8>) -> AppResult<String> {
        Ok(self.heard.clone())
    }
    async fn run(&self, _text: &str, confirm: Option<(&str, bool)>) -> AppResult<Turn> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        if self.reply.contains("confirm or cancel") && confirm.is_none() {
            return Ok(Turn { status: "confirm".into(), reply: self.reply.clone(), confirm_id: Some("c1".into()), ..Default::default() });
        }
        Ok(Turn { status: "done".into(), reply: self.reply.clone(), via: "built-in".into(), ..Default::default() })
    }
    async fn speak_main(&self, text: &str) -> AppResult<Audio> {
        Ok(("audio/wav".into(), format!("main:{text}").into_bytes()))
    }
    async fn speak_fast(&self, text: &str) -> AppResult<Audio> {
        self.fast_calls.fetch_add(1, Ordering::SeqCst);
        Ok(("audio/wav".into(), format!("fast:{text}").into_bytes()))
    }
}

impl Streamer for Fake {
    async fn main_stream(&self, _text: &str) -> AppResult<(String, mpsc::Receiver<AppResult<Vec<u8>>>)> {
        if self.main_fails {
            return Err(AppError::Invalid("speech server off".into()));
        }
        let (tx, rx) = mpsc::channel(8);
        let pieces: Vec<Vec<u8>> = self.pieces.iter().map(|p| p.as_bytes().to_vec()).collect();
        let delay = self.main_delay_ms;
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(delay)).await;
            for p in pieces {
                if tx.send(Ok(p)).await.is_err() {
                    break;
                }
            }
        });
        Ok((PCM_MIME.into(), rx))
    }
    async fn has_cached(&self, _text: &str) -> bool {
        self.cached
    }
}

const LONG: &str = "Here is a longer answer that the main voice reads, so it streams in several pieces to the phone.";
const BUDGET: Duration = Duration::from_millis(300);

fn wav(seconds: f64) -> String {
    let mut b = vec![0u8; 44 + (seconds * 32_000.0) as usize];
    b[..4].copy_from_slice(b"RIFF");
    b[8..12].copy_from_slice(b"WAVE");
    b64(&b)
}

fn text(p: &Piece) -> String {
    match p {
        Piece::Audio { b64: data, .. } => String::from_utf8(base64::engine::general_purpose::STANDARD.decode(data).unwrap()).unwrap(),
        _ => String::new(),
    }
}

/// Runs one streamed turn and collects every event.
async fn turn(f: &Fake, req: VoiceIn) -> Vec<Piece> {
    let u = understand(f, &req).await.unwrap();
    let (tx, mut rx) = mpsc::channel(64);
    let want = req.voice.clone().unwrap_or_else(|| "main".into());
    run_stream(f, u, &want, BUDGET, tx, Instant::now()).await;
    let mut out = vec![];
    while let Some(p) = rx.recv().await {
        out.push(p);
    }
    out
}

fn names(ps: &[Piece]) -> Vec<&'static str> {
    ps.iter().map(Piece::name).collect()
}

#[test]
fn short_replies_get_the_fast_voice() {
    assert_eq!(pick_voice("Opened Notes.", "main"), Pick::Fast);
    assert_eq!(pick_voice("It's 3:40 PM.", "main"), Pick::Fast);
    assert_eq!(pick_voice(LONG, "main"), Pick::Main);
    assert_eq!(pick_voice(LONG, "fast"), Pick::Fast);
    assert_eq!(pick_voice("Done.", "none"), Pick::Silent);
    assert_eq!(pick_voice("   ", "main"), Pick::Silent);
    assert_eq!(pick_voice(&"word ".repeat(SHORT_WORDS + 1), "main"), Pick::Main);
}

#[test]
fn only_the_gated_api_streams() {
    assert!(streams("http://127.0.0.1:8095"));
    assert!(streams("http://127.0.0.1:8095/"));
    assert!(!streams("http://127.0.0.1:8091"));
    assert!(!streams("http://127.0.0.1:80950"));
}

#[tokio::test]
async fn a_short_reply_is_one_fast_piece_after_the_turn() {
    let f = Fake { heard: "open notes".into(), reply: "Opened Notes.".into(), ..Default::default() };
    let ps = turn(&f, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }).await;
    assert_eq!(names(&ps), vec!["turn", "audio", "end"]);
    assert_eq!(ps[0].data()["heard"], "open notes");
    assert_eq!(ps[0].data()["reply"], "Opened Notes.");
    assert!(ps[0].data()["audio"].is_null(), "the turn carries no audio");
    assert_eq!(text(&ps[1]), "fast:Opened Notes.");
    assert_eq!(ps[2].data()["voice"], "fast");
}

#[tokio::test]
async fn a_short_reply_the_main_voice_has_ready_plays_in_the_main_voice() {
    let f = Fake { reply: "Opened Notes.".into(), cached: true, pieces: vec!["cached"], ..Default::default() };
    let ps = turn(&f, VoiceIn { text: Some("open notes".into()), ..Default::default() }).await;
    assert_eq!(names(&ps), vec!["turn", "audio", "end"]);
    assert_eq!(text(&ps[1]), "cached");
    assert_eq!(ps[2].data()["voice"], "main");
    assert_eq!(f.fast_calls.load(Ordering::SeqCst), 0);
    let fast = Fake { reply: "Opened Notes.".into(), cached: true, pieces: vec!["cached"], ..Default::default() };
    let ps = turn(&fast, VoiceIn { text: Some("open notes".into()), voice: Some("fast".into()), ..Default::default() }).await;
    assert_eq!(ps[2].data()["voice"], "fast", "asking for the fast voice skips the cache");
}

#[tokio::test]
async fn a_long_reply_streams_from_the_main_voice_in_order() {
    let f = Fake { heard: "explain".into(), reply: LONG.into(), pieces: vec!["one", "two", "three"], ..Default::default() };
    let ps = turn(&f, VoiceIn { audio: Some(wav(1.0)), ..Default::default() }).await;
    assert_eq!(names(&ps), vec!["turn", "audio", "audio", "audio", "end"]);
    assert_eq!(ps[1..4].iter().map(text).collect::<Vec<_>>(), vec!["one", "two", "three"]);
    assert_eq!(ps[1].data()["mime"], PCM_MIME);
    let end = ps[4].data();
    assert_eq!(end["voice"], "main");
    assert!(end["firstAudioMs"].as_u64().unwrap() <= end["totalMs"].as_u64().unwrap());
    assert_eq!(f.fast_calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_slow_or_broken_main_voice_falls_back_to_the_fast_voice() {
    let slow = Fake { heard: "explain".into(), reply: LONG.into(), pieces: vec!["late"], main_delay_ms: 1_500, ..Default::default() };
    let ps = turn(&slow, VoiceIn { text: Some("explain".into()), ..Default::default() }).await;
    assert_eq!(names(&ps), vec!["turn", "audio", "end"]);
    assert!(text(&ps[1]).starts_with("fast:"));
    assert_eq!(ps[2].data()["voice"], "fast");
    let off = Fake { reply: LONG.into(), main_fails: true, ..Default::default() };
    let ps = turn(&off, VoiceIn { text: Some("explain".into()), ..Default::default() }).await;
    assert_eq!(ps.last().unwrap().data()["voice"], "fast");
    let empty = Fake { reply: LONG.into(), pieces: vec![], ..Default::default() };
    let ps = turn(&empty, VoiceIn { text: Some("explain".into()), ..Default::default() }).await;
    assert_eq!(ps.last().unwrap().data()["voice"], "fast", "a stream that ends without sound also falls back");
}

#[tokio::test]
async fn voice_none_sends_no_audio_and_confirms_still_wait() {
    let f = Fake { reply: "Opened Notes.".into(), ..Default::default() };
    let ps = turn(&f, VoiceIn { text: Some("open notes".into()), voice: Some("none".into()), ..Default::default() }).await;
    assert_eq!(names(&ps), vec!["turn", "end"]);
    assert!(ps[1].data()["voice"].is_null());
    let risky = Fake { reply: "This will lock the computer. Say confirm or cancel.".into(), ..Default::default() };
    let ps = turn(&risky, VoiceIn { text: Some("lock my pc".into()), ..Default::default() }).await;
    assert_eq!(ps[0].data()["status"], "confirm");
    assert_eq!(ps[0].data()["confirmId"], "c1");
}

#[tokio::test]
async fn a_phone_that_hangs_up_stops_the_stream() {
    let f = Fake { reply: LONG.into(), pieces: vec!["a"; 50], ..Default::default() };
    let u = understand(&f, &VoiceIn { text: Some("explain".into()), ..Default::default() }).await.unwrap();
    let (tx, rx) = mpsc::channel(1);
    drop(rx);
    // Must return (not hang or panic) when nobody listens.
    tokio::time::timeout(Duration::from_secs(5), run_stream(&f, u, "main", BUDGET, tx, Instant::now())).await.unwrap();
}

#[tokio::test]
async fn hearing_only_runs_nothing() {
    let f = Fake { heard: " Call Mom ".into(), ..Default::default() };
    assert_eq!(hear_only(&f, &VoiceIn { audio: Some(wav(1.0)), ..Default::default() }).await.unwrap(), "Call Mom");
    assert_eq!(f.runs.load(Ordering::SeqCst), 0);
    assert_eq!(hear_only(&f, &VoiceIn { text: Some("call mom".into()), ..Default::default() }).await.unwrap_err().0, 400);
    assert_eq!(hear_only(&f, &VoiceIn { audio: Some(wav(9.0)), ..Default::default() }).await.unwrap_err().0, 413);
}

#[tokio::test]
async fn the_events_arrive_over_http_as_named_sse_events() {
    let f = Arc::new(Fake { heard: "explain".into(), reply: LONG.into(), pieces: vec!["p1", "p2"], ..Default::default() });
    let router = Router::new().route(
        "/v1/voice/stream",
        post(move |axum::Json(body): axum::Json<Value>| {
            let f = f.clone();
            async move {
                let req: VoiceIn = serde_json::from_value(body).unwrap();
                let u = understand(f.as_ref(), &req).await.unwrap();
                let (tx, rx) = mpsc::channel(8);
                tokio::spawn(async move { run_stream(f.as_ref(), u, "main", BUDGET, tx, Instant::now()).await });
                sse(rx)
            }
        }),
    );
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let handle = axum_server::Handle::new();
    let h2 = handle.clone();
    tokio::spawn(async move { axum_server::from_tcp(listener).handle(h2).serve(router.into_make_service()).await });
    handle.listening().await;
    let res = reqwest::Client::new().post(format!("http://{addr}/v1/voice/stream")).json(&json!({ "audio": wav(1.0) })).send().await.unwrap();
    assert_eq!(res.headers()["content-type"], "text/event-stream");
    let body = res.text().await.unwrap();
    let order: Vec<&str> = body.lines().filter_map(|l| l.strip_prefix("event: ")).collect();
    assert_eq!(order, vec!["turn", "audio", "audio", "end"]);
    assert!(body.contains("\"heard\":\"explain\""));
    handle.shutdown();
}
