//! 5.7 AI Chat workbench: the panels behind the chat toolbar (owner's design, 2026-11-30).
//! - Terminal: a real shell (PowerShell / the user's login shell) on a PTY, typed into by the user only.
//!   The AI has no command that writes to it; AI commands still go through computer actions with approval.
//! - Changes: a journal of every file Omnex itself wrote (AI computer actions and Developer Studio),
//!   with the original kept so a change can be undone, plus Git status/diff of the chat's project folder.
//! - Files: the chat's attachments, files it changed, and the project folder.
//! - Browser: a child webview inside the main window (http/https only, no IPC for web pages).
use crate::{actions, error::{AppError, AppResult}, storage::{Db, new_id, now_ms}};
use base64::Engine;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, io::{Read, Write}, path::{Path, PathBuf}, sync::{LazyLock, Mutex}};
use tauri::{AppHandle, Emitter, Manager, State};

fn err(s: impl Into<String>) -> AppError { AppError::Invalid(s.into()) }
fn sha(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
const KEEP_LIMIT: u64 = 2 * 1024 * 1024;
const PREVIEW_LIMIT: u64 = 512 * 1024;

// ---------- project folder per chat project ----------

fn folder_key(project_id: &str) -> String { format!("chat.folder.{}", if project_id.is_empty() { "default" } else { project_id }) }

/// The folder this project's chats work in (terminal start folder, Files and Changes). Only granted folders count.
pub fn project_folder(db: &Db, project_id: &str) -> Option<PathBuf> {
    let f = db.setting_get(&folder_key(project_id)).ok().flatten()?;
    let p = actions::check_path(&actions::grants(db), &f, true).ok()?;
    p.is_dir().then_some(p)
}

#[tauri::command]
pub fn workbench_folder_get(db: State<'_, Db>, project_id: String) -> Option<String> {
    project_folder(&db, &project_id).map(|p| p.display().to_string())
}

/// Native folder picker (never a typed path). The folder is added to the allowed folders, like Settings → Allowed folders.
#[tauri::command]
pub async fn workbench_folder_pick(app: AppHandle, project_id: String) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let Some(dir) = app.dialog().file().set_title("Choose the folder for this project's chats").blocking_pick_folder() else { return Ok(None) };
    let path = dir.into_path().map_err(|e| err(e.to_string()))?;
    let db = app.state::<Db>();
    let s = path.display().to_string();
    let mut g = actions::grants(&db);
    if !g.contains(&s) { g.push(s.clone()); db.setting_set(actions::GRANTS_KEY, &g.join("\n"))?; db.audit("actions.grant", &s)?; }
    db.setting_set(&folder_key(&project_id), &s)?;
    Ok(Some(s))
}

#[tauri::command]
pub fn workbench_folder_clear(db: State<'_, Db>, project_id: String) -> AppResult<()> {
    db.setting_set(&folder_key(&project_id), "")
}

// ---------- terminal ----------

struct Term { writer: Box<dyn Write + Send>, master: Box<dyn MasterPty + Send>, child: Box<dyn Child + Send + Sync> }
static TERMS: LazyLock<Mutex<HashMap<String, Term>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
pub const TERM_DATA: &str = "omnex://term";
pub const TERM_EXIT: &str = "omnex://term-exit";

fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_else(std::env::temp_dir)
}

fn shell() -> CommandBuilder {
    if cfg!(windows) {
        let mut c = CommandBuilder::new("powershell.exe");
        c.arg("-NoLogo");
        c
    } else {
        let sh = std::env::var("SHELL").ok().filter(|s| Path::new(s).exists()).unwrap_or_else(|| "/bin/zsh".into());
        let mut c = CommandBuilder::new(sh);
        c.arg("-l");
        c
    }
}

/// Splits a byte buffer at the last complete UTF-8 character; the rest is carried into the next read.
fn take_utf8(buf: &mut Vec<u8>) -> String {
    let cut = match std::str::from_utf8(buf) {
        Ok(_) => buf.len(),
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        Err(_) => buf.len(),
    };
    let rest = buf.split_off(cut);
    let text = String::from_utf8_lossy(buf).into_owned();
    *buf = rest;
    text
}

#[tauri::command]
pub fn term_open(app: AppHandle, cwd: Option<String>, cols: u16, rows: u16) -> AppResult<Value> {
    if TERMS.lock().map_err(|_| err("Terminal store unavailable."))?.len() >= 8 { return Err(err("Close a terminal first (8 at most).")); }
    let dir = cwd.map(PathBuf::from).filter(|p| p.is_dir()).unwrap_or_else(home);
    let size = PtySize { rows: rows.clamp(5, 300), cols: cols.clamp(20, 500), pixel_width: 0, pixel_height: 0 };
    let pair = native_pty_system().openpty(size).map_err(|e| err(format!("Could not start a terminal: {e}")))?;
    let mut cmd = shell();
    cmd.cwd(&dir);
    cmd.env("TERM", "xterm-256color");
    let child = pair.slave.spawn_command(cmd).map_err(|e| err(format!("Could not start the shell: {e}")))?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| err(e.to_string()))?;
    let writer = pair.master.take_writer().map_err(|e| err(e.to_string()))?;
    let id = new_id();
    TERMS.lock().map_err(|_| err("Terminal store unavailable."))?.insert(id.clone(), Term { writer, master: pair.master, child });
    app.state::<Db>().audit("terminal.open", &dir.display().to_string())?;
    let (tid, a) = (id.clone(), app.clone());
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        let mut carry = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    carry.extend_from_slice(&buf[..n]);
                    let text = take_utf8(&mut carry);
                    if !text.is_empty() { let _ = a.emit(TERM_DATA, json!({ "id": tid, "data": text })); }
                }
            }
        }
        retire(TERMS.lock().ok().and_then(|mut t| t.remove(&tid)));
        let _ = a.emit(TERM_EXIT, json!({ "id": tid }));
    });
    // Notice when the shell itself exits (typing "exit"): on Windows the pipe only ends once the console closes.
    let (wid, wa) = (id.clone(), app.clone());
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(800));
        let Ok(mut t) = TERMS.lock() else { break };
        let Some(term) = t.get_mut(&wid) else { break };
        if matches!(term.child.try_wait(), Ok(Some(_))) {
            let gone = t.remove(&wid);
            drop(t);
            retire(gone);
            let _ = wa.emit(TERM_EXIT, json!({ "id": wid }));
            break;
        }
    });
    Ok(json!({ "id": id, "cwd": dir.display().to_string(), "shell": if cfg!(windows) { "PowerShell" } else { "shell" } }))
}

/// Closes a terminal off the calling thread and outside the store lock: on Windows, closing the pseudo
/// console waits until its output is read, and the reader thread is what reads it.
fn retire(term: Option<Term>) {
    if let Some(mut term) = term {
        let _ = term.child.kill();
        std::thread::spawn(move || drop(term));
    }
}

#[tauri::command]
pub fn term_write(id: String, data: String) -> AppResult<()> {
    let mut t = TERMS.lock().map_err(|_| err("Terminal store unavailable."))?;
    let term = t.get_mut(&id).ok_or_else(|| err("This terminal has closed."))?;
    term.writer.write_all(data.as_bytes())?;
    term.writer.flush()?;
    Ok(())
}

#[tauri::command]
pub fn term_resize(id: String, cols: u16, rows: u16) -> AppResult<()> {
    let t = TERMS.lock().map_err(|_| err("Terminal store unavailable."))?;
    if let Some(term) = t.get(&id) {
        term.master.resize(PtySize { rows: rows.clamp(5, 300), cols: cols.clamp(20, 500), pixel_width: 0, pixel_height: 0 }).map_err(|e| err(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn term_close(id: String) -> AppResult<()> {
    let term = TERMS.lock().map_err(|_| err("Terminal store unavailable."))?.remove(&id);
    retire(term);
    Ok(())
}

// ---------- changes journal ----------

fn ensure(c: &rusqlite::Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS file_changes (
            id TEXT PRIMARY KEY, at INTEGER NOT NULL, source TEXT NOT NULL, conversation_id TEXT,
            path TEXT NOT NULL, before BLOB, before_existed INTEGER NOT NULL, kept INTEGER NOT NULL,
            after_sha TEXT, bytes INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS idx_file_changes_conv ON file_changes(conversation_id);
         CREATE INDEX IF NOT EXISTS idx_file_changes_at ON file_changes(at);",
    )
}

/// What a file looked like before Omnex writes it: Some(bytes) if it existed and is small enough to keep.
pub struct Before { existed: bool, bytes: Option<Vec<u8>> }
pub fn snapshot(path: &Path) -> Before {
    match std::fs::metadata(path) {
        Ok(m) if m.is_file() => Before { existed: true, bytes: if m.len() <= KEEP_LIMIT { std::fs::read(path).ok() } else { None } },
        _ => Before { existed: false, bytes: None },
    }
}

/// Records a write Omnex made. Call after the file was written.
pub fn record(db: &Db, source: &str, conversation_id: Option<&str>, path: &Path, before: Before) -> AppResult<()> {
    let after = std::fs::read(path).ok();
    let (after_sha, bytes) = match &after { Some(b) => (Some(sha(b)), b.len() as i64), None => (None, 0) };
    let kept = !before.existed || before.bytes.is_some();
    db.with_conn(|c| {
        ensure(c)?;
        c.execute(
            "INSERT INTO file_changes (id, at, source, conversation_id, path, before, before_existed, kept, after_sha, bytes) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![new_id(), now_ms(), source, conversation_id, path.display().to_string(), before.bytes, before.existed, kept, after_sha, bytes],
        )?;
        c.execute("DELETE FROM file_changes WHERE id IN (SELECT id FROM file_changes ORDER BY at DESC LIMIT -1 OFFSET 2000)", [])?;
        Ok(())
    })
}

/// (id, at, source, conversation, path, before_existed, kept, after_sha, bytes)
type JournalRow = (String, i64, String, Option<String>, String, bool, bool, Option<String>, i64);
/// (path, before, before_existed, kept, after_sha, conversation)
type RevertRow = (String, Option<Vec<u8>>, bool, bool, Option<String>, Option<String>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeRow { id: String, at: i64, source: String, conversation_id: Option<String>, path: String, is_new: bool, bytes: i64, revertable: bool, state: String }

fn under(path: &str, folder: &Path) -> bool {
    let (p, f) = (path.replace('\\', "/").to_lowercase(), folder.display().to_string().replace('\\', "/").to_lowercase());
    p.starts_with(&(f.trim_end_matches('/').to_string() + "/"))
}

#[tauri::command]
pub fn changes_list(db: State<'_, Db>, conversation_id: Option<String>, project_id: Option<String>) -> AppResult<Vec<ChangeRow>> {
    let folder = project_id.as_deref().and_then(|p| project_folder(&db, p));
    let rows: Vec<JournalRow> = db.with_conn(|c| {
        ensure(c)?;
        let mut st = c.prepare("SELECT id, at, source, conversation_id, path, before_existed, kept, after_sha, bytes FROM file_changes ORDER BY at DESC LIMIT 600")?;
        let r = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?)))?.collect::<Result<Vec<_>, _>>()?;
        Ok(r)
    })?;
    let mut latest: HashMap<String, String> = HashMap::new(); // path -> newest change id (only the newest can be undone)
    for r in &rows { latest.entry(r.4.to_lowercase()).or_insert_with(|| r.0.clone()); }
    Ok(rows
        .into_iter()
        .filter(|r| {
            let mine = conversation_id.as_deref().is_some_and(|c| r.3.as_deref() == Some(c));
            let here = folder.as_ref().is_some_and(|f| under(&r.4, f));
            (conversation_id.is_none() && folder.is_none()) || mine || here
        })
        .take(300)
        .map(|(id, at, source, conv, path, existed, kept, after_sha, bytes)| {
            let current = std::fs::read(&path).ok().map(|b| sha(&b));
            let state = match (&current, &after_sha) {
                (None, None) => "same",
                (None, Some(_)) => "missing",
                (Some(a), Some(b)) if a == b => "same",
                _ => "edited",
            };
            let revertable = kept && state == "same" && latest.get(&path.to_lowercase()) == Some(&id) && source != "revert";
            ChangeRow { id, at, source, conversation_id: conv, path, is_new: !existed, bytes, revertable, state: state.into() }
        })
        .collect())
}

fn text_of(bytes: &[u8]) -> Option<String> {
    if bytes.len() as u64 > PREVIEW_LIMIT || bytes.contains(&0) { return None; }
    String::from_utf8(bytes.to_vec()).ok()
}

#[tauri::command]
pub fn changes_diff(db: State<'_, Db>, id: String) -> AppResult<Value> {
    let (path, before, existed): (String, Option<Vec<u8>>, bool) = db.with_conn(|c| {
        ensure(c)?;
        c.query_row("SELECT path, before, before_existed FROM file_changes WHERE id = ?1", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?.ok_or_else(|| AppError::NotFound("change".into()))
    })?;
    let now = std::fs::read(&path).ok();
    Ok(json!({
        "path": path,
        "before": if existed { before.as_deref().and_then(text_of) } else { Some(String::new()) },
        "beforeKept": !existed || before.is_some(),
        "after": now.as_deref().and_then(text_of),
        "exists": now.is_some(),
        "binary": now.as_deref().is_some_and(|b| text_of(b).is_none()),
    }))
}

/// Puts the file back the way it was before Omnex changed it. Refuses if it was edited since.
#[tauri::command]
pub fn changes_revert(db: State<'_, Db>, id: String) -> AppResult<()> {
    let (path, before, existed, kept, after_sha, conv): RevertRow = db.with_conn(|c| {
        ensure(c)?;
        c.query_row("SELECT path, before, before_existed, kept, after_sha, conversation_id FROM file_changes WHERE id = ?1", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).optional()?.ok_or_else(|| AppError::NotFound("change".into()))
    })?;
    if !kept { return Err(err("The original was too large to keep (over 2 MB), so this change can't be undone here.")); }
    let p = PathBuf::from(&path);
    let current = std::fs::read(&p).ok().map(|b| sha(&b));
    if current != after_sha { return Err(err("The file was edited after this change. Undo it by hand so newer work isn't lost.")); }
    let snap = snapshot(&p);
    if existed { std::fs::write(&p, before.unwrap_or_default())?; } else if p.exists() { std::fs::remove_file(&p)?; }
    db.audit("changes.revert", &path)?;
    record(&db, "revert", conv.as_deref(), &p, snap)
}

// ---------- files ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatFile { name: String, path: String, kind: String, bytes: i64 }

#[tauri::command]
pub fn files_for_chat(db: State<'_, Db>, conversation_id: String) -> AppResult<Vec<ChatFile>> {
    db.with_conn(|c| {
        let mut st = c.prepare("SELECT a.name, a.path, a.kind, a.size_bytes FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.conversation_id = ?1 ORDER BY m.created_at DESC")?;
        let r = st.query_map([&conversation_id], |r| Ok(ChatFile { name: r.get(0)?, path: r.get(1)?, kind: r.get(2)?, bytes: r.get(3)? }))?.collect::<Result<Vec<_>, _>>()?;
        Ok(r)
    })
}

/// Paths the Files and Changes panels may open: attachments, files Omnex changed, and granted folders.
fn allowed(db: &Db, path: &str) -> AppResult<PathBuf> {
    let p = PathBuf::from(path);
    if actions::check_path(&actions::grants(db), path, true).is_ok() { return Ok(p); }
    let known = db.with_conn(|c| {
        ensure(c)?;
        let a: i64 = c.query_row("SELECT COUNT(*) FROM attachments WHERE path = ?1", [path], |r| r.get(0))?;
        let b: i64 = c.query_row("SELECT COUNT(*) FROM file_changes WHERE path = ?1", [path], |r| r.get(0))?;
        Ok(a + b > 0)
    })?;
    if known && p.exists() { Ok(p) } else { Err(err("Omnex can only open chat files, files it changed, or files in your allowed folders.")) }
}

#[tauri::command]
pub fn file_open(app: AppHandle, path: String, reveal: bool) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = allowed(&app.state::<Db>(), &path)?;
    if reveal { app.opener().reveal_item_in_dir(&p).map_err(|e| err(e.to_string())) } else { app.opener().open_path(p.display().to_string(), None::<&str>).map_err(|e| err(e.to_string())) }
}

#[tauri::command]
pub fn file_preview(db: State<'_, Db>, path: String) -> AppResult<Value> {
    let p = allowed(&db, &path)?;
    let len = std::fs::metadata(&p)?.len();
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ["png", "jpg", "jpeg", "gif", "webp"].contains(&ext.as_str()) {
        if len > 8 * 1024 * 1024 { return Ok(json!({ "kind": "large", "bytes": len })); }
        let mime = if ext == "jpg" { "jpeg".to_string() } else { ext };
        return Ok(json!({ "kind": "image", "src": format!("data:image/{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(std::fs::read(&p)?)) }));
    }
    if len > PREVIEW_LIMIT { return Ok(json!({ "kind": "large", "bytes": len })); }
    match text_of(&std::fs::read(&p)?) { Some(t) => Ok(json!({ "kind": "text", "text": t })), None => Ok(json!({ "kind": "binary", "bytes": len })) }
}

// ---------- browser ----------
// These commands are async on purpose: child-webview calls made from a synchronous command run on the
// main thread and deadlock on Windows (Tauri documents this for add_child).

const BROWSER: &str = "chatbrowser";
pub const BROWSER_EVENT: &str = "omnex://browser";

fn web_url(url: &str) -> AppResult<tauri::Url> {
    let u = url.trim();
    let lower = u.to_ascii_lowercase();
    if ["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"].iter().any(|p| lower.starts_with(p)) { return Err(err("Only http and https pages open here.")); }
    let u = if u.contains("://") { u.to_string() } else if u.contains('.') && !u.contains(' ') { format!("https://{u}") } else { format!("https://duckduckgo.com/?q={}", urlencode(u)) };
    let parsed = tauri::Url::parse(&u).map_err(|_| err("Enter a web address."))?;
    if !["http", "https"].contains(&parsed.scheme()) { return Err(err("Only http and https pages open here.")); }
    Ok(parsed)
}
fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else if b == b' ' { "+".into() } else { format!("%{b:02X}") }).collect()
}

#[tauri::command]
pub async fn browser_show(app: AppHandle, url: Option<String>, x: f64, y: f64, w: f64, h: f64) -> AppResult<Value> {
    use tauri::{LogicalPosition, LogicalSize, WebviewBuilder, WebviewUrl};
    let (pos, size) = (LogicalPosition::new(x.max(0.0), y.max(0.0)), LogicalSize::new(w.max(50.0), h.max(50.0)));
    if let Some(wv) = app.get_webview(BROWSER) {
        wv.set_position(pos).map_err(|e| err(e.to_string()))?;
        wv.set_size(size).map_err(|e| err(e.to_string()))?;
        wv.show().map_err(|e| err(e.to_string()))?;
        if let Some(u) = url { wv.navigate(web_url(&u)?).map_err(|e| err(e.to_string()))?; }
        return Ok(json!({ "url": wv.url().map(|u| u.to_string()).unwrap_or_default() }));
    }
    let start = web_url(url.as_deref().unwrap_or("https://duckduckgo.com"))?;
    let window = app.get_window("main").ok_or_else(|| err("Main window not found."))?;
    let a = app.clone();
    let builder = WebviewBuilder::new(BROWSER, WebviewUrl::External(start.clone()))
        // 5.12 (CORE-24): private (InPrivate) profile, so pages the AI opens here never see the cookies of
        // the signed-in Slack and ChatGPT panels, and nothing is kept after Omnex closes.
        .incognito(true)
        // 5.9: the browser agent's reports are caught and cancelled here (browser_agent.rs).
        .on_navigation(|u| !crate::browser_agent::intercept(u) && ["http", "https"].contains(&u.scheme()))
        .on_page_load(move |_wv, p| { let _ = a.emit(BROWSER_EVENT, json!({ "url": p.url().to_string() })); });
    window.add_child(builder, pos, size).map_err(|e| err(format!("Could not open the browser: {e}")))?;
    Ok(json!({ "url": start.to_string() }))
}

#[tauri::command]
pub async fn browser_hide(app: AppHandle) -> AppResult<()> {
    if let Some(wv) = app.get_webview(BROWSER) { wv.hide().map_err(|e| err(e.to_string()))?; }
    Ok(())
}

#[tauri::command]
pub async fn browser_nav(app: AppHandle, action: String, url: Option<String>) -> AppResult<Value> {
    let wv = app.get_webview(BROWSER).ok_or_else(|| err("Open the browser first."))?;
    match action.as_str() {
        "go" => wv.navigate(web_url(url.as_deref().unwrap_or(""))?).map_err(|e| err(e.to_string()))?,
        "back" => wv.eval("history.back()").map_err(|e| err(e.to_string()))?,
        "forward" => wv.eval("history.forward()").map_err(|e| err(e.to_string()))?,
        "reload" => wv.reload().map_err(|e| err(e.to_string()))?,
        "external" => {
            use tauri_plugin_opener::OpenerExt;
            let u = wv.url().map_err(|e| err(e.to_string()))?;
            if ["http", "https"].contains(&u.scheme()) { app.opener().open_url(u.to_string(), None::<&str>).map_err(|e| err(e.to_string()))?; }
        }
        _ => return Err(err("Unknown browser action.")),
    }
    Ok(json!({ "url": wv.url().map(|u| u.to_string()).unwrap_or_default() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_is_split_at_character_boundaries() {
        let mut b = "héllo".as_bytes().to_vec();
        b.truncate(2); // 'h' + first byte of 'é'
        assert_eq!(take_utf8(&mut b), "h");
        assert_eq!(b.len(), 1);
        b.extend_from_slice(&"héllo".as_bytes()[2..]);
        assert_eq!(take_utf8(&mut b), "éllo");
        assert!(b.is_empty());
    }

    #[test]
    fn terminal_runs_a_real_shell_on_a_pty() {
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 100, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = shell();
        cmd.cwd(std::env::temp_dir());
        let mut child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().unwrap();
        let mut writer = pair.master.take_writer().unwrap();
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut carry = Vec::new();
            while let Ok(n) = reader.read(&mut buf) { if n == 0 { break; } carry.extend_from_slice(&buf[..n]); let _ = tx.send(take_utf8(&mut carry)); }
        });
        writer.write_all(b"echo omnex-pty-$((6*7))\r").unwrap();
        if cfg!(windows) { writer.write_all(b"echo ('omnex-pty-' + (6*7))\r").unwrap(); }
        writer.flush().unwrap();
        let mut seen = String::new();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while std::time::Instant::now() < deadline && !seen.contains("omnex-pty-42") {
            if let Ok(t) = rx.recv_timeout(std::time::Duration::from_millis(500)) {
                // Windows' console host asks for the cursor position first; xterm.js answers this in the app.
                if t.contains("[6n") { writer.write_all(b"[1;1R").unwrap(); writer.flush().unwrap(); }
                seen.push_str(&t);
            }
        }
        let _ = child.kill();
        let master = pair.master;
        std::thread::spawn(move || { drop(writer); drop(master); });
        assert!(seen.contains("omnex-pty-42"), "shell output: {}", seen.chars().rev().take(400).collect::<String>().chars().rev().collect::<String>());
    }

    #[test]
    fn browser_accepts_only_web_addresses() {
        assert_eq!(web_url("example.com").unwrap().as_str(), "https://example.com/");
        assert!(web_url("https://omnex.dev/x").is_ok());
        assert!(web_url("file:///C:/Windows/win.ini").is_err());
        assert!(web_url("javascript:alert(1)").is_err());
        assert!(web_url("how do tauri webviews work").unwrap().as_str().starts_with("https://duckduckgo.com/?q=how+do"));
    }

    #[test]
    fn folder_containment_is_case_and_separator_insensitive() {
        let f = Path::new("C:\\Code\\site");
        assert!(under("c:/code/site/src/a.ts", f));
        assert!(!under("C:\\Code\\site2\\a.ts", f));
    }

    #[test]
    fn journal_records_and_reverts_a_write() {
        let db = Db::open_in_memory().unwrap();
        let dir = std::env::temp_dir().join(format!("omnex-wb-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.txt");
        std::fs::write(&f, "one").unwrap();
        let before = snapshot(&f);
        std::fs::write(&f, "two").unwrap();
        record(&db, "studio", Some("c1"), &f, before).unwrap();
        // a brand-new file
        let g = dir.join("new.txt");
        let before = snapshot(&g);
        std::fs::write(&g, "fresh").unwrap();
        record(&db, "ai-action", Some("c1"), &g, before).unwrap();
        let rows = db.with_conn(|c| { ensure(c)?; let mut st = c.prepare("SELECT id, path FROM file_changes")?; let r = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<Result<Vec<_>, _>>()?; Ok(r) }).unwrap();
        assert_eq!(rows.len(), 2);
        let id_a = rows.iter().find(|r| r.1.ends_with("a.txt")).unwrap().0.clone();
        let id_g = rows.iter().find(|r| r.1.ends_with("new.txt")).unwrap().0.clone();
        // edited since -> refused
        std::fs::write(&f, "three").unwrap();
        assert!(revert_inner(&db, &id_a).is_err());
        std::fs::write(&f, "two").unwrap();
        revert_inner(&db, &id_a).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "one");
        revert_inner(&db, &id_g).unwrap();
        assert!(!g.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    fn revert_inner(db: &Db, id: &str) -> AppResult<()> {
        // same logic as the command, without tauri::State
        let (path, before, existed, kept, after_sha, conv): RevertRow = db.with_conn(|c| {
            ensure(c)?;
            Ok(c.query_row("SELECT path, before, before_existed, kept, after_sha, conversation_id FROM file_changes WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?)
        })?;
        if !kept { return Err(err("not kept")); }
        let p = PathBuf::from(&path);
        if std::fs::read(&p).ok().map(|b| sha(&b)) != after_sha { return Err(err("edited")); }
        let snap = snapshot(&p);
        if existed { std::fs::write(&p, before.unwrap_or_default())?; } else if p.exists() { std::fs::remove_file(&p)?; }
        record(db, "revert", conv.as_deref(), &p, snap)
    }
}
