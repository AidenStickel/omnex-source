//! Autonomy reports: one JSON file per event in `<root>\reports\`, written by the scripts and the worker
//! (contract in docs/superpowers/specs/2026-12-28-autonomy.md). Parsing, checking, dedupe and how each
//! kind lands in the Omnex Inbox. No I/O here except the seen-list helpers' callers.

use std::collections::{HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use super::paths::plain_id;

pub const KINDS: &[&str] = &["change", "approval", "problem", "install", "backup", "handoff", "info"];
pub const ACTIONS: &[&str] = &["approve", "decline", "rollback", "open"];
/// Report files bigger than this are skipped (a report is a short note).
pub const MAX_BYTES: u64 = 256 * 1024;
/// How many ids the seen list keeps (newest last).
pub const SEEN_CAP: usize = 5000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Report {
    pub id: String,
    pub at: String,
    pub kind: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub actions: Vec<Action>,
}

impl Report {
    /// Approvals and problems need the owner; everything else is a quiet note.
    pub fn needs_you(&self) -> bool {
        self.kind == "approval" || self.kind == "problem"
    }
    /// Milliseconds since 1970 for sorting (0 when `at` isn't ISO 8601).
    pub fn at_ms(&self) -> i64 {
        chrono::DateTime::parse_from_rfc3339(&self.at).map(|d| d.timestamp_millis()).unwrap_or(0)
    }
}

/// Reads one report. Rejects unknown kinds, bad ids (they become answer file names), empty titles and
/// timestamps that aren't ISO 8601. Long text is cut; unknown action ids are dropped; an approval
/// always gets Approve and Decline.
pub fn parse(text: &str) -> Result<Report, String> {
    let text = text.trim_start_matches('\u{feff}'); // PowerShell 5 writes a BOM with -Encoding UTF8
    let mut r: Report = serde_json::from_str(text).map_err(|e| format!("not a report: {e}"))?;
    if !plain_id(&r.id) { return Err("bad id".into()); }
    if !KINDS.contains(&r.kind.as_str()) { return Err(format!("unknown kind {:?}", r.kind)); }
    if chrono::DateTime::parse_from_rfc3339(&r.at).is_err() { return Err("at is not ISO 8601".into()); }
    r.title = r.title.trim().chars().take(140).collect();
    if r.title.is_empty() { return Err("no title".into()); }
    r.body = r.body.chars().take(20_000).collect();
    r.commit = r.commit.map(|c| c.chars().take(64).collect::<String>()).filter(|c| !c.is_empty());
    r.version = r.version.map(|c| c.chars().take(40).collect::<String>()).filter(|c| !c.is_empty());
    r.actions.retain(|a| ACTIONS.contains(&a.id.as_str()));
    for a in &mut r.actions { a.label = a.label.chars().take(40).collect(); }
    if r.kind == "approval" {
        for (id, label) in [("approve", "Approve"), ("decline", "Decline")] {
            if !r.actions.iter().any(|a| a.id == id) { r.actions.push(Action { id: id.into(), label: label.into() }); }
        }
    }
    Ok(r)
}

/// The Inbox notice for a report: (notification kind, title, body, show on the desktop).
/// Every-change notes are quiet ("auto", Inbox only); approvals and problems are "auto_needs" and pop up.
pub fn notice(r: &Report) -> (&'static str, String, String, bool) {
    let kind = if r.needs_you() { "auto_needs" } else { "auto" };
    let prefix = match r.kind.as_str() {
        "approval" => "Needs your OK: ",
        "problem" => "Problem: ",
        _ => "",
    };
    let mut body = plain_text(&r.body);
    let tail: Vec<String> = [r.version.as_ref().map(|v| format!("v{v}")), r.commit.as_ref().map(|c| c.chars().take(7).collect())].into_iter().flatten().collect();
    if !tail.is_empty() {
        if !body.is_empty() { body.push_str(" · "); }
        body.push_str(&tail.join(" · "));
    }
    (kind, format!("{prefix}{}", r.title), body.chars().take(600).collect(), r.needs_you())
}

/// Markdown to one plain line for a notice (headings, bullets, emphasis and code marks dropped).
pub fn plain_text(md: &str) -> String {
    let lines: Vec<String> = md
        .lines()
        .map(|l| l.trim().trim_start_matches('#').trim_start_matches(['-', '*', '>']).trim().replace("**", "").replace('`', ""))
        .filter(|l| !l.is_empty())
        .collect();
    lines.join(" ")
}

/// The ids already put in the Inbox, oldest first, capped.
#[derive(Debug, Default)]
pub struct Seen {
    order: VecDeque<String>,
    set: HashSet<String>,
}

impl Seen {
    pub fn from_json(text: &str) -> Seen {
        let ids: Vec<String> = serde_json::from_str(text).unwrap_or_default();
        let mut s = Seen::default();
        for id in ids { s.add(&id); }
        s
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.order).unwrap_or_else(|_| "[]".into())
    }
    pub fn has(&self, id: &str) -> bool { self.set.contains(id) }
    #[cfg(test)]
    pub fn len(&self) -> usize { self.order.len() }
    pub fn add(&mut self, id: &str) -> bool {
        if !self.set.insert(id.to_string()) { return false; }
        self.order.push_back(id.to_string());
        while self.order.len() > SEEN_CAP {
            if let Some(old) = self.order.pop_front() { self.set.remove(&old); }
        }
        true
    }
}

/// Which reports go to the Inbox now, oldest first: the ones not seen yet, one per id. On the very first
/// run (`first`), only reports from the last day are sent, so an old folder never floods the Inbox; the
/// rest are marked seen quietly. Returns (to notify, ids to mark seen).
pub fn fresh(mut reports: Vec<Report>, seen: &Seen, first: bool, now_ms: i64) -> (Vec<Report>, Vec<String>) {
    reports.sort_by(|a, b| a.at_ms().cmp(&b.at_ms()).then_with(|| a.id.cmp(&b.id)));
    let mut out = Vec::new();
    let mut mark = Vec::new();
    let mut ids = HashSet::new();
    for r in reports {
        if seen.has(&r.id) || !ids.insert(r.id.clone()) { continue; }
        mark.push(r.id.clone());
        if first && now_ms - r.at_ms() > 86_400_000 { continue; }
        out.push(r);
    }
    (out, mark)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rep(id: &str, kind: &str, at: &str) -> String {
        format!(r###"{{"id":"{id}","at":"{at}","kind":"{kind}","title":"T {id}","body":"## Did\n- **fixed** the `voice`"}}"###)
    }

    #[test]
    fn parses_the_contract() {
        let r = parse(r#"{"id":"chg-1","at":"2026-12-28T03:10:00Z","kind":"change","title":"Fixed the mic","body":"text","commit":"abcdef1234","version":"5.12.1","actions":[{"id":"open","label":"Open"},{"id":"format-c","label":"x"}]}"#).unwrap();
        assert_eq!(r.kind, "change");
        assert_eq!(r.commit.as_deref(), Some("abcdef1234"));
        assert_eq!(r.actions, vec![Action { id: "open".into(), label: "Open".into() }], "unknown actions are dropped");
        assert!(!r.needs_you());
        // A BOM and the offset form of ISO 8601 are fine.
        assert!(parse(&format!("\u{feff}{}", rep("a", "info", "2026-12-28T03:10:00-08:00"))).is_ok());
    }

    #[test]
    fn rejects_bad_reports() {
        assert!(parse("not json").is_err());
        assert!(parse(&rep("x", "party", "2026-12-28T03:10:00Z")).is_err(), "unknown kind");
        assert!(parse(&rep("../evil", "info", "2026-12-28T03:10:00Z")).is_err(), "id with a path");
        assert!(parse(&rep("a b", "info", "2026-12-28T03:10:00Z")).is_err(), "id with a space");
        assert!(parse(&rep("x", "info", "yesterday")).is_err(), "at");
        assert!(parse(r#"{"id":"x","at":"2026-12-28T03:10:00Z","kind":"info","title":"  "}"#).is_err(), "title");
        assert!(parse(r#"{"id":"x","at":"2026-12-28T03:10:00Z","kind":"info"}"#).is_err(), "missing title");
    }

    #[test]
    fn approvals_always_have_both_buttons() {
        let r = parse(&rep("ap-1", "approval", "2026-12-28T03:10:00Z")).unwrap();
        let ids: Vec<&str> = r.actions.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["approve", "decline"]);
        assert!(r.needs_you());
    }

    #[test]
    fn notices_by_kind() {
        let c = parse(&rep("c", "change", "2026-12-28T03:10:00Z")).unwrap();
        let (k, t, b, desk) = notice(&c);
        assert_eq!((k, desk), ("auto", false), "every-change notes are quiet");
        assert_eq!(t, "T c");
        assert_eq!(b, "Did fixed the voice", "markdown becomes one plain line");
        let p = parse(&rep("p", "problem", "2026-12-28T03:10:00Z")).unwrap();
        let (k, t, _, desk) = notice(&p);
        assert_eq!((k, desk), ("auto_needs", true));
        assert!(t.starts_with("Problem: "));
        let mut a = parse(&rep("a", "approval", "2026-12-28T03:10:00Z")).unwrap();
        a.version = Some("5.13.0".into());
        a.commit = Some("0123456789".into());
        let (k, t, b, _) = notice(&a);
        assert_eq!(k, "auto_needs");
        assert!(t.starts_with("Needs your OK: "));
        assert!(b.ends_with("v5.13.0 · 0123456"), "{b}");
    }

    #[test]
    fn dedupes_and_orders() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-12-28T12:00:00Z").unwrap().timestamp_millis();
        let list = vec![
            parse(&rep("b", "change", "2026-12-28T11:00:00Z")).unwrap(),
            parse(&rep("a", "change", "2026-12-28T10:00:00Z")).unwrap(),
            parse(&rep("a", "change", "2026-12-28T10:30:00Z")).unwrap(),
            parse(&rep("old", "change", "2026-12-20T10:00:00Z")).unwrap(),
        ];
        let mut seen = Seen::default();
        let (out, mark) = fresh(list.clone(), &seen, false, now);
        assert_eq!(out.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["old", "a", "b"], "oldest first, one per id");
        for id in &mark { seen.add(id); }
        let (out, mark) = fresh(list.clone(), &seen, false, now);
        assert!(out.is_empty() && mark.is_empty(), "nothing twice");
        // First run: only the last day is sent, the rest is marked seen.
        let (out, mark) = fresh(list, &Seen::default(), true, now);
        assert_eq!(out.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        assert!(mark.contains(&"old".to_string()));
    }

    #[test]
    fn seen_list_round_trips_and_caps() {
        let mut s = Seen::default();
        assert!(s.add("x"));
        assert!(!s.add("x"));
        let back = Seen::from_json(&s.to_json());
        assert!(back.has("x"));
        assert_eq!(Seen::from_json("garbage").len(), 0);
        let mut big = Seen::default();
        for i in 0..SEEN_CAP + 10 { big.add(&format!("id{i}")); }
        assert_eq!(big.len(), SEEN_CAP);
        assert!(!big.has("id0") && big.has(&format!("id{}", SEEN_CAP + 9)));
    }
}
