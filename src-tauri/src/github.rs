//! GitHub access is confined to api.github.com. Tokens never cross back to React.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::State;

fn invalid(s: &str) -> AppError {
    AppError::Invalid(s.into())
}
fn online(db: &Db) -> AppResult<()> {
    if crate::gateway::offline(db) {
        Err(invalid("Turn off Offline mode to connect to GitHub."))
    } else {
        Ok(())
    }
}
fn token() -> AppResult<String> {
    if let Some(secret) = crate::accounts::secret("github")? {
        return Ok(secret);
    }
    crate::security::misc_entry("integration:github")?
        .get_password()
        .map_err(|_| invalid("Connect GitHub with a personal access token first."))
}
fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("Omnex/4.8")
        .build()
        .map_err(|_| invalid("Could not create GitHub connection."))
}
pub(crate) async fn bounded_json(response: reqwest::Response, limit: usize) -> AppResult<Value> {
    use futures_util::StreamExt;
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| invalid("Connection interrupted."))?;
        if bytes.len() + chunk.len() > limit {
            return Err(invalid("Response exceeds the supported size."));
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| invalid("The server returned an invalid response."))
}
async fn request(secret: &str, method: reqwest::Method, url: reqwest::Url, body: Option<Value>) -> AppResult<Value> {
    let mut req = client()?
        .request(method, url)
        .bearer_auth(secret)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(body) = body {
        req = req.json(&body);
    }
    let res = req
        .send()
        .await
        .map_err(|_| invalid("GitHub could not be reached. Check your connection."))?;
    if !res.status().is_success() {
        return Err(invalid(match res.status().as_u16() {
            401 => "GitHub rejected the token. Reconnect with a valid token.",
            403 | 429 => "GitHub denied this request or its rate limit was reached. Check token permissions and try later.",
            404 => "Repository, branch or file not found, or your token does not have access.",
            409 | 422 => {
                "GitHub could not apply the change. The file may have changed, the branch may be protected, or the name is invalid. Reload before retrying."
            }
            _ => "GitHub returned an error. Try again later.",
        }));
    }
    bounded_json(res, 4 * 1024 * 1024).await
}
fn url(segments: &[&str]) -> reqwest::Url {
    let mut url = reqwest::Url::parse("https://api.github.com").expect("static URL");
    url.path_segments_mut().expect("hierarchical URL").extend(segments);
    url
}
fn repo_parts(repo: &str) -> AppResult<(&str, &str)> {
    let parts: Vec<_> = repo.split('/').collect();
    if parts.len() != 2
        || parts.iter().any(|s| {
            s.is_empty() || *s == "." || *s == ".." || s.len() > 100 || !s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        })
    {
        return Err(invalid("Use a repository in owner/name format."));
    }
    Ok((parts[0], parts[1]))
}
fn valid_path(path: &str) -> AppResult<()> {
    if path.len() > 1024
        || path.contains('\\')
        || path.chars().any(char::is_control)
        || (!path.is_empty() && path.split('/').any(|s| s.is_empty() || s == "." || s == ".."))
    {
        return Err(invalid("Invalid repository path."));
    }
    Ok(())
}
fn valid_ref(reference: &str) -> AppResult<()> {
    if reference.is_empty() || reference.len() > 255 || reference.starts_with('-') || reference.chars().any(char::is_control) {
        Err(invalid("Choose a valid branch or commit."))
    } else {
        Ok(())
    }
}
#[tauri::command]
pub async fn github_connect(db: State<'_, Db>, secret: String) -> AppResult<Value> {
    online(&db)?;
    if crate::accounts::selected_id("github").is_some() {
        return Err(invalid("Manage the selected account in Connected accounts."));
    }
    let secret = secret.trim();
    if secret.len() < 20 || secret.len() > 4096 || secret.chars().any(char::is_whitespace) {
        return Err(invalid("Enter a GitHub personal access token."));
    }
    let user = request(secret, reqwest::Method::GET, url(&["user"]), None).await?;
    crate::security::misc_entry("integration:github")?
        .set_password(secret)
        .map_err(|_| invalid("Could not save the token in your OS credential store."))?;
    Ok(json!({"login":user["login"], "name":user["name"]}))
}
#[tauri::command]
pub fn github_disconnect() -> AppResult<()> {
    if crate::accounts::selected_id("github").is_some() {
        return Err(invalid("Select another account, then remove this account in Connected accounts."));
    }
    match crate::security::misc_entry("integration:github")?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(invalid("Could not remove the saved GitHub token.")),
    }
}
#[tauri::command]
pub async fn github_account(db: State<'_, Db>) -> AppResult<Value> {
    online(&db)?;
    let user = request(&token()?, reqwest::Method::GET, url(&["user"]), None).await?;
    Ok(json!({"login":user["login"], "name":user["name"]}))
}
#[tauri::command]
pub async fn github_repositories(db: State<'_, Db>, page: u32) -> AppResult<Value> {
    online(&db)?;
    if !(1..=1000).contains(&page) {
        return Err(invalid("Invalid page."));
    }
    let mut target = url(&["user", "repos"]);
    target
        .query_pairs_mut()
        .append_pair("per_page", "100")
        .append_pair("page", &page.to_string())
        .append_pair("sort", "updated");
    let result = request(&token()?, reqwest::Method::GET, target, None).await?;
    let rows = result.as_array().ok_or_else(|| invalid("Unexpected GitHub repository response."))?;
    Ok(json!({"hasMore":rows.len() == 100, "repositories":rows.iter().map(|r| json!({
        "fullName":r["full_name"], "description":r["description"], "private":r["private"],
        "defaultBranch":r["default_branch"], "canPush":r["permissions"]["push"].as_bool().unwrap_or(false)
    })).collect::<Vec<_>>() }))
}
#[tauri::command]
pub async fn github_branches(db: State<'_, Db>, repo: String, page: u32) -> AppResult<Value> {
    online(&db)?;
    let (owner, name) = repo_parts(&repo)?;
    if !(1..=1000).contains(&page) {
        return Err(invalid("Invalid page."));
    }
    let mut target = url(&["repos", owner, name, "branches"]);
    target
        .query_pairs_mut()
        .append_pair("per_page", "100")
        .append_pair("page", &page.to_string());
    request(&token()?, reqwest::Method::GET, target, None).await
}
async fn contents(secret: &str, repo: &str, reference: &str, path: &str) -> AppResult<Value> {
    let (owner, name) = repo_parts(repo)?;
    valid_ref(reference)?;
    valid_path(path)?;
    let mut target = url(&["repos", owner, name, "contents"]);
    if !path.is_empty() {
        target.path_segments_mut().unwrap().extend(path.split('/'));
    }
    target.query_pairs_mut().append_pair("ref", reference);
    request(secret, reqwest::Method::GET, target, None).await
}
fn decode_file(v: &Value) -> AppResult<String> {
    if v["type"] != "file" || v["encoding"] != "base64" || v["size"].as_u64().unwrap_or(u64::MAX) > 512 * 1024 {
        return Err(invalid(
            "Only UTF-8 text files up to 512 KB can be opened here. Unsupported file encodings and submodules cannot be edited.",
        ));
    }
    let raw = v["content"]
        .as_str()
        .ok_or_else(|| invalid("File content missing."))?
        .replace(['\n', '\r'], "");
    let bytes = STANDARD.decode(raw).map_err(|_| invalid("Invalid file encoding."))?;
    if bytes.len() > 512 * 1024 {
        return Err(invalid("File exceeds 512 KB."));
    }
    if bytes.contains(&0) {
        return Err(invalid("Binary files cannot be edited."));
    }
    String::from_utf8(bytes).map_err(|_| invalid("This file is not UTF-8 text."))
}
#[tauri::command]
pub async fn github_contents(db: State<'_, Db>, repo: String, reference: String, path: String) -> AppResult<Value> {
    online(&db)?;
    let v = contents(&token()?, &repo, &reference, &path).await?;
    if let Some(rows) = v.as_array() {
        Ok(
            json!({"kind":"directory", "entries":rows.iter().map(|r| json!({"name":r["name"],"path":r["path"],"kind":r["type"]})).collect::<Vec<_>>(), "possiblyTruncated":rows.len() >= 1000}),
        )
    } else {
        Ok(json!({"kind":"file", "path":path,"sha":v["sha"],"content":decode_file(&v)?}))
    }
}
#[allow(clippy::too_many_arguments)] // explicit, typed Tauri IPC fields
#[tauri::command]
pub async fn github_commit(
    db: State<'_, Db>,
    repo: String,
    branch: String,
    path: String,
    sha: String,
    content: String,
    message: String,
    expected_login: String,
) -> AppResult<Value> {
    online(&db)?;
    let (owner, name) = repo_parts(&repo)?;
    valid_ref(&branch)?;
    valid_path(&path)?;
    if path.is_empty()
        || content.len() > 512 * 1024
        || content.contains('\0')
        || sha.len() != 40
        || !sha.chars().all(|c| c.is_ascii_hexdigit())
        || message.trim().is_empty()
        || message.len() > 500
    {
        return Err(invalid(
            "Provide an existing text file, its original SHA and a commit message (up to 500 characters).",
        ));
    }
    let mut target = url(&["repos", owner, name, "contents"]);
    target.path_segments_mut().unwrap().extend(path.split('/'));
    let secret = token()?;
    let user = request(&secret, reqwest::Method::GET, url(&["user"]), None).await?;
    if user["login"].as_str() != Some(&expected_login) {
        return Err(invalid("GitHub account changed. Reconnect and review this change again."));
    }
    let result = request(
        &secret,
        reqwest::Method::PUT,
        target,
        Some(json!({"branch":branch,"sha":sha,"content":STANDARD.encode(content),"message":message.trim()})),
    )
    .await?;
    db.audit("github.commit", &format!("{repo} {branch} {path}"))?;
    Ok(json!({"sha":result["content"]["sha"],"commit":result["commit"]["sha"]}))
}
#[tauri::command]
pub async fn github_create_branch(db: State<'_, Db>, repo: String, from: String, branch: String) -> AppResult<()> {
    online(&db)?;
    let (owner, name) = repo_parts(&repo)?;
    valid_ref(&from)?;
    valid_ref(&branch)?;
    let secret = token()?;
    let commit = request(&secret, reqwest::Method::GET, url(&["repos", owner, name, "commits", &from]), None).await?;
    request(
        &secret,
        reqwest::Method::POST,
        url(&["repos", owner, name, "git", "refs"]),
        Some(json!({"ref":format!("refs/heads/{branch}"), "sha":commit["sha"]})),
    )
    .await?;
    Ok(())
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub id: String,
    pub name: String,
    pub repo: String,
    pub path: String,
    pub sha: String,
    pub content: String,
    pub enabled: bool,
    pub local_only: bool,
}
pub fn skills(db: &Db) -> AppResult<Vec<Skill>> {
    db.with_conn(|c| {
        let mut statement = c.prepare("SELECT id,name,repo,path,sha,content,enabled,local_only FROM github_skills ORDER BY name")?;
        let rows = statement
            .query_map([], |r| {
                Ok(Skill {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    repo: r.get(2)?,
                    path: r.get(3)?,
                    sha: r.get(4)?,
                    content: r.get(5)?,
                    enabled: r.get(6)?,
                    local_only: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })
}
#[tauri::command]
pub fn github_skills(db: State<'_, Db>) -> AppResult<Vec<Skill>> {
    skills(&db)
}
/// The reviewed blob SHA is checked again. Remote changes require another review.
#[tauri::command]
pub async fn github_import_skill(db: State<'_, Db>, repo: String, reference: String, path: String, sha: String) -> AppResult<()> {
    online(&db)?;
    if path.rsplit('/').next() != Some("SKILL.md") {
        return Err(invalid("Select a SKILL.md file to import."));
    }
    let file = contents(&token()?, &repo, &reference, &path).await?;
    if file["sha"].as_str() != Some(&sha) {
        return Err(invalid("The skill changed since review. Reload and review it again."));
    }
    let content = decode_file(&file)?;
    if content.trim().is_empty() || content.len() > 32 * 1024 {
        return Err(invalid("Skill instructions must contain 1–32 KB of text."));
    }
    db.with_conn(|c| {
        let count: i64 = c.query_row("SELECT COUNT(*) FROM github_skills", [], |r| r.get(0))?;
        if count >= 100 { return Err(invalid("Skill library is full (100). Remove a skill first.")); }
        let name = path.strip_suffix("/SKILL.md").and_then(|p|p.rsplit('/').next()).unwrap_or(&repo);
        c.execute("INSERT INTO github_skills(id,name,repo,path,sha,content,enabled,local_only) VALUES(?1,?2,?3,?4,?5,?6,0,1) ON CONFLICT(repo,path) DO UPDATE SET sha=excluded.sha,content=excluded.content,enabled=0,local_only=1", rusqlite::params![uuid::Uuid::new_v4().to_string(),name,repo,path,sha,content])?;
        Ok(())
    })
}
#[tauri::command]
pub fn github_skill_set(db: State<'_, Db>, id: String, enabled: bool, local_only: bool, remove: bool) -> AppResult<()> {
    db.with_conn(|c| {
        if remove {
            c.execute("DELETE FROM github_skills WHERE id=?1", [&id])?;
        } else {
            let total: i64 = c.query_row(
                "SELECT COALESCE(SUM(length(CAST(content AS BLOB))),0) FROM github_skills WHERE enabled=1 AND id<>?1",
                [&id],
                |r| r.get(0),
            )?;
            let size: i64 = c.query_row("SELECT length(CAST(content AS BLOB)) FROM github_skills WHERE id=?1", [&id], |r| {
                r.get(0)
            })?;
            if enabled && total + size > 64 * 1024 {
                return Err(invalid("Enabled skills exceed 64 KB. Disable another skill first."));
            }
            c.execute(
                "UPDATE github_skills SET enabled=?2,local_only=?3 WHERE id=?1",
                rusqlite::params![id, enabled, local_only],
            )?;
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_paths_and_invalid_repositories() {
        for p in ["../secret", "/abs", "a//b", "a/../b", "a\\b", "a\n"] {
            assert!(valid_path(p).is_err());
        }
        assert!(valid_path("skills/my skill/SKILL.md").is_ok());
        for r in ["a/b/c", "../b", "a/b?x", "a/"] {
            assert!(repo_parts(r).is_err());
        }
        assert!(repo_parts("owner/repo.name").is_ok());
        let u = url(&["repos", "owner", "name", "commits", "feature/new"]);
        assert!(u.as_str().ends_with("feature%2Fnew"));
    }
    #[test]
    fn rejects_binary_large_and_symlink_files() {
        let file = |bytes: &[u8]| json!({"type":"file","encoding":"base64","size":bytes.len(),"content":STANDARD.encode(bytes)});
        assert_eq!(decode_file(&file("héllo".as_bytes())).unwrap(), "héllo");
        assert!(decode_file(&file(b"abc\0def")).is_err());
        assert!(decode_file(&json!({"type":"symlink"})).is_err());
        let mut huge = file(b"x");
        huge["size"] = json!(600_000);
        assert!(decode_file(&huge).is_err());
    }
    #[test]
    fn fresh_library_and_local_gate() {
        let db = Db::open_in_memory().unwrap();
        assert!(skills(&db).unwrap().is_empty());
        db.setting_set("offline.enabled", "1").unwrap();
        assert!(online(&db).is_err());
    }
    #[tokio::test]
    async fn response_limits_apply_to_real_http() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = [0u8; 2048];
                let _ = socket.read(&mut request).await;
                socket
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 13\r\nConnection: close\r\n\r\n{\"value\":123}")
                    .await
                    .unwrap();
            }
        });
        let response = reqwest::get(format!("http://{addr}")).await.unwrap();
        assert!(bounded_json(response, 8).await.is_err());
        let response = reqwest::get(format!("http://{addr}")).await.unwrap();
        assert_eq!(bounded_json(response, 100).await.unwrap()["value"], 123);
        server.await.unwrap();
    }
}

/// 5.6.10 Accounts page: every GitHub account Omnex has a token for (the main one and saved
/// accounts), with who it signs in as. A failing token shows its error instead of a name.
#[tauri::command]
pub async fn github_accounts_info(db: State<'_, Db>) -> AppResult<Vec<Value>> {
    online(&db)?;
    let mut tokens: Vec<(Option<String>, String, bool, Option<String>)> = Vec::new();
    let selected = crate::accounts::selected_id("github");
    if let Ok(t) = crate::security::misc_entry("integration:github")?.get_password() {
        tokens.push((None, "Main account".into(), selected.is_none(), Some(t)));
    }
    let saved: Vec<(String, String)> = db.with_conn(|c| {
        let mut st = c.prepare("SELECT id,label FROM connection_accounts WHERE provider='github' ORDER BY label")?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    })?;
    for (id, label) in saved {
        let t = crate::security::misc_entry(&format!("account:{id}"))?.get_password().ok();
        let active = selected.as_deref() == Some(id.as_str());
        tokens.push((Some(id), label, active, t));
    }
    let mut out = Vec::new();
    for (id, label, active, t) in tokens {
        let who = match &t {
            Some(t) => request(t, reqwest::Method::GET, url(&["user"]), None).await.map(|u| (u["login"].as_str().map(str::to_string), u["name"].as_str().map(str::to_string))),
            None => Err(invalid("Token missing")),
        };
        out.push(match who {
            Ok((login, name)) => json!({"id": id, "label": label, "active": active, "login": login, "name": name, "error": null}),
            Err(e) => json!({"id": id, "label": label, "active": active, "login": null, "name": null, "error": e.to_string()}),
        });
    }
    Ok(out)
}

/// Opens GitHub's "new token" page so connecting an account is one paste.
#[tauri::command]
pub fn github_open_token_page(app: tauri::AppHandle) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url("https://github.com/settings/personal-access-tokens/new", None::<&str>)
        .map_err(|e| invalid(&e.to_string()))
}
