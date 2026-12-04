//! 5.9: Slack's own web app inside Omnex (owner: "fully usable in the Omnex app, matching the Omnex
//! theme"). A child webview on the Slack page shows app.slack.com; you sign in once there and stay
//! signed in. Huddles and calls run in it too (Windows asks once for the microphone and camera).
//!
//! - Restyled to Carbon Pro or Light by a style sheet injected before Slack's page runs, kept on
//!   Slack's own CSS variables so it survives Slack's updates. Theme changes apply live.
//! - Only Slack's own sites open in it; other links open in your browser. Google refuses sign-in inside
//!   app windows, so "Sign in with Google" in Slack won't work here: use the email code instead.
//! - The webview has no access to Omnex (no IPC), like the browser panel.

use serde_json::{json, Value};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

use crate::error::{AppError, AppResult};

const LABEL: &str = "slackweb";
const HOME: &str = "https://app.slack.com/client";

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// Hosts that stay inside the Slack panel.
pub fn slack_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    ["slack.com", "slack-edge.com", "slackb.com", "slack-files.com", "slack-imgs.com", "slack-redir.net"].iter().any(|d| h == *d || h.ends_with(&format!(".{d}")))
}

/// The Omnex look for Slack, on Slack's own CSS variables.
pub fn theme_css(theme: &str) -> String {
    let (bg, surface, surface2, line, text, muted, accent) = if theme == "light" {
        ("#f6f6f7", "#ffffff", "#eeeef1", "#e1e1e5", "#17181b", "#62646b", "#6b5fb5")
    } else {
        ("#111111", "#181818", "#212121", "#262626", "#ededed", "#8f8f8f", "#8b5cf6")
    };
    format!(
        ":root,body,.p-client,.c-sk-modal,.p-ia4_client{{\
--sk_primary_background:{surface}!important;--sk_primary_foreground:{text}!important;\
--sk_inverted_background:{text}!important;--sk_inverted_foreground:{surface}!important;\
--sk_foreground_max:{text}!important;--sk_foreground_high:{muted}!important;--sk_foreground_low:{line}!important;--sk_foreground_min:{surface2}!important;\
--sk_highlight:{accent}!important;--sk_highlight_hover:{accent}!important;--sk_highlight_accent:{accent}!important;\
--sk_secondary_background:{surface2}!important;--sk_tertiary_background:{bg}!important;\
--sk_foreground_max_solid:{text}!important;--sk_foreground_high_solid:{muted}!important;--sk_foreground_low_solid:{line}!important;--sk_foreground_min_solid:{surface2}!important;\
--sk_primary_background_rgb:none;}}\
body{{background:{bg}!important;font-family:'Plus Jakarta Sans',system-ui,sans-serif;}}\
.p-ia4_client .p-tab_rail,.p-ia4_client .p-control_strip,.p-client_workspace_wrapper,.p-ia4_top_nav{{background:{bg}!important;}}\
.p-ia4_client .p-view_contents,.p-workspace__primary_view_contents,.p-view_contents{{background:{surface}!important;}}\
.p-channel_sidebar{{background:{surface}!important;--sk_sidebar_background:{surface}!important;}}\
.c-button--primary,.c-button--primary:hover{{background:{accent}!important;border-color:{accent}!important;}}\
.c-texty_input,.ql-editor{{background:{surface2}!important;color:{text}!important;}}"
    )
}

fn init_script(theme: &str) -> String {
    let css = serde_json::to_string(&theme_css(theme)).unwrap_or_else(|_| "\"\"".into());
    format!(
        "(function(){{var css={css};function put(){{var s=document.getElementById('omnex-theme');if(!s){{s=document.createElement('style');s.id='omnex-theme';(document.head||document.documentElement).appendChild(s);}}s.textContent=window.__omnexCss||css;\
if(s.nextSibling&&s.parentNode)s.parentNode.appendChild(s);}}window.__omnexTheme=function(c){{window.__omnexCss=c;put();}};\
document.addEventListener('DOMContentLoaded',put);new MutationObserver(function(){{var s=document.getElementById('omnex-theme');if(!s||s.nextSibling)put();}}).observe(document.documentElement,{{childList:true,subtree:false}});put();}})();"
    )
}

#[tauri::command]
pub async fn slackweb_show(app: AppHandle, theme: String, x: f64, y: f64, w: f64, h: f64) -> AppResult<Value> {
    let (pos, size) = (LogicalPosition::new(x.max(0.0), y.max(0.0)), LogicalSize::new(w.max(50.0), h.max(50.0)));
    if let Some(wv) = app.get_webview(LABEL) {
        wv.set_position(pos).map_err(|e| err(e.to_string()))?;
        wv.set_size(size).map_err(|e| err(e.to_string()))?;
        wv.show().map_err(|e| err(e.to_string()))?;
        return Ok(json!({ "url": wv.url().map(|u| u.to_string()).unwrap_or_default() }));
    }
    let window = app.get_window("main").ok_or_else(|| err("Main window not found."))?;
    let a = app.clone();
    let start = tauri::Url::parse(HOME).map_err(|e| err(e.to_string()))?;
    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(start))
        .initialization_script(init_script(&theme))
        .on_navigation(move |u| {
            if !["http", "https"].contains(&u.scheme()) {
                return false;
            }
            if u.host_str().is_some_and(slack_host) {
                return true;
            }
            // Everything else (links people share, Google sign-in) opens in the browser.
            use tauri_plugin_opener::OpenerExt;
            let _ = a.opener().open_url(u.to_string(), None::<&str>);
            false
        });
    window.add_child(builder, pos, size).map_err(|e| err(format!("Could not open Slack: {e}")))?;
    Ok(json!({ "url": HOME }))
}

#[tauri::command]
pub async fn slackweb_hide(app: AppHandle) -> AppResult<()> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.hide().map_err(|e| err(e.to_string()))?;
    }
    Ok(())
}

/// Applies Carbon Pro or Light to Slack right away.
#[tauri::command]
pub async fn slackweb_theme(app: AppHandle, theme: String) -> AppResult<()> {
    if let Some(wv) = app.get_webview(LABEL) {
        let css = serde_json::to_string(&theme_css(&theme)).unwrap_or_default();
        wv.eval(format!("window.__omnexTheme&&window.__omnexTheme({css})")).map_err(|e| err(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn slackweb_nav(app: AppHandle, action: String) -> AppResult<()> {
    let wv = app.get_webview(LABEL).ok_or_else(|| err("Open Slack first."))?;
    match action.as_str() {
        "reload" => wv.reload().map_err(|e| err(e.to_string()))?,
        "home" => wv.navigate(tauri::Url::parse(HOME).map_err(|e| err(e.to_string()))?).map_err(|e| err(e.to_string()))?,
        "back" => wv.eval("history.back()").map_err(|e| err(e.to_string()))?,
        _ => return Err(err("Unknown action.")),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_slack_stays_inside() {
        assert!(slack_host("app.slack.com"));
        assert!(slack_host("a.slack-edge.com"));
        assert!(slack_host("slack.com"));
        assert!(!slack_host("evilslack.com"));
        assert!(!slack_host("accounts.google.com"));
    }

    #[test]
    fn themes_use_slack_variables() {
        assert!(theme_css("carbon").contains("--sk_primary_background:#181818"));
        assert!(theme_css("light").contains("--sk_primary_background:#ffffff"));
        assert!(init_script("carbon").contains("omnex-theme"));
    }
}
