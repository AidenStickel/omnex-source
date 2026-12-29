//! Voice Studio export: consistent file names, the manifest JSON, subtitles (SRT and WebVTT) and the
//! path checks that keep a Godot export inside the chosen project folder.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Common accented Latin letters → plain ones ("é" → "e"), so names stay readable.
fn fold(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' => 'a',
        'ç' | 'ć' | 'č' => 'c',
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ę' => 'e',
        'ì' | 'í' | 'î' | 'ï' | 'ī' => 'i',
        'ñ' | 'ń' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' => 'o',
        'ù' | 'ú' | 'û' | 'ü' | 'ū' => 'u',
        'ý' | 'ÿ' => 'y',
        'ß' => 's',
        'ł' => 'l',
        'ž' | 'ź' | 'ż' => 'z',
        'š' | 'ś' => 's',
        _ => c,
    }
}

/// Lowercase letters and digits joined by "_", at most `max` characters ("Old Man!" → "old_man").
pub fn safe_part(s: &str, max: usize) -> String {
    let mut out = String::new();
    let mut sep = false;
    for c in s.chars().flat_map(char::to_lowercase).map(fold) {
        if c.is_ascii_alphanumeric() {
            if sep && !out.is_empty() {
                out.push('_');
            }
            out.push(c);
            sep = false;
        } else {
            sep = true;
        }
        if out.len() >= max {
            break;
        }
    }
    out.trim_end_matches('_').to_string()
}

/// Text without emotion tags and stage directions (for names and subtitles).
pub fn plain_text(s: &str) -> String {
    let re_tag = regex::Regex::new(r"<[a-z]{2,12}>").expect("tag regex");
    let re_act = regex::Regex::new(r"\*[^*]{1,60}\*").expect("action regex");
    let t = re_act.replace_all(&re_tag.replace_all(s, " "), " ").to_string();
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// "003_shopkeeper_greeting_01.ogg": number, character, the game's key (or the first words), extension.
pub fn line_file_name(index: usize, total: usize, character: &str, key: Option<&str>, text: &str, ext: &str) -> String {
    let width = total.max(1).to_string().len().max(3);
    let who = Some(safe_part(character, 24)).filter(|s| !s.is_empty()).unwrap_or_else(|| "line".into());
    let what = match key.map(|k| safe_part(k, 40)).filter(|k| !k.is_empty()) {
        Some(k) => k,
        None => {
            let words: Vec<String> = plain_text(text).split_whitespace().take(4).map(|w| safe_part(w, 12)).filter(|w| !w.is_empty()).collect();
            if words.is_empty() { "line".into() } else { words.join("_") }
        }
    };
    format!("{index:0width$}_{who}_{what}.{ext}")
}

/// A relative folder inside a root: no absolute paths, drive letters, "..", or links out of the root.
pub fn resolve_inside(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = rel.trim().replace('\\', "/");
    let rel = rel.strip_prefix("res://").unwrap_or(&rel).trim_end_matches('/');
    if rel.contains(':') || rel.starts_with('/') {
        return Err("Use a folder inside the project, like res://audio/dialogue.".into());
    }
    let mut out = root.to_path_buf();
    for c in Path::new(rel).components() {
        match c {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => return Err("That folder points outside the project. Use a folder inside it, like res://audio/dialogue.".into()),
        }
    }
    // Links: the deepest folder that exists must still be inside the real project folder.
    let real_root = root.canonicalize().map_err(|_| format!("The folder {} doesn't exist.", root.display()))?;
    let mut probe = out.clone();
    while !probe.exists() {
        if !probe.pop() {
            break;
        }
    }
    let real = probe.canonicalize().map_err(|e| e.to_string())?;
    if !real.starts_with(&real_root) {
        return Err("That folder leads outside the project (through a link), so nothing was written.".into());
    }
    Ok(out)
}

/// A Godot project's audio folder: the project must have project.godot, and the folder must be inside it.
pub fn godot_target(project: &Path, res_dir: &str) -> Result<PathBuf, String> {
    if !project.join("project.godot").is_file() {
        return Err(format!("{} isn't a Godot project (it has no project.godot).", project.display()));
    }
    resolve_inside(project, if res_dir.trim().is_empty() { "res://audio/dialogue" } else { res_dir })
}

/// "res://audio/dialogue/001_x.ogg" for a file in a Godot project.
pub fn res_path(project: &Path, file: &Path) -> Option<String> {
    let rel = file.strip_prefix(project).ok()?;
    let parts: Vec<String> = rel.components().filter_map(|c| match c { Component::Normal(p) => Some(p.to_string_lossy().into_owned()), _ => None }).collect();
    Some(format!("res://{}", parts.join("/")))
}

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestLine {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub character: String,
    pub text: String,
    pub file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub res_path: Option<String>,
    pub seconds: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitles: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub project: String,
    pub made_with: &'static str,
    pub created_at: String,
    pub format: String,
    pub lines: Vec<ManifestLine>,
}

pub const MANIFEST_NAME: &str = "voice_lines.json";

pub fn manifest(project: &str, format: &str, created_at: &str, lines: Vec<ManifestLine>) -> Manifest {
    Manifest { project: project.to_string(), made_with: "Omnex Voice Studio", created_at: created_at.to_string(), format: format.to_string(), lines }
}

fn stamp(secs: f64, sep: char) -> String {
    let ms = (secs.max(0.0) * 1000.0).round() as u64;
    format!("{:02}:{:02}:{:02}{sep}{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}

pub fn srt_time(secs: f64) -> String {
    stamp(secs, ',')
}

pub fn vtt_time(secs: f64) -> String {
    stamp(secs, '.')
}

#[derive(Clone, Debug, PartialEq)]
pub struct Cue {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

/// One cue per line, back to back with `gap` seconds between them (narration and dialogue tracks).
pub fn sequence_cues(lines: &[(String, f64)], gap: f64) -> Vec<Cue> {
    let mut t = 0.0;
    let mut out = Vec::new();
    for (text, secs) in lines {
        out.push(Cue { start: t, end: t + secs.max(0.0), text: plain_text(text) });
        t += secs.max(0.0) + gap.max(0.0);
    }
    out
}

pub fn srt(cues: &[Cue]) -> String {
    cues.iter().enumerate().map(|(i, c)| format!("{}\n{} --> {}\n{}\n", i + 1, srt_time(c.start), srt_time(c.end), c.text)).collect::<Vec<_>>().join("\n")
}

pub fn vtt(cues: &[Cue]) -> String {
    let body: Vec<String> = cues.iter().map(|c| format!("{} --> {}\n{}\n", vtt_time(c.start), vtt_time(c.end), c.text)).collect();
    format!("WEBVTT\n\n{}", body.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-vs-export-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn names_are_numbered_safe_and_consistent() {
        assert_eq!(line_file_name(3, 40, "Shopkeeper", Some("greet_01"), "Welcome!", "ogg"), "003_shopkeeper_greet_01.ogg");
        assert_eq!(line_file_name(12, 1500, "Old Man!", None, "<sigh> Well, well... the hero returns.", "wav"), "0012_old_man_well_well_the_hero.wav");
        assert_eq!(line_file_name(1, 1, "", None, "!!!", "mp3"), "001_line_line.mp3");
        assert_eq!(line_file_name(1, 1, "../../etc", Some("..\\x"), "hi", "wav"), "001_etc_x.wav");
        assert_eq!(safe_part("Ünïcode Név", 40), "unicode_nev");
    }

    #[test]
    fn plain_text_drops_tags_and_actions() {
        assert_eq!(plain_text("<laugh> Ha! *wipes tear* Good one."), "Ha! Good one.");
    }

    #[test]
    fn subtitle_times_and_files() {
        assert_eq!(srt_time(3723.5), "01:02:03,500");
        assert_eq!(vtt_time(0.04), "00:00:00.040");
        let cues = sequence_cues(&[("<sigh> Hello.".into(), 1.5), ("World.".into(), 2.0)], 0.25);
        assert_eq!(cues[1], Cue { start: 1.75, end: 3.75, text: "World.".into() });
        assert_eq!(cues[0].text, "Hello.");
        let s = srt(&cues);
        assert!(s.starts_with("1\n00:00:00,000 --> 00:00:01,500\nHello.\n\n2\n00:00:01,750 --> 00:00:03,750\nWorld.\n"), "{s}");
        let v = vtt(&cues);
        assert!(v.starts_with("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello.\n"), "{v}");
    }

    #[test]
    fn manifest_lists_every_line() {
        let m = manifest("Kingdom", "ogg", "2026-12-24T10:00:00", vec![ManifestLine { id: "l1".into(), key: Some("greet".into()), character: "Guard".into(), text: "Halt!".into(), file: "001_guard_greet.ogg".into(), res_path: Some("res://audio/dialogue/001_guard_greet.ogg".into()), seconds: 0.8, subtitles: None }]);
        let j = serde_json::to_value(&m).unwrap();
        assert_eq!(j["madeWith"], "Omnex Voice Studio");
        assert_eq!(j["lines"][0]["resPath"], "res://audio/dialogue/001_guard_greet.ogg");
        assert!(j["lines"][0].get("subtitles").is_none());
    }

    #[test]
    fn godot_export_never_leaves_the_project_folder() {
        let p = tmp("godot");
        assert!(godot_target(&p, "res://audio").unwrap_err().contains("project.godot"));
        std::fs::write(p.join("project.godot"), "config_version=5").unwrap();
        assert_eq!(godot_target(&p, "res://audio/dialogue").unwrap(), p.join("audio").join("dialogue"));
        assert_eq!(godot_target(&p, "").unwrap(), p.join("audio").join("dialogue"));
        assert_eq!(godot_target(&p, "audio\\vo").unwrap(), p.join("audio").join("vo"));
        for bad in ["res://../outside", "../../etc", "C:/Windows", "/etc", "res://audio/../../x", "\\\\server\\share"] {
            assert!(godot_target(&p, bad).is_err(), "{bad} was allowed");
        }
        let f = p.join("audio").join("dialogue").join("001_x.ogg");
        assert_eq!(res_path(&p, &f).unwrap(), "res://audio/dialogue/001_x.ogg");
        let _ = std::fs::remove_dir_all(&p);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_out_of_the_project_is_refused() {
        let p = tmp("link");
        let outside = tmp("link-outside");
        std::fs::write(p.join("project.godot"), "").unwrap();
        std::os::unix::fs::symlink(&outside, p.join("audio")).unwrap();
        assert!(godot_target(&p, "res://audio/dialogue").unwrap_err().contains("link"));
        let _ = std::fs::remove_dir_all(&p);
        let _ = std::fs::remove_dir_all(&outside);
    }
}
