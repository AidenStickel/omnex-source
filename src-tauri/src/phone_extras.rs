//! Phone voice update: the newer desktop features on the phone, over the live link (`POST /v1/pcx`).
//! - Home AI engines (N175): status, start, stop.
//! - Graphics card mode (N176): Code, Images or Game.
//! - Learn (N188/N189): what it is doing and how many pages it has.
//!
//! Each action calls the same command the desktop uses, so its checks and audit entries apply.

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub const ENGINES: &[&str] = &["strata", "llamacpp", "ollama", "lmstudio"];
pub const MODES: &[&str] = &["code", "images", "game"];

/// The checked action: (type, argument).
pub fn parse(action: &Value) -> Result<(&str, Option<&str>), String> {
    let t = action["type"].as_str().unwrap_or("");
    match t {
        "state" => Ok((t, None)),
        "engineStart" | "engineStop" => match action["kind"].as_str() {
            Some(k) if ENGINES.contains(&k) => Ok((t, Some(k))),
            _ => Err("Unknown engine.".into()),
        },
        "gpuMode" => match action["mode"].as_str() {
            Some(m) if MODES.contains(&m) => Ok((t, Some(m))),
            _ => Err("Unknown mode. Choose Code, Images or Game.".into()),
        },
        _ => Err("Unknown action.".into()),
    }
}

async fn state(app: &AppHandle) -> Value {
    let engines = crate::engine::engine_status(app.clone()).await.ok().map(|v| json!(v)).unwrap_or(json!([]));
    let gpu = crate::modes::gpu_mode_get(app.clone()).await.ok().map(|v| json!(v)).unwrap_or(Value::Null);
    let learn = crate::learn::learn_status(app.state::<Db>()).ok().map(|v| json!(v)).unwrap_or(Value::Null);
    json!({ "engines": engines, "gpu": gpu, "learn": learn })
}

pub async fn dispatch(app: &AppHandle, action: Value) -> AppResult<Value> {
    let (t, arg) = parse(&action).map_err(AppError::Invalid)?;
    let arg = arg.unwrap_or_default().to_string();
    match t {
        "engineStart" => crate::engine::engine_start(app.clone(), arg).await?,
        "engineStop" => crate::engine::engine_stop(app.clone(), arg).await?,
        "gpuMode" => {
            crate::modes::gpu_mode_set(app.clone(), arg).await?;
        }
        _ => {}
    }
    Ok(state(app).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_actions_pass() {
        assert_eq!(parse(&json!({"type": "state"})), Ok(("state", None)));
        assert_eq!(parse(&json!({"type": "engineStart", "kind": "lmstudio"})), Ok(("engineStart", Some("lmstudio"))));
        assert!(parse(&json!({"type": "engineStart", "kind": "rm -rf"})).is_err());
        assert_eq!(parse(&json!({"type": "gpuMode", "mode": "game"})), Ok(("gpuMode", Some("game"))));
        assert!(parse(&json!({"type": "gpuMode", "mode": "turbo"})).is_err());
        assert!(parse(&json!({"type": "shell"})).is_err());
    }
}
