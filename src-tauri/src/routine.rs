//! 5.9 step 8: things that run on their own.
//! - Scheduled prompts: a prompt sent to an AI at a time (daily, weekdays or one day a week); the answer
//!   lands in a chat and a notice says so.
//! - Scheduled exports: every chat saved as Markdown into a folder you pick, daily or weekly.
//! - Time tracking: active minutes in Omnex per page and project (the app reports a minute when you
//!   were active in it), shown on the dashboard and in the weekly report.
//! - Weekly report (N95): every Monday a one-page summary of last week.
//! - Prompt library as CLI snippets (N94): your templates as Claude Code commands and Codex prompts.
//! - Wallboard (N96): a read-only full-screen dashboard window for a second screen.
//!
//! Settings: `routine.prompts` and `routine.exports` (JSON lists), `routine.reportSeen`.

use chrono::{Datelike, Local, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

// ---------- schedules ----------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct When {
    /// "daily", "weekdays" or "weekly".
    pub every: String,
    /// "HH:MM" local time.
    pub at: String,
    /// 0 = Monday … 6 = Sunday (weekly only).
    #[serde(default)]
    pub weekday: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledPrompt {
    pub id: String,
    pub name: String,
    pub prompt: String,
    /// "provider::model"
    pub model_key: String,
    pub when: When,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub last_run: i64,
    #[serde(default)]
    pub conversation_id: Option<String>,
    /// 5.12 (USE-02): the computer that runs it (settings sync, so every computer sees the list).
    #[serde(default)]
    pub device: String,
    #[serde(default)]
    pub device_name: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledExport {
    pub id: String,
    pub folder: String,
    pub when: When,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub last_run: i64,
    #[serde(default)]
    pub device: String,
    #[serde(default)]
    pub device_name: String,
}

/// 5.12: what the save commands and the tick share, so neither works from a stale copy.
trait Sched: Clone {
    fn id(&self) -> &str;
    fn device_mut(&mut self) -> (&mut String, &mut String);
    /// Copies the fields only the tick changes (last run, chat) from the stored copy.
    fn keep_runtime(&mut self, stored: &Self);
}
impl Sched for ScheduledPrompt {
    fn id(&self) -> &str { &self.id }
    fn device_mut(&mut self) -> (&mut String, &mut String) { (&mut self.device, &mut self.device_name) }
    fn keep_runtime(&mut self, s: &Self) {
        self.last_run = s.last_run;
        self.conversation_id = s.conversation_id.clone();
        self.device = s.device.clone();
        self.device_name = s.device_name.clone();
    }
}
impl Sched for ScheduledExport {
    fn id(&self) -> &str { &self.id }
    fn device_mut(&mut self) -> (&mut String, &mut String) { (&mut self.device, &mut self.device_name) }
    fn keep_runtime(&mut self, s: &Self) {
        self.last_run = s.last_run;
        self.device = s.device.clone();
        self.device_name = s.device_name.clone();
    }
}

/// Serializes read-modify-write of the schedule lists (the tick and the page).
static EDIT: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Merges one change into the stored list (pure, for tests). `upsert` replaces the item
/// with the same id but keeps its last run, chat and computer; a new item runs on `me`.
fn merge<T: Sched>(mut stored: Vec<T>, upsert: Option<T>, remove: Option<&str>, move_here: Option<&str>, me: (&str, &str)) -> Vec<T> {
    if let Some(mut u) = upsert {
        match stored.iter_mut().find(|s| s.id() == u.id()) {
            Some(s) => {
                u.keep_runtime(s);
                *s = u;
            }
            None => {
                let (d, n) = u.device_mut();
                *d = me.0.to_string();
                *n = me.1.to_string();
                stored.push(u);
            }
        }
    }
    if let Some(id) = remove {
        stored.retain(|s| s.id() != id);
    }
    if let Some(id) = move_here
        && let Some(s) = stored.iter_mut().find(|s| s.id() == id)
    {
        let (d, n) = s.device_mut();
        *d = me.0.to_string();
        *n = me.1.to_string();
    }
    stored
}

/// True when this computer runs the item. An item saved before 5.12 has no computer:
/// the first computer whose tick sees it claims it.
fn runs_here(device: &str, me: &str) -> bool {
    device.is_empty() || device == me
}

fn hhmm(s: &str) -> Option<(u32, u32)> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some((h, m))
}

/// The most recent time this schedule was due at or before `now` (ms), or None (pure, for tests).
pub fn last_due(w: &When, now: chrono::DateTime<Local>) -> Option<i64> {
    let (h, m) = hhmm(&w.at)?;
    for back in 0..8 {
        let day = now.date_naive() - chrono::Duration::days(back);
        let wd = day.weekday().num_days_from_monday();
        let ok = match w.every.as_str() {
            "daily" => true,
            "weekdays" => wd < 5,
            "weekly" => wd == w.weekday,
            _ => return None,
        };
        if !ok {
            continue;
        }
        let t = day.and_hms_opt(h, m, 0)?.and_local_timezone(Local).single()?;
        if t <= now {
            return Some(t.timestamp_millis());
        }
    }
    None
}

/// True when a schedule is due: it became due since the last run, within the last 6 hours
/// (a PC that was off for days runs it once, not for every missed day).
pub fn due(w: &When, last_run: i64, now: chrono::DateTime<Local>) -> bool {
    last_due(w, now).is_some_and(|t| t > last_run && now.timestamp_millis() - t < 6 * 3_600_000)
}

fn load<T: for<'de> Deserialize<'de>>(db: &Db, key: &str) -> Vec<T> {
    db.setting_get(key).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn store<T: Serialize>(db: &Db, key: &str, v: &[T]) -> AppResult<()> {
    db.setting_set(key, &serde_json::to_string(v).map_err(|e| err(e.to_string()))?)
}

fn check_when(w: &When) -> AppResult<()> {
    if hhmm(&w.at).is_none() || !["daily", "weekdays", "weekly"].contains(&w.every.as_str()) || w.weekday > 6 {
        return Err(err("Pick when it runs (daily, weekdays or a day of the week, and a time)."));
    }
    Ok(())
}

#[tauri::command]
pub fn scheduled_prompts(db: State<'_, Db>) -> Vec<ScheduledPrompt> {
    load(&db, "routine.prompts")
}

fn me(db: &Db) -> (String, String) {
    (db.device_id(), crate::mobile::device_name())
}

/// 5.12 (USE-18): saves one change by id (`upsert`, `remove`, `moveHere`) on top of the stored
/// list, so a stale page copy never rolls back the last run. A whole `list` (older callers) is
/// merged item by item the same way.
#[tauri::command]
pub fn scheduled_prompts_save(
    db: State<'_, Db>,
    list: Option<Vec<ScheduledPrompt>>,
    upsert: Option<ScheduledPrompt>,
    remove: Option<String>,
    move_here: Option<String>,
) -> AppResult<Vec<ScheduledPrompt>> {
    let _g = EDIT.lock().unwrap_or_else(|e| e.into_inner());
    let (id, name) = me(&db);
    let mut out: Vec<ScheduledPrompt> = load(&db, "routine.prompts");
    if let Some(list) = list {
        out.retain(|s| list.iter().any(|l| l.id == s.id));
        for l in list { out = merge(out, Some(l), None, None, (&id, &name)); }
    }
    let out = merge(out, upsert, remove.as_deref(), move_here.as_deref(), (&id, &name));
    if out.len() > 50 {
        return Err(err("At most 50 scheduled prompts."));
    }
    for p in &out {
        check_when(&p.when)?;
        if p.prompt.trim().is_empty() || p.prompt.len() > 20_000 || !p.model_key.contains("::") {
            return Err(err("Each scheduled prompt needs a prompt and an AI."));
        }
    }
    store(&db, "routine.prompts", &out)?;
    Ok(out)
}

#[tauri::command]
pub fn scheduled_exports(db: State<'_, Db>) -> Vec<ScheduledExport> {
    load(&db, "routine.exports")
}

#[tauri::command]
pub fn scheduled_exports_save(
    db: State<'_, Db>,
    list: Option<Vec<ScheduledExport>>,
    upsert: Option<ScheduledExport>,
    remove: Option<String>,
    move_here: Option<String>,
) -> AppResult<Vec<ScheduledExport>> {
    let _g = EDIT.lock().unwrap_or_else(|e| e.into_inner());
    let (id, name) = me(&db);
    let mut out: Vec<ScheduledExport> = load(&db, "routine.exports");
    if let Some(list) = list {
        out.retain(|s| list.iter().any(|l| l.id == s.id));
        for l in list { out = merge(out, Some(l), None, None, (&id, &name)); }
    }
    let out = merge(out, upsert, remove.as_deref(), move_here.as_deref(), (&id, &name));
    if out.len() > 10 {
        return Err(err("At most 10 scheduled exports."));
    }
    for e in &out {
        check_when(&e.when)?;
        // The folder only has to exist on the computer that runs the export.
        if runs_here(&e.device, &id) && !std::path::Path::new(&e.folder).is_dir() {
            return Err(err(format!("{} isn't a folder on this computer.", e.folder)));
        }
    }
    store(&db, "routine.exports", &out)?;
    Ok(out)
}

/// Runs one scheduled prompt now (also used by "Run now").
pub fn run_prompt(app: &AppHandle, p: &ScheduledPrompt) -> AppResult<String> {
    let (provider, model) = p.model_key.split_once("::").ok_or_else(|| err("No AI set."))?;
    let conv = crate::mobile::ensure_conversation(app, p.conversation_id.as_deref(), None, provider, model)?;
    let db = app.state::<Db>();
    if p.conversation_id.is_none() {
        let _ = db.conversation_rename(&conv, &format!("⏰ {}", p.name.chars().take(80).collect::<String>()));
    }
    let name = p.name.clone();
    let a = app.clone();
    let conv2 = conv.clone();
    let sid = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let sid2 = sid.clone();
    let sink: crate::gateway::Sink = std::sync::Arc::new(move |e| {
        if let crate::gateway::ChatEvent::Finished { status, .. } = e {
            // 5.12 (USE-06): no longer an Omnex-started stream that Emergency stop must cancel.
            crate::automation::bg_stream_done(&a, &sid2.lock().unwrap_or_else(|e| e.into_inner()));
            crate::notify::push("scheduled", "Scheduled prompt answered", &format!("\"{name}\" finished ({status}). Open AI Chat to read it."), None, None);
            let _ = a.emit(crate::gateway::CONVERSATION_UPDATED, json!({ "conversationId": conv2 }));
        }
    });
    let (stream_id, _) = crate::gateway::begin_chat(app, &conv, provider, model, &p.prompt, crate::gateway::Privacy::Check, &[], sink)?;
    *sid.lock().unwrap_or_else(|e| e.into_inner()) = stream_id.clone();
    crate::automation::bg_stream_started(app, &stream_id);
    Ok(conv)
}

/// Records a run on the stored copy (by id) without touching anything else.
fn mark_prompt_run(db: &Db, id: &str, at: i64, conv: Option<String>) -> AppResult<()> {
    let _g = EDIT.lock().unwrap_or_else(|e| e.into_inner());
    let mut list: Vec<ScheduledPrompt> = load(db, "routine.prompts");
    let (me_id, me_name) = me(db);
    if let Some(p) = list.iter_mut().find(|p| p.id == id) {
        p.last_run = at;
        if conv.is_some() { p.conversation_id = conv; }
        if p.device.is_empty() { (p.device, p.device_name) = (me_id, me_name); }
    }
    store(db, "routine.prompts", &list)
}

#[tauri::command]
pub fn scheduled_prompt_run(app: AppHandle, id: String) -> AppResult<String> {
    let db = app.state::<Db>();
    let list: Vec<ScheduledPrompt> = load(&db, "routine.prompts");
    let p = list.iter().find(|p| p.id == id).ok_or_else(|| err("Unknown scheduled prompt."))?;
    let conv = run_prompt(&app, p)?;
    mark_prompt_run(&db, &id, now_ms(), Some(conv.clone()))?;
    Ok(conv)
}

/// Writes every chat as a Markdown file into `folder` (one file per chat, replaced each time).
pub fn export_all(db: &Db, folder: &std::path::Path) -> AppResult<usize> {
    let mut n = 0;
    for c in db.conversations()?.into_iter().filter(|c| !c.temporary) {
        let msgs = db.messages(&c.id)?;
        let mut md = format!("# {}\n\n_{} · {}_\n\n", c.title, c.provider_id, c.model);
        for m in msgs.iter().filter(|m| m.role == "user" || m.role == "assistant") {
            md.push_str(&format!("## {}\n\n{}\n\n", if m.role == "user" { "You".to_string() } else { m.model.clone().unwrap_or_else(|| "AI".into()) }, m.content.trim()));
        }
        let safe: String = c.title.chars().map(|ch| if ch.is_alphanumeric() || " -_".contains(ch) { ch } else { '_' }).take(60).collect();
        std::fs::write(folder.join(format!("{} ({}).md", safe.trim(), &c.id[..c.id.len().min(8)])), md)?;
        n += 1;
    }
    Ok(n)
}

#[tauri::command]
pub async fn export_folder_pick(app: AppHandle) -> AppResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        Ok(app.dialog().file().set_title("Folder for chat exports").blocking_pick_folder().and_then(|f| f.into_path().ok()).map(|p| p.display().to_string()))
    })
    .await
    .map_err(|e| err(e.to_string()))?
}

#[tauri::command]
pub fn export_now(db: State<'_, Db>, folder: String) -> AppResult<usize> {
    let p = std::path::Path::new(&folder);
    if !p.is_dir() {
        return Err(err("That folder doesn't exist."));
    }
    export_all(&db, p)
}

// ---------- time tracking ----------

/// One active minute in Omnex (the app calls this once a minute while you're using it).
#[tauri::command]
pub fn time_tick(page: String, project: Option<String>) {
    let page: String = page.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(30).collect();
    let proj: String = project.unwrap_or_default().chars().take(60).collect();
    crate::metrics::add(now_ms(), &page, &proj, "time.active_min", 1.0, "omnex");
}

// ---------- weekly report ----------

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub from: i64,
    pub to: i64,
    pub chats: i64,
    pub messages: i64,
    pub tokens: i64,
    pub cost_usd: f64,
    pub top_models: Vec<(String, i64)>,
    pub top_projects: Vec<(String, i64)>,
    pub limits_hit: i64,
    pub minutes_waiting: i64,
    pub active_minutes: i64,
    pub errors: i64,
    pub suggestions: Vec<String>,
}

pub fn build_report(db: &Db, from: i64, to: i64) -> AppResult<Report> {
    db.with_conn(|c| {
        let one = |sql: &str| -> i64 { c.query_row(sql, rusqlite::params![from, to], |r| r.get::<_, Option<i64>>(0)).ok().flatten().unwrap_or(0) };
        let mut r = Report { from, to, ..Default::default() };
        r.messages = one("SELECT COUNT(*) FROM messages WHERE created_at >= ?1 AND created_at < ?2 AND role = 'user'");
        r.chats = one("SELECT COUNT(DISTINCT conversation_id) FROM messages WHERE created_at >= ?1 AND created_at < ?2");
        r.tokens = one("SELECT SUM(COALESCE(input_tokens,0) + COALESCE(output_tokens,0)) FROM usage_events WHERE created_at >= ?1 AND created_at < ?2");
        r.cost_usd = c.query_row("SELECT COALESCE(SUM(cost_usd),0) FROM usage_events WHERE created_at >= ?1 AND created_at < ?2", rusqlite::params![from, to], |x| x.get(0)).unwrap_or(0.0);
        r.errors = one("SELECT COUNT(*) FROM model_runs WHERE ok = 0 AND created_at >= ?1 AND created_at < ?2");
        r.limits_hit = one("SELECT COUNT(*) FROM notifications WHERE kind = 'usage_out' AND created_at >= ?1 AND created_at < ?2");
        let mut st = c.prepare("SELECT model, COUNT(*) n FROM usage_events WHERE created_at >= ?1 AND created_at < ?2 GROUP BY model ORDER BY n DESC LIMIT 5")?;
        r.top_models = st.query_map(rusqlite::params![from, to], |x| Ok((x.get(0)?, x.get(1)?)))?.collect::<Result<_, _>>()?;
        let mut st = c.prepare(
            "SELECT p.name, COUNT(*) n FROM messages m JOIN conversations cv ON cv.id = m.conversation_id JOIN projects p ON p.id = cv.project_id
             WHERE m.created_at >= ?1 AND m.created_at < ?2 AND m.role = 'user' GROUP BY p.id ORDER BY n DESC LIMIT 5",
        )?;
        r.top_projects = st.query_map(rusqlite::params![from, to], |x| Ok((x.get(0)?, x.get(1)?)))?.collect::<Result<_, _>>()?;
        Ok(r)
    })
}

/// Suggestions from the numbers (fixed rules, no AI).
pub fn suggest(r: &Report) -> Vec<String> {
    let mut s = Vec::new();
    if r.limits_hit >= 3 {
        s.push(format!("You hit usage limits {} times. Add a second account or set a rotation rule (Accounts → Rotation & budgets).", r.limits_hit));
    }
    if r.messages > 0 && r.errors * 10 > r.messages {
        s.push("More than 1 in 10 answers failed. Check AI status for slow or failing AIs.".into());
    }
    if r.cost_usd > 20.0 {
        s.push(format!("API spending was ${:.2}. A soft budget warns you before it grows.", r.cost_usd));
    }
    if r.messages == 0 {
        s.push("A quiet week. Scheduled prompts can prepare a morning brief for you.".into());
    }
    s
}

#[tauri::command]
pub fn weekly_report(db: State<'_, Db>, weeks_ago: Option<i64>) -> AppResult<Report> {
    let today = Local::now().date_naive();
    let monday = today - chrono::Duration::days(today.weekday().num_days_from_monday() as i64);
    let start = monday - chrono::Duration::weeks(1 + weeks_ago.unwrap_or(0).clamp(0, 52));
    let ms = |d: chrono::NaiveDate| d.and_hms_opt(0, 0, 0).and_then(|t| t.and_local_timezone(Local).single()).map(|t| t.timestamp_millis()).unwrap_or(0);
    let (from, to) = (ms(start), ms(start + chrono::Duration::weeks(1)));
    let mut r = build_report(&db, from, to)?;
    let totals = |prefix: &str| -> f64 {
        db.with_conn(|c| Ok(c.query_row("SELECT COALESCE(SUM(sum),0) FROM metric_hour WHERE metric LIKE ?1 AND bucket >= ?2 AND bucket < ?3", rusqlite::params![format!("{prefix}%"), from, to], |x| x.get::<_, f64>(0)).unwrap_or(0.0))).unwrap_or(0.0)
    };
    r.active_minutes = totals("time.active_min") as i64;
    r.minutes_waiting = db
        .with_conn(|c| Ok(c.query_row("SELECT COALESCE(SUM(MAX(0, MIN(reset_at, ?2) - MAX(created_at, ?1))),0) / 60000 FROM notifications WHERE kind = 'usage_out' AND reset_at IS NOT NULL AND created_at < ?2 AND reset_at > ?1", rusqlite::params![from, to], |x| x.get::<_, i64>(0)).unwrap_or(0)))
        .unwrap_or(0);
    r.suggestions = suggest(&r);
    Ok(r)
}

// ---------- prompt library as CLI snippets ----------

/// A file-safe command name from a template name ("Code review" → "code-review").
pub fn slug(name: &str) -> String {
    let s: String = name.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let s = s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    if s.is_empty() { "omnex-prompt".into() } else { s.chars().take(50).collect() }
}

/// Writes every template as `/name` for Claude Code (~/.claude/commands) and Codex (~/.codex/prompts).
/// Only files Omnex made (they start with a marker line) are replaced or removed.
#[tauri::command]
pub fn templates_to_cli(db: State<'_, Db>) -> AppResult<usize> {
    const MARK: &str = "<!-- made by Omnex: edit the template in Omnex -->";
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(std::path::PathBuf::from).ok_or_else(|| err("No home folder."))?;
    let dirs = [home.join(".claude").join("commands"), home.join(".codex").join("prompts")];
    let templates = db.templates()?;
    let blank = regex::Regex::new(r"\{\{\s*[A-Za-z0-9_ -]{1,40}\s*\}\}").expect("regex");
    for d in &dirs {
        std::fs::create_dir_all(d)?;
        // Remove Omnex's old files first, so renamed or deleted templates disappear too.
        for e in std::fs::read_dir(d)?.flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x == "md") && std::fs::read_to_string(&p).is_ok_and(|t| t.starts_with(MARK)) {
                let _ = std::fs::remove_file(&p);
            }
        }
        for t in &templates {
            let p = d.join(format!("{}.md", slug(&t.name)));
            if p.exists() {
                continue; // a file of the person's own with that name: leave it alone
            }
            // {{blank}} becomes $ARGUMENTS so the CLI fills it from what you type after the command.
            let body = blank.replace_all(&t.body, "$$ARGUMENTS");
            std::fs::write(&p, format!("{MARK}\n{body}\n"))?;
        }
    }
    Ok(templates.len())
}

// ---------- wallboard ----------

#[tauri::command]
pub async fn wallboard_open(app: AppHandle) -> AppResult<()> {
    if let Some(w) = app.get_webview_window("omnex-wallboard") {
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "omnex-wallboard", WebviewUrl::App("index.html?window=wallboard".into()))
        .title("Omnex wallboard")
        .inner_size(1280.0, 800.0)
        .build()
        .map_err(|e| err(e.to_string()))?;
    Ok(())
}

// ---------- the tick ----------

/// Called from the automation loop: due scheduled prompts and exports, and Monday's report notice.
pub fn tick(app: &AppHandle) {
    let db = app.state::<Db>();
    let now = Local::now();
    let me_id = db.device_id();
    // 5.12 (USE-06): Emergency stop pauses scheduled prompts and exports too.
    let halted = crate::automation::halted(&db);
    let prompts: Vec<ScheduledPrompt> = load(&db, "routine.prompts");
    for p in prompts.iter().filter(|p| p.enabled && !halted && runs_here(&p.device, &me_id)) {
        if due(&p.when, p.last_run, now) {
            // Recorded before sending, so a failure never repeats every minute.
            let _ = mark_prompt_run(&db, &p.id, now.timestamp_millis(), None);
            match run_prompt(app, p) {
                Ok(c) => { let _ = mark_prompt_run(&db, &p.id, now.timestamp_millis(), Some(c)); }
                Err(e) => {
                    crate::notify::push("scheduled", "Scheduled prompt didn't run", &format!("\"{}\": {e}", p.name), None, None);
                }
            }
        }
    }
    let exports: Vec<ScheduledExport> = load(&db, "routine.exports");
    for e in exports.iter().filter(|e| e.enabled && !halted && runs_here(&e.device, &me_id)) {
        if due(&e.when, e.last_run, now) {
            {
                let _g = EDIT.lock().unwrap_or_else(|x| x.into_inner());
                let mut list: Vec<ScheduledExport> = load(&db, "routine.exports");
                let (mi, mn) = me(&db);
                if let Some(s) = list.iter_mut().find(|s| s.id == e.id) {
                    s.last_run = now.timestamp_millis();
                    if s.device.is_empty() { (s.device, s.device_name) = (mi, mn); }
                }
                let _ = store(&db, "routine.exports", &list);
            }
            if let Err(x) = export_all(&db, std::path::Path::new(&e.folder)) {
                crate::notify::push("scheduled", "Scheduled export failed", &x.to_string(), None, None);
            }
        }
    }
    // Monday from 8:00: one notice that last week's report is ready.
    let week = format!("{}-{}", now.iso_week().year(), now.iso_week().week());
    if now.weekday() == chrono::Weekday::Mon && now.hour() >= 8 && db.setting_get("routine.reportSeen").ok().flatten().as_deref() != Some(week.as_str()) {
        let _ = db.setting_set("routine.reportSeen", &week);
        crate::notify::push("report", "Your weekly report is ready", "Usage, value, top projects and models, limits hit and suggestions for last week.", None, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(y: i32, mo: u32, d: u32, h: u32, mi: u32) -> chrono::DateTime<Local> {
        Local.with_ymd_and_hms(y, mo, d, h, mi, 0).single().unwrap()
    }

    #[test]
    fn schedules_fire_once_and_only_when_due() {
        let daily = When { every: "daily".into(), at: "09:00".into(), weekday: 0 };
        // 2026-12-02 is a Wednesday.
        assert!(!due(&daily, 0, at(2026, 12, 2, 8, 59)) || last_due(&daily, at(2026, 12, 2, 8, 59)).unwrap() < at(2026, 12, 2, 0, 0).timestamp_millis());
        assert!(due(&daily, 0, at(2026, 12, 2, 9, 5)));
        assert!(!due(&daily, at(2026, 12, 2, 9, 5).timestamp_millis(), at(2026, 12, 2, 9, 30)), "already ran today");
        assert!(!due(&daily, 0, at(2026, 12, 2, 16, 0)), "more than 6 hours late: skipped");
        let weekdays = When { every: "weekdays".into(), at: "07:30".into(), weekday: 0 };
        assert!(!due(&weekdays, 0, at(2026, 12, 5, 7, 40)), "Saturday");
        let weekly = When { every: "weekly".into(), at: "10:00".into(), weekday: 2 };
        assert!(due(&weekly, 0, at(2026, 12, 2, 10, 1)), "Wednesday");
        assert!(!due(&weekly, 0, at(2026, 12, 3, 10, 1)), "Thursday");
        assert!(last_due(&When { every: "hourly".into(), at: "10:00".into(), weekday: 0 }, at(2026, 12, 2, 11, 0)).is_none());
    }

    fn sp(id: &str, last_run: i64, device: &str) -> ScheduledPrompt {
        ScheduledPrompt {
            id: id.into(),
            name: "n".into(),
            prompt: "p".into(),
            model_key: "mock::m".into(),
            when: When { every: "daily".into(), at: "09:00".into(), weekday: 0 },
            enabled: true,
            last_run,
            conversation_id: None,
            device: device.into(),
            device_name: String::new(),
        }
    }

    #[test]
    fn saving_a_stale_copy_keeps_the_last_run_and_the_computer() {
        // USE-18: the tick ran "a" at 500 while the page still had last_run 0.
        let stored = vec![sp("a", 500, "pc"), sp("b", 0, "pc")];
        let mut stale = sp("a", 0, "");
        stale.enabled = false;
        let out = merge(stored.clone(), Some(stale), None, None, ("mac", "Mac"));
        assert_eq!(out[0].last_run, 500);
        assert!(!out[0].enabled);
        assert_eq!(out[0].device, "pc", "an edit doesn't move it to the editing computer");
        // New items run on the computer that added them (USE-02); remove and move-here by id.
        let out = merge(out, Some(sp("c", 0, "")), Some("b"), Some("a"), ("mac", "Mac"));
        assert_eq!(out.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["a", "c"]);
        assert_eq!(out[1].device, "mac");
        assert_eq!(out[0].device, "mac");
        assert!(runs_here("", "pc") && runs_here("pc", "pc") && !runs_here("mac", "pc"));
    }

    #[test]
    fn slugs_and_suggestions() {
        assert_eq!(slug("Code review: PR!"), "code-review-pr");
        assert_eq!(slug("???"), "omnex-prompt");
        let r = Report { limits_hit: 4, messages: 10, errors: 2, cost_usd: 25.0, ..Default::default() };
        assert_eq!(suggest(&r).len(), 3);
    }
}
