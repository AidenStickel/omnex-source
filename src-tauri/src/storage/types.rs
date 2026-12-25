//! Rows the database hands out: conversations, messages, versions, attachments, audit events, usage.

use super::*;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub provider_id: String,
    pub model: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub message_count: i64,
    pub parent_id: Option<String>,
    pub actions_enabled: bool,
    pub cli_session_id: Option<String>,
    /// 5.8 (N57): never kept after you leave it, never synced or remembered.
    pub temporary: bool,
    /// 5.8 (N53): About you is not sent in this chat.
    pub about_off: bool,
    /// 5.8 (N55): "", "off", "low", "medium" or "high" ("" = the model's default).
    pub thinking: String,
    /// 5.9 (N92): folder name ("" = none), tags and archive.
    pub folder: String,
    pub tags: Vec<String>,
    pub archived: bool,
    /// 5.11: where a synced chat comes from ("web:claude:<id>", "web:chatgpt:<id>", "claude-code:<id>", "codex:<id>").
    pub source: Option<String>,
    /// 5.11: the original chat's address, and when live sync last changed it.
    pub sync_url: Option<String>,
    pub synced_at: Option<i64>,
}

/// 5.8 (N56): an earlier answer to the same message, kept when you retry or edit.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MessageVersion {
    pub id: String,
    /// The user message this answered.
    pub anchor_id: String,
    pub content: String,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub created_at: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub status: String,
    pub error: Option<String>,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub created_at: i64,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    pub cost_usd: Option<f64>,
    pub attachments: Vec<crate::attachments::AttachmentInfo>,
    /// 5.8.4: what the AI thought before answering, when the model shares it.
    pub reasoning: Option<String>,
    /// 5.11: where the message was written ("claude", "chatgpt", "claude-code", "codex"; None = in Omnex).
    pub origin: Option<String>,
}

impl Message {
    pub(super) fn blank(conversation_id: &str, role: &str, content: &str, status: &str, created_at: i64) -> Self {
        Message {
            id: new_id(),
            conversation_id: conversation_id.into(),
            role: role.into(),
            content: content.into(),
            status: status.into(),
            error: None,
            provider_id: None,
            model: None,
            created_at,
            input_tokens: None,
            output_tokens: None,
            cost_usd: None,
            attachments: vec![],
            reasoning: None,
            origin: None,
        }
    }
}

/// Rows written when a chat exchange starts.
pub struct Exchange {
    /// Model-switch notice and/or the user message, in order.
    pub before: Vec<Message>,
    pub assistant: Message,
}

/// Attachment row with its storage path (backend only).
pub struct AttachmentRow {
    pub info: crate::attachments::AttachmentInfo,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub id: i64,
    pub kind: String,
    pub detail: String,
    pub created_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbInfo {
    pub path: String,
    pub schema_version: i64,
    pub latest_schema_version: i64,
    pub size_bytes: u64,
    pub conversations: i64,
    pub messages: i64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRow {
    pub provider_id: String,
    pub model: String,
    pub kind: String,
    pub requests: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
}
