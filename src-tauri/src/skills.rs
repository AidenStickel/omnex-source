//! 5.6.4: AI skills store (Installs → AI skills).
//!
//! Search comes from the skillsmp.com REST API (keyword search; 50 searches a day without a
//! key, more with the owner's own key kept in the OS keychain). Results are cached in memory
//! so browsing back and forth does not spend searches. A skill's files come straight from
//! GitHub (the public contents API lists them, raw.githubusercontent.com serves them), are
//! size-limited and path-checked, and are copied, never run, into
//! ~/.claude/skills/<name> (Claude Code) and/or ~/.codex/skills/<name> (Codex / ChatGPT).
//! Omnex marks the folders it installs and only removes or updates folders it marked.
//!
//! N196 Skills manager 2 (checks in `guard.rs`): every install is pinned to one exact commit and the
//! marker keeps a hash of every file; the skill page lists every file, a plain warning list (known
//! patterns only) and the token cost before install; an update shows the exact text that changed;
//! a project has at most 3 skills on; "Test this skill" runs the graded benchmark (N178) with and
//! without it; and Pi's skills folder is a third place to install. Skill files are data: Omnex never
//! runs them and never follows their text.

pub(crate) mod guard;

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::storage::Db;

pub(crate) use guard::{over_limit, MAX_ACTIVE};

const API: &str = "https://skillsmp.com/api/v1/skills/search";
pub(crate) const MARKER: &str = ".omnex-skill.json";
const KEY_ENTRY: &str = "integration:skillsmp";
const CACHE_TTL: Duration = Duration::from_secs(6 * 3600);
const MAX_FILES: usize = 150;
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 6 * 1024 * 1024;
const MAX_DEPTH: usize = 4;
/// Where Omnex installs skills for every project ("omnex": Omnex's own folder, for the local AI).
pub(crate) const TARGETS: &[&str] = &["claude", "codex", "pi", "omnex"];
/// How long a downloaded skill stays ready to install exactly as it was shown.
const BUNDLE_TTL: Duration = Duration::from_secs(3600);
const SCRIPT_EXT: &[&str] = &["sh", "bash", "zsh", "ps1", "psm1", "bat", "cmd", "py", "js", "mjs", "cjs", "ts", "rb", "pl", "php", "exe", "dll", "so", "dylib", "jar"];

/// skillsmp.com category slugs (from skillsmp.com/categories, 2026-11-30).
pub const CATEGORIES: &[&str] = &[
    "academic", "architecture-patterns", "arts-crafts", "astronomy-physics", "automation-tools", "backend", "bioinformatics",
    "blockchain", "business", "business-apps", "cicd", "cli-tools", "cloud", "cms-platforms", "code-quality",
    "computational-chemistry", "containers", "content-creation", "content-media", "culinary-arts", "data-ai", "data-analysis",
    "data-engineering", "database-tools", "databases", "debugging", "defi", "design", "development", "devops",
    "divination-mysticism", "documentation", "documents", "domain-utilities", "ecommerce", "ecommerce-development", "education",
    "finance-investment", "framework-internals", "frontend", "full-stack", "gaming", "git-workflows", "health-fitness",
    "ide-plugins", "knowledge-base", "lab-tools", "lifestyle", "literature-writing", "llm-ai", "machine-learning", "media",
    "mobile", "monitoring", "nosql-databases", "package-distribution", "payment", "philosophy-ethics", "productivity-tools",
    "project-management", "real-estate-legal", "research", "sales-marketing", "scientific-computing", "scripting", "security",
    "smart-contracts", "sql-databases", "system-admin", "technical-docs", "testing", "testing-security", "tools", "web3-tools",
    "wellness-health",
];

fn err(m: &str) -> AppError {
    AppError::Invalid(m.into())
}

fn online(db: &Db) -> AppResult<()> {
    if crate::gateway::offline(db) {
        return Err(err("AI skills need internet. Turn off Offline mode first."));
    }
    Ok(())
}

fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(concat!("Omnex/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::limited(3))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| err("Could not start the request."))
}

fn cache() -> &'static Mutex<HashMap<String, (Instant, Value)>> {
    static C: OnceLock<Mutex<HashMap<String, (Instant, Value)>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

fn api_key() -> Option<String> {
    crate::security::misc_entry(KEY_ENTRY).ok()?.get_password().ok().filter(|k| !k.is_empty())
}

fn home() -> AppResult<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).ok_or_else(|| err("Could not find your home folder."))
}

/// Where each coding AI reads skills from. `env:<id>` is one Code environment only (5.10.1).
pub(crate) fn target_dir(target: &str) -> AppResult<PathBuf> {
    if target == "omnex" {
        return crate::local_skills::omnex_dir().ok_or_else(|| err("Omnex's skills folder isn't ready yet."));
    }
    if let Some(id) = target.strip_prefix("env:") {
        return crate::code::tools::skills_dir_checked(id);
    }
    let h = home()?;
    match target {
        "claude" => Ok(h.join(".claude").join("skills")),
        "codex" => Ok(h.join(".codex").join("skills")),
        "pi" => Ok(pi_skills_dir(std::env::var_os("PI_CODING_AGENT_DIR"), &h)),
        _ => Err(err("Unknown coding AI.")),
    }
}

/// N196: Pi's skills folder, `$PI_CODING_AGENT_DIR/skills`, else `~/.pi/agent/skills`.
pub(crate) fn pi_skills_dir(agent_dir: Option<std::ffi::OsString>, home: &Path) -> PathBuf {
    agent_dir.filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(|| home.join(".pi").join("agent")).join("skills")
}

// ---------- parsing and safety helpers ----------

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Source {
    pub owner: String,
    pub repo: String,
    pub branch: String,
    /// Folder of the skill inside the repo ("" for the repo root).
    pub path: String,
}

fn safe_seg(s: &str) -> bool {
    !s.is_empty() && s.len() <= 100 && s != "." && s != ".." && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// https://github.com/owner/repo/tree/branch/path/to/skill (or .../blob/.../SKILL.md, or the repo root).
pub(crate) fn parse_github(url: &str) -> Option<Source> {
    let u = tauri::Url::parse(url).ok()?;
    if u.scheme() != "https" || u.host_str() != Some("github.com") {
        return None;
    }
    let seg: Vec<&str> = u.path_segments()?.filter(|s| !s.is_empty()).collect();
    let (owner, repo) = (*seg.first()?, seg.get(1)?.trim_end_matches(".git"));
    if !safe_seg(owner) || !safe_seg(repo) {
        return None;
    }
    let (branch, mut rest): (String, Vec<&str>) = match seg.get(2) {
        None => ("HEAD".into(), vec![]),
        Some(&"tree") | Some(&"blob") => (seg.get(3)?.to_string(), seg[4..].to_vec()),
        _ => return None,
    };
    if rest.last().is_some_and(|l| l.eq_ignore_ascii_case("SKILL.md")) {
        rest.pop();
    }
    if !safe_seg(&branch) || !rest.iter().all(|s| safe_seg(s)) {
        return None;
    }
    Some(Source { owner: owner.into(), repo: repo.into(), branch, path: rest.join("/") })
}

/// 5.12 (CORE-33): a link like /tree/feature/x/skills/pdf can't tell where a branch with a slash ends, so
/// the first few path segments are also tried as part of the branch (the plain reading first).
pub(crate) fn branch_candidates(src: &Source) -> Vec<Source> {
    let seg: Vec<&str> = src.path.split('/').filter(|s| !s.is_empty()).collect();
    let mut out = vec![src.clone()];
    for k in 1..=seg.len().min(3) {
        out.push(Source { branch: format!("{}/{}", src.branch, seg[..k].join("/")), path: seg[k..].join("/"), ..src.clone() });
    }
    out
}

/// 5.12 (CORE-33): the skills folders of saved accounts for "claude" (each saved Claude Code account's
/// CLAUDE_CONFIG_DIR) or "codex" (CODEX_HOME), so a skill follows you when you switch accounts.
fn account_dirs(db: &Db, target: &str) -> Vec<PathBuf> {
    let want = match target {
        "claude" => "claude-cli",
        "codex" => "codex-cli",
        _ => return vec![],
    };
    crate::accounts::cli_profiles(db).unwrap_or_default().into_iter().filter(|(a, _)| a.provider == want).map(|(_, d)| d.join("skills")).collect()
}

/// Writes the skill into `root/name` (through a temporary folder, replacing an earlier Omnex copy).
fn write_skill(root: &Path, name: &str, data: &[(PathBuf, Vec<u8>)], marker: &Value) -> AppResult<()> {
    std::fs::create_dir_all(root).map_err(|e| err(&format!("Could not create {}: {e}", root.display())))?;
    let tmp = root.join(format!(".omnex-tmp-{name}"));
    let _ = std::fs::remove_dir_all(&tmp);
    for (rel, bytes) in data {
        let p = tmp.join(rel);
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| err(&e.to_string()))?;
        }
        std::fs::write(&p, bytes).map_err(|e| err(&format!("Could not write {}: {e}", rel.display())))?;
    }
    std::fs::write(tmp.join(MARKER), serde_json::to_vec_pretty(marker).unwrap_or_default()).map_err(|e| err(&e.to_string()))?;
    let dest = root.join(name);
    if dest.exists() {
        std::fs::remove_dir_all(&dest).map_err(|e| err(&format!("Could not replace the old version: {e}")))?;
    }
    std::fs::rename(&tmp, &dest).map_err(|e| err(&format!("Could not finish installing: {e}")))
}

/// Folder name the skill is installed under.
pub(crate) fn skill_name(src: &Source) -> String {
    src.path.rsplit('/').find(|s| !s.is_empty()).unwrap_or(&src.repo).to_string()
}

/// A relative file path from GitHub that is safe to write under the skill folder.
pub(crate) fn safe_rel(rel: &str) -> Option<PathBuf> {
    let p = Path::new(rel);
    if rel.is_empty() || rel.len() > 300 || rel.contains('\\') || rel.contains(':') {
        return None;
    }
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::Normal(s) => {
                let s = s.to_str()?;
                if s.is_empty() || s.len() > 120 || s.chars().any(|c| c.is_control() || "<>\"|?*".contains(c)) {
                    return None;
                }
                out.push(s);
            }
            _ => return None,
        }
    }
    Some(out)
}

/// name / description / license from SKILL.md front matter, plus the body without it.
pub(crate) fn front_matter(md: &str) -> (HashMap<String, String>, String) {
    let mut map = HashMap::new();
    let t = md.trim_start_matches('\u{feff}');
    let Some(rest) = t.strip_prefix("---") else { return (map, t.trim().to_string()) };
    let Some(end) = rest.find("\n---") else { return (map, t.trim().to_string()) };
    for line in rest[..end].lines() {
        if let Some((k, v)) = line.split_once(':')
            && !k.starts_with(' ')
        {
            let v = v.trim().trim_matches('"').trim_matches('\'').to_string();
            if !v.is_empty() {
                map.insert(k.trim().to_string(), v);
            }
        }
    }
    let body = rest[end + 4..].trim_start_matches(['-']).trim().to_string();
    (map, body)
}

pub(crate) fn is_script(path: &str) -> bool {
    let ext = path.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    path.contains('.') && SCRIPT_EXT.contains(&ext.as_str())
}

/// One search hit, trimmed to what the store shows.
pub(crate) fn hit(v: &Value) -> Option<Value> {
    let url = v["githubUrl"].as_str()?;
    let src = parse_github(url)?;
    Some(json!({
        "id": v["id"],
        "name": v["name"].as_str().unwrap_or(&skill_name(&src)),
        "author": v["author"].as_str().unwrap_or(&src.owner),
        "description": v["description"].as_str().unwrap_or_default().chars().take(400).collect::<String>(),
        "stars": v["stars"].as_u64().unwrap_or(0),
        "updated": v["updatedAt"].as_u64(),
        "language": v["contentLanguage"],
        "githubUrl": url,
        "skillUrl": v["skillUrl"].as_str().filter(|u| u.starts_with("https://skillsmp.com/")),
        "repo": format!("{}/{}", src.owner, src.repo),
        "path": src.path,
    }))
}

/// Drops copies of the same skill (repos often keep one per agent folder).
pub(crate) fn dedupe(list: Vec<Value>) -> Vec<Value> {
    let mut seen = std::collections::HashSet::new();
    list.into_iter().filter(|v| seen.insert(format!("{}|{}|{}", v["repo"], v["name"], v["description"]))).collect()
}

// ---------- search ----------

#[tauri::command]
pub async fn skills_search(db: State<'_, Db>, query: String, category: String, sort: String, page: u32) -> AppResult<Value> {
    online(&db)?;
    let q = query.trim();
    if q.is_empty() || q.len() > 200 || !q.chars().any(|c| c.is_alphanumeric()) {
        return Err(err("Type a word to search for."));
    }
    if !category.is_empty() && !CATEGORIES.contains(&category.as_str()) {
        return Err(err("Unknown category."));
    }
    if sort != "stars" && sort != "recent" {
        return Err(err("Unknown sort."));
    }
    let page = page.clamp(1, 50);
    let key = format!("{q}|{category}|{sort}|{page}").to_lowercase();
    if let Some((at, v)) = cache().lock().ok().and_then(|c| c.get(&key).cloned())
        && at.elapsed() < CACHE_TTL
    {
        let mut v = v;
        v["cached"] = json!(true);
        return Ok(v);
    }
    let mut params: Vec<(&str, String)> = vec![("q", q.to_string()), ("limit", "50".into()), ("sortBy", sort.clone()), ("page", page.to_string())];
    if !category.is_empty() {
        params.push(("category", category.clone()));
    }
    let mut req = client()?.get(API).query(&params);
    let keyed = api_key();
    if let Some(k) = &keyed {
        req = req.bearer_auth(k);
    }
    let res = req.send().await.map_err(|_| err("Could not reach skillsmp.com. Check your internet connection."))?;
    let remaining = res.headers().get("x-ratelimit-daily-remaining").and_then(|h| h.to_str().ok()).and_then(|s| s.parse::<u64>().ok())
        .or_else(|| res.headers().get("x-ratelimit-monthly-remaining").and_then(|h| h.to_str().ok()).and_then(|s| s.parse::<u64>().ok()));
    let status = res.status();
    let bytes = res.bytes().await.map_err(|_| err("The skillsmp.com response was interrupted."))?;
    if bytes.len() > 4 * 1024 * 1024 {
        return Err(err("The skillsmp.com response was too large."));
    }
    let body: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if !status.is_success() || body["success"] != json!(true) {
        let code = body["error"]["code"].as_str().unwrap_or_default();
        return Err(err(match code {
            "DAILY_QUOTA_EXCEEDED" | "MONTHLY_QUOTA_EXCEEDED" | "RATE_LIMITED" if keyed.is_none() =>
                "You've used today's 50 free skillsmp.com searches. Browse what's already loaded, add your own skillsmp.com key (AI skills → Key), or try again tomorrow.",
            "DAILY_QUOTA_EXCEEDED" | "MONTHLY_QUOTA_EXCEEDED" => "Your skillsmp.com key has no searches left for now.",
            "RATE_LIMITED" => "Too many searches in a minute. Wait a moment and try again.",
            "INVALID_API_KEY" => "skillsmp.com didn't accept your key. Check it under AI skills → Key.",
            _ if status.as_u16() == 429 => "skillsmp.com search limit reached. Try again later.",
            _ => "skillsmp.com is unavailable right now. Try again later.",
        }));
    }
    let list: Vec<Value> = body["data"]["skills"].as_array().into_iter().flatten().filter_map(hit).collect();
    let out = json!({
        "skills": dedupe(list),
        "hasNext": body["data"]["pagination"]["hasNext"].as_bool().unwrap_or(false),
        "total": body["data"]["pagination"]["total"],
        "remaining": remaining,
        "keyed": keyed.is_some(),
        "cached": false,
    });
    if let Ok(mut c) = cache().lock() {
        if c.len() > 300 {
            c.clear();
        }
        c.insert(key, (Instant::now(), out.clone()));
    }
    Ok(out)
}

#[tauri::command]
pub fn skills_key_status() -> bool {
    api_key().is_some()
}

#[tauri::command]
pub fn skills_key_set(secret: String) -> AppResult<()> {
    let entry = crate::security::misc_entry(KEY_ENTRY)?;
    let s = secret.trim();
    if s.is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(err("Could not remove the key.")),
        };
    }
    if s.len() > 512 || s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(err("That doesn't look like a skillsmp.com key."));
    }
    entry.set_password(s).map_err(|_| err("Could not save the key."))?;
    if let Ok(mut c) = cache().lock() {
        c.clear();
    }
    Ok(())
}

// ---------- GitHub files ----------

struct RemoteFile {
    /// Path inside the skill folder.
    rel: String,
    /// Path in the repository.
    repo_path: String,
}

async fn gh_json(c: &reqwest::Client, url: &str) -> AppResult<Value> {
    let res = c.get(url).header("Accept", "application/vnd.github+json").send().await.map_err(|_| err("Could not reach GitHub."))?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(err("GitHub doesn't have this skill anymore. It may have been moved or deleted."));
    }
    if res.status() == reqwest::StatusCode::FORBIDDEN || res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(err("GitHub's limit for apps without sign-in was reached (60 lookups an hour). Try again in a little while."));
    }
    if !res.status().is_success() {
        return Err(err("GitHub is unavailable right now."));
    }
    let b = res.bytes().await.map_err(|_| err("The GitHub response was interrupted."))?;
    if b.len() > 2 * 1024 * 1024 {
        return Err(err("The GitHub response was too large."));
    }
    serde_json::from_slice(&b).map_err(|_| err("Unexpected GitHub response."))
}

/// N196: the exact commit a branch points at now, so the install can't change after your check.
async fn commit_of(c: &reqwest::Client, src: &Source) -> AppResult<String> {
    let mut url = format!("https://api.github.com/repos/{}/{}/commits?per_page=1", src.owner, src.repo);
    if src.branch != "HEAD" {
        url.push_str(&format!("&sha={}", src.branch));
    }
    let v = gh_json(c, &url).await?;
    v[0]["sha"].as_str().filter(|s| guard::is_commit(s)).map(str::to_lowercase).ok_or_else(|| err("GitHub didn't say which version of this skill is current."))
}

/// The download address of one file at one commit (each path segment encoded).
pub(crate) fn raw_url(src: &Source, commit: &str, repo_path: &str) -> String {
    let mut u = tauri::Url::parse("https://raw.githubusercontent.com/").expect("valid url");
    if let Ok(mut seg) = u.path_segments_mut() {
        seg.clear().push(&src.owner).push(&src.repo).push(commit).extend(repo_path.split('/'));
    }
    u.to_string()
}

/// Lists every file in the skill folder at one commit (bounded depth, count and size). Links,
/// submodules and paths outside the folder are left out and come back as `skipped`.
async fn list_files(c: &reqwest::Client, src: &Source, commit: &str) -> AppResult<(Vec<RemoteFile>, Vec<guard::Skipped>)> {
    let (mut out, mut skipped) = (vec![], vec![]);
    let mut total = 0u64;
    let mut todo = vec![(src.path.clone(), 0usize)];
    while let Some((dir, depth)) = todo.pop() {
        let url = format!("https://api.github.com/repos/{}/{}/contents/{}?ref={}", src.owner, src.repo, dir, commit);
        let v = gh_json(c, &url).await?;
        let items = v.as_array().ok_or_else(|| err("That GitHub link isn't a skill folder."))?;
        let l = guard::parse_listing(items, &src.path);
        skipped.extend(l.skipped);
        for d in l.dirs {
            if depth < MAX_DEPTH {
                todo.push((d, depth + 1));
            } else {
                skipped.push(guard::Skipped { path: d, why: "other".into() });
            }
        }
        for (rel, repo_path, size) in l.files {
            if size > MAX_FILE_BYTES {
                return Err(err(&format!("{rel} is larger than 2 MB, so Omnex won't install this skill.")));
            }
            total += size;
            out.push(RemoteFile { rel, repo_path });
            if out.len() > MAX_FILES || total > MAX_TOTAL_BYTES {
                return Err(err("This skill has too many files (over 150 or 6 MB), so Omnex won't install it."));
            }
        }
    }
    if !out.iter().any(|f| f.rel.eq_ignore_ascii_case("SKILL.md")) {
        return Err(err("This folder has no SKILL.md, so it isn't a skill."));
    }
    out.sort_by(|a, b| (a.rel.contains('/'), &a.rel).cmp(&(b.rel.contains('/'), &b.rel)));
    Ok((out, skipped))
}

async fn fetch_raw(c: &reqwest::Client, url: &str, max: u64) -> AppResult<Vec<u8>> {
    let res = c.get(url).send().await.map_err(|_| err("Could not download a skill file."))?;
    if !res.status().is_success() {
        return Err(err("GitHub didn't return a skill file."));
    }
    let b = res.bytes().await.map_err(|_| err("A skill file download was interrupted."))?;
    if b.len() as u64 > max {
        return Err(err("A skill file was larger than GitHub said."));
    }
    Ok(b.to_vec())
}

/// N196: a skill downloaded at one commit, exactly as the skill page shows it.
#[derive(Clone)]
struct Bundle {
    src: Source,
    commit: String,
    files: Vec<(String, Vec<u8>)>,
    skipped: Vec<guard::Skipped>,
}

fn bundles() -> &'static Mutex<HashMap<String, (Instant, Bundle)>> {
    static B: OnceLock<Mutex<HashMap<String, (Instant, Bundle)>>> = OnceLock::new();
    B.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Keeps a downloaded skill so Install writes the same bytes the page showed.
fn keep(url: &str, b: &Bundle) {
    if let Ok(mut m) = bundles().lock() {
        m.retain(|_, (at, _)| at.elapsed() < BUNDLE_TTL);
        while m.len() >= 8 {
            let Some(oldest) = m.iter().min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone()) else { break };
            m.remove(&oldest);
        }
        m.insert(format!("{url}#{}", b.commit), (Instant::now(), b.clone()));
    }
}

fn kept(url: &str, commit: &str) -> Option<Bundle> {
    bundles().lock().ok()?.get(&format!("{url}#{commit}")).filter(|(at, _)| at.elapsed() < BUNDLE_TTL).map(|(_, b)| b.clone())
}

/// Downloads every listed file at one commit.
async fn download(c: &reqwest::Client, src: Source, commit: String, list: Vec<RemoteFile>, skipped: Vec<guard::Skipped>) -> AppResult<Bundle> {
    let mut files = Vec::with_capacity(list.len());
    let mut total = 0u64;
    for f in &list {
        let b = fetch_raw(c, &raw_url(&src, &commit, &f.repo_path), MAX_FILE_BYTES).await?;
        total += b.len() as u64;
        if total > MAX_TOTAL_BYTES {
            return Err(err("This skill has too many files (over 150 or 6 MB), so Omnex won't install it."));
        }
        files.push((f.rel.clone(), b));
    }
    Ok(Bundle { src, commit, files, skipped })
}

/// Lists and downloads one reading of the link at one commit.
async fn fetch_one(c: &reqwest::Client, src: Source, commit: &str) -> AppResult<Bundle> {
    let (list, skipped) = list_files(c, &src, commit).await?;
    download(c, src, commit.to_string(), list, skipped).await
}

/// Finds the commit (unless `pinned`), lists and downloads the skill, trying each reading of the branch.
async fn fetch_bundle(c: &reqwest::Client, src: Source, pinned: Option<&str>) -> AppResult<Bundle> {
    let mut first_err = None;
    for s in branch_candidates(&src) {
        let commit = match pinned {
            Some(p) => Ok(p.to_string()),
            None => commit_of(c, &s).await,
        };
        let listed = match commit {
            Ok(cm) => list_files(c, &s, &cm).await.map(|l| (cm, l)),
            Err(e) => Err(e),
        };
        match listed {
            Ok((cm, (list, skipped))) => return download(c, s, cm, list, skipped).await,
            Err(e) => {
                first_err.get_or_insert(e);
            }
        }
    }
    Err(first_err.unwrap_or_else(|| err("That GitHub link isn't a skill folder.")))
}

pub(crate) fn marker_of(dir: &Path) -> Option<Value> {
    let b = std::fs::read(dir.join(MARKER)).ok()?;
    if b.len() > 1024 * 1024 {
        return None;
    }
    serde_json::from_slice(&b).ok()
}

/// Where a marker says the skill came from (checked: the marker is a file anyone could edit).
pub(crate) fn source_of(marker: &Value) -> Option<Source> {
    let (owner, repo) = marker["repo"].as_str()?.split_once('/')?;
    let branch = marker["branch"].as_str()?;
    let path = marker["path"].as_str().unwrap_or_default();
    let ok = safe_seg(owner) && safe_seg(repo) && branch.split('/').all(safe_seg) && (path.is_empty() || path.split('/').all(safe_seg));
    ok.then(|| Source { owner: owner.into(), repo: repo.into(), branch: branch.into(), path: path.into() })
}

fn installed_state(name: &str) -> Value {
    let mut out = json!({});
    for t in TARGETS {
        let dir = target_dir(t).map(|d| d.join(name));
        let st = match dir {
            Ok(d) if d.join("SKILL.md").exists() => if marker_of(&d).is_some() { "omnex" } else { "other" },
            _ => "none",
        };
        out[*t] = json!(st);
    }
    out
}

fn target_paths(name: &str) -> Value {
    let mut out = json!({});
    for t in TARGETS {
        out[*t] = json!(target_dir(t).ok().map(|d| d.join(name)));
    }
    out
}

/// Everything the skill page shows before install: SKILL.md, every file with its hash, the warning
/// list, the token cost, the exact commit and where it's installed.
#[tauri::command]
pub async fn skill_detail(db: State<'_, Db>, github_url: String) -> AppResult<Value> {
    online(&db)?;
    let src = parse_github(&github_url).ok_or_else(|| err("That isn't a GitHub skill link."))?;
    let c = client()?;
    let b = fetch_bundle(&c, src, None).await?;
    keep(&github_url, &b);
    let raw = b.files.iter().find(|(p, _)| p.eq_ignore_ascii_case("SKILL.md")).map(|(_, x)| String::from_utf8_lossy(x).to_string()).unwrap_or_default();
    let (fm, body) = front_matter(&raw);
    let name = skill_name(&b.src);
    Ok(json!({
        "name": name,
        "title": fm.get("name").cloned().unwrap_or_else(|| name.clone()),
        "description": fm.get("description"),
        "license": fm.get("license"),
        "repo": format!("{}/{}", b.src.owner, b.src.repo),
        "path": b.src.path,
        "branch": b.src.branch,
        "commit": b.commit,
        "githubUrl": github_url,
        "readme": body.chars().take(60_000).collect::<String>(),
        "files": guard::entries(&b.files),
        "totalBytes": b.files.iter().map(|(_, x)| x.len() as u64).sum::<u64>(),
        "warnings": guard::scan(&b.files, &b.skipped),
        "warnNote": guard::WARN_NOTE,
        "cost": guard::cost(&b.files),
        "installed": installed_state(&name),
        "paths": target_paths(&name),
    }))
}

/// Copies the skill into each chosen coding AI's skills folder. With `commit` (from the skill page or
/// an update check) it installs exactly that version: the bytes shown, or that commit from GitHub.
#[tauri::command]
pub async fn skill_install(db: State<'_, Db>, github_url: String, targets: Vec<String>, commit: Option<String>) -> AppResult<Value> {
    online(&db)?;
    if targets.is_empty() || targets.iter().any(|t| !TARGETS.contains(&t.as_str()) && !t.starts_with("env:")) {
        return Err(err("Choose where to install it: Claude Code, Codex, Pi or Omnex's local AI."));
    }
    let src = parse_github(&github_url).ok_or_else(|| err("That isn't a GitHub skill link."))?;
    let commit = commit.map(|c| c.trim().to_lowercase()).filter(|c| !c.is_empty());
    if commit.as_deref().is_some_and(|c| !guard::is_commit(c)) {
        return Err(err("That isn't a GitHub commit."));
    }
    let b = match commit.as_deref().and_then(|cm| kept(&github_url, cm)) {
        Some(b) => b,
        None => fetch_bundle(&client()?, src, commit.as_deref()).await?,
    };
    let name = skill_name(&b.src);
    if !safe_seg(&name) || name.starts_with('.') {
        return Err(err("This skill's folder name can't be used."));
    }
    // Never overwrite a folder Omnex didn't install.
    for t in &targets {
        let d = target_dir(t)?.join(&name);
        if d.exists() && marker_of(&d).is_none() {
            return Err(err(&format!("A skill called {name} is already in {} and wasn't installed by Omnex, so it was left as is.", d.display())));
        }
        // A project has at most 3 skills on.
        if let Some(id) = t.strip_prefix("env:")
            && !d.exists()
        {
            crate::code::tools::check_add(id, &name)?;
        }
    }
    let mut data = vec![];
    for (rel, bytes) in &b.files {
        data.push((safe_rel(rel).ok_or_else(|| err("Unsafe file path in skill."))?, bytes.clone()));
    }
    let marker = guard::manifest(&github_url, &format!("{}/{}", b.src.owner, b.src.repo), &b.src.path, &b.src.branch, &b.commit, &b.files);
    for t in &targets {
        write_skill(&target_dir(t)?, &name, &data, &marker)?;
        // Saved accounts too (best effort; a folder Omnex didn't install is left alone).
        for root in account_dirs(&db, t) {
            let d = root.join(&name);
            if !d.exists() || marker_of(&d).is_some() {
                let _ = write_skill(&root, &name, &data, &marker);
            }
        }
    }
    let _ = db.audit("skills.install", &format!("{name} {} @ {} → {}", marker["repo"].as_str().unwrap_or(""), &b.commit[..12.min(b.commit.len())], targets.join(", ")));
    let mut st = installed_state(&name);
    st["commit"] = json!(b.commit);
    Ok(st)
}

/// N196: compares an installed skill with the hashes Omnex saved at install (no internet needed).
#[tauri::command]
pub fn skill_check(name: String, target: String) -> AppResult<guard::Check> {
    if !safe_seg(&name) || name.starts_with('.') {
        return Err(err("Unknown skill."));
    }
    let dir = target_dir(&target)?.join(&name);
    let marker = marker_of(&dir).ok_or_else(|| err("Omnex didn't install this skill, so it has nothing to compare with."))?;
    Ok(guard::check_folder(&dir, &marker))
}

/// N196: looks for a newer version of an installed skill and shows the exact text that would change
/// (the copy on this computer against the new commit), with the new version's warnings. Nothing is
/// written: "Update" installs that exact commit with skill_install.
#[tauri::command]
pub async fn skill_update_check(db: State<'_, Db>, name: String, target: String) -> AppResult<Value> {
    online(&db)?;
    if !safe_seg(&name) || name.starts_with('.') {
        return Err(err("Unknown skill."));
    }
    let dir = target_dir(&target)?.join(&name);
    let marker = marker_of(&dir).ok_or_else(|| err("Omnex didn't install this skill, so it can't check it for updates."))?;
    let src = source_of(&marker).ok_or_else(|| err("This skill's install note is damaged. Install it again from its page."))?;
    let url = marker["source"].as_str().filter(|u| parse_github(u).is_some()).map(str::to_string).ok_or_else(|| err("This skill's install note is damaged. Install it again from its page."))?;
    let local = guard::check_folder(&dir, &marker);
    let old = marker["commit"].as_str().unwrap_or_default().to_string();
    let c = client()?;
    let new = commit_of(&c, &src).await?;
    let base = json!({"name": name, "target": target, "githubUrl": url, "oldCommit": old, "newCommit": new, "local": local, "warnNote": guard::WARN_NOTE});
    if new == old && local.clean() {
        let mut v = base;
        v["upToDate"] = json!(true);
        v["changes"] = json!([]);
        return Ok(v);
    }
    let b = fetch_one(&c, src, &new).await?;
    keep(&url, &b);
    let changes = guard::changes(&dir, &marker, &b.files);
    let mut v = base;
    v["upToDate"] = json!(changes.is_empty());
    v["changes"] = json!(changes);
    v["warnings"] = json!(guard::scan(&b.files, &b.skipped));
    v["cost"] = json!(guard::cost(&b.files));
    Ok(v)
}

/// N196 "Test this skill": the graded benchmark (N178) on one home model, without the skill and then
/// with it in front of every question. Both runs are saved; the second is labeled "+ skill <name>".
pub(crate) async fn run_skill_test(
    ctx: &crate::evals::RunCtx<'_>,
    wire: &crate::evals::Wire,
    t: &crate::evals::Target,
    questions: &[crate::evals::Question],
    name: &str,
    skill_md: &str,
    on_row: &mut (dyn FnMut(&crate::evals::Row) + Send),
) -> crate::evals::Report {
    let batch = uuid::Uuid::new_v4().to_string();
    let without = crate::evals::run_target(ctx, wire, &batch, t, questions, on_row).await;
    let mut with = crate::evals::run_target(ctx, wire, &batch, t, &guard::with_skill(questions, name, skill_md), on_row).await;
    for r in &mut with {
        r.model = format!("{} + skill {name}", r.model);
    }
    crate::evals::report(batch, vec![without, with])
}

/// Runs "Test this skill" on a home model. Progress: `evals:progress` events (Stop: eval_stop).
#[tauri::command]
pub async fn skill_test(app: tauri::AppHandle, name: String, target: String, provider_id: String, model: String, repeats: Option<u32>) -> AppResult<Value> {
    use crate::evals::{self, RunCtx, Sandbox, Target};
    use std::sync::atomic::Ordering;
    use tauri::{Emitter, Manager};
    if !safe_seg(&name) || name.starts_with('.') {
        return Err(err("Unknown skill."));
    }
    let md_path = target_dir(&target)?.join(&name).join("SKILL.md");
    let md = std::fs::read(&md_path).map_err(|_| err("This skill has no SKILL.md."))?;
    let md = String::from_utf8_lossy(&md[..md.len().min(256 * 1024)]).to_string();
    let repeats = repeats.unwrap_or(evals::REPEATS).clamp(1, 5);
    let (wire, questions) = {
        let db = app.state::<Db>();
        let wire = evals::wire_for(&db, &provider_id, &model)?;
        let mut q = evals::builtin();
        q.extend(evals::saved_questions(&db)?);
        (wire, q)
    };
    if evals::RUNNING.swap(true, Ordering::SeqCst) {
        return Err(err("A graded benchmark is already running."));
    }
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            evals::RUNNING.store(false, Ordering::SeqCst);
        }
    }
    let _done = Done;
    evals::STOP.store(false, Ordering::SeqCst);
    let sandbox = tokio::task::spawn_blocking(Sandbox::find).await.unwrap_or_else(|_| Sandbox::none());
    let client = crate::providers::http().clone();
    let t = Target { provider_id, model, settings: Default::default() };
    let total = 2 * questions.len() * repeats as usize;
    let mut done = 0usize;
    let progress = app.clone();
    let mut on_row = move |r: &evals::Row| {
        done += 1;
        let _ = progress.emit("evals:progress", json!({"done": done, "total": total, "model": r.model, "question": r.question_id, "pass": r.pass}));
    };
    let _ = app.emit("evals:progress", json!({"done": 0, "total": total, "model": t.model, "codeOff": sandbox.off}));
    let ctx = RunCtx { client: &client, sandbox: &sandbox, timeout: evals::ANSWER_TIMEOUT, repeats, cancel: &evals::STOP };
    let rep = run_skill_test(&ctx, &wire, &t, &questions, &name, &md, &mut on_row).await;
    let db = app.state::<Db>();
    evals::save_rows(&db, &rep.rows)?;
    let line: Vec<String> = rep.summaries.iter().map(|s| format!("{} {}/{}", s.model, s.passed, s.counted)).collect();
    let _ = db.audit("skills.test", &line.join(" · "));
    Ok(json!({"name": name, "report": rep}))
}

/// Removes a skill folder, only if Omnex installed it.
#[tauri::command]
pub fn skill_remove(db: State<'_, Db>, name: String, target: String) -> AppResult<Value> {
    if !safe_seg(&name) || name.starts_with('.') {
        return Err(err("Unknown skill."));
    }
    // 5.12 (CORE-33): the saved accounts' copies go too (only ones Omnex installed).
    for root in account_dirs(&db, &target) {
        let d = root.join(&name);
        if marker_of(&d).is_some() {
            let _ = std::fs::remove_dir_all(&d);
        }
    }
    let d = target_dir(&target)?.join(&name);
    if !d.exists() {
        return Ok(installed_state(&name));
    }
    if marker_of(&d).is_none() {
        return Err(err("Omnex only removes skills it installed. Remove this one from its folder yourself."));
    }
    std::fs::remove_dir_all(&d).map_err(|e| err(&format!("Could not remove {}: {e}", d.display())))?;
    Ok(installed_state(&name))
}

/// Skills already in Claude Code's, Codex's and Pi's skills folders.
#[tauri::command]
pub fn skills_installed() -> AppResult<Vec<Value>> {
    let mut out = vec![];
    for t in TARGETS {
        let Ok(root) = target_dir(t) else { continue };
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let d = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || !d.join("SKILL.md").is_file() {
                continue;
            }
            let raw = std::fs::read(d.join("SKILL.md")).map(|b| b[..b.len().min(256 * 1024)].to_vec()).unwrap_or_default();
            let (fm, _) = front_matter(&String::from_utf8_lossy(&raw));
            let cost = guard::cost(&[("SKILL.md".to_string(), raw)]);
            let m = marker_of(&d);
            out.push(json!({
                "name": name, "target": t, "description": fm.get("description"), "managed": m.is_some(),
                "source": m.as_ref().and_then(|m| m["source"].as_str().map(str::to_string)), "repo": m.as_ref().map(|m| m["repo"].clone()),
                "commit": m.as_ref().and_then(|m| m["commit"].as_str().map(str::to_string)), "cost": cost,
            }));
        }
    }
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    Ok(out)
}

/// N192: skills you installed through Omnex whose files haven't changed since (so their text is the text you
/// saw): (name, SKILL.md). One per name, sorted.
pub(crate) fn owner_skills() -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for t in TARGETS {
        let Ok(root) = target_dir(t) else { continue };
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let d = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || out.iter().any(|(n, _)| *n == name) {
                continue;
            }
            let Some(marker) = marker_of(&d) else { continue };
            if !guard::check_folder(&d, &marker).clean() {
                continue;
            }
            let Ok(raw) = std::fs::read(d.join("SKILL.md")) else { continue };
            out.push((name, String::from_utf8_lossy(&raw[..raw.len().min(256 * 1024)]).to_string()));
        }
    }
    out.sort();
    out
}

/// Opens a skillsmp.com or GitHub page in the system browser.
#[tauri::command]
pub fn skill_open(app: tauri::AppHandle, url: String) -> AppResult<()> {
    let u = tauri::Url::parse(&url).map_err(|_| err("Not a web address."))?;
    if u.scheme() != "https" || !matches!(u.host_str(), Some("skillsmp.com") | Some("github.com")) {
        return Err(err("Only skillsmp.com and github.com pages open from here."));
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(u.as_str(), None::<&str>).map_err(|e| err(&e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_links() {
        let s = parse_github("https://github.com/anthropics/skills/tree/main/skills/pdf").unwrap();
        assert_eq!(s, Source { owner: "anthropics".into(), repo: "skills".into(), branch: "main".into(), path: "skills/pdf".into() });
        assert_eq!(skill_name(&s), "pdf");
        let b = parse_github("https://github.com/o/r/blob/dev/a/b/SKILL.md").unwrap();
        assert_eq!((b.branch.as_str(), b.path.as_str()), ("dev", "a/b"));
        let root = parse_github("https://github.com/o/my-skill").unwrap();
        assert_eq!((root.branch.as_str(), skill_name(&root).as_str()), ("HEAD", "my-skill"));
        assert_eq!(parse_github("https://github.com/o/r/tree/main/.agents/skills/x").unwrap().path, ".agents/skills/x");
        // CORE-33: a branch with a slash is tried as well.
        let c = branch_candidates(&parse_github("https://github.com/o/r/tree/feature/x/skills/pdf").unwrap());
        assert_eq!((c[0].branch.as_str(), c[0].path.as_str()), ("feature", "x/skills/pdf"));
        assert_eq!((c[1].branch.as_str(), c[1].path.as_str()), ("feature/x", "skills/pdf"));
        assert_eq!(c.len(), 4);
        for bad in ["http://github.com/o/r", "https://evil.com/o/r/tree/main/x", "https://github.com/o/r/issues/1", "https://github.com/o/r/tree/main/a%20b", "https://github.com/o/r/tree/main/a%2F..%2Fb"] {
            assert!(parse_github(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn safe_paths() {
        assert_eq!(safe_rel("scripts/run.py"), Some(PathBuf::from("scripts").join("run.py")));
        for bad in ["", "../x", "/etc/passwd", "a/../../b", "C:/x", "a\\b", "a/b?c"] {
            assert!(safe_rel(bad).is_none(), "{bad}");
        }
        assert!(is_script("scripts/fill.py") && is_script("x.SH") && !is_script("README.md") && !is_script("Makefile"));
    }

    #[test]
    fn skill_front_matter() {
        let (fm, body) = front_matter("---\nname: pdf\ndescription: \"Read PDFs\"\nmetadata:\n  a: b\n---\n# PDF\nUse it.");
        assert_eq!(fm.get("name").map(String::as_str), Some("pdf"));
        assert_eq!(fm.get("description").map(String::as_str), Some("Read PDFs"));
        assert!(!fm.contains_key("a"));
        assert_eq!(body, "# PDF\nUse it.");
        assert_eq!(front_matter("# No front matter").1, "# No front matter");
    }

    /// Live check against GitHub: cargo test skills::tests::live_listing -- --ignored
    #[tokio::test]
    #[ignore]
    async fn live_listing() {
        let src = parse_github("https://github.com/anthropics/skills/tree/main/skills/pdf").unwrap();
        let c = client().unwrap();
        let commit = commit_of(&c, &src).await.unwrap();
        let (files, _) = list_files(&c, &src, &commit).await.unwrap();
        assert!(files.iter().any(|f| f.rel == "SKILL.md"));
        assert!(files.iter().all(|f| safe_rel(&f.rel).is_some()));
        eprintln!("{} files: {:?}", files.len(), files.iter().map(|f| &f.rel).collect::<Vec<_>>());
    }

    #[test]
    fn hits_and_dedupe() {
        let v = json!({"id": "x", "name": "pdf", "author": "a", "description": "d", "stars": 5, "githubUrl": "https://github.com/a/r/tree/main/skills/pdf", "skillUrl": "https://evil.com/x"});
        let h = hit(&v).unwrap();
        assert_eq!(h["repo"], "a/r");
        assert!(h["skillUrl"].is_null());
        assert!(hit(&json!({"githubUrl": "https://example.com/x"})).is_none());
        let mut copy = h.clone();
        copy["path"] = json!(".cursor/skills/pdf");
        assert_eq!(dedupe(vec![h, copy]).len(), 1);
        assert!(CATEGORIES.contains(&"frontend") && CATEGORIES.contains(&"git-workflows"));
    }

    #[test]
    fn files_download_from_one_exact_commit() {
        let src = Source { owner: "o".into(), repo: "r".into(), branch: "main".into(), path: "skills/my skill".into() };
        let c = "0123456789abcdef0123456789abcdef01234567";
        assert_eq!(raw_url(&src, c, "skills/my skill/SKILL.md"), format!("https://raw.githubusercontent.com/o/r/{c}/skills/my%20skill/SKILL.md"));
        assert_eq!(raw_url(&src, c, "a/b#c?.md"), format!("https://raw.githubusercontent.com/o/r/{c}/a/b%23c%3F.md"), "the path can't change the address");
    }

    #[test]
    fn a_damaged_marker_is_not_trusted() {
        let ok = json!({"repo": "o/r", "branch": "feature/x", "path": "skills/pdf"});
        assert_eq!(source_of(&ok), Some(Source { owner: "o".into(), repo: "r".into(), branch: "feature/x".into(), path: "skills/pdf".into() }));
        assert_eq!(source_of(&json!({"repo": "o/r", "branch": "HEAD"})).unwrap().path, "");
        for bad in [json!({"repo": "o", "branch": "main"}), json!({"repo": "o/r", "branch": "../x"}), json!({"repo": "o/r", "branch": "main", "path": "a/../../b"}), json!({"repo": "o/r?x=1", "branch": "main"}), json!({"repo": "o/r"})] {
            assert!(source_of(&bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn pi_skills_folder() {
        let home = Path::new("/home/me");
        assert_eq!(pi_skills_dir(None, home), home.join(".pi").join("agent").join("skills"));
        assert_eq!(pi_skills_dir(Some("".into()), home), home.join(".pi").join("agent").join("skills"));
        assert_eq!(pi_skills_dir(Some("/opt/pi".into()), home), PathBuf::from("/opt/pi").join("skills"));
        assert!(TARGETS.contains(&"pi"));
    }

    /// A fake OpenAI-compatible home model: it answers the math question right only when the skill is in
    /// the prompt, and everything else the same way with or without it.
    async fn fake_model() -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut s, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut chunk = [0u8; 8192];
                    let body = loop {
                        let n = s.read(&mut chunk).await.unwrap_or(0);
                        if n == 0 {
                            return;
                        }
                        buf.extend_from_slice(&chunk[..n]);
                        let text = String::from_utf8_lossy(&buf).to_string();
                        if let Some(end) = text.find("\r\n\r\n") {
                            let len = text[..end].lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                            if buf.len() >= end + 4 + len {
                                break serde_json::from_slice::<Value>(&buf[end + 4..end + 4 + len]).unwrap_or(Value::Null);
                            }
                        }
                    };
                    let prompt = body["messages"][0]["content"].as_str().unwrap_or("");
                    let answer = if prompt.contains("3 pens") && prompt.contains("<skill name=\"math-helper\">") { "21" } else { "I don't know." };
                    let r = json!({"choices": [{"message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}]}).to_string();
                    let http = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{r}", r.len());
                    let _ = s.write_all(http.as_bytes()).await;
                    let _ = s.shutdown().await;
                });
            }
        });
        format!("http://{addr}/v1")
    }

    #[test]
    fn test_this_skill_runs_the_benchmark_with_and_without_it() {
        use crate::evals::{RunCtx, Sandbox, Target, Wire, WireKind};
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
            let wire = Wire { kind: WireKind::OpenAi, base: fake_model().await, key: None };
            let client = reqwest::Client::new();
            let sb = Sandbox::none();
            let cancel = std::sync::atomic::AtomicBool::new(false);
            let ctx = RunCtx { client: &client, sandbox: &sb, timeout: Duration::from_secs(10), repeats: 3, cancel: &cancel };
            let qs: Vec<_> = crate::evals::builtin().into_iter().filter(|q| q.group != "code").collect();
            let t = Target { provider_id: "lmstudio".into(), model: "home".into(), settings: Default::default() };
            let mut rows = 0;
            let rep = run_skill_test(&ctx, &wire, &t, &qs, "math-helper", "---\nname: math-helper\n---\nGive the final number alone.", &mut |_| rows += 1).await;
            assert_eq!(rows, 2 * qs.len() * 3, "every question, 3 times, without and with the skill");
            assert_eq!(rep.summaries.len(), 2);
            assert_eq!(rep.summaries[0].model, "home");
            assert_eq!(rep.summaries[1].model, "home + skill math-helper");
            assert_eq!(rep.summaries[1].passed, rep.summaries[0].passed + 3, "the skill fixed the math question in all 3 runs");
            let cmp = rep.comparison.clone().unwrap();
            assert_eq!((cmp.win, cmp.loss), (3, 0));
            assert!(rep.rows.iter().all(|r| r.batch == rep.batch), "one batch, so history keeps them together");
        });
    }
}
