//! 5.9: ChatGPT inside Omnex, for its image generator on your own plan (owner's choice, with the
//! OpenAI-key route). ChatGPT's own website runs in a window inside Omnex: you sign in once, a picture
//! request opens it with your prompt filled in (chatgpt.com/?q=…, ChatGPT's own link format), you press
//! Send there, and "Save picture to Omnex" copies the newest picture into your chat. Omnex never
//! presses anything in ChatGPT for you (OpenAI's terms don't allow driving it with a program).
//! The webview has no access to Omnex commands, like the Slack and browser panels.

use base64::Engine;
use serde_json::{json, Value};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

use crate::error::{AppError, AppResult};
use crate::storage::{now_ms, Db};

const LABEL: &str = "gptweb";
const HOME: &str = "https://chatgpt.com/";

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// Hosts that stay inside the ChatGPT window (sign-in and pictures included).
/// 5.12 (CORE-30): the embedded panels (ChatGPT, Slack, Hugging Face) open outside links in the browser.
/// Redirect chains and script-driven navigations could pop up tab after tab, so the same link opens at
/// most once in 10 s and at most 3 links open per 10 s in all.
static OPENED: std::sync::Mutex<Vec<(i64, String)>> = std::sync::Mutex::new(Vec::new());

pub(crate) fn external_allowed(url: &str) -> bool {
    let mut seen = OPENED.lock().unwrap_or_else(|e| e.into_inner());
    allow_open(&mut seen, url, now_ms())
}

fn allow_open(seen: &mut Vec<(i64, String)>, url: &str, now: i64) -> bool {
    seen.retain(|(t, _)| now - t < 10_000);
    if seen.len() >= 3 || seen.iter().any(|(_, u)| u == url) {
        return false;
    }
    seen.push((now, url.to_string()));
    true
}

pub fn gpt_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    ["chatgpt.com", "openai.com", "oaistatic.com", "oaiusercontent.com", "auth0.com", "live.com", "microsoftonline.com", "apple.com", "challenges.cloudflare.com"]
        .iter()
        .any(|d| h == *d || h.ends_with(&format!(".{d}")))
}

/// ChatGPT's own link that opens a new chat with the prompt filled in (pure, for tests).
pub fn prompt_url(prompt: &str) -> String {
    let enc: String = prompt.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("{HOME}?q={enc}")
}

#[tauri::command]
pub async fn gptweb_show(app: AppHandle, prompt: Option<String>, x: f64, y: f64, w: f64, h: f64) -> AppResult<Value> {
    let (pos, size) = (LogicalPosition::new(x.max(0.0), y.max(0.0)), LogicalSize::new(w.max(50.0), h.max(50.0)));
    let target = match prompt.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => prompt_url(&p.chars().take(2000).collect::<String>()),
        None => HOME.into(),
    };
    let url = tauri::Url::parse(&target).map_err(|e| err(e.to_string()))?;
    if let Some(wv) = app.get_webview(LABEL) {
        wv.set_position(pos).map_err(|e| err(e.to_string()))?;
        wv.set_size(size).map_err(|e| err(e.to_string()))?;
        wv.show().map_err(|e| err(e.to_string()))?;
        if prompt.as_deref().is_some_and(|p| !p.trim().is_empty()) {
            wv.navigate(url).map_err(|e| err(e.to_string()))?;
        }
        return Ok(json!({ "ok": true }));
    }
    let window = app.get_window("main").ok_or_else(|| err("Main window not found."))?;
    let a = app.clone();
    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url)).on_navigation(move |u| {
        if !["http", "https"].contains(&u.scheme()) {
            return false;
        }
        if u.host_str().is_some_and(gpt_host) {
            return true;
        }
        if external_allowed(u.as_str()) {
            use tauri_plugin_opener::OpenerExt;
            let _ = a.opener().open_url(u.to_string(), None::<&str>);
        }
        false
    });
    window.add_child(builder, pos, size).map_err(|e| err(format!("Could not open ChatGPT: {e}")))?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn gptweb_hide(app: AppHandle) -> AppResult<()> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.hide().map_err(|e| err(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn gptweb_nav(app: AppHandle, action: String) -> AppResult<()> {
    let wv = app.get_webview(LABEL).ok_or_else(|| err("Open ChatGPT first."))?;
    match action.as_str() {
        "reload" => wv.reload().map_err(|e| err(e.to_string()))?,
        "home" => wv.navigate(tauri::Url::parse(HOME).map_err(|e| err(e.to_string()))?).map_err(|e| err(e.to_string()))?,
        "back" => wv.eval("history.back()").map_err(|e| err(e.to_string()))?,
        _ => return Err(err("Unknown action.")),
    }
    Ok(())
}

/// Reads the newest picture ChatGPT made in the open chat (you clicked Save): fetched inside that
/// window with your session, returned as base64. Only images from ChatGPT's own picture hosts count.
const LATEST_PICTURE: &str = r#"(function(){window.__omx=window.__omx||{};var S='__SLOT__';(async function(){
var imgs=[].slice.call(document.querySelectorAll('img')).filter(function(i){var s=i.currentSrc||i.src||'';return i.naturalWidth>=256&&(/oaiusercontent\.com|\/backend-api\/estuary\/content|\/files\//.test(s));});
if(!imgs.length)return {ok:false,error:'no_picture'};
var img=imgs[imgs.length-1];var r=await fetch(img.currentSrc||img.src,{credentials:'include'});if(!r.ok)return {ok:false,error:'http_'+r.status};
var b=await r.blob();if(b.size>25*1024*1024)return {ok:false,error:'too_big'};
var data=await new Promise(function(res){var f=new FileReader();f.onload=function(){res(String(f.result));};f.readAsDataURL(b);});
return {ok:true,dataUrl:data,alt:img.alt||''};
})().then(function(v){window.__omx[S]=JSON.stringify(v);},function(e){window.__omx[S]=JSON.stringify({ok:false,error:String(e&&e.message||e)});});return 0;})()"#;

/// Saves ChatGPT's newest picture into Omnex: the Images library, and the chat when one is given.
#[tauri::command]
pub async fn gptweb_save_latest(app: AppHandle, conversation_id: Option<String>, prompt: Option<String>) -> AppResult<Value> {
    let wv = app.get_webview(LABEL).ok_or_else(|| err("Open ChatGPT first."))?;
    let slot = uuid::Uuid::new_v4().simple().to_string();
    crate::slackweb::eval_json(&wv, LATEST_PICTURE.replace("__SLOT__", &slot)).await?;
    let poll = format!("(function(){{var o=window.__omx||{{}};var v=o['{slot}'];if(v===undefined)return null;delete o['{slot}'];return v;}})()");
    let mut got: Option<Value> = None;
    for _ in 0..150 {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        if let Value::String(s) = crate::slackweb::eval_json(&wv, poll.clone()).await? {
            got = serde_json::from_str(&s).ok();
            break;
        }
    }
    let v = got.ok_or_else(|| err("ChatGPT took too long to hand over the picture."))?;
    if v["ok"].as_bool() != Some(true) {
        return Err(err(match v["error"].as_str().unwrap_or("") {
            "no_picture" => "There's no finished picture in this ChatGPT chat yet. Wait until ChatGPT is done, then save.".to_string(),
            "too_big" => "That picture is larger than 25 MB.".to_string(),
            e => format!("Couldn't save the picture ({e})."),
        }));
    }
    let data_url = v["dataUrl"].as_str().unwrap_or("");
    let (meta, b64) = data_url.split_once(',').ok_or_else(|| err("The picture data was damaged."))?;
    let ext = if meta.contains("jpeg") || meta.contains("jpg") { "jpg" } else if meta.contains("webp") { "webp" } else { "png" };
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| err("The picture data was damaged."))?;
    let label = prompt.clone().unwrap_or_else(|| "chatgpt picture".into());
    let path = crate::images::dir(&app)?.join(format!("{}-chatgpt-{}.{ext}", now_ms(), crate::images::slug(&label)));
    std::fs::write(&path, &bytes)?;
    let db = app.state::<Db>();
    if let Some(cid) = conversation_id.filter(|c| !c.is_empty()) {
        let p = prompt.unwrap_or_else(|| "Picture from ChatGPT".into());
        let keep = db.conversation(&cid).ok().map(|c| (c.provider_id, c.model));
        let ex = db.begin_exchange(&cid, Some(&format!("Image: {}", p.trim())), &[], "chatgpt-web", "ChatGPT (your plan)")?;
        if let Some((pv, m)) = keep {
            let _ = db.conversation_set_model(&cid, &pv, &m);
        }
        let alt: String = p.chars().filter(|c| *c != ']' && *c != '[').take(120).collect();
        db.finish_message(&ex.assistant.id, &format!("![{alt}]({})", path.display()), "complete", None)?;
        use tauri::Emitter;
        let _ = app.emit(crate::gateway::CONVERSATION_UPDATED, json!({ "conversationId": cid }));
    }
    let _ = db.audit("image.chatgpt_web", &path.display().to_string());
    Ok(json!({ "path": path.display().to_string(), "dataUrl": data_url }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// CORE-30: repeated or bursty navigations don't keep opening browser tabs.
    #[test]
    fn outside_links_are_rate_limited() {
        let mut seen = Vec::new();
        assert!(allow_open(&mut seen, "https://a.example", 0));
        assert!(!allow_open(&mut seen, "https://a.example", 500), "same link again");
        assert!(allow_open(&mut seen, "https://b.example", 600));
        assert!(allow_open(&mut seen, "https://c.example", 700));
        assert!(!allow_open(&mut seen, "https://d.example", 800), "four in 10 s");
        assert!(allow_open(&mut seen, "https://a.example", 11_000), "later is fine");
    }

    #[test]
    fn chatgpt_window_rules() {
        assert!(gpt_host("chatgpt.com") && gpt_host("files.oaiusercontent.com") && gpt_host("auth.openai.com"));
        assert!(!gpt_host("evil-chatgpt.com") && !gpt_host("accounts.google.com"));
        assert_eq!(prompt_url("Create an image of a banana"), "https://chatgpt.com/?q=Create%20an%20image%20of%20a%20banana");
        assert!(LATEST_PICTURE.contains("credentials:'include'") && LATEST_PICTURE.contains("__SLOT__"));
    }
}
