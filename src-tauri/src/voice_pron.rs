//! Pronunciation list for the voice lab's speech server: `<voice lab>/voices/pronunciations.json`, a map of
//! word -> how to say it ("Omnex" -> "Om-nex"). The server re-reads the file before every reply and uses it
//! before speaking and before its quality check. Omnex only reads and rewrites the "words" map; any other keys
//! in the file are kept. Nothing leaves the PC.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use crate::error::{blocking, AppError, AppResult};

pub const MAX_ENTRIES: usize = 2000;
const MAX_WORD: usize = 60;
const MAX_SAY: usize = 120;
const NOTE: &str = "Word -> how Omnex should say it. Applied before speaking and before the quality check. Edit in Omnex (Settings, Voice control, Pronunciation list) or here; saved changes apply to the next reply.";

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PronList {
    /// The file, when the voice lab folder was found.
    pub path: Option<String>,
    pub words: BTreeMap<String, String>,
}

pub(crate) fn file_in(lab: &Path) -> PathBuf {
    lab.join("voices").join("pronunciations.json")
}

/// The "words" map of a pronunciation file; anything unreadable counts as an empty list.
pub(crate) fn parse_words(text: &str) -> BTreeMap<String, String> {
    serde_json::from_str::<Value>(text)
        .ok()
        .and_then(|v| v.get("words").and_then(Value::as_object).cloned())
        .map(|m| m.into_iter().filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string()))).collect())
        .unwrap_or_default()
}

fn word_ok(w: &str) -> bool {
    let mut cs = w.chars();
    cs.next().is_some_and(char::is_alphanumeric) && cs.all(|c| c.is_alphanumeric() || " .'&+-".contains(c))
}

/// Trimmed entries, empty rows dropped; a reason when a row or the list is too long or a word has odd characters.
pub(crate) fn clean(words: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    for (k, v) in words {
        let (w, s) = (k.trim().to_string(), v.trim().to_string());
        if w.is_empty() || s.is_empty() {
            continue;
        }
        if w.chars().count() > MAX_WORD || s.chars().count() > MAX_SAY {
            return Err(format!("\"{}\" is too long (words up to {MAX_WORD} characters, how to say it up to {MAX_SAY}).", w.chars().take(20).collect::<String>()));
        }
        if !word_ok(&w) {
            return Err(format!("\"{w}\" can use letters, numbers, spaces and . ' & + - only."));
        }
        out.insert(w, s);
    }
    if out.len() > MAX_ENTRIES {
        return Err(format!("Keep the list under {MAX_ENTRIES} words."));
    }
    Ok(out)
}

/// The file's new text: the old file's other keys kept, "words" replaced, "updated" stamped.
pub(crate) fn render(existing: Option<&str>, words: &BTreeMap<String, String>, now: &str) -> String {
    let mut obj = existing.and_then(|t| serde_json::from_str::<Value>(t).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default();
    obj.entry("version").or_insert(Value::from(1));
    obj.entry("note").or_insert(Value::from(NOTE));
    obj.insert("words".into(), Value::Object(words.iter().map(|(k, v)| (k.clone(), Value::from(v.as_str()))).collect()));
    obj.insert("updated".into(), Value::from(now));
    serde_json::to_string_pretty(&Value::Object(obj)).unwrap_or_default() + "\n"
}

pub(crate) fn read_list(file: &Path) -> BTreeMap<String, String> {
    std::fs::read_to_string(file).map(|t| parse_words(&t)).unwrap_or_default()
}

/// Writes through a temporary file, so the server never reads half a list.
pub(crate) fn save_list(file: &Path, words: BTreeMap<String, String>, now: &str) -> AppResult<BTreeMap<String, String>> {
    let words = clean(words).map_err(AppError::Invalid)?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let old = std::fs::read_to_string(file).ok();
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, render(old.as_deref(), &words, now))?;
    std::fs::rename(&tmp, file)?;
    Ok(words)
}

fn lab_file() -> Option<PathBuf> {
    crate::installs::voicelab::lab_dir().map(|d| file_in(&d))
}

#[tauri::command]
pub async fn voice_pronunciations_get() -> AppResult<PronList> {
    blocking(|| {
        let file = lab_file();
        Ok(PronList { words: file.as_deref().map(read_list).unwrap_or_default(), path: file.map(|f| f.display().to_string()) })
    })
    .await
}

#[tauri::command]
pub async fn voice_pronunciations_save(words: BTreeMap<String, String>) -> AppResult<PronList> {
    blocking(move || {
        let file = lab_file().ok_or_else(|| AppError::Invalid("The voice lab folder wasn't found (OmnexWork\\voicelab on any drive).".into()))?;
        let now = chrono::Utc::now().to_rfc3339();
        let words = save_list(&file, words, &now)?;
        Ok(PronList { path: Some(file.display().to_string()), words })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn the_file_lives_in_the_voices_folder_of_the_lab() {
        assert_eq!(file_in(Path::new("G:/OmnexWork/voicelab")), Path::new("G:/OmnexWork/voicelab").join("voices").join("pronunciations.json"));
    }

    #[test]
    fn only_text_entries_of_the_words_map_are_read() {
        let w = parse_words(r#"{"version":1,"words":{"Omnex":"Om-nex","bad":3,"RovePlay":"rove play"}}"#);
        assert_eq!(w, map(&[("Omnex", "Om-nex"), ("RovePlay", "rove play")]));
        assert!(parse_words("not json").is_empty());
        assert!(parse_words(r#"{"words":[1,2]}"#).is_empty());
    }

    #[test]
    fn saving_trims_drops_empty_rows_and_refuses_odd_or_long_rows() {
        assert_eq!(clean(map(&[(" Omnex ", " Om-nex "), ("", "x"), ("Tauri", " ")])).unwrap(), map(&[("Omnex", "Om-nex")]));
        assert!(clean(map(&[("e.g.", "for example"), ("C++", "see plus plus")])).is_ok());
        assert!(clean(map(&[("a<b", "x")])).unwrap_err().contains("letters"));
        assert!(clean(map(&[(&"x".repeat(61), "y")])).unwrap_err().contains("too long"));
        assert!(clean(map(&[("ok", &"y".repeat(121))])).unwrap_err().contains("too long"));
        let many: BTreeMap<String, String> = (0..=MAX_ENTRIES).map(|i| (format!("w{i}"), "x".to_string())).collect();
        assert!(clean(many).unwrap_err().contains("under"));
    }

    #[test]
    fn rendering_keeps_other_keys_and_replaces_the_words() {
        let old = r#"{"version":1,"note":"mine","extra":true,"words":{"old":"gone"}}"#;
        let v: Value = serde_json::from_str(&render(Some(old), &map(&[("Omnex", "Om-nex")]), "2026-12-24T00:00:00Z")).unwrap();
        assert_eq!(v["note"], "mine");
        assert_eq!(v["extra"], true);
        assert_eq!(v["words"], serde_json::json!({ "Omnex": "Om-nex" }));
        assert_eq!(v["updated"], "2026-12-24T00:00:00Z");
        let fresh: Value = serde_json::from_str(&render(None, &BTreeMap::new(), "t")).unwrap();
        assert_eq!(fresh["version"], 1);
        assert!(fresh["note"].as_str().unwrap().contains("Omnex"));
    }

    #[test]
    fn a_saved_list_reads_back_and_leaves_no_temporary_file() {
        let dir = std::env::temp_dir().join(format!("omnex-pron-test-{}", std::process::id()));
        let file = dir.join("voices").join("pronunciations.json");
        let saved = save_list(&file, map(&[("RovePlay", "rove play"), ("Omnex", "Om-nex")]), "t").unwrap();
        assert_eq!(read_list(&file), saved);
        assert!(!file.with_extension("json.tmp").exists());
        assert!(save_list(&file, map(&[("a<b", "x")]), "t").is_err());
        assert_eq!(read_list(&file).len(), 2, "a refused save leaves the old list");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
