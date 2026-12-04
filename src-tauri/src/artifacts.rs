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

/// A full HTML page for an artifact (SVG and bare HTML fragments get a page around them).
pub fn page(lang: &str, code: &str) -> String {
    let lang = lang.trim().to_ascii_lowercase();
    let body = if lang == "svg" || code.trim_start().starts_with("<svg") {
        format!("<div style=\"display:grid;place-items:center;min-height:96vh\">{code}</div>")
    } else if code.to_ascii_lowercase().contains("<html") {
        return code.to_string();
    } else {
        code.to_string()
    };
    format!("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>body{{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#fff;color:#111}}</style></head><body>{body}</body></html>")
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
        "/runner" | "/runner/" => respond(200, "text/html; charset=utf-8", RUNNER_POLICY, RUNNER_PAGE.as_bytes().to_vec()),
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
    fn wraps_svg_and_fragments_and_keeps_full_pages() {
        assert!(page("svg", "<svg></svg>").contains("<body><div"));
        assert!(page("html", "<h1>Hi</h1>").starts_with("<!doctype html>"));
        let full = "<!doctype html><html><body>x</body></html>";
        assert_eq!(page("html", full), full);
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
