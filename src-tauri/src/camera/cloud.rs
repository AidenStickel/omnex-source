//! Camera gap 1: the "Pictures processed" setting really works for every feature. A cloud vision model may look at
//! a camera picture only when that feature's setting allows it: "Cloud allowed" (a double-check of an unsure
//! reading, at most every 30 s, or when the local model can't answer), or "Local + cloud when I ask" when the owner
//! pressed or said so. "Local only" is always refused here. The model is the camera's cloud model setting, else
//! the default project's model; it must be a cloud model. Same policy checks as chat (offline, budget, privacy).

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::providers::{ImagePart, Kind};
use crate::storage::Db;

use super::err;

/// The features with a local / cloud choice (games always run on this PC).
pub const FEATURES: [&str; 7] = ["presence", "gestures", "expressions", "showAsk", "scan", "record", "calls"];
const MODEL_SETTING: &str = "camera.cloudModel";
const SYSTEM: &str = "You look at one webcam picture for a desktop companion and answer the question in at most three short sentences. When asked for yes or no, start with yes or no. Never identify, name or guess who a person is.";
/// Pictures bigger than this (base64) are refused; the window sends small JPEGs.
const MAX_B64: usize = 6 * 1024 * 1024;

/// May a picture for a feature go to a cloud AI with this setting? `asked` = the owner asked for the cloud now.
pub fn cloud_allowed(where_: &str, asked: bool) -> bool {
    where_ == "cloud" || (where_ == "ask" && asked)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudAnswer {
    pub answer: String,
    pub model: String,
    pub ms: u64,
}

fn default_model(db: &Db) -> AppResult<String> {
    db.with_conn(|c| {
        let m: Option<String> = c.query_row("SELECT default_model FROM projects WHERE id = 'default'", [], |r| r.get(0)).ok().flatten();
        Ok(m.unwrap_or_default())
    })
}

fn pick_cloud(db: &Db) -> AppResult<(String, String)> {
    let saved = db.setting_get(MODEL_SETTING)?.unwrap_or_default();
    let key = if saved.trim().is_empty() { default_model(db)? } else { saved };
    let (pid, model) = crate::voice::split_model_key(&key).ok_or_else(|| err("Pick a cloud model for the camera in Camera → Settings."))?;
    let d = crate::providers::def(pid).ok_or_else(|| err("That AI isn't available."))?;
    if crate::providers::effective_kind(d, &crate::gateway::endpoint(db, d), model) != Kind::Cloud {
        return Err(err("The camera's cloud model is a local model. Pick a cloud model in Camera → Settings."));
    }
    Ok((pid.to_string(), model.to_string()))
}

/// One camera picture to a cloud vision model, when the feature's setting allows it.
#[tauri::command]
pub async fn camera_cloud_look(app: AppHandle, feature: String, question: String, image_base64: String, asked: Option<bool>) -> AppResult<CloudAnswer> {
    if !FEATURES.contains(&feature.as_str()) {
        return Err(err("Unknown camera feature."));
    }
    let (pid, model) = {
        let db = app.state::<Db>();
        let where_ = db.setting_get(&format!("camera.where.{feature}"))?.unwrap_or_else(|| "local".into());
        if !cloud_allowed(&where_, asked.unwrap_or(false)) {
            return Err(err("This camera feature keeps pictures on this PC. Change “Pictures processed” in Camera → Settings to use a cloud AI."));
        }
        pick_cloud(&db)?
    };
    let b64 = image_base64.trim().to_string();
    if b64.is_empty() || b64.len() > MAX_B64 {
        return Err(err("The camera picture is empty or too big."));
    }
    let question = question.trim().chars().take(1_000).collect::<String>();
    let t = std::time::Instant::now();
    let answer = crate::gateway::one_shot_images(&app, &pid, &model, SYSTEM, &question, vec![ImagePart { media_type: "image/jpeg".into(), base64: b64 }], false).await?;
    let _ = app.state::<Db>().audit("camera.cloud", &format!("{feature} {pid}"));
    Ok(CloudAnswer { answer: answer.trim().to_string(), model: format!("{pid}::{model}"), ms: t.elapsed().as_millis() as u64 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_only_never_goes_to_the_cloud() {
        assert!(!cloud_allowed("local", true));
        assert!(!cloud_allowed("local", false));
        assert!(!cloud_allowed("ask", false), "not asked: stays local");
        assert!(cloud_allowed("ask", true));
        assert!(cloud_allowed("cloud", false));
        assert!(!cloud_allowed("", true));
    }

    #[test]
    fn every_feature_with_a_choice_is_known() {
        for f in ["presence", "gestures", "expressions", "showAsk", "scan", "record", "calls"] {
            assert!(FEATURES.contains(&f), "{f}");
        }
        assert!(!FEATURES.contains(&"games"), "games always run on this PC");
    }
}
