//! 5.8 (N104): connectors hub. Add an MCP server (GitHub, Notion, a database, your files…) once and Omnex
//! sets it up for Claude Code and Codex, on this computer's sign-in and every saved account, using the
//! CLIs' own `mcp add / list / remove` commands (Omnex never hand-edits their config files for this).
//! The list lives on this computer (device.* setting); tokens go to the OS credential vault.
//! 5.12 (CORE-19): Claude Code and Codex also keep the token values in their own config files
//! (~/.claude.json, ~/.codex/config.toml) in plain text, because that is where they read them; the
//! Connectors page says so.
use crate::{error::{AppError, AppResult}, providers::cli::{find_binary, Tool}, storage::Db};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::State;

const SETTING: &str = "device.mcpServers";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Connector {
    pub name: String,
    /// "stdio" (a command) or "http" (a URL).
    pub kind: String,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub url: String,
    /// Names of the environment variables (values are in the vault).
    #[serde(default)]
    pub env_keys: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorStatus {
    pub connector: Connector,
    /// Claude Code: "connected", "failed", "needs sign-in", "added" or "missing".
    pub claude: String,
    /// Codex: "added" or "missing".
    pub codex: String,
}

fn valid_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 40 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub(crate) fn saved(db: &Db) -> Vec<Connector> {
    db.setting_get(SETTING).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn vault(name: &str) -> AppResult<keyring::Entry> {
    crate::security::misc_entry(&format!("mcp:{name}"))
}

/// Claude Code folders (None = this computer's sign-in) and Codex folders, for every account.
fn homes(db: &Db) -> (Vec<Option<PathBuf>>, Vec<Option<PathBuf>>) {
    let (mut claude, mut codex) = (vec![None], vec![None]);
    for (a, dir) in crate::accounts::cli_profiles(db).unwrap_or_default() {
        if a.provider == "claude-cli" { claude.push(Some(dir)) } else if a.provider == "codex-cli" { codex.push(Some(dir)) }
    }
    (claude, codex)
}

/// 5.12 (CORE-21): one CLI call may take this long (`claude mcp list` health-checks every server).
const RUN_SECS: u64 = 20;

/// Runs the CLI without blocking a runtime thread, and gives up after RUN_SECS (the process is killed).
async fn run(tool: Tool, db: &Db, home: &Option<PathBuf>, args: &[String]) -> Result<String, String> {
    let path = db.provider_endpoint(if tool == Tool::Claude { "claude-cli" } else { "codex-cli" }).ok().flatten().unwrap_or_default();
    let bin = find_binary(tool, &path).ok_or_else(|| format!("{} isn't installed.", if tool == Tool::Claude { "Claude Code" } else { "Codex" }))?;
    let mut c = tokio::process::Command::new(bin);
    c.args(args).stdin(std::process::Stdio::null()).kill_on_drop(true);
    if let Some(h) = home {
        c.env(if tool == Tool::Claude { "CLAUDE_CONFIG_DIR" } else { "CODEX_HOME" }, h);
    }
    #[cfg(windows)]
    c.creation_flags(0x0800_0000);
    let out = match tokio::time::timeout(std::time::Duration::from_secs(RUN_SECS), c.output()).await {
        Err(_) => return Err(format!("no answer after {RUN_SECS} s")),
        Ok(r) => r.map_err(|e| e.to_string())?,
    };
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    if out.status.success() { Ok(text) } else { Err(text.trim().chars().take(300).collect()) }
}

/// 5.12 (CORE-20): on Windows, npx/npm/pnpm/yarn/bunx are .cmd scripts, which Claude Code and Codex can't
/// start directly; they run through `cmd /c`, as Claude Code's documentation says for native Windows.
fn stdio_command(c: &Connector, windows: bool) -> Vec<String> {
    let base = c.command.trim().to_ascii_lowercase();
    let base = base.strip_suffix(".cmd").unwrap_or(&base);
    let mut a = Vec::new();
    if windows && ["npx", "npm", "pnpm", "yarn", "bunx"].contains(&base) {
        a.extend(["cmd".to_string(), "/c".to_string()]);
    }
    a.push(c.command.clone());
    a.extend(c.args.iter().cloned());
    a
}

/// `claude mcp add` arguments for one connector (user scope, so every project sees it).
pub fn claude_add_args(c: &Connector, env: &[(String, String)]) -> Vec<String> {
    let mut a: Vec<String> = vec!["mcp".into(), "add".into(), "--scope".into(), "user".into()];
    if c.kind == "http" {
        a.extend(["--transport".into(), "http".into()]);
    }
    for (k, v) in env {
        a.extend(["-e".into(), format!("{k}={v}")]);
    }
    a.push(c.name.clone());
    if c.kind == "http" {
        a.push(c.url.clone());
    } else {
        a.push("--".into());
        a.extend(stdio_command(c, cfg!(windows)));
    }
    a
}

/// `codex mcp add` arguments for one connector.
pub fn codex_add_args(c: &Connector, env: &[(String, String)]) -> Vec<String> {
    let mut a: Vec<String> = vec!["mcp".into(), "add".into(), c.name.clone()];
    if c.kind == "http" {
        a.extend(["--url".into(), c.url.clone()]);
        return a;
    }
    for (k, v) in env {
        a.extend(["--env".into(), format!("{k}={v}")]);
    }
    a.push("--".into());
    a.extend(stdio_command(c, cfg!(windows)));
    a
}

/// Status of one connector from `claude mcp list` output ("name: … - ✓ Connected").
pub fn claude_state(list: &str, name: &str) -> String {
    let line = list.lines().find(|l| l.trim_start().starts_with(&format!("{name}:")));
    match line {
        None => "missing".into(),
        Some(l) if l.contains("Connected") => "connected".into(),
        Some(l) if l.contains("auth") || l.contains("Needs") => "needs sign-in".into(),
        Some(l) if l.contains("Failed") || l.contains('✗') => "failed".into(),
        Some(_) => "added".into(),
    }
}

/// Saved connectors with their status in Claude Code and Codex (this computer's sign-in).
#[tauri::command]
pub async fn mcp_list(db: State<'_, Db>) -> AppResult<Vec<ConnectorStatus>> {
    let list = saved(&db);
    if list.is_empty() {
        return Ok(vec![]);
    }
    let list_args = ["mcp".to_string(), "list".to_string()];
    let (claude, codex) = tokio::join!(run(Tool::Claude, &db, &None, &list_args), run(Tool::Codex, &db, &None, &list_args));
    let (claude, codex) = (claude.unwrap_or_default(), codex.unwrap_or_default());
    Ok(list
        .into_iter()
        .map(|c| ConnectorStatus { claude: claude_state(&claude, &c.name), codex: if codex.lines().any(|l| l.split_whitespace().next() == Some(c.name.as_str())) { "added".into() } else { "missing".into() }, connector: c })
        .collect())
}

/// Adds (or replaces) a connector in Claude Code and Codex for every account. Returns notes about anything that failed.
#[tauri::command]
pub async fn mcp_add(db: State<'_, Db>, connector: Connector, env: Vec<(String, String)>) -> AppResult<Vec<String>> {
    add(&db, connector, env).await
}

/// `mcp_add` for Omnex's own callers (5.14 N187: the Library's reader).
pub(crate) async fn add(db: &Db, connector: Connector, env: Vec<(String, String)>) -> AppResult<Vec<String>> {
    let mut c = connector;
    c.name = c.name.trim().to_lowercase().replace(' ', "-");
    if !valid_name(&c.name) {
        return Err(AppError::Invalid("Use a short name with letters, numbers and dashes.".into()));
    }
    if c.kind == "http" && !c.url.starts_with("https://") && !c.url.starts_with("http://127.0.0.1") && !c.url.starts_with("http://localhost") {
        return Err(AppError::Invalid("Use an https:// address (or a local one).".into()));
    }
    if c.kind != "http" && c.command.trim().is_empty() {
        return Err(AppError::Invalid("Enter the command that starts the server.".into()));
    }
    let env: Vec<(String, String)> = env.into_iter().filter(|(k, _)| !k.trim().is_empty()).collect();
    c.env_keys = env.iter().map(|(k, _)| k.clone()).collect();
    if !env.is_empty() {
        vault(&c.name)?.set_password(&serde_json::to_string(&env).unwrap_or_default()).map_err(|e| AppError::Vault(e.to_string()))?;
    }
    let (claude, codex) = homes(db);
    // 5.12 (CORE-21): every account at once instead of one after another.
    let (claude_add, codex_add) = (claude_add_args(&c, &env), codex_add_args(&c, &env));
    let claude_remove: Vec<String> = vec!["mcp".into(), "remove".into(), "--scope".into(), "user".into(), c.name.clone()];
    let codex_remove: Vec<String> = vec!["mcp".into(), "remove".into(), c.name.clone()];
    let db_ref: &Db = db;
    let one = |tool: Tool, h: &'static str, home: Option<PathBuf>, remove: &[String], add: &[String]| {
        let (remove, add) = (remove.to_vec(), add.to_vec());
        async move {
            let _ = run(tool, db_ref, &home, &remove).await;
            run(tool, db_ref, &home, &add).await.err().map(|e| format!("{h}{}: {e}", if home.is_some() { " (saved account)" } else { "" }))
        }
    };
    let jobs = claude.into_iter().map(|h| one(Tool::Claude, "Claude Code", h, &claude_remove, &claude_add)).chain(codex.into_iter().map(|h| one(Tool::Codex, "Codex", h, &codex_remove, &codex_add)));
    let notes: Vec<String> = futures_util::future::join_all(jobs).await.into_iter().flatten().collect();
    let mut list: Vec<Connector> = saved(db).into_iter().filter(|x| x.name != c.name).collect();
    list.push(c);
    db.setting_set(SETTING, &serde_json::to_string(&list).unwrap_or_default())?;
    Ok(notes)
}

/// Removes a connector from Claude Code and Codex on every account, and its token from the vault.
#[tauri::command]
pub async fn mcp_remove(db: State<'_, Db>, name: String) -> AppResult<()> {
    if !valid_name(&name) {
        return Err(AppError::Invalid("Unknown connector.".into()));
    }
    let (claude, codex) = homes(&db);
    let claude_remove: Vec<String> = vec!["mcp".into(), "remove".into(), "--scope".into(), "user".into(), name.clone()];
    let codex_remove: Vec<String> = vec!["mcp".into(), "remove".into(), name.clone()];
    let db_ref: &Db = &db;
    let jobs = claude.iter().map(|h| run(Tool::Claude, db_ref, h, &claude_remove)).chain(codex.iter().map(|h| run(Tool::Codex, db_ref, h, &codex_remove)));
    let _ = futures_util::future::join_all(jobs).await;
    if let Ok(e) = vault(&name) {
        let _ = e.delete_credential();
    }
    let list: Vec<Connector> = saved(&db).into_iter().filter(|x| x.name != name).collect();
    db.setting_set(SETTING, &serde_json::to_string(&list).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gh() -> Connector {
        Connector { name: "github".into(), kind: "stdio".into(), command: "npx".into(), args: vec!["-y".into(), "@modelcontextprotocol/server-github".into()], url: String::new(), env_keys: vec![] }
    }

    #[test]
    fn builds_cli_arguments() {
        let env = vec![("GITHUB_TOKEN".to_string(), "t".to_string())];
        let pre = if cfg!(windows) { "cmd /c " } else { "" };
        assert_eq!(claude_add_args(&gh(), &env).join(" "), format!("mcp add --scope user -e GITHUB_TOKEN=t github -- {pre}npx -y @modelcontextprotocol/server-github"));
        assert_eq!(codex_add_args(&gh(), &env).join(" "), format!("mcp add github --env GITHUB_TOKEN=t -- {pre}npx -y @modelcontextprotocol/server-github"));
        // CORE-20: only package-runner scripts get the cmd /c wrapper, and only on Windows.
        assert_eq!(stdio_command(&gh(), true)[..3], ["cmd", "/c", "npx"]);
        assert_eq!(stdio_command(&gh(), false)[0], "npx");
        let node = Connector { command: "node".into(), args: vec!["server.js".into()], ..gh() };
        assert_eq!(stdio_command(&node, true), ["node", "server.js"]);
        let http = Connector { name: "notion".into(), kind: "http".into(), command: String::new(), args: vec![], url: "https://mcp.notion.com/mcp".into(), env_keys: vec![] };
        assert_eq!(claude_add_args(&http, &[]).join(" "), "mcp add --scope user --transport http notion https://mcp.notion.com/mcp");
        assert_eq!(codex_add_args(&http, &[]).join(" "), "mcp add notion --url https://mcp.notion.com/mcp");
    }

    #[test]
    fn reads_claude_mcp_list_status() {
        let out = "Checking MCP server health...\n\ngithub: npx -y @modelcontextprotocol/server-github - ✓ Connected\nnotion: https://mcp.notion.com/mcp (HTTP) - ⚠ Needs authentication\ndb: node db.js - ✗ Failed to connect\n";
        assert_eq!(claude_state(out, "github"), "connected");
        assert_eq!(claude_state(out, "notion"), "needs sign-in");
        assert_eq!(claude_state(out, "db"), "failed");
        assert_eq!(claude_state(out, "slack"), "missing");
        assert!(valid_name("my-server_2") && !valid_name("bad name") && !valid_name(""));
    }
}
