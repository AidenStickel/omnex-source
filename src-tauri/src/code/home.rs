//! 5.14 (N181): Code with the home AI. A Code session runs on the Cloud (Claude Code's own sign-in) or
//! at Home (Claude Code talking to the local server that speaks the Anthropic format).
//!
//! - The "Home AI" preset is the four values from the blueprint (Chapter 4): base URL, a dummy token,
//!   the model name the server lists (read from `/v1/models`, editable) and effort `medium`.
//! - A Home session never gets cloud sign-ins or keys (agent.rs `env_ops`) and runs with its own Claude
//!   config folder, `<data>/code/home-ai`, so no cloud account's settings reach the home server.
//! - Before a start Omnex calls the server's `/health` (plain HTTP, no AI) and warns when it isn't ready.
//! - Moving a session between Cloud and Home starts a new session with a short written handoff (goal,
//!   files touched, current state, next step); the whole chat is never replayed into a small model.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    io::{Read, Write},
    net::{TcpStream, ToSocketAddrs},
    path::Path,
    time::Duration,
};

/// The place value of a Home session (Cloud is "" or "cloud").
pub const HOME: &str = "home";
pub const DEFAULT_URL: &str = "http://127.0.0.1:8080";
/// Local servers accept any token; Claude Code needs one to skip its own sign-in.
pub const TOKEN: &str = "local";
pub const DEFAULT_EFFORT: &str = "medium";
/// The preset's four settings, in the order they are set.
pub const PRESET_KEYS: [&str; 4] = ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_MODEL", "CLAUDE_CODE_EFFORT_LEVEL"];
/// The folder (inside Omnex's Code folder) Claude Code uses as its config folder for Home sessions.
pub const CONFIG_DIR: &str = "home-ai";

pub fn is_home(place: &str) -> bool {
    place == HOME
}

/// The Home AI settings a session runs with.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct HomeAi {
    pub base_url: String,
    pub model: String,
    pub effort: String,
}

impl HomeAi {
    /// The "Home AI" preset with a model name.
    pub fn preset(model: &str) -> HomeAi {
        HomeAi { base_url: DEFAULT_URL.into(), model: model.trim().into(), effort: DEFAULT_EFFORT.into() }
    }
    /// Reads `{baseUrl, model, effort}`; missing or bad values fall back to the preset.
    pub fn from_value(v: &Value) -> HomeAi {
        serde_json::from_value::<HomeAi>(v.clone()).unwrap_or_default().normalized()
    }
    /// Trims the values; blanks and unknown efforts fall back to the preset.
    pub fn normalized(self) -> HomeAi {
        let url = self.base_url.trim().trim_end_matches('/').to_string();
        let effort = self.effort.trim().to_lowercase();
        HomeAi {
            base_url: if url.is_empty() { DEFAULT_URL.into() } else { url },
            model: self.model.trim().into(),
            effort: if ["low", "medium", "high", "xhigh", "max"].contains(&effort.as_str()) { effort } else { DEFAULT_EFFORT.into() },
        }
    }
    /// The four values, set last on a Home start.
    pub fn vars(&self) -> Vec<(String, String)> {
        let h = self.clone().normalized();
        PRESET_KEYS.iter().map(|k| k.to_string()).zip([h.base_url, TOKEN.to_string(), h.model, h.effort]).collect()
    }
}

/// Settings that sign in to, or route to, a cloud AI. A Home session never gets these, whether they
/// come from this PC or from the environment's variables.
const CLOUD_KEYS: &[&str] = &[
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_SECURESTORAGE_CONFIG_DIR",
    "CLAUDE_CONFIG_DIR",
    "AWS_BEARER_TOKEN_BEDROCK",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "CODEX_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GOOGLE_GENAI_USE_VERTEXAI",
    "GOOGLE_CLOUD_PROJECT",
];

pub fn is_cloud_key(k: &str) -> bool {
    let k = k.trim().to_ascii_uppercase();
    k.starts_with("ANTHROPIC_") || k.starts_with("CLAUDE_CODE_USE_") || CLOUD_KEYS.contains(&k.as_str())
}

/// The account folder, Home settings, model and effort a session starts with.
#[derive(Debug, PartialEq)]
pub struct Placed {
    pub home: Option<(String, String)>,
    pub home_ai: Option<HomeAi>,
    pub model: Option<String>,
    pub effort: Option<String>,
}

/// Home: Omnex's own config folder, the preset, and no cloud model or effort flags (the preset sets
/// them). Cloud: the chosen account, model and effort, and no Home settings.
pub fn placed(place: &str, home_ai: Option<&HomeAi>, account_home: Option<(String, String)>, model: Option<String>, effort: Option<String>, config_root: &Path) -> Placed {
    if is_home(place) {
        Placed {
            home: Some(("CLAUDE_CONFIG_DIR".into(), config_root.display().to_string())),
            home_ai: Some(home_ai.cloned().unwrap_or_else(|| HomeAi::preset("")).normalized()),
            model: None,
            effort: None,
        }
    } else {
        Placed { home: account_home, home_ai: None, model, effort }
    }
}

// ------------------------------------------------------------------ the health check

/// What the home AI server said.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Check {
    /// ready | loading | missing | error | unknown
    pub state: &'static str,
    pub message: String,
    pub models: Vec<String>,
    pub url: String,
}

/// Whether a start may go ahead.
#[derive(Debug, PartialEq)]
pub enum Verdict {
    Go,
    Warn(String),
    Stop(String),
}

/// `http://host[:port][/prefix]` → host, port, prefix (no trailing slash).
pub fn parse_url(u: &str) -> Option<(String, u16, String)> {
    let rest = u.trim().strip_prefix("http://")?;
    let (hostport, path) = match rest.find('/') {
        Some(i) => (&rest[..i], rest[i..].trim_end_matches('/')),
        None => (rest, ""),
    };
    let (host, port) = if let Some(r) = hostport.strip_prefix('[') {
        let (h, after) = r.split_once(']')?;
        match after.strip_prefix(':') {
            Some(p) => (h, p.parse().ok()?),
            None if after.is_empty() => (h, 80),
            None => return None,
        }
    } else {
        match hostport.split_once(':') {
            Some((h, p)) => (h, p.parse().ok()?),
            None => (hostport, 80),
        }
    };
    if host.is_empty() {
        return None;
    }
    Some((host.to_string(), port, path.to_string()))
}

enum Got {
    Answer(u16, String),
    /// Nothing listens (refused, no route or timed out connecting).
    Nobody(String),
    Broken(String),
}

/// A plain HTTP/1.0 GET (no TLS, no AI), with short timeouts.
fn get(host: &str, port: u16, path: &str) -> Got {
    let Some(addr) = (host, port).to_socket_addrs().ok().and_then(|mut a| a.next()) else {
        return Got::Nobody(format!("Couldn't find {host}."));
    };
    let mut s = match TcpStream::connect_timeout(&addr, Duration::from_millis(1500)) {
        Ok(s) => s,
        Err(e) => return Got::Nobody(e.to_string()),
    };
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(3)));
    // One write: a request split over several packets can make small servers reset the connection.
    let req = format!("GET {path} HTTP/1.0\r\nHost: {host}:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n");
    if let Err(e) = s.write_all(req.as_bytes()) {
        return Got::Broken(e.to_string());
    }
    let mut buf = Vec::new();
    let read = s.take(1 << 20).read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf).to_string();
    let Some((head, body)) = text.split_once("\r\n\r\n") else {
        return Got::Broken(read.err().map(|e| e.to_string()).unwrap_or_else(|| "No answer.".into()));
    };
    match head.split_whitespace().nth(1).and_then(|c| c.parse().ok()) {
        Some(code) => Got::Answer(code, body.to_string()),
        None => Got::Broken("That isn't an HTTP answer.".into()),
    }
}

/// Model names from `/v1/models` (OpenAI shape `data[].id`, or `models[].name|model`).
pub fn models_of(body: &str) -> Vec<String> {
    let Ok(v) = serde_json::from_str::<Value>(body) else { return vec![] };
    let mut out: Vec<String> = Vec::new();
    let mut add = |s: Option<&str>| {
        if let Some(s) = s.map(str::trim).filter(|s| !s.is_empty())
            && !out.iter().any(|x| x == s)
        {
            out.push(s.to_string());
        }
    };
    for m in v["data"].as_array().into_iter().flatten() {
        add(m["id"].as_str());
    }
    for m in v["models"].as_array().into_iter().flatten() {
        add(m["name"].as_str().or_else(|| m["model"].as_str()));
    }
    out
}

/// Asks the home AI server whether its model is ready, and which models it lists.
pub fn check(base_url: &str) -> Check {
    let url = base_url.trim().trim_end_matches('/').to_string();
    let mk = |state, message: String, models| Check { state, message, models, url: url.clone() };
    let Some((host, port, prefix)) = parse_url(&url) else {
        return mk("unknown", format!("Omnex checks only plain http:// home servers, so it couldn't check {url}."), vec![]);
    };
    let health = get(&host, port, &format!("{prefix}/health"));
    if let Got::Nobody(e) = &health {
        return mk("missing", format!("Nothing answers at {url} ({e}). Start the home AI server (AI & Setup → Local models), then try again."), vec![]);
    }
    let models = match get(&host, port, &format!("{prefix}/v1/models")) {
        Got::Answer(200, b) => Some(models_of(&b)),
        _ => None,
    };
    let list = models.clone().unwrap_or_default();
    match health {
        Got::Answer(200, b) if b.to_lowercase().contains("loading") => mk("loading", "The home model is still loading. Wait a moment, then try again.".into(), list),
        Got::Answer(200, _) => mk("ready", "The home AI is ready.".into(), list),
        Got::Answer(503, _) => mk("loading", "The home model is still loading. Wait a moment, then try again.".into(), list),
        Got::Answer(404, _) if models.is_some() => mk("ready", "The home AI is ready (it has no /health, but it lists its models).".into(), list),
        Got::Answer(code, _) => mk("error", format!("The home AI server at {url} answered {code} on /health. Check it in AI & Setup → Local models."), list),
        Got::Broken(e) | Got::Nobody(e) => mk("error", format!("The home AI server at {url} gave no usable answer ({e})."), list),
    }
}

/// Go, warn (start anyway is allowed) or stop.
pub fn verdict(c: &Check, model: &str) -> Verdict {
    match c.state {
        "ready" if !model.trim().is_empty() && !c.models.is_empty() && !c.models.iter().any(|m| m == model.trim()) => {
            Verdict::Warn(format!("The home AI server lists {}, not {}.", c.models.join(", "), model.trim()))
        }
        "ready" => Verdict::Go,
        "loading" | "unknown" => Verdict::Warn(c.message.clone()),
        _ => Verdict::Stop(c.message.clone()),
    }
}

/// The checks before a Home start: Claude Code only, a model name, and a server that answers.
pub fn gate(agent: &str, c: &Check, model: &str, force: bool) -> Result<(), String> {
    if agent != "claude" {
        return Err("Home AI works with Claude Code. Pick Claude Code, or run this on the Cloud.".into());
    }
    if model.trim().is_empty() {
        return Err("Type the home model's name (the server shows it), then start.".into());
    }
    match verdict(c, model) {
        Verdict::Go => Ok(()),
        Verdict::Warn(_) if force => Ok(()),
        Verdict::Warn(m) => Err(format!("{m} Start anyway to go ahead.")),
        Verdict::Stop(m) => Err(m),
    }
}

// ------------------------------------------------------------------ the written handoff

fn clip(s: &str, n: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= n {
        return s.to_string();
    }
    let mut t: String = s.chars().take(n).collect();
    t.push('…');
    t
}

/// The task: the first message, or the Goal line of an earlier handoff.
fn goal_of(first: &str) -> String {
    let from_handoff = first.lines().find_map(|l| l.strip_prefix("Goal: "));
    let g = from_handoff.unwrap_or(first);
    clip(&g.split_whitespace().collect::<Vec<_>>().join(" "), 500)
}

/// A short written handoff from the session's log and changed files (no AI): goal, files touched,
/// current state and next step. The chat itself is never copied.
pub fn handoff_from_log(log: &[Value], files: &[String], status: &str, waiting: Option<&str>) -> String {
    let first = log.iter().find(|e| e["t"] == "user").and_then(|e| e["text"].as_str()).unwrap_or("");
    let goal = goal_of(first);
    let mut out = format!("Goal: {}\n", if goal.is_empty() { "(not written yet)".into() } else { goal });
    if files.is_empty() {
        out.push_str("Files touched: none yet\n");
    } else {
        out.push_str("Files touched:\n");
        for f in files.iter().take(20) {
            out.push_str(&format!("- {}\n", clip(f, 160)));
        }
        if files.len() > 20 {
            out.push_str(&format!("- and {} more\n", files.len() - 20));
        }
    }
    let todos = log.iter().rev().find(|e| e["t"] == "tool" && e["todos"].is_array()).and_then(|e| e["todos"].as_array()).cloned().unwrap_or_default();
    let done = todos.iter().filter(|t| t["status"] == "completed").count();
    let last = log.iter().rev().find(|e| e["t"] == "text").and_then(|e| e["text"].as_str()).map(|t| clip(t, 500));
    out.push_str(&format!("Current state: {}", if status.is_empty() { "stopped" } else { status }));
    if !todos.is_empty() {
        out.push_str(&format!(", {done} of {} checklist steps done", todos.len()));
    }
    out.push('\n');
    if let Some(l) = last {
        out.push_str(&format!("Last note: {l}\n"));
    }
    let next = match waiting.map(str::trim).filter(|w| !w.is_empty()) {
        Some(w) => format!("Answer: {}", clip(w, 200)),
        None => todos.iter().find(|t| t["status"] != "completed").and_then(|t| t["content"].as_str()).map(|t| clip(t, 200)).unwrap_or_else(|| "Check the files, then finish the goal.".into()),
    };
    out.push_str(&format!("Next step: {next}\n"));
    out
}

/// The first message of the new session after a move between Cloud and Home.
pub fn carry_prompt(to: &str, handoff: &str) -> String {
    let (from, to) = if is_home(to) { ("a cloud AI", "the home AI") } else { ("the home AI", "a cloud AI") };
    format!("You are continuing a coding task that {from} started in this folder; it moves to {to} now. Here is a short written handoff:\n\n{}\n\nCheck the current state of the files, then do the next step.", handoff.trim())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    /// A fake home AI server: answers `/health` and `/v1/models` with the given status and body.
    fn fake(health: (u16, &'static str), models: (u16, &'static str)) -> String {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(mut s) = s else { continue };
                let mut req = String::new();
                let mut buf = [0u8; 1024];
                while !req.contains("\r\n\r\n") {
                    match s.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => req.push_str(&String::from_utf8_lossy(&buf[..n])),
                    }
                }
                let (code, body) = if req.starts_with("GET /health") { health } else if req.starts_with("GET /v1/models") { models } else { (404, "{}") };
                let _ = write!(s, "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            }
        });
        format!("http://127.0.0.1:{port}")
    }

    /// A port where nothing listens.
    /// A local address nothing answers at. A freed port can be taken at once by another test's fake server (the
    /// tests run in parallel), which made CI flaky, so each pick is checked and a busy one is skipped.
    fn closed() -> String {
        for _ in 0..20 {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = l.local_addr().unwrap().port();
            drop(l);
            let url = format!("http://127.0.0.1:{port}");
            if check(&url).state == "missing" {
                return url;
            }
        }
        panic!("no closed local port found in 20 tries");
    }

    const MODELS: &str = r#"{"object":"list","data":[{"id":"qwen3-coder-30b","object":"model"},{"id":"gemma-3-12b"}]}"#;

    #[test]
    fn the_preset_fills_the_four_values() {
        let h = HomeAi::preset("qwen3-coder-30b");
        assert_eq!(h.vars(), vec![
            ("ANTHROPIC_BASE_URL".to_string(), "http://127.0.0.1:8080".to_string()),
            ("ANTHROPIC_AUTH_TOKEN".to_string(), "local".to_string()),
            ("ANTHROPIC_MODEL".to_string(), "qwen3-coder-30b".to_string()),
            ("CLAUDE_CODE_EFFORT_LEVEL".to_string(), "medium".to_string()),
        ]);
        // Edited values are kept, cleaned up; blanks fall back to the preset.
        let e = HomeAi { base_url: " http://192.168.1.5:9000/ ".into(), model: " my-model ".into(), effort: "turbo".into() }.normalized();
        assert_eq!((e.base_url.as_str(), e.model.as_str(), e.effort.as_str()), ("http://192.168.1.5:9000", "my-model", "medium"));
        let blank = HomeAi::default().normalized();
        assert_eq!(blank.base_url, DEFAULT_URL);
        assert_eq!(HomeAi::from_value(&serde_json::json!({"baseUrl": "http://127.0.0.1:8080", "model": "m", "effort": "high"})).effort, "high");
    }

    #[test]
    fn cloud_keys_are_recognized() {
        for k in ["ANTHROPIC_API_KEY", "anthropic_auth_token", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "AWS_BEARER_TOKEN_BEDROCK", "OPENAI_API_KEY", "CLAUDE_CONFIG_DIR", " ANTHROPIC_CUSTOM_HEADERS "] {
            assert!(is_cloud_key(k), "{k} is a cloud setting");
        }
        for k in ["DATABASE_URL", "NODE_ENV", "PATH", "CLAUDE_CODE_EFFORT_LEVEL_X"] {
            assert!(!is_cloud_key(k), "{k} is a project setting");
        }
    }

    #[test]
    fn a_ready_server_reports_its_models() {
        let url = fake((200, r#"{"status":"ok"}"#), (200, MODELS));
        let c = check(&url);
        assert_eq!(c.state, "ready", "{}", c.message);
        assert_eq!(c.models, vec!["qwen3-coder-30b", "gemma-3-12b"]);
        assert_eq!(verdict(&c, "qwen3-coder-30b"), Verdict::Go);
        // A name the server doesn't list is allowed, with a warning.
        assert!(matches!(verdict(&c, "other"), Verdict::Warn(m) if m.contains("qwen3-coder-30b")));
    }

    #[test]
    fn a_loading_model_warns() {
        let url = fake((503, r#"{"error":{"code":503,"message":"Loading model"}}"#), (503, "{}"));
        let c = check(&url);
        assert_eq!(c.state, "loading");
        assert!(matches!(verdict(&c, "m"), Verdict::Warn(m) if m.contains("still loading")));
        // 200 with a loading body (some servers) counts as loading too.
        let c2 = check(&fake((200, r#"{"status":"loading model"}"#), (200, MODELS)));
        assert_eq!(c2.state, "loading");
    }

    #[test]
    fn a_missing_server_stops_the_start_with_a_clear_warning() {
        let url = closed();
        let c = check(&url);
        assert_eq!(c.state, "missing");
        assert!(c.models.is_empty());
        match verdict(&c, "m") {
            Verdict::Stop(m) => assert!(m.contains(&url) && m.contains("Start the home AI server"), "{m}"),
            v => panic!("expected a stop, got {v:?}"),
        }
    }

    #[test]
    fn a_server_without_health_counts_as_ready_when_it_lists_models() {
        let c = check(&fake((404, "{}"), (200, MODELS)));
        assert_eq!(c.state, "ready", "{}", c.message);
        assert_eq!(c.models.len(), 2);
        let odd = check(&fake((500, "oops"), (500, "")));
        assert_eq!(odd.state, "error");
        assert!(matches!(verdict(&odd, "m"), Verdict::Stop(_)));
    }

    #[test]
    fn only_plain_http_servers_are_checked() {
        let c = check("https://example.invalid");
        assert_eq!(c.state, "unknown");
        assert!(matches!(verdict(&c, "m"), Verdict::Warn(_)));
        assert_eq!(parse_url("http://127.0.0.1:8080/"), Some(("127.0.0.1".to_string(), 8080, String::new())));
        assert_eq!(parse_url("http://localhost/api"), Some(("localhost".to_string(), 80, "/api".to_string())));
        assert_eq!(parse_url("ftp://x"), None);
    }

    #[test]
    fn model_lists_come_in_two_shapes() {
        assert_eq!(models_of(MODELS), vec!["qwen3-coder-30b", "gemma-3-12b"]);
        assert_eq!(models_of(r#"{"models":[{"name":"a","model":"a"},{"model":"b"}]}"#), vec!["a", "b"]);
        assert!(models_of("not json").is_empty());
    }

    #[test]
    fn starts_are_gated_by_place_agent_and_health() {
        let ready = Check { state: "ready", message: String::new(), models: vec![], url: DEFAULT_URL.into() };
        let loading = Check { state: "loading", message: "The home model is still loading.".into(), models: vec![], url: DEFAULT_URL.into() };
        let missing = Check { state: "missing", message: "Nothing answers.".into(), models: vec![], url: DEFAULT_URL.into() };
        assert!(gate("codex", &ready, "m", false).unwrap_err().contains("Claude Code"));
        assert!(gate("claude", &ready, "", false).unwrap_err().contains("model"));
        assert!(gate("claude", &missing, "m", true).is_err(), "nothing to start against, even when forced");
        assert!(gate("claude", &loading, "m", false).unwrap_err().contains("Start anyway"));
        assert!(gate("claude", &loading, "m", true).is_ok(), "start anyway");
        assert!(gate("claude", &ready, "m", false).is_ok());
    }

    #[test]
    fn home_sessions_get_their_own_config_folder_and_no_cloud_account() {
        let dir = std::path::Path::new("D:/data/code/home-ai");
        let acct = Some(("CLAUDE_CONFIG_DIR".to_string(), "D:/accounts/work".to_string()));
        let h = placed(HOME, Some(&HomeAi::preset("m")), acct.clone(), Some("opus".into()), Some("max".into()), dir);
        assert_eq!(h.home, Some(("CLAUDE_CONFIG_DIR".to_string(), dir.display().to_string())));
        assert_eq!(h.home_ai.as_ref().map(|x| x.model.as_str()), Some("m"));
        assert_eq!((h.model, h.effort), (None, None), "the cloud model and effort never reach the home server");
        let c = placed("", Some(&HomeAi::preset("m")), acct.clone(), Some("opus".into()), Some("max".into()), dir);
        assert_eq!(c.home, acct);
        assert!(c.home_ai.is_none(), "home settings never reach a cloud session");
        assert_eq!((c.model.as_deref(), c.effort.as_deref()), (Some("opus"), Some("max")));
    }

    /// Done when: the same task runs on Home and on Cloud from one menu (the Cloud / Home switch).
    /// The switch's value is the only thing that differs between the two starts.
    #[test]
    fn one_menu_runs_the_same_task_on_home_and_on_cloud() {
        use crate::code::agent::{claude_args, env_ops, Agent, EnvOp, Spec};
        let url = fake((200, r#"{"status":"ok"}"#), (200, MODELS));
        let dir = std::path::Path::new("D:/omnex/code/home-ai");
        let start = |menu: &str| -> Result<Spec, String> {
            // What session::start does with the menu's value.
            let home_ai = if is_home(menu) {
                let mut h = HomeAi { base_url: url.clone(), model: String::new(), effort: String::new() }.normalized();
                let c = check(&h.base_url);
                if h.model.is_empty() {
                    h.model = c.models.first().cloned().unwrap_or_default();
                }
                gate("claude", &c, &h.model, false)?;
                Some(h)
            } else {
                None
            };
            let p = placed(menu, home_ai.as_ref(), None, Some("opus".into()), Some("high".into()), dir);
            Ok(Spec {
                agent: Agent::Claude,
                bin: "claude".into(),
                cwd: ".".into(),
                vars: vec![("ANTHROPIC_API_KEY".into(), "sk-env".into())],
                home: p.home,
                mode: "ask".into(),
                model: p.model,
                effort: p.effort,
                resume: None,
                fork: false,
                add_dirs: vec![],
                deny: vec![],
                codex_config: vec![],
                skill_roots: vec![],
                mcp_config: None,
                home_ai: p.home_ai,
            })
        };
        let set = |s: &Spec, k: &str| env_ops(s).iter().rev().find_map(|o| match o {
            EnvOp::Set(key, v) if key == k => Some(v.clone()),
            EnvOp::Remove(key) if key == k => Some(String::new()),
            _ => None,
        });
        let home = start(HOME).expect("Home starts against the fake server");
        assert_eq!(set(&home, "ANTHROPIC_BASE_URL").as_deref(), Some(url.as_str()));
        assert_eq!(set(&home, "ANTHROPIC_MODEL").as_deref(), Some("qwen3-coder-30b"), "the model name came from /v1/models");
        assert_eq!(set(&home, "ANTHROPIC_API_KEY").as_deref(), Some(""), "the environment's cloud key is left out");
        let cloud = start("cloud").expect("Cloud starts without asking the home server");
        assert_eq!(set(&cloud, "ANTHROPIC_BASE_URL").as_deref(), Some(""), "Omnex removes the base URL for the Cloud");
        assert_eq!(set(&cloud, "ANTHROPIC_MODEL"), None);
        assert!(claude_args(&cloud).join(" ").contains("--model opus --effort high"));
        // Everything else about the start is the same on both.
        let strip = |s: &Spec| claude_args(s).into_iter().filter(|a| !["--model", "--effort", "opus", "high"].contains(&a.as_str())).collect::<Vec<_>>();
        assert_eq!(strip(&home), strip(&cloud));
        // With the home server gone, Home stops with a clear warning and Cloud still starts.
        let gone = closed();
        let c = check(&gone);
        assert!(gate("claude", &c, "qwen3-coder-30b", false).unwrap_err().contains("Start the home AI server"));
    }

    #[test]
    fn the_handoff_is_short_and_written_never_the_whole_chat() {
        let mut log = vec![serde_json::json!({"t": "user", "text": "Add a /health route to the server"})];
        for i in 0..300 {
            log.push(serde_json::json!({"t": "text", "text": format!("chat line {i} {}", "x".repeat(400))}));
        }
        log.push(serde_json::json!({"t": "tool", "todos": [{"content": "Write the route", "status": "completed"}, {"content": "Add a test", "status": "pending"}]}));
        log.push(serde_json::json!({"t": "text", "text": "The route is written; the test is next."}));
        let files = vec!["src/main.rs (modified)".to_string(), "src/health.rs (added)".to_string()];
        let h = handoff_from_log(&log, &files, "idle", None);
        for part in ["Goal: Add a /health route to the server", "Files touched:\n- src/main.rs (modified)\n- src/health.rs (added)", "Current state:", "The route is written; the test is next.", "Next step: Add a test"] {
            assert!(h.contains(part), "missing {part:?} in\n{h}");
        }
        assert!(!h.contains("chat line 0 "), "the old chat is not replayed");
        assert!(h.chars().count() < 2500, "short enough for a small model: {}", h.chars().count());
        // A handoff of a handoff keeps the original goal.
        let again = vec![serde_json::json!({"t": "user", "text": format!("You are continuing a coding task.\n\n{h}\n\nCheck the files.")})];
        assert!(handoff_from_log(&again, &[], "idle", Some("Allow Bash?")).starts_with("Goal: Add a /health route to the server\n"));
        assert!(handoff_from_log(&again, &[], "idle", Some("Allow Bash?")).contains("Next step: Answer: Allow Bash?"));
        assert!(handoff_from_log(&[], &[], "idle", None).contains("Files touched: none yet"));
    }
}
