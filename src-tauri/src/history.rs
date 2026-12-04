//! 5.9: one history across every AI (N92) and moving a chat to another AI (N93).
//!
//! The History page combines Omnex chats (`conversation_list`) with Claude Code
//! and Codex sessions and imported claude.ai / ChatGPT exports (`handoff_list`).
//! This module adds what those lack: folders, tags and archive for Omnex chats
//! (synced like every other conversation column) and the carry-over brief used
//! to continue an Omnex chat in another AI.

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

const MAX_TAGS: usize = 12;

/// Trims a folder name; "" removes the folder.
pub fn clean_folder(s: &str) -> AppResult<String> {
    let f = s.trim();
    if f.chars().count() > 60 || f.chars().any(char::is_control) {
        return Err(AppError::Invalid("Folder names are up to 60 characters.".into()));
    }
    Ok(f.to_string())
}

/// Lower-case, trimmed, unique tags without '#'.
pub fn clean_tags(tags: &[String]) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().trim_start_matches('#').trim().to_lowercase();
        if t.is_empty() {
            continue;
        }
        if t.chars().count() > 30 || t.chars().any(char::is_control) {
            return Err(AppError::Invalid("Tags are up to 30 characters.".into()));
        }
        if !out.contains(&t) {
            out.push(t);
        }
    }
    if out.len() > MAX_TAGS {
        return Err(AppError::Invalid(format!("At most {MAX_TAGS} tags per chat.")));
    }
    Ok(out)
}

/// Sets a chat's folder, tags and/or archive flag (None leaves a field as it is).
#[tauri::command]
pub fn conversation_organize(app: AppHandle, db: State<'_, Db>, id: String, folder: Option<String>, tags: Option<Vec<String>>, archived: Option<bool>) -> AppResult<()> {
    let folder = folder.map(|f| clean_folder(&f)).transpose()?;
    let tags = tags.map(|t| clean_tags(&t)).transpose()?.map(|t| serde_json::to_string(&t).unwrap_or_else(|_| "[]".into()));
    let n = db.with_conn(|c| {
        Ok(c.execute(
            "UPDATE conversations SET folder = COALESCE(?2, folder), tags = COALESCE(?3, tags), archived = COALESCE(?4, archived), updated_at = updated_at
             WHERE id = ?1",
            params![id, folder, tags, archived.map(|a| a as i64)],
        )?)
    })?;
    if n == 0 {
        return Err(AppError::NotFound("conversation".into()));
    }
    let _ = app.emit(crate::gateway::CONVERSATION_UPDATED, serde_json::json!({ "conversationId": id }));
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
    pub folders: Vec<String>,
    pub tags: Vec<String>,
}

/// Every folder and tag in use, for pickers.
#[tauri::command]
pub fn history_folders(db: State<'_, Db>) -> AppResult<Folders> {
    let convs = db.conversations()?;
    let mut folders: Vec<String> = convs.iter().map(|c| c.folder.clone()).filter(|f| !f.is_empty()).collect();
    folders.sort_by_key(|f| f.to_lowercase());
    folders.dedup();
    let mut tags: Vec<String> = convs.iter().flat_map(|c| c.tags.clone()).collect();
    tags.sort();
    tags.dedup();
    Ok(Folders { folders, tags })
}

/// The carry-over brief for continuing an Omnex chat in another AI (same format as "Continue where you left off").
#[tauri::command]
pub fn chat_brief(db: State<'_, Db>, conversation_id: String) -> AppResult<serde_json::Value> {
    let conv = db.conversation(&conversation_id)?;
    let msgs: Vec<(String, String)> = db
        .messages(&conversation_id)?
        .into_iter()
        .filter(|m| (m.role == "user" || m.role == "assistant") && !m.content.trim().is_empty())
        .map(|m| (m.role, m.content))
        .collect();
    if msgs.is_empty() {
        return Err(AppError::Invalid("That chat has no messages to carry over.".into()));
    }
    let text = crate::handoff::brief("omnex", &conv.title, None, &msgs);
    Ok(serde_json::json!({ "title": conv.title, "text": text, "messages": msgs.len(), "from": conv.provider_id }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_are_tidy() {
        let t = clean_tags(&["#Work".into(), " work ".into(), "".into(), "Ideas".into()]).unwrap();
        assert_eq!(t, vec!["work", "ideas"]);
        assert!(clean_tags(&(0..13).map(|i| format!("t{i}")).collect::<Vec<_>>()).is_err());
        assert!(clean_tags(&["x".repeat(31)]).is_err());
    }

    #[test]
    fn folders_are_tidy() {
        assert_eq!(clean_folder("  Taxes 2026 ").unwrap(), "Taxes 2026");
        assert_eq!(clean_folder("").unwrap(), "");
        assert!(clean_folder(&"f".repeat(61)).is_err());
    }

    #[test]
    fn organizes_a_chat() {
        let dir = std::env::temp_dir().join(format!("omnex-hist-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let db = Db::open(&dir).unwrap();
        let c = db.conversation_create("mock", "mock-echo").unwrap();
        db.with_conn(|x| {
            x.execute("UPDATE conversations SET folder = 'Work', tags = '[\"a\",\"b\"]', archived = 1 WHERE id = ?1", [&c.id])?;
            Ok(())
        })
        .unwrap();
        let got = db.conversation(&c.id).unwrap();
        assert_eq!((got.folder.as_str(), got.tags.clone(), got.archived), ("Work", vec!["a".to_string(), "b".to_string()], true));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
