//! Session Sync (4.5, N14): brings Claude Code and Codex sessions that live on
//! this PC into Omnex as conversations and keeps them updated. Nothing syncs
//! until the user opts in per project folder (user decision, 2026-11-27).
//!
//! Sources (local files only, read-only):
//! - Claude Code: %USERPROFILE%\.claude\projects\<project>\<session>.jsonl
//! - Codex: %USERPROFILE%\.codex\sessions\**\*.jsonl
//!
//! Omnex's own bridge sessions (run in the sandbox folder) are skipped: those
//! chats are already in Omnex.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

const ENABLED_KEY: &str = "sessionSync.folders"; // newline-separated "tool|folder"
const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub struct SyncedMessage {
    pub role: String,
    pub text: String,
    pub at: i64,
}

#[derive(Debug, Clone)]
pub struct SessionFile {
    pub tool: &'static str,
    pub session_id: String,
    pub folder: String,
    pub path: PathBuf,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

fn iso_ms(v: Option<&Value>) -> i64 {
    v.and_then(Value::as_str)
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp_millis())
        .unwrap_or(0)
}

fn text_of(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter(|p| matches!(p.get("type").and_then(Value::as_str), Some("text") | Some("input_text") | Some("output_text")))
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// Parses a Claude Code session file. Returns (cwd, messages). Tool calls,
/// tool results and system lines are skipped; only conversational text stays.
pub fn parse_claude(jsonl: &str) -> (Option<String>, Vec<SyncedMessage>) {
    let mut cwd = None;
    let mut out = Vec::new();
    for line in jsonl.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        if cwd.is_none() {
            cwd = v.get("cwd").and_then(Value::as_str).map(str::to_string);
        }
        let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
        if ty != "user" && ty != "assistant" {
            continue;
        }
        if v.get("isSidechain").and_then(Value::as_bool) == Some(true) || v.get("isMeta").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let msg = &v["message"];
        let role = msg.get("role").and_then(Value::as_str).unwrap_or(ty);
        let text = text_of(&msg["content"]).trim().to_string();
        if text.is_empty() || text.starts_with("<command-") || text.starts_with("<local-command") {
            continue;
        }
        out.push(SyncedMessage { role: role.into(), text, at: iso_ms(v.get("timestamp")) });
    }
    (cwd, out)
}

/// Parses a Codex session ("rollout") file tolerantly.
pub fn parse_codex(jsonl: &str) -> (Option<String>, Vec<SyncedMessage>) {
    let mut cwd = None;
    let mut out = Vec::new();
    for line in jsonl.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let payload = v.get("payload").unwrap_or(&v);
        if cwd.is_none() {
            cwd = payload.get("cwd").or_else(|| v.get("cwd")).and_then(Value::as_str).map(str::to_string);
        }
        let is_message = payload.get("type").and_then(Value::as_str) == Some("message") || v.get("type").and_then(Value::as_str) == Some("message");
        let role = payload.get("role").and_then(Value::as_str).unwrap_or("");
        if !is_message || (role != "user" && role != "assistant") {
            continue;
        }
        let text = text_of(&payload["content"]).trim().to_string();
        // Codex injects environment/instructions blocks as user messages.
        if text.is_empty() || text.starts_with("<environment_context>") || text.starts_with("<user_instructions>") {
            continue;
        }
        out.push(SyncedMessage { role: role.into(), text, at: iso_ms(v.get("timestamp")) });
    }
    (cwd, out)
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() && depth > 0 {
            walk(&p, depth - 1, out);
        } else if p.extension().and_then(|x| x.to_str()) == Some("jsonl") {
            out.push(p);
        }
    }
}

fn sandbox_marker() -> String {
    std::env::temp_dir().join("omnex-cli-sandbox").display().to_string().to_lowercase()
}

/// Finds session files. The folder is the session's working directory
/// (read from the file), falling back to the storage folder name.
pub fn discover() -> Vec<SessionFile> {
    let sandbox = sandbox_marker();
    list_files()
        .into_iter()
        .filter_map(|mut f| {
            if std::fs::metadata(&f.path).map(|m| m.len()).unwrap_or(0) > MAX_FILE_BYTES {
                return None;
            }
            f.folder = cwd_of(&f);
            if f.folder.to_lowercase().starts_with(&sandbox) {
                return None; // Omnex's own bridge sessions
            }
            Some(f)
        })
        .collect()
}

/// Session files without reading them (5.12: cheap; callers read only what they need).
fn list_files() -> Vec<SessionFile> {
    let Some(h) = home() else { return vec![] };
    let mut out = Vec::new();
    let mut files = Vec::new();
    walk(&h.join(".claude").join("projects"), 1, &mut files);
    for p in files.drain(..) {
        let sid = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        out.push(SessionFile { tool: "claude-code", session_id: sid, folder: String::new(), path: p });
    }
    walk(&h.join(".codex").join("sessions"), 4, &mut files);
    for p in files {
        let sid = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        out.push(SessionFile { tool: "codex", session_id: sid, folder: String::new(), path: p });
    }
    out
}

/// 5.12: a session file's working folder never changes, so it is read from the file's start once and
/// remembered (the 30-second loop no longer reads 64 KB of every session file each time).
fn cwd_of(f: &SessionFile) -> String {
    static CACHE: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<PathBuf, String>>> = std::sync::LazyLock::new(Default::default);
    if let Some(c) = CACHE.lock().unwrap_or_else(|e| e.into_inner()).get(&f.path) {
        return c.clone();
    }
    let head = read_head(&f.path);
    let (cwd, _) = if f.tool == "codex" { parse_codex(&head) } else { parse_claude(&head) };
    let Some(cwd) = cwd else {
        // Not known yet (a brand-new file): try again next time.
        return f.path.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()).unwrap_or("unknown").to_string();
    };
    CACHE.lock().unwrap_or_else(|e| e.into_inner()).insert(f.path.clone(), cwd.clone());
    cwd
}

fn mtime_ms(p: &Path) -> Option<i64> {
    std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64)
}

/// 5.12: the last `max` bytes of a file (whole lines only).
fn read_tail(p: &Path, max: u64) -> String {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut f) = std::fs::File::open(p) else { return String::new() };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(max);
    if f.seek(SeekFrom::Start(start)).is_err() {
        return String::new();
    }
    let mut buf = Vec::new();
    let _ = f.take(max).read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf).into_owned();
    if start > 0 {
        // Drop the partial first line.
        text.split_once('\n').map(|(_, rest)| rest.to_string()).unwrap_or_default()
    } else {
        text
    }
}

fn read_head(p: &Path) -> String {
    use std::io::Read;
    let mut s = String::new();
    if let Ok(f) = std::fs::File::open(p) {
        let _ = f.take(64 * 1024).read_to_string(&mut s);
    }
    s
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncFolder {
    pub tool: String,
    pub folder: String,
    pub sessions: usize,
    pub enabled: bool,
    pub last_activity: i64,
}

fn enabled_set(db: &Db) -> HashSet<String> {
    db.setting_get(ENABLED_KEY).ok().flatten().unwrap_or_default().lines().filter(|l| !l.is_empty()).map(str::to_string).collect()
}

#[tauri::command]
pub fn session_sync_folders(db: State<'_, Db>) -> AppResult<Vec<SyncFolder>> {
    let enabled = enabled_set(&db);
    let mut map: BTreeMap<(String, String), (usize, i64)> = BTreeMap::new();
    for f in discover() {
        let modified = std::fs::metadata(&f.path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let e = map.entry((f.tool.to_string(), f.folder.clone())).or_insert((0, 0));
        e.0 += 1;
        e.1 = e.1.max(modified);
    }
    let mut out: Vec<SyncFolder> = map
        .into_iter()
        .map(|((tool, folder), (n, last))| SyncFolder { enabled: enabled.contains(&format!("{tool}|{folder}")), tool, folder, sessions: n, last_activity: last })
        .collect();
    out.sort_by_key(|f| std::cmp::Reverse(f.last_activity));
    Ok(out)
}

#[tauri::command]
pub fn session_sync_set(app: AppHandle, tool: String, folder: String, enabled: bool) -> AppResult<usize> {
    if tool != "claude-code" && tool != "codex" {
        return Err(AppError::Invalid("Unknown tool.".into()));
    }
    let db = app.state::<Db>();
    let mut set = enabled_set(&db);
    let key = format!("{tool}|{folder}");
    if enabled {
        set.insert(key);
    } else {
        set.remove(&key);
    }
    let v: Vec<String> = set.into_iter().collect();
    db.setting_set(ENABLED_KEY, &v.join("\n"))?;
    db.audit("session_sync.folder", &format!("{tool} {folder} {}", if enabled { "on" } else { "off" }))?;
    if enabled { run_sync(&app) } else { Ok(0) }
}

impl Db {
    /// Inserts or extends one synced session. Returns messages added.
    pub fn sync_session(&self, tool: &str, session_id: &str, folder: &str, msgs: &[SyncedMessage]) -> AppResult<usize> {
        if msgs.is_empty() {
            return Ok(0);
        }
        let source = format!("{tool}:{session_id}");
        self.with_conn(|c| {
            use rusqlite::OptionalExtension;
            let tx = c.transaction()?;
            let existing: Option<String> = tx.query_row("SELECT id FROM conversations WHERE source = ?1", [&source], |r| r.get(0)).optional()?;
            let cid = match existing {
                Some(id) => id,
                None => {
                    let id = new_id();
                    let first = msgs.iter().find(|m| m.role == "user").map(|m| m.text.as_str()).unwrap_or("Synced session");
                    // Split on both separators: a Windows path is one "file name" on macOS.
                    let folder_name = folder.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().filter(|s| !s.is_empty()).unwrap_or(folder);
                    let title: String = format!("{} · {}", folder_name, first.split_whitespace().collect::<Vec<_>>().join(" ")).chars().take(120).collect();
                    let created = msgs.first().map(|m| m.at).filter(|t| *t > 0).unwrap_or_else(now_ms);
                    let provider = if tool == "codex" { "codex-cli" } else { "claude-cli" };
                    tx.execute(
                        "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, source)
                         VALUES (?1, 'default', ?2, ?3, 'default', ?4, ?4, ?5)",
                        params![id, title, provider, created, source],
                    )?;
                    id
                }
            };
            let have: i64 = tx.query_row("SELECT COUNT(*) FROM messages WHERE conversation_id = ?1", [&cid], |r| r.get(0))?;
            let mut added = 0;
            for (i, m) in msgs.iter().enumerate().skip(have as usize) {
                let at = if m.at > 0 { m.at } else { now_ms() + i as i64 };
                let (provider, model) = if m.role == "assistant" {
                    (Some(if tool == "codex" { "codex-cli" } else { "claude-cli" }), Some(format!("{tool} (synced)")))
                } else {
                    (None, None)
                };
                // 5.11: labeled with where it was written (Claude Code or Codex).
                tx.execute(
                    "INSERT INTO messages (id, conversation_id, role, content, status, provider_id, model, created_at, origin) VALUES (?1, ?2, ?3, ?4, 'complete', ?5, ?6, ?7, ?8)",
                    params![new_id(), cid, m.role, m.text, provider, model, at, tool],
                )?;
                added += 1;
            }
            if added > 0 {
                let last = msgs.last().map(|m| m.at).filter(|t| *t > 0).unwrap_or_else(now_ms);
                tx.execute("UPDATE conversations SET updated_at = ?2, synced_at = ?3 WHERE id = ?1", params![cid, last, now_ms()])?;
            }
            tx.commit()?;
            Ok(added)
        })
    }
}

/// 4.7.0: looks at sessions changed in the last 15 minutes (every folder, not
/// only synced ones) for "usage limit reached" replies, so running out in a
/// terminal Claude Code / Codex session also shows Omnex's popup.
pub fn scan_limits(db: &Db) {
    let now = crate::storage::now_ms();
    // 5.12: the modified time is checked before anything is read, and only the end of a recent file
    // is read (the last few replies are all that matter here).
    for f in list_files() {
        if !mtime_ms(&f.path).is_some_and(|t| now - t < 15 * 60_000) {
            continue;
        }
        if cwd_of(&f).to_lowercase().starts_with(&sandbox_marker()) {
            continue;
        }
        let text = read_tail(&f.path, 256 * 1024);
        let (_, msgs) = if f.tool == "codex" { parse_codex(&text) } else { parse_claude(&text) };
        let provider = if f.tool == "codex" { "codex-cli" } else { "claude-cli" };
        if crate::accounts::selected_id(provider).is_some() { continue; }
        if let Some(m) = msgs.iter().rev().take(5).find(|m| m.role == "assistant" && m.at > now - 15 * 60_000 && crate::limits::is_limit_text(&m.text)) {
            crate::limits::record_text(db, provider, &m.text, None);
        }
    }
}

/// 5.12: size and modified time of each session file at its last sync.
static SEEN: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<PathBuf, (u64, i64)>>> = std::sync::LazyLock::new(Default::default);

/// Syncs every opted-in folder. Returns messages added.
pub fn run_sync(app: &AppHandle) -> AppResult<usize> {
    scan_limits(&app.state::<Db>());
    let db = app.state::<Db>();
    let enabled = enabled_set(&db);
    if enabled.is_empty() {
        return Ok(0);
    }
    let mut added = 0;
    // 5.12: files unchanged since their last sync are skipped (no whole-file read every 30 s).
    for f in discover() {
        if !enabled.contains(&format!("{}|{}", f.tool, f.folder)) {
            continue;
        }
        let stamp = (std::fs::metadata(&f.path).map(|m| m.len()).unwrap_or(0), mtime_ms(&f.path).unwrap_or(0));
        if SEEN.lock().unwrap_or_else(|e| e.into_inner()).get(&f.path) == Some(&stamp) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&f.path) else { continue };
        let (_, msgs) = if f.tool == "codex" { parse_codex(&text) } else { parse_claude(&text) };
        added += db.sync_session(f.tool, &f.session_id, &f.folder, &msgs)?;
        SEEN.lock().unwrap_or_else(|e| e.into_inner()).insert(f.path.clone(), stamp);
    }
    if added > 0 {
        let _ = app.emit("omnex://conversations-changed", serde_json::json!({}));
        let _ = db.audit("session_sync.run", &format!("{added} messages"));
    }
    Ok(added)
}

#[tauri::command]
pub fn session_sync_now(app: AppHandle) -> AppResult<usize> {
    // Sync now reads every file again.
    SEEN.lock().unwrap_or_else(|e| e.into_inner()).clear();
    run_sync(&app)
}

/// Background loop: re-syncs opted-in folders every 30 s ("live").
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(std::time::Duration::from_secs(30));
            let _ = run_sync(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const CLAUDE: &str = r#"{"type":"summary","summary":"x"}
{"type":"user","cwd":"N:\\CodingStuff\\Omnex","sessionId":"s1","timestamp":"2026-11-27T10:00:00Z","message":{"role":"user","content":"Fix the build"}}
{"type":"assistant","timestamp":"2026-11-27T10:00:05Z","message":{"role":"assistant","content":[{"type":"text","text":"Looking at it."},{"type":"tool_use","name":"Bash","input":{}}]}}
{"type":"user","timestamp":"2026-11-27T10:00:06Z","message":{"role":"user","content":[{"type":"tool_result","content":"ok"}]}}
{"type":"user","isMeta":true,"message":{"role":"user","content":"<command-name>/clear</command-name>"}}
{"type":"assistant","timestamp":"2026-11-27T10:00:09Z","message":{"role":"assistant","content":[{"type":"text","text":"Fixed."}]}}"#;

    const CODEX: &str = r#"{"type":"session_meta","payload":{"id":"c1","cwd":"C:\\proj"}}
{"type":"response_item","timestamp":"2026-11-27T11:00:00Z","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>cwd</environment_context>"}]}}
{"type":"response_item","timestamp":"2026-11-27T11:00:01Z","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Write tests"}]}}
{"type":"response_item","timestamp":"2026-11-27T11:00:05Z","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Done."}]}}
{"type":"response_item","payload":{"type":"function_call","name":"shell"}}"#;

    #[test]
    fn tails_keep_whole_lines_only() {
        let p = std::env::temp_dir().join(format!("omnex-tail-{}.jsonl", new_id()));
        std::fs::write(&p, "first line\nsecond line\nthird\n").unwrap();
        assert_eq!(read_tail(&p, 1024), "first line\nsecond line\nthird\n");
        assert_eq!(read_tail(&p, 10), "third\n", "the cut first line is dropped");
        let _ = std::fs::remove_file(&p);
        assert_eq!(read_tail(&p, 10), "");
    }

    #[test]
    fn parses_claude_code_sessions() {
        let (cwd, m) = parse_claude(CLAUDE);
        assert_eq!(cwd.as_deref(), Some("N:\\CodingStuff\\Omnex"));
        let texts: Vec<&str> = m.iter().map(|x| x.text.as_str()).collect();
        assert_eq!(texts, vec!["Fix the build", "Looking at it.", "Fixed."]);
        assert_eq!(m[0].role, "user");
    }

    #[test]
    fn parses_codex_sessions() {
        let (cwd, m) = parse_codex(CODEX);
        assert_eq!(cwd.as_deref(), Some("C:\\proj"));
        let texts: Vec<&str> = m.iter().map(|x| x.text.as_str()).collect();
        assert_eq!(texts, vec!["Write tests", "Done."]);
    }

    #[test]
    fn sync_is_incremental_and_idempotent() {
        let db = Db::open_in_memory().unwrap();
        let (_, m) = parse_claude(CLAUDE);
        assert_eq!(db.sync_session("claude-code", "s1", "N:\\CodingStuff\\Omnex", &m[..2]).unwrap(), 2);
        assert_eq!(db.sync_session("claude-code", "s1", "N:\\CodingStuff\\Omnex", &m).unwrap(), 1);
        assert_eq!(db.sync_session("claude-code", "s1", "N:\\CodingStuff\\Omnex", &m).unwrap(), 0);
        let convs = db.conversations().unwrap();
        assert_eq!(convs.len(), 1);
        assert!(convs[0].title.starts_with("Omnex · Fix the build"));
        assert_eq!(db.messages(&convs[0].id).unwrap().len(), 3);
    }
}
