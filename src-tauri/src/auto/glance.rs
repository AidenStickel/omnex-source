//! Autonomy widget (owner, 2026-12-28): the small reading the floating "Automation" widget shows every ~3 s while
//! it is open. Cheap file work only: the STOP file (and why it is there), `WAIT-BASELINE`, `status.json`, the newest
//! backup's name, and a summary of the reports (the last 3, open approvals, a problem) that is cached until the
//! reports or answers folder changes (or a minute passes), so the widget never re-reads 600 reports every 3 s.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use serde_json::Value;

use super::files;
use super::paths::Roots;

/// Written by `scripts\auto\baseline-omnex.ps1`'s caller: the worker waits until the golden baseline is taken.
pub const WAIT_BASELINE: &str = "WAIT-BASELINE";
const STOP_MAX: u64 = 16 * 1024;
const CACHE_TTL: Duration = Duration::from_secs(60);

/// Why the STOP file is there: `reason` ("owner", "handoff", … lower case; None when Omnex wrote it with `by`).
#[derive(Debug, Default, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StopInfo {
    pub reason: Option<String>,
    pub at: Option<String>,
    pub by: Option<String>,
    /// The weekly usage `handoff-check.ps1` saw (`weeklyPct`).
    pub weekly_pct: Option<f64>,
}

/// Reads a STOP file's text: a JSON object (`reason`, `at`, `by`, `weeklyPct`) or plain text (first line = reason).
pub fn stop_info(text: &str) -> StopInfo {
    let t = text.trim_start_matches('\u{feff}').trim();
    let short = |s: &str| -> Option<String> {
        let s = s.trim();
        (!s.is_empty()).then(|| s.chars().take(60).collect::<String>())
    };
    if let Ok(Value::Object(m)) = serde_json::from_str::<Value>(t) {
        let s = |k: &str| m.get(k).and_then(|v| v.as_str()).and_then(short);
        return StopInfo { reason: s("reason").map(|r| r.to_lowercase()), at: s("at"), by: s("by"), weekly_pct: m.get("weeklyPct").and_then(|v| v.as_f64()) };
    }
    StopInfo { reason: t.lines().next().and_then(short).map(|r| r.to_lowercase()), ..Default::default() }
}

/// One report, short.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Brief {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub at: String,
}

/// What the reports say, for the widget.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Summary {
    /// The newest 3, newest first.
    pub recent: Vec<Brief>,
    /// Approvals with no answer yet.
    pub approvals: usize,
    /// The newest report when it is a problem.
    pub problem: Option<Brief>,
}

/// Sums up reports (any order; duplicates by id count once) against the answers folder.
pub fn summarize(mut list: Vec<super::report::Report>, answers: &Path) -> Summary {
    list.sort_by_key(|x| std::cmp::Reverse(x.at_ms()));
    let mut ids = std::collections::HashSet::new();
    list.retain(|x| ids.insert(x.id.clone()));
    let brief = |r: &super::report::Report| Brief { id: r.id.clone(), kind: r.kind.clone(), title: r.title.clone(), at: r.at.clone() };
    Summary {
        recent: list.iter().take(3).map(brief).collect(),
        approvals: list.iter().filter(|r| r.kind == "approval" && files::answer_of(answers, &r.id).is_none()).count(),
        problem: list.first().filter(|r| r.kind == "problem").map(brief),
    }
}

/// The newest snapshot folder's name in the backups folder (names start `YYYY-MM-DD_HHMM`; `.partial-*` skipped).
pub fn newest_backup(dir: &Path) -> Option<String> {
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| !n.starts_with('.'))
        .max()
}

type Key = (PathBuf, Option<SystemTime>, Option<SystemTime>);
static CACHE: Mutex<Option<(Key, Instant, Summary)>> = Mutex::new(None);

fn mtime(p: &Path) -> Option<SystemTime> {
    fs::metadata(p).and_then(|m| m.modified()).ok()
}

/// The reports summary, re-read only when the reports or answers folder changed or a minute passed.
fn summary(r: &Roots) -> Summary {
    let (rep, ans) = (r.reports(), r.answers());
    let key: Key = (rep.clone(), mtime(&rep), mtime(&ans));
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((k, when, s)) = c.as_ref()
        && *k == key
        && when.elapsed() < CACHE_TTL
    {
        return s.clone();
    }
    let s = summarize(files::read_reports(&rep), &ans);
    *c = Some((key, Instant::now(), s.clone()));
    s
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Glance {
    pub root_found: bool,
    pub stopped: bool,
    pub stop: Option<StopInfo>,
    pub wait_baseline: bool,
    pub status: Option<Value>,
    #[serde(flatten)]
    pub summary: Summary,
    pub backup: Option<String>,
}

pub fn glance(r: &Roots) -> Glance {
    let stop_file = r.stop_file();
    let stop = fs::metadata(&stop_file).ok().filter(|m| m.is_file()).map(|m| {
        if m.len() > STOP_MAX { return StopInfo::default(); }
        stop_info(&fs::read_to_string(&stop_file).unwrap_or_default())
    });
    Glance {
        root_found: r.root.is_dir(),
        stopped: stop.is_some(),
        stop,
        wait_baseline: r.root.join(WAIT_BASELINE).exists(),
        status: files::small_json(&r.status()),
        summary: summary(r),
        backup: newest_backup(&r.backups),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auto::paths;

    #[test]
    fn stop_reasons() {
        assert_eq!(stop_info(r#"{"at":"t","by":"voice"}"#), StopInfo { reason: None, at: Some("t".into()), by: Some("voice".into()), weekly_pct: None });
        let h = stop_info("\u{feff}{ \"reason\": \"Handoff\", \"at\": \"t\", \"weeklyPct\": 95.4 }");
        assert_eq!((h.reason.as_deref(), h.weekly_pct), (Some("handoff"), Some(95.4)));
        assert_eq!(stop_info("owner\nmore text").reason.as_deref(), Some("owner"), "plain text: the first line");
        assert_eq!(stop_info("").reason, None);
        assert_eq!(stop_info(&"x".repeat(500)).reason.map(|r| r.len()), Some(60));
        assert_eq!(stop_info("[1,2]").reason.as_deref(), Some("[1,2]"), "a JSON non-object is plain text");
    }

    #[test]
    fn glance_reads_the_files() {
        let root = std::env::temp_dir().join(format!("omnex-auto-glance-{}", uuid::Uuid::new_v4()));
        let backups = root.join("backups");
        let rep = root.join("reports");
        fs::create_dir_all(&rep).unwrap();
        for n in ["2026-12-27_0300_5.12.0_daily", "2026-12-28_0300_5.12.1_pre-install", ".partial-2026-12-29_0000_x"] { fs::create_dir_all(backups.join(n)).unwrap(); }
        let w = |n: &str, kind: &str, at: &str| fs::write(rep.join(format!("{n}.json")), format!(r#"{{"id":"{n}","at":"{at}","kind":"{kind}","title":"T {n}"}}"#)).unwrap();
        w("c1", "change", "2026-12-28T01:00:00Z");
        w("ap1", "approval", "2026-12-28T02:00:00Z");
        w("ap2", "approval", "2026-12-28T03:00:00Z");
        w("p1", "problem", "2026-12-28T04:00:00Z");
        files::write_answer(&root.join("answers"), "ap1", "approve", "t").unwrap();
        let r = Roots::from_settings(|k| match k { paths::ROOT_KEY => Some(root.display().to_string()), paths::BACKUPS_KEY => Some(backups.display().to_string()), _ => None });
        let g = glance(&r);
        assert!(g.root_found && !g.stopped && !g.wait_baseline && g.status.is_none());
        assert_eq!(g.summary.recent.iter().map(|b| b.id.as_str()).collect::<Vec<_>>(), ["p1", "ap2", "ap1"]);
        assert_eq!(g.summary.approvals, 1);
        assert_eq!(g.summary.problem.as_ref().map(|b| b.title.as_str()), Some("T p1"));
        assert_eq!(g.backup.as_deref(), Some("2026-12-28_0300_5.12.1_pre-install"), "newest by name, partial skipped");

        fs::write(root.join("STOP"), r#"{"reason":"handoff","at":"t","weeklyPct":95}"#).unwrap();
        fs::write(root.join(WAIT_BASELINE), "").unwrap();
        fs::write(root.join("status.json"), r#"{"state":"handoff","since":"t"}"#).unwrap();
        w("i1", "install", "2026-12-28T05:00:00Z");
        let g = glance(&r);
        assert!(g.stopped && g.wait_baseline);
        assert_eq!(g.stop.as_ref().and_then(|s| s.reason.as_deref()), Some("handoff"));
        assert_eq!(g.status.as_ref().map(|s| s["state"].clone()), Some(Value::from("handoff")));
        assert_eq!(g.summary.problem, None, "a newer report clears the problem");
        let v = serde_json::to_value(&g).unwrap();
        assert!(v["recent"].is_array() && v["approvals"].is_number(), "the summary sits at the top level");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn missing_folders_are_quiet() {
        let root = std::env::temp_dir().join(format!("omnex-auto-glance-none-{}", uuid::Uuid::new_v4()));
        let r = Roots::from_settings(|k| match k { paths::ROOT_KEY | paths::BACKUPS_KEY => Some(root.display().to_string()), _ => None });
        let g = glance(&r);
        assert!(!g.root_found && !g.stopped && g.backup.is_none() && g.summary.recent.is_empty());
    }
}
