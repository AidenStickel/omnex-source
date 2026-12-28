//! Spotify for Argus (owner's 12 answers, 2026-12-27; spec docs/superpowers/specs/2026-12-27-spotify.md). One Tauri
//! command, `spotify_call(op, args)`, so the command list stays short:
//!   sign-in      status, connect {clientId, port}, cancel, disconnect          (auth.rs, pkce.rs)
//!   playback     play {query, kind}, play_uri {uri}, now, art {url}, pause, resume, next, previous, volume {how, n},
//!                shuffle {on}, repeat {mode}, seek {how, n}, queue_add {query}, queue_list   (player.rs)
//!   library      like, unlike, liked {uri}, playlists, add / remove / create / delete {name}   (library.rs)
//!   this PC      duck {on, pct}, local_volume {level?}, watch {on, log}, beat {on}   (duck.rs, watch.rs, beat.rs)
//!   listening    log_find {from, to, q}, log_count, log_clear                 (log.rs, in the day log's file)
//! Every playback command targets the Spotify app on this PC only. Optional `device` arg: the device name to use
//! instead of this PC's name.

mod auth;
mod beat;
mod duck;
mod library;
pub mod log;
mod net;
mod pkce;
mod player;
mod watch;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use net::{BoxFut, Req};
use player::Caller;

/// Web API calls with the stored token.
struct Live;
impl Caller for Live {
    fn req<'a>(&'a self, r: Req) -> BoxFut<'a, Value> {
        Box::pin(async move { auth::api(&net::RealNet, &r).await })
    }
}

fn status(port: u16) -> Value {
    let t = auth::load();
    json!({
        "connected": t.is_some(),
        "name": t.as_ref().map(|t| t.name.clone()).unwrap_or_default(),
        "clientId": t.as_ref().map(|t| t.client.clone()).unwrap_or_default(),
        "redirect": pkce::redirect_uri(port),
        "pc": player::this_pc(),
        "scopes": pkce::SCOPES,
    })
}

/// Album art as a data: link (the window's content rules only allow local pictures), from Spotify's image server only.
/// The last 24 are kept in memory.
async fn art(url: &str) -> Result<Value, String> {
    static CACHE: std::sync::Mutex<Vec<(String, String)>> = std::sync::Mutex::new(Vec::new());
    if !url.starts_with("https://i.scdn.co/image/") || url.len() > 200 {
        return Err("That isn't Spotify album art.".into());
    }
    if let Some((_, d)) = CACHE.lock().unwrap_or_else(|p| p.into_inner()).iter().find(|(u, _)| u == url) {
        return Ok(Value::String(d.clone()));
    }
    let r = crate::providers::http().get(url).timeout(std::time::Duration::from_secs(10)).send().await.map_err(|_| "Couldn't load the album art.".to_string())?;
    let bytes = r.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > 400_000 {
        return Err("The album art is too big.".into());
    }
    use base64::Engine;
    let d = format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes));
    let mut g = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    g.push((url.to_string(), d.clone()));
    if g.len() > 24 {
        g.remove(0);
    }
    Ok(Value::String(d))
}

const NETWORK_OPS: &[&str] = &["art", "connect", "play", "play_uri", "now", "pause", "resume", "next", "previous", "volume", "shuffle", "repeat", "seek", "queue_add", "queue_list", "like", "unlike", "liked", "playlists", "add", "remove", "create", "delete"];

/// This PC's Spotify (opened and waited for, 20 s at most).
async fn this_pc_device(c: &Live, want: &str) -> Result<String, String> {
    player::ensure_device(c, want, &player::launch_spotify, 20, 1000).await
}

async fn run(app: &AppHandle, op: &str, a: &Value) -> Result<Value, String> {
    let port = a["port"].as_u64().filter(|p| (1024..=65535).contains(p)).map(|p| p as u16).unwrap_or(pkce::DEFAULT_PORT);
    let want = a["device"].as_str().map(str::trim).filter(|d| !d.is_empty()).map(String::from).unwrap_or_else(player::this_pc);
    if NETWORK_OPS.contains(&op) && crate::gateway::offline(&app.state::<crate::storage::Db>()) {
        return Err("Offline mode is on, so Spotify isn't used.".into());
    }
    let c = Live;
    match op {
        "status" => Ok(status(port)),
        "connect" => {
            use tauri_plugin_opener::OpenerExt;
            let opener = app.clone();
            auth::connect(&net::RealNet, a["clientId"].as_str().unwrap_or(""), port, move |url| opener.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())).await?;
            Ok(status(port))
        }
        "cancel" => {
            auth::cancel();
            Ok(status(port))
        }
        "disconnect" => {
            auth::store(None);
            let _ = duck::duck(false, 100);
            Ok(status(port))
        }
        "play" => {
            let q = a["query"].as_str().unwrap_or("").trim();
            if q.is_empty() {
                return Err("What should I play?".into());
            }
            let d = this_pc_device(&c, &want).await?;
            player::play(&c, &d, q, player::Kind::of(a["kind"].as_str().unwrap_or(""))).await
        }
        "play_uri" => {
            let uri = a["uri"].as_str().unwrap_or("");
            if !uri.starts_with("spotify:") {
                return Err("That isn't a Spotify link.".into());
            }
            let d = this_pc_device(&c, &want).await?;
            let body = if uri.starts_with("spotify:track:") { json!({ "uris": [uri] }) } else { json!({ "context_uri": uri }) };
            c.req(Req::new("PUT", "/me/player/play").q("device_id", d).body(body)).await?;
            Ok(json!({ "say": "Playing." }))
        }
        "art" => art(a["url"].as_str().unwrap_or("")).await,
        "now" => Ok(serde_json::to_value(player::now(&c, &want).await?).unwrap_or(Value::Null)),
        "pause" | "resume" | "next" | "previous" | "volume" | "shuffle" | "repeat" | "seek" | "queue_add" | "queue_list" => {
            let d = this_pc_device(&c, &want).await?;
            player::control(&c, &d, &want, op, a).await
        }
        "like" | "unlike" | "liked" | "playlists" | "add" | "remove" | "create" | "delete" => library::library(&c, &want, op, a).await,
        "duck" => {
            let on = a["on"].as_bool().unwrap_or(false);
            let pct = a["pct"].as_u64().unwrap_or(25).min(100) as u8;
            tauri::async_runtime::spawn_blocking(move || duck::duck(on, pct)).await.map_err(|e| e.to_string())?.map(|d| json!({ "ducked": d }))
        }
        "local_volume" => {
            let level = a["level"].as_f64();
            tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
                if let Some(l) = level {
                    let n = duck::set(l as f32)?;
                    if n == 0 {
                        return Err(player::NEEDS_APP.into());
                    }
                }
                Ok(json!({ "level": duck::get()? }))
            })
            .await
            .map_err(|e| e.to_string())?
        }
        "watch" => {
            watch::set(app, a["on"].as_bool().unwrap_or(true), a["log"].as_bool().unwrap_or(true));
            Ok(Value::Bool(true))
        }
        "beat" => Ok(json!({ "on": beat::set(app, a["on"].as_bool().unwrap_or(false)), "running": beat::running() })),
        "log_find" | "log_count" | "log_clear" => {
            let (app, op, a) = (app.clone(), op.to_string(), a.clone());
            crate::error::blocking(move || {
                crate::argus::daylog::with_db(&app, |c| match op.as_str() {
                    "log_find" => Ok(serde_json::to_value(log::find(c, a["from"].as_i64().unwrap_or(0), a["to"].as_i64().unwrap_or(i64::MAX), a["q"].as_str().unwrap_or(""), a["limit"].as_i64().unwrap_or(20))?).unwrap_or(Value::Null)),
                    "log_count" => Ok(json!(log::count(c)?)),
                    _ => Ok(json!(log::forget(c, None)?)),
                })
            })
            .await
            .map_err(|e| e.to_string())
        }
        _ => Err(format!("Unknown Spotify command “{op}”.")),
    }
}

/// Everything Spotify, one command (see the module notes for the ops).
#[tauri::command]
pub async fn spotify_call(app: AppHandle, op: String, args: Option<Value>) -> AppResult<Value> {
    run(&app, op.trim(), &args.unwrap_or(Value::Null)).await.map_err(AppError::Invalid)
}
