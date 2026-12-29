//! Messages: history, exchanges, streaming updates, usage and regenerate.

use super::*;

impl Db {
    // ---------- messages ----------

    /// 5.8.4: keeps the reasoning shown while the answer streamed.
    pub fn message_set_reasoning(&self, id: &str, reasoning: &str) -> AppResult<()> {
        let text: String = reasoning.chars().take(100_000).collect();
        self.conn().execute("UPDATE messages SET reasoning = ?2 WHERE id = ?1", rusqlite::params![id, text])?;
        Ok(())
    }

    pub fn messages(&self, conversation_id: &str) -> AppResult<Vec<Message>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, conversation_id, role, content, status, error, provider_id, model, created_at,
                    input_tokens, output_tokens, cost_usd, reasoning, origin
             FROM messages WHERE conversation_id = ?1 ORDER BY created_at, rowid",
        )?;
        let mut rows = st
            .query_map([conversation_id], |r| {
                Ok(Message {
                    id: r.get(0)?,
                    conversation_id: r.get(1)?,
                    role: r.get(2)?,
                    content: r.get(3)?,
                    status: r.get(4)?,
                    error: r.get(5)?,
                    provider_id: r.get(6)?,
                    model: r.get(7)?,
                    created_at: r.get(8)?,
                    input_tokens: r.get(9)?,
                    output_tokens: r.get(10)?,
                    cost_usd: r.get(11)?,
                    attachments: vec![],
                    reasoning: r.get(12)?,
                    origin: r.get(13)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut st = c.prepare(
            "SELECT a.id, a.name, a.kind, a.mime, a.size_bytes, a.message_id FROM attachments a
             JOIN messages m ON m.id = a.message_id WHERE m.conversation_id = ?1 ORDER BY a.created_at",
        )?;
        let atts = st
            .query_map([conversation_id], |r| {
                Ok((
                    r.get::<_, String>(5)?,
                    crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (mid, a) in atts {
            if let Some(m) = rows.iter_mut().find(|m| m.id == mid) {
                m.attachments.push(a);
            }
        }
        Ok(rows)
    }

    /// Starts an exchange in one transaction: optional model-switch notice,
    /// the user message (linking pending attachments), and an empty streaming
    /// assistant message. Titles a new conversation from its first prompt.
    pub fn begin_exchange(
        &self,
        conversation_id: &str,
        user_text: Option<&str>,
        attachment_ids: &[String],
        provider_id: &str,
        model: &str,
    ) -> AppResult<Exchange> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let row: Option<(String, String, String)> = tx
            .query_row("SELECT title, provider_id, model FROM conversations WHERE id = ?1", [conversation_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?;
        let (title, prev_provider, prev_model) = row.ok_or_else(|| AppError::NotFound("conversation".into()))?;
        // 5.12.1: new messages always sort after the ones already in the chat, even when two exchanges
        // start in the same millisecond (fast Macs) or the clock steps back.
        let last: i64 = tx.query_row("SELECT COALESCE(MAX(created_at), 0) FROM messages WHERE conversation_id = ?1", [conversation_id], |r| r.get(0))?;
        let now = now_ms().max(last + 1);
        let mut before = Vec::new();

        // Instant Model Switching (42): visible divider when the model changes mid-conversation.
        let prior: i64 = tx.query_row(
            "SELECT COUNT(*) FROM messages WHERE conversation_id = ?1 AND role IN ('user','assistant')",
            [conversation_id],
            |r| r.get(0),
        )?;
        if prior > 0 && (prev_provider != provider_id || prev_model != model) {
            let mut m = Message::blank(
                conversation_id,
                "system",
                &format!("Switched from {prev_model} to {model}. {prior} earlier messages are carried over as context."),
                "complete",
                now,
            );
            m.provider_id = Some(provider_id.into());
            m.model = Some(model.into());
            tx.execute(
                "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at)
                 VALUES (?1, ?2, 'system', ?3, 'complete', ?4, ?5, ?6)",
                params![m.id, conversation_id, m.content, provider_id, model, now],
            )?;
            before.push(m);
        }

        if let Some(text) = user_text {
            let mut m = Message::blank(conversation_id, "user", text, "complete", now + 1);
            tx.execute(
                "INSERT INTO messages (id, conversation_id, role, content, status, created_at)
                 VALUES (?1, ?2, 'user', ?3, 'complete', ?4)",
                params![m.id, conversation_id, text, m.created_at],
            )?;
            for aid in attachment_ids {
                let n = tx.execute("UPDATE attachments SET message_id = ?2 WHERE id = ?1 AND message_id IS NULL", params![aid, m.id])?;
                if n == 0 {
                    return Err(AppError::Invalid("Attachment not found or already sent.".into()));
                }
                let info = tx.query_row(
                    "SELECT id, name, kind, mime, size_bytes FROM attachments WHERE id = ?1",
                    [aid],
                    |r| Ok(crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? }),
                )?;
                m.attachments.push(info);
            }
            if title == "New conversation" {
                let t: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
                let t: String = t.chars().take(60).collect();
                let t = if t.is_empty() { "Attachment".to_string() } else { t };
                tx.execute("UPDATE conversations SET title = ?2 WHERE id = ?1", params![conversation_id, t])?;
            }
            before.push(m);
        }

        let mut assistant = Message::blank(conversation_id, "assistant", "", "streaming", now + 2);
        assistant.provider_id = Some(provider_id.into());
        assistant.model = Some(model.into());
        tx.execute(
            "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at)
             VALUES (?1, ?2, 'assistant', '', 'streaming', ?3, ?4, ?5)",
            params![assistant.id, conversation_id, provider_id, model, assistant.created_at],
        )?;
        tx.execute(
            "UPDATE conversations SET updated_at = ?2, provider_id = ?3, model = ?4 WHERE id = ?1",
            params![conversation_id, now, provider_id, model],
        )?;
        tx.commit()?;
        Ok(Exchange { before, assistant })
    }

    pub fn finish_message(&self, id: &str, content: &str, status: &str, error: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "UPDATE messages SET content = ?2, status = ?3, error = ?4 WHERE id = ?1",
            params![id, content, status, error],
        )?;
        Ok(())
    }

    /// 5.12 (CHAT-12): saves the text of an answer that is still streaming (it stays 'streaming').
    pub fn message_set_partial(&self, id: &str, content: &str) -> AppResult<()> {
        self.conn().execute("UPDATE messages SET content = ?2 WHERE id = ?1 AND status = 'streaming'", params![id, content])?;
        Ok(())
    }

    /// Stores provider-reported usage on the message and in usage_events.
    #[allow(clippy::too_many_arguments)]
    pub fn record_usage(
        &self,
        message_id: &str,
        conversation_id: &str,
        provider_id: &str,
        model: &str,
        kind: &str,
        input_tokens: Option<u64>,
        output_tokens: Option<u64>,
        cost_usd: Option<f64>,
        account: Option<&str>,
    ) -> AppResult<()> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        tx.execute(
            "UPDATE messages SET input_tokens = ?2, output_tokens = ?3, cost_usd = ?4 WHERE id = ?1",
            params![message_id, input_tokens.map(|x| x as i64), output_tokens.map(|x| x as i64), cost_usd],
        )?;
        tx.execute(
            "INSERT INTO usage_events (conversation_id, provider_id, model, kind, input_tokens, output_tokens, cost_usd, priced, created_at, account)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                conversation_id,
                provider_id,
                model,
                kind,
                input_tokens.map(|x| x as i64),
                output_tokens.map(|x| x as i64),
                cost_usd,
                cost_usd.is_some() as i64,
                now_ms(),
                account
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Cloud spend since `since_ms`: (USD, number of cloud requests without a price).
    pub fn month_spend(&self, since_ms: i64) -> AppResult<(f64, i64)> {
        Ok(self.conn().query_row(
            "SELECT COALESCE(SUM(cost_usd), 0), COALESCE(SUM(CASE WHEN priced = 0 AND kind = 'cloud' THEN 1 ELSE 0 END), 0)
             FROM usage_events WHERE created_at >= ?1",
            [since_ms],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    /// Usage totals grouped by provider and model since `since_ms`.
    pub fn usage_by_model(&self, since_ms: i64) -> AppResult<Vec<UsageRow>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT provider_id, model, kind, COUNT(*), COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0), COALESCE(SUM(cost_usd),0)
             FROM usage_events WHERE created_at >= ?1 GROUP BY provider_id, model, kind ORDER BY 7 DESC, 4 DESC",
        )?;
        let rows = st
            .query_map([since_ms], |r| {
                Ok(UsageRow {
                    provider_id: r.get(0)?,
                    model: r.get(1)?,
                    kind: r.get(2)?,
                    requests: r.get(3)?,
                    input_tokens: r.get(4)?,
                    output_tokens: r.get(5)?,
                    cost_usd: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// For regenerate: removes the trailing assistant message and returns the
    /// last user message (whose attachments stay linked for context).
    pub fn pop_last_assistant(&self, conversation_id: &str) -> AppResult<String> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let last: Option<(String, String)> = tx
            .query_row(
                "SELECT id, role FROM messages WHERE conversation_id = ?1 AND role != 'system' ORDER BY created_at DESC, rowid DESC LIMIT 1",
                [conversation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((id, role)) = last
            && role == "assistant"
        {
            keep_version(&tx, conversation_id, &id)?;
            tx.execute("DELETE FROM messages WHERE id = ?1", [id])?;
        }
        let prompt: Option<String> = tx
            .query_row(
                "SELECT content FROM messages WHERE conversation_id = ?1 AND role = 'user' ORDER BY created_at DESC LIMIT 1",
                [conversation_id],
                |r| r.get(0),
            )
            .optional()?;
        tx.commit()?;
        prompt.ok_or_else(|| AppError::Invalid("Nothing to regenerate.".into()))
    }
}
