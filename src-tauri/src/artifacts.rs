//! 5.8 (N54): Artifacts. AI-made HTML, SVG and small web apps are previewed in chat. The app's own
//! security policy blocks inline scripts, so each artifact is served from a private `artifact://`
//! address with its own strict policy: scripts and styles inside the artifact may run, but it can't
//! load anything from the network, reach Omnex or its data, or open windows. The chat shows it in a
//! sandboxed frame (no same-origin), so it also can't read the app around it.
use crate::error::{AppError, AppResult};
use std::{borrow::Cow, collections::HashMap, sync::Mutex};

const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_KEPT: usize = 40;

type Store = Option<(Vec<String>, HashMap<String, String>)>;
static STORE: Mutex<Store> = Mutex::new(None);

/// What the frame may do: inline scripts and styles of the artifact itself, data: images and fonts. Nothing else.
pub const POLICY: &str = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

/// 5.12 (CHAT-27): CSP's connect-src doesn't cover WebRTC, so a page could still reach the network through
/// ICE (a STUN server name carries data). This runs before any artifact or runner code: the WebRTC
/// constructors are removed and child frames (which would bring fresh ones) can't be reached from script.
pub const NO_WEBRTC: &str = "<script>(function(){var w=window;['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection','RTCDataChannel','RTCRtpSender','RTCRtpReceiver','RTCRtpTransceiver','RTCIceCandidate','RTCSessionDescription','RTCDtlsTransport','RTCIceTransport','RTCSctpTransport'].forEach(function(k){try{Object.defineProperty(w,k,{value:undefined,writable:false,configurable:false})}catch(e){}});[w.HTMLIFrameElement,w.HTMLFrameElement,w.HTMLObjectElement].forEach(function(C){if(!C)return;['contentWindow','contentDocument'].forEach(function(p){try{Object.defineProperty(C.prototype,p,{get:function(){return null},configurable:false})}catch(e){}})});try{Object.defineProperty(w,'frames',{get:function(){return w},configurable:false})}catch(e){}})();</script>";

/// 5.9 (AI-powered artifacts): `window.omnex` inside every artifact. ask(prompt) asks the chat's AI
/// (the person allows it once per artifact), get(key) / set(key, value) keep the artifact's own data.
/// Everything goes through postMessage to the Omnex window, which checks the sender and asks first.
pub const BRIDGE: &str = "<script>(function(){var n=0,w={};window.addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.omnexBridge!==2||!w[d.id])return;var p=w[d.id];delete w[d.id];d.error?p[1](new Error(d.error)):p[0](d.value)});function call(op,a){return new Promise(function(ok,no){var id=++n;w[id]=[ok,no];parent.postMessage({omnexBridge:1,id:id,op:op,args:a},'*')})}window.omnex={ask:function(prompt,opts){return call('ask',{prompt:String(prompt),system:opts&&opts.system?String(opts.system):''})},get:function(k){return call('get',{key:String(k)})},set:function(k,v){return call('set',{key:String(k),value:v===undefined?null:v})}};})();</script>";

/// A full HTML page for an artifact (SVG and bare HTML fragments get a page around them).
pub fn page(lang: &str, code: &str) -> String {
    let lang = lang.trim().to_ascii_lowercase();
    let body = if lang == "svg" || code.trim_start().starts_with("<svg") {
        format!("<div style=\"display:grid;place-items:center;min-height:96vh\">{code}</div>")
    } else if code.to_ascii_lowercase().contains("<html") {
        return with_bridge(code);
    } else {
        code.to_string()
    };
    format!("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">{NO_WEBRTC}{BRIDGE}<style>body{{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#fff;color:#111}}</style></head><body>{body}</body></html>")
}

/// Puts the bridge first inside a full page's <head> (or before everything when it has none).
fn with_bridge(code: &str) -> String {
    let lower = code.to_ascii_lowercase();
    if let Some(i) = lower.find("<head")
        && let Some(end) = lower[i..].find('>') {
            let at = i + end + 1;
            return format!("{}{NO_WEBRTC}{BRIDGE}{}", &code[..at], &code[at..]);
        }
    format!("{NO_WEBRTC}{BRIDGE}{code}")
}

// ---------- 5.9: AI-powered artifacts ----------

/// Most data one artifact may keep (all keys together).
const DATA_LIMIT: usize = 1024 * 1024;

fn data_file(app: &tauri::AppHandle, app_key: &str) -> AppResult<std::path::PathBuf> {
    use tauri::Manager;
    if app_key.is_empty() || app_key.len() > 80 || !app_key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(AppError::Invalid("Unknown artifact.".into()));
    }
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("artifact-data");
    std::fs::create_dir_all(&d)?;
    Ok(d.join(format!("{app_key}.json")))
}

fn data_read(app: &tauri::AppHandle, app_key: &str) -> AppResult<serde_json::Map<String, serde_json::Value>> {
    let p = data_file(app, app_key)?;
    Ok(std::fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default())
}

#[tauri::command]
pub fn artifact_data_get(app: tauri::AppHandle, app_key: String, key: String) -> AppResult<serde_json::Value> {
    Ok(data_read(&app, &app_key)?.get(&key).cloned().unwrap_or(serde_json::Value::Null))
}

#[tauri::command]
pub fn artifact_data_set(app: tauri::AppHandle, app_key: String, key: String, value: serde_json::Value) -> AppResult<()> {
    if key.is_empty() || key.len() > 200 {
        return Err(AppError::Invalid("Keys are 1 to 200 characters.".into()));
    }
    let mut m = data_read(&app, &app_key)?;
    if value.is_null() {
        m.remove(&key);
    } else {
        m.insert(key, value);
    }
    let bytes = serde_json::to_vec(&m).map_err(|e| AppError::Invalid(e.to_string()))?;
    if bytes.len() > DATA_LIMIT {
        return Err(AppError::Invalid("This artifact's saved data would go over 1 MB.".into()));
    }
    std::fs::write(data_file(&app, &app_key)?, bytes)?;
    Ok(())
}

/// One question from an artifact to the chat's AI (the app asks the person first).
#[tauri::command]
pub async fn artifact_ask(app: tauri::AppHandle, provider_id: String, model: String, prompt: String, system: Option<String>, conversation_id: Option<String>) -> AppResult<String> {
    if prompt.trim().is_empty() || prompt.len() > 50_000 {
        return Err(AppError::Invalid("The question is empty or too long.".into()));
    }
    let base = "You are answering a request from a small app (an artifact) running inside Omnex. Reply with just the answer the app asked for, without preamble.";
    let sys = match system.filter(|s| !s.trim().is_empty()) {
        Some(s) => format!("{base}\n\nThe app's instructions:\n{}", s.chars().take(4000).collect::<String>()),
        None => base.to_string(),
    };
    // 5.12 (CHAT-04): the chat's id, so an offline-only project keeps this on local models.
    let (text, _) = crate::gateway::one_shot(&app, conversation_id.as_deref().unwrap_or(""), &provider_id, &model, &sys, &prompt, false).await?;
    Ok(text.trim().to_string())
}

/// Stores an artifact page and returns its id (only the newest few are kept).
#[tauri::command]
pub fn artifact_put(lang: String, code: String) -> AppResult<String> {
    if code.len() > MAX_BYTES {
        return Err(AppError::Invalid("This artifact is too large to preview (2 MB limit).".into()));
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let mut g = STORE.lock().map_err(|_| AppError::Invalid("Artifact store unavailable.".into()))?;
    let (order, map) = g.get_or_insert_with(|| (Vec::new(), HashMap::new()));
    map.insert(id.clone(), page(&lang, &code));
    order.push(id.clone());
    while order.len() > MAX_KEPT {
        let old = order.remove(0);
        map.remove(&old);
    }
    Ok(id)
}

// ---------- 5.9: the sealed code runner ----------

/// The runner page may also load its own script from this protocol; the network stays blocked.
pub const RUNNER_POLICY: &str = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' artifact://localhost http://artifact.localhost; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

const RUNNER_PAGE: &str = "<!doctype html><html><head><meta charset=\"utf-8\"><title>Omnex code runner</title></head><body><script src=\"runner.js\"></script></body></html>";

/// The runner page with WebRTC removed before runner.js loads (5.12, CHAT-27).
fn runner_page() -> String {
    RUNNER_PAGE.replacen("<title>", &format!("{NO_WEBRTC}<title>"), 1)
}

/// The runner bundle (public/runner.js): from the app's built assets, or the source tree in development.
fn runner_js<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Option<Vec<u8>> {
    if let Some(a) = app.asset_resolver().get("runner.js".into()) {
        return Some(a.bytes);
    }
    let dev = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("public").join("runner.js");
    std::fs::read(dev).ok()
}

fn respond(status: u16, mime: &str, policy: &str, body: Vec<u8>) -> tauri::http::Response<Cow<'static, [u8]>> {
    tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Content-Security-Policy", policy)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .body(Cow::Owned(body))
        .unwrap_or_else(|_| tauri::http::Response::new(Cow::Borrowed(&b""[..])))
}

/// Routes the protocol: `/runner/` (page), `/runner/runner.js` (bundle), else an artifact.
pub fn route<R: tauri::Runtime>(app: &tauri::AppHandle<R>, path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    match path.split('?').next().unwrap_or("") {
        "/runner" | "/runner/" => respond(200, "text/html; charset=utf-8", RUNNER_POLICY, runner_page().into_bytes()),
        "/runner/runner.js" => match runner_js(app) {
            Some(js) => respond(200, "text/javascript; charset=utf-8", RUNNER_POLICY, js),
            None => respond(404, "text/javascript", RUNNER_POLICY, b"window.parent.postMessage({type:'missing'},'*')".to_vec()),
        },
        p => serve(p),
    }
}

/// Serves `artifact://localhost/<id>` (http://artifact.localhost/<id> on Windows).
pub fn serve(path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    let id = path.trim_start_matches('/').split(['/', '?']).next().unwrap_or("");
    let html = STORE.lock().ok().and_then(|g| g.as_ref().and_then(|(_, m)| m.get(id).cloned()));
    let (status, body) = match html {
        Some(h) => (200, h),
        None => (404, "<!doctype html><p style=\"font-family:system-ui\">This preview has expired. Open it again from the chat.</p>".to_string()),
    };
    tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", POLICY)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .body(Cow::Owned(body.into_bytes()))
        .unwrap_or_else(|_| tauri::http::Response::new(Cow::Borrowed(&b""[..])))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webrtc_is_removed_before_any_page_code() {
        // 5.12 (CHAT-27)
        for p in [page("html", "<script>new RTCPeerConnection()</script>"), page("html", "<html><head><title>x</title></head><body></body></html>"), runner_page()] {
            let guard = p.find("RTCPeerConnection'").expect("guard present");
            let code = p.find("<script>new RTCPeerConnection").or_else(|| p.find("<title>")).or_else(|| p.find("runner.js")).unwrap();
            assert!(guard < code, "{p}");
        }
    }

    #[test]
    fn wraps_svg_and_fragments_and_keeps_full_pages() {
        assert!(page("svg", "<svg></svg>").contains("<body><div"));
        assert!(page("html", "<h1>Hi</h1>").starts_with("<!doctype html>"));
        assert!(page("html", "<h1>Hi</h1>").contains("window.omnex"));
        let full = "<!doctype html><html><head><title>x</title></head><body>x</body></html>";
        let p = page("html", full);
        assert!(p.starts_with("<!doctype html><html><head><script>"), "bridge first in <head>: {p}");
        assert!(p.ends_with("<title>x</title></head><body>x</body></html>"));
        assert!(page("html", "<html><body>y</body></html>").starts_with("<script>"));
    }

    #[test]
    fn serves_with_a_strict_policy_and_expires() {
        let id = artifact_put("html".into(), "<p>hello</p>".into()).unwrap();
        let r = serve(&format!("/{id}"));
        assert_eq!(r.status(), 200);
        let csp = r.headers().get("Content-Security-Policy").unwrap().to_str().unwrap();
        assert!(csp.contains("connect-src 'none'") && csp.contains("default-src 'none'"));
        assert!(String::from_utf8_lossy(r.body()).contains("hello"));
        assert_eq!(serve("/nope").status(), 404);
        assert!(artifact_put("html".into(), "x".repeat(MAX_BYTES + 1)).is_err());
    }
}
