//! Computer actions (4.5, N15): the AI can *propose* actions; nothing runs
//! until the user approves each one (user decision: approve every action).
//!
//! Protocol (model-agnostic, works with every provider and the CLI bridge):
//! the model writes a fenced block
//!     ```omnex-action
//!     {"type":"open_url","url":"https://example.com"}
//!     ```
//! Omnex parses it deterministically, shows an Approve/Deny card, runs only
//! allow-listed action types, and logs every decision and result.
//!
//! Limits: files only inside folders the user granted; apps only via Start
//! Menu shortcuts; settings only via a fixed list of ms-settings pages;
//! commands run in PowerShell with a timeout and capped output.

use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

pub const CHANGED: &str = "omnex://actions-changed";
pub(crate) const GRANTS_KEY: &str = "actions.grants";
const MAX_ACTIONS_PER_MESSAGE: usize = 5;
const MAX_READ: u64 = 200 * 1024;
const MAX_WRITE: usize = 1024 * 1024;
const MAX_OUTPUT: usize = 20_000;

pub const SETTINGS_PAGES: &[&str] = &[
    "display", "sound", "network", "bluetooth", "windowsupdate", "appsfeatures", "privacy", "notifications", "powersleep", "storagesense", "defaultapps",
];
pub const KINDS: &[&str] = &["open_url", "open_app", "open_settings", "list_dir", "read_file", "write_file", "run_command"];

/// Instructions added to the system prompt when actions are on for a chat.
pub fn instructions(grants: &[String]) -> String {
    format!(
        "You can ask Omnex to perform actions on the user's Windows PC. The user approves or denies each one.\n\
         To propose an action, write a fenced block exactly like this (one JSON object per block, at most {MAX_ACTIONS_PER_MESSAGE} per reply):\n\
         ```omnex-action\n{{\"type\":\"open_url\",\"url\":\"https://example.com\"}}\n```\n\
         Types: open_url{{url}}, open_app{{name}} (Start Menu name, e.g. \"Notepad\"), open_settings{{page}} (one of: {}), \
         list_dir{{path}}, read_file{{path}}, write_file{{path,content}}, run_command{{command}} (PowerShell). \
         File paths must be inside these granted folders: {}. \
         After proposing, stop and wait: the result arrives in the user's next message. Explain briefly why each action is needed.",
        SETTINGS_PAGES.join(", "),
        if grants.is_empty() { "(none granted; file actions will be refused)".to_string() } else { grants.join("; ") }
    )
}

/// Extracts proposed actions from an assistant reply.
pub fn parse_actions(text: &str) -> Vec<(String, Value)> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("```omnex-action") {
        let after = &rest[start + "```omnex-action".len()..];
        let Some(end) = after.find("```") else { break };
        let body = after[..end].trim();
        if let Ok(v) = serde_json::from_str::<Value>(body)
            && let Some(kind) = v.get("type").and_then(Value::as_str)
            && KINDS.contains(&kind)
        {
            out.push((kind.to_string(), v.clone()));
        }
        rest = &after[end + 3..];
        if out.len() >= MAX_ACTIONS_PER_MESSAGE {
            break;
        }
    }
    out
}

pub fn grants(db: &Db) -> Vec<String> {
    db.setting_get(GRANTS_KEY).ok().flatten().unwrap_or_default().lines().filter(|l| !l.trim().is_empty()).map(str::to_string).collect()
}

/// Resolves `path` and confirms it is inside a granted folder.
pub fn check_path(grants: &[String], path: &str, must_exist: bool) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    if !p.is_absolute() {
        return Err("Use a full path.".into());
    }
    // Canonicalize the existing part (the file itself may not exist yet for writes).
    let (base, tail) = if must_exist || p.exists() {
        (p.clone(), None)
    } else {
        (p.parent().map(Path::to_path_buf).ok_or("Invalid path.")?, p.file_name().map(|f| f.to_os_string()))
    };
    let canon = dunce_canonical(&base).ok_or("That path does not exist.")?;
    let full = match tail {
        Some(t) => canon.join(t),
        None => canon,
    };
    for g in grants {
        if let Some(gc) = dunce_canonical(Path::new(g))
            && full.starts_with(&gc)
        {
            return Ok(full);
        }
    }
    Err("That path is outside the folders you granted to Omnex.".into())
}

/// Canonical path without the \\?\ prefix Windows adds.
fn dunce_canonical(p: &Path) -> Option<PathBuf> {
    let c = std::fs::canonicalize(p).ok()?;
    let s = c.display().to_string();
    Some(PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s)))
}

fn start_menu_dirs() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if cfg!(target_os = "macos") {
        v.push(PathBuf::from("/Applications"));
        v.push(PathBuf::from("/System/Applications"));
        if let Some(h) = std::env::var_os("HOME") {
            v.push(Path::new(&h).join("Applications"));
        }
        return v;
    }
    if let Some(pd) = std::env::var_os("ProgramData") {
        v.push(Path::new(&pd).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Some(ad) = std::env::var_os("APPDATA") {
        v.push(Path::new(&ad).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    v
}

/// Every Start Menu shortcut (macOS: app bundle) with its name, for voice control's "open <app>".
pub(crate) fn start_menu_apps() -> Vec<(String, PathBuf)> {
    let mut all = Vec::new();
    for d in start_menu_dirs() {
        walk(&d, 3, &mut all);
    }
    all.into_iter().filter_map(|p| Some((p.file_stem()?.to_str()?.to_string(), p))).collect()
}

fn walk(d: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(d) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let ext = p.extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase());
        if ext.as_deref() == Some("app") {
            out.push(p); // macOS app bundle (a folder)
        } else if p.is_dir() && depth > 0 {
            walk(&p, depth - 1, out);
        } else if ext.as_deref() == Some("lnk") {
            out.push(p);
        }
    }
}

/// Finds a Start Menu shortcut whose name matches (exact first, then contains).
pub fn find_app(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    let want = name.trim().to_lowercase();
    if want.is_empty() {
        return None;
    }
    let mut all = Vec::new();
    for d in dirs {
        walk(d, 3, &mut all);
    }
    let stem = |p: &PathBuf| p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    all.iter().find(|p| stem(p) == want).or_else(|| all.iter().find(|p| stem(p).contains(&want))).cloned()
}

fn cap(s: String) -> String {
    if s.len() > MAX_OUTPUT {
        let mut t: String = s.chars().take(MAX_OUTPUT).collect();
        t.push_str("\n[output truncated by Omnex]");
        t
    } else {
        s
    }
}

/// Runs an approved action and returns its result text.
pub async fn execute(app: &AppHandle, kind: &str, p: &Value) -> Result<String, String> {
    let db = app.state::<Db>();
    let g = grants(&db);
    let s = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    match kind {
        "open_url" => {
            let url = s("url");
            let parsed = reqwest::Url::parse(&url).map_err(|_| "Not a valid URL.")?;
            if parsed.scheme() != "https" && parsed.scheme() != "http" {
                return Err("Only http and https links can be opened.".into());
            }
            app.opener().open_url(url.clone(), None::<&str>).map_err(|e| e.to_string())?;
            Ok(format!("Opened {url} in the default browser."))
        }
        "open_app" => {
            let name = s("name");
            let lnk = find_app(&name, &start_menu_dirs()).ok_or_else(|| format!("No Start Menu app matches \"{name}\"."))?;
            app.opener().open_path(lnk.display().to_string(), None::<&str>).map_err(|e| e.to_string())?;
            Ok(format!("Opened {}.", lnk.file_stem().and_then(|x| x.to_str()).unwrap_or(&name)))
        }
        "open_settings" => {
            let page = s("page");
            if !cfg!(windows) {
                return Err("Opening Settings pages is only supported on Windows.".into());
            }
            if !SETTINGS_PAGES.contains(&page.as_str()) {
                return Err(format!("Settings page must be one of: {}.", SETTINGS_PAGES.join(", ")));
            }
            app.opener().open_url(format!("ms-settings:{page}"), None::<&str>).map_err(|e| e.to_string())?;
            Ok(format!("Opened Windows Settings → {page}. Omnex does not change settings itself; the user does."))
        }
        "list_dir" => {
            let dir = check_path(&g, &s("path"), true)?;
            let mut names: Vec<String> = std::fs::read_dir(&dir)
                .map_err(|e| e.to_string())?
                .flatten()
                .take(500)
                .map(|e| {
                    let n = e.file_name().to_string_lossy().into_owned();
                    if e.path().is_dir() { format!("{n}/") } else { n }
                })
                .collect();
            names.sort();
            Ok(cap(format!("{}:\n{}", dir.display(), names.join("\n"))))
        }
        "read_file" => {
            let f = check_path(&g, &s("path"), true)?;
            let len = std::fs::metadata(&f).map_err(|e| e.to_string())?.len();
            if len > MAX_READ {
                return Err(format!("File is larger than {} KB.", MAX_READ / 1024));
            }
            let text = String::from_utf8_lossy(&std::fs::read(&f).map_err(|e| e.to_string())?).into_owned();
            Ok(cap(format!("Contents of {}:\n{}", f.display(), text)))
        }
        "write_file" => {
            let f = check_path(&g, &s("path"), false)?;
            let content = s("content");
            if content.len() > MAX_WRITE {
                return Err("Content is larger than 1 MB.".into());
            }
            let existed = f.exists();
            std::fs::write(&f, content.as_bytes()).map_err(|e| e.to_string())?;
            Ok(format!("{} {} ({} bytes).", if existed { "Overwrote" } else { "Created" }, f.display(), content.len()))
        }
        "run_command" => {
            let cmd = s("command");
            if cmd.trim().is_empty() {
                return Err("Empty command.".into());
            }
            let cwd = g.first().map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
            let mut c = if cfg!(windows) {
                let mut c = tokio::process::Command::new("powershell.exe");
                c.args(["-NoProfile", "-NonInteractive", "-Command", &cmd]);
                c
            } else {
                let mut c = tokio::process::Command::new("/bin/zsh");
                c.args(["-c", &cmd]);
                c
            };
            c.current_dir(&cwd).kill_on_drop(true);
            #[cfg(windows)]
            {
                c.creation_flags(0x0800_0000);
            }
            let out = tokio::time::timeout(Duration::from_secs(60), c.output()).await.map_err(|_| "Command timed out after 60 seconds.".to_string())?.map_err(|e| e.to_string())?;
            let text = format!(
                "Exit code {}\n{}{}",
                out.status.code().unwrap_or(-1),
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            Ok(cap(text))
        }
        _ => Err("Unknown action.".into()),
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: String,
    pub conversation_id: Option<String>,
    pub message_id: Option<String>,
    pub kind: String,
    pub params: Value,
    pub state: String,
    pub result: Option<String>,
    pub created_at: i64,
}

impl Db {
    pub fn actions_record(&self, conversation_id: &str, message_id: &str, found: &[(String, Value)]) -> AppResult<usize> {
        self.with_conn(|c| {
            let tx = c.transaction()?;
            for (kind, p) in found {
                tx.execute(
                    "INSERT INTO computer_actions (id, conversation_id, message_id, kind, params, state, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)",
                    params![new_id(), conversation_id, message_id, kind, p.to_string(), now_ms()],
                )?;
            }
            tx.commit()?;
            Ok(found.len())
        })
    }

    pub fn actions_for(&self, conversation_id: &str) -> AppResult<Vec<Action>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, conversation_id, message_id, kind, params, state, result, created_at FROM computer_actions WHERE conversation_id = ?1 ORDER BY created_at",
            )?;
            let rows = st
                .query_map([conversation_id], |r| {
                    let p: String = r.get(4)?;
                    Ok(Action {
                        id: r.get(0)?,
                        conversation_id: r.get(1)?,
                        message_id: r.get(2)?,
                        kind: r.get(3)?,
                        params: serde_json::from_str(&p).unwrap_or(Value::Null),
                        state: r.get(5)?,
                        result: r.get(6)?,
                        created_at: r.get(7)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn conversation_actions_enabled(&self, conversation_id: &str) -> AppResult<bool> {
        if conversation_id.is_empty() {
            return Ok(false);
        }
        self.with_conn(|c| {
            use rusqlite::OptionalExtension;
            Ok(c.query_row("SELECT actions_enabled FROM conversations WHERE id = ?1", [conversation_id], |r| r.get::<_, i64>(0)).optional()?.unwrap_or(0) != 0)
        })
    }
}

/// Called after an assistant reply is stored: records proposed actions.
pub fn after_reply(app: &AppHandle, conversation_id: &str, message_id: &str, text: &str) {
    let db = app.state::<Db>();
    if !db.conversation_actions_enabled(conversation_id).unwrap_or(false) {
        return;
    }
    let found = parse_actions(text);
    if found.is_empty() {
        return;
    }
    if db.actions_record(conversation_id, message_id, &found).is_ok() {
        let _ = db.audit("action.proposed", &format!("{conversation_id}: {} action(s)", found.len()));
        let _ = app.emit(CHANGED, serde_json::json!({ "conversationId": conversation_id }));
        crate::desktop::notify(app, "Action needs your approval", &format!("{} proposed action(s) in a chat.", found.len()));
    }
}

#[tauri::command]
pub fn actions_list(db: State<'_, Db>, conversation_id: String) -> AppResult<Vec<Action>> {
    db.actions_for(&conversation_id)
}

#[tauri::command]
pub fn actions_set_enabled(db: State<'_, Db>, conversation_id: String, enabled: bool) -> AppResult<()> {
    db.with_conn(|c| {
        c.execute("UPDATE conversations SET actions_enabled = ?2 WHERE id = ?1", params![conversation_id, enabled as i64])?;
        Ok(())
    })?;
    db.audit("actions.enabled", &format!("{conversation_id} {}", if enabled { "on" } else { "off" }))
}

/// Moves a pending action to `to`; false when another call decided it first.
fn claim_pending(db: &Db, id: &str, to: &str) -> AppResult<bool> {
    db.with_conn(|c| {
        Ok(c.execute("UPDATE computer_actions SET state = ?2, decided_at = ?3 WHERE id = ?1 AND state = 'pending'", params![id, to, now_ms()])? == 1)
    })
}

/// Approve (runs it) or deny a pending action. Returns the result text.
#[tauri::command]
pub async fn action_decide(app: AppHandle, id: String, approve: bool) -> AppResult<Action> {
    let db = app.state::<Db>();
    let (kind, params_json, conv, state): (String, String, String, String) = db.with_conn(|c| {
        Ok(c.query_row("SELECT kind, params, conversation_id, state FROM computer_actions WHERE id = ?1", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?)
    })?;
    // 5.12 (USE-25): the decision is claimed atomically, so a double click or a second
    // window can't run the same command twice.
    if state != "pending" || !claim_pending(&db, &id, if approve { "approved" } else { "denied" })? {
        return Err(AppError::Invalid("This action was already decided.".into()));
    }
    let set = |state: &str, result: Option<&str>| {
        db.with_conn(|c| {
            c.execute("UPDATE computer_actions SET state = ?2, result = ?3, decided_at = ?4 WHERE id = ?1", params![id, state, result, now_ms()])?;
            Ok(())
        })
    };
    if !approve {
        set("denied", Some("Denied by the user."))?;
        db.audit("action.denied", &format!("{kind} {}", crate::security::redact(&params_json)))?;
    } else {
        let p: Value = serde_json::from_str(&params_json).unwrap_or(Value::Null);
        // 5.7 Changes panel: keep what a file looked like before the AI writes it, so it can be undone.
        let target = (kind == "write_file").then(|| check_path(&grants(&db), p.get("path").and_then(Value::as_str).unwrap_or(""), false).ok()).flatten();
        let before = target.as_deref().map(crate::workbench::snapshot);
        match execute(&app, &kind, &p).await {
            Ok(r) => {
                if let (Some(t), Some(b)) = (target.as_deref(), before) { let _ = crate::workbench::record(&db, "ai-action", Some(&conv), t, b); }
                set("done", Some(&r))?;
                db.audit("action.done", &format!("{kind} {}", crate::security::redact(&params_json)))?;
            }
            Err(e) => {
                set("failed", Some(&e))?;
                db.audit("action.failed", &format!("{kind}: {e}"))?;
            }
        }
    }
    let _ = app.emit(CHANGED, serde_json::json!({ "conversationId": conv }));
    db.actions_for(&conv)?.into_iter().find(|a| a.id == id).ok_or_else(|| AppError::NotFound("action".into()))
}

#[tauri::command]
pub fn action_grants(db: State<'_, Db>) -> Vec<String> {
    grants(&db)
}

/// Adds a granted folder via a native folder picker (never a typed path).
#[tauri::command]
pub async fn action_grant_add(app: AppHandle) -> AppResult<Vec<String>> {
    let Some(dir) = app.dialog().file().set_title("Grant Omnex access to a folder").blocking_pick_folder() else {
        return Ok(grants(&app.state::<Db>()));
    };
    let path = dir.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let db = app.state::<Db>();
    let mut g = grants(&db);
    let s = path.display().to_string();
    if !g.contains(&s) {
        g.push(s.clone());
    }
    db.setting_set(GRANTS_KEY, &g.join("\n"))?;
    db.audit("actions.grant", &s)?;
    Ok(g)
}

#[tauri::command]
pub fn action_grant_remove(db: State<'_, Db>, path: String) -> AppResult<Vec<String>> {
    let g: Vec<String> = grants(&db).into_iter().filter(|x| x != &path).collect();
    db.setting_set(GRANTS_KEY, &g.join("\n"))?;
    db.audit("actions.ungrant", &path)?;
    Ok(g)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_decision_is_claimed_only_once() {
        let db = Db::open_in_memory().unwrap();
        let conv = db.conversation_create_in("default", "mock", "mock-claude-style").unwrap();
        db.with_conn(|c| {
            c.execute(
                "INSERT INTO computer_actions (id, conversation_id, message_id, kind, params, state, created_at) VALUES ('a1', ?1, NULL, 'open_url', '{}', 'pending', 1)",
                [&conv.id],
            )?;
            Ok(())
        })
        .unwrap();
        assert!(claim_pending(&db, "a1", "approved").unwrap());
        assert!(!claim_pending(&db, "a1", "approved").unwrap(), "a second approve must not run it again");
        assert!(!claim_pending(&db, "a1", "denied").unwrap());
    }

    #[test]
    fn parses_action_blocks() {
        let text = "Sure.\n```omnex-action\n{\"type\":\"open_url\",\"url\":\"https://example.com\"}\n```\nand\n```omnex-action\n{\"type\":\"format_disk\"}\n```\n```omnex-action\nnot json\n```\n```omnex-action\n{\"type\":\"read_file\",\"path\":\"C:/x.txt\"}\n```";
        let a = parse_actions(text);
        assert_eq!(a.len(), 2); // unknown type and bad JSON ignored
        assert_eq!(a[0].0, "open_url");
        assert_eq!(a[1].0, "read_file");
        assert!(instructions(&[]).contains("none granted"));
    }

    #[test]
    fn paths_must_be_inside_grants() {
        let root = std::env::temp_dir().join(format!("omnex-grant-{}", new_id()));
        let inside = root.join("ok");
        std::fs::create_dir_all(&inside).unwrap();
        std::fs::write(inside.join("a.txt"), "hi").unwrap();
        let g = vec![inside.display().to_string()];
        assert!(check_path(&g, &inside.join("a.txt").display().to_string(), true).is_ok());
        assert!(check_path(&g, &inside.join("new.txt").display().to_string(), false).is_ok());
        // Escapes via .. or another folder are refused.
        assert!(check_path(&g, &inside.join("..").join("x.txt").display().to_string(), false).is_err());
        assert!(check_path(&g, &root.display().to_string(), true).is_err());
        assert!(check_path(&g, "relative.txt", false).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn finds_start_menu_apps() {
        let d = std::env::temp_dir().join(format!("omnex-sm-{}", new_id()));
        std::fs::create_dir_all(d.join("Accessories")).unwrap();
        std::fs::write(d.join("Accessories").join("Notepad.lnk"), "").unwrap();
        std::fs::write(d.join("Notepad++.lnk"), "").unwrap();
        let dirs = vec![d.clone()];
        assert_eq!(find_app("notepad", &dirs).unwrap().file_stem().unwrap(), "Notepad");
        assert!(find_app("photoshop", &dirs).is_none());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn db_records_actions() {
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        assert!(!db.conversation_actions_enabled(&c.id).unwrap());
        let n = db.actions_record(&c.id, "m1", &parse_actions("```omnex-action\n{\"type\":\"open_settings\",\"page\":\"display\"}\n```")).unwrap();
        assert_eq!(n, 1);
        assert_eq!(db.actions_for(&c.id).unwrap()[0].state, "pending");
    }
}
