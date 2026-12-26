//! The camera's small local vision models (Google MediaPipe, Apache 2.0), downloaded once on first use through
//! the Downloads tracker into the install folder (else the app data folder), checked against the size and
//! SHA-256 below, and handed to the window as bytes. Nothing leaves the PC: the models run in the window.

use std::path::{Path, PathBuf};

use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::error::AppResult;
use crate::storage::Db;

use super::err;

pub struct CamModel {
    pub id: &'static str,
    pub name: &'static str,
    pub purpose: &'static str,
    pub file: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
    /// Downloaded only when the owner picks it (face recognition, a bigger body model); not part of "the models".
    pub optional: bool,
}

/// Official files (sizes and SHA-256 measured 2026-12-26 from storage.googleapis.com/mediapipe-models).
pub const MODELS: [CamModel; 8] = [
    CamModel {
        id: "face",
        name: "Face detector (BlazeFace short range)",
        purpose: "Sees that a person is there, where to look, head tilt. No face recognition unless you set it up.",
        file: "blaze_face_short_range.tflite",
        url: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
        sha256: "b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f",
        size: 229_746,
        optional: false,
    },
    CamModel {
        id: "hands",
        name: "Hand landmarker",
        purpose: "Gestures and noticing something held up.",
        file: "hand_landmarker.task",
        url: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        sha256: "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
        size: 7_819_105,
        optional: false,
    },
    CamModel {
        id: "faceMesh",
        name: "Face landmarker (expressions)",
        purpose: "Expressions, head moves and blinks, only when expression reading or a camera game is on.",
        file: "face_landmarker.task",
        url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
        size: 3_758_596,
        optional: false,
    },
    // Camera Part 3 (measured 2026-12-26 from the same bucket): body and pose for games and the pose uses.
    CamModel {
        id: "pose",
        name: "Pose landmarker lite (body)",
        purpose: "Lean, stand up, stretch, arms up, clap and dance, only when a game or a pose use needs it.",
        file: "pose_landmarker_lite.task",
        url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
        sha256: "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
        size: 5_777_746,
        optional: false,
    },
    // Calibration limits fix 11 (measured 2026-12-26 from the same bucket): the bigger body models, more accurate for
    // lean, clap, boxing and dance. Downloaded only when "Body model" is set to Full or Heavy.
    CamModel {
        id: "poseFull",
        name: "Pose landmarker full (body)",
        purpose: "Only if you pick the Full body model: reads body moves more accurately than Lite, a little slower.",
        file: "pose_landmarker_full.task",
        url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
        sha256: "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
        size: 9_398_198,
        optional: true,
    },
    CamModel {
        id: "poseHeavy",
        name: "Pose landmarker heavy (body)",
        purpose: "Only if you pick the Heavy body model: the most accurate body moves, for a fast PC.",
        file: "pose_landmarker_heavy.task",
        url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task",
        sha256: "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
        size: 30_664_242,
        optional: true,
    },
    // Camera Part 4 (measured 2026-12-26 from the same bucket): the gesture recognizer bundles the same full hand
    // landmarker plus a small hand-sign classifier (fist, open palm, pointing up, thumbs up / down, victory, I love
    // you). Used in hand games and calibration when the "hand-sign model" setting is on.
    CamModel {
        id: "gestures",
        name: "Hand-sign model (gesture recognizer)",
        purpose: "Reads rock, paper, scissors and the other hand signs more reliably in hand games and calibration.",
        file: "gesture_recognizer.task",
        url: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
        sha256: "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482",
        size: 8_373_440,
        optional: false,
    },
    // Opt-in face recognition (measured 2026-12-26 from the same bucket): MediaPipe's image embedder (MobileNet V3
    // large) turns a crop of your face into numbers to compare with the pictures you set up. Downloaded only when
    // the owner sets face recognition up; the numbers stay on this PC.
    CamModel {
        id: "embedder",
        name: "Face matcher (image embedder)",
        purpose: "Only if you set up face recognition: compares a face with the pictures you set up, on this PC.",
        file: "mobilenet_v3_large.tflite",
        url: "https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_large/float32/1/mobilenet_v3_large.tflite",
        sha256: "11af3c560dfeed7737cb4c03c23bf52a8403020784192d4dea0b74862a12828d",
        size: 10_889_458,
        optional: true,
    },
];

pub fn model(id: &str) -> Option<&'static CamModel> {
    MODELS.iter().find(|m| m.id == id)
}

/// Downloads only come from MediaPipe's official model bucket (also checked after redirects).
pub fn allowed_url(url: &str) -> bool {
    url.starts_with("https://storage.googleapis.com/mediapipe-models/")
}

/// Where the models live: `<install folder>\Omnex camera models` when the owner picked one (Installs), else
/// `<app data>\camera-models`.
pub fn models_dir(base: Option<&str>, data: Option<&Path>) -> Option<PathBuf> {
    if let Some(b) = base.map(str::trim).filter(|b| !b.is_empty()) {
        return Some(PathBuf::from(b).join("Omnex camera models"));
    }
    data.map(|d| d.join("camera-models"))
}

fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let base = app.state::<Db>().setting_get(crate::installs::place::BASE_SETTING)?;
    let data = crate::versions::data_dir(app.path()).ok();
    models_dir(base.as_deref(), data.as_deref()).ok_or_else(|| err("There's no folder for the camera models."))
}

fn have(p: &Path, m: &CamModel) -> bool {
    std::fs::metadata(p).is_ok_and(|md| md.len() == m.size)
}

fn sha_of(p: &Path) -> Result<String, String> {
    let mut h = Sha256::new();
    let mut f = std::fs::File::open(p).map_err(|e| e.to_string())?;
    std::io::copy(&mut f, &mut h).map_err(|e| e.to_string())?;
    Ok(format!("{:x}", h.finalize()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub id: &'static str,
    pub name: &'static str,
    pub purpose: &'static str,
    pub bytes: u64,
    pub have: bool,
    pub folder: String,
    pub optional: bool,
}

#[tauri::command]
pub fn camera_models(app: AppHandle) -> AppResult<Vec<ModelStatus>> {
    let d = dir(&app)?;
    Ok(MODELS.iter().map(|m| ModelStatus { id: m.id, name: m.name, purpose: m.purpose, bytes: m.size, have: have(&d.join(m.file), m), folder: d.display().to_string(), optional: m.optional }).collect())
}

/// One download at a time (the face and hand models can be asked for together).
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn fetch(m: &'static CamModel, part: PathBuf) -> Result<(), String> {
    let r = crate::providers::http().get(m.url).timeout(std::time::Duration::from_secs(15 * 60)).send().await.map_err(|e| format!("Couldn't reach the download: {e}"))?;
    if !allowed_url(r.url().as_str()) {
        return Err("The download was sent somewhere other than MediaPipe's official site, so Omnex stopped.".into());
    }
    if !r.status().is_success() {
        return Err(format!("The site answered {}.", r.status()));
    }
    let mut f = tokio::fs::File::create(&part).await.map_err(|e| e.to_string())?;
    let mut got = 0u64;
    let mut stream = r.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("The download stopped: {e}"))?;
        crate::dltrack::add(chunk.len() as u64).await.map_err(String::from)?;
        got += chunk.len() as u64;
        if got > m.size {
            return Err("The download is bigger than the official file, so it was deleted.".into());
        }
        tokio::io::AsyncWriteExt::write_all(&mut f, &chunk).await.map_err(|e| e.to_string())?;
    }
    tokio::io::AsyncWriteExt::flush(&mut f).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Downloads (first time) and checks a model; returns its path.
pub async fn ensure(app: &AppHandle, m: &'static CamModel) -> AppResult<PathBuf> {
    let d = dir(app)?;
    let p = d.join(m.file);
    if have(&p, m) {
        return Ok(p);
    }
    let _one = LOCK.lock().await;
    if have(&p, m) {
        return Ok(p);
    }
    std::fs::create_dir_all(&d).map_err(|e| err(format!("Couldn't make {}: {e}", d.display())))?;
    let part = d.join(format!("{}.part", m.file));
    let spec = crate::dltrack::Spec::new("model", "camera", m.id, format!("Camera: {}", m.name)).total(m.size).dest(d.display().to_string());
    let done = crate::dltrack::track(spec, fetch(m, part.clone())).await;
    if let Err(e) = done {
        let _ = std::fs::remove_file(&part);
        return Err(err(e));
    }
    let ok = tauri::async_runtime::spawn_blocking({
        let part = part.clone();
        move || sha_of(&part).map(|s| s == m.sha256 && std::fs::metadata(&part).is_ok_and(|md| md.len() == m.size))
    })
    .await
    .map_err(|e| err(e.to_string()))?
    .map_err(err)?;
    if !ok {
        let _ = std::fs::remove_file(&part);
        return Err(err(format!("{} didn't match the official file, so it was deleted.", m.name)));
    }
    std::fs::rename(&part, &p).map_err(|e| err(e.to_string()))?;
    let _ = app.state::<Db>().audit("camera.model", m.id);
    Ok(p)
}

/// A model's bytes for the window (downloaded and checked the first time).
#[tauri::command]
pub async fn camera_model(app: AppHandle, id: String) -> AppResult<tauri::ipc::Response> {
    let m = model(&id).ok_or_else(|| err("Unknown camera model."))?;
    let p = ensure(&app, m).await?;
    let bytes = tokio::fs::read(&p).await.map_err(|e| err(e.to_string()))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn models_are_official_and_checkable() {
        assert_eq!(MODELS.len(), 8);
        for m in &MODELS {
            assert!(allowed_url(m.url), "{}", m.url);
            assert!(m.url.ends_with(m.file));
            assert_eq!(m.sha256.len(), 64);
            assert!(m.sha256.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
            // Small models only; the heavy body model (about 30 MB) is an optional pick.
            assert!(m.size > 100_000 && m.size < if m.optional { 40_000_000 } else { 20_000_000 }, "small models only: {}", m.id);
        }
        let ids: std::collections::HashSet<_> = MODELS.iter().map(|m| m.id).collect();
        assert_eq!(ids.len(), MODELS.len(), "unique ids");
        assert!(model("hands").is_some() && model("pose").is_some() && model("gestures").is_some() && model("embedder").is_some() && model("nope").is_none());
        assert!(!allowed_url("https://storage.googleapis.com/other-bucket/x"));
        assert!(!allowed_url("http://storage.googleapis.com/mediapipe-models/x"));
    }

    #[test]
    fn bigger_body_models_are_optional_checked_downloads() {
        let full = model("poseFull").expect("full");
        let heavy = model("poseHeavy").expect("heavy");
        let lite = model("pose").expect("lite");
        assert!(full.optional && heavy.optional && !lite.optional);
        assert!(lite.size < full.size && full.size < heavy.size, "lite < full < heavy");
        assert!(full.url.contains("/pose_landmarker_full/") && heavy.url.contains("/pose_landmarker_heavy/"));
        assert_ne!(full.sha256, heavy.sha256);
        // The always-there models stay what PC setup counts.
        assert_eq!(MODELS.iter().filter(|m| !m.optional).count(), 5);
    }

    #[test]
    fn models_go_in_the_install_folder() {
        assert_eq!(models_dir(Some("G:\\AI"), Some(Path::new("C:/d"))), Some(PathBuf::from("G:\\AI").join("Omnex camera models")));
        assert_eq!(models_dir(Some(" "), Some(Path::new("C:/d"))), Some(Path::new("C:/d").join("camera-models")));
        assert_eq!(models_dir(None, None), None);
    }

    #[test]
    fn a_file_counts_only_at_the_official_size() {
        let dir = std::env::temp_dir().join(format!("omnex-cam-model-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let m = &MODELS[0];
        let p = dir.join(m.file);
        std::fs::write(&p, b"short").unwrap();
        assert!(!have(&p, m));
        assert_eq!(sha_of(&p).unwrap(), "f9b0078b5df596d2ea19010c001bbd009e651de2c57e8fb7e355f31eb9d3f739");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
