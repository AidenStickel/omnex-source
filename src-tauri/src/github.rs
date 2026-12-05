//! GitHub access is confined to api.github.com. Tokens never cross back to React.
//! 5.12 (CORE-12, CORE-32): the repository browser, commits and GitHub skills (removed from the UI in
//! 5.6.10) are gone; only connecting accounts is left.
use crate::{
    error::{AppError, AppResult},
    storage::Db,
};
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn urls_escape_segments_and_offline_blocks() {
        let u = url(&["repos", "owner", "name", "commits", "feature/new"]);
        assert!(u.as_str().ends_with("feature%2Fnew"));
        let db = Db::open_in_memory().unwrap();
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
