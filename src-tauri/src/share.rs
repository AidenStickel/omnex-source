//! 5.9: share a chat by link and publish artifacts. The link itself carries the content
//! (compressed into the part after '#', which browsers never send to a server), so nothing is
//! uploaded or stored: the download site's s.html page unpacks it. Links can't be revoked.
//! This module brings a shared chat back into Omnex ("open a shared link").

use serde::Deserialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::portability::{ImportResult, ImportedConversation, ImportedMessage};
use crate::storage::{now_ms, Db};

#[derive(Deserialize)]
pub struct SharedMessage {
    pub role: String,
    pub text: String,
    pub model: Option<String>,
}

/// A short stable id for a shared link, so opening it twice doesn't import it twice.
pub fn link_key(link_hash: &str) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    link_hash.hash(&mut h);
    format!("shared:{:016x}", h.finish())
}

/// Imports a shared chat (already unpacked by the app) as a new conversation.
#[tauri::command]
pub fn conversation_import_shared(db: State<'_, Db>, project_id: Option<String>, title: String, messages: Vec<SharedMessage>, link_hash: String) -> AppResult<ImportResult> {
    if messages.is_empty() || messages.len() > 2_000 {
        return Err(AppError::Invalid("That shared chat has no messages.".into()));
    }
    let now = now_ms();
    let conv = ImportedConversation {
        source: link_key(&link_hash),
        title: format!("{} (shared)", title.trim().chars().take(180).collect::<String>()),
        created_at: now,
        messages: messages
            .into_iter()
            .filter(|m| m.role == "user" || m.role == "assistant")
            .enumerate()
            .map(|(i, m)| ImportedMessage { role: m.role, text: m.text.chars().take(200_000).collect(), created_at: now + i as i64, model: m.model })
            .collect(),
    };
    db.import_conversations(project_id.as_deref().unwrap_or("default"), "Shared", &[conv])
}

#[cfg(test)]
mod tests {
    #[test]
    fn same_link_same_key() {
        assert_eq!(super::link_key("abc"), super::link_key("abc"));
        assert_ne!(super::link_key("abc"), super::link_key("abd"));
        assert!(super::link_key("x").starts_with("shared:"));
    }
}
