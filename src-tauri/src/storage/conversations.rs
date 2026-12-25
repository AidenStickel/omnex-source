//! Conversations: list, create, rename, switch model, delete.

use super::*;

impl Db {
    // ---------- conversations ----------

    pub fn conversations(&self) -> AppResult<Vec<Conversation>> {
        self.conversation_rows("", [])
    }

    /// 5.12 (CORE-31): `filter` is a WHERE clause over `conversations c` ("" = every chat).
    fn conversation_rows<P: rusqlite::Params>(&self, filter: &str, p: P) -> AppResult<Vec<Conversation>> {
        let c = self.conn();
        let mut st = c.prepare(&format!(
            "SELECT c.id, c.project_id, c.title, c.provider_id, c.model, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role != 'system'),
                    c.parent_id, c.actions_enabled, c.cli_session_id, c.temporary, c.about_off, c.thinking,
                    c.folder, c.tags, c.archived, c.source, c.sync_url, c.synced_at
             FROM conversations c {filter} ORDER BY c.updated_at DESC"
        ))?;
        let rows = st
            .query_map(p, |r| {
                Ok(Conversation {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    title: r.get(2)?,
                    provider_id: r.get(3)?,
                    model: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                    message_count: r.get(7)?,
                    parent_id: r.get(8)?,
                    actions_enabled: r.get::<_, i64>(9)? != 0,
                    cli_session_id: r.get(10)?,
                    temporary: r.get::<_, i64>(11)? != 0,
                    about_off: r.get::<_, i64>(12)? != 0,
                    thinking: r.get(13)?,
                    folder: r.get(14)?,
                    tags: serde_json::from_str(&r.get::<_, String>(15)?).unwrap_or_default(),
                    archived: r.get::<_, i64>(16)? != 0,
                    source: r.get(17)?,
                    sync_url: r.get(18)?,
                    synced_at: r.get(19)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// 5.12 (CORE-31): one row by id, instead of loading and counting every chat.
    pub fn conversation(&self, id: &str) -> AppResult<Conversation> {
        self.conversation_rows("WHERE c.id = ?1", [id])?
            .into_iter()
            .next()
            .ok_or_else(|| AppError::NotFound("conversation".into()))
    }

    #[cfg(test)]
    pub fn conversation_create(&self, provider_id: &str, model: &str) -> AppResult<Conversation> {
        self.conversation_create_in("default", provider_id, model)
    }

    pub fn conversation_create_in(&self, project_id: &str, provider_id: &str, model: &str) -> AppResult<Conversation> {
        self.conversation_create_opts(project_id, provider_id, model, false)
    }

    /// 5.8 (N57): `temporary` chats are created with the flag set, so the sync triggers never queue them.
    pub fn conversation_create_opts(&self, project_id: &str, provider_id: &str, model: &str, temporary: bool) -> AppResult<Conversation> {
        let id = new_id();
        let now = now_ms();
        let n = self.conn().execute(
            "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, temporary)
             SELECT ?1, p.id, ?6, ?2, ?3, ?4, ?4, ?7 FROM projects p WHERE p.id = ?5",
            params![id, provider_id, model, now, project_id, if temporary { "Temporary chat" } else { "New conversation" }, temporary as i64],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("project".into()));
        }
        self.audit("conversation.create", &id)?;
        self.conversation(&id)
    }

    pub fn conversation_rename(&self, id: &str, title: &str) -> AppResult<()> {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 200 {
            return Err(AppError::Invalid("Title must be 1-200 characters.".into()));
        }
        let n = self.conn().execute(
            "UPDATE conversations SET title = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, title, now_ms()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        Ok(())
    }

    pub fn conversation_set_model(&self, id: &str, provider_id: &str, model: &str) -> AppResult<()> {
        self.conn().execute(
            "UPDATE conversations SET provider_id = ?2, model = ?3 WHERE id = ?1",
            params![id, provider_id, model],
        )?;
        Ok(())
    }

    /// Deletes a conversation and (via ON DELETE CASCADE) all its messages and
    /// attachment rows, in one transaction. Returns (messages removed, attachment
    /// file paths) so the caller can delete the files after the commit.
    pub fn conversation_delete(&self, id: &str) -> AppResult<(i64, Vec<String>)> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM messages WHERE conversation_id = ?1", [id], |r| r.get(0))?;
        let paths = attachment_paths(&tx, "WHERE m.conversation_id = ?1", [id])?;
        let n = tx.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete', ?1, ?2)",
            params![format!("{id} ({count} messages)"), now_ms()],
        )?;
        tx.commit()?;
        Ok((count, paths))
    }

    pub fn conversations_delete_all(&self) -> AppResult<(i64, Vec<String>)> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let paths = attachment_paths(&tx, "", [])?;
        let n = tx.execute("DELETE FROM conversations", [])? as i64;
        tx.execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.delete_all', ?1, ?2)",
            params![format!("{n} conversations"), now_ms()],
        )?;
        tx.commit()?;
        Ok((n, paths))
    }
}
