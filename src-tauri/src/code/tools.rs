//! 5.10.1: skills and connectors per environment.
//!
//! Project-only skills live in Omnex's own data folder, `<data>/code/skills/<env id>/.claude/skills/<name>`,
//! never inside the repository. Claude Code reads `.claude/skills` in folders added with `--add-dir`, and
//! Codex takes the same folder as an extra skills root (`skills/extraRoots/set`), so one copy serves both.
//! Skills installed for every project and connectors from the hub can be turned off for one environment:
//! Claude Code gets `--disallowedTools Skill(<name>)` and `mcp__<name>`; Codex gets
//! `-c skills.config=[{name='<name>',enabled=false}]` and `-c mcp_servers.<name>.enabled=false`.
//! All of it is files and launch flags, so it spends no AI tokens.
//!
//! N196: a project has at most 3 skills on (its own skills and the skills for every project, each name
//! once). Its own skills can be turned off like the others. Turning skills off is always allowed.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use tauri::Manager;

use super::{code, emit, invalid, Environment};
use crate::error::AppResult;

const MAX_FILES: usize = 200;
const MAX_BYTES: u64 = 8 * 1024 * 1024;
const MAX_DEPTH: usize = 6;
const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "__pycache__", ".venv", "dist", "build"];

/// A skill or connector name Omnex will put on a command line.
pub fn valid_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && !n.starts_with('.') && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// `<data>/code/skills/<env id>`: the folder Claude Code gets with `--add-dir`.
pub fn root(env_id: &str) -> AppResult<PathBuf> {
    if !valid_name(env_id) {
        return Err(invalid("Unknown environment."));
    }
    Ok(code()?.dir.join("skills").join(env_id))
}

/// Where an environment's own skills are kept.
pub fn skills_dir(env_id: &str) -> AppResult<PathBuf> {
    Ok(root(env_id)?.join(".claude").join("skills"))
}

/// The skills folder of a known environment (the skills store installs here for "this project only").
pub fn skills_dir_checked(env_id: &str) -> AppResult<PathBuf> {
    code()?.env(env_id)?;
    skills_dir(env_id)
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

/// Name and description from a skill folder's SKILL.md (the front matter name wins when it's usable).
fn read_skill(dir: &Path) -> Option<(String, String)> {
    let md = std::fs::read(dir.join("SKILL.md")).ok()?;
    let md = String::from_utf8_lossy(&md[..md.len().min(16 * 1024)]).to_string();
    let (fm, _) = crate::skills::front_matter(&md);
    let folder = dir.file_name()?.to_string_lossy().to_string();
    let name = fm.get("name").map(|n| n.trim().to_string()).filter(|n| valid_name(n)).unwrap_or(folder);
    Some((name, fm.get("description").cloned().unwrap_or_default()))
}

/// Skill folders directly inside `root` (hidden folders and folders without SKILL.md are skipped).
fn list_skills(root: &Path) -> Vec<(String, String, PathBuf)> {
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    let mut out: Vec<(String, String, PathBuf)> = rd
        .flatten()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false) && !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(|e| read_skill(&e.path()).map(|(n, d)| (n, d, e.path())))
        .collect();
    out.sort_by_key(|a| a.0.to_lowercase());
    out
}

/// True when Codex's config.toml defines this MCP server (an override for a server Codex doesn't
/// know stops Codex from starting, so Omnex only turns off servers that are there).
pub fn codex_has_server(config: &str, name: &str) -> bool {
    let heads = [format!("[mcp_servers.{name}]"), format!("[mcp_servers.\"{name}\"]"), format!("[mcp_servers.'{name}']")];
    config.lines().map(str::trim).any(|l| heads.iter().any(|h| l == h))
}

/// Launch flags for one session.
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Launch {
    /// Claude Code `--add-dir` for the project's own skills.
    pub add_dir: Option<String>,
    /// Claude Code `--disallowedTools` entries.
    pub deny: Vec<String>,
    /// Codex `-c key=value` overrides.
    pub codex_config: Vec<String>,
    /// Codex extra skills roots.
    pub skill_roots: Vec<String>,
    /// 5.11: Claude Code `--mcp-config` file with the Omnex browser tools.
    pub mcp_config: Option<String>,
}

/// Builds the flags from what is turned off, the project skills folder (when it has skills) and the
/// text of Codex's config.toml.
pub fn flags(skills_off: &[String], connectors_off: &[String], project_root: Option<&Path>, codex_config: &str) -> Launch {
    let mut l = Launch::default();
    if let Some(r) = project_root {
        l.add_dir = Some(r.display().to_string());
        l.skill_roots.push(r.join(".claude").join("skills").display().to_string());
    }
    let skills: Vec<&String> = skills_off.iter().filter(|n| valid_name(n)).collect();
    for n in &skills {
        l.deny.push(format!("Skill({n})"));
    }
    if !skills.is_empty() {
        let list: Vec<String> = skills.iter().map(|n| format!("{{name='{n}',enabled=false}}")).collect();
        l.codex_config.push(format!("skills.config=[{}]", list.join(",")));
    }
    for n in connectors_off.iter().filter(|n| valid_name(n)) {
        l.deny.push(format!("mcp__{n}"));
        if codex_has_server(codex_config, n) {
            l.codex_config.push(format!("mcp_servers.{n}.enabled=false"));
        }
    }
    l
}

/// Flags for a session in this environment. `codex_home` is the chosen account's CODEX_HOME, if any.
pub fn launch(env: &Environment, codex_home: Option<&str>) -> Launch {
    let project = root(&env.id).ok().filter(|r| !list_skills(&r.join(".claude").join("skills")).is_empty());
    let cfg_path = codex_home.map(PathBuf::from).or_else(|| home().map(|h| h.join(".codex"))).map(|h| h.join("config.toml"));
    let cfg = cfg_path.and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default();
    let mut l = flags(&env.skills_off, &env.connectors_off, project.as_deref(), &cfg);
    // 5.11: the Omnex browser tools (a connector the owner can turn off per environment).
    if crate::chrome::settings().code_tools
        && !env.connectors_off.iter().any(|c| c == BROWSER_TOOLS)
        && let Ok(exe) = std::env::current_exe()
    {
        let (cfg_file, codex) = browser_tools(&exe);
        if let Ok(d) = crate::chrome::dir() {
            let p = d.join("mcp.json");
            if std::fs::write(&p, cfg_file.to_string()).is_ok() {
                l.mcp_config = Some(p.display().to_string());
            }
        }
        l.codex_config.extend(codex);
    }
    l
}

/// The connector name of the Omnex browser tools.
pub const BROWSER_TOOLS: &str = "omnex_chrome";

/// The MCP config for Claude Code and the overrides for Codex that start `omnex.exe --chrome-mcp` (pure, for tests).
pub fn browser_tools(exe: &Path) -> (Value, Vec<String>) {
    let p = exe.display().to_string();
    let cfg = json!({"mcpServers": {BROWSER_TOOLS: {"command": p, "args": ["--chrome-mcp"]}}});
    // TOML literal strings ('...') keep Windows backslashes as they are.
    let codex = vec![format!("mcp_servers.{BROWSER_TOOLS}.command='{}'", p.replace('\'', "")), format!("mcp_servers.{BROWSER_TOOLS}.args=['--chrome-mcp']")];
    (cfg, codex)
}

/// Copies a skill folder: no links, no build or git folders, and size limits.
fn copy_tree(src: &Path, dest: &Path) -> AppResult<()> {
    fn walk(src: &Path, dest: &Path, depth: usize, files: &mut usize, bytes: &mut u64) -> AppResult<()> {
        if depth > MAX_DEPTH {
            return Ok(());
        }
        std::fs::create_dir_all(dest).map_err(|e| invalid(format!("Couldn't create {}: {e}", dest.display())))?;
        let rd = std::fs::read_dir(src).map_err(|e| invalid(format!("Couldn't read {}: {e}", src.display())))?;
        for e in rd.flatten() {
            let Ok(t) = e.file_type() else { continue };
            let name = e.file_name();
            if t.is_symlink() || SKIP_DIRS.contains(&name.to_string_lossy().as_ref()) {
                continue;
            }
            let to = dest.join(&name);
            if t.is_dir() {
                walk(&e.path(), &to, depth + 1, files, bytes)?;
            } else if t.is_file() {
                *files += 1;
                *bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
                if *files > MAX_FILES || *bytes > MAX_BYTES {
                    return Err(invalid("That skill is too big (more than 200 files or 8 MB)."));
                }
                std::fs::copy(e.path(), &to).map_err(|e| invalid(format!("Couldn't copy {}: {e}", to.display())))?;
            }
        }
        Ok(())
    }
    let (mut files, mut bytes) = (0, 0);
    walk(src, dest, 0, &mut files, &mut bytes)
}

/// N196: how many skills load in a project's sessions: its own and the ones for every project, each
/// name once, without the ones turned off.
pub fn active_count(user: &[String], project: &[String], off: &[String]) -> usize {
    let mut on: Vec<&String> = user.iter().chain(project).filter(|n| !off.contains(n)).collect();
    on.sort();
    on.dedup();
    on.len()
}

/// Names of the skills for every project and of the environment's own skills.
fn skill_names(env_id: &str) -> AppResult<(Vec<String>, Vec<String>)> {
    let user = user_skills().into_iter().filter_map(|v| v["name"].as_str().map(str::to_string)).collect();
    let project = list_skills(&skills_dir(env_id)?).into_iter().map(|s| s.0).collect();
    Ok((user, project))
}

/// N196: refuses adding a skill to a project that already has 3 skills on.
pub fn check_add(env_id: &str, name: &str) -> AppResult<()> {
    let e = code()?.env(env_id)?;
    let (user, mut project) = skill_names(env_id)?;
    let before = active_count(&user, &project, &e.skills_off);
    project.push(name.to_string());
    match crate::skills::over_limit(before, active_count(&user, &project, &e.skills_off)) {
        Some(m) => Err(invalid(m)),
        None => Ok(()),
    }
}

/// Copies a skill folder into an environment and returns the skill's name.
fn add_from(env_id: &str, src: &Path) -> AppResult<String> {
    let (name, _) = read_skill(src).ok_or_else(|| invalid("That folder has no SKILL.md, so it isn't a skill."))?;
    let name = if valid_name(&name) { name } else { return Err(invalid("This skill's name can't be used. Use letters, numbers, - and _.")) };
    check_add(env_id, &name)?;
    let dir = skills_dir(env_id)?;
    let tmp = dir.join(format!(".omnex-tmp-{name}"));
    let _ = std::fs::remove_dir_all(&tmp);
    if let Err(e) = copy_tree(src, &tmp) {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(e);
    }
    let dest = dir.join(&name);
    if dest.exists() {
        std::fs::remove_dir_all(&dest).map_err(|e| invalid(format!("Couldn't replace the old copy: {e}")))?;
    }
    std::fs::rename(&tmp, &dest).map_err(|e| invalid(format!("Couldn't finish copying: {e}")))?;
    Ok(name)
}

/// Skills installed for every project: Claude Code's and Codex's skills folders, merged by name.
fn user_skills() -> Vec<Value> {
    let Some(h) = home() else { return vec![] };
    let mut out: Vec<Value> = vec![];
    for (agent, dir) in [("claude", h.join(".claude").join("skills")), ("codex", h.join(".codex").join("skills"))] {
        for (name, desc, path) in list_skills(&dir) {
            match out.iter_mut().find(|v| v["name"] == name.as_str()) {
                Some(v) => v[agent] = json!(true),
                None => out.push(json!({"name": name, "description": desc, "claude": agent == "claude", "codex": agent == "codex", "path": path.display().to_string()})),
            }
        }
    }
    out.sort_by_key(|v| v["name"].as_str().unwrap_or("").to_lowercase());
    out
}

/// What the Skills and connectors panel shows for one environment.
pub fn state(env_id: &str) -> AppResult<Value> {
    let c = code()?;
    let e = c.env(env_id)?;
    let connectors: Vec<Value> = super::app()
        .map(|a| crate::mcp::saved(&a.state::<crate::storage::Db>()))
        .unwrap_or_default()
        .into_iter()
        .map(|k| json!({"name": k.name, "kind": k.kind, "on": !e.connectors_off.contains(&k.name)}))
        .chain(std::iter::once(json!({"name": BROWSER_TOOLS, "kind": "Omnex browser tools (your Chrome or Edge)", "on": !e.connectors_off.iter().any(|c| c == BROWSER_TOOLS)})))
        .collect();
    let skills: Vec<Value> = user_skills()
        .into_iter()
        .map(|mut v| {
            let off = v["name"].as_str().is_some_and(|n| e.skills_off.iter().any(|o| o == n));
            v["on"] = json!(!off);
            v
        })
        .collect();
    let project: Vec<Value> = list_skills(&skills_dir(env_id)?).into_iter().map(|(n, d, _)| json!({"on": !e.skills_off.contains(&n), "name": n, "description": d})).collect();
    let (user, own) = skill_names(env_id)?;
    let active = active_count(&user, &own, &e.skills_off);
    Ok(json!({"connectors": connectors, "skills": skills, "project": project, "folder": skills_dir(env_id)?.display().to_string(), "active": active, "limit": crate::skills::MAX_ACTIVE}))
}

/// Saves which skills and connectors are off for an environment.
pub fn set(env_id: &str, skills_off: Vec<String>, connectors_off: Vec<String>) -> AppResult<Value> {
    let c = code()?;
    let clean = |v: Vec<String>| {
        let mut v: Vec<String> = v.into_iter().filter(|n| valid_name(n)).collect();
        v.sort();
        v.dedup();
        v
    };
    let skills_off = clean(skills_off);
    // N196: at most 3 skills on (turning skills off is always allowed).
    let (user, own) = skill_names(env_id)?;
    let before = active_count(&user, &own, &c.env(env_id)?.skills_off);
    if let Some(m) = crate::skills::over_limit(before, active_count(&user, &own, &skills_off)) {
        return Err(invalid(m));
    }
    {
        let mut st = c.state.lock().unwrap_or_else(|e| e.into_inner());
        let e = st.envs.iter_mut().find(|e| e.id == env_id).ok_or_else(|| invalid("Unknown environment."))?;
        e.skills_off = skills_off;
        e.connectors_off = clean(connectors_off);
    }
    c.save();
    emit(json!({"kind": "envs"}));
    state(env_id)
}

/// Adds a skill folder from this computer to an environment.
pub fn add_folder(env_id: &str, path: &str) -> AppResult<Value> {
    code()?.env(env_id)?;
    let p = PathBuf::from(path.trim());
    if !p.is_dir() {
        return Err(invalid("Choose a skill folder (it has a SKILL.md file)."));
    }
    let name = add_from(env_id, &p)?;
    Ok(json!({"name": name, "state": state(env_id)?}))
}

/// Copies a skill installed for every project into an environment; `turn_off` also turns the
/// everywhere copy off here so only the project copy loads.
pub fn copy_user(env_id: &str, name: &str, turn_off: bool) -> AppResult<Value> {
    let e = code()?.env(env_id)?;
    let src = user_skills()
        .into_iter()
        .find(|v| v["name"] == name)
        .and_then(|v| v["path"].as_str().map(PathBuf::from))
        .ok_or_else(|| invalid("That skill isn't installed."))?;
    let added = add_from(env_id, &src)?;
    if turn_off && !e.skills_off.iter().any(|s| s == name) {
        let mut off = e.skills_off.clone();
        off.push(name.to_string());
        set(env_id, off, e.connectors_off.clone())?;
    }
    Ok(json!({"name": added, "state": state(env_id)?}))
}

/// Removes one of an environment's own skills.
pub fn remove(env_id: &str, name: &str) -> AppResult<Value> {
    code()?.env(env_id)?;
    if !valid_name(name) {
        return Err(invalid("Unknown skill."));
    }
    let d = skills_dir(env_id)?.join(name);
    if d.is_dir() {
        std::fs::remove_dir_all(&d).map_err(|e| invalid(format!("Couldn't remove {}: {e}", d.display())))?;
    }
    state(env_id)
}

/// Deletes an environment's own skills when the environment goes.
pub fn forget(env_id: &str) {
    if let Ok(r) = root(env_id) {
        let _ = std::fs::remove_dir_all(r);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_checked() {
        assert!(valid_name("pdf-tools_2"));
        assert!(!valid_name(""));
        assert!(!valid_name(".system"));
        assert!(!valid_name("a b"));
        assert!(!valid_name("x'y"));
        assert!(!valid_name("a]b"));
    }

    #[test]
    fn active_skills_count_each_name_once() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(active_count(&s(&["pdf", "docx"]), &s(&["mine"]), &[]), 3);
        assert_eq!(active_count(&s(&["pdf", "docx"]), &s(&["pdf"]), &[]), 2, "a copy in the project counts once");
        assert_eq!(active_count(&s(&["pdf", "docx", "xlsx"]), &s(&["mine"]), &s(&["docx", "mine"])), 2, "turned off skills don't count");
        // A project with 3 on can't turn on a fourth or add one; it can always turn one off.
        let (user, project) = (s(&["a", "b", "c", "d"]), s(&[]));
        let before = active_count(&user, &project, &s(&["d"]));
        assert!(crate::skills::over_limit(before, active_count(&user, &project, &[])).is_some());
        assert!(crate::skills::over_limit(before, active_count(&user, &s(&["e"]), &s(&["d"]))).is_some());
        assert!(crate::skills::over_limit(before, active_count(&user, &project, &s(&["c", "d"]))).is_none());
    }

    #[test]
    fn codex_servers_are_found_in_config() {
        let cfg = "model = \"x\"\n\n[mcp_servers.github]\ncommand = \"gh\"\n\n  [mcp_servers.\"notion\"]\nurl = \"u\"\n";
        assert!(codex_has_server(cfg, "github"));
        assert!(codex_has_server(cfg, "notion"));
        assert!(!codex_has_server(cfg, "git"));
        assert!(!codex_has_server(cfg, "slack"));
    }

    #[test]
    fn flags_turn_things_off_for_both_agents() {
        let cfg = "[mcp_servers.github]\ncommand = \"gh\"\n";
        let l = flags(&["pdf".into(), "bad name".into()], &["github".into(), "slack".into()], Some(Path::new("D:/data/code/skills/e1")), cfg);
        assert_eq!(l.add_dir.as_deref(), Some("D:/data/code/skills/e1"));
        assert!(l.skill_roots[0].replace('\\', "/").ends_with("e1/.claude/skills"));
        assert_eq!(l.deny, vec!["Skill(pdf)", "mcp__github", "mcp__slack"]);
        assert_eq!(l.codex_config, vec!["skills.config=[{name='pdf',enabled=false}]", "mcp_servers.github.enabled=false"]);
        assert_eq!(flags(&[], &[], None, ""), Launch::default());
    }

    #[test]
    fn skill_folders_copy_without_links_or_build_folders() {
        let base = std::env::temp_dir().join(format!("omnex-tools-{}", std::process::id()));
        let src = base.join("my-skill");
        std::fs::create_dir_all(src.join("scripts")).unwrap();
        std::fs::create_dir_all(src.join("node_modules").join("x")).unwrap();
        std::fs::write(src.join("SKILL.md"), "---\nname: probe-skill\ndescription: Test.\n---\nBody").unwrap();
        std::fs::write(src.join("scripts").join("a.py"), "print(1)").unwrap();
        std::fs::write(src.join("node_modules").join("x").join("big.js"), "x").unwrap();
        assert_eq!(read_skill(&src), Some(("probe-skill".into(), "Test.".into())));
        std::fs::create_dir_all(base.join("not-a-skill")).unwrap();
        let listed = list_skills(&base);
        assert_eq!(listed.iter().map(|s| s.0.as_str()).collect::<Vec<_>>(), vec!["probe-skill"], "only folders with SKILL.md are skills");
        let dest = std::env::temp_dir().join(format!("omnex-tools-out-{}", std::process::id()));
        copy_tree(&src, &dest).unwrap();
        assert!(dest.join("SKILL.md").is_file() && dest.join("scripts").join("a.py").is_file());
        assert!(!dest.join("node_modules").exists());
        let _ = std::fs::remove_dir_all(&base);
        let _ = std::fs::remove_dir_all(&dest);
    }

    #[test]
    fn browser_tools_reach_both_agents() {
        let (cfg, codex) = browser_tools(Path::new(r"C:AppsOmnexomnex.exe"));
        assert_eq!(cfg["mcpServers"][BROWSER_TOOLS]["args"], json!(["--chrome-mcp"]));
        assert_eq!(cfg["mcpServers"][BROWSER_TOOLS]["command"], r"C:AppsOmnexomnex.exe");
        assert_eq!(codex[0], r"mcp_servers.omnex_chrome.command='C:AppsOmnexomnex.exe'");
        assert_eq!(codex[1], "mcp_servers.omnex_chrome.args=['--chrome-mcp']");
    }
}
