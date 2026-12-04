//! 5.6.5: Continue where you left off. Pick up a conversation from Claude Code, Codex,
//! claude.ai or ChatGPT in Omnex with its context carried over.
//!
//! - Claude Code and Codex: read-only from their session files on this PC (same parsers as
//!   Session Sync, nothing is synced or changed).
//! - claude.ai and ChatGPT keep chats in the cloud, so the user imports the official data export
//!   (Settings → Export data) once: the .zip or its conversations.json. Omnex keeps a trimmed copy
//!   (recent messages of each chat) in its data folder; "Remove imported" deletes it.
//! - Continuing builds a carry-over brief (earlier messages as one-liners, the latest in full)
//!   that goes into a new chat's message box for the user to review and send to any AI.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::session_sync::{discover, parse_claude, parse_codex, SyncedMessage};

const MAX_EXPORT_BYTES: u64 = 400 * 1024 * 1024;
const KEEP_MESSAGES: usize = 40;
const KEEP_CHARS: usize = 6_000;
const KEEP_CHATS: usize = 3_000;
const RECENT_BUDGET: usize = 10_000;

fn err(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

fn store_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(&e.to_string()))?.join("handoff");
    std::fs::create_dir_all(&d).map_err(|e| err(&e.to_string()))?;
    Ok(d)
}

fn label(source: &str) -> &'static str {
    match source {
        "claude-code" => "Claude Code",
        "codex" => "Codex",
        "claude" => "Claude (claude.ai)",
        "chatgpt" => "ChatGPT",
        "omnex" => "another AI in Omnex",
        _ => "another app",
    }
}

fn clip(s: &str, n: usize) -> String {
    let t = s.trim();
    if t.chars().count() <= n {
        t.to_string()
    } else {
        format!("{}…", t.chars().take(n).collect::<String>().trim_end())
    }
}

fn one_line(s: &str, n: usize) -> String {
    clip(&s.split_whitespace().collect::<Vec<_>>().join(" "), n)
}

// ---------- export parsing ----------

/// A chat from an export, trimmed to what a carry-over needs.
pub(crate) fn chat(id: &str, title: &str, updated: i64, msgs: Vec<(String, String)>) -> Value {
    let total = msgs.len();
    let kept: Vec<Value> = msgs.into_iter().filter(|(_, t)| !t.trim().is_empty()).rev().take(KEEP_MESSAGES).collect::<Vec<_>>().into_iter().rev()
        .map(|(r, t)| json!({"role": r, "text": clip(&t, KEEP_CHARS)})).collect();
    json!({"id": id, "title": if title.trim().is_empty() { "Untitled chat" } else { title.trim() }, "updatedAt": updated, "total": total, "messages": kept})
}

fn iso_ms(s: Option<&str>) -> i64 {
    s.and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.timestamp_millis()).unwrap_or(0)
}

/// ChatGPT export (conversations.json): follows each chat's current branch from the last node back.
pub(crate) fn parse_chatgpt(v: &Value) -> Vec<Value> {
    let mut out = vec![];
    for c in v.as_array().into_iter().flatten() {
        let mapping = &c["mapping"];
        let mut node = c["current_node"].as_str().map(str::to_string);
        let mut msgs = vec![];
        let mut guard = 0;
        while let Some(id) = node {
            guard += 1;
            if guard > 20_000 {
                break;
            }
            let n = &mapping[&id];
            let m = &n["message"];
            let role = m["author"]["role"].as_str().unwrap_or("");
            if (role == "user" || role == "assistant") && m["content"]["content_type"].as_str().unwrap_or("text") == "text" {
                let text: Vec<String> = m["content"]["parts"].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(str::to_string)).collect();
                let text = text.join("\n");
                if !text.trim().is_empty() {
                    msgs.push((role.to_string(), text));
                }
            }
            node = n["parent"].as_str().map(str::to_string);
        }
        msgs.reverse();
        if msgs.is_empty() {
            continue;
        }
        let id = c["conversation_id"].as_str().or_else(|| c["id"].as_str()).unwrap_or_default();
        let upd = c["update_time"].as_f64().or_else(|| c["create_time"].as_f64()).map(|t| (t * 1000.0) as i64).unwrap_or(0);
        out.push(chat(id, c["title"].as_str().unwrap_or(""), upd, msgs));
    }
    out
}

/// claude.ai export (conversations.json): chat_messages with sender human/assistant.
pub(crate) fn parse_claude_export(v: &Value) -> Vec<Value> {
    let mut out = vec![];
    for c in v.as_array().into_iter().flatten() {
        let msgs: Vec<(String, String)> = c["chat_messages"].as_array().into_iter().flatten().filter_map(|m| {
            let role = match m["sender"].as_str()? { "human" => "user", "assistant" => "assistant", _ => return None };
            let mut text = m["text"].as_str().unwrap_or_default().to_string();
            if text.trim().is_empty() {
                text = m["content"].as_array().into_iter().flatten().filter(|p| p["type"] == "text").filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("\n");
            }
            Some((role.to_string(), text))
        }).collect();
        if msgs.is_empty() {
            continue;
        }
        let id = c["uuid"].as_str().unwrap_or_default();
        let upd = iso_ms(c["updated_at"].as_str()).max(iso_ms(c["created_at"].as_str()));
        out.push(chat(id, c["name"].as_str().unwrap_or(""), upd, msgs));
    }
    out
}

/// Which service an export came from.
pub(crate) fn detect(v: &Value) -> Option<&'static str> {
    let first = v.as_array()?.iter().find(|c| c.is_object())?;
    if first.get("mapping").is_some() {
        Some("chatgpt")
    } else if first.get("chat_messages").is_some() {
        Some("claude")
    } else {
        None
    }
}

fn read_export(path: &Path) -> AppResult<Value> {
    let meta = std::fs::metadata(path).map_err(|_| err("Could not read that file."))?;
    if meta.len() > MAX_EXPORT_BYTES {
        return Err(err("That export is larger than 400 MB."));
    }
    let is_zip = path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("zip"));
    let bytes = if is_zip {
        let f = std::fs::File::open(path).map_err(|_| err("Could not open the .zip file."))?;
        let mut z = zip::ZipArchive::new(f).map_err(|_| err("That .zip file couldn't be read."))?;
        let name = (0..z.len()).filter_map(|i| z.by_index(i).ok().map(|e| e.name().to_string())).find(|n| n.rsplit('/').next() == Some("conversations.json"))
            .ok_or_else(|| err("The .zip has no conversations.json. Use the export from claude.ai or ChatGPT."))?;
        let mut e = z.by_name(&name).map_err(|_| err("Could not read conversations.json in the .zip."))?;
        if e.size() > MAX_EXPORT_BYTES {
            return Err(err("conversations.json is larger than 400 MB."));
        }
        let mut b = Vec::with_capacity(e.size() as usize);
        std::io::Read::read_to_end(&mut e, &mut b).map_err(|_| err("Could not unpack conversations.json."))?;
        b
    } else {
        std::fs::read(path).map_err(|_| err("Could not read that file."))?
    };
    serde_json::from_slice(&bytes).map_err(|_| err("That file isn't a Claude or ChatGPT conversations export."))
}

// ---------- commands ----------

/// Imports a claude.ai or ChatGPT data export the user picks.
#[tauri::command]
pub async fn handoff_import(app: AppHandle) -> AppResult<Value> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().set_title("Choose your Claude or ChatGPT data export (.zip or conversations.json)").add_filter("Export", &["zip", "json"]).blocking_pick_file();
    let Some(file) = picked else { return Ok(json!({"cancelled": true})) };
    let path = file.into_path().map_err(|_| err("Could not open that file."))?;
    let dir = store_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || -> AppResult<Value> {
        let v = read_export(&path)?;
        let source = detect(&v).ok_or_else(|| err("That file isn't a Claude or ChatGPT conversations export."))?;
        let mut chats = if source == "chatgpt" { parse_chatgpt(&v) } else { parse_claude_export(&v) };
        chats.sort_by_key(|c| std::cmp::Reverse(c["updatedAt"].as_i64().unwrap_or(0)));
        chats.truncate(KEEP_CHATS);
        let n = chats.len();
        std::fs::write(dir.join(format!("{source}.json")), serde_json::to_vec(&chats).unwrap_or_default()).map_err(|e| err(&e.to_string()))?;
        Ok(json!({"source": source, "label": label(source), "count": n}))
    })
    .await
    .map_err(|e| err(&e.to_string()))?
}

/// Deletes the imported copy of an export.
#[tauri::command]
pub fn handoff_forget(app: AppHandle, source: String) -> AppResult<()> {
    if source != "claude" && source != "chatgpt" {
        return Err(err("Unknown source."));
    }
    let p = store_dir(&app)?.join(format!("{source}.json"));
    if p.exists() {
        std::fs::remove_file(p).map_err(|e| err(&e.to_string()))?;
    }
    Ok(())
}

fn imported(app: &AppHandle, source: &str) -> Vec<Value> {
    store_dir(app).ok().and_then(|d| std::fs::read(d.join(format!("{source}.json"))).ok()).and_then(|b| serde_json::from_slice::<Vec<Value>>(&b).ok()).unwrap_or_default()
}

fn modified_ms(p: &Path) -> i64 {
    std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn local_session(tool: &str, path: &Path) -> (Option<String>, Vec<SyncedMessage>) {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    if tool == "codex" { parse_codex(&text) } else { parse_claude(&text) }
}

/// 5.9 (N66): days after which an imported claude.ai / ChatGPT export counts as stale.
pub const REIMPORT_DAYS: i64 = 7;

/// True when an export imported at `imported_ms` should be refreshed, and no reminder went out in the last week.
pub fn reimport_due(imported_ms: i64, last_reminder_ms: i64, now: i64) -> bool {
    let week = REIMPORT_DAYS * 86_400_000;
    imported_ms > 0 && now - imported_ms >= week && now - last_reminder_ms >= week
}

/// Weekly reminder to import a fresh claude.ai / ChatGPT export (turn off with setting handoff.reimportReminder = "0").
pub fn reimport_tick(app: &AppHandle) {
    use tauri::Manager;
    let db = app.state::<crate::storage::Db>();
    if db.setting_get("handoff.reimportReminder").ok().flatten().as_deref() == Some("0") {
        return;
    }
    let Ok(dir) = store_dir(app) else { return };
    let now = crate::storage::now_ms();
    for src in ["claude", "chatgpt"] {
        let path = dir.join(format!("{src}.json"));
        if !path.is_file() {
            continue;
        }
        let key = format!("handoff.reminded.{src}");
        let last = db.setting_get(&key).ok().flatten().and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
        if reimport_due(modified_ms(&path), last, now) {
            let _ = db.setting_set(&key, &now.to_string());
            crate::notify::push(
                "reimport",
                &format!("Refresh your {} chats", label(src)),
                &format!("Your imported {} export is over a week old. Download a new export (Settings → Export data) and import it in AI Chat → Continue where you left off, so History has your newest chats.", label(src)),
                None,
                None,
            );
        }
    }
}

/// Recent chats from every source, newest first.
#[tauri::command]
pub async fn handoff_list(app: AppHandle) -> AppResult<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut files = discover();
        files.sort_by_key(|f| std::cmp::Reverse(modified_ms(&f.path)));
        let mut items: Vec<Value> = vec![];
        for f in files.into_iter().take(40) {
            let (_, msgs) = local_session(f.tool, &f.path);
            let Some(first) = msgs.iter().find(|m| m.role == "user") else { continue };
            items.push(json!({
                "source": f.tool, "id": f.session_id, "title": one_line(&first.text, 90), "folder": f.folder,
                "updatedAt": modified_ms(&f.path), "messages": msgs.len(),
            }));
        }
        let mut counts = json!({});
        for src in ["claude", "chatgpt"] {
            let list = imported(&app, src);
            counts[src] = json!(list.len());
            for c in list.iter().take(150) {
                items.push(json!({"source": src, "id": c["id"], "title": c["title"], "folder": null, "updatedAt": c["updatedAt"], "messages": c["total"]}));
            }
        }
        items.sort_by_key(|v| std::cmp::Reverse(v["updatedAt"].as_i64().unwrap_or(0)));
        Ok(json!({"items": items, "imported": counts}))
    })
    .await
    .map_err(|e| err(&e.to_string()))?
}

/// The carry-over brief: earlier messages as one-liners, the most recent in full (within a budget).
pub(crate) fn brief(source: &str, title: &str, folder: Option<&str>, msgs: &[(String, String)]) -> String {
    let mut recent: Vec<String> = vec![];
    let mut used = 0;
    let mut cut = msgs.len();
    for (i, (role, text)) in msgs.iter().enumerate().rev() {
        let line = format!("{}: {}", if role == "user" { "Me" } else { "Assistant" }, clip(text, 4_000));
        if used + line.len() > RECENT_BUDGET && !recent.is_empty() {
            break;
        }
        used += line.len();
        recent.push(line);
        cut = i;
    }
    recent.reverse();
    let earlier: Vec<String> = msgs[..cut].iter().rev().take(25).collect::<Vec<_>>().into_iter().rev()
        .map(|(r, t)| format!("- {}: {}", if r == "user" { "Me" } else { "Assistant" }, one_line(t, 160))).collect();
    let mut out = format!("I'm continuing a conversation from {} (\"{}\"){}. Here's where we left off.", label(source), one_line(title, 120), folder.map(|f| format!(", working in the folder {f}")).unwrap_or_default());
    if !earlier.is_empty() {
        out.push_str(&format!("\n\nEarlier in that conversation ({} of {} older messages, first lines only):\n{}", earlier.len(), cut, earlier.join("\n")));
    }
    out.push_str(&format!("\n\nMost recent messages:\n{}", recent.join("\n\n")));
    out.push_str("\n\nPlease pick up from here: in two or three lines, say what we were working on and what the next step is, then continue with it.");
    out
}

#[tauri::command]
pub async fn handoff_context(app: AppHandle, source: String, id: String) -> AppResult<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let (title, folder, msgs): (String, Option<String>, Vec<(String, String)>) = match source.as_str() {
            "claude-code" | "codex" => {
                let f = discover().into_iter().find(|f| f.tool == source && f.session_id == id).ok_or_else(|| err("That session isn't on this PC anymore."))?;
                let (_, m) = local_session(f.tool, &f.path);
                let title = m.iter().find(|x| x.role == "user").map(|x| one_line(&x.text, 90)).unwrap_or_else(|| "Session".into());
                (title, Some(f.folder), m.into_iter().map(|x| (x.role, x.text)).collect())
            }
            "claude" | "chatgpt" => {
                let c = imported(&app, &source).into_iter().find(|c| c["id"].as_str() == Some(id.as_str())).ok_or_else(|| err("That chat isn't in the imported export. Import it again."))?;
                let m = c["messages"].as_array().into_iter().flatten().map(|x| (x["role"].as_str().unwrap_or("user").to_string(), x["text"].as_str().unwrap_or_default().to_string())).collect();
                (c["title"].as_str().unwrap_or("Chat").to_string(), None, m)
            }
            _ => return Err(err("Unknown source.")),
        };
        if msgs.is_empty() {
            return Err(err("That conversation has no messages to carry over."));
        }
        Ok(json!({"title": title, "folder": folder, "source": source, "label": label(&source), "text": brief(&source, &title, folder.as_deref(), &msgs), "messages": msgs.len()}))
    })
    .await
    .map_err(|e| err(&e.to_string()))?
}

#[cfg(test)]
mod tests {
    #[test]
    fn reimport_reminder_once_a_week() {
        let day = 86_400_000;
        let now = 100 * day;
        assert!(super::reimport_due(now - 8 * day, 0, now));
        assert!(!super::reimport_due(now - 3 * day, 0, now), "fresh export");
        assert!(!super::reimport_due(now - 8 * day, now - day, now), "reminded yesterday");
        assert!(!super::reimport_due(0, 0, now), "never imported");
    }

    use super::*;

    #[test]
    fn chatgpt_export_follows_current_branch() {
        let v = json!([{
            "title": "Trip", "conversation_id": "c1", "update_time": 1700000000.5, "current_node": "n3",
            "mapping": {
                "n0": {"message": null, "parent": null},
                "n1": {"message": {"author": {"role": "user"}, "content": {"content_type": "text", "parts": ["Plan Lisbon"]}}, "parent": "n0"},
                "n2x": {"message": {"author": {"role": "assistant"}, "content": {"content_type": "text", "parts": ["old branch"]}}, "parent": "n1"},
                "n2": {"message": {"author": {"role": "assistant"}, "content": {"content_type": "text", "parts": ["Day 1: Alfama"]}}, "parent": "n1"},
                "n3": {"message": {"author": {"role": "user"}, "content": {"content_type": "text", "parts": ["Add day 2"]}}, "parent": "n2"}
            }
        }]);
        assert_eq!(detect(&v), Some("chatgpt"));
        let c = &parse_chatgpt(&v)[0];
        let texts: Vec<&str> = c["messages"].as_array().unwrap().iter().map(|m| m["text"].as_str().unwrap()).collect();
        assert_eq!(texts, vec!["Plan Lisbon", "Day 1: Alfama", "Add day 2"]);
        assert_eq!(c["updatedAt"], 1700000000500i64);
    }

    #[test]
    fn claude_export_and_detect() {
        let v = json!([{ "uuid": "u1", "name": "Pricing", "updated_at": "2026-11-29T10:00:00Z", "chat_messages": [
            {"sender": "human", "text": "Rewrite pricing"},
            {"sender": "assistant", "text": "", "content": [{"type": "text", "text": "Here you go"}]}
        ]}]);
        assert_eq!(detect(&v), Some("claude"));
        let c = &parse_claude_export(&v)[0];
        assert_eq!(c["title"], "Pricing");
        assert_eq!(c["messages"][1]["text"], "Here you go");
        assert_eq!(detect(&json!([{"x": 1}])), None);
    }

    #[test]
    fn brief_keeps_recent_in_full() {
        let msgs: Vec<(String, String)> = (0..60).map(|i| (if i % 2 == 0 { "user" } else { "assistant" }.to_string(), format!("message {i} {}", "x".repeat(400)))).collect();
        let b = brief("codex", "Fix login", Some("C:/repo"), &msgs);
        assert!(b.starts_with("I'm continuing a conversation from Codex (\"Fix login\"), working in the folder C:/repo."));
        assert!(b.contains("message 59"));
        assert!(b.contains("Earlier in that conversation"));
        assert!(b.len() < 20_000);
        let short = brief("chatgpt", "Hi", None, &[("user".into(), "hello".into())]);
        assert!(!short.contains("Earlier") && short.contains("Me: hello"));
    }
}
