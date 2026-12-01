//! 5.8 (N105): one memory for every AI. With your OK, Omnex writes About you and your global memories
//! (those allowed for cloud AIs) into Claude Code's CLAUDE.md and Codex's AGENTS.md, for this computer's
//! sign-in and every saved account, between marker lines. Everything outside the markers stays yours,
//! and Remove takes the block out again.
use crate::{error::AppResult, providers::Kind, storage::Db};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::State;

const START: &str = "<!-- omnex:start (managed by Omnex: edit About you and Memory in Omnex) -->";
const END: &str = "<!-- omnex:end -->";

/// The block Omnex keeps in the files (None when there's nothing to share).
pub fn block(db: &Db) -> AppResult<Option<String>> {
    let mut lines: Vec<String> = Vec::new();
    if db.setting_get("profile.aboutOn")?.as_deref() != Some("0")
        && let Some(a) = db.setting_get("profile.aboutYou")?.filter(|s| !s.trim().is_empty())
    {
        lines.push("## About me".into());
        lines.push(a.trim().to_string());
    }
    let mems: Vec<String> = db.memories(None, true)?.into_iter().filter(|m| m.project_id.is_none() && crate::context::allowed(m, Kind::Cloud)).map(|m| format!("- {}", m.content.trim())).collect();
    if !mems.is_empty() {
        if !lines.is_empty() { lines.push(String::new()); }
        lines.push("## Things to remember".into());
        lines.extend(mems);
    }
    Ok(if lines.is_empty() { None } else { Some(format!("{START}\n{}\n{END}", lines.join("\n"))) })
}

/// `text` with Omnex's block replaced, added at the end, or removed (block = None).
pub fn merge(text: &str, block: Option<&str>) -> String {
    let (before, after) = match (text.find(START), text.find(END)) {
        (Some(s), Some(e)) if e > s => (&text[..s], &text[e + END.len()..]),
        _ => (text, ""),
    };
    let rest = format!("{}{}", before.trim_end(), after.trim_start_matches(['\r', '\n']).trim_end());
    match block {
        Some(b) if rest.trim().is_empty() => format!("{b}\n"),
        Some(b) => format!("{}\n\n{b}\n", rest.trim_end()),
        None if rest.trim().is_empty() => String::new(),
        None => format!("{}\n", rest.trim_end()),
    }
}

fn files(db: &Db) -> Vec<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default();
    let mut v = vec![home.join(".claude").join("CLAUDE.md"), home.join(".codex").join("AGENTS.md")];
    for (a, dir) in crate::accounts::cli_profiles(db).unwrap_or_default() {
        v.push(dir.join(if a.provider == "claude-cli" { "CLAUDE.md" } else { "AGENTS.md" }));
    }
    v
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedMemoryStatus {
    /// Files that hold Omnex's block now.
    pub synced: Vec<String>,
    /// Files that would get it.
    pub targets: Vec<String>,
    pub preview: Option<String>,
}

fn write(path: &Path, block: Option<&str>) -> AppResult<bool> {
    let cur = std::fs::read_to_string(path).unwrap_or_default();
    let next = merge(&cur, block);
    if next == cur { return Ok(false); }
    if !path.parent().is_some_and(|p| p.is_dir()) { return Ok(false); } // that AI isn't installed for this account
    if !cur.is_empty() { let _ = std::fs::copy(path, path.with_extension("md.omnex-backup")); }
    if next.is_empty() { let _ = std::fs::remove_file(path); } else { std::fs::write(path, next)?; }
    Ok(true)
}

/// Where the shared memory is (and would go), plus a preview.
#[tauri::command]
pub fn shared_memory_status(db: State<'_, Db>) -> AppResult<SharedMemoryStatus> {
    let fs = files(&db);
    Ok(SharedMemoryStatus {
        synced: fs.iter().filter(|p| std::fs::read_to_string(p).is_ok_and(|t| t.contains(START))).map(|p| p.display().to_string()).collect(),
        targets: fs.iter().filter(|p| p.parent().is_some_and(|d| d.is_dir())).map(|p| p.display().to_string()).collect(),
        preview: block(&db)?,
    })
}

/// Writes (on = true) or removes Omnex's block in every CLAUDE.md / AGENTS.md. Returns how many files changed.
#[tauri::command]
pub fn shared_memory_sync(db: State<'_, Db>, on: bool) -> AppResult<usize> {
    let b = if on { block(&db)? } else { None };
    let mut n = 0;
    for p in files(&db) {
        if write(&p, b.as_deref())? { n += 1; }
    }
    db.setting_set("device.sharedMemory", if on { "1" } else { "0" })?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_only_inside_the_markers() {
        let b = format!("{START}\n## About me\nhi\n{END}");
        assert_eq!(merge("", Some(&b)), format!("{b}\n"));
        let mine = "# My rules\nUse tabs.\n";
        let with = merge(mine, Some(&b));
        assert!(with.starts_with("# My rules\nUse tabs.\n\n") && with.contains("## About me"));
        let b2 = b.replace("hi", "hello");
        let updated = merge(&with, Some(&b2));
        assert!(updated.contains("hello") && !updated.contains("\nhi\n") && updated.matches(START).count() == 1);
        assert_eq!(merge(&updated, None), mine, "removing gives the file back as it was");
        assert_eq!(merge(&b, None), "");
    }

    #[test]
    fn block_has_about_you_and_shareable_memories() {
        let db = Db::open_in_memory().unwrap();
        assert!(block(&db).unwrap().is_none());
        db.setting_set("profile.aboutYou", "I build Omnex.").unwrap();
        let b = block(&db).unwrap().unwrap();
        assert!(b.contains("I build Omnex.") && b.starts_with(START) && b.ends_with(END));
    }
}
