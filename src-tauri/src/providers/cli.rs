//! Subscription bridge (4.4.1): chat through the official Claude Code and
//! OpenAI Codex command-line tools, using the plan the user signed in to
//! inside those tools. Omnex never sees or stores their credentials.
//!
//! Safety:
//! - Tools are disabled (Claude: `--tools ""`, no MCP, dontAsk) and Codex
//!   runs in a read-only sandbox; replies are text only.
//! - The process starts in an empty sandbox folder so no project config
//!   (CLAUDE.md, .mcp.json, AGENTS.md) is loaded.
//! - API-key variables are removed from the child environment: in `claude -p`
//!   an ANTHROPIC_API_KEY would silently override the subscription login
//!   (Anthropic, "Authentication", code.claude.com/docs/en/authentication).
//! - Cancel kills the process.
//!
//! Wire formats: Claude stream-json per code.claude.com/docs/en/headless;
//! Codex `exec --json` JSONL per learn.chatgpt.com/docs/non-interactive-mode.
//! The Codex parser is deliberately tolerant because parts of its event
//! format are not fully documented.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

use super::*;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tool {
    Claude,
    Codex,
    /// 5.9: Gemini CLI (npm @google/gemini-cli), signed in with a Google account.
    Gemini,
}

impl Tool {
    pub fn of(api: Api) -> Option<Tool> {
        match api {
            Api::CliClaude => Some(Tool::Claude),
            Api::CliCodex => Some(Tool::Codex),
            Api::CliGemini => Some(Tool::Gemini),
            _ => None,
        }
    }
    fn names(self) -> &'static [&'static str] {
        match self {
            Tool::Claude => &["claude.exe", "claude.cmd", "claude"],
            Tool::Codex => &["codex.exe", "codex.cmd", "codex"],
            Tool::Gemini => &["gemini.exe", "gemini.cmd", "gemini"],
        }
    }
    /// The Omnex provider id for this tool.
    pub fn provider_id(self) -> &'static str {
        match self {
            Tool::Claude => "claude-cli",
            Tool::Codex => "codex-cli",
            Tool::Gemini => "gemini-cli",
        }
    }
    pub fn display_name(self) -> &'static str {
        match self {
            Tool::Claude => "Claude Code",
            Tool::Codex => "Codex",
            Tool::Gemini => "Gemini CLI",
        }
    }
    pub fn install_command(self) -> &'static str {
        match self {
            Tool::Claude if cfg!(windows) => "winget install --id Anthropic.ClaudeCode -e",
            Tool::Claude => "curl -fsSL https://claude.ai/install.sh | bash",
            Tool::Codex => "npm install -g @openai/codex",
            Tool::Gemini => "npm install -g @google/gemini-cli",
        }
    }
    pub fn login_args(self) -> &'static [&'static str] {
        match self {
            Tool::Claude => &["auth", "login"],
            Tool::Codex => &["login"],
            // Gemini CLI asks you to sign in with Google the first time it runs.
            Tool::Gemini => &[],
        }
    }
    fn status_args(self) -> &'static [&'static str] {
        match self {
            Tool::Claude => &["auth", "status"],
            Tool::Codex => &["login", "status"],
            Tool::Gemini => &["--version"],
        }
    }
    /// Environment variables that would replace the subscription login.
    pub fn strip_env(self) -> &'static [&'static str] {
        match self {
            Tool::Claude => &[
                "ANTHROPIC_API_KEY",
                "ANTHROPIC_AUTH_TOKEN",
                "ANTHROPIC_BASE_URL",
                "CLAUDE_CODE_USE_BEDROCK",
                "CLAUDE_CODE_USE_VERTEX",
                "CLAUDE_CODE_USE_FOUNDRY",
            ],
            Tool::Codex => &["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"],
            Tool::Gemini => &["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI", "GOOGLE_CLOUD_PROJECT"],
        }
    }
}

/// Finds the CLI: explicit path (Connections → path) first, then PATH and the
/// usual install folders.
pub fn find_binary(tool: Tool, override_path: &str) -> Option<PathBuf> {
    let o = override_path.trim();
    if !o.is_empty() {
        let p = PathBuf::from(o);
        return p.is_file().then_some(p);
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home = Path::new(&home);
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".claude").join("local"));
        dirs.push(home.join(".npm-global").join("bin"));
    }
    // macOS: apps launched from Finder get a minimal PATH, so add the usual places.
    if cfg!(target_os = "macos") {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(Path::new(&appdata).join("npm"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join("Microsoft").join("WinGet").join("Links"));
    }
    for d in dirs {
        for n in tool.names() {
            let p = d.join(n);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn sandbox_dir() -> PathBuf {
    let d = std::env::temp_dir().join("omnex-cli-sandbox");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn command(tool: Tool, bin: &Path) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(bin);
    for k in tool.strip_env() {
        c.env_remove(k);
    }
    if let Some((key,value)) = crate::accounts::cli_env(tool.provider_id()) {
        c.env(key,value);
        if tool == Tool::Claude { c.env_remove("CLAUDE_SECURESTORAGE_CONFIG_DIR"); c.env_remove("CLAUDE_CODE_OAUTH_TOKEN"); }
    }
    c.current_dir(sandbox_dir()).kill_on_drop(true);
    #[cfg(windows)]
    {
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// 5.12 (CHAT-18): an npm install of a CLI (codex.cmd, gemini.cmd) runs node under cmd.exe, and killing
/// the direct child leaves node running (and spending plan usage). This ends the whole process tree:
/// on Stop, on the idle timeout, and when the turn is dropped before the CLI exits.
struct TreeKill(Option<u32>);

impl TreeKill {
    fn kill_now(&mut self) {
        #[cfg(windows)]
        if let Some(pid) = self.0.take() {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .creation_flags(0x0800_0000)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
        #[cfg(not(windows))]
        let _ = self.0;
        self.0 = None;
    }
}

impl Drop for TreeKill {
    fn drop(&mut self) {
        self.kill_now();
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Auth {
    NotInstalled,
    SignedOut,
    SignedIn(String),
}

/// Zero-token sign-in check (`claude auth status` / `codex login status`).
pub async fn auth_status(tool: Tool, override_path: &str) -> Auth {
    let Some(bin) = find_binary(tool, override_path) else { return Auth::NotInstalled };
    if tool == Tool::Gemini {
        return gemini_auth();
    }
    let mut c = command(tool, &bin);
    c.args(tool.status_args()).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let Ok(out) = tokio::time::timeout(Duration::from_secs(10), c.output()).await else { return Auth::SignedOut };
    let Ok(out) = out else { return Auth::NotInstalled };
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    if !out.status.success() || text.to_lowercase().contains("not logged in") {
        return Auth::SignedOut;
    }
    let how = serde_json::from_str::<Value>(text.trim())
        .ok()
        .and_then(|v| v.get("authMethod").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| text.lines().next().unwrap_or("signed in").trim().chars().take(60).collect());
    if how == "none" {
        return Auth::SignedOut;
    }
    Auth::SignedIn(how)
}

/// 5.9: Gemini CLI keeps its Google sign-in in ~/.gemini (oauth_creds.json); no status command exists.
fn gemini_auth() -> Auth {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default();
    let dir = home.join(".gemini");
    if dir.join("oauth_creds.json").is_file() {
        let who = std::fs::read_to_string(dir.join("google_accounts.json"))
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .and_then(|v| v.get("active").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| "Google account".into());
        Auth::SignedIn(who)
    } else {
        Auth::SignedOut
    }
}

pub fn models(tool: Tool) -> Vec<ModelInfo> {
    let m = |id: &str, label: &str, ctx: u64| ModelInfo { id: id.into(), label: label.into(), context_tokens: Some(ctx), cloud: false };
    match tool {
        Tool::Claude => vec![
            m("default", "Claude · plan default", 200_000),
            m("opus", "Claude Opus (plan)", 200_000),
            m("sonnet", "Claude Sonnet (plan)", 200_000),
            m("haiku", "Claude Haiku (plan)", 200_000),
        ],
        Tool::Codex => vec![m("default", "ChatGPT/Codex · plan default", 128_000)],
        Tool::Gemini => vec![
            m("default", "Gemini · account default", 1_000_000),
            // 5.12 (CHAT-36): the current models of the price catalog; 2.5 Pro stays for older CLI versions.
            m("gemini-4-neon", "Gemini 4 Neon (account)", 1_000_000),
            m("gemini-4-carbon", "Gemini 4 Carbon (account)", 1_000_000),
            m("gemini-4-argon", "Gemini 4 Argon (account)", 1_000_000),
            m("gemini-3.8-flash", "Gemini 3.8 Flash (account)", 1_000_000),
            m("gemini-2.5-pro", "Gemini 2.5 Pro (account)", 1_000_000),
        ],
    }
}

/// The CLIs take one prompt; Omnex's context builder already chose the
/// history, so it is sent as a labeled transcript.
pub fn transcript(req: &ChatRequest, include_system: bool) -> String {
    let mut s = String::new();
    if include_system && let Some(sys) = &req.system {
        s.push_str("<instructions>\n");
        s.push_str(sys);
        s.push_str("\n</instructions>\n\n");
    }
    let dropped_images: usize = req.messages.iter().map(|m| m.images.len()).sum();
    if req.messages.len() == 1 {
        s.push_str(&req.messages[0].text);
    } else {
        s.push_str("<conversation>\n");
        for m in &req.messages {
            let who = if m.role == Role::User { "User" } else { "Assistant" };
            s.push_str(&format!("{who}: {}\n\n", m.text));
        }
        s.push_str("</conversation>\n\nReply to the user's last message. Do not repeat the conversation.");
    }
    if dropped_images > MAX_IMAGES {
        s.push_str(&format!("\n\n[Note: the user attached {dropped_images} images; the first {MAX_IMAGES} are included.]"));
    }
    s
}

/// 5.9: pictures passed to Claude Code (stream-json input) and Codex (--image files).
pub const MAX_IMAGES: usize = 5;

/// Every attached picture in the conversation, the newest MAX_IMAGES, in order (pure, for tests).
pub fn images_of(req: &ChatRequest) -> Vec<&ImagePart> {
    let mut v: Vec<&ImagePart> = req.messages.iter().rev().flat_map(|m| m.images.iter()).collect();
    v.truncate(MAX_IMAGES);
    v.reverse();
    v
}

/// Claude Code's stream-json input: one user message with the pictures and the transcript (pure, for tests).
pub fn claude_stream_input(images: &[&ImagePart], text: &str) -> String {
    let mut content: Vec<Value> = images
        .iter()
        .map(|i| serde_json::json!({"type": "image", "source": {"type": "base64", "media_type": i.media_type, "data": i.base64}}))
        .collect();
    content.push(serde_json::json!({"type": "text", "text": text}));
    serde_json::json!({"type": "user", "message": {"role": "user", "content": content}}).to_string() + "\n"
}

/// Pictures written to temporary files for Codex's --image (removed when this drops).
pub struct TempImages(pub Vec<PathBuf>);
impl Drop for TempImages {
    fn drop(&mut self) {
        for p in &self.0 {
            let _ = std::fs::remove_file(p);
        }
    }
}
fn temp_images(images: &[&ImagePart]) -> TempImages {
    use base64::Engine;
    let dir = std::env::temp_dir();
    let files = images
        .iter()
        .filter_map(|i| {
            let ext = match i.media_type.as_str() { "image/jpeg" => "jpg", "image/gif" => "gif", "image/webp" => "webp", _ => "png" };
            let bytes = base64::engine::general_purpose::STANDARD.decode(&i.base64).ok()?;
            let path = dir.join(format!("omnex-img-{}.{ext}", uuid::Uuid::new_v4().simple()));
            std::fs::write(&path, bytes).ok()?;
            Some(path)
        })
        .collect();
    TempImages(files)
}

/// 5.12 (CHAT-06): a long system prompt (deep research, big memories or knowledge) would pass the
/// Windows command-line limit (32,767 characters), so only a short one goes on the command line;
/// a long one goes into the stdin transcript instead.
pub const SYSTEM_ARG_MAX: usize = 8_000;

pub fn system_in_args(req: &ChatRequest) -> bool {
    req.system.as_ref().is_some_and(|s| s.chars().count() <= SYSTEM_ARG_MAX)
}

pub fn args(tool: Tool, req: &ChatRequest) -> Vec<String> {
    let mut a: Vec<String> = Vec::new();
    match tool {
        Tool::Claude => {
            for x in [
                "-p",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages",
                "--tools",
                "",
                "--disallowedTools",
                "mcp__*",
                "--strict-mcp-config",
                "--permission-mode",
                "dontAsk",
                "--max-turns",
                "1",
            ] {
                a.push(x.into());
            }
            match &req.session {
                Some(s) if s.resume => a.extend(["--resume".to_string(), s.id.clone()]),
                Some(s) => a.extend(["--session-id".to_string(), s.id.clone()]),
                None => a.push("--no-session-persistence".into()),
            }
            if req.model != "default" {
                a.push("--model".into());
                a.push(req.model.clone());
            }
            if let Some(sys) = req.system.as_ref().filter(|_| system_in_args(req)) {
                a.push("--append-system-prompt".into());
                a.push(sys.clone());
            }
        }
        Tool::Codex => {
            // Not --ephemeral: sessions are kept so they show up in `codex resume` (N13).
            for x in ["exec", "--json", "--sandbox", "read-only", "--skip-git-repo-check"] {
                a.push(x.into());
            }
            // 5.8 (N55): reasoning effort for this chat ("off" = minimal).
            if !req.thinking.is_empty() {
                let effort = if req.thinking == "off" { "minimal" } else { req.thinking.as_str() };
                a.push("-c".into());
                a.push(format!("model_reasoning_effort=\"{effort}\""));
            }
            if req.model != "default" {
                a.push("--model".into());
                a.push(req.model.clone());
            }
            a.push("-".into()); // prompt from stdin
        }
        Tool::Gemini => {
            // Headless mode: the transcript comes on stdin, -p adds the instruction after it.
            for x in ["--output-format", "stream-json", "-p", "Reply to the user's last message above."] {
                a.push(x.into());
            }
            if req.model != "default" {
                a.push("-m".into());
                a.push(req.model.clone());
            }
        }
    }
    a
}

#[derive(Default, Debug)]
pub struct GeminiState {
    pub any_text: bool,
    pub usage: Usage,
    pub done: bool,
    pub error: Option<String>,
}

/// One line of Gemini CLI output: stream-json events, or plain text from builds without it.
pub fn gemini_line(line: &str, st: &mut GeminiState, on_delta: &mut (dyn FnMut(&str) + Send)) {
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        if !line.trim().is_empty() {
            st.any_text = true;
            on_delta(&format!("{line}\n"));
        }
        return;
    };
    match v.get("type").and_then(Value::as_str).unwrap_or("") {
        "message" if v.get("role").and_then(Value::as_str) == Some("assistant") => {
            if let Some(t) = v.get("content").and_then(Value::as_str) {
                st.any_text = true;
                on_delta(t);
            }
        }
        "result" => {
            st.done = true;
            let stats = v.get("stats").cloned().unwrap_or(Value::Null);
            st.usage.input_tokens = stats.get("input_tokens").and_then(Value::as_u64);
            st.usage.output_tokens = stats.get("output_tokens").and_then(Value::as_u64);
            if v.get("status").and_then(Value::as_str) == Some("error") {
                st.error = v.pointer("/error/message").and_then(Value::as_str).map(str::to_string).or(Some("Gemini reported an error.".into()));
            }
        }
        "error" => st.error = v.get("message").and_then(Value::as_str).map(str::to_string).or(Some("Gemini reported an error.".into())),
        _ => {}
    }
}

// ---------- parsers (pure, unit-tested) ----------

#[derive(Default, Debug)]
pub struct ClaudeState {
    pub streamed: bool,
    pub fallback_text: String,
    pub stop_reason: Option<String>,
    pub usage: Usage,
    pub done: bool,
    /// 5.8.4: thinking arrived as deltas (so whole thinking blocks are not repeated).
    pub thought_streamed: bool,
    pub error: Option<String>,
}

pub fn claude_line(line: &str, st: &mut ClaudeState, on_delta: &mut (dyn FnMut(&str) + Send)) {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return };
    match v.get("type").and_then(Value::as_str) {
        Some("stream_event") => {
            let ev = &v["event"];
            match ev.get("type").and_then(Value::as_str) {
                Some("content_block_delta") if ev.pointer("/delta/type").and_then(Value::as_str) == Some("text_delta") => {
                    if let Some(t) = ev.pointer("/delta/text").and_then(Value::as_str) {
                        st.streamed = true;
                        on_delta(t);
                    }
                }
                // 5.8.4: Claude Code's thinking, shown folded above the answer.
                Some("content_block_delta") if ev.pointer("/delta/type").and_then(Value::as_str) == Some("thinking_delta") => {
                    if let Some(t) = ev.pointer("/delta/thinking").and_then(Value::as_str) {
                        st.thought_streamed = true;
                        on_delta(&super::reasoning(t));
                    }
                }
                Some("message_delta") => {
                    if let Some(r) = ev.pointer("/delta/stop_reason").and_then(Value::as_str) {
                        st.stop_reason = Some(r.into());
                    }
                }
                _ => {}
            }
        }
        Some("assistant") => {
            if let Some(blocks) = v.pointer("/message/content").and_then(Value::as_array) {
                for b in blocks {
                    if b.get("type").and_then(Value::as_str) == Some("text")
                        && let Some(t) = b.get("text").and_then(Value::as_str)
                    {
                        st.fallback_text.push_str(t);
                    }
                    // Whole thinking blocks (when partial messages aren't streamed).
                    if !st.thought_streamed
                        && b.get("type").and_then(Value::as_str) == Some("thinking")
                        && let Some(t) = b.get("thinking").and_then(Value::as_str).filter(|t| !t.is_empty())
                    {
                        on_delta(&super::reasoning(&format!("{t}
")));
                    }
                }
            }
        }
        Some("result") => {
            st.done = true;
            st.usage.input_tokens = v.pointer("/usage/input_tokens").and_then(Value::as_u64);
            st.usage.output_tokens = v.pointer("/usage/output_tokens").and_then(Value::as_u64);
            if let Some(r) = v.get("stop_reason").and_then(Value::as_str) {
                st.stop_reason = Some(r.into());
            }
            if v.get("is_error").and_then(Value::as_bool) == Some(true) {
                let msg = v
                    .get("errors")
                    .and_then(Value::as_array)
                    .map(|e| e.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("; "))
                    .filter(|s| !s.is_empty())
                    .or_else(|| v.get("result").and_then(Value::as_str).map(str::to_string))
                    .unwrap_or_else(|| v.get("subtype").and_then(Value::as_str).unwrap_or("error").to_string());
                st.error = Some(msg);
            } else if !st.streamed {
                let text = v.get("result").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| st.fallback_text.clone());
                if !text.is_empty() {
                    st.streamed = true;
                    on_delta(&text);
                }
            }
        }
        _ => {}
    }
}

#[derive(Default, Debug)]
pub struct CodexState {
    /// item id → characters already emitted (items may update incrementally).
    emitted: std::collections::HashMap<String, usize>,
    pub any_text: bool,
    pub usage: Usage,
    pub done: bool,
    pub error: Option<String>,
}

fn codex_item_text(item: &Value) -> Option<String> {
    if let Some(t) = item.get("text").and_then(Value::as_str) {
        return Some(t.to_string());
    }
    item.get("content").and_then(Value::as_array).map(|parts| {
        parts.iter().filter_map(|p| p.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("")
    })
}

pub fn codex_line(line: &str, st: &mut CodexState, on_delta: &mut (dyn FnMut(&str) + Send)) {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return };
    let ty = v.get("type").and_then(Value::as_str).unwrap_or("");
    match ty {
        "item.started" | "item.updated" | "item.completed" => {
            let item = &v["item"];
            let itype = item.get("type").or_else(|| item.get("item_type")).and_then(Value::as_str).unwrap_or("");
            // 5.8.4: Codex's reasoning summaries, shown folded above the answer.
            if itype == "reasoning" {
                let id = format!("r:{}", item.get("id").and_then(Value::as_str).unwrap_or("item"));
                if let Some(text) = codex_item_text(item) {
                    let already = *st.emitted.get(&id).unwrap_or(&0);
                    let chars: Vec<char> = text.chars().collect();
                    if chars.len() > already {
                        let new: String = chars[already..].iter().collect();
                        on_delta(&super::reasoning(&new));
                        st.emitted.insert(id, chars.len());
                    }
                }
            }
            if itype == "agent_message" || itype == "assistant_message" {
                let id = item.get("id").and_then(Value::as_str).unwrap_or("item").to_string();
                if let Some(text) = codex_item_text(item) {
                    let already = *st.emitted.get(&id).unwrap_or(&0);
                    let chars: Vec<char> = text.chars().collect();
                    if chars.len() > already {
                        let new: String = chars[already..].iter().collect();
                        st.any_text = true;
                        on_delta(&new);
                        st.emitted.insert(id, chars.len());
                    }
                }
            }
        }
        "turn.completed" => {
            st.done = true;
            st.usage.input_tokens = v.pointer("/usage/input_tokens").and_then(Value::as_u64);
            st.usage.output_tokens = v.pointer("/usage/output_tokens").and_then(Value::as_u64);
        }
        "turn.failed" | "error" => {
            let msg = v
                .pointer("/error/message")
                .or_else(|| v.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("Codex reported an error.")
                .to_string();
            st.error = Some(msg);
        }
        _ => {
            // Older Codex builds: {"msg":{"type":"agent_message","message":"..."}}
            if let Some(msg) = v.get("msg") {
                match msg.get("type").and_then(Value::as_str) {
                    Some("agent_message") => {
                        if let Some(t) = msg.get("message").and_then(Value::as_str) {
                            st.any_text = true;
                            on_delta(t);
                        }
                    }
                    Some("task_complete") => st.done = true,
                    Some("error") => st.error = msg.get("message").and_then(Value::as_str).map(str::to_string),
                    _ => {}
                }
            }
        }
    }
}

fn classify(msg: &str) -> ProviderError {
    let l = msg.to_lowercase();
    if l.contains("not logged in") || l.contains("authentication") || l.contains("login") || l.contains("unauthorized") || l.contains("401") {
        ProviderError::Auth(format!("{msg} (sign in again from Connections)"))
    } else if l.contains("rate limit") || l.contains("usage limit") || l.contains("limit reached") || l.contains("429") || l.contains("quota") {
        ProviderError::RateLimited { message: msg.to_string(), retry_after_secs: None }
    } else if l.contains("overloaded") || l.contains("timeout") || l.contains("network") || l.contains("5") && l.contains("server") {
        ProviderError::Transient(msg.to_string())
    } else {
        ProviderError::Invalid(msg.to_string())
    }
}

/// Runs one turn through the CLI and streams the reply.
pub async fn stream_chat(
    tool: Tool,
    override_path: &str,
    req: &ChatRequest,
    cancel: &AtomicBool,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, ProviderError> {
    let bin = find_binary(tool, override_path).ok_or_else(|| {
        ProviderError::Invalid(format!("The {} isn't installed. Install it from Connections.", tool.display_name()))
    })?;
    let mut c = command(tool, &bin);
    // 5.8 (N55): Claude Code takes its thinking budget from MAX_THINKING_TOKENS ("off" = 0).
    if tool == Tool::Claude && !req.thinking.is_empty() {
        c.env("MAX_THINKING_TOKENS", super::thinking_budget(&req.thinking).unwrap_or(0).to_string());
    }
    // 5.9: attached pictures reach the AI (Claude Code: stream-json input; Codex: --image files).
    let pics = images_of(req);
    let temp = if tool == Tool::Codex && !pics.is_empty() { temp_images(&pics) } else { TempImages(vec![]) };
    let mut a = args(tool, req);
    if tool == Tool::Claude && !pics.is_empty() {
        a.splice(1..1, ["--input-format".to_string(), "stream-json".to_string()]);
    }
    if tool == Tool::Codex && !temp.0.is_empty() {
        let at = a.len() - 1; // before the final "-" (prompt from stdin)
        let extra: Vec<String> = temp.0.iter().flat_map(|p| ["--image".to_string(), p.display().to_string()]).collect();
        a.splice(at..at, extra);
    }
    c.args(a).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| ProviderError::Transient(format!("Couldn't start {}: {e}", bin.display())))?;
    let mut tree = TreeKill(child.id());

    // Prompt over stdin (Claude: a short system prompt goes via --append-system-prompt).
    let text = transcript(req, tool != Tool::Claude || !system_in_args(req));
    let prompt = if tool == Tool::Claude && !pics.is_empty() { claude_stream_input(&pics, &text) } else { text };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes()).await; // a closed pipe is reported via exit status
        let _ = stdin.shutdown().await;
    }
    let _keep_images = temp;
    let mut stderr = child.stderr.take();
    let err_task = tokio::spawn(async move {
        let mut s = String::new();
        if let Some(e) = stderr.as_mut() {
            let _ = e.read_to_string(&mut s).await;
        }
        s
    });

    let stdout = child.stdout.take().ok_or_else(|| ProviderError::Transient("No output pipe.".into()))?;
    let mut lines = BufReader::new(stdout).lines();
    let mut cst = ClaudeState::default();
    let mut xst = CodexState::default();
    let mut gst = GeminiState::default();
    let mut idle = Duration::ZERO;
    const TICK: Duration = Duration::from_millis(200);
    loop {
        if cancel.load(Ordering::SeqCst) {
            tree.kill_now();
            let _ = child.kill().await;
            return Ok(Outcome { finish: Finish::Cancelled, usage: Usage::default() });
        }
        match tokio::time::timeout(TICK, lines.next_line()).await {
            Err(_) => {
                idle += TICK;
                if idle >= Duration::from_secs(240) {
                    tree.kill_now();
                    let _ = child.kill().await;
                    return Err(ProviderError::Transient("No output from the CLI for 4 minutes.".into()));
                }
            }
            Ok(Ok(Some(line))) => {
                idle = Duration::ZERO;
                match tool {
                    Tool::Claude => claude_line(&line, &mut cst, on_delta),
                    Tool::Codex => codex_line(&line, &mut xst, on_delta),
                    Tool::Gemini => gemini_line(&line, &mut gst, on_delta),
                }
            }
            Ok(Ok(None)) => break,
            Ok(Err(e)) => return Err(ProviderError::Transient(e.to_string())),
        }
    }
    let status = child.wait().await.map_err(|e| ProviderError::Transient(e.to_string()))?;
    tree.0 = None; // exited by itself
    let stderr_text: String = err_task.await.unwrap_or_default();
    let tail: String = stderr_text.trim().lines().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" ");

    match tool {
        Tool::Claude => {
            if let Some(e) = cst.error {
                return Err(classify(&e));
            }
            if !cst.done && !cst.streamed {
                return Err(classify(if tail.is_empty() { "Claude Code exited without a reply." } else { &tail }));
            }
            let finish = match cst.stop_reason.as_deref() {
                Some("max_tokens") => Finish::Length,
                Some("refusal") => Finish::Refusal,
                _ => Finish::Complete,
            };
            Ok(Outcome { finish, usage: cst.usage })
        }
        Tool::Codex => {
            if let Some(e) = xst.error {
                return Err(classify(&e));
            }
            if !xst.any_text && !status.success() {
                return Err(classify(if tail.is_empty() { "Codex exited without a reply." } else { &tail }));
            }
            if !xst.any_text {
                return Err(ProviderError::Transient("Codex returned no message.".into()));
            }
            Ok(Outcome { finish: Finish::Complete, usage: xst.usage })
        }
        Tool::Gemini => {
            if let Some(e) = gst.error {
                return Err(classify(&e));
            }
            if !gst.any_text {
                return Err(classify(if tail.is_empty() { "Gemini CLI exited without a reply. Open it once in a terminal to sign in with Google." } else { &tail }));
            }
            Ok(Outcome { finish: Finish::Complete, usage: gst.usage })
        }
    }
}

/// The exact text after `cmd.exe /k` (or `/c`). cmd.exe has its own quoting:
/// wrapping the whole command in one extra pair of quotes keeps a quoted
/// program path intact (`""C:\path\claude.exe" auth login"`). Rust's normal
/// argument escaping turns inner quotes into `\"`, which cmd.exe does not
/// understand, so this string must be passed with `raw_arg`.
pub fn cmd_line(bin: &Path, args: &[&str]) -> String {
    format!("\"\"{}\" {}\"", bin.display(), args.join(" "))
}

/// Opens a new console window running `cmd.exe /k <line>`.
fn open_console(line: &str, strip: &[&str], profile: Option<(&str,String)>) -> Result<(), String> {
    open_console_in(&sandbox_dir(), line, strip, profile)
}

/// 5.10: like `open_console`, in a chosen folder (Code page: Open in terminal).
pub fn open_console_in(dir: &Path, line: &str, strip: &[&str], profile: Option<(&str,String)>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("cmd.exe");
        c.raw_arg(format!("/k {line}")).current_dir(dir).creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
        for k in strip {
            c.env_remove(k);
        }
        if let Some((key,value)) = &profile { c.env(key,value); c.env_remove("CLAUDE_SECURESTORAGE_CONFIG_DIR"); c.env_remove("CLAUDE_CODE_OAUTH_TOKEN"); }
        c.spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        // Terminal.app via AppleScript. The env vars are unset inside the shell.
        let unset: String = strip.iter().map(|k| format!("unset {k}; ")).collect();
        let profile_env = profile.as_ref().map(|(key,value)|format!("unset CLAUDE_SECURESTORAGE_CONFIG_DIR CLAUDE_CODE_OAUTH_TOKEN; export {key}={}; ",sh_quote(value))).unwrap_or_default();
        let script_line = format!("cd {}; {unset}{profile_env}{line}", sh_quote(&dir.display().to_string()));
        let esc = script_line.replace('\\', "\\\\").replace('"', "\\\"");
        std::process::Command::new("osascript")
            .args(["-e", &format!("tell application \"Terminal\" to do script \"{esc}\""), "-e", "tell application \"Terminal\" to activate"])
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (dir, line, strip, profile);
        Err("Opening a terminal is not supported on this system yet.".into())
    }
}

/// POSIX single-quote quoting for the macOS terminal line.
#[cfg_attr(windows, allow(dead_code))]
fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// The command line for a new terminal: cmd.exe quoting on Windows, POSIX shell quoting elsewhere.
pub fn term_line(bin: &Path, args: &[&str]) -> String {
    if cfg!(windows) {
        cmd_line(bin, args)
    } else {
        let mut v = vec![sh_quote(&bin.display().to_string())];
        v.extend(args.iter().map(|a| a.to_string()));
        v.join(" ")
    }
}

/// Opens a terminal with the Claude Code session for this chat (N13).
pub fn open_session(tool: Tool, override_path: &str, session_id: &str) -> Result<(), String> {
    let bin = find_binary(tool, override_path).ok_or("Install the CLI first.")?;
    if !session_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Invalid session id.".into());
    }
    open_console(&term_line(&bin, &["--resume", session_id]), tool.strip_env(), crate::accounts::cli_env(if tool == Tool::Claude {"claude-cli"} else {"codex-cli"}))
}

/// 5.8 (N99): reopens a session in a terminal on the account it ran on (home None = this computer's sign-in).
pub fn resume_in(tool: Tool, override_path: &str, session_id: &str, home: Option<String>) -> Result<(), String> {
    let bin = find_binary(tool, override_path).ok_or("Install the CLI first.")?;
    if session_id.is_empty() || !session_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Invalid session id.".into());
    }
    let args: [&str; 2] = if tool == Tool::Claude { ["--resume", session_id] } else { ["resume", session_id] };
    let profile = home.map(|h| (if tool == Tool::Claude { "CLAUDE_CONFIG_DIR" } else { "CODEX_HOME" }, h));
    open_console(&term_line(&bin, &args), tool.strip_env(), profile)
}

/// Opens a visible terminal running the CLI's sign-in (the user completes it
/// in their browser; Omnex never handles the credentials).
pub fn open_sign_in(tool: Tool, override_path: &str) -> Result<(), String> {
    let bin = find_binary(tool, override_path).ok_or("Install the CLI first.")?;
    open_console(&term_line(&bin, tool.login_args()), tool.strip_env(), crate::accounts::cli_env(if tool == Tool::Claude {"claude-cli"} else {"codex-cli"}))
}

/// Opens a visible terminal running the official install command, only when
/// the user clicks Install.
pub fn open_install(tool: Tool) -> Result<(), String> {
    open_console(tool.install_command(), &[], None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gemini_cli_args_and_stream() {
        let a = args(Tool::Gemini, &req("gemini-2.5-pro", 1)).join(" ");
        assert!(a.contains("--output-format stream-json") && a.contains("-m gemini-2.5-pro"));
        assert!(!args(Tool::Gemini, &req("default", 1)).contains(&"-m".to_string()));
        let mut out = String::new();
        let mut st = GeminiState::default();
        {
            let mut sink = |d: &str| out.push_str(d);
            for l in [
                r#"{"type":"init","session_id":"s","model":"gemini-2.5-pro"}"#,
                r#"{"type":"message","role":"user","content":"hi"}"#,
                r#"{"type":"message","role":"assistant","content":"Hel","delta":true}"#,
                r#"{"type":"message","role":"assistant","content":"lo","delta":true}"#,
                r#"{"type":"result","status":"success","stats":{"input_tokens":12,"output_tokens":3}}"#,
            ] {
                gemini_line(l, &mut st, &mut sink);
            }
        }
        assert_eq!(out, "Hello");
        assert!(st.done && st.usage.output_tokens == Some(3));
        let mut plain = String::new();
        let mut st2 = GeminiState::default();
        gemini_line("Plain answer", &mut st2, &mut |d: &str| plain.push_str(d));
        assert!(st2.any_text && plain.starts_with("Plain answer"));
        assert_eq!(Tool::Gemini.provider_id(), "gemini-cli");
    }

    #[test]
    fn pictures_reach_the_cli() {
        let img = |n: &str| ImagePart { media_type: "image/png".into(), base64: n.into() };
        let mut r = req("default", 1);
        r.messages[0].images = vec![img("AAAA")];
        let pics = images_of(&r);
        assert_eq!(pics.len(), 1);
        let line = claude_stream_input(&pics, "what is this?");
        let v: Value = serde_json::from_str(line.trim()).unwrap();
        assert_eq!(v["message"]["content"][0]["type"], "image");
        assert_eq!(v["message"]["content"][1]["text"], "what is this?");
        assert!(!transcript(&r, false).contains("cannot be passed"), "pictures are passed now");
        let mut many = req("default", 1);
        many.messages[0].images = (0..7).map(|i| img(&i.to_string())).collect();
        assert_eq!(images_of(&many).len(), MAX_IMAGES);
    }

    fn req(model: &str, n: usize) -> ChatRequest {
        let mut messages = Vec::new();
        for i in 0..n {
            messages.push(ChatMessage { role: if i % 2 == 0 { Role::User } else { Role::Assistant }, text: format!("m{i}"), images: vec![] });
        }
        ChatRequest { model: model.into(), system: Some("Be brief".into()), messages, max_tokens: 0 , session: None, thinking: String::new() }
    }

    #[test]
    fn claude_args_are_locked_down() {
        let a = args(Tool::Claude, &req("sonnet", 1));
        let j = a.join(" ");
        assert!(j.starts_with("-p --output-format stream-json --verbose --include-partial-messages"));
        let i = a.iter().position(|x| x == "--tools").unwrap();
        assert_eq!(a[i + 1], "");
        assert!(j.contains("--permission-mode dontAsk") && j.contains("--strict-mcp-config") && j.contains("--max-turns 1"));
        assert!(j.contains("--model sonnet") && j.contains("--append-system-prompt Be brief"));
        assert!(!j.contains("bypass"));
        assert!(!args(Tool::Claude, &req("default", 1)).contains(&"--model".to_string()));
        assert!(j.contains("--no-session-persistence"));
        let mut r = req("default", 1);
        r.session = Some(CliSession { id: "abc".into(), resume: false });
        assert!(args(Tool::Claude, &r).join(" ").contains("--session-id abc"));
        r.session = Some(CliSession { id: "abc".into(), resume: true });
        let j2 = args(Tool::Claude, &r).join(" ");
        assert!(j2.contains("--resume abc") && !j2.contains("--no-session-persistence"));
    }

    #[test]
    fn long_system_prompt_stays_off_the_command_line() {
        let mut r = req("default", 1);
        r.system = Some("x".repeat(SYSTEM_ARG_MAX + 1));
        let a = args(Tool::Claude, &r);
        assert!(!a.contains(&"--append-system-prompt".to_string()));
        assert!(a.iter().map(|x| x.len()).sum::<usize>() < 2_000, "argv stays small");
        assert!(transcript(&r, !system_in_args(&r)).starts_with("<instructions>
"), "it goes over stdin");
        assert!(system_in_args(&req("default", 1)), "short prompts keep the flag");
    }

    #[test]
    fn codex_args_are_read_only() {
        let j = args(Tool::Codex, &req("default", 1)).join(" ");
        assert_eq!(j, "exec --json --sandbox read-only --skip-git-repo-check -");
    }

    #[test]
    fn transcript_shapes() {
        assert_eq!(transcript(&req("x", 1), false), "m0");
        let t = transcript(&req("x", 3), true);
        assert!(t.starts_with("<instructions>\nBe brief"));
        assert!(t.contains("User: m0") && t.contains("Assistant: m1") && t.contains("User: m2"));
    }

    #[test]
    fn posix_quoting_for_mac_terminal() {
        assert_eq!(sh_quote("/opt/homebrew/bin/claude"), "'/opt/homebrew/bin/claude'");
        assert_eq!(sh_quote("it's"), r"'it'\''s'");
        if !cfg!(windows) {
            assert_eq!(term_line(Path::new("/a b/claude"), &["auth", "login"]), "'/a b/claude' auth login");
        }
    }

    #[test]
    fn parses_claude_stream_json() {
        let mut out = String::new();
        let mut sink = |d: &str| out.push_str(d);
        let mut st = ClaudeState::default();
        for l in [
            r#"{"type":"system","subtype":"init","session_id":"s1","model":"claude-sonnet-5"}"#,
            r#"{"type":"stream_event","event":{"type":"message_start","message":{}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel"}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"lo"}}}"#,
            r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Hello"}]}}"#,
            r#"{"type":"stream_event","event":{"type":"message_delta","delta":{"stop_reason":"end_turn"}}}"#,
            r#"{"type":"result","subtype":"success","is_error":false,"result":"Hello","session_id":"s1","usage":{"input_tokens":12,"output_tokens":3},"total_cost_usd":0.001}"#,
        ] {
            claude_line(l, &mut st, &mut sink);
        }
        assert_eq!(out, "Hello"); // streamed once, not duplicated by assistant/result
        assert!(st.done && st.error.is_none());
        assert_eq!(st.usage.output_tokens, Some(3));
    }

    #[test]
    fn claude_without_partials_and_errors() {
        let mut out = String::new();
        {
            let mut sink = |d: &str| out.push_str(d);
            let mut st = ClaudeState::default();
            claude_line(r#"{"type":"result","subtype":"success","is_error":false,"result":"Whole answer"}"#, &mut st, &mut sink);
        }
        assert_eq!(out, "Whole answer");
        let mut st2 = ClaudeState::default();
        let mut sink2 = |_: &str| {};
        claude_line(r#"{"type":"result","subtype":"error_during_execution","is_error":true,"errors":["Not logged in · Please run /login"]}"#, &mut st2, &mut sink2);
        assert!(matches!(classify(st2.error.as_deref().unwrap()), ProviderError::Auth(_)));
        assert!(matches!(classify("Claude usage limit reached"), ProviderError::RateLimited { .. }));
    }

    #[test]
    fn parses_codex_jsonl_tolerantly() {
        let mut out = String::new();
        let mut thought = String::new();
        let mut st = CodexState::default();
        let mut sink = |d: &str| match super::super::split_reasoning(d) {
            (true, t) => thought.push_str(t),
            (false, t) => out.push_str(t),
        };
        for l in [
            r#"{"type":"thread.started","thread_id":"t1"}"#,
            r#"{"type":"turn.started"}"#,
            r#"{"type":"item.started","item":{"id":"i0","type":"reasoning","text":"thinking"}}"#,
            r#"{"type":"item.updated","item":{"id":"i1","type":"agent_message","text":"Hi"}}"#,
            r#"{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"Hi there"}}"#,
            r#"{"type":"turn.completed","usage":{"input_tokens":20,"cached_input_tokens":0,"output_tokens":4}}"#,
        ] {
            codex_line(l, &mut st, &mut sink);
        }
        drop(sink);
        assert_eq!(out, "Hi there");
        assert_eq!(thought, "thinking", "reasoning is shown apart from the answer");
        assert!(st.done && st.usage.input_tokens == Some(20));
        let mut st2 = CodexState::default();
        let mut sink2 = |_: &str| {};
        codex_line(r#"{"msg":{"type":"agent_message","message":"legacy"}}"#, &mut st2, &mut sink2);
        codex_line(r#"{"type":"turn.failed","error":{"message":"You've hit your usage limit"}}"#, &mut st2, &mut sink2);
        assert!(st2.any_text && st2.error.is_some());
    }

    /// Regression test for the sign-in terminal: a program path with spaces
    /// must survive cmd.exe quoting (it failed with `'\"C:\...\claude.exe\"'
    /// is not recognized`). Runs the same command line through `cmd /c`.
    #[cfg(windows)]
    #[test]
    fn cmd_line_survives_cmd_quoting() {
        use std::os::windows::process::CommandExt;
        let dir = std::env::temp_dir().join(format!("omnex quote test {}", crate::storage::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fake claude.cmd");
        std::fs::write(&script, "@echo ARGS=%*\r\n").unwrap();
        let line = cmd_line(&script, &["auth", "login"]);
        let out = std::process::Command::new("cmd.exe").raw_arg(format!("/c {line}")).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("ARGS=auth login"), "got: {text} / {}", String::from_utf8_lossy(&out.stderr));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// End-to-end with a fake CLI: a .cmd script that ignores stdin and
    /// prints stream-json, exercising spawn, piping, parsing and env stripping.
    #[cfg(windows)]
    #[tokio::test(flavor = "current_thread")]
    async fn runs_fake_claude_cli() {
        let dir = std::env::temp_dir().join(format!("omnex-fake-cli-{}", crate::storage::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let jsonl = dir.join("out.jsonl");
        std::fs::write(
            &jsonl,
            concat!(
                r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"from fake CLI"}}}"#,
                "\n",
                r#"{"type":"result","subtype":"success","is_error":false,"result":"from fake CLI","usage":{"input_tokens":5,"output_tokens":3}}"#,
                "\n"
            ),
        )
        .unwrap();
        let script = dir.join("claude.cmd");
        // Fails loudly if the API key leaked into the child environment.
        std::fs::write(&script, "@echo off\r\nif defined ANTHROPIC_API_KEY (echo KEY LEAKED 1>&2 & exit /b 9)\r\ntype \"%~dp0out.jsonl\"\r\n").unwrap();
        unsafe { std::env::set_var("ANTHROPIC_API_KEY", "sk-should-be-stripped") };
        let cancel = AtomicBool::new(false);
        let mut out = String::new();
        let mut sink = |d: &str| out.push_str(d);
        let r = stream_chat(Tool::Claude, script.to_str().unwrap(), &req("default", 1), &cancel, &mut sink).await;
        unsafe { std::env::remove_var("ANTHROPIC_API_KEY") };
        let o = r.expect("fake CLI run");
        assert_eq!(out, "from fake CLI");
        assert_eq!(o.usage.output_tokens, Some(3));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
