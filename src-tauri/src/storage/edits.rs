//! 5.8: answer versions, edits and per-chat options.

use super::*;

impl Db {
    // ---------- 5.8: versions, edits, per-chat options ----------

    /// Earlier answers in a conversation, oldest first.
    pub fn message_versions(&self, conversation_id: &str) -> AppResult<Vec<MessageVersion>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT id, anchor_id, content, provider_id, model, created_at FROM message_versions WHERE conversation_id = ?1 ORDER BY created_at, rowid")?;
        let rows = st
            .query_map([conversation_id], |r| Ok(MessageVersion { id: r.get(0)?, anchor_id: r.get(1)?, content: r.get(2)?, provider_id: r.get(3)?, model: r.get(4)?, created_at: r.get(5)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Edits one of your messages: its old answer is kept as a version, everything after it is removed,
    /// and the text is replaced. The caller then asks for a new answer (regenerate).
    /// 5.12 (CHAT-01): when more than the one answer right after it would be removed, the edit is refused
    /// with `EDIT_REMOVES_LATER: <n>` unless `confirmed_removed` is that count (the person agreed).
    pub fn message_edit(&self, conversation_id: &str, message_id: &str, content: &str, confirmed_removed: Option<i64>) -> AppResult<()> {
        let content = content.trim();
        if content.is_empty() {
            return Err(AppError::Invalid("The message can't be empty.".into()));
        }
        let mut c = self.conn();
        let tx = c.transaction()?;
        let (role, created, rowid): (String, i64, i64) = tx
            .query_row("SELECT role, created_at, rowid FROM messages WHERE id = ?1 AND conversation_id = ?2", [message_id, conversation_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?
            .ok_or_else(|| AppError::Invalid("That message is gone.".into()))?;
        if role != "user" {
            return Err(AppError::Invalid("Only your own messages can be edited.".into()));
        }
        let next: Option<(String, String)> = tx
            .query_row(
                "SELECT id, role FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) AND role != 'system' ORDER BY created_at, rowid LIMIT 1",
                params![conversation_id, created, rowid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let later: i64 = tx.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) AND role != 'system'",
            params![conversation_id, created, rowid],
            |r| r.get(0),
        )?;
        let kept_as_version = matches!(&next, Some((_, r)) if r == "assistant") as i64;
        if later > kept_as_version && confirmed_removed != Some(later) {
            return Err(AppError::Invalid(format!("EDIT_REMOVES_LATER: {later}")));
        }
        if let Some((id, role)) = next
            && role == "assistant"
        {
            keep_version(&tx, conversation_id, &id)?;
        }
        // 5.12 (CORE-10): files attached to the removed messages go with them.
        let paths = attachment_paths(&tx, "WHERE m.conversation_id = ?1 AND (m.created_at > ?2 OR (m.created_at = ?2 AND m.rowid > ?3))", params![conversation_id, created, rowid])?;
        tx.execute("DELETE FROM messages WHERE conversation_id = ?1 AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3))", params![conversation_id, created, rowid])?;
        tx.execute("UPDATE messages SET content = ?1 WHERE id = ?2", params![content, message_id])?;
        tx.execute("UPDATE conversations SET updated_at = ?1 WHERE id = ?2", params![now_ms(), conversation_id])?;
        tx.commit()?;
        drop(c);
        crate::attachments::remove_files(&paths);
        Ok(())
    }

    /// Makes an earlier answer the current one again (the current one becomes that version).
    pub fn version_restore(&self, conversation_id: &str, version_id: &str) -> AppResult<()> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let (anchor, content, provider, model): (String, String, Option<String>, Option<String>) = tx
            .query_row("SELECT anchor_id, content, provider_id, model FROM message_versions WHERE id = ?1 AND conversation_id = ?2", [version_id, conversation_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .optional()?
            .ok_or_else(|| AppError::Invalid("That version is gone.".into()))?;
        let (created, rowid): (i64, i64) = tx.query_row("SELECT created_at, rowid FROM messages WHERE id = ?1", [&anchor], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let current: Option<(String, String, Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT id, content, provider_id, model FROM messages WHERE conversation_id = ?1 AND role = 'assistant' AND (created_at > ?2 OR (created_at = ?2 AND rowid > ?3)) ORDER BY created_at, rowid LIMIT 1",
                params![conversation_id, created, rowid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((cur_id, cur_content, cur_provider, cur_model)) = current else {
            return Err(AppError::Invalid("There's no answer to swap with.".into()));
        };
        tx.execute("UPDATE message_versions SET content = ?1, provider_id = ?2, model = ?3 WHERE id = ?4", params![cur_content, cur_provider, cur_model, version_id])?;
        tx.execute("UPDATE messages SET content = ?1, provider_id = ?2, model = ?3, status = 'complete', error = NULL WHERE id = ?4", params![content, provider, model, cur_id])?;
        tx.commit()?;
        Ok(())
    }

    /// Per-chat options (5.8): temporary, About you off, thinking level.
    pub fn conversation_options(&self, id: &str, temporary: Option<bool>, about_off: Option<bool>, thinking: Option<&str>) -> AppResult<()> {
        let c = self.conn();
        if let Some(v) = temporary {
            c.execute("UPDATE conversations SET temporary = ?1 WHERE id = ?2", params![v as i64, id])?;
        }
        if let Some(v) = about_off {
            c.execute("UPDATE conversations SET about_off = ?1 WHERE id = ?2", params![v as i64, id])?;
        }
        if let Some(v) = thinking {
            if !["", "off", "low", "medium", "high"].contains(&v) {
                return Err(AppError::Invalid("Unknown thinking level.".into()));
            }
            c.execute("UPDATE conversations SET thinking = ?1 WHERE id = ?2", params![v, id])?;
        }
        Ok(())
    }

    /// (temporary, about_off, thinking) for one chat; defaults for unknown or empty ids.
    pub fn conversation_flags(&self, id: &str) -> AppResult<(bool, bool, String)> {
        if id.is_empty() {
            return Ok((false, false, String::new()));
        }
        Ok(self
            .conn()
            .query_row("SELECT temporary, about_off, thinking FROM conversations WHERE id = ?1", [id], |r| Ok((r.get::<_, i64>(0)? != 0, r.get::<_, i64>(1)? != 0, r.get::<_, String>(2)?)))
            .optional()?
            .unwrap_or((false, false, String::new())))
    }

    /// Temporary chats are removed when Omnex starts and when you leave them.
    /// 5.12 (CORE-10): their attachment files are deleted too ("never kept" includes pasted pictures).
    pub fn purge_temporary(&self, keep: Option<&str>) -> AppResult<usize> {
        let (n, paths) = {
            let mut c = self.conn();
            let tx = c.transaction()?;
            let keep = keep.unwrap_or("");
            let paths = attachment_paths(&tx, "JOIN conversations tc ON tc.id = m.conversation_id WHERE tc.temporary = 1 AND tc.id != ?1", [keep])?;
            let n = tx.execute("DELETE FROM conversations WHERE temporary = 1 AND id != ?1", [keep])?;
            tx.commit()?;
            (n, paths)
        };
        crate::attachments::remove_files(&paths);
        Ok(n)
    }
}
