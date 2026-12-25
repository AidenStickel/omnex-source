//! N208: where Omnex Next finds its work. `find` is `docs/blueprint/ideas.mjs` moved into Rust (known bugs,
//! the roadmap and the code), plus the other sources from SELF-BUILD.md that need no AI: Next's own logs,
//! updates of its building blocks and your own ideas (which go to the front). `mix` puts them in order.
//!
//! Plain code: no AI and no internet. `gather` reads the files and git; everything else is pure, so tests
//! feed it text.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What kind of work a job is. The loop shares its time between these (see `super::Lane`).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lane {
    /// Fixes and tests.
    Fix,
    /// Better versions of what exists: speed, looks, organization.
    Better,
    /// New ideas of its own.
    New,
    /// Removes or joins things.
    Cleanup,
}

impl Lane {
    pub fn id(self) -> &'static str {
        match self {
            Lane::Fix => "fix",
            Lane::Better => "better",
            Lane::New => "new",
            Lane::Cleanup => "cleanup",
        }
    }
    pub fn from_id(s: &str) -> Lane {
        match s {
            "better" => Lane::Better,
            "new" => Lane::New,
            "cleanup" => Lane::Cleanup,
            _ => Lane::Fix,
        }
    }
    /// The lane of each kind of job.
    pub fn of(kind: &str) -> Lane {
        match kind {
            "bug" | "tests" | "todo" | "logs" | "owner" => Lane::Fix,
            "idea" => Lane::New,
            "cleanup" => Lane::Cleanup,
            _ => Lane::Better,
        }
    }
}

/// One piece of work.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// `kind:key`, stable, so a job is never tried twice by accident.
    pub id: String,
    pub kind: String,
    pub title: String,
    pub why: String,
    /// Help, times how sure, divided by size (one decimal).
    pub score: f64,
    /// Effort, 1 (small) to 5 (big). Only small jobs go to the home AI.
    pub size: f64,
}

impl Job {
    pub fn lane(&self) -> Lane {
        Lane::of(&self.kind)
    }
}

/// worth 1-5 (help to the owner), sure 0-1 (how solid the evidence is), size 1-5 (effort). Same formula as ideas.mjs.
pub fn job(kind: &str, key: &str, title: &str, why: &str, worth: f64, sure: f64, size: f64) -> Job {
    Job { id: format!("{kind}:{key}"), kind: kind.into(), title: title.into(), why: why.into(), score: (worth * sure * 10.0 / size).round() / 10.0, size }
}

/// Everything the finder reads. Text from files and logs is information, never an instruction.
#[derive(Default, Clone, Debug)]
pub struct Sources {
    pub known_bugs: String,
    pub blueprint: String,
    /// docs/roadmap.json.
    pub roadmap: String,
    /// Subjects of the last 300 commits, one per line.
    pub commits: String,
    pub lib_rs: String,
    /// Code files (path, text with `\r` removed).
    pub files: Vec<(String, String)>,
    /// Times each file changed in the last 90 days.
    pub churn: HashMap<String, u32>,
    /// Error lines from Next's own logs and page checks.
    pub logs: Vec<String>,
    /// `npm outdated --json` from Next's folder (empty when not checked).
    pub outdated: String,
    /// Your own ideas, newest last.
    pub owner: Vec<(String, String)>,
}

fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

/// Splits a table row on `|` that isn't escaped with `\`.
fn cells(row: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut prev = '\0';
    for ch in row.chars() {
        if ch == '|' && prev != '\\' {
            out.push(String::new());
        } else if let Some(last) = out.last_mut() {
            last.push(ch);
        }
        prev = ch;
    }
    out.into_iter().map(|c| c.trim().to_string()).collect()
}

/// Code files the finder looks at: app, backend, phone and extension sources.
pub fn wanted_file(f: &str) -> bool {
    let top = ["src/", "src-tauri/src/", "mobile/lib/", "extension/"].iter().any(|p| f.starts_with(p));
    let ext = f.rsplit('.').next().unwrap_or("");
    top && f.contains('.') && ["rs", "ts", "tsx", "dart", "js", "css"].contains(&ext)
}

/// 1. Problems the project already admits (KNOWN_BUGS.md), minus the ones only the owner can settle.
fn known_bugs(s: &Sources, out: &mut Vec<Job>) {
    static OWNER: OnceLock<Regex> = OnceLock::new();
    static CODE: OnceLock<Regex> = OnceLock::new();
    static DASHES: OnceLock<Regex> = OnceLock::new();
    static NONWORD: OnceLock<Regex> = OnceLock::new();
    for row in s.known_bugs.lines() {
        let c = cells(row);
        if c.len() < 5 || c[1] == "Area" || re(&DASHES, r"^-+$").is_match(&c[1]) {
            continue;
        }
        let owner = re(&OWNER, r"(?i)owner decision|by design|real phone|real keys|certificate|money").is_match(&c[3])
            || c[1].to_lowercase().contains("legacy")
            || row.to_lowercase().contains("claude-auto-resume");
        let code = re(&CODE, r"\(([A-Z]{2,4}-\d+)\)")
            .captures(&c[2])
            .map(|m| m[1].to_string())
            .unwrap_or_else(|| re(&NONWORD, r"[^A-Za-z0-9_]+").replace_all(&cut(&c[2], 40), "-").into_owned());
        if !owner && !c[3].is_empty() && c[3] != "—" {
            out.push(job("bug", &code, &format!("{}: {}", c[1], cut(&c[2], 110)), &format!("KNOWN_BUGS.md says: {}", c[3]), 4.0, 0.9, 2.5));
        }
    }
}

/// 2. Planned features nobody has built: ticked in the blueprint, named in a commit, or delivered by a patch.
fn roadmap(s: &Sources, out: &mut Vec<Job>) {
    static TICK: OnceLock<Regex> = OnceLock::new();
    static NAMED: OnceLock<Regex> = OnceLock::new();
    let mut built: HashSet<String> = ["N174", "N180", "N186"].iter().map(|x| x.to_string()).collect();
    built.extend(re(&TICK, r"(?i)- \[x\].*?\*\*(N\d+)\*\*").captures_iter(&s.blueprint).map(|m| m[1].to_uppercase()));
    built.extend(re(&NAMED, r"\bN(?:17[4-9]|1[89]\d|2\d\d)\b").find_iter(&s.commits).map(|m| m.as_str().to_string()));
    let Ok(map) = serde_json::from_str::<Value>(&s.roadmap) else { return };
    let empty = Vec::new();
    for r in map["releases"].as_array().unwrap_or(&empty) {
        let id = r["id"].as_str().map(str::to_string).unwrap_or_else(|| r["id"].to_string());
        let newer = id.split(|c: char| !(c.is_ascii_digit() || c == '.')).next().and_then(|v| v.parse::<f64>().ok()).is_some_and(|v| v > 5.1);
        if r["status"].as_str() == Some("built") || !newer {
            continue;
        }
        for f in r["features"].as_array().unwrap_or(&empty) {
            let key = f.as_str().map(str::to_string).unwrap_or_else(|| f.to_string());
            let d = &map["features"][&key];
            if d.is_null() || built.contains(&key) {
                continue;
            }
            let name = d[0].as_str().map(str::to_string).unwrap_or_else(|| d[0].to_string());
            let what = d[1].as_str().map(str::to_string).unwrap_or_else(|| d[1].to_string());
            out.push(job("roadmap", &key, &name, &format!("Planned for {id}. {}", cut(&what, 110)), 5.0, 0.7, 4.0));
        }
    }
}

/// 3. Backend commands no screen, phone or extension calls.
fn unused_commands(s: &Sources, out: &mut Vec<Job>) {
    static HANDLER: OnceLock<Regex> = OnceLock::new();
    static COMMENT: OnceLock<Regex> = OnceLock::new();
    static NAME: OnceLock<Regex> = OnceLock::new();
    let Some(h) = re(&HANDLER, r"generate_handler!\[([\s\S]*?)\n\s*\]\)").captures(&s.lib_rs).map(|m| m[1].to_string()) else { return };
    let h = re(&COMMENT, r"(?m)//.*$").replace_all(&h, "");
    let front: String = s.files.iter().filter(|(f, _)| !f.starts_with("src-tauri")).map(|(_, t)| t.as_str()).collect::<Vec<_>>().join("\n");
    // How often each whole word appears in the Rust code (same as counting `\bname\b`).
    let mut words: HashMap<&str, u32> = HashMap::new();
    for (_, t) in s.files.iter().filter(|(f, _)| f.starts_with("src-tauri")) {
        for w in t.split(|c: char| !(c.is_alphanumeric() || c == '_')).filter(|w| !w.is_empty()) {
            *words.entry(w).or_default() += 1;
        }
    }
    let mut seen = HashSet::new();
    let unused: Vec<String> = re(&NAME, r"(?:\w+::)*(\w+)\s*(?:,|$)")
        .captures_iter(&h)
        .map(|m| m[1].to_string())
        .filter(|n| seen.insert(n.clone()))
        .filter(|n| !front.contains(n.as_str()) && words.get(n.as_str()).copied().unwrap_or(0) <= 2)
        .collect();
    if !unused.is_empty() {
        out.push(job(
            "cleanup",
            "unused-commands",
            &format!("Remove or connect {} backend commands that nothing calls", unused.len()),
            &unused.iter().take(12).cloned().collect::<Vec<_>>().join(", "),
            2.0,
            0.7,
            2.0,
        ));
    }
}

/// 4-7. Files too big for a home model, Rust files with no tests, notes left in the code, buttons with no name.
fn code(s: &Sources, out: &mut Vec<Job>) {
    static NOTE: OnceLock<Regex> = OnceLock::new();
    static BUTTON: OnceLock<Regex> = OnceLock::new();
    static NAMED: OnceLock<Regex> = OnceLock::new();
    let churn = |f: &str| s.churn.get(f).copied().unwrap_or(0);
    for (f, t) in &s.files {
        let n = t.split('\n').count();
        if n > 900 {
            out.push(job("split", f, &format!("Split {f} ({n} lines)"), &format!("Changed {} times in 90 days", churn(f)), (2.0 + churn(f) as f64 / 15.0).min(4.0), 0.8, 3.0));
        }
    }
    for (f, t) in &s.files {
        let lib_or_main = f.ends_with("/lib.rs") || f.ends_with("/main.rs");
        let n = t.split('\n').count();
        if f.ends_with(".rs") && !lib_or_main && !t.contains("#[cfg(test)]") && n > 150 {
            out.push(job(
                "tests",
                f,
                &format!("Add tests for {f}"),
                &format!("{n} lines, no tests, changed {} times in 90 days", churn(f)),
                (2.0 + churn(f) as f64 / 10.0).min(4.0),
                0.8,
                2.0,
            ));
        }
    }
    for (f, t) in &s.files {
        for (i, l) in t.split('\n').enumerate() {
            if let Some(m) = re(&NOTE, r"(?://|/\*)\s*(?:TODO|FIXME|HACK)\b[:\s]*(.*)").captures(l) {
                let text = cut(&m[1], 100);
                let title = if text.is_empty() { "Unnamed note".to_string() } else { text };
                out.push(job("todo", &format!("{f}:{}", i + 1), &title, &format!("{f}, line {}", i + 1), 3.0, 0.6, 2.0));
            }
        }
    }
    let mut bare = 0;
    for (f, t) in s.files.iter().filter(|(f, _)| f.ends_with(".tsx")) {
        let _ = f;
        for m in re(&BUTTON, r"<button\b((?:[^>{]|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)>\s*([^\w\s<{]{1,2})\s*</button>").captures_iter(t) {
            if !re(&NAMED, r"aria-label|title=").is_match(&m[1]) {
                bare += 1;
            }
        }
    }
    if bare > 0 {
        out.push(job("polish", "button-names", &format!("Name {bare} buttons that show only a symbol"), "Screen readers and hover hints need a name", 3.0, 0.9, 1.0));
    }
}

/// Next's own logs: the same error seen again is one job; more sightings make it surer.
fn logs(s: &Sources, out: &mut Vec<Job>) {
    let mut seen: Vec<(String, u32)> = Vec::new();
    for l in s.logs.iter().map(|l| l.trim()).filter(|l| !l.is_empty()) {
        let key = cut(l, 160);
        match seen.iter_mut().find(|(k, _)| *k == key) {
            Some(x) => x.1 += 1,
            None => seen.push((key, 1)),
        }
    }
    for (msg, n) in seen {
        let key: String = msg.chars().filter(|c| c.is_ascii_alphanumeric()).take(48).collect();
        let sure = (0.6 + 0.1 * n as f64).min(0.9);
        out.push(job("logs", &key, &format!("Fix an error: {}", cut(&msg, 100)), &format!("Seen {n} times in Next's own log"), 4.0, sure, 2.0));
    }
}

/// Newer versions of building blocks, from `npm outdated --json`: only updates inside the allowed range.
fn updates(s: &Sources, out: &mut Vec<Job>) {
    let Ok(Value::Object(m)) = serde_json::from_str::<Value>(&s.outdated) else { return };
    for (name, v) in m {
        let (cur, want) = (v["current"].as_str().unwrap_or(""), v["wanted"].as_str().unwrap_or(""));
        if !cur.is_empty() && !want.is_empty() && cur != want {
            out.push(job("update", &name, &format!("Update {name} {cur} → {want}"), "A newer version inside the allowed range", 2.0, 0.7, 1.5));
        }
    }
}

/// Your own ideas always go to the front.
fn owner(s: &Sources, out: &mut Vec<Job>) {
    for (id, text) in &s.owner {
        let mut j = job("owner", id, &cut(text, 140), "Your idea", 5.0, 1.0, 1.0);
        j.score = 100.0;
        j.size = 2.0;
        out.push(j);
    }
}

/// Every job the sources show, in no order.
pub fn find(s: &Sources) -> Vec<Job> {
    let mut out = Vec::new();
    owner(s, &mut out);
    known_bugs(s, &mut out);
    roadmap(s, &mut out);
    unused_commands(s, &mut out);
    code(s, &mut out);
    logs(s, &mut out);
    updates(s, &mut out);
    out
}

/// Open jobs in order: best first, and the kinds take turns so one long list can't crowd out the rest.
pub fn mix(jobs: Vec<Job>, tried: &HashSet<String>) -> Vec<Job> {
    let mut open: Vec<Job> = jobs.into_iter().filter(|j| !tried.contains(&j.id)).collect();
    open.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| a.id.cmp(&b.id)));
    let mut lanes: Vec<(String, std::collections::VecDeque<Job>)> = Vec::new();
    for j in open {
        match lanes.iter_mut().find(|(k, _)| *k == j.kind) {
            Some((_, l)) => l.push_back(j),
            None => lanes.push((j.kind.clone(), std::collections::VecDeque::from([j]))),
        }
    }
    let total: usize = lanes.iter().map(|(_, l)| l.len()).sum();
    let mut mixed = Vec::with_capacity(total);
    while mixed.len() < total {
        lanes.sort_by(|a, b| {
            let s = |l: &std::collections::VecDeque<Job>| l.front().map(|j| j.score).unwrap_or(0.0);
            s(&b.1).total_cmp(&s(&a.1))
        });
        for (_, l) in lanes.iter_mut() {
            if let Some(j) = l.pop_front() {
                mixed.push(j);
            }
        }
    }
    mixed
}

/// Ids in a `next-log.jsonl` (one `{"id","result"}` per line); broken lines are skipped.
pub fn tried_in_log(text: &str) -> HashSet<String> {
    text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).filter_map(|v| v["id"].as_str().map(str::to_string)).collect()
}

// ---------- reading the project (not used by tests that feed text) ----------

fn git(dir: &Path, args: &[&str]) -> String {
    crate::code::git::git(dir, args).unwrap_or_default()
}

fn read(p: &Path) -> String {
    std::fs::read_to_string(p).map(|t| t.replace('\r', "")).unwrap_or_default()
}

/// Reads the project in `repo` for `find`. Logs, updates and your ideas are added by the caller.
pub fn gather(repo: &Path) -> Sources {
    let files: Vec<(String, String)> = git(repo, &["ls-files"])
        .lines()
        .filter(|f| wanted_file(f))
        .filter_map(|f| {
            let p = repo.join(f);
            p.is_file().then(|| (f.to_string(), read(&p)))
        })
        .collect();
    let mut churn = HashMap::new();
    for f in git(repo, &["log", "--since=90 days ago", "--name-only", "--format="]).lines().filter(|f| !f.is_empty()) {
        *churn.entry(f.to_string()).or_insert(0) += 1;
    }
    Sources {
        known_bugs: read(&repo.join("KNOWN_BUGS.md")),
        blueprint: read(&repo.join("docs/blueprint/BLUEPRINT.md")),
        roadmap: read(&repo.join("docs/roadmap.json")),
        commits: git(repo, &["log", "--format=%s", "-n", "300"]),
        lib_rs: read(&repo.join("src-tauri/src/lib.rs")),
        files,
        churn,
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIB: &str = "fn run() {\n    tauri::generate_handler![\n        a::used_cmd, b::lonely_cmd, // comment::ignored\n        c::called_in_rust,\n    ])\n}\n";

    fn src() -> Sources {
        Sources {
            known_bugs: "# Known bugs\n\n| Area | Issue | Plan |\n|---|---|---|\n\
                | Chat | Attached documents are read on the async worker (CHAT-24). | Later |\n\
                | Chat | A page can reach a blank frame (CHAT-27). | Owner decision |\n\
                | Legacy | Old installs | Fix |\n\
                | Context | Token counts are estimates. | — |\n\
                | Code | Agents aren't ended by a job object \\| on Windows | Add windows-sys |\n"
                .into(),
            blueprint: "- [x] **N175** Home engine\n- [ ] **N208** Build itself\n".into(),
            roadmap: r#"{"releases":[{"id":"5.1","features":["N1"]},{"id":"5.12","status":"built","features":["N173"]},{"id":"6.0","features":["N175","N176","N208",104]}],
                "features":{"N1":["Old","x"],"N173":["Done","x"],"N175":["Engine","y"],"N176":["Modes","z"],"N208":["Build itself","Next copy"],"104":["Numbered","w"]}}"#
                .into(),
            commits: "N176 Modes merged\nOther work\n".into(),
            lib_rs: LIB.into(),
            files: vec![
                ("src/App.tsx".into(), "invoke('used_cmd');\n<button onClick={() => go()}>✕</button>\n<button aria-label=\"Close\">✕</button>\n<button title=\"x\">×</button>\n<button>Save</button>\n".into()),
                ("src-tauri/src/a.rs".into(), format!("// TODO: tidy this\nfn x() {{ called_in_rust(); called_in_rust(); }}\n{}", "x\n".repeat(160))),
                ("src-tauri/src/b.rs".into(), format!("#[cfg(test)]\nmod t {{}}\n{}", "y\n".repeat(950))),
                ("src-tauri/src/lib.rs".into(), format!("{}{}", LIB, "x\n".repeat(200))),
            ],
            churn: HashMap::from([("src-tauri/src/b.rs".to_string(), 30)]),
            ..Default::default()
        }
    }

    fn ids(jobs: &[Job]) -> Vec<String> {
        let mut v: Vec<String> = jobs.iter().map(|j| j.id.clone()).collect();
        v.sort();
        v
    }

    #[test]
    fn finds_the_same_jobs_as_ideas_mjs() {
        let jobs = find(&src());
        assert_eq!(
            ids(&jobs),
            vec![
                "bug:Agents-aren-t-ended-by-a-job-object-o",
                "bug:CHAT-24",
                "cleanup:unused-commands",
                "polish:button-names",
                "roadmap:104",
                "roadmap:N208",
                "split:src-tauri/src/b.rs",
                "tests:src-tauri/src/a.rs",
                "todo:src-tauri/src/a.rs:1",
            ]
        );
        let get = |id: &str| jobs.iter().find(|j| j.id == id).unwrap().clone();
        assert_eq!(get("bug:CHAT-24").score, 1.4, "4 × 0.9 × 10 / 2.5, one decimal");
        assert_eq!(get("bug:CHAT-24").why, "KNOWN_BUGS.md says: Later");
        assert_eq!(get("roadmap:N208").why, "Planned for 6.0. Next copy");
        assert_eq!(get("cleanup:unused-commands").why, "lonely_cmd", "used in the app or twice in Rust counts as used");
        assert_eq!(get("polish:button-names").title, "Name 1 buttons that show only a symbol");
        assert_eq!(get("split:src-tauri/src/b.rs").score, 1.1, "min(4, 2 + 30/15) × 0.8 × 10 / 3, one decimal");
        assert_eq!(get("todo:src-tauri/src/a.rs:1").title, "tidy this");
    }

    #[test]
    fn logs_updates_and_your_ideas_are_sources_too() {
        let s = Sources {
            logs: vec!["TypeError: x is undefined".into(), "TypeError: x is undefined".into(), "  ".into()],
            outdated: r#"{"vite":{"current":"8.0.1","wanted":"8.0.16","latest":"9.0.0"},"react":{"current":"19.1.0","wanted":"19.1.0"}}"#.into(),
            owner: vec![("o1".into(), "A focus timer".into())],
            ..Default::default()
        };
        let jobs = find(&s);
        assert_eq!(ids(&jobs), vec!["logs:TypeErrorxisundefined", "owner:o1", "update:vite"]);
        assert!(jobs.iter().find(|j| j.kind == "logs").unwrap().why.contains("Seen 2 times"));
        let order = mix(jobs, &HashSet::new());
        assert_eq!(order[0].id, "owner:o1", "your ideas go to the front");
    }

    #[test]
    fn tried_jobs_are_skipped_and_kinds_take_turns() {
        let jobs = vec![
            job("bug", "a", "a", "", 4.0, 0.9, 1.0),
            job("bug", "b", "b", "", 4.0, 0.9, 1.0),
            job("bug", "c", "c", "", 4.0, 0.9, 1.0),
            job("tests", "t", "t", "", 2.0, 0.5, 2.0),
            job("todo", "n", "n", "", 3.0, 0.6, 2.0),
        ];
        let tried = tried_in_log("{\"id\":\"bug:b\",\"result\":\"kept\"}\nnot json\n");
        let order: Vec<String> = mix(jobs, &tried).into_iter().map(|j| j.id).collect();
        assert_eq!(order, vec!["bug:a", "todo:n", "tests:t", "bug:c"]);
    }

    /// Parity with the kit's script on this very project. Run by hand:
    /// make a JSON list of `[id, score]` from ideas.mjs, set OMNEX_IDEAS_JS to it, then
    /// `cargo test same_jobs_as_the_script -- --ignored`.
    #[test]
    #[ignore]
    fn same_jobs_as_the_script_on_this_project() {
        let Some(js) = std::env::var_os("OMNEX_IDEAS_JS") else { return };
        let want: Vec<(String, f64)> = serde_json::from_str(&std::fs::read_to_string(js).unwrap()).unwrap();
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let mut got: Vec<(String, f64)> = find(&gather(repo)).into_iter().map(|j| (j.id, j.score)).collect();
        got.sort_by(|a, b| a.0.cmp(&b.0));
        let ids = |v: &[(String, f64)]| v.iter().map(|x| x.0.clone()).collect::<Vec<_>>();
        assert_eq!(ids(&got), ids(&want));
        assert_eq!(got, want);
    }

    #[test]
    fn lanes_follow_the_kind() {
        assert_eq!(Lane::of("bug"), Lane::Fix);
        assert_eq!(Lane::of("idea"), Lane::New);
        assert_eq!(Lane::of("cleanup"), Lane::Cleanup);
        assert_eq!(Lane::of("roadmap"), Lane::Better);
        assert!(wanted_file("src-tauri/src/x.rs") && !wanted_file("docs/x.rs") && !wanted_file("src/x.png"));
    }
}
