//! Autonomy: reading and writing the shared files (reports, answers, STOP, status, backups, Omnex Lab).
//! Plain file work on given folders, so the tests run on a temp folder.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};

use super::paths::{child, plain_id};
use super::report::{parse, Report, MAX_BYTES};

/// How many report files one pass reads (newest by file time).
pub const SCAN_CAP: usize = 600;

/// Every readable report in `dir`, newest file first, at most `SCAN_CAP`. Bad files are skipped.
pub fn read_reports(dir: &Path) -> Vec<Report> {
    let Ok(rd) = fs::read_dir(dir) else { return vec![] };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = rd
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let m = e.metadata().ok()?;
            let json = p.extension().is_some_and(|x| x.eq_ignore_ascii_case("json"));
            (m.is_file() && json && m.len() <= MAX_BYTES).then(|| (m.modified().unwrap_or(std::time::UNIX_EPOCH), p))
        })
        .collect();
    files.sort_by_key(|a| std::cmp::Reverse(a.0));
    files.truncate(SCAN_CAP);
    files.into_iter().filter_map(|(_, p)| fs::read_to_string(p).ok().and_then(|t| parse(&t).ok())).collect()
}

/// The answer already given to an approval, if any ("approve" / "decline").
pub fn answer_of(answers: &Path, id: &str) -> Option<String> {
    if !plain_id(id) { return None; }
    let v: Value = serde_json::from_str(fs::read_to_string(answers.join(format!("{id}.json"))).ok()?.trim_start_matches('\u{feff}')).ok()?;
    v["answer"].as_str().map(String::from)
}

/// Writes `answers\<id>.json` (`{ id, answer, at }`) through a temp file, so the worker never reads half.
pub fn write_answer(answers: &Path, id: &str, answer: &str, at: &str) -> Result<PathBuf, String> {
    if !plain_id(id) { return Err("That item's id isn't valid.".into()); }
    if answer != "approve" && answer != "decline" { return Err("The answer must be approve or decline.".into()); }
    fs::create_dir_all(answers).map_err(|e| format!("Couldn't make the answers folder: {e}"))?;
    let dest = answers.join(format!("{id}.json"));
    let tmp = answers.join(format!(".{id}.json.tmp"));
    let body = serde_json::to_string_pretty(&json!({ "id": id, "answer": answer, "at": at })).unwrap_or_default();
    fs::write(&tmp, body).map_err(|e| format!("Couldn't save the answer: {e}"))?;
    fs::rename(&tmp, &dest).map_err(|e| format!("Couldn't save the answer: {e}"))?;
    Ok(dest)
}

/// Creates the STOP file (`{ at, by }`). Returns true when it was newly made.
pub fn stop(root: &Path, by: &str, at: &str) -> Result<bool, String> {
    fs::create_dir_all(root).map_err(|e| format!("Couldn't reach {}: {e}", root.display()))?;
    let f = root.join("STOP");
    let new = !f.exists();
    fs::write(&f, serde_json::to_string(&json!({ "at": at, "by": by })).unwrap_or_default()).map_err(|e| format!("Couldn't write STOP: {e}"))?;
    Ok(new)
}

/// Deletes the STOP file. Returns true when there was one.
pub fn resume(root: &Path) -> Result<bool, String> {
    let f = root.join("STOP");
    if !f.exists() { return Ok(false); }
    fs::remove_file(&f).map_err(|e| format!("Couldn't remove STOP: {e}"))?;
    Ok(true)
}

/// A JSON object from a small file (status.json, running.json); None when missing, too big or not an object.
pub fn small_json(path: &Path) -> Option<Value> {
    let m = fs::metadata(path).ok()?;
    if !m.is_file() || m.len() > 64 * 1024 { return None; }
    let v: Value = serde_json::from_str(fs::read_to_string(path).ok()?.trim_start_matches('\u{feff}')).ok()?;
    v.is_object().then_some(v)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    /// The folder name (what Rollback sends back).
    pub name: String,
    pub path: String,
    pub has_manifest: bool,
    pub version: Option<String>,
    pub commit: Option<String>,
    pub at: Option<String>,
    pub reason: Option<String>,
    pub size_bytes: Option<u64>,
    pub files: usize,
}

/// Snapshots in the backups folder, newest first (folder names start `YYYY-MM-DD_HHMM`).
pub fn list_backups(dir: &Path) -> Vec<Backup> {
    let Ok(rd) = fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<Backup> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let p = child(dir, &name)?;
            let m = small_json(&p.join("manifest.json"));
            let s = |k: &str| m.as_ref().and_then(|m| m[k].as_str().map(String::from));
            Some(Backup {
                path: p.display().to_string(),
                has_manifest: m.is_some(),
                version: s("version"),
                commit: s("commit"),
                at: s("at"),
                reason: s("reason"),
                size_bytes: m.as_ref().and_then(|m| m["sizeBytes"].as_u64()),
                files: m.as_ref().and_then(|m| m["files"].as_array().map(|a| a.len())).unwrap_or(0),
                name,
            })
        })
        .collect();
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

/// The snapshot folder for Rollback: a plain child of the backups folder that has a manifest.
pub fn snapshot_dir(backups: &Path, name: &str) -> Result<PathBuf, String> {
    let p = child(backups, name).ok_or("That backup name isn't valid.")?;
    if !p.join("manifest.json").is_file() { return Err("That backup has no manifest.json, so it can't be rolled back to.".into()); }
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-auto-files-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn reads_reports_and_skips_junk() {
        let d = tmp();
        fs::write(d.join("a.json"), r#"{"id":"a","at":"2026-12-28T03:00:00Z","kind":"change","title":"A"}"#).unwrap();
        fs::write(d.join("bad.json"), "{").unwrap();
        fs::write(d.join("note.txt"), "x").unwrap();
        fs::write(d.join("big.json"), "x".repeat(MAX_BYTES as usize + 1)).unwrap();
        let r = read_reports(&d);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].id, "a");
        assert!(read_reports(&d.join("missing")).is_empty());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn answers_round_trip_and_refuse_bad_ids() {
        let d = tmp().join("answers");
        let p = write_answer(&d, "ap-1", "approve", "2026-12-28T03:00:00Z").unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap();
        assert_eq!(v, json!({ "id": "ap-1", "answer": "approve", "at": "2026-12-28T03:00:00Z" }));
        assert_eq!(answer_of(&d, "ap-1").as_deref(), Some("approve"));
        assert_eq!(answer_of(&d, "nope"), None);
        assert!(write_answer(&d, "../x", "approve", "t").is_err());
        assert!(write_answer(&d, "x", "maybe", "t").is_err());
        assert!(!d.join(".ap-1.json.tmp").exists(), "no temp file left");
        fs::remove_dir_all(d.parent().unwrap()).unwrap();
    }

    #[test]
    fn stop_and_resume() {
        let d = tmp();
        assert!(stop(&d, "button", "t").unwrap());
        assert!(!stop(&d, "voice", "t").unwrap(), "already stopped");
        assert!(d.join("STOP").is_file());
        assert!(resume(&d).unwrap());
        assert!(!resume(&d).unwrap());
        assert!(!d.join("STOP").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn lists_backups_newest_first_and_checks_rollback_names() {
        let d = tmp();
        let a = d.join("2026-12-27_0300_5.12.0_daily");
        let b = d.join("2026-12-28_0300_5.12.1_pre-update");
        fs::create_dir_all(&a).unwrap();
        fs::create_dir_all(&b).unwrap();
        fs::create_dir_all(d.join("half")).unwrap();
        fs::write(b.join("manifest.json"), r#"{"version":"5.12.1","commit":"abc","at":"2026-12-28T03:00:00Z","reason":"pre-update","sizeBytes":1234,"files":["a","b"]}"#).unwrap();
        fs::write(a.join("manifest.json"), "\u{feff}{\"version\":\"5.12.0\",\"reason\":\"daily\",\"files\":[]}").unwrap();
        let l = list_backups(&d);
        assert_eq!(l.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["half", "2026-12-28_0300_5.12.1_pre-update", "2026-12-27_0300_5.12.0_daily"]);
        assert!(!l[0].has_manifest);
        assert_eq!((l[1].size_bytes, l[1].files, l[1].version.as_deref()), (Some(1234), 2, Some("5.12.1")));
        assert_eq!(l[2].version.as_deref(), Some("5.12.0"), "a BOM is fine");
        assert!(snapshot_dir(&d, "2026-12-28_0300_5.12.1_pre-update").is_ok());
        assert!(snapshot_dir(&d, "half").is_err(), "no manifest");
        assert!(snapshot_dir(&d, "..").is_err());
        assert!(snapshot_dir(&d, &format!("..{}x", std::path::MAIN_SEPARATOR)).is_err());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn small_json_only_objects() {
        let d = tmp();
        fs::write(d.join("s.json"), r#"{"state":"working","task":"Fix voice"}"#).unwrap();
        fs::write(d.join("arr.json"), "[1]").unwrap();
        assert_eq!(small_json(&d.join("s.json")).unwrap()["state"], "working");
        assert!(small_json(&d.join("arr.json")).is_none());
        assert!(small_json(&d.join("none.json")).is_none());
        fs::remove_dir_all(&d).unwrap();
    }
}
