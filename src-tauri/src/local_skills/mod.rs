//! Local AI skills: GitHub / Claude-style Agent Skills (folders with SKILL.md) for Omnex's own local
//! models, in AI Chat, the companion, the Code page and Automation.
//!
//! Skills come from Omnex's folder (app data `skills/`: the store, GitHub links, the starter pack and the
//! owner's own skills) and, read-only, from Claude Code's, Codex's and Pi's folders. A local model sees only
//! names and descriptions until a skill is used (`/skill-name`, a match, or the model answering
//! `USE SKILL: name`); then the full SKILL.md (or its short version) loads, and extra files load on demand.
//! Scripts ask first and run in `Documents\Omnex\Skills\<skill>\<stamp>\work` (see `plan.rs`).

pub(crate) mod parse;
pub(crate) mod plan;
pub(crate) mod store;
mod cmds;
mod pdf;
pub(crate) mod runner;
mod tools;
#[cfg(test)]
mod tests_parse;

pub use cmds::*;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;

use parse::{Found, Meta, Weight};
use store::{RunRec, State};

struct Dirs {
    data: PathBuf,
    docs: PathBuf,
}

static DIRS: OnceLock<Dirs> = OnceLock::new();
static LOCK: Mutex<()> = Mutex::new(());

/// Remembers the data and Documents folders (called once at start-up).
pub fn init(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Ok(data) = crate::versions::data_dir(app.path()) else { return };
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default();
    let docs = app.path().document_dir().unwrap_or_else(|_| home.join("Documents"));
    let _ = DIRS.set(Dirs { data, docs });
    if let Some(d) = omnex_dir() {
        let _ = std::fs::create_dir_all(d);
    }
}

fn data_dir() -> Option<PathBuf> {
    DIRS.get().map(|d| d.data.clone())
}

/// Omnex's own skills folder (app data `skills/`).
pub fn omnex_dir() -> Option<PathBuf> {
    data_dir().map(|d| d.join("skills"))
}

#[cfg(test)]
pub(crate) fn tools_on_path(p: &str) -> bool {
    tools::on_path(p)
}

pub(crate) fn docs_dir() -> PathBuf {
    DIRS.get().map(|d| d.docs.clone()).unwrap_or_else(std::env::temp_dir)
}

fn state_dir() -> PathBuf {
    data_dir().unwrap_or_else(std::env::temp_dir).join("skills-state")
}

/// Marks a folder in Omnex's skills folder as one of the owner's own skills.
pub const OWN: &str = ".omnex-own";
/// Marks a starter-pack skill.
pub const STARTER: &str = ".omnex-starter";

pub fn state() -> State {
    store::load(&state_dir().join("state.json"))
}

pub fn update_state<R>(f: impl FnOnce(&mut State) -> R) -> R {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut st = state();
    let r = f(&mut st);
    let _ = store::save(&state_dir().join("state.json"), &st);
    r
}

pub fn runs() -> Vec<RunRec> {
    store::load(&state_dir().join("runs.json"))
}

pub fn add_run(r: RunRec) {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut v = runs();
    store::push(&mut v, r);
    let _ = store::save(&state_dir().join("runs.json"), &v);
}

/// A skill as the pages and pickers see it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub name: String,
    pub title: String,
    pub description: String,
    pub source: String,
    pub also: Vec<String>,
    pub dir: String,
    pub files: Vec<String>,
    pub scripts: Vec<String>,
    pub tokens: usize,
    pub weight: Weight,
    pub needs: Vec<String>,
    pub tags: Vec<String>,
    pub category: String,
    pub license: String,
    pub enabled: bool,
    pub trusted: bool,
    pub favorite: bool,
    pub allow_risky: bool,
    pub background: String,
    pub risky: bool,
    pub blocked: bool,
    pub warnings: Vec<crate::skills::guard::Warning>,
    pub test: Option<store::TestResult>,
    pub review: Option<String>,
    pub has_short: bool,
    /// Lives in a coding AI's folder: Omnex reads it but never changes it.
    pub readonly: bool,
    /// Installed by Omnex from GitHub, so it can be checked for updates.
    pub managed: bool,
    pub test_task: String,
    pub test_expect: String,
}

/// Warning kinds that make a skill risky (blocked until the owner allows it).
const RISKY: &[&str] = &["download-run", "delete", "admin", "secrets", "send", "encoded", "startup", "override", "registry", "invisible", "link", "outside"];

/// Every folder with a SKILL.md, in every place skills come from.
fn discover() -> Vec<Found> {
    let mut roots: Vec<(String, PathBuf)> = vec![];
    if let Some(d) = omnex_dir() {
        roots.push(("omnex".into(), d));
    }
    for t in ["claude", "codex", "pi"] {
        if let Ok(d) = crate::skills::target_dir(t) {
            roots.push((t.into(), d));
        }
    }
    let mut out = vec![];
    for (src, root) in roots {
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let d = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || !d.join("SKILL.md").is_file() {
                continue;
            }
            let source = if src == "omnex" && d.join(OWN).exists() { "own".to_string() } else { src.clone() };
            out.push(Found { name, source, dir: d.display().to_string() });
        }
    }
    out
}

fn read_md(dir: &Path) -> String {
    let b = std::fs::read(dir.join("SKILL.md")).unwrap_or_default();
    String::from_utf8_lossy(&b[..b.len().min(512 * 1024)]).to_string()
}

pub(crate) fn short_path(s: &Skill) -> PathBuf {
    if s.readonly { state_dir().join("short").join(format!("{}-{}.md", s.source, s.name)) } else { Path::new(&s.dir).join("SKILL.short.md") }
}

fn build(f: &Found, also: Vec<String>, st: &State) -> Skill {
    let dir = PathBuf::from(&f.dir);
    let md = read_md(&dir);
    let (meta, body): (Meta, String) = parse::front_matter(&md);
    let (files_map, links) = crate::skills::guard::walk(&dir);
    let skip = |p: &str| p.eq_ignore_ascii_case("SKILL.md") || p == "SKILL.short.md" || p.starts_with(".omnex") || p.starts_with(".git/");
    let files: Vec<String> = files_map.keys().filter(|p| !skip(p)).cloned().collect();
    let scripts: Vec<String> = files.iter().filter(|p| crate::skills::is_script(p)).cloned().collect();
    let resources = files.len() - scripts.len();
    let needs = parse::needs(&meta, &body, &scripts);
    let weight = parse::weight(body.chars().count(), scripts.len(), resources, parse::tool_mentions(&body), needs.len());
    // The risk check reads text files only, at most 1 MB each.
    let mut texts: Vec<(String, Vec<u8>)> = vec![("SKILL.md".into(), md.clone().into_bytes())];
    for p in files.iter().take(60) {
        if let Some(full) = files_map.get(p)
            && std::fs::metadata(full).map(|m| m.len() < 1024 * 1024).unwrap_or(false)
        {
            texts.push((p.clone(), std::fs::read(full).unwrap_or_default()));
        }
    }
    let skipped: Vec<crate::skills::guard::Skipped> = links.iter().map(|l| crate::skills::guard::Skipped { path: l.clone(), why: "link".into() }).collect();
    let warnings: Vec<_> = crate::skills::guard::scan(&texts, &skipped).into_iter().filter(|w| w.kind != "script" && w.kind != "binary").collect();
    let risky = warnings.iter().any(|w| RISKY.contains(&w.kind.as_str()));
    let s = st.skill(&f.name);
    let readonly = !(f.source == "own" || f.source == "omnex");
    let mut tags = meta.tags.clone();
    for t in &s.tags {
        if !tags.contains(t) {
            tags.push(t.clone());
        }
    }
    let mut sk = Skill {
        name: f.name.clone(),
        title: if meta.name.is_empty() { f.name.clone() } else { meta.name.clone() },
        description: meta.description.clone(),
        source: f.source.clone(),
        also,
        dir: f.dir.clone(),
        files,
        scripts,
        tokens: md.chars().count() / 4,
        weight,
        needs,
        tags,
        category: if s.category.is_empty() { meta.category.clone() } else { s.category.clone() },
        license: meta.license.clone(),
        enabled: s.enabled,
        trusted: s.trusted,
        favorite: s.favorite,
        allow_risky: s.allow_risky,
        background: s.background.clone(),
        risky,
        blocked: risky && !s.allow_risky,
        warnings,
        test: s.test.clone(),
        review: s.review.clone(),
        has_short: false,
        readonly,
        managed: crate::skills::marker_of(&dir).is_some(),
        test_task: meta.test.clone(),
        test_expect: meta.test_expect.clone(),
    };
    sk.has_short = short_path(&sk).is_file();
    sk
}

/// Every skill, one per name (the best source wins), favorites first, then by name.
pub fn all() -> Vec<Skill> {
    let st = state();
    let mut v: Vec<Skill> = parse::merge(discover()).iter().map(|(f, also)| build(f, also.clone(), &st)).collect();
    v.sort_by(|a, b| b.favorite.cmp(&a.favorite).then(a.name.cmp(&b.name)));
    v
}

pub fn find(name: &str) -> Option<Skill> {
    let st = state();
    let found: Vec<Found> = discover().into_iter().filter(|f| f.name.eq_ignore_ascii_case(name)).collect();
    parse::merge(found).first().map(|(f, also)| build(f, also.clone(), &st))
}

/// Skills a local model may use: on and not blocked.
pub fn usable() -> Vec<Skill> {
    all().into_iter().filter(|s| s.enabled && !s.blocked).collect()
}

/// SKILL.md without its front matter.
pub fn body(s: &Skill) -> String {
    parse::front_matter(&read_md(Path::new(&s.dir))).1
}

/// The short numbered-steps version (made without AI when missing).
pub fn short_text(s: &Skill) -> String {
    std::fs::read_to_string(short_path(s)).unwrap_or_else(|_| parse::simplify(&s.title, &s.description, &body(s), 12))
}

/// One extra file of a skill, read on demand (text only, inside the folder, at most 200 KB).
pub fn file(s: &Skill, rel: &str) -> Result<String, String> {
    let r = crate::skills::safe_rel(rel).ok_or("That file isn't inside the skill.")?;
    let p = Path::new(&s.dir).join(r);
    let b = std::fs::read(&p).map_err(|_| format!("{rel} isn't in this skill."))?;
    if !crate::skills::guard::is_text(&b) {
        return Err(format!("{rel} isn't a text file."));
    }
    let t = String::from_utf8_lossy(&b[..b.len().min(200 * 1024)]).to_string();
    Ok(t)
}

pub(crate) const STARTER_FILES: &[(&str, &str)] = &[
    ("summarize-file", include_str!("starter/summarize-file.md")),
    ("write-report", include_str!("starter/write-report.md")),
    ("make-pdf", include_str!("starter/make-pdf.md")),
    ("daily-standup", include_str!("starter/daily-standup.md")),
    ("code-review-checklist", include_str!("starter/code-review-checklist.md")),
    ("email-draft", include_str!("starter/email-draft.md")),
    ("meeting-notes", include_str!("starter/meeting-notes.md")),
];

/// Writes the starter pack into Omnex's folder; a folder already there (a starter skill the owner edited,
/// or anything else with that name) is left alone unless `force` and it is a starter skill.
pub fn install_starter(force: bool) -> Vec<String> {
    let Some(root) = omnex_dir() else { return vec![] };
    let mut done = vec![];
    for (name, md) in STARTER_FILES {
        let d = root.join(name);
        if d.exists() && !(force && d.join(STARTER).exists()) {
            continue;
        }
        if std::fs::create_dir_all(&d).is_ok() && std::fs::write(d.join("SKILL.md"), md).is_ok() {
            let _ = std::fs::write(d.join(STARTER), "Omnex starter pack");
            done.push(name.to_string());
        }
    }
    update_state(|st| st.starter_done = true);
    done
}

/// The skills block for a local chat turn (`gateway::plan`): the full skill when the message starts with
/// `/skill-name`, else the names-and-descriptions list unless triggering is "only when I ask".
pub fn chat_block(db: &crate::storage::Db, conversation_id: &str, text: &str, model: &str, already: &str) -> Option<String> {
    let set = |k: &str| db.setting_get(k).ok().flatten().unwrap_or_default();
    if set("localSkills.on") == "0" {
        return None;
    }
    let pick = set(&format!("localSkills.chat.{conversation_id}"));
    if pick == "off" {
        return None;
    }
    let chosen: Vec<String> = serde_json::from_str(&pick).unwrap_or_default();
    let project = db.project_of_conversation(conversation_id).ok().flatten().map(|p| p.id);
    let st = state();
    let project_set = project.and_then(|p| st.sets.get(&p).cloned());
    let allowed = |n: &str| (chosen.is_empty() || chosen.iter().any(|c| c == n)) && project_set.as_ref().is_none_or(|s| s.iter().any(|c| c == n));
    let skills: Vec<Skill> = usable().into_iter().filter(|s| allowed(&s.name)).collect();
    if let Some((name, _)) = parse::slash(text)
        && let Some(s) = skills.iter().find(|s| s.name == name)
    {
        let variant = store::choose(&runs(), &s.name, model, s.weight.heavy, st.models.get(model).map(|m| m.tools));
        let short = variant != "full";
        let text = if short { short_text(s) } else { body(s) };
        return Some(parse::skill_block(&s.name, &text, &s.files, short));
    }
    if set("localSkills.trigger") == "ask" {
        return None;
    }
    // Skills Improve already put in the prompt (proven on the home AI) aren't listed twice.
    let list: Vec<(String, String)> = skills.iter().filter(|s| !already.contains(&format!("<skill name=\"{}\"", s.name))).map(|s| (s.name.clone(), s.description.clone())).collect();
    parse::prompt_list(&list, 3000)
}

/// Automation: why a `/skill-name` task should wait (its skill runs only when the PC is idle, and it isn't).
pub fn idle_wait(prompt: &str) -> Option<String> {
    let (name, _) = parse::slash(prompt)?;
    let idle = state().skill(&name).background == "idle";
    (idle && cfg!(windows) && crate::voice3::extras::idle_secs() < 300).then(|| format!("Waiting until the PC is idle: the skill {name} runs when you're away."))
}

/// Marks a folder Omnex copied into the Home AI config folder's skills.
const SYNCED: &str = ".omnex-local-sync";

/// Copies every usable skill into `<home config>/skills` so Home sessions (Claude Code on a local model)
/// get them; removes copies of skills that were turned off. Folders Omnex didn't copy are never touched.
/// Off with the "Code page" switch (`localSkills.code` = "0").
pub fn sync_home(config_root: &Path, on: bool) {
    let root = config_root.join("skills");
    let off = !on || DIRS.get().is_none();
    let want: Vec<Skill> = if off { vec![] } else { usable() };
    if let Ok(rd) = std::fs::read_dir(&root) {
        for e in rd.flatten() {
            let d = e.path();
            let n = e.file_name().to_string_lossy().to_string();
            if d.join(SYNCED).exists() && !want.iter().any(|s| s.name == n) {
                let _ = std::fs::remove_dir_all(&d);
            }
        }
    }
    for s in want {
        let dest = root.join(&s.name);
        if dest.exists() && !dest.join(SYNCED).exists() {
            continue;
        }
        let _ = std::fs::remove_dir_all(&dest);
        let (files, _) = crate::skills::guard::walk(Path::new(&s.dir));
        for (rel, full) in files {
            if rel.starts_with(".omnex") {
                continue;
            }
            let p = dest.join(&rel);
            if let Some(par) = p.parent() {
                let _ = std::fs::create_dir_all(par);
            }
            let _ = std::fs::copy(&full, &p);
        }
        let _ = std::fs::write(dest.join(SYNCED), "Copied by Omnex from its local AI skills");
    }
}

/// `sync_home`, which only removes earlier copies when the Code page switch or local skills are off.
pub fn sync_home_if_on(db: &crate::storage::Db, config_root: &Path) {
    let on = db.setting_get("localSkills.code").ok().flatten().as_deref() != Some("0") && db.setting_get("localSkills.on").ok().flatten().as_deref() != Some("0");
    sync_home(config_root, on);
}
