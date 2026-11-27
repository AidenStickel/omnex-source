//! Context builder pieces shared by the gateway: the system prompt and
//! project-level restrictions.
//! 4.2: project instructions + project memories.
//! 4.3: global memories, memory permissions, conversation summary and
//!      knowledge-base excerpts.

use crate::error::AppResult;
use crate::projects::Memory;
use crate::providers::Kind;
use crate::storage::Db;

/// Memories a model may see: "off" never, "local" only for local/mock models.
pub fn allowed(m: &Memory, kind: Kind) -> bool {
    match m.access.as_str() {
        "all" => true,
        "local" => kind != Kind::Cloud,
        _ => false,
    }
}

/// System prompt for a conversation, or None when there is nothing to add.
pub fn system_prompt(db: &Db, conversation_id: &str, kind: Kind) -> AppResult<Option<String>> {
    let project = if conversation_id.is_empty() { None } else { db.project_of_conversation(conversation_id)? };
    let mut parts: Vec<String> = Vec::new();
    if let Some(p) = &project
        && !p.instructions.trim().is_empty()
    {
        parts.push(format!("Project \"{}\" instructions:\n{}", p.name, p.instructions.trim()));
    }
    let memories: Vec<Memory> = db
        .memories(project.as_ref().map(|p| p.id.as_str()), true)?
        .into_iter()
        .filter(|m| allowed(m, kind))
        .collect();
    if !memories.is_empty() {
        let lines: Vec<String> = memories
            .iter()
            .map(|m| format!("- [{}{}] {}", if m.project_id.is_none() { "global " } else { "" }, m.kind, m.content))
            .collect();
        parts.push(format!("Remembered context (approved by the user):\n{}", lines.join("\n")));
    }
    Ok(if parts.is_empty() { None } else { Some(parts.join("\n\n")) })
}

/// True when the conversation's project only allows local models (70).
pub fn project_offline_only(db: &Db, conversation_id: &str) -> AppResult<bool> {
    if conversation_id.is_empty() {
        return Ok(false);
    }
    Ok(db.project_of_conversation(conversation_id)?.is_some_and(|p| p.offline_only))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_permissions_by_kind() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("P").unwrap();
        db.memory_upsert(None, Some(&p.id), "decision", "shared fact", "all", None).unwrap();
        db.memory_upsert(None, Some(&p.id), "note", "local secret", "local", None).unwrap();
        db.memory_upsert(None, Some(&p.id), "note", "never send", "off", None).unwrap();
        let c = db.conversation_create_in(&p.id, "mock", "mock-claude-style").unwrap();
        let local = system_prompt(&db, &c.id, Kind::Local).unwrap().unwrap();
        let cloud = system_prompt(&db, &c.id, Kind::Cloud).unwrap().unwrap();
        assert!(local.contains("shared fact") && local.contains("local secret") && !local.contains("never send"));
        assert!(cloud.contains("shared fact") && !cloud.contains("local secret"));
        assert!(system_prompt(&db, "", Kind::Cloud).unwrap().is_none());
    }
}
