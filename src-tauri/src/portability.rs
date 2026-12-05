//! Portability (release 4.2): conversation import from ChatGPT and Claude
//! exports (49), project export/restore (40) and project snapshots (68).
//!
//! Every file is chosen in a native dialog opened here, never by a path from
//! the frontend. Imports are parsed and validated completely in memory, then
//! written in one transaction with fresh IDs ("import into a temporary
//! location, validate, then commit", handbook step 5.04).

use std::io::Read;
use std::path::{Path, PathBuf};

use base64::Engine;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

pub const ARCHIVE_FORMAT: &str = "omnex-project";
/// 5.12 (CORE-15): version 2 adds knowledge files, Documents, earlier answers, reasoning and per-chat
/// folder, tags, archive and thinking. Version 1 files still restore.
pub const ARCHIVE_VERSION: u32 = 2;
const MAX_IMPORT_BYTES: u64 = 500 * 1024 * 1024;

// ---------- conversation import ----------

#[derive(Debug, Clone, PartialEq)]
pub struct ImportedMessage {
    pub role: String,
    pub text: String,
    pub created_at: i64,
    pub model: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ImportedConversation {
    pub source: String,
    pub title: String,
    pub created_at: i64,
    pub messages: Vec<ImportedMessage>,
}

fn ts_secs(v: Option<&Value>) -> Option<i64> {
    v.and_then(Value::as_f64).map(|s| (s * 1000.0) as i64)
}

fn ts_iso(v: Option<&Value>) -> Option<i64> {
    v.and_then(Value::as_str)
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp_millis())
}

/// ChatGPT `conversations.json`: follows `current_node` back to the root so
/// only the visible branch is imported.
pub fn parse_chatgpt(v: &Value) -> Vec<ImportedConversation> {
    let mut out = Vec::new();
    for conv in v.as_array().into_iter().flatten() {
        let Some(mapping) = conv.get("mapping").and_then(Value::as_object) else { continue };
        let id = conv.get("id").or_else(|| conv.get("conversation_id")).and_then(Value::as_str).unwrap_or_default();
        let mut node = conv.get("current_node").and_then(Value::as_str).map(str::to_string);
        let mut chain = Vec::new();
        let mut guard = 0;
        while let Some(n) = node {
            guard += 1;
            if guard > 100_000 {
                break;
            }
            let Some(entry) = mapping.get(&n) else { break };
            if let Some(msg) = entry.get("message").filter(|m| !m.is_null()) {
                let role = msg.pointer("/author/role").and_then(Value::as_str).unwrap_or("");
                let parts: Vec<String> = msg
                    .pointer("/content/parts")
                    .and_then(Value::as_array)
                    .map(|ps| ps.iter().filter_map(|p| p.as_str().map(str::to_string)).collect())
                    .unwrap_or_default();
                let text = parts.join("\n").trim().to_string();
                if (role == "user" || role == "assistant") && !text.is_empty() {
                    chain.push(ImportedMessage {
                        role: role.into(),
                        text,
                        created_at: ts_secs(msg.get("create_time")).unwrap_or(0),
                        model: msg.pointer("/metadata/model_slug").and_then(Value::as_str).map(str::to_string),
                    });
                }
            }
            node = entry.get("parent").and_then(Value::as_str).map(str::to_string);
        }
        chain.reverse();
        if chain.is_empty() {
            continue;
        }
        out.push(ImportedConversation {
            source: format!("chatgpt:{id}"),
            title: conv.get("title").and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("Imported ChatGPT chat").to_string(),
            created_at: ts_secs(conv.get("create_time")).unwrap_or_else(now_ms),
            messages: chain,
        });
    }
    out
}

/// Claude `conversations.json` (claude.ai data export).
pub fn parse_claude(v: &Value) -> Vec<ImportedConversation> {
    let mut out = Vec::new();
    for conv in v.as_array().into_iter().flatten() {
        let Some(msgs) = conv.get("chat_messages").and_then(Value::as_array) else { continue };
        let mut list = Vec::new();
        for m in msgs {
            let role = match m.get("sender").and_then(Value::as_str) {
                Some("human") => "user",
                Some("assistant") => "assistant",
                _ => continue,
            };
            let mut text = m.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string();
            if text.is_empty() {
                text = m
                    .get("content")
                    .and_then(Value::as_array)
                    .map(|c| c.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"))
                    .unwrap_or_default()
                    .trim()
                    .to_string();
            }
            if text.is_empty() {
                continue;
            }
            list.push(ImportedMessage { role: role.into(), text, created_at: ts_iso(m.get("created_at")).unwrap_or(0), model: None });
        }
        if list.is_empty() {
            continue;
        }
        out.push(ImportedConversation {
            source: format!("claude:{}", conv.get("uuid").and_then(Value::as_str).unwrap_or_default()),
            title: conv.get("name").and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("Imported Claude chat").to_string(),
            created_at: ts_iso(conv.get("created_at")).unwrap_or_else(now_ms),
            messages: list,
        });
    }
    out
}

/// Detects the export format from its shape.
pub fn parse_export(v: &Value) -> AppResult<(&'static str, Vec<ImportedConversation>)> {
    let first = v.as_array().and_then(|a| a.first()).ok_or_else(|| AppError::Invalid("This file has no conversations.".into()))?;
    if first.get("mapping").is_some() {
        Ok(("ChatGPT", parse_chatgpt(v)))
    } else if first.get("chat_messages").is_some() {
        Ok(("Claude", parse_claude(v)))
    } else {
        Err(AppError::Invalid("Unrecognized export. Choose conversations.json from a ChatGPT or Claude data export.".into()))
    }
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub format: String,
    pub imported: usize,
    pub skipped_duplicates: usize,
    pub messages: usize,
}

impl Db {
    pub fn import_conversations(&self, project_id: &str, format: &str, convs: &[ImportedConversation]) -> AppResult<ImportResult> {
        let project = self.project(project_id)?;
        let mut res = ImportResult { format: format.into(), ..Default::default() };
        // 5.12 (CORE-13): continue imported chats on the project's default model, else on the plan that
        // matches the source (Codex for ChatGPT, Claude Code for Claude), never on the Mock AI.
        let (conv_provider, conv_model) = import_model(project.default_model.as_deref(), format);
        // 5.12 (CORE-14): commit every 200 chats, so other screens get the database between batches.
        for batch in convs.chunks(200) {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            for conv in batch {
                let exists: i64 = tx.query_row("SELECT COUNT(*) FROM conversations WHERE source = ?1", [&conv.source], |r| r.get(0))?;
                if exists > 0 {
                    res.skipped_duplicates += 1;
                    continue;
                }
                let cid = new_id();
                let updated = conv.messages.last().map(|m| m.created_at).filter(|t| *t > 0).unwrap_or(conv.created_at);
                let title: String = conv.title.chars().take(200).collect();
                tx.execute(
                    "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, source)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![cid, project_id, title, conv_provider, conv_model, conv.created_at, updated, conv.source],
                )?;
                for (i, m) in conv.messages.iter().enumerate() {
                    let t = if m.created_at > 0 { m.created_at } else { conv.created_at + i as i64 };
                    let provider = if m.role == "assistant" { Some(if format == "ChatGPT" { "openai" } else { "anthropic" }) } else { None };
                    let model = if m.role == "assistant" { Some(m.model.clone().unwrap_or_else(|| format!("{} (imported)", format.to_lowercase()))) } else { None };
                    tx.execute(
                        "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at)
                         VALUES (?1, ?2, ?3, ?4, 'complete', ?5, ?6, ?7)",
                        params![new_id(), cid, m.role, m.text, provider, model, t],
                    )?;
                    res.messages += 1;
                }
                res.imported += 1;
            }
            tx.commit()?;
            Ok(())
        })?;
        }
        self.audit("import.conversations", &format!("{format}: {} imported, {} duplicates", res.imported, res.skipped_duplicates))?;
        Ok(res)
    }
}

/// The provider and model an imported chat continues on.
fn import_model(project_default: Option<&str>, format: &str) -> (String, String) {
    if let Some((p, m)) = project_default.and_then(|v| v.split_once("::")).filter(|(p, m)| !p.is_empty() && !m.is_empty() && *p != "mock") {
        return (p.to_string(), m.to_string());
    }
    let (p, m) = crate::chatsync::route(if format == "ChatGPT" { "chatgpt" } else { "claude" }, true, false, None, &[]);
    (p.to_string(), m)
}

fn read_limited(path: &Path) -> AppResult<Vec<u8>> {
    let size = std::fs::metadata(path)?.len();
    if size > MAX_IMPORT_BYTES {
        return Err(AppError::Invalid("File is larger than 500 MB.".into()));
    }
    Ok(std::fs::read(path)?)
}

/// Reads conversations.json directly or from inside the export .zip.
/// 5.12 (CORE-14): the zip is read from the file and conversations.json is parsed straight from it, so the
/// export is no longer held in memory twice (file bytes and the unzipped copy) before parsing.
fn read_export(path: &Path) -> AppResult<Value> {
    let size = std::fs::metadata(path)?.len();
    if size > MAX_IMPORT_BYTES {
        return Err(AppError::Invalid("File is larger than 500 MB.".into()));
    }
    let mut file = std::fs::File::open(path)?;
    let mut magic = [0u8; 2];
    let is_zip = file.read(&mut magic)? == 2 && &magic == b"PK";
    drop(file);
    let bad = |e: serde_json::Error| AppError::Invalid(format!("Not valid JSON: {e}"));
    if is_zip {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(path)?).map_err(|e| AppError::Invalid(format!("Bad zip: {e}")))?;
        let f = zip.by_name("conversations.json").map_err(|_| AppError::Invalid("No conversations.json in this zip.".into()))?;
        if f.size() > MAX_IMPORT_BYTES {
            return Err(AppError::Invalid("conversations.json is larger than 500 MB.".into()));
        }
        serde_json::from_reader(std::io::BufReader::new(f.take(MAX_IMPORT_BYTES))).map_err(bad)
    } else {
        serde_json::from_reader(std::io::BufReader::new(std::fs::File::open(path)?)).map_err(bad)
    }
}

#[tauri::command]
pub async fn import_conversations(app: AppHandle, project_id: String) -> AppResult<Option<ImportResult>> {
    let Some(file) = app
        .dialog()
        .file()
        .set_title("Import ChatGPT or Claude conversations")
        .add_filter("Data export (conversations.json or .zip)", &["json", "zip"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    // 5.12 (CORE-14): the read, parse and write run on the blocking pool.
    crate::error::blocking(move || {
        let v = read_export(&path)?;
        let (format, convs) = parse_export(&v)?;
        drop(v);
        let db = app.state::<Db>();
        Ok(Some(db.import_conversations(&project_id, format, &convs)?))
    })
    .await
}

// ---------- project archives ----------

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveAttachment {
    pub name: String,
    pub kind: String,
    pub mime: String,
    #[serde(default)]
    pub data_base64: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveMessage {
    pub role: String,
    pub content: String,
    pub status: String,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub created_at: i64,
    #[serde(default)]
    pub attachments: Vec<ArchiveAttachment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
}

/// An earlier answer kept by Regenerate or Edit; `anchor` is the index of its user message.
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveVersion {
    pub anchor: usize,
    pub content: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub created_at: i64,
}

/// A knowledge-base file, as its chunks (embeddings are rebuilt by indexing again).
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveDocument {
    pub name: String,
    pub source_path: String,
    pub created_at: i64,
    pub chunks: Vec<String>,
}

/// A Document (the editor) that belongs to the project.
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEditorDoc {
    pub title: String,
    pub format: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveConversation {
    pub title: String,
    pub provider_id: String,
    pub model: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub messages: Vec<ArchiveMessage>,
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub thinking: String,
    #[serde(default)]
    pub versions: Vec<ArchiveVersion>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveMemory {
    pub kind: String,
    pub content: String,
    pub access: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveProject {
    pub name: String,
    pub description: String,
    pub instructions: String,
    #[serde(default)]
    pub default_model: Option<String>,
    #[serde(default)]
    pub offline_only: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Archive {
    pub format: String,
    pub version: u32,
    pub exported_at: i64,
    pub app_version: String,
    pub project: ArchiveProject,
    pub memories: Vec<ArchiveMemory>,
    pub conversations: Vec<ArchiveConversation>,
    #[serde(default)]
    pub documents: Vec<ArchiveDocument>,
    #[serde(default)]
    pub editor_docs: Vec<ArchiveEditorDoc>,
}

impl Db {
    /// Builds an archive. Credentials are never included (they are not in the DB).
    pub fn project_archive(&self, project_id: &str, app_version: &str, with_attachments: bool) -> AppResult<Archive> {
        let p = self.project(project_id)?;
        let memories = self
            .memories(Some(project_id), false)?
            .into_iter()
            .map(|m| ArchiveMemory { kind: m.kind, content: m.content, access: m.access })
            .collect();
        let mut conversations = Vec::new();
        for c in self.conversations()?.into_iter().filter(|c| c.project_id == project_id && !c.temporary) {
            let mut messages = Vec::new();
            let all = self.messages(&c.id)?;
            let ids: Vec<String> = all.iter().map(|m| m.id.clone()).collect();
            let versions = self
                .message_versions(&c.id)?
                .into_iter()
                .filter_map(|v| Some(ArchiveVersion { anchor: ids.iter().position(|i| *i == v.anchor_id)?, content: v.content, provider_id: v.provider_id, model: v.model, created_at: v.created_at }))
                .collect();
            for m in all {
                let mut attachments = Vec::new();
                if !m.attachments.is_empty() {
                    for a in self.attachments_for_message(&m.id)? {
                        let data = if with_attachments {
                            std::fs::read(&a.path).ok().map(|b| base64::engine::general_purpose::STANDARD.encode(b))
                        } else {
                            None
                        };
                        attachments.push(ArchiveAttachment { name: a.info.name, kind: a.info.kind, mime: a.info.mime, data_base64: data });
                    }
                }
                messages.push(ArchiveMessage {
                    role: m.role,
                    content: m.content,
                    status: if m.status == "streaming" { "cancelled".into() } else { m.status },
                    error: m.error,
                    provider_id: m.provider_id,
                    model: m.model,
                    created_at: m.created_at,
                    attachments,
                    reasoning: m.reasoning,
                });
            }
            conversations.push(ArchiveConversation {
                title: c.title,
                provider_id: c.provider_id,
                model: c.model,
                created_at: c.created_at,
                updated_at: c.updated_at,
                messages,
                folder: c.folder,
                tags: c.tags,
                archived: c.archived,
                thinking: c.thinking,
                versions,
            });
        }
        let (documents, editor_docs) = self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, name, source_path, created_at FROM documents WHERE project_id = ?1 ORDER BY created_at")?;
            let docs = st.query_map([project_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?)))?.collect::<Result<Vec<_>, _>>()?;
            let mut documents = Vec::new();
            for (id, name, source_path, created_at) in docs {
                let mut ch = c.prepare("SELECT content FROM doc_chunks WHERE document_id = ?1 ORDER BY idx")?;
                let chunks = ch.query_map([&id], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
                documents.push(ArchiveDocument { name, source_path, created_at, chunks });
            }
            let mut st = c.prepare("SELECT title, format, content, created_at, updated_at FROM editor_docs WHERE project_id = ?1 ORDER BY created_at")?;
            let editor_docs = st
                .query_map([project_id], |r| Ok(ArchiveEditorDoc { title: r.get(0)?, format: r.get(1)?, content: r.get(2)?, created_at: r.get(3)?, updated_at: r.get(4)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok((documents, editor_docs))
        })?;
        Ok(Archive {
            format: ARCHIVE_FORMAT.into(),
            version: ARCHIVE_VERSION,
            exported_at: now_ms(),
            app_version: app_version.into(),
            project: ArchiveProject { name: p.name, description: p.description, instructions: p.instructions, default_model: p.default_model, offline_only: p.offline_only },
            memories,
            conversations,
            documents,
            editor_docs,
        })
    }

    /// Restores an archive as a NEW project. `write_file` stores attachment
    /// bytes and returns the stored path.
    pub fn project_restore(&self, a: &Archive, name_suffix: &str, write_file: &dyn Fn(&str, &[u8]) -> AppResult<String>) -> AppResult<String> {
        validate_archive(a)?;
        // Decode and store attachment files first (outside the transaction).
        #[allow(clippy::type_complexity)]
        let mut files: Vec<Vec<Option<Vec<(String, ArchiveAttachment)>>>> = Vec::new();
        for c in &a.conversations {
            let mut per_msg = Vec::new();
            for m in &c.messages {
                if m.attachments.is_empty() {
                    per_msg.push(None);
                    continue;
                }
                let mut stored = Vec::new();
                for att in &m.attachments {
                    if let Some(d) = &att.data_base64 {
                        let bytes = base64::engine::general_purpose::STANDARD.decode(d).map_err(|_| AppError::Invalid("Bad attachment data in archive.".into()))?;
                        stored.push((write_file(&att.name, &bytes)?, att.clone()));
                    }
                }
                per_msg.push(Some(stored));
            }
            files.push(per_msg);
        }
        let pid = new_id();
        let now = now_ms();
        let name: String = format!("{}{}", a.project.name.trim(), name_suffix).chars().take(120).collect();
        self.with_conn(|c| {
            let tx = c.transaction()?;
            tx.execute(
                "INSERT INTO projects (id, name, description, instructions, default_model, offline_only, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                params![pid, name, a.project.description, a.project.instructions, a.project.default_model, a.project.offline_only as i64, now],
            )?;
            for m in &a.memories {
                tx.execute(
                    "INSERT INTO memories (id, project_id, kind, content, access, source, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'restore', ?6, ?6)",
                    params![new_id(), pid, m.kind, m.content, m.access, now],
                )?;
            }
            for (ci, conv) in a.conversations.iter().enumerate() {
                let cid = new_id();
                let tags = serde_json::to_string(&conv.tags).unwrap_or_else(|_| "[]".into());
                tx.execute(
                    "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, folder, tags, archived, thinking)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                    params![cid, pid, conv.title, conv.provider_id, conv.model, conv.created_at, conv.updated_at, conv.folder, tags, conv.archived as i64, conv.thinking],
                )?;
                let mut mids = Vec::with_capacity(conv.messages.len());
                for (mi, m) in conv.messages.iter().enumerate() {
                    let mid = new_id();
                    tx.execute(
                        "INSERT INTO messages (id, conversation_id, role, content, status, error, provider_id, model, created_at, reasoning)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                        params![mid, cid, m.role, m.content, m.status, m.error, m.provider_id, m.model, m.created_at, m.reasoning],
                    )?;
                    mids.push(mid.clone());
                    if let Some(Some(stored)) = files.get(ci).and_then(|f| f.get(mi)) {
                        for (path, att) in stored {
                            let size = std::fs::metadata(path).map(|x| x.len() as i64).unwrap_or(0);
                            tx.execute(
                                "INSERT INTO attachments (id, message_id, name, kind, mime, size_bytes, path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                                params![new_id(), mid, att.name, att.kind, att.mime, size, path, now],
                            )?;
                        }
                    }
                }
                for v in &conv.versions {
                    if let Some(anchor) = mids.get(v.anchor) {
                        tx.execute(
                            "INSERT INTO message_versions (id, conversation_id, anchor_id, content, provider_id, model, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            params![new_id(), cid, anchor, v.content, v.provider_id, v.model, v.created_at],
                        )?;
                    }
                }
            }
            for d in &a.documents {
                let did = new_id();
                let size: usize = d.chunks.iter().map(String::len).sum();
                tx.execute(
                    "INSERT INTO documents (id, project_id, name, source_path, size_bytes, chunk_count, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![did, pid, d.name, d.source_path, size as i64, d.chunks.len() as i64, d.created_at],
                )?;
                for (i, ch) in d.chunks.iter().enumerate() {
                    tx.execute("INSERT INTO doc_chunks (document_id, idx, content) VALUES (?1, ?2, ?3)", params![did, i as i64, ch])?;
                }
            }
            for e in &a.editor_docs {
                tx.execute(
                    "INSERT INTO editor_docs (id, title, format, content, project_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![new_id(), e.title, e.format, e.content, pid, e.created_at, e.updated_at],
                )?;
            }
            tx.execute(
                "INSERT INTO audit_events (kind, detail, created_at) VALUES ('project.restore', ?1, ?2)",
                params![format!("{name} ({} conversations)", a.conversations.len()), now],
            )?;
            tx.commit()?;
            Ok(())
        })?;
        Ok(pid)
    }
}

pub fn validate_archive(a: &Archive) -> AppResult<()> {
    let bad = |m: &str| Err(AppError::Invalid(format!("Invalid Omnex archive: {m}")));
    if a.format != ARCHIVE_FORMAT {
        return bad("not an Omnex project file");
    }
    if a.version == 0 || a.version > ARCHIVE_VERSION {
        return bad("made by a newer Omnex; update first");
    }
    if a.project.name.trim().is_empty() {
        return bad("project has no name");
    }
    for m in &a.memories {
        if !crate::projects::MEMORY_KINDS.contains(&m.kind.as_str()) || !crate::projects::MEMORY_ACCESS.contains(&m.access.as_str()) {
            return bad("unknown memory type");
        }
    }
    for c in &a.conversations {
        if crate::providers::def(&c.provider_id).is_none() {
            return bad("unknown provider");
        }
        for m in &c.messages {
            if !["user", "assistant", "system"].contains(&m.role.as_str()) || !["complete", "cancelled", "error"].contains(&m.status.as_str()) {
                return bad("unknown message role or status");
            }
            for att in &m.attachments {
                if crate::attachments::classify(&att.name).map(|x| x.0) != Some(att.kind.as_str()) {
                    return bad("attachment type does not match its name");
                }
            }
        }
    }
    Ok(())
}

fn store_attachment(app: &AppHandle) -> AppResult<impl Fn(&str, &[u8]) -> AppResult<String>> {
    let dir = crate::attachments::dir(app)?;
    Ok(move |name: &str, bytes: &[u8]| {
        if bytes.len() as u64 > crate::attachments::MAX_BYTES {
            return Err(AppError::Invalid("Attachment in archive is larger than 20 MB.".into()));
        }
        // Only the sanitized base name is used — never a path from the archive.
        let base = Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or("file");
        let safe: String = base.chars().map(|c| if c.is_alphanumeric() || ".-_".contains(c) { c } else { '_' }).collect();
        let dest = dir.join(format!("{}-{}", new_id(), safe));
        std::fs::write(&dest, bytes)?;
        Ok(dest.display().to_string())
    })
}

#[tauri::command]
pub async fn project_export(app: AppHandle, project_id: String, include_attachments: bool) -> AppResult<Option<String>> {
    let db = app.state::<Db>();
    let p = db.project(&project_id)?;
    let safe: String = p.name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    let Some(file) = app
        .dialog()
        .file()
        .set_title("Export project")
        .set_file_name(format!("{safe}.omnex.json"))
        .add_filter("Omnex project", &["json"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let archive = db.project_archive(&project_id, &app.package_info().version.to_string(), include_attachments)?;
    std::fs::write(&path, serde_json::to_vec_pretty(&archive).map_err(|e| AppError::Invalid(e.to_string()))?)?;
    db.audit("project.export", &format!("{} → {}", p.name, path.display()))?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub async fn project_import(app: AppHandle) -> AppResult<Option<String>> {
    let Some(file) = app.dialog().file().set_title("Restore Omnex project").add_filter("Omnex project", &["json"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let archive: Archive = serde_json::from_slice(&read_limited(&path)?).map_err(|e| AppError::Invalid(format!("Not an Omnex project file: {e}")))?;
    let db = app.state::<Db>();
    let write = store_attachment(&app)?;
    let id = db.project_restore(&archive, " (restored)", &write)?;
    Ok(Some(id))
}

// ---------- snapshots ----------

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub size_bytes: i64,
    pub created_at: i64,
}

fn snapshots_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("snapshots");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

#[tauri::command]
pub async fn snapshot_create(app: AppHandle, project_id: String, name: String) -> AppResult<Snapshot> {
    crate::error::blocking(move || snapshot_create_now(&app, project_id, name)).await // 5.12 (CORE-09)
}

fn snapshot_create_now(app: &AppHandle, project_id: String, name: String) -> AppResult<Snapshot> {
    let app = app.clone();
    let db = app.state::<Db>();
    let name = if name.trim().is_empty() { chrono::Local::now().format("Snapshot %Y-%m-%d %H:%M").to_string() } else { name.trim().chars().take(120).collect() };
    let archive = db.project_archive(&project_id, &app.package_info().version.to_string(), true)?;
    let id = new_id();
    let path = snapshots_dir(&app)?.join(format!("{id}.omnex.json"));
    let bytes = serde_json::to_vec(&archive).map_err(|e| AppError::Invalid(e.to_string()))?;
    std::fs::write(&path, &bytes)?;
    let now = now_ms();
    db.with_conn(|c| {
        c.execute(
            "INSERT INTO snapshots (id, project_id, name, path, size_bytes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, project_id, name, path.display().to_string(), bytes.len() as i64, now],
        )?;
        Ok(())
    })?;
    db.audit("snapshot.create", &format!("{project_id}: {name}"))?;
    Ok(Snapshot { id, project_id, name, size_bytes: bytes.len() as i64, created_at: now })
}

#[tauri::command]
pub fn snapshot_list(db: State<'_, Db>, project_id: String) -> AppResult<Vec<Snapshot>> {
    db.with_conn(|c| {
        let mut st = c.prepare("SELECT id, project_id, name, size_bytes, created_at FROM snapshots WHERE project_id = ?1 ORDER BY created_at DESC")?;
        let rows = st
            .query_map([project_id], |r| Ok(Snapshot { id: r.get(0)?, project_id: r.get(1)?, name: r.get(2)?, size_bytes: r.get(3)?, created_at: r.get(4)? }))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })
}

fn snapshot_path(db: &Db, id: &str) -> AppResult<(String, String)> {
    db.with_conn(|c| {
        c.query_row("SELECT path, name FROM snapshots WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|_| AppError::NotFound("snapshot".into()))
    })
}

/// Restores a snapshot as a separate project; the current project is untouched.
#[tauri::command]
pub async fn snapshot_restore(app: AppHandle, id: String) -> AppResult<String> {
    crate::error::blocking(move || {
        let db = app.state::<Db>();
        let (path, name) = snapshot_path(&db, &id)?;
        let archive: Archive = serde_json::from_slice(&std::fs::read(&path)?).map_err(|e| AppError::Invalid(e.to_string()))?;
        let write = store_attachment(&app)?;
        db.project_restore(&archive, &format!(" ({name})"), &write)
    })
    .await
}

#[tauri::command]
pub fn snapshot_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    let (path, _) = snapshot_path(&db, &id)?;
    db.with_conn(|c| {
        c.execute("DELETE FROM snapshots WHERE id = ?1", [&id])?;
        Ok(())
    })?;
    let _ = std::fs::remove_file(path);
    db.audit("snapshot.delete", &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CHATGPT: &str = r#"[{"id":"c1","title":"Trip plan","create_time":1700000000.5,"current_node":"n3","mapping":{
        "root":{"message":null,"parent":null,"children":["n1"]},
        "n0":{"message":{"author":{"role":"system"},"content":{"parts":["sys"]},"create_time":1700000000},"parent":"root"},
        "n1":{"message":{"author":{"role":"user"},"content":{"content_type":"text","parts":["Plan a trip"]},"create_time":1700000001},"parent":"n0"},
        "n2":{"message":{"author":{"role":"assistant"},"content":{"parts":["Day 1: Paris"]},"create_time":1700000002,"metadata":{"model_slug":"gpt-4o"}},"parent":"n1"},
        "n2b":{"message":{"author":{"role":"assistant"},"content":{"parts":["unused branch"]},"create_time":1700000002},"parent":"n1"},
        "n3":{"message":{"author":{"role":"user"},"content":{"parts":["More days", {"asset_pointer":"x"}]},"create_time":1700000003},"parent":"n2"}}}]"#;

    const CLAUDE: &str = r#"[{"uuid":"u1","name":"Recipe","created_at":"2026-01-02T03:04:05Z","chat_messages":[
        {"sender":"human","text":"Bread recipe?","created_at":"2026-01-02T03:04:05Z"},
        {"sender":"assistant","text":"","content":[{"type":"text","text":"Flour, water, salt, yeast."}],"created_at":"2026-01-02T03:04:09Z"}]}]"#;

    #[test]
    fn parses_chatgpt_visible_branch() {
        let v: Value = serde_json::from_str(CHATGPT).unwrap();
        let (fmt, convs) = parse_export(&v).unwrap();
        assert_eq!(fmt, "ChatGPT");
        let m = &convs[0].messages;
        assert_eq!(m.len(), 3);
        assert_eq!(m[1].text, "Day 1: Paris");
        assert_eq!(m[1].model.as_deref(), Some("gpt-4o"));
        assert_eq!(m[2].text, "More days");
        assert!(!m.iter().any(|x| x.text == "unused branch" || x.text == "sys"));
    }

    #[test]
    fn parses_claude_and_dedupes() {
        let v: Value = serde_json::from_str(CLAUDE).unwrap();
        let (fmt, convs) = parse_export(&v).unwrap();
        assert_eq!(fmt, "Claude");
        assert_eq!(convs[0].messages[1].text, "Flour, water, salt, yeast.");
        let db = Db::open_in_memory().unwrap();
        let r = db.import_conversations("default", fmt, &convs).unwrap();
        assert_eq!((r.imported, r.messages), (1, 2));
        let r2 = db.import_conversations("default", fmt, &convs).unwrap();
        assert_eq!((r2.imported, r2.skipped_duplicates), (0, 1));
        assert!(parse_export(&serde_json::json!([{"foo": 1}])).is_err());
        // CORE-13: the chat continues on Claude Code, not the Mock AI.
        let c = db.conversations().unwrap().into_iter().find(|c| c.title.contains("bread") || c.provider_id != "mock").unwrap();
        assert_eq!((c.provider_id.as_str(), c.model.as_str()), ("claude-cli", "default"));
        assert_eq!(import_model(Some("openai::gpt-6"), "Claude"), ("openai".to_string(), "gpt-6".to_string()));
        assert_eq!(import_model(None, "ChatGPT").0, "codex-cli");
    }

    #[test]
    fn archive_round_trip_restores_as_new_project() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Alpha").unwrap();
        db.memory_upsert(None, Some(&p.id), "requirement", "Must work offline", "local", None).unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.conversation_move(&c.id, &p.id).unwrap();
        db.attachment_insert("a1", "notes.txt", "text", "text/plain", 5, "/nonexistent/notes.txt").unwrap();
        let ex = db.begin_exchange(&c.id, Some("hi"), &["a1".into()], "mock", "mock-claude-style").unwrap();
        db.finish_message(&ex.assistant.id, "hello", "complete", None).unwrap();

        let mut a = db.project_archive(&p.id, "4.2.0", true).unwrap();
        assert_eq!(a.conversations[0].messages.len(), 2);
        // Simulate attachment bytes present in the archive.
        a.conversations[0].messages[0].attachments[0].data_base64 = Some(base64::engine::general_purpose::STANDARD.encode(b"hello"));
        let json = serde_json::to_string(&a).unwrap();
        let back: Archive = serde_json::from_str(&json).unwrap();
        let written = std::cell::RefCell::new(vec![]);
        let pid = db
            .project_restore(&back, " (restored)", &|name, bytes| {
                written.borrow_mut().push((name.to_string(), bytes.len()));
                Ok(format!("/store/{name}"))
            })
            .unwrap();
        assert_ne!(pid, p.id);
        let restored = db.project(&pid).unwrap();
        assert_eq!(restored.name, "Alpha (restored)");
        assert_eq!(restored.conversation_count, 1);
        assert_eq!(restored.memory_count, 1);
        assert_eq!(written.borrow().as_slice(), &[("notes.txt".to_string(), 5)]);

        // Tampered archives are rejected before anything is written.
        let mut evil = back.clone();
        evil.conversations[0].messages[0].role = "tool".into();
        assert!(db.project_restore(&evil, "", &|_, _| panic!("must not write")).is_err());
        let mut evil2 = back.clone();
        evil2.conversations[0].messages[0].attachments[0].name = "..\\..\\evil.exe".into();
        assert!(validate_archive(&evil2).is_err());
        let mut newer = back;
        newer.version = 99;
        assert!(validate_archive(&newer).is_err());
    }

    /// CORE-15: knowledge files, Documents, earlier answers, reasoning and chat folders survive a round trip;
    /// version 1 files (without those fields) still restore.
    #[test]
    fn archive_v2_keeps_knowledge_documents_versions_and_folders() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Beta").unwrap();
        db.document_add(&p.id, "spec.md", "C:/spec.md", "The spec says hello.").unwrap();
        db.with_conn(|c| Ok(c.execute("INSERT INTO editor_docs (id, title, format, content, project_id, created_at, updated_at) VALUES ('e1', 'Plan', 'rich', '<p>x</p>', ?1, 1, 2)", [&p.id])?)).unwrap();
        let c = db.conversation_create_in(&p.id, "mock", "mock-claude-style").unwrap();
        db.with_conn(|x| Ok(x.execute("UPDATE conversations SET folder = 'Work', tags = '[\"a\"]', archived = 1, thinking = 'high' WHERE id = ?1", [&c.id])?)).unwrap();
        let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
        db.finish_message(&ex.assistant.id, "first", "complete", None).unwrap();
        db.with_conn(|x| Ok(x.execute("UPDATE messages SET reasoning = 'thought' WHERE id = ?1", [&ex.assistant.id])?)).unwrap();
        let user = ex.before.last().unwrap().id.clone();
        db.with_conn(|x| Ok(x.execute("INSERT INTO message_versions (id, conversation_id, anchor_id, content, created_at) VALUES ('v1', ?1, ?2, 'older', 1)", [&c.id, &user])?)).unwrap();

        let a = db.project_archive(&p.id, "5.12.0", false).unwrap();
        assert_eq!(a.version, 2);
        let back: Archive = serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
        let pid = db.project_restore(&back, " (r)", &|_, _| Ok(String::new())).unwrap();
        let docs = db.documents(&pid).unwrap();
        assert_eq!(docs.len(), 1);
        assert_eq!(db.kb_keyword(&pid, "spec hello", 5).unwrap().len(), 1, "chunks are searchable again");
        let n: i64 = db.with_conn(|x| Ok(x.query_row("SELECT COUNT(*) FROM editor_docs WHERE project_id = ?1", [&pid], |r| r.get(0))?)).unwrap();
        assert_eq!(n, 1);
        let rc = db.conversations().unwrap().into_iter().find(|x| x.project_id == pid).unwrap();
        assert_eq!((rc.folder.as_str(), rc.tags.clone(), rc.archived, rc.thinking.as_str()), ("Work", vec!["a".to_string()], true, "high"));
        let ms = db.messages(&rc.id).unwrap();
        assert_eq!(ms[1].reasoning.as_deref(), Some("thought"));
        let vs = db.message_versions(&rc.id).unwrap();
        assert_eq!((vs.len(), vs[0].content.as_str(), vs[0].anchor_id.as_str()), (1, "older", ms[0].id.as_str()));

        // A version 1 file has none of the new fields.
        let mut v1 = serde_json::to_value(&a).unwrap();
        v1["version"] = 1.into();
        for k in ["documents", "editorDocs"] { v1.as_object_mut().unwrap().remove(k); }
        let v1: Archive = serde_json::from_value(v1).unwrap();
        assert!(db.project_restore(&v1, " (v1)", &|_, _| Ok(String::new())).is_ok());
    }
}
