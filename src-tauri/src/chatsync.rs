//! 5.11 live sync: claude.ai and ChatGPT conversations in Omnex's own AI Chat.
//!
//! The Omnex browser extension sends the chats you use on claude.ai and chatgpt.com (and their new
//! messages as they arrive) to [`import`]. Each chat becomes an ordinary Omnex conversation keyed by
//! source + the site's chat id (`conversations.source = "web:claude:<id>"`), so sending it again only
//! adds what is new:
//! - new messages are appended in the site's order (`messages.external_id` = the site's message id,
//!   `messages.origin` = "claude" | "chatgpt"); an answer whose text changed (it was still being written)
//!   is updated in place; nothing is ever duplicated;
//! - a chat renamed on the site takes the new title, unless you renamed it in Omnex;
//! - messages typed in Omnex (origin NULL) are never touched; both kinds show, each labeled.
//!
//! Continuing a synced chat in Omnex uses the matching Omnex AI (Claude: your Claude subscription, else the
//! API; ChatGPT: your ChatGPT subscription, else the API) with the whole history. For long chats a
//! zero-token summary of the older part is kept (context::extractive_summary), which the gateway carries
//! when the model's context window can't hold every message.
//!
//! A synced chat you delete stays deleted on this computer: a trigger records its key in
//! `chat_sync_ignored` (Settings → Live sync can forget that list).
//!
//! Settings (per computer, never synced): `device.chatsync.<source>` = "0" turns a source off
//! (claude, chatgpt, claude-code, codex); `device.chatsync.<source>.last` = last sync time.

use std::collections::HashMap;

use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

/// Chat sources the extension sends, and the Code sources Settings → Live sync also switches.
pub const WEB_SOURCES: [&str; 2] = ["claude", "chatgpt"];
pub const CODE_SOURCES: [&str; 2] = ["claude-code", "codex"];

const MAX_CONVERSATIONS: usize = 500;
const MAX_MESSAGES: usize = 5_000;
const MAX_TEXT: usize = 1_000_000;
/// Above this many characters a synced chat keeps a summary of its older part (about 30k tokens).
const SUMMARY_FROM_CHARS: i64 = 120_000;
/// The newest messages are never summarized (they are always sent in full).
const KEEP_RECENT: usize = 20;
const SUMMARY_MAX: usize = 6_000;
pub const SUMMARY_MODEL: &str = "Omnex live sync (no AI)";
/// With nothing new, "Synced <time>" is refreshed at most once a minute (each write also syncs to the cloud).
const SYNCED_AT_STEP: i64 = 60_000;
const REQUEST_KEY: &str = "device.chatsync.requested";

fn invalid(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// "claude.ai", "ChatGPT", …
pub fn label(source: &str) -> &'static str {
    match source {
        "claude" => "claude.ai",
        "chatgpt" => "ChatGPT",
        "claude-code" => "Claude Code",
        "codex" => "Codex",
        _ => "another app",
    }
}

fn on_key(source: &str) -> String {
    format!("device.chatsync.{source}")
}

fn last_key(source: &str) -> String {
    format!("device.chatsync.{source}.last")
}

/// Whether live sync is on for a source (on unless turned off).
pub fn enabled(db: &Db, source: &str) -> bool {
    db.setting_get(&on_key(source)).ok().flatten().as_deref() != Some("0")
}

/// Records the time of the last sync from a source (shown in Settings → Live sync).
pub fn mark_synced(db: &Db, source: &str) {
    let _ = db.setting_set(&last_key(source), &now_ms().to_string());
}

fn last_sync(db: &Db, source: &str) -> Option<i64> {
    db.setting_get(&last_key(source)).ok().flatten().and_then(|v| v.parse().ok())
}

/// When "Sync now" was last pressed (the extension sends everything again when it sees a newer time).
pub fn sync_requested(app: &AppHandle) -> Option<i64> {
    app.state::<Db>().setting_get(REQUEST_KEY).ok().flatten().and_then(|v| v.parse().ok())
}

// ------------------------------------------------------------------ the request

#[derive(Debug, Clone, PartialEq)]
struct InMsg {
    id: String,
    role: String,
    text: String,
    at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
struct InChat {
    id: String,
    title: String,
    url: Option<String>,
    created: Option<i64>,
    updated: Option<i64>,
    model: Option<String>,
    messages: Vec<InMsg>,
}

/// Milliseconds from a number (seconds or milliseconds) or an ISO 8601 / RFC 3339 text.
fn ms(v: &Value) -> Option<i64> {
    let n = match v {
        Value::Number(n) => n.as_f64()?,
        Value::String(s) => {
            let s = s.trim();
            if let Ok(d) = chrono::DateTime::parse_from_rfc3339(s) {
                return Some(d.timestamp_millis());
            }
            if let Ok(d) = chrono::NaiveDateTime::parse_from_str(s.trim_end_matches('Z'), "%Y-%m-%dT%H:%M:%S%.f") {
                return Some(d.and_utc().timestamp_millis());
            }
            s.parse::<f64>().ok()?
        }
        _ => return None,
    };
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    // Seconds until the year 5138; milliseconds after.
    Some(if n < 100_000_000_000.0 { (n * 1000.0) as i64 } else { n as i64 })
}

fn text(v: &Value) -> String {
    v.as_str().map(str::to_string).unwrap_or_default()
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n { s.to_string() } else { s.chars().take(n).collect() }
}

/// A chat id from the site: letters, digits and - _ . : only.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 200 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.:".contains(c))
}

/// The address of the original chat: the one sent if it is on the site's own host, else the usual form.
fn chat_url(source: &str, id: &str, sent: Option<&str>) -> String {
    let hosts: &[&str] = if source == "claude" { &["claude.ai"] } else { &["chatgpt.com", "chat.openai.com"] };
    if let Some(u) = sent.and_then(|s| reqwest::Url::parse(s.trim()).ok())
        && u.scheme() == "https"
        && u.host_str().is_some_and(|h| hosts.iter().any(|x| h == *x || h.ends_with(&format!(".{x}"))))
    {
        return u.to_string();
    }
    if source == "claude" { format!("https://claude.ai/chat/{id}") } else { format!("https://chatgpt.com/c/{id}") }
}

fn parse_message(source: &str, m: &Value) -> Option<InMsg> {
    let role = match m["role"].as_str().or_else(|| m["sender"].as_str())? {
        "user" | "human" => "user",
        "assistant" => "assistant",
        _ => return None,
    };
    let mut body = m.get("text").or_else(|| m.get("content")).map(text).unwrap_or_default();
    let files: Vec<String> = m["attachments"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| {
            let name = a["name"].as_str().map(str::trim).filter(|n| !n.is_empty())?;
            let kind = a["kind"].as_str().map(str::trim).unwrap_or("");
            Some(if kind.is_empty() || kind == "file" { clip(name, 120) } else { format!("{} ({kind})", clip(name, 120)) })
        })
        .take(20)
        .collect();
    if !files.is_empty() {
        let line = format!("(Attached in {}: {})", label(source), files.join(", "));
        body = if body.trim().is_empty() { line } else { format!("{}\n\n{line}", body.trim_end()) };
    }
    if body.trim().is_empty() {
        return None;
    }
    // 5.12 (CHAT-35): without a site id, a hash of role and text (made unique in parse_chat), never the
    // list position, which shifts when the site adds or hides a message.
    let id = m["id"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(|s| clip(s, 200)).unwrap_or_else(|| content_id(role, &body));
    Some(InMsg { id, role: role.into(), text: clip(&body, MAX_TEXT), at: ms(&m["at"]).or_else(|| ms(&m["created"])) })
}

/// 5.12 (CHAT-35): a stable id for a message the site gave no id ("h:" + hash of role and text).
fn content_id(role: &str, text: &str) -> String {
    use sha2::{Digest, Sha256};
    let d = Sha256::digest(format!("{role}\n{text}").as_bytes());
    format!("h:{}", d.iter().take(12).map(|b| format!("{b:02x}")).collect::<String>())
}

/// Content ids repeat when the same text is sent twice ("ok"); the 2nd, 3rd... get ":2", ":3".
fn unique_content_ids(messages: &mut [InMsg]) {
    let mut seen: HashMap<String, usize> = HashMap::new();
    for m in messages.iter_mut().filter(|m| m.id.starts_with("h:")) {
        let n = seen.entry(m.id.clone()).or_insert(0);
        *n += 1;
        if *n > 1 {
            m.id = format!("{}:{n}", m.id);
        }
    }
}

fn parse_chat(source: &str, v: &Value) -> Option<InChat> {
    let id = v["id"].as_str().map(str::trim)?.to_string();
    if !valid_id(&id) {
        return None;
    }
    let mut messages: Vec<InMsg> = v["messages"].as_array().into_iter().flatten().take(MAX_MESSAGES).filter_map(|m| parse_message(source, m)).collect();
    unique_content_ids(&mut messages);
    Some(InChat {
        title: v["title"].as_str().map(|t| clip(&t.split_whitespace().collect::<Vec<_>>().join(" "), 200)).unwrap_or_default(),
        url: v["url"].as_str().map(str::to_string),
        created: ms(&v["created"]),
        updated: ms(&v["updated"]),
        model: v["model"].as_str().map(str::trim).filter(|m| !m.is_empty()).map(|m| clip(m, 80)),
        messages,
        id,
    })
}

// ------------------------------------------------------------------ where a synced chat continues

/// The Omnex AI a synced chat continues on: the subscription when its app is installed (or no API key is
/// saved), else the API with the chat's model when Omnex knows it, else the first model Omnex listed.
pub fn route(source: &str, cli_installed: bool, api_key: bool, chat_model: Option<&str>, api_models: &[String]) -> (&'static str, String) {
    let (cli, api) = if source == "chatgpt" { ("codex-cli", "openai") } else { ("claude-cli", "anthropic") };
    if cli_installed || !api_key {
        return (cli, "default".into());
    }
    let model = chat_model
        .filter(|m| api_models.iter().any(|x| x == m))
        .map(str::to_string)
        .or_else(|| api_models.first().cloned())
        .or_else(|| chat_model.map(str::to_string))
        .unwrap_or_else(|| if source == "chatgpt" { "gpt-5".into() } else { "claude-sonnet-4-5".into() });
    (api, model)
}

fn route_for(app: Option<&AppHandle>, db: &Db, source: &str, chat_model: Option<&str>) -> (&'static str, String) {
    let Some(app) = app else { return route(source, true, false, None, &[]) };
    let (cli_id, api_id, tool) = if source == "chatgpt" { ("codex-cli", "openai", crate::providers::cli::Tool::Codex) } else { ("claude-cli", "anthropic", crate::providers::cli::Tool::Claude) };
    let installed = crate::providers::def(cli_id).is_some_and(|d| crate::providers::cli::find_binary(tool, &crate::gateway::endpoint(db, d)).is_some());
    if installed {
        return route(source, true, false, None, &[]);
    }
    let key = crate::providers::def(api_id).is_some_and(|d| crate::gateway::key_for(db, d).ok().flatten().is_some());
    let models: Vec<String> = app
        .try_state::<crate::gateway::ModelCache>()
        .and_then(|c| c.0.lock().unwrap_or_else(|e| e.into_inner()).get(api_id).map(|(_, m)| m.iter().map(|x| x.id.clone()).collect()))
        .unwrap_or_default();
    route(source, false, key, chat_model, &models)
}

// ------------------------------------------------------------------ the upsert

/// What one import did.
#[derive(Debug, Default, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    /// New Omnex conversations.
    pub imported: usize,
    /// Existing synced conversations that changed (new or edited messages, a new title).
    pub updated: usize,
    pub unchanged: usize,
    /// Chats left out: no messages yet, an invalid id, or deleted in Omnex before.
    pub skipped: usize,
    /// Messages added.
    pub added: usize,
    /// Messages whose text changed.
    pub edited: usize,
    /// (site chat id, Omnex conversation id) for every chat that is in Omnex.
    pub conversations: Vec<(String, String)>,
    #[serde(skip)]
    pub changed: Vec<String>,
}

fn summary_lines(lines: Vec<String>, max: usize) -> String {
    let total: usize = lines.iter().map(|l| l.len() + 1).sum();
    if total <= max {
        return lines.join("\n");
    }
    // Keep the start (what the chat was about) and the end (where it went), drop the middle.
    let (mut head, mut tail) = (Vec::new(), Vec::new());
    let (mut used_h, mut used_t) = (0, 0);
    for l in &lines {
        if used_h + l.len() + 1 > max / 3 {
            break;
        }
        used_h += l.len() + 1;
        head.push(l.clone());
    }
    for l in lines[head.len()..].iter().rev() {
        if used_h + used_t + l.len() + 1 > max.saturating_sub(60) {
            break;
        }
        used_t += l.len() + 1;
        tail.push(l.clone());
    }
    tail.reverse();
    let skipped = lines.len() - head.len() - tail.len();
    let mut out = head;
    if skipped > 0 {
        out.push(format!("- … ({skipped} more questions in between) …"));
    }
    out.extend(tail);
    out.join("\n")
}

/// Keeps a zero-token summary of a long synced chat's older part, for when the model's context is full.
/// Never replaces a summary you asked an AI to write.
pub fn refresh_summary(db: &Db, conversation_id: &str) -> AppResult<bool> {
    let (chars, own): (i64, bool) = db.with_conn(|c| {
        Ok(c.query_row(
            "SELECT (SELECT COALESCE(SUM(LENGTH(content)), 0) FROM messages WHERE conversation_id = ?1),
                    (summary IS NULL OR COALESCE(summary_model, '') = ?2)
             FROM conversations WHERE id = ?1",
            params![conversation_id, SUMMARY_MODEL],
            |r| Ok((r.get(0)?, r.get::<_, i64>(1)? != 0)),
        )?)
    })?;
    if chars < SUMMARY_FROM_CHARS || !own {
        return Ok(false);
    }
    let msgs: Vec<_> = db.messages(conversation_id)?.into_iter().filter(|m| m.role != "system" && !m.content.trim().is_empty()).collect();
    if msgs.len() <= KEEP_RECENT {
        return Ok(false);
    }
    let older = &msgs[..msgs.len() - KEEP_RECENT];
    let text = summary_lines(crate::context::extractive_summary(older).lines().map(str::to_string).collect(), SUMMARY_MAX);
    if text.trim().is_empty() {
        return Ok(false);
    }
    crate::context::set_summary(db, conversation_id, &text, older.len() as i64, SUMMARY_MODEL)?;
    Ok(true)
}

/// The database half of [`import`] (no window events), used by tests.
pub fn import_db(db: &Db, source: &str, conversations: &Value, route_of: &dyn Fn(Option<&str>) -> (&'static str, String)) -> AppResult<Report> {
    if !WEB_SOURCES.contains(&source) {
        return Err(invalid("Unknown chat source (use claude or chatgpt)."));
    }
    let list = conversations.get("conversations").unwrap_or(conversations);
    let list = list.as_array().ok_or_else(|| invalid("conversations must be a list."))?;
    let now = now_ms();
    let mut report = Report::default();
    let chats: Vec<Option<InChat>> = list.iter().take(MAX_CONVERSATIONS).map(|v| parse_chat(source, v)).collect();
    report.skipped += list.len().saturating_sub(MAX_CONVERSATIONS);
    // Decided before the transaction: it can read the OS vault and the model cache.
    let routes: Vec<Option<(&'static str, String)>> = chats.iter().map(|c| c.as_ref().map(|c| route_of(c.model.as_deref()))).collect();
    db.with_conn(|c| {
        let tx = c.transaction()?;
        for (chat, route) in chats.into_iter().zip(routes) {
            let (Some(chat), Some((provider, model))) = (chat, route) else {
                report.skipped += 1;
                continue;
            };
            let key = format!("web:{source}:{}", chat.id);
            let ignored: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM chat_sync_ignored WHERE key = ?1)", [&key], |r| r.get(0))?;
            if ignored {
                report.skipped += 1;
                continue;
            }
            let url = chat_url(source, &chat.id, chat.url.as_deref());
            type Row = (String, String, Option<String>, Option<String>, Option<i64>, i64, i64);
            let existing: Option<Row> = tx
                .query_row(
                    "SELECT id, title, sync_title, sync_url, synced_at, updated_at, created_at FROM conversations WHERE source = ?1 ORDER BY created_at LIMIT 1",
                    [&key],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
                )
                .optional()?;
            let assistant_model = chat.model.clone().unwrap_or_else(|| label(source).to_string());
            let (cid, existed, mut changed, prev_updated, mut prev_at) = match existing {
                Some((id, title, sync_title, sync_url, synced_at, updated_at, created_at)) => {
                    let mut changed = false;
                    if !chat.title.is_empty() && sync_title.as_deref() != Some(chat.title.as_str()) {
                        // The site's title changed. Yours wins if you renamed the chat in Omnex.
                        let yours = sync_title.as_deref().is_some_and(|s| s != title);
                        if !yours && title != chat.title {
                            tx.execute("UPDATE conversations SET title = ?2 WHERE id = ?1", params![id, chat.title])?;
                            changed = true;
                        }
                        tx.execute("UPDATE conversations SET sync_title = ?2 WHERE id = ?1", params![id, chat.title])?;
                    }
                    if sync_url.as_deref() != Some(url.as_str()) {
                        tx.execute("UPDATE conversations SET sync_url = ?2 WHERE id = ?1", params![id, url])?;
                    }
                    let _ = synced_at;
                    (id, true, changed, updated_at, created_at)
                }
                None => {
                    if chat.messages.is_empty() {
                        report.skipped += 1;
                        continue;
                    }
                    let id = new_id();
                    let first_user = chat.messages.iter().find(|m| m.role == "user").map(|m| clip(&m.text.split_whitespace().collect::<Vec<_>>().join(" "), 120));
                    let title = if chat.title.is_empty() { first_user.unwrap_or_else(|| "Untitled chat".into()) } else { chat.title.clone() };
                    let created = chat.created.or_else(|| chat.messages.iter().find_map(|m| m.at)).unwrap_or(now);
                    tx.execute(
                        "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, source, sync_url, synced_at, sync_title)
                         VALUES (?1, 'default', ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?9)",
                        params![id, title, provider, model, created, key, url, now, if chat.title.is_empty() { None } else { Some(chat.title.clone()) }],
                    )?;
                    report.imported += 1;
                    (id, false, true, created, created.saturating_sub(1))
                }
            };
            // Messages already here from this chat: site id → (row id, text, time).
            let mut have: HashMap<String, (String, String, i64)> = HashMap::new();
            {
                let mut st = tx.prepare("SELECT external_id, id, content, created_at FROM messages WHERE conversation_id = ?1 AND external_id IS NOT NULL")?;
                let rows = st.query_map([&cid], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?))))?;
                for row in rows {
                    let (k, v) = row?;
                    have.insert(k, v);
                }
            }
            let mut last_at = 0;
            for m in &chat.messages {
                if let Some((mid, content, at)) = have.get(&m.id).cloned() {
                    prev_at = at;
                    // 5.12 (CHAT-35): only a real site id can mean "edited"; a position id ("#3", from
                    // older versions) or a content id never overwrites a message.
                    if content != m.text && !m.id.starts_with('#') && !m.id.starts_with("h:") {
                        tx.execute("UPDATE messages SET content = ?2, status = 'complete' WHERE id = ?1", params![mid, m.text])?;
                        have.insert(m.id.clone(), (mid, m.text.clone(), at));
                        report.edited += 1;
                        changed = true;
                    }
                    continue;
                }
                // 5.12 (CHAT-35): a message stored by an older version under its list position takes
                // its content id instead of being added a second time.
                if m.id.starts_with("h:") {
                    let old: Option<(String, i64)> = tx
                        .query_row(
                            "SELECT id, created_at FROM messages WHERE conversation_id = ?1 AND external_id LIKE '#%' AND role = ?2 AND content = ?3 ORDER BY created_at LIMIT 1",
                            params![cid, m.role, m.text],
                            |r| Ok((r.get(0)?, r.get(1)?)),
                        )
                        .optional()?;
                    if let Some((mid, at)) = old {
                        tx.execute("UPDATE messages SET external_id = ?2 WHERE id = ?1", params![mid, m.id])?;
                        have.insert(m.id.clone(), (mid, m.text.clone(), at));
                        prev_at = at;
                        continue;
                    }
                }
                // New: the site's time, else just after the message before it (and not before now).
                let at = m.at.unwrap_or_else(|| (prev_at + 1).max(now));
                let (p, md) = if m.role == "assistant" { (Some(provider), Some(assistant_model.as_str())) } else { (None, None) };
                let mid = new_id();
                tx.execute(
                    "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at, origin, external_id)
                     VALUES (?1, ?2, ?3, ?4, 'complete', ?5, ?6, ?7, ?8, ?9)",
                    params![mid, cid, m.role, m.text, p, md, at, source, m.id],
                )?;
                have.insert(m.id.clone(), (mid, m.text.clone(), at));
                report.added += 1;
                prev_at = at;
                last_at = last_at.max(at);
                changed = true;
            }
            if changed {
                let updated = prev_updated.max(last_at).max(chat.updated.unwrap_or(0));
                tx.execute("UPDATE conversations SET updated_at = ?2, synced_at = ?3 WHERE id = ?1", params![cid, updated, now])?;
                if existed {
                    report.updated += 1;
                }
                report.changed.push(cid.clone());
            } else {
                report.unchanged += 1;
                tx.execute("UPDATE conversations SET synced_at = ?2 WHERE id = ?1 AND COALESCE(synced_at, 0) < ?3", params![cid, now, now - SYNCED_AT_STEP])?;
            }
            report.conversations.push((chat.id.clone(), cid));
        }
        tx.commit()?;
        Ok(())
    })?;
    for cid in &report.changed {
        let _ = refresh_summary(db, cid);
    }
    Ok(report)
}

/// Brings claude.ai or ChatGPT conversations into Omnex (the browser extension's `sync.conversations`).
///
/// `source` is "claude" or "chatgpt"; `conversations` is the list
/// `[{id, title, url, created, updated, model, messages: [{id, role, text, at, attachments?: [{name, kind}]}]}]`
/// (or an object holding it under "conversations"). Times may be milliseconds, seconds or ISO 8601 text.
/// Safe to call as often as you like: chats are matched by source + id and messages by their id, so only
/// what is new or changed is written. Replies `{imported, updated, unchanged, skipped, added, edited,
/// conversations: [{id, conversationId}]}`, or `{imported: 0, updated: 0, disabled: true}` when that
/// source is off in Settings → Live sync.
pub fn import(app: &AppHandle, source: &str, conversations: &Value) -> AppResult<Value> {
    let db = app.state::<Db>();
    if !WEB_SOURCES.contains(&source) {
        return Err(invalid("Unknown chat source (use claude or chatgpt)."));
    }
    if !enabled(&db, source) {
        return Ok(json!({"imported": 0, "updated": 0, "disabled": true}));
    }
    let r = import_db(&db, source, conversations, &|model| route_for(Some(app), &db, source, model))?;
    mark_synced(&db, source);
    if !r.changed.is_empty() {
        for cid in &r.changed {
            let _ = app.emit(crate::gateway::CONVERSATION_UPDATED, json!({"conversationId": cid}));
        }
        let _ = app.emit("omnex://conversations-changed", json!({}));
        let _ = db.audit("chatsync.import", &format!("{}: {} new, {} updated, {} messages added, {} edited", label(source), r.imported, r.updated, r.added, r.edited));
    }
    let _ = app.emit("omnex://chatsync", json!({"source": source, "imported": r.imported, "updated": r.updated, "added": r.added}));
    Ok(json!({
        "imported": r.imported, "updated": r.updated, "unchanged": r.unchanged, "skipped": r.skipped,
        "added": r.added, "edited": r.edited,
        "conversations": r.conversations.iter().map(|(id, cid)| json!({"id": id, "conversationId": cid})).collect::<Vec<_>>(),
    }))
}

// ------------------------------------------------------------------ commands

/// Same as [`import`], for the app itself and tests in the window.
#[tauri::command]
pub async fn chatsync_import(app: AppHandle, source: String, conversations: Value) -> AppResult<Value> {
    tauri::async_runtime::spawn_blocking(move || import(&app, &source, &conversations)).await.map_err(|e| invalid(e.to_string()))?
}

fn count(db: &Db, sql: &str, like: &str) -> i64 {
    db.with_conn(|c| Ok(c.query_row(sql, [like], |r| r.get(0))?)).unwrap_or(0)
}

/// Settings → Live sync: each source's switch, last sync and how much is in Omnex.
#[tauri::command]
pub fn chatsync_status(app: AppHandle) -> AppResult<Value> {
    let db = app.state::<Db>();
    let mut sources = vec![];
    for s in WEB_SOURCES {
        let like = format!("web:{s}:%");
        sources.push(json!({
            "id": s, "label": label(s), "kind": "chat", "on": enabled(&db, s), "last": last_sync(&db, s),
            "chats": count(&db, "SELECT COUNT(*) FROM conversations WHERE source LIKE ?1", &like),
            "messages": count(&db, "SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.source LIKE ?1 AND m.origin IS NOT NULL", &like),
        }));
    }
    let (claude, codex) = crate::code::live::counts();
    for (s, n) in CODE_SOURCES.iter().zip([claude, codex]) {
        sources.push(json!({"id": s, "label": label(s), "kind": "code", "on": enabled(&db, s), "last": last_sync(&db, s), "sessions": n}));
    }
    let ignored = db.with_conn(|c| Ok(c.query_row("SELECT COUNT(*) FROM chat_sync_ignored", [], |r| r.get::<_, i64>(0))?)).unwrap_or(0);
    Ok(json!({"sources": sources, "ignored": ignored, "requested": sync_requested(&app)}))
}

/// Turns live sync for one source on or off (on this computer).
#[tauri::command]
pub fn chatsync_set(app: AppHandle, source: String, on: bool) -> AppResult<Value> {
    if !WEB_SOURCES.contains(&source.as_str()) && !CODE_SOURCES.contains(&source.as_str()) {
        return Err(invalid("Unknown source."));
    }
    let db = app.state::<Db>();
    db.setting_set(&on_key(&source), if on { "1" } else { "0" })?;
    db.audit("chatsync.set", &format!("{} {}", label(&source), if on { "on" } else { "off" }))?;
    chatsync_status(app.clone())
}

/// "Sync now": Claude Code / Codex sessions and Session Sync folders right away, and a request the
/// extension sees to send its claude.ai and ChatGPT chats again.
#[tauri::command]
pub async fn chatsync_now(app: AppHandle) -> AppResult<Value> {
    let out: Value = tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Db>();
        let now = now_ms();
        db.setting_set(REQUEST_KEY, &now.to_string())?;
        let local = crate::session_sync::run_sync(&app).unwrap_or(0);
        let code = crate::code::live::sync_now();
        let _ = app.emit("omnex://chatsync-request", json!({"at": now}));
        Ok::<Value, crate::error::AppError>(json!({"requested": now, "local": local, "code": code}))
    })
    .await
    .map_err(|e| invalid(e.to_string()))??;
    // 5.11: the browser extension reads claude.ai and ChatGPT; ask it to sync now (it answers {conversations}).
    let mut out = out;
    if crate::chrome::bridge::connected() {
        out["browser"] = crate::chrome::bridge::call("sync.now", json!({}), 60).await.unwrap_or_else(|e| json!({"error": e.to_string()}));
    } else {
        out["browser"] = json!({"error": "The Omnex browser extension isn't connected, so claude.ai and ChatGPT chats can't be read right now."});
    }
    Ok(out)
}

/// Lets synced chats you deleted come back the next time the extension sends them.
#[tauri::command]
pub fn chatsync_forget_deleted(app: AppHandle) -> AppResult<usize> {
    let db = app.state::<Db>();
    let n = db.with_conn(|c| Ok(c.execute("DELETE FROM chat_sync_ignored", [])?))?;
    db.audit("chatsync.forget_deleted", &format!("{n} chats"))?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cli(_: Option<&str>) -> (&'static str, String) {
        route("claude", true, false, None, &[])
    }

    fn fixture() -> Value {
        json!([{
            "id": "6f1c2a0e-1111-4222-8333-944455556666",
            "title": "Lisbon trip",
            "url": "https://claude.ai/chat/6f1c2a0e-1111-4222-8333-944455556666",
            "created": "2026-12-01T10:00:00Z",
            "updated": "2026-12-01T10:05:00Z",
            "model": "claude-opus-4-5",
            "messages": [
                {"id": "m1", "role": "user", "text": "Plan three days in Lisbon", "at": "2026-12-01T10:00:00Z"},
                {"id": "m2", "role": "assistant", "text": "Day 1: Alfama and the castle.", "at": "2026-12-01T10:00:20Z"},
                {"id": "m3", "role": "user", "text": "Add food stops", "at": 1796119500, "attachments": [{"name": "map.png", "kind": "image"}]},
                {"id": "m4", "role": "assistant", "text": "Time Out Market for lunch.", "at": 1796119520000i64}
            ]
        }])
    }

    fn texts(db: &Db, cid: &str) -> Vec<String> {
        db.messages(cid).unwrap().into_iter().map(|m| m.content).collect()
    }

    #[test]
    fn first_import_creates_a_labeled_conversation() {
        let db = Db::open_in_memory().unwrap();
        let r = import_db(&db, "claude", &fixture(), &cli).unwrap();
        assert_eq!((r.imported, r.updated, r.added, r.skipped), (1, 0, 4, 0));
        let convs = db.conversations().unwrap();
        assert_eq!(convs.len(), 1);
        let c = &convs[0];
        assert_eq!(c.title, "Lisbon trip");
        assert_eq!(c.source.as_deref(), Some("web:claude:6f1c2a0e-1111-4222-8333-944455556666"));
        assert_eq!(c.sync_url.as_deref(), Some("https://claude.ai/chat/6f1c2a0e-1111-4222-8333-944455556666"));
        assert!(c.synced_at.is_some());
        assert_eq!((c.provider_id.as_str(), c.model.as_str()), ("claude-cli", "default"), "continues on your Claude subscription");
        let msgs = db.messages(&c.id).unwrap();
        assert_eq!(msgs.len(), 4);
        assert!(msgs.iter().all(|m| m.origin.as_deref() == Some("claude")));
        assert_eq!(msgs[1].model.as_deref(), Some("claude-opus-4-5"));
        assert!(msgs[2].content.ends_with("(Attached in claude.ai: map.png (image))"));
        assert_eq!(msgs[2].created_at, 1_796_119_500_000, "seconds become milliseconds");
        assert_eq!(c.updated_at, 1_796_119_520_000);
    }

    #[test]
    fn messages_without_site_ids_survive_a_shifted_list() {
        // 5.12 (CHAT-35): no ids; the site later hides the first message. Nothing is overwritten or duplicated.
        let db = Db::open_in_memory().unwrap();
        let chat = |msgs: Value| json!([{ "id": "6f1c2a0e-1111-4222-8333-944455556677", "title": "T", "messages": msgs }]);
        let a = json!({"role": "user", "text": "first"});
        let b = json!({"role": "assistant", "text": "ok"});
        let c = json!({"role": "user", "text": "second"});
        let d = json!({"role": "assistant", "text": "ok"});
        import_db(&db, "claude", &chat(json!([a, b, c, d])), &cli).unwrap();
        let cid = db.conversations().unwrap()[0].id.clone();
        assert_eq!(texts(&db, &cid), vec!["first", "ok", "second", "ok"]);
        let r = import_db(&db, "claude", &chat(json!([b, c, d, {"role": "user", "text": "third"}])), &cli).unwrap();
        assert_eq!(r.edited, 0, "a shifted list is not an edit");
        assert_eq!(texts(&db, &cid), vec!["first", "ok", "second", "ok", "third"]);
    }

    #[test]
    fn reimport_appends_two_new_messages_in_order() {
        let db = Db::open_in_memory().unwrap();
        import_db(&db, "claude", &fixture(), &cli).unwrap();
        let mut v = fixture();
        let msgs = v[0]["messages"].as_array_mut().unwrap();
        msgs.push(json!({"id": "m5", "role": "user", "text": "And a day trip?", "at": 1796119600000i64}));
        msgs.push(json!({"id": "m6", "role": "assistant", "text": "Sintra by train.", "at": 1796119620000i64}));
        let r = import_db(&db, "claude", &v, &cli).unwrap();
        assert_eq!((r.imported, r.updated, r.added, r.edited), (0, 1, 2, 0));
        let cid = &db.conversations().unwrap()[0].id;
        let t = texts(&db, cid);
        assert_eq!(t.len(), 6);
        assert_eq!(&t[4..], &["And a day trip?".to_string(), "Sintra by train.".to_string()]);
    }

    #[test]
    fn title_change_is_followed_unless_renamed_in_omnex() {
        let db = Db::open_in_memory().unwrap();
        import_db(&db, "claude", &fixture(), &cli).unwrap();
        let mut v = fixture();
        v[0]["title"] = json!("Lisbon in December");
        let r = import_db(&db, "claude", &v, &cli).unwrap();
        assert_eq!(r.updated, 1);
        let c = db.conversations().unwrap().remove(0);
        assert_eq!(c.title, "Lisbon in December");
        // Renamed in Omnex: the next site rename leaves your title alone.
        db.conversation_rename(&c.id, "My trip").unwrap();
        v[0]["title"] = json!("Portugal");
        import_db(&db, "claude", &v, &cli).unwrap();
        assert_eq!(db.conversation(&c.id).unwrap().title, "My trip");
    }

    #[test]
    fn never_duplicates_and_keeps_messages_typed_in_omnex() {
        let db = Db::open_in_memory().unwrap();
        import_db(&db, "claude", &fixture(), &cli).unwrap();
        let cid = db.conversations().unwrap()[0].id.clone();
        // Continued in Omnex.
        let ex = db.begin_exchange(&cid, Some("Typed in Omnex"), &[], "claude-cli", "default").unwrap();
        db.finish_message(&ex.assistant.id, "Answered in Omnex", "complete", None).unwrap();
        // Same payload three times: nothing new.
        for _ in 0..3 {
            let r = import_db(&db, "claude", &fixture(), &cli).unwrap();
            assert_eq!((r.imported, r.updated, r.unchanged, r.added), (0, 0, 1, 0));
        }
        assert_eq!(db.conversations().unwrap().len(), 1);
        let msgs = db.messages(&cid).unwrap();
        assert_eq!(msgs.len(), 6);
        let omnex: Vec<_> = msgs.iter().filter(|m| m.origin.is_none()).map(|m| m.content.as_str()).collect();
        assert_eq!(omnex, vec!["Typed in Omnex", "Answered in Omnex"]);
        // An answer that was still being written on the site is updated in place, not added again.
        let mut v = fixture();
        v[0]["messages"][3]["text"] = json!("Time Out Market for lunch, then pastéis de nata in Belém.");
        let r = import_db(&db, "claude", &v, &cli).unwrap();
        assert_eq!((r.added, r.edited, r.updated), (0, 1, 1));
        assert_eq!(db.messages(&cid).unwrap().len(), 6);
        // A payload with the same message twice still adds it once.
        let mut v = fixture();
        let dup = v[0]["messages"][0].clone();
        v[0]["messages"].as_array_mut().unwrap().push(dup);
        assert_eq!(import_db(&db, "claude", &v, &cli).unwrap().added, 0);
    }

    #[test]
    fn sources_are_kept_apart_and_deleted_chats_stay_deleted() {
        let db = Db::open_in_memory().unwrap();
        import_db(&db, "claude", &fixture(), &cli).unwrap();
        let gpt = |_: Option<&str>| route("chatgpt", true, false, None, &[]);
        let r = import_db(&db, "chatgpt", &fixture(), &gpt).unwrap();
        assert_eq!(r.imported, 1, "same id on another site is another chat");
        let convs = db.conversations().unwrap();
        let g = convs.iter().find(|c| c.source.as_deref().unwrap_or("").starts_with("web:chatgpt:")).unwrap();
        assert_eq!(g.provider_id, "codex-cli");
        assert_eq!(g.sync_url.as_deref(), Some("https://chatgpt.com/c/6f1c2a0e-1111-4222-8333-944455556666"), "a claude.ai link isn't kept for ChatGPT");
        db.conversation_delete(&g.id).unwrap();
        let r = import_db(&db, "chatgpt", &fixture(), &gpt).unwrap();
        assert_eq!((r.imported, r.skipped), (0, 1));
        db.with_conn(|c| Ok(c.execute("DELETE FROM chat_sync_ignored", [])?)).unwrap();
        assert_eq!(import_db(&db, "chatgpt", &fixture(), &gpt).unwrap().imported, 1);
    }

    #[test]
    fn bad_input_is_skipped_or_refused() {
        let db = Db::open_in_memory().unwrap();
        assert!(import_db(&db, "gemini", &fixture(), &cli).is_err());
        assert!(import_db(&db, "claude", &json!({"x": 1}), &cli).is_err());
        let v = json!({"conversations": [
            {"id": "bad id with spaces", "messages": [{"role": "user", "text": "x"}]},
            {"id": "empty", "messages": []},
            {"id": "ok", "messages": [{"role": "system", "text": "skip"}, {"role": "human", "text": "hi"}, {"role": "assistant", "text": "  "}]}
        ]});
        let r = import_db(&db, "claude", &v, &cli).unwrap();
        assert_eq!((r.imported, r.skipped, r.added), (1, 2, 1));
        let c = db.conversations().unwrap().remove(0);
        assert_eq!(c.title, "hi", "untitled chats are named after the first message");
    }

    #[test]
    fn routes_follow_what_is_installed() {
        assert_eq!(route("claude", true, true, Some("claude-opus-4-5"), &[]), ("claude-cli", "default".into()));
        assert_eq!(route("chatgpt", false, false, None, &[]), ("codex-cli", "default".into()), "no key: the subscription");
        let listed = vec!["claude-a".to_string(), "claude-opus-4-5".to_string()];
        assert_eq!(route("claude", false, true, Some("claude-opus-4-5"), &listed), ("anthropic", "claude-opus-4-5".into()));
        assert_eq!(route("claude", false, true, Some("web-only"), &listed), ("anthropic", "claude-a".into()));
        assert_eq!(route("chatgpt", false, true, None, &[]).0, "openai");
    }

    #[test]
    fn long_chats_keep_a_summary_of_the_older_part() {
        let db = Db::open_in_memory().unwrap();
        let long = "word ".repeat(1_000);
        let msgs: Vec<Value> = (0..60).map(|i| json!({"id": format!("m{i}"), "role": if i % 2 == 0 { "user" } else { "assistant" }, "text": format!("Question {i}. {long}"), "at": 1_764_000_000_000i64 + i})).collect();
        import_db(&db, "chatgpt", &json!([{"id": "long", "title": "Long", "messages": msgs}]), &cli).unwrap();
        let cid = db.conversations().unwrap()[0].id.clone();
        let (text, covered, model) = crate::context::summary(&db, &cid).unwrap().unwrap();
        assert_eq!(covered, 40);
        assert_eq!(model, SUMMARY_MODEL);
        assert!(text.contains("Question 0.") && text.len() <= SUMMARY_MAX + 200);
        // A summary you asked an AI for is never replaced.
        crate::context::set_summary(&db, &cid, "AI summary", 10, "claude").unwrap();
        assert!(!refresh_summary(&db, &cid).unwrap());
        assert_eq!(crate::context::summary(&db, &cid).unwrap().unwrap().0, "AI summary");
    }

    #[test]
    fn times_parse_in_every_form() {
        assert_eq!(ms(&json!(1_796_119_500)), Some(1_796_119_500_000));
        assert_eq!(ms(&json!(1_796_119_500.5)), Some(1_796_119_500_500));
        assert_eq!(ms(&json!(1_796_119_500_000i64)), Some(1_796_119_500_000));
        assert_eq!(ms(&json!("2026-12-01T10:00:00Z")), Some(1_796_119_200_000));
        assert_eq!(ms(&json!("2026-12-01T10:00:00.250")), Some(1_796_119_200_250));
        assert_eq!(ms(&json!(null)), None);
        assert_eq!(ms(&json!("soon")), None);
    }
}
