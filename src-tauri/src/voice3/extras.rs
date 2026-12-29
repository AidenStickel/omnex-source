//! Voice extras: the backend half. Replaying a command's recording (the history's Replay), exporting and
//! importing the voice brain (every voice3 store kind in one file), storage use, and whether the PC is idle
//! (the self-improve autopilot only works while nobody is using the PC and Game mode is off).

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::Serialize;
use serde_json::{Map, Value, json};
use tauri::{AppHandle, Manager};

use super::{KINDS, MAX_STORE, data_dir, store_read, store_write};
use crate::error::{AppError, AppResult};

/// Where "Keep recordings" saves each command (voice.rs voice_save_clip).
pub fn commands_dir(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("voice").join("commands"))
}

/// A recording by the name the run log keeps ("20261225-153000-123"): digits and dashes only, never a path.
pub fn clip_file(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.len() > 40 || !name.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return Err("That isn't a recording name.".into());
    }
    let p = dir.join(format!("{name}.wav"));
    if !p.is_file() {
        return Err("That recording isn't on this PC any more.".into());
    }
    Ok(p)
}

/// A command's recording as a data URL, for Replay.
#[tauri::command]
pub async fn voice3_clip(app: AppHandle, name: String) -> AppResult<String> {
    let p = clip_file(&commands_dir(&app)?, &name).map_err(AppError::Invalid)?;
    let bytes = std::fs::read(p)?;
    Ok(format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

// ---------- export and import ----------

pub const BUNDLE_MARK: &str = "omnexVoiceBrain";

/// Every voice store kind in one JSON file.
pub fn bundle(dir: &Path) -> Result<String, String> {
    let mut kinds = Map::new();
    for k in KINDS {
        let raw = store_read(dir, k)?;
        kinds.insert((*k).to_string(), serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null));
    }
    serde_json::to_string(&json!({ BUNDLE_MARK: 1, "at": crate::storage::now_ms(), "kinds": kinds })).map_err(|e| e.to_string())
}

/// Checks a whole bundle before anything is written: the mark, and every known kind within the store's limits.
/// Returns each kind with its JSON, ready to write.
pub fn check_bundle(text: &str) -> Result<Vec<(&'static str, String)>, String> {
    if text.len() > KINDS.len() * MAX_STORE {
        return Err("That file is too big to be a voice brain.".into());
    }
    let v: Value = serde_json::from_str(text).map_err(|_| "That file isn't a voice brain from Omnex.".to_string())?;
    if v[BUNDLE_MARK].as_i64() != Some(1) {
        return Err("That file isn't a voice brain from Omnex.".into());
    }
    let kinds = v["kinds"].as_object().ok_or("That voice brain file has nothing in it.")?;
    let mut out = Vec::new();
    for k in KINDS {
        match kinds.get(*k) {
            Some(Value::Null) | None => {}
            Some(x) => {
                let json = x.to_string();
                if json.len() > MAX_STORE {
                    return Err("Part of that voice brain is too big to use.".into());
                }
                out.push((*k, json));
            }
        }
    }
    if out.is_empty() {
        return Err("That voice brain file has nothing in it.".into());
    }
    Ok(out)
}

/// Writes a checked bundle's kinds. Returns the kinds written.
pub fn unbundle(dir: &Path, text: &str) -> Result<Vec<String>, String> {
    let kinds = check_bundle(text)?;
    for (k, json) in &kinds {
        store_write(dir, k, json)?;
    }
    Ok(kinds.into_iter().map(|(k, _)| k.to_string()).collect())
}

/// Import: the file is checked first; only then is the current brain kept as before-import.json and replaced.
pub fn import_into(dir: &Path, text: &str) -> Result<Vec<String>, String> {
    check_bundle(text)?;
    std::fs::write(dir.join("before-import.json"), bundle(dir)?).map_err(|e| e.to_string())?;
    unbundle(dir, text)
}

/// Saves the voice brain to a file the owner picks. Returns the path ("" when cancelled).
#[tauri::command]
pub async fn voice3_export(app: AppHandle) -> AppResult<String> {
    let dir = data_dir(&app)?;
    let text = bundle(&dir).map_err(AppError::Invalid)?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let Some(file) = app.dialog().file().set_title("Save the voice brain").set_file_name("omnex-voice-brain.json").add_filter("Voice brain", &["json"]).blocking_save_file().and_then(|p| p.into_path().ok()) else {
            return Ok(String::new());
        };
        std::fs::write(&file, text)?;
        Ok(file.display().to_string())
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

/// Replaces the voice brain with one from a file the owner picks (the window asks first). The brain it
/// replaces is kept as voice3/before-import.json. Returns the kinds read (empty when cancelled).
#[tauri::command]
pub async fn voice3_import(app: AppHandle) -> AppResult<Vec<String>> {
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let Some(file) = app.dialog().file().set_title("Open a voice brain").add_filter("Voice brain", &["json"]).blocking_pick_file().and_then(|p| p.into_path().ok()) else {
            return Ok(vec![]);
        };
        if std::fs::metadata(&file)?.len() as usize > KINDS.len() * MAX_STORE {
            return Err(AppError::Invalid("That file is too big to be a voice brain.".into()));
        }
        let text = std::fs::read_to_string(&file)?;
        import_into(&dir, &text).map_err(AppError::Invalid)
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

// ---------- storage use ----------

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoragePart {
    pub key: String,
    pub label: String,
    pub bytes: u64,
    pub files: u64,
}

fn folder(dir: &Path, ext: &str) -> (u64, u64) {
    std::fs::read_dir(dir).map(|rd| rd.flatten().filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case(ext))).filter_map(|e| e.metadata().ok()).fold((0, 0), |(b, n), m| (b + m.len(), n + 1))).unwrap_or((0, 0))
}

/// What the voice parts use on disk: the brain, the meaning index, the small model, practice wordings, the
/// rest of the voice store, and the recordings.
pub fn storage(store: &Path, recordings: &Path) -> Vec<StoragePart> {
    let size = |k: &str| std::fs::metadata(store.join(format!("{k}.json"))).map(|m| m.len()).unwrap_or(0);
    let named = [("brain", "Brain"), ("meanings", "Meaning index"), ("brainmodel", "Small model"), ("quiz", "Practice wordings")];
    let mut out: Vec<StoragePart> = named.iter().map(|(k, l)| StoragePart { key: (*k).into(), label: (*l).into(), bytes: size(k), files: u64::from(size(k) > 0) }).collect();
    let other: Vec<u64> = KINDS.iter().filter(|k| !named.iter().any(|(n, _)| n == *k)).map(|k| size(k)).collect();
    out.push(StoragePart { key: "other".into(), label: "Other voice data".into(), bytes: other.iter().sum(), files: other.iter().filter(|b| **b > 0).count() as u64 });
    let (bytes, files) = folder(recordings, "wav");
    out.push(StoragePart { key: "recordings".into(), label: "Recordings".into(), bytes, files });
    out
}

#[tauri::command]
pub async fn voice3_storage(app: AppHandle) -> AppResult<Vec<StoragePart>> {
    Ok(storage(&data_dir(&app)?, &commands_dir(&app)?))
}

// ---------- idle (the self-improve autopilot) ----------

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Idle {
    /// Seconds since the last key press or mouse move (0 where Omnex can't tell).
    pub idle_secs: u64,
    pub game_mode: bool,
}

#[cfg(windows)]
pub(crate) fn idle_secs() -> u64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: `info` is a valid LASTINPUTINFO with cbSize set, as the call requires.
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0;
    }
    // SAFETY: no arguments; reads the tick counter.
    let now = unsafe { GetTickCount() };
    u64::from(now.wrapping_sub(info.dwTime)) / 1000
}

/// Elsewhere Omnex can't tell, so the PC never counts as idle and the autopilot waits.
#[cfg(not(windows))]
pub(crate) fn idle_secs() -> u64 {
    0
}

#[tauri::command]
pub fn voice3_idle(app: AppHandle) -> Idle {
    let game_mode = crate::modes::current(&app.state::<crate::storage::Db>()) == crate::modes::Mode::Game;
    Idle { idle_secs: idle_secs(), game_mode }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vx-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn clip_names_refuse_paths() {
        let d = tmp("clip");
        std::fs::write(d.join("20261225-120000-001.wav"), b"RIFF").unwrap();
        assert!(clip_file(&d, "20261225-120000-001").is_ok());
        for bad in ["", "..\\brain", "../x", "a.wav", "C:\\x", "20261225 1"] {
            assert!(clip_file(&d, bad).is_err(), "{bad}");
        }
        assert!(clip_file(&d, "20261225-120000-002").is_err(), "gone");
    }

    #[test]
    fn a_bundle_round_trips() {
        let a = tmp("bundle-a");
        store_write(&a, "brain", r#"{"v":1,"corrections":[]}"#).unwrap();
        store_write(&a, "quiz", r#"[{"phrase":"resume the tunes"}]"#).unwrap();
        let text = bundle(&a).unwrap();
        let b = tmp("bundle-b");
        let wrote = unbundle(&b, &text).unwrap();
        assert_eq!(wrote, vec!["brain".to_string(), "quiz".to_string()]);
        assert_eq!(store_read(&b, "quiz").unwrap(), r#"[{"phrase":"resume the tunes"}]"#);
    }

    #[test]
    fn import_refuses_files_that_arent_a_voice_brain() {
        let d = tmp("bad");
        assert!(unbundle(&d, "not json").is_err());
        assert!(unbundle(&d, r#"{"kinds":{"brain":{}}}"#).is_err(), "no mark");
        assert!(unbundle(&d, r#"{"omnexVoiceBrain":1,"kinds":{}}"#).is_err(), "empty");
        assert!(unbundle(&d, r#"{"omnexVoiceBrain":1,"kinds":{"../evil":{"x":1}}}"#).is_err(), "unknown kinds are ignored");
        assert!(unbundle(&d, &"x".repeat(KINDS.len() * MAX_STORE + 1)).is_err(), "too big");
        assert!(!d.join("../evil.json").exists());
    }

    #[test]
    fn a_failed_import_keeps_the_backup_and_writes_nothing() {
        let d = tmp("keep");
        std::fs::write(d.join("before-import.json"), "the original brain").unwrap();
        store_write(&d, "brain", r#"{"v":1}"#).unwrap();
        assert!(import_into(&d, "junk").is_err());
        assert_eq!(std::fs::read_to_string(d.join("before-import.json")).unwrap(), "the original brain");
        let big = format!(r#"{{"omnexVoiceBrain":1,"kinds":{{"brain":{{"v":2}},"quiz":"{}"}}}}"#, "x".repeat(MAX_STORE));
        assert!(import_into(&d, &big).is_err(), "one kind too big");
        assert_eq!(store_read(&d, "brain").unwrap(), r#"{"v":1}"#, "nothing written when any kind is bad");
        assert_eq!(std::fs::read_to_string(d.join("before-import.json")).unwrap(), "the original brain");
        assert_eq!(import_into(&d, r#"{"omnexVoiceBrain":1,"kinds":{"brain":{"v":3}}}"#).unwrap(), vec!["brain".to_string()]);
        assert!(std::fs::read_to_string(d.join("before-import.json")).unwrap().contains(r#""v":1"#), "the brain it replaced is the backup");
    }

    #[test]
    fn storage_adds_up_each_part() {
        let s = tmp("store");
        let r = tmp("recs");
        store_write(&s, "brain", r#"{"a":1}"#).unwrap();
        store_write(&s, "drafts", r#"[1,2]"#).unwrap();
        std::fs::write(r.join("1.wav"), [0u8; 100]).unwrap();
        std::fs::write(r.join("2.wav"), [0u8; 50]).unwrap();
        std::fs::write(r.join("note.txt"), [0u8; 9]).unwrap();
        let parts = storage(&s, &r);
        let get = |k: &str| parts.iter().find(|p| p.key == k).unwrap();
        assert_eq!(get("brain").bytes, 7);
        assert_eq!(get("other").bytes, 5);
        assert_eq!((get("recordings").bytes, get("recordings").files), (150, 2));
        assert_eq!(get("meanings").bytes, 0);
    }
}
