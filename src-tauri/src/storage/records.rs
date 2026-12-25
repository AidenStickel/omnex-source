//! Provider endpoints and credential references, attachments, audit events and diagnostics.

use super::*;

impl Db {
    // ---------- provider endpoints ----------

    pub fn provider_endpoint(&self, provider_id: &str) -> AppResult<Option<String>> {
        Ok(self
            .conn()
            .query_row("SELECT endpoint FROM providers WHERE id = ?1", [provider_id], |r| r.get::<_, Option<String>>(0))
            .optional()?
            .flatten())
    }

    pub fn provider_set_endpoint(&self, provider_id: &str, endpoint: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO providers (id, endpoint, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET endpoint = excluded.endpoint, updated_at = excluded.updated_at",
            params![provider_id, endpoint, now_ms()],
        )?;
        Ok(())
    }

    // ---------- attachments ----------

    /// A pending (not yet sent) attachment with its path.
    pub fn attachment_pending(&self, id: &str) -> AppResult<Option<AttachmentRow>> {
        Ok(self
            .conn()
            .query_row(
                "SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE id = ?1 AND message_id IS NULL",
                [id],
                |r| {
                    Ok(AttachmentRow {
                        info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                        path: r.get(5)?,
                    })
                },
            )
            .optional()?)
    }

    /// 5.9: any attachment (sent or not) with its path.
    pub fn attachment_get(&self, id: &str) -> AppResult<Option<AttachmentRow>> {
        Ok(self
            .conn()
            .query_row("SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE id = ?1", [id], |r| {
                Ok(AttachmentRow {
                    info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                    path: r.get(5)?,
                })
            })
            .optional()?)
    }

    pub fn attachment_insert(&self, id: &str, name: &str, kind: &str, mime: &str, size: i64, path: &str) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO attachments (id, message_id, name, kind, mime, size_bytes, path, created_at) VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, name, kind, mime, size, path, now_ms()],
        )?;
        Ok(())
    }

    /// Deletes a not-yet-sent attachment row; returns its file path.
    pub fn attachment_discard_pending(&self, id: &str) -> AppResult<Option<String>> {
        let c = self.conn();
        let path: Option<String> = c
            .query_row("SELECT path FROM attachments WHERE id = ?1 AND message_id IS NULL", [id], |r| r.get(0))
            .optional()?;
        if path.is_some() {
            c.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
        }
        Ok(path)
    }

    pub fn attachments_for_message(&self, message_id: &str) -> AppResult<Vec<AttachmentRow>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT id, name, kind, mime, size_bytes, path FROM attachments WHERE message_id = ?1 ORDER BY created_at")?;
        let rows = st
            .query_map([message_id], |r| {
                Ok(AttachmentRow {
                    info: crate::attachments::AttachmentInfo { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, size_bytes: r.get(4)? },
                    path: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Pending attachments older than a day (abandoned drafts) — removed at startup.
    pub fn stale_pending_attachments(&self, older_than_ms: i64) -> AppResult<Vec<String>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT path FROM attachments WHERE message_id IS NULL AND created_at < ?1")?;
        let paths = st.query_map([older_than_ms], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        c.execute("DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?1", [older_than_ms])?;
        Ok(paths)
    }

    /// Any message left 'streaming' by a crash is marked cancelled at startup.
    pub fn recover_interrupted(&self) -> AppResult<usize> {
        Ok(self.conn().execute(
            "UPDATE messages SET status = 'cancelled', error = 'Interrupted (app closed)' WHERE status = 'streaming'",
            [],
        )?)
    }

    // ---------- providers (credential references only) ----------

    pub fn provider_set_credential_ref(&self, provider_id: &str, credential_ref: Option<&str>) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO providers (id, credential_ref, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET credential_ref = excluded.credential_ref, updated_at = excluded.updated_at",
            params![provider_id, credential_ref, now_ms()],
        )?;
        Ok(())
    }

    // ---------- audit ----------

    pub fn audit(&self, kind: &str, detail: &str) -> AppResult<()> {
        self.conn().execute(
            "INSERT INTO audit_events (kind, detail, created_at) VALUES (?1, ?2, ?3)",
            params![kind, crate::security::redact(detail), now_ms()],
        )?;
        Ok(())
    }

    /// 5.12 (CORE-25): deletes audit rows older than `days` and adds how many to the `device.auditPruned` count (this computer only).
    pub fn audit_prune(&self, days: i64) -> AppResult<usize> {
        let cutoff = now_ms() - days * 86_400_000;
        let n = self.conn().execute("DELETE FROM audit_events WHERE created_at < ?1", [cutoff])?;
        if n > 0 {
            let before: usize = self.setting_get("device.auditPruned")?.and_then(|v| v.parse().ok()).unwrap_or(0);
            self.setting_set("device.auditPruned", &(before + n).to_string())?;
        }
        Ok(n)
    }

    pub fn audit_recent(&self, limit: i64) -> AppResult<Vec<AuditEvent>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, kind, detail, created_at FROM audit_events ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = st
            .query_map([limit.clamp(1, 1000)], |r| {
                Ok(AuditEvent { id: r.get(0)?, kind: r.get(1)?, detail: r.get(2)?, created_at: r.get(3)? })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    // ---------- diagnostics ----------

    pub fn info(&self) -> AppResult<DbInfo> {
        let c = self.conn();
        let schema_version: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        let conversations: i64 = c.query_row("SELECT COUNT(*) FROM conversations", [], |r| r.get(0))?;
        let messages: i64 = c.query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))?;
        let size_bytes = std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0);
        Ok(DbInfo {
            path: self.path.display().to_string(),
            schema_version,
            latest_schema_version: MIGRATIONS.len() as i64,
            size_bytes,
            conversations,
            messages,
        })
    }

    pub fn integrity_check(&self) -> AppResult<String> {
        Ok(self.conn().query_row("PRAGMA integrity_check", [], |r| r.get(0))?)
    }
}
