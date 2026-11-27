//! Context builder pieces shared by the gateway: the system prompt and
//! project-level restrictions. Release 4.2 adds project instructions;
//! release 4.3 adds memories, summaries and knowledge-base excerpts.

use crate::error::AppResult;
use crate::providers::Kind;
use crate::storage::Db;

/// System prompt for a conversation, or None when there is nothing to add.
pub fn system_prompt(_db: &Db, _conversation_id: &str, _kind: Kind) -> AppResult<Option<String>> {
    Ok(None)
}

/// True when the conversation's project only allows local models (4.3).
pub fn project_offline_only(_db: &Db, _conversation_id: &str) -> AppResult<bool> {
    Ok(false)
}
