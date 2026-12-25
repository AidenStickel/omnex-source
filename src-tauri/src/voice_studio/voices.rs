//! Voice Studio: saving a new voice into the Voice Library (the voice lab's library.json). The Orpheus clone
//! server serves every library entry that has <id>.wav and <id>.txt next to library.json as "char:<id>", so a
//! new voice works without changing the server. Designed voices are marked "designed" (shown as Original);
//! voices from the owner's recordings are marked "own". library.json is backed up before each change.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{json, Value};

pub fn valid_voice_id(id: &str) -> bool {
    let b = id.as_bytes();
    !b.is_empty() && b.len() <= 40 && b[0].is_ascii_alphanumeric() && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewVoice {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub gender: String,
    #[serde(default)]
    pub accent: String,
    #[serde(default)]
    pub styles: Vec<String>,
    #[serde(default)]
    pub description: String,
    /// "designed" or "own".
    pub source: String,
    /// The recipe for designed voices (Kokoro mix, speed, pitch, roughness, effects).
    #[serde(default)]
    pub design: Option<Value>,
}

pub fn read_library(file: &Path) -> Result<Value, String> {
    match std::fs::read(file) {
        Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("The Voice Library file can't be read: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({ "version": 1, "engine": "orpheus", "voices": [] })),
        Err(e) => Err(e.to_string()),
    }
}

pub fn ids(lib: &Value) -> Vec<String> {
    let list = lib.get("voices").and_then(Value::as_array).or(lib.as_array());
    list.into_iter().flatten().filter_map(|v| v.get("id").and_then(Value::as_str).map(str::to_string)).collect()
}

/// Adds the voice: copies the reference clip and its transcript next to library.json and appends the entry.
pub fn add_voice(library_file: &Path, v: &NewVoice, reference: &Path, transcript: &str, now_iso: &str) -> Result<Value, String> {
    if !valid_voice_id(&v.id) {
        return Err("The voice id can only use lowercase letters, digits and dashes.".into());
    }
    if v.source != "designed" && v.source != "own" {
        return Err("A new voice is either designed or your own.".into());
    }
    let transcript = transcript.split_whitespace().collect::<Vec<_>>().join(" ");
    if transcript.len() < 10 {
        return Err("The reference clip needs the words it says (at least a short sentence).".into());
    }
    crate::voice_studio::consent::check_voice_name(&v.name, &v.description)?;
    let dir = library_file.parent().ok_or("The Voice Library file has no folder.")?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut lib = read_library(library_file)?;
    if ids(&lib).iter().any(|i| i.eq_ignore_ascii_case(&v.id)) || dir.join(format!("{}.wav", v.id)).exists() {
        return Err(format!("A voice called {} already exists. Pick another name.", v.id));
    }
    let wav = dir.join(format!("{}.wav", v.id));
    std::fs::copy(reference, &wav).map_err(|e| format!("Couldn't copy the reference clip: {e}"))?;
    std::fs::write(dir.join(format!("{}.txt", v.id)), &transcript).map_err(|e| e.to_string())?;
    let mut entry = json!({
        "id": v.id, "name": v.name.trim(), "gender": v.gender, "accent": v.accent, "styles": v.styles,
        "description": v.description.trim(), "engine": "orpheus", "source": v.source,
        "reference": wav.display().to_string().replace('\\', "/"), "preview": "",
        "created_by": "Omnex Voice Studio", "created_at": now_iso,
    });
    if v.source == "own" {
        entry["credits"] = json!("Your own voice (you confirmed you have the right to use it).");
    }
    if let Some(d) = &v.design {
        entry["design"] = d.clone();
    }
    if library_file.exists() {
        std::fs::copy(library_file, library_file.with_extension("json.bak")).map_err(|e| format!("Couldn't back up the Voice Library: {e}"))?;
    }
    match lib.get_mut("voices").and_then(Value::as_array_mut) {
        Some(list) => list.push(entry.clone()),
        None => {
            if let Some(list) = lib.as_array_mut() {
                list.push(entry.clone());
            } else {
                lib["voices"] = json!([entry.clone()]);
            }
        }
    }
    let tmp = library_file.with_extension("json.part");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&lib).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, library_file).map_err(|e| e.to_string())?;
    Ok(entry)
}

/// Chatterbox copies a voice from any clip in its voices folder: <voices>/<id>.wav (no transcript, so the
/// Orpheus server doesn't list it twice).
pub fn chatterbox_copy(voices_dir: &Path, id: &str, reference: &Path) -> Result<PathBuf, String> {
    if !valid_voice_id(id) {
        return Err("Bad voice id.".into());
    }
    let to = voices_dir.join(format!("{id}.wav"));
    if to.exists() {
        return Err(format!("Chatterbox already has a voice called {id}."));
    }
    std::fs::create_dir_all(voices_dir).map_err(|e| e.to_string())?;
    std::fs::copy(reference, &to).map_err(|e| e.to_string())?;
    Ok(to)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vs-voices-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn voice(id: &str, source: &str) -> NewVoice {
        NewVoice { id: id.into(), name: "Old Pirate".into(), gender: "male".into(), accent: "British".into(), styles: vec!["gruff".into()], description: "Gruff, deep, slow.".into(), source: source.into(), design: Some(json!({"kokoro_mix": {"bm_george": 0.6, "bm_lewis": 0.4}})) }
    }

    #[test]
    fn a_designed_voice_lands_in_the_library_with_its_clip_and_words() {
        let d = tmp("add");
        let lib = d.join("characters").join("library.json");
        std::fs::create_dir_all(lib.parent().unwrap()).unwrap();
        std::fs::write(&lib, r#"{"version":1,"voices":[{"id":"atlas","name":"Atlas"}]}"#).unwrap();
        let clip = d.join("ref.wav");
        std::fs::write(&clip, b"RIFFdata").unwrap();
        let e = add_voice(&lib, &voice("old-pirate", "designed"), &clip, "The lamps along the harbor were lit.", "2026-12-24").unwrap();
        assert_eq!(e["source"], "designed");
        assert_eq!(e["design"]["kokoro_mix"]["bm_george"], 0.6);
        let dir = lib.parent().unwrap();
        assert!(dir.join("old-pirate.wav").exists());
        assert_eq!(std::fs::read_to_string(dir.join("old-pirate.txt")).unwrap(), "The lamps along the harbor were lit.");
        assert!(lib.with_extension("json.bak").exists(), "backed up first");
        let saved = read_library(&lib).unwrap();
        assert_eq!(ids(&saved), vec!["atlas", "old-pirate"]);
        // Same id again is refused, and so are bad ids, bad sources and imitations.
        assert!(add_voice(&lib, &voice("old-pirate", "designed"), &clip, "Some words here.", "x").unwrap_err().contains("already exists"));
        assert!(add_voice(&lib, &voice("../x", "designed"), &clip, "Some words here.", "x").is_err());
        assert!(add_voice(&lib, &voice("y", "celebrity"), &clip, "Some words here.", "x").is_err());
        let mut fake = voice("mf", "designed");
        fake.name = "Morgan Freeman".into();
        assert!(add_voice(&lib, &fake, &clip, "Some words here.", "x").is_err());
        assert!(add_voice(&lib, &voice("z", "designed"), &clip, "hi", "x").unwrap_err().contains("words"));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn own_voices_get_credits_and_a_new_library_file_is_made() {
        let d = tmp("own");
        let lib = d.join("library.json");
        let clip = d.join("recording.wav");
        std::fs::write(&clip, b"RIFF").unwrap();
        let e = add_voice(&lib, &voice("me", "own"), &clip, "This is my own voice, recorded today.", "t").unwrap();
        assert!(e["credits"].as_str().unwrap().contains("own voice"));
        assert_eq!(ids(&read_library(&lib).unwrap()), vec!["me"]);
        let cb = chatterbox_copy(&d.join("voices"), "me", &clip).unwrap();
        assert!(cb.ends_with("me.wav"));
        assert!(chatterbox_copy(&d.join("voices"), "me", &clip).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
