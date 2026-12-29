//! N198: tool kits. A kit is one small JSON file: a prompt, tools (MCP connectors), skills, Library
//! archives, saved prompts, checks and critics. Four kits ship with Omnex (`src-tauri/kits/*.json`):
//! Omnex developer, electronics, research, and websites and games.
//!
//! - One kit per project (`kit.proj.<id>`, a synced setting like the project's persona).
//! - Turning a kit on is one click: the kit's prompt joins the project's chats, its saved prompts
//!   become templates, and the critic personas join the Persona Library. Nothing is installed by
//!   itself: missing tools, skills and archives are listed with how to add them.
//! - Turning a kit off, or switching kits, never removes a tool, because another project's kit may
//!   use it. The screen names those other kits.
//! - The total token cost is shown. Above 3,000 tokens a kit warns on 8 GB and 12 GB cards (and on
//!   PCs with no usable card), because a home model's memory fills fast.
//!
//! Everything here is plain code: no AI tokens.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

fn err(s: impl Into<String>) -> AppError {
    AppError::Invalid(s.into())
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KitTool {
    pub name: String,
    pub about: String,
    /// Estimated tokens its tool descriptions take in every request.
    pub tokens: u32,
    /// For an MCP server Omnex can add to Claude Code and Codex: the command and its arguments.
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// For a tool set up on an Omnex page instead ("library").
    #[serde(default)]
    pub page: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KitSkill {
    pub name: String,
    pub about: String,
    pub tokens: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KitArchive {
    /// The Kiwix name without its date, e.g. "devdocs_en_rust".
    pub name: String,
    pub title: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KitPrompt {
    pub name: String,
    pub body: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Kit {
    pub id: String,
    pub name: String,
    pub about: String,
    pub prompt: String,
    #[serde(default)]
    pub tools: Vec<KitTool>,
    #[serde(default)]
    pub skills: Vec<KitSkill>,
    #[serde(default)]
    pub library: Vec<KitArchive>,
    #[serde(default)]
    pub prompts: Vec<KitPrompt>,
    /// Check commands for Code projects (suggested; N183 still asks the owner to approve each one).
    #[serde(default)]
    pub checks: Vec<String>,
    /// Critic persona ids (personas::CRITICS).
    #[serde(default)]
    pub critics: Vec<String>,
}

pub const BUILT_IN: [&str; 4] = [
    include_str!("../kits/omnex-dev.json"),
    include_str!("../kits/electronics.json"),
    include_str!("../kits/research.json"),
    include_str!("../kits/web-games.json"),
];

fn plain_name(n: &str, max: usize) -> bool {
    !n.is_empty() && n.len() <= max && n.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Reads and checks one kit file.
pub fn parse(text: &str) -> Result<Kit, String> {
    let k: Kit = serde_json::from_str(text).map_err(|e| format!("This kit file can't be read: {e}"))?;
    if !plain_name(&k.id, 40) {
        return Err("A kit needs a short id with letters, numbers and dashes.".into());
    }
    if k.name.trim().is_empty() || k.name.chars().count() > 60 || k.prompt.trim().is_empty() || k.prompt.len() > 6_000 {
        return Err(format!("Kit {}: it needs a name (up to 60 characters) and a prompt (up to 6,000).", k.id));
    }
    if k.tools.len() > 8 || k.skills.len() > 8 || k.library.len() > 12 || k.prompts.len() > 12 || k.checks.len() > 6 {
        return Err(format!("Kit {} is too big. Keep it small: a kit is for a home model.", k.id));
    }
    for t in &k.tools {
        if !plain_name(&t.name, 40) || (t.command.trim().is_empty() == t.page.trim().is_empty()) {
            return Err(format!("Kit {}: tool {} needs a name and either a command or a page.", k.id, t.name));
        }
    }
    if k.library.iter().any(|a| !plain_name(&a.name, 120)) || k.skills.iter().any(|s| !plain_name(&s.name, 80)) {
        return Err(format!("Kit {}: archive and skill names use letters, numbers, dots and dashes.", k.id));
    }
    if k.checks.iter().any(|c| c.trim().is_empty() || c.len() > 300 || c.chars().any(char::is_control)) {
        return Err(format!("Kit {}: each check is one command line.", k.id));
    }
    if let Some(c) = k.critics.iter().find(|c| crate::personas::critic(c).is_none()) {
        return Err(format!("Kit {}: there is no critic named {c}.", k.id));
    }
    Ok(k)
}

pub fn built_in() -> Vec<Kit> {
    BUILT_IN.iter().filter_map(|t| parse(t).ok()).collect()
}

pub fn find(id: &str) -> Option<Kit> {
    built_in().into_iter().find(|k| k.id == id)
}

// ---------- token cost ----------

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub prompt: u32,
    pub tools: u32,
    pub skills: u32,
    pub total: u32,
}

/// About four characters per token.
fn est(s: &str) -> u32 {
    (s.chars().count() as u32).div_ceil(4)
}

/// What a kit adds to every request: its block in the system prompt, plus its tools and skills.
/// A tool named twice counts once.
pub fn cost(k: &Kit) -> Cost {
    let prompt = est(&block(k));
    let mut seen: Vec<&str> = Vec::new();
    let mut tools = 0;
    for t in &k.tools {
        if !seen.contains(&t.name.as_str()) {
            seen.push(&t.name);
            tools += t.tokens;
        }
    }
    let skills = k.skills.iter().map(|s| s.tokens).sum();
    Cost { prompt, tools, skills, total: prompt + tools + skills }
}

pub const WARN_TOKENS: u32 = 3_000;
/// Cards with this much memory or less count as 8 GB and 12 GB cards.
const SMALL_CARD_MB: u64 = 12_800;

/// A warning when a big kit would crowd a small card's memory. `vram_mb` None = no usable card.
pub fn warning(total: u32, vram_mb: Option<u64>) -> Option<String> {
    if total <= WARN_TOKENS || vram_mb.is_some_and(|m| m > SMALL_CARD_MB) {
        return None;
    }
    let card = match vram_mb {
        Some(m) => format!("a {:.0} GB card", m as f64 / 1024.0),
        None => "this PC without a big graphics card".into(),
    };
    Some(format!("This kit adds about {} tokens to every message. On {card} that leaves little room for your chat with a home model. Turn off tools you don't need, or use a cloud model for this project.", fmt_n(total)))
}

fn fmt_n(n: u32) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// The kit's block in a chat's system prompt.
pub fn block(k: &Kit) -> String {
    let mut s = format!("Tool kit \"{}\" (turned on for this project):\n{}", k.name, k.prompt.trim());
    if !k.library.is_empty() {
        let titles: Vec<&str> = k.library.iter().map(|a| a.title.as_str()).collect();
        s.push_str(&format!("\nLibrary archives for this kit: {}.", titles.join(", ")));
    }
    if !k.checks.is_empty() {
        s.push_str(&format!("\nChecks for code in this project: {}.", k.checks.join(", ")));
    }
    s
}

// ---------- one kit per project ----------

fn key(project_id: &str) -> String {
    format!("kit.proj.{project_id}")
}

pub fn kit_of(db: &Db, project_id: &str) -> AppResult<Option<Kit>> {
    Ok(db.setting_get(&key(project_id))?.filter(|v| !v.is_empty()).and_then(|id| find(&id)))
}

/// The system-prompt block for a conversation's project kit.
pub fn block_for(db: &Db, conversation_id: &str) -> AppResult<Option<String>> {
    if conversation_id.is_empty() {
        return Ok(None);
    }
    let Some(p) = db.project_of_conversation(conversation_id)? else { return Ok(None) };
    Ok(kit_of(db, &p.id)?.map(|k| block(&k)))
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Applied {
    pub kit: Option<String>,
    pub added_templates: Vec<String>,
    pub added_personas: Vec<String>,
}

/// Turns a kit on for a project (replacing the one before), or off with None. Turning on adds the
/// kit's saved prompts as templates and its critics as personas, each only once by name.
pub fn apply(db: &Db, project_id: &str, kit_id: Option<&str>) -> AppResult<Applied> {
    db.project(project_id)?;
    let Some(id) = kit_id.filter(|s| !s.is_empty()) else {
        db.setting_set(&key(project_id), "")?;
        return Ok(Applied { kit: None, added_templates: Vec::new(), added_personas: Vec::new() });
    };
    let k = find(id).ok_or_else(|| err("Unknown kit."))?;
    db.setting_set(&key(project_id), &k.id)?;
    let have: Vec<String> = db.templates()?.into_iter().map(|t| t.name.to_lowercase()).collect();
    let mut added_templates = Vec::new();
    for p in &k.prompts {
        let name = format!("{}: {}", k.name, p.name);
        if !have.contains(&name.to_lowercase()) {
            db.template_save(None, &name, &p.body)?;
            added_templates.push(name);
        }
    }
    let personas: Vec<String> = db.personas()?.into_iter().map(|p| p.name.to_lowercase()).collect();
    let mut added_personas = Vec::new();
    for c in &k.critics {
        if let Some((name, prompt)) = crate::personas::critic(c)
            && !personas.contains(&name.to_lowercase())
        {
            db.persona_save(None, name, prompt)?;
            added_personas.push(name.to_string());
        }
    }
    Ok(Applied { kit: Some(k.id), added_templates, added_personas })
}

/// Every project with a kit on: (project id, kit).
fn kits_in_use(db: &Db) -> AppResult<Vec<(String, Kit)>> {
    let mut out = Vec::new();
    for p in db.projects()? {
        if let Some(k) = kit_of(db, &p.id)? {
            out.push((p.id, k));
        }
    }
    Ok(out)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Shared {
    pub kit: String,
    pub project: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToolState {
    pub name: String,
    pub about: String,
    pub tokens: u32,
    pub present: bool,
    pub page: String,
    pub command: String,
    pub args: Vec<String>,
    /// Other projects whose kits use the same tool.
    pub shared_with: Vec<Shared>,
}

/// The kit's tools, each once, with whether it's set up and which other projects' kits use it.
/// `connectors` are the MCP servers Omnex already added (mcp.rs), plus the Library reader when set up.
pub fn tool_states(db: &Db, project_id: &str, k: &Kit, connectors: &[String]) -> AppResult<Vec<ToolState>> {
    let names: BTreeMap<String, String> = db.projects()?.into_iter().map(|p| (p.id, p.name)).collect();
    let others: Vec<(String, Kit)> = kits_in_use(db)?.into_iter().filter(|(p, _)| p != project_id).collect();
    let mut out: Vec<ToolState> = Vec::new();
    for t in &k.tools {
        if out.iter().any(|x| x.name == t.name) {
            continue;
        }
        let shared_with = others
            .iter()
            .filter(|(_, o)| o.tools.iter().any(|x| x.name == t.name))
            .map(|(p, o)| Shared { kit: o.name.clone(), project: names.get(p).cloned().unwrap_or_default() })
            .collect();
        out.push(ToolState {
            name: t.name.clone(),
            about: t.about.clone(),
            tokens: t.tokens,
            present: connectors.iter().any(|c| c == &t.name),
            page: t.page.clone(),
            command: t.command.clone(),
            args: t.args.clone(),
            shared_with,
        });
    }
    Ok(out)
}

/// An archive is on this PC when a library file is named after it ("devdocs_en_rust_2025-01.zim").
pub fn archive_present(name: &str, files: &[String]) -> bool {
    let n = name.to_ascii_lowercase();
    files.iter().any(|f| {
        let f = f.to_ascii_lowercase();
        let Some(stem) = f.strip_suffix(".zim") else { return false };
        // The name, then only a date: "_2025-01".
        stem == n || stem.strip_prefix(&n).and_then(|r| r.strip_prefix('_')).is_some_and(|d| d.len() == 7 && d.as_bytes()[4] == b'-' && d.chars().filter(|c| *c != '-').all(|c| c.is_ascii_digit()))
    })
}

// ---------- commands ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KitView {
    pub kit: Kit,
    pub cost: Cost,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SkillState {
    pub name: String,
    pub about: String,
    pub tokens: u32,
    pub present: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveState {
    pub name: String,
    pub title: String,
    pub present: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub kit: Option<KitView>,
    pub tools: Vec<ToolState>,
    pub skills: Vec<SkillState>,
    pub archives: Vec<ArchiveState>,
    pub warning: Option<String>,
}

#[tauri::command]
pub fn kit_list() -> Vec<KitView> {
    built_in().into_iter().map(|k| KitView { cost: cost(&k), kit: k }).collect()
}

/// The project's kit and what it still needs on this PC.
#[tauri::command]
pub async fn kit_status(app: AppHandle, project_id: String) -> AppResult<Status> {
    let db = app.state::<Db>();
    let Some(k) = kit_of(&db, &project_id)? else {
        return Ok(Status { kit: None, tools: Vec::new(), skills: Vec::new(), archives: Vec::new(), warning: None });
    };
    let mut connectors: Vec<String> = crate::mcp::saved(&db).into_iter().map(|c| c.name).collect();
    let library_files: Vec<String> = crate::library::library_shelf(app.clone())
        .ok()
        .and_then(|s| serde_json::to_value(s).ok())
        .and_then(|v: Value| v["owned"].as_array().map(|a| a.iter().filter_map(|o| o["file"].as_str().map(str::to_string)).collect()))
        .unwrap_or_default();
    // The Library reader is the connector named "library" (library.rs adds it through mcp.rs).
    debug_assert_eq!(crate::library::READER_NAME, "library");
    connectors.dedup();
    let installed: Vec<String> = crate::skills::skills_installed().unwrap_or_default().iter().filter_map(|s| s["name"].as_str().map(str::to_string)).collect();
    let vram = crate::error::blocking(|| Ok(crate::gpu::read().main().and_then(|g| g.total_mb).map(|m| m.round() as u64))).await.unwrap_or(None);
    let c = cost(&k);
    Ok(Status {
        tools: tool_states(&db, &project_id, &k, &connectors)?,
        skills: k.skills.iter().map(|s| SkillState { name: s.name.clone(), about: s.about.clone(), tokens: s.tokens, present: installed.contains(&s.name) }).collect(),
        archives: k.library.iter().map(|a| ArchiveState { name: a.name.clone(), title: a.title.clone(), present: archive_present(&a.name, &library_files) }).collect(),
        warning: warning(c.total, vram),
        kit: Some(KitView { kit: k, cost: c }),
    })
}

/// One click: turns a kit on for a project (or off with None).
#[tauri::command]
pub fn kit_set(db: State<'_, Db>, project_id: String, kit_id: Option<String>) -> AppResult<Applied> {
    let a = apply(&db, &project_id, kit_id.as_deref())?;
    let _ = db.audit("kit.set", &format!("{project_id}: {}", a.kit.as_deref().unwrap_or("off")));
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kit(id: &str, tools: &[(&str, u32)]) -> Kit {
        Kit {
            id: id.into(),
            name: format!("Kit {id}"),
            about: String::new(),
            prompt: "Help.".into(),
            tools: tools.iter().map(|(n, t)| KitTool { name: n.to_string(), about: String::new(), tokens: *t, command: "npx".into(), args: vec![], page: String::new() }).collect(),
            skills: vec![],
            library: vec![],
            prompts: vec![],
            checks: vec![],
            critics: vec![],
        }
    }

    #[test]
    fn four_kits_ship_and_each_file_is_valid() {
        let all = built_in();
        assert_eq!(all.len(), BUILT_IN.len(), "every built-in kit parses");
        let ids: Vec<&str> = all.iter().map(|k| k.id.as_str()).collect();
        assert_eq!(ids, ["omnex-dev", "electronics", "research", "web-games"]);
        let dev = find("omnex-dev").unwrap();
        assert!(dev.tools.iter().any(|t| t.name == "context7"), "Context7 is in the Omnex developer kit");
        let el = find("electronics").unwrap();
        assert!(el.prompt.contains("ESP32") && el.prompt.contains("Raspberry Pi") && el.prompt.contains("datasheet"));
        for k in &all {
            assert!(cost(k).total <= WARN_TOKENS, "{} stays under the warning on small cards: {:?}", k.id, cost(k));
        }
    }

    #[test]
    fn bad_kit_files_are_refused_with_a_reason() {
        assert!(parse("{").unwrap_err().contains("can't be read"));
        assert!(parse(r#"{"id":"x","name":"X","about":"","prompt":"p","extra":1}"#).is_err(), "unknown fields are refused");
        assert!(parse(r#"{"id":"../x","name":"X","about":"","prompt":"p"}"#).is_err());
        assert!(parse(r#"{"id":"x","name":"X","about":"","prompt":"p","critics":["nobody"]}"#).unwrap_err().contains("no critic named nobody"));
        assert!(parse(r#"{"id":"x","name":"X","about":"","prompt":"p","tools":[{"name":"t","about":"","tokens":1}]}"#).unwrap_err().contains("either a command or a page"));
        assert!(parse(r#"{"id":"x","name":"X","about":"","prompt":"p","checks":["a\nb"]}"#).is_err());
    }

    #[test]
    fn the_token_cost_counts_a_shared_tool_once_and_warns_on_small_cards() {
        let k = kit("a", &[("context7", 700), ("context7", 700), ("library", 300)]);
        let c = cost(&k);
        assert_eq!(c.tools, 1000);
        assert_eq!(c.total, c.prompt + 1000);
        assert!(warning(3_000, Some(8_192)).is_none(), "3,000 is the limit, not over it");
        let w = warning(3_500, Some(8_192)).unwrap();
        assert!(w.contains("3,500") && w.contains("8 GB card"), "{w}");
        assert!(warning(3_500, Some(12_288)).unwrap().contains("12 GB card"));
        assert!(warning(3_500, Some(24_576)).is_none(), "a 24 GB card has room");
        assert!(warning(3_500, None).is_some());
    }

    #[test]
    fn one_click_turns_a_blank_project_into_an_electronics_helper() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Weather station").unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.conversation_move(&c.id, &p.id).unwrap();
        let before = crate::context::system_prompt(&db, &c.id, crate::providers::Kind::Local).unwrap().unwrap_or_default();
        assert!(!before.contains("ESP32"));
        let a = apply(&db, &p.id, Some("electronics")).unwrap();
        assert_eq!(a.kit.as_deref(), Some("electronics"));
        assert_eq!(a.added_templates.len(), 3);
        assert!(a.added_templates.iter().all(|t| t.starts_with("Electronics helper: ")));
        assert_eq!(a.added_personas, ["Bug hunter", "Plain-language reader"]);
        let after = crate::context::system_prompt(&db, &c.id, crate::providers::Kind::Local).unwrap().unwrap();
        assert!(after.contains("Tool kit \"Electronics helper\"") && after.contains("ESP32") && after.contains("Arduino Stack Exchange") && after.contains("pio run"), "{after}");
        // Again: nothing is added twice.
        let again = apply(&db, &p.id, Some("electronics")).unwrap();
        assert!(again.added_templates.is_empty() && again.added_personas.is_empty());
        assert_eq!(db.templates().unwrap().len(), 3);
        // One kit per project: switching replaces it; off removes the block.
        apply(&db, &p.id, Some("research")).unwrap();
        let research = crate::context::system_prompt(&db, &c.id, crate::providers::Kind::Local).unwrap().unwrap();
        assert!(research.contains("Tool kit \"Research\"") && !research.contains("ESP32"));
        apply(&db, &p.id, None).unwrap();
        assert!(!crate::context::system_prompt(&db, &c.id, crate::providers::Kind::Local).unwrap().unwrap_or_default().contains("Tool kit"));
        assert!(apply(&db, &p.id, Some("nope")).is_err());
        assert!(apply(&db, "no-such-project", Some("electronics")).is_err());
    }

    #[test]
    fn a_kit_with_a_missing_tool_turns_on_and_lists_the_tool_as_missing() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Omnex work").unwrap();
        apply(&db, &p.id, Some("omnex-dev")).unwrap();
        let k = kit_of(&db, &p.id).unwrap().unwrap();
        let t = tool_states(&db, &p.id, &k, &[]).unwrap();
        assert_eq!(t.len(), 1);
        assert!(!t[0].present && t[0].name == "context7" && t[0].command == "npx", "{t:?}");
        assert!(tool_states(&db, &p.id, &k, &["context7".into()]).unwrap()[0].present);
    }

    #[test]
    fn two_kits_with_the_same_tool_share_it_and_off_keeps_it() {
        let db = Db::open_in_memory().unwrap();
        let a = db.project_create("Omnex work").unwrap();
        let b = db.project_create("Game jam").unwrap();
        apply(&db, &a.id, Some("omnex-dev")).unwrap();
        apply(&db, &b.id, Some("web-games")).unwrap();
        let k = kit_of(&db, &a.id).unwrap().unwrap();
        let t = tool_states(&db, &a.id, &k, &["context7".into()]).unwrap();
        assert_eq!(t.len(), 1, "one context7, not two");
        assert_eq!(t[0].shared_with, vec![Shared { kit: "Websites and games".into(), project: "Game jam".into() }]);
        // Turning the developer kit off removes nothing; the other project still lists the tool as set up.
        apply(&db, &a.id, None).unwrap();
        let other = kit_of(&db, &b.id).unwrap().unwrap();
        let t = tool_states(&db, &b.id, &other, &["context7".into()]).unwrap();
        assert!(t[0].present && t[0].shared_with.is_empty());
    }

    #[test]
    fn archives_match_dated_kiwix_files() {
        let files = vec!["devdocs_en_rust_2025-01.zim".to_string(), "wikipedia_en_all_nopic_2024-06.zim".into()];
        assert!(archive_present("devdocs_en_rust", &files));
        assert!(archive_present("wikipedia_en_all_nopic", &files));
        assert!(!archive_present("wikipedia_en_all", &files), "a longer name isn't a match");
        assert!(!archive_present("devdocs_en_css", &files));
    }
}
