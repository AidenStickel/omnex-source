//! Argus day log (owner's answer 14, spec docs/superpowers/specs/2026-12-27-jarvis-next.md): a private log of the
//! day on this PC only. The awareness watcher (aware.rs) samples the window in front every few seconds and keeps
//! spans of (app, project, game): no window titles, no keystrokes, no pictures. Its own SQLite file
//! (`<data>/argus/daylog.db`), never synced. Viewable and deletable by day or all; "device.argus.daylog" = "0"
//! pauses it. Questions ("What did I work on Tuesday?", "When did I last play Stalker?") are answered from these
//! sums with plain code; the window only words them.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::AppHandle;

use crate::error::{AppError, AppResult};

/// Settings key: "0" pauses the day log (this PC's own key; `device.*` never syncs).
pub const PAUSE_KEY: &str = "device.argus.daylog";
/// Two samples of the same thing at most this far apart join one span (ms).
pub const MERGE_GAP_MS: i64 = 20_000;
/// No keyboard or mouse for this long: away, nothing is logged (s).
pub const AWAY_SECS: u64 = 300;
/// An open span is written at least this often (ms).
const WRITE_EVERY_MS: i64 = 30_000;

fn bad(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

pub fn init(c: &Connection) -> AppResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS spans (
            id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
            app TEXT NOT NULL, project TEXT NOT NULL DEFAULT '', game TEXT NOT NULL DEFAULT '');
         CREATE INDEX IF NOT EXISTS spans_day ON spans(day);
         CREATE INDEX IF NOT EXISTS spans_end ON spans(end);",
    )?;
    Ok(())
}

/// The local day ("2026-12-27") of a time in ms.
pub fn day_of(at: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(at).single().map(|t| t.format("%Y-%m-%d").to_string()).unwrap_or_else(|| "1970-01-01".into())
}

fn valid_day(d: &str) -> bool {
    d.len() == 10 && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-' && d.chars().all(|c| c.is_ascii_digit() || c == '-')
}

// ------------------------------------------------------------------ what's in front

/// What one sample logs.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Sample {
    pub app: String,
    pub project: String,
    pub game: String,
}

/// Program file names → the names people say. Anything else: the file name, first letter capital.
const NAMES: &[(&str, &str)] = &[
    ("code", "Visual Studio Code"), ("cursor", "Cursor"), ("windsurf", "Windsurf"), ("devenv", "Visual Studio"),
    ("chrome", "Chrome"), ("msedge", "Edge"), ("firefox", "Firefox"), ("brave", "Brave"), ("opera", "Opera"),
    ("windowsterminal", "Windows Terminal"), ("powershell", "PowerShell"), ("pwsh", "PowerShell"), ("cmd", "Command Prompt"),
    ("explorer", "File Explorer"), ("omnex", "Omnex"), ("discord", "Discord"), ("steam", "Steam"), ("steamwebhelper", "Steam"),
    ("spotify", "Spotify"), ("slack", "Slack"), ("teams", "Teams"), ("ms-teams", "Teams"), ("outlook", "Outlook"),
    ("olk", "Outlook"), ("winword", "Word"), ("excel", "Excel"), ("powerpnt", "PowerPoint"), ("notepad", "Notepad"),
    ("obs64", "OBS"), ("vlc", "VLC"), ("idea64", "IntelliJ IDEA"), ("rider64", "Rider"), ("clion64", "CLion"),
    ("pycharm64", "PyCharm"), ("webstorm64", "WebStorm"), ("goland64", "GoLand"), ("rustrover64", "RustRover"),
    ("studio64", "Android Studio"), ("sublime_text", "Sublime Text"), ("blender", "Blender"), ("photoshop", "Photoshop"),
    ("lm studio", "LM Studio"), ("signalrgb", "SignalRGB"), ("epicgameslauncher", "Epic Games"), ("riotclientux", "Riot Client"),
];

/// "C:\\…\\Code.exe" → "code".
pub fn exe_stem(exe: &str) -> String {
    let f = exe.rsplit(['\\', '/']).next().unwrap_or(exe);
    f.strip_suffix(".exe").or_else(|| f.strip_suffix(".EXE")).unwrap_or(f).to_lowercase()
}

pub fn app_name(stem: &str) -> String {
    if let Some((_, n)) = NAMES.iter().find(|(k, _)| *k == stem) {
        return (*n).to_string();
    }
    let mut c = stem.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

const VS_LIKE: &[&str] = &["code", "cursor", "windsurf", "codium", "vscodium"];
const JETBRAINS: &[&str] = &["idea64", "rider64", "clion64", "pycharm64", "webstorm64", "goland64", "rustrover64", "studio64", "phpstorm64"];
const NOT_PROJECTS: &[&str] = &["welcome", "untitled", "settings", "get started", "extension", "keyboard shortcuts", "release notes", "new tab"];

fn looks_like_file(s: &str) -> bool {
    s.rsplit_once('.').is_some_and(|(a, b)| !a.is_empty() && (1..=5).contains(&b.len()) && b.chars().all(|c| c.is_ascii_alphanumeric()))
}

fn clean_project(p: &str) -> String {
    let p = p.trim().trim_start_matches(['●', '•', '*']).trim();
    let p = p.split(" (Workspace)").next().unwrap_or(p);
    let p = p.split(" [").next().unwrap_or(p).trim();
    let low = p.to_lowercase();
    if p.is_empty() || NOT_PROJECTS.iter().any(|k| low.starts_with(k)) {
        return String::new();
    }
    p.chars().take(60).collect()
}

/// The project (the repo or folder) an editor's title names, or "".
pub fn project_of(stem: &str, title: &str) -> String {
    let t = title.trim();
    if VS_LIKE.contains(&stem) {
        // "● main.rs - Omnex - Visual Studio Code" / "Omnex - Visual Studio Code" / "main.rs - Omnex (Workspace) - Cursor".
        let parts: Vec<&str> = t.split(" - ").collect();
        return match parts.len() {
            0 | 1 => String::new(),
            2 if looks_like_file(parts[0].trim_start_matches(['●', '•']).trim()) => String::new(),
            2 => clean_project(parts[0]),
            n => clean_project(parts[n - 2]),
        };
    }
    if stem == "devenv" {
        // "Omnex - Microsoft Visual Studio" (the solution comes before the app name).
        let parts: Vec<&str> = t.split(" - ").collect();
        let i = parts.iter().position(|p| p.contains("Visual Studio")).unwrap_or(0);
        return if i >= 1 { clean_project(parts[i - 1]) } else { String::new() };
    }
    if JETBRAINS.contains(&stem) {
        // "omnex – main.rs" (en dash): the project comes first.
        let first = t.split(" – ").next().unwrap_or("");
        return if t.contains(" – ") { clean_project(first) } else { String::new() };
    }
    if stem == "sublime_text" {
        // "main.rs (Omnex) - Sublime Text".
        if let (Some(a), Some(b)) = (t.find(" ("), t.find(") - "))
            && b > a
        {
            return clean_project(&t[a + 2..b]);
        }
    }
    String::new()
}

// ------------------------------------------------------------------ recording

struct Open {
    id: i64,
    key: Sample,
    day: String,
    end: i64,
    written: i64,
}

/// Turns samples into spans: the same thing seen again soon extends its span; anything else starts a new one.
#[derive(Default)]
pub struct Recorder {
    cur: Option<Open>,
}

impl Recorder {
    /// One sample: `None` = away, locked or paused (the open span ends at its last sample).
    pub fn sample(&mut self, c: &Connection, s: Option<Sample>, now: i64) -> AppResult<()> {
        let day = day_of(now);
        if let (Some(o), Some(s)) = (self.cur.as_mut(), s.as_ref())
            && o.key == *s
            && now - o.end <= MERGE_GAP_MS
            && o.day == day
        {
            o.end = now;
            if now - o.written >= WRITE_EVERY_MS {
                c.execute("UPDATE spans SET end = ?1 WHERE id = ?2", params![now, o.id])?;
                o.written = now;
            }
            return Ok(());
        }
        // A switch straight from one thing to another starts where the last ended (no lost seconds).
        let start = match &self.cur {
            Some(o) if now - o.end <= MERGE_GAP_MS && o.day == day => o.end,
            _ => now,
        };
        self.close(c)?;
        if let Some(s) = s.filter(|s| !s.app.is_empty()) {
            init(c)?;
            c.execute("INSERT INTO spans (day, start, end, app, project, game) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![day, start, now, s.app, s.project, s.game])?;
            self.cur = Some(Open { id: c.last_insert_rowid(), key: s, day, end: now, written: now });
        }
        Ok(())
    }

    pub fn close(&mut self, c: &Connection) -> AppResult<()> {
        if let Some(o) = self.cur.take() {
            c.execute("UPDATE spans SET end = ?1 WHERE id = ?2", params![o.end, o.id])?;
        }
        Ok(())
    }
}

// ------------------------------------------------------------------ questions

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Total {
    pub name: String,
    pub secs: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub from: String,
    pub to: String,
    pub total_secs: i64,
    /// Programs (game time is under games, not here).
    pub apps: Vec<Total>,
    pub projects: Vec<Total>,
    pub games: Vec<Total>,
    /// Time on the PC per day, oldest first.
    pub days: Vec<Total>,
}

fn totals(c: &Connection, sql: &str, from: &str, to: &str, limit: i64) -> AppResult<Vec<Total>> {
    let mut st = c.prepare(sql)?;
    let out = st.query_map(params![from, to, limit], |r| Ok(Total { name: r.get(0)?, secs: r.get::<_, i64>(1)? / 1000 }))?.collect::<Result<Vec<_>, _>>()?;
    Ok(out.into_iter().filter(|t| t.secs > 0).collect())
}

/// Sums for the days `from` ..= `to` ("2026-12-21" .. "2026-12-27").
pub fn summary(c: &Connection, from: &str, to: &str) -> AppResult<Summary> {
    if !valid_day(from) || !valid_day(to) {
        return Err(bad("That isn't a day."));
    }
    init(c)?;
    let total: i64 = c.query_row("SELECT COALESCE(SUM(end - start), 0) FROM spans WHERE day BETWEEN ?1 AND ?2", params![from, to], |r| r.get(0))?;
    let g = "SELECT {col}, SUM(end - start) s FROM spans WHERE day BETWEEN ?1 AND ?2 AND {cond} GROUP BY {col} ORDER BY s DESC LIMIT ?3";
    let q = |col: &str, cond: &str| g.replace("{col}", col).replace("{cond}", cond);
    Ok(Summary {
        from: from.into(),
        to: to.into(),
        total_secs: total / 1000,
        apps: totals(c, &q("app", "game = ''"), from, to, 10)?,
        projects: totals(c, &q("project", "project != ''"), from, to, 10)?,
        games: totals(c, &q("game", "game != ''"), from, to, 10)?,
        days: totals(c, "SELECT day, SUM(end - start) FROM spans WHERE day BETWEEN ?1 AND ?2 GROUP BY day ORDER BY day LIMIT ?3", from, to, 400)?,
    })
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Last {
    /// "game" | "project" | "app".
    pub kind: String,
    pub name: String,
    pub day: String,
    /// When it was last seen (ms).
    pub at: i64,
    /// Time with it on that day.
    pub secs: i64,
}

/// Lower case letters and digits only ("S.T.A.L.K.E.R. 2" → "stalker2").
pub fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The best name for what was asked: an exact match, else one that holds every word asked.
pub fn best_name<'a>(names: &'a [String], query: &str) -> Option<&'a String> {
    let q = squash(query);
    if q.is_empty() {
        return None;
    }
    let words: Vec<String> = query.split_whitespace().map(squash).filter(|w| !w.is_empty()).collect();
    names.iter().find(|n| squash(n) == q).or_else(|| names.iter().find(|n| squash(n).contains(&q))).or_else(|| names.iter().find(|n| !words.is_empty() && words.iter().all(|w| squash(n).contains(w))))
}

/// When a game, project or program (in that order, or only `kind`) was last seen.
pub fn last_seen(c: &Connection, query: &str, kind: Option<&str>) -> AppResult<Option<Last>> {
    init(c)?;
    for col in ["game", "project", "app"] {
        if kind.is_some_and(|k| k != col) {
            continue;
        }
        let mut st = c.prepare(&format!("SELECT DISTINCT {col} FROM spans WHERE {col} != '' ORDER BY end DESC LIMIT 2000"))?;
        let names = st.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
        let Some(name) = best_name(&names, query) else { continue };
        let (day, at): (String, i64) = c.query_row(&format!("SELECT day, end FROM spans WHERE {col} = ?1 ORDER BY end DESC LIMIT 1"), [name], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let secs: i64 = c.query_row(&format!("SELECT COALESCE(SUM(end - start), 0) FROM spans WHERE {col} = ?1 AND day = ?2"), params![name, day], |r| r.get(0))?;
        return Ok(Some(Last { kind: col.into(), name: name.clone(), day, at, secs: secs / 1000 }));
    }
    Ok(None)
}

/// Every day with something logged, newest first (time on the PC that day).
pub fn days(c: &Connection) -> AppResult<Vec<Total>> {
    init(c)?;
    let mut st = c.prepare("SELECT day, SUM(end - start) FROM spans GROUP BY day ORDER BY day DESC LIMIT 400")?;
    let out = st.query_map([], |r| Ok(Total { name: r.get(0)?, secs: r.get::<_, i64>(1)? / 1000 }))?.collect::<Result<Vec<_>, _>>()?;
    Ok(out)
}

pub fn delete_day(c: &Connection, day: &str) -> AppResult<usize> {
    if !valid_day(day) {
        return Err(bad("That isn't a day."));
    }
    init(c)?;
    // The listening log (Spotify) lives in this file and goes with its day.
    let _ = crate::spotify::log::forget(c, Some(day));
    Ok(c.execute("DELETE FROM spans WHERE day = ?1", [day])?)
}

pub fn clear(c: &Connection) -> AppResult<usize> {
    init(c)?;
    let n = c.execute("DELETE FROM spans", [])?;
    let _ = crate::spotify::log::forget(c, None);
    let _ = c.execute_batch("VACUUM");
    Ok(n)
}

// ------------------------------------------------------------------ the file and the commands

static DB: Mutex<Option<(PathBuf, Connection)>> = Mutex::new(None);

pub fn db_path(app: &AppHandle) -> AppResult<PathBuf> {
    use tauri::Manager;
    let d = crate::versions::data_dir(app.path()).map_err(|e| bad(e.to_string()))?.join("argus");
    std::fs::create_dir_all(&d)?;
    Ok(d.join("daylog.db"))
}

pub fn open(path: &Path) -> AppResult<Connection> {
    let c = Connection::open(path)?;
    let _ = c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
    init(&c)?;
    Ok(c)
}

/// Runs `f` with the day log's connection (opened once).
pub fn with_db<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
    let path = db_path(app)?;
    let mut g = DB.lock().unwrap_or_else(|p| p.into_inner());
    if g.as_ref().is_none_or(|(p, _)| *p != path) {
        *g = Some((path.clone(), open(&path)?));
    }
    let (_, c) = g.as_ref().ok_or_else(|| bad("The day log isn't open."))?;
    f(c)
}

pub fn paused(db: &crate::storage::Db) -> bool {
    db.setting_get(PAUSE_KEY).ok().flatten().as_deref() == Some("0")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub on: bool,
    pub days: usize,
    pub bytes: u64,
    /// What's being logged right now ("Visual Studio Code · Omnex"), or "".
    pub now: String,
}

#[tauri::command]
pub async fn argus_daylog_summary(app: AppHandle, from: String, to: String) -> AppResult<Summary> {
    crate::error::blocking(move || with_db(&app, |c| summary(c, from.trim(), to.trim()))).await
}

#[tauri::command]
pub async fn argus_daylog_last(app: AppHandle, query: String, kind: Option<String>) -> AppResult<Option<Last>> {
    crate::error::blocking(move || with_db(&app, |c| last_seen(c, &query, kind.as_deref().filter(|k| ["game", "project", "app"].contains(k))))).await
}

#[tauri::command]
pub async fn argus_daylog_days(app: AppHandle) -> AppResult<Vec<Total>> {
    crate::error::blocking(move || with_db(&app, days)).await
}

#[tauri::command]
pub async fn argus_daylog_delete_day(app: AppHandle, day: String) -> AppResult<usize> {
    crate::error::blocking(move || with_db(&app, |c| delete_day(c, day.trim()))).await
}

#[tauri::command]
pub async fn argus_daylog_clear(app: AppHandle) -> AppResult<usize> {
    crate::error::blocking(move || with_db(&app, clear)).await
}

#[tauri::command]
pub async fn argus_daylog_status(app: AppHandle) -> AppResult<Status> {
    use tauri::Manager;
    let on = !paused(&app.state::<crate::storage::Db>());
    let now = super::aware::logging_now();
    crate::error::blocking(move || {
        let path = db_path(&app)?;
        let bytes = ["", "-wal"].iter().filter_map(|s| std::fs::metadata(format!("{}{s}", path.display())).ok()).map(|m| m.len()).sum();
        let n = with_db(&app, days)?.len();
        Ok(Status { on, days: n, bytes, now })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }

    fn s(app: &str, project: &str, game: &str) -> Option<Sample> {
        Some(Sample { app: app.into(), project: project.into(), game: game.into() })
    }

    /// A local time on a given day (ms).
    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        use chrono::TimeZone;
        chrono::Local.with_ymd_and_hms(y, m, d, h, min, 0).single().unwrap().timestamp_millis()
    }

    #[test]
    fn program_names_and_projects_from_editor_titles() {
        assert_eq!(exe_stem(r"C:\Users\x\AppData\Local\Programs\Microsoft VS Code\Code.exe"), "code");
        assert_eq!(app_name("code"), "Visual Studio Code");
        assert_eq!(app_name("hollowknight"), "Hollowknight");
        assert_eq!(project_of("code", "● main.rs - Omnex - Visual Studio Code"), "Omnex");
        assert_eq!(project_of("code", "Omnex - Visual Studio Code"), "Omnex");
        assert_eq!(project_of("code", "main.rs - Visual Studio Code"), "", "a file alone is no project");
        assert_eq!(project_of("cursor", "app.tsx - web (Workspace) - Cursor"), "web");
        assert_eq!(project_of("code", "Welcome - Visual Studio Code"), "");
        assert_eq!(project_of("devenv", "Engine - Microsoft Visual Studio"), "Engine");
        assert_eq!(project_of("rustrover64", "omnex – main.rs"), "omnex");
        assert_eq!(project_of("sublime_text", "main.rs (Omnex) - Sublime Text"), "Omnex");
        assert_eq!(project_of("chrome", "Omnex - GitHub - Chrome"), "", "browsers never give a project");
    }

    #[test]
    fn samples_join_into_spans_and_switches_lose_no_time() {
        let c = mem();
        let mut r = Recorder::default();
        let t0 = at(2026, 12, 22, 10, 0);
        for i in 0..13 {
            r.sample(&c, s("Visual Studio Code", "Omnex", ""), t0 + i * 5_000).unwrap();
        }
        r.sample(&c, s("Chrome", "", ""), t0 + 65_000).unwrap();
        r.sample(&c, s("Chrome", "", ""), t0 + 125_000).unwrap(); // a gap over 20 s: a new Chrome span
        r.sample(&c, None, t0 + 130_000).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM spans", [], |x| x.get(0)).unwrap();
        assert_eq!(n, 3);
        let sum = summary(&c, "2026-12-22", "2026-12-22").unwrap();
        assert_eq!(sum.projects, vec![Total { name: "Omnex".into(), secs: 60 }]);
        assert_eq!(sum.apps[0], Total { name: "Visual Studio Code".into(), secs: 60 });
        assert_eq!(sum.apps[1].name, "Chrome");
        assert_eq!(sum.apps[1].secs, 5, "Chrome's first span starts where code ended (60 s → 65 s); the second is one sample");
        assert!(r.cur.is_none(), "away closes the span");
    }

    #[test]
    fn a_span_never_crosses_midnight() {
        let c = mem();
        let mut r = Recorder::default();
        let late = at(2026, 12, 22, 23, 59);
        r.sample(&c, s("Omnex", "", ""), late).unwrap();
        r.sample(&c, s("Omnex", "", ""), late + 50_000).unwrap();
        r.sample(&c, s("Omnex", "", ""), late + 65_000).unwrap(); // 00:00:05 the next day
        r.close(&c).unwrap();
        let d = days(&c).unwrap();
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].name, "2026-12-23");
    }

    fn seed(c: &Connection) {
        let mut r = Recorder::default();
        // Tuesday: an hour on Omnex, then Stalker for 30 minutes. Thursday: Valorant 20 minutes.
        let tue = at(2026, 12, 22, 9, 0);
        let mut t = tue;
        while t <= tue + 3_600_000 {
            r.sample(c, s("Visual Studio Code", "Omnex", ""), t).unwrap();
            t += 10_000;
        }
        let g = tue + 4 * 3_600_000;
        let mut t = g;
        while t <= g + 1_800_000 {
            r.sample(c, s("Stalker2", "", "S.T.A.L.K.E.R. 2: Heart of Chornobyl"), t).unwrap();
            t += 10_000;
        }
        r.sample(c, None, t).unwrap();
        let thu = at(2026, 12, 24, 20, 0);
        let mut t = thu;
        while t <= thu + 1_200_000 {
            r.sample(c, s("Valorant", "", "Valorant"), t).unwrap();
            t += 10_000;
        }
        r.close(c).unwrap();
    }

    #[test]
    fn per_day_weekly_totals_and_last_played() {
        let c = mem();
        seed(&c);
        let tue = summary(&c, "2026-12-22", "2026-12-22").unwrap();
        assert_eq!(tue.projects[0], Total { name: "Omnex".into(), secs: 3600 });
        assert_eq!(tue.games[0].secs, 1800);
        assert_eq!(tue.total_secs, 5400);
        assert!(tue.apps.iter().all(|a| a.name != "Stalker2"), "game time isn't listed as a program");
        let week = summary(&c, "2026-12-21", "2026-12-27").unwrap();
        assert_eq!(week.games.iter().map(|g| g.secs).sum::<i64>(), 3000);
        assert_eq!(week.days.len(), 2);
        let last = last_seen(&c, "stalker", None).unwrap().unwrap();
        assert_eq!((last.kind.as_str(), last.day.as_str(), last.secs), ("game", "2026-12-22", 1800));
        assert_eq!(last_seen(&c, "omnex", None).unwrap().unwrap().kind, "project");
        assert_eq!(last_seen(&c, "visual studio", Some("app")).unwrap().unwrap().name, "Visual Studio Code");
        assert!(last_seen(&c, "minecraft", None).unwrap().is_none());
        assert!(summary(&c, "tuesday", "2026-12-22").is_err());
    }

    #[test]
    fn delete_a_day_or_everything() {
        let c = mem();
        seed(&c);
        assert!(delete_day(&c, "2026-12-22").unwrap() > 0);
        assert_eq!(days(&c).unwrap().iter().map(|d| d.name.as_str()).collect::<Vec<_>>(), ["2026-12-24"]);
        assert!(delete_day(&c, "x").is_err());
        assert!(clear(&c).unwrap() > 0);
        assert!(days(&c).unwrap().is_empty());
    }

    #[test]
    fn the_file_on_disk() {
        let d = std::env::temp_dir().join(format!("omnex-daylog-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let p = d.join("daylog.db");
        {
            let c = open(&p).unwrap();
            seed(&c);
        }
        let c = open(&p).unwrap();
        assert_eq!(days(&c).unwrap().len(), 2, "the log survives a restart");
        drop(c);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn fuzzy_names() {
        let names = vec!["S.T.A.L.K.E.R. 2: Heart of Chornobyl".to_string(), "Valorant".to_string()];
        assert_eq!(best_name(&names, "stalker 2").unwrap(), &names[0]);
        assert_eq!(best_name(&names, "heart chornobyl").unwrap(), &names[0]);
        assert_eq!(best_name(&names, "VALORANT").unwrap(), &names[1]);
        assert!(best_name(&names, "").is_none());
    }
}
