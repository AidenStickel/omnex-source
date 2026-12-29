//! Argus brain part 2, Task 4: websites with the owner's accounts, through Omnex's Chrome extension (the owner's
//! real, signed-in browser; src-tauri/src/chrome/). No cloud AI drives anything here: the local brain asks for one
//! deterministic step at a time (open, read, act on an element found by its label).
//! Rules that hold whatever the brain asks:
//! - Clicking, typing and keys only in tabs Argus opened itself; reading any tab.
//! - A step that sends, posts, buys, deletes, signs in or out or submits a form (chrome/safety.rs words) answers
//!   `needsYes` until it comes back confirmed (the app asks the owner out loud first).
//! - The final buy click only with the "Real-world tasks" setting on "all the way, with a yes"; never typing into
//!   password, card or one-time-code fields; never a blocked site.
//! - Page text comes back marked as untrusted page content.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::chrome::{bridge, safety};

static TABS: Mutex<Option<HashSet<i64>>> = Mutex::new(None);
/// The tab Argus used last (reads and acts default to it).
static LAST: Mutex<Option<i64>> = Mutex::new(None);

pub const REAL_WORLD_KEY: &str = "device.argus.brain.realWorld";

fn ours(tab: i64) -> bool {
    TABS.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|s| s.contains(&tab))
}

fn words(s: &str) -> Vec<String> {
    s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// 0…100: how well an element's label fits the words said ("Send", "Reply", "Search mail").
pub fn label_score(want: &str, label: &str) -> u32 {
    let (w, l) = (words(want), words(label));
    if w.is_empty() || l.is_empty() {
        return 0;
    }
    let (wj, lj) = (w.join(" "), l.join(" "));
    if wj == lj {
        return 100;
    }
    if lj.starts_with(&wj) {
        return 85;
    }
    if lj.contains(&wj) {
        return 70;
    }
    let hit = w.iter().filter(|x| l.contains(x)).count();
    if hit == w.len() { 60 } else { (hit * 50 / w.len()) as u32 }
}

/// The element (from a page.read answer) for an id or a label; the best label match must score 50 or more.
pub fn element_for<'a>(page: &'a Value, id: Option<u64>, target: &str) -> Option<&'a Value> {
    let els = page.get("elements")?.as_array()?;
    if let Some(id) = id {
        return els.iter().find(|e| e.get("id").and_then(|x| x.as_u64()) == Some(id));
    }
    let label = |e: &Value| e.get("label").and_then(|x| x.as_str()).unwrap_or("").to_string();
    els.iter().map(|e| (label_score(target, &label(e)), e)).filter(|(s, _)| *s >= 50).max_by_key(|(s, _)| *s).map(|(_, e)| e)
}

/// Shopping pages (for the "open the site" setting: look, don't touch).
pub fn shopping_page(url: &str, title: &str) -> bool {
    let t = format!("{} {}", url.to_lowercase(), title.to_lowercase());
    ["cart", "checkout", "basket", "/order", "place your order", "payment"].iter().any(|w| t.contains(w))
}

/// What a step needs before it runs: Ok(None) = go, Ok(Some(label)) = the owner's yes first, Err = never.
pub fn gate(op: &str, el: Option<&Value>, text: &str, key: &str, real_world: &str, url: &str, title: &str) -> Result<Option<String>, String> {
    let label = el.and_then(|e| e.get("label")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let in_form = el.is_some_and(|e| e.get("form").and_then(|x| x.as_bool()) == Some(true) && ["submit", "button", "image"].contains(&e.get("type").and_then(|x| x.as_str()).unwrap_or("")));
    let sensitive = el.is_some_and(|e| e.get("sensitive").and_then(|x| x.as_bool()) == Some(true));
    if op == "type" && sensitive {
        return Err("Argus never types into password, card or one-time-code fields. Please fill that in yourself.".into());
    }
    if real_world == "open" && op != "scroll" && shopping_page(url, title) {
        return Err("Real-world tasks are set to open the site only, so the rest is yours.".into());
    }
    let buy = format!(" {} ", words(&label).join(" "));
    if matches!(op, "click" | "check") && super::hands::BUY.iter().any(|w| buy.contains(&format!(" {w} "))) {
        if real_world != "all" {
            return Err(format!("Ready at \"{label}\": the final step is yours (Real-world tasks: up to checkout)."));
        }
        return Ok(Some(label));
    }
    let risky = match op {
        "click" | "check" => safety::risky_label(&label, in_form) || (in_form && label.trim().is_empty()),
        "key" | "enter" => op == "enter" || safety::submits(key),
        "select" => safety::risky_label(&label, false) || safety::risky_label(text, false),
        "type" => text.contains(['\n', '\r']),
        _ => false,
    };
    Ok(risky.then(|| if label.is_empty() { key.to_string() } else { label }))
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn tabs() -> Result<Vec<Value>, String> {
    Ok(bridge::call("tabs.list", json!({}), 20).await.map_err(err)?.as_array().cloned().unwrap_or_default())
}

/// The tab to use: the one given, Argus's last, or (for reading) the active tab.
async fn pick_tab(given: Option<i64>, read: bool) -> Result<(i64, Value), String> {
    let all = tabs().await?;
    let find = |id: i64| all.iter().find(|t| t.get("tabId").and_then(|x| x.as_i64()) == Some(id)).cloned();
    let last = *LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(id) = given.or(last)
        && let Some(t) = find(id)
    {
        return Ok((id, t));
    }
    if read && let Some(t) = all.iter().find(|t| t.get("active").and_then(|x| x.as_bool()) == Some(true)) {
        return Ok((t.get("tabId").and_then(|x| x.as_i64()).unwrap_or(0), t.clone()));
    }
    Err("I haven't opened a page in Chrome for this yet.".into())
}

fn s(a: &Value, k: &str) -> String {
    a.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// One web step. `real_world` is the owner's setting (open / checkout / all).
pub async fn web(op: &str, a: &Value, real_world: &str) -> Result<Value, String> {
    if !bridge::connected() {
        return Err("The Omnex extension isn't connected in Chrome (Omnex → Browser → Setup).".into());
    }
    let st = crate::chrome::settings();
    let blocked = |u: &str| safety::check_site(u, &st.allowed, &st.blocked).map(|k| format!("{} is blocked ({k}).", safety::host_of(u)));
    match op {
        "open" => {
            let url = s(a, "url");
            if let Some(e) = blocked(&url) {
                return Err(e);
            }
            let r = bridge::call("tabs.open", json!({"url": url, "background": false, "taskId": "argus"}), 30).await.map_err(err)?;
            if let Some(id) = r.get("tabId").and_then(|x| x.as_i64()) {
                TABS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashSet::new).insert(id);
                *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(id);
            }
            Ok(r)
        }
        "read" => {
            let (tab, info) = pick_tab(a.get("tab").and_then(|x| x.as_i64()), true).await?;
            if let Some(e) = blocked(info.get("url").and_then(|x| x.as_str()).unwrap_or("")) {
                return Err(e);
            }
            let mut page = bridge::call("page.read", json!({"tabId": tab, "maxChars": 6000}), 30).await.map_err(err)?;
            let text = page.get("text").and_then(|x| x.as_str()).unwrap_or("").to_string();
            page["text"] = json!(format!("{}\n{}\n{}", safety::PAGE_START, safety::untrusted(&text), safety::PAGE_END));
            page["tabId"] = json!(tab);
            Ok(page)
        }
        "act" => {
            let (tab, info) = pick_tab(a.get("tab").and_then(|x| x.as_i64()), false).await?;
            if !ours(tab) {
                return Err("I only click and type in tabs I opened myself.".into());
            }
            let url = info.get("url").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if let Some(e) = blocked(&url) {
                return Err(e);
            }
            let step = s(a, "op");
            if !["click", "type", "select", "enter", "scroll", "key", "check"].contains(&step.as_str()) {
                return Err("Unknown web step.".into());
            }
            let page = bridge::call("page.read", json!({"tabId": tab, "maxChars": 2000}), 30).await.map_err(err)?;
            let el = element_for(&page, a.get("id").and_then(|x| x.as_u64()), &s(a, "target"));
            if el.is_none() && matches!(step.as_str(), "click" | "type" | "select" | "check") {
                return Err(format!("I can't find \"{}\" on the page.", s(a, "target")));
            }
            let title = page.get("title").and_then(|x| x.as_str()).unwrap_or("");
            if let Some(label) = gate(&step, el, &s(a, "text"), &s(a, "key"), real_world, &url, title)?
                && a.get("confirmed").and_then(|x| x.as_bool()) != Some(true)
            {
                return Ok(json!({"needsYes": true, "label": label}));
            }
            let id = el.and_then(|e| e.get("id")).cloned().unwrap_or(Value::Null);
            let r = bridge::call("page.act", json!({"tabId": tab, "op": step, "id": id, "text": a.get("text"), "key": a.get("key")}), 30).await.map_err(err)?;
            Ok(json!({"ok": r.get("ok").and_then(|x| x.as_bool()).unwrap_or(true), "msg": r.get("msg").cloned().unwrap_or(Value::Null), "label": el.and_then(|e| e.get("label")).cloned().unwrap_or(Value::Null)}))
        }
        _ => Err("Unknown web request.".into()),
    }
}

/// Steam client pages Argus may open (steam:// links; nothing else is opened this way).
pub fn steam_uri(what: &str, name: &str) -> Option<String> {
    let enc: String = name.trim().chars().take(80).map(|c| if c.is_ascii_alphanumeric() { c.to_string() } else { format!("%{:02X}", c as u32 & 0xff) }).collect();
    Some(match what {
        "library" => "steam://open/games".into(),
        "friends" => "steam://open/friends".into(),
        "downloads" | "updates" => "steam://open/downloads".into(),
        "store" if name.trim().is_empty() => "steam://store".into(),
        "store" => format!("steam://openurl/https://store.steampowered.com/search/?term={enc}"),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> Value {
        json!({"elements": [
            {"id": 1, "tag": "div", "label": "Reply"},
            {"id": 2, "tag": "div", "label": "Send", "type": "button"},
            {"id": 3, "tag": "input", "type": "password", "label": "Password", "sensitive": true},
            {"id": 4, "tag": "button", "type": "submit", "label": "", "form": true},
            {"id": 5, "tag": "button", "label": "Place your order"},
            {"id": 6, "tag": "input", "label": "Search mail"}
        ]})
    }

    #[test]
    fn elements_are_found_by_label_or_id() {
        let p = page();
        assert_eq!(element_for(&p, None, "search").and_then(|e| e["id"].as_u64()), Some(6));
        assert_eq!(element_for(&p, None, "reply").and_then(|e| e["id"].as_u64()), Some(1));
        assert_eq!(element_for(&p, Some(5), "").and_then(|e| e["id"].as_u64()), Some(5));
        assert!(element_for(&p, None, "unsubscribe").is_none());
    }

    #[test]
    fn sends_buys_and_secrets_are_gated() {
        let p = page();
        let el = |id| element_for(&p, Some(id), "");
        assert_eq!(gate("click", el(1), "", "", "checkout", "https://mail.google.com", "Gmail"), Ok(None), "reply only opens the box");
        assert_eq!(gate("click", el(2), "", "", "checkout", "https://mail.google.com", "Gmail"), Ok(Some("Send".into())));
        assert!(gate("type", el(3), "x", "", "all", "https://x.test", "Sign in").is_err());
        assert_eq!(gate("click", el(4), "", "", "checkout", "https://x.test", "Form"), Ok(Some(String::new())), "an unlabeled submit button");
        assert!(gate("click", el(5), "", "", "checkout", "https://shop.test/cart", "Cart").is_err(), "the final buy is the owner's");
        assert_eq!(gate("click", el(5), "", "", "all", "https://shop.test/x", "Shop"), Ok(Some("Place your order".into())), "all the way, with a yes");
        assert_eq!(gate("key", None, "", "enter", "checkout", "https://discord.com", "Discord"), Ok(Some("enter".into())));
        assert_eq!(gate("type", el(6), "hello", "", "checkout", "https://mail.google.com", "Gmail"), Ok(None));
        assert!(gate("type", el(6), "x", "", "open", "https://shop.test/checkout", "Checkout").is_err(), "open the site only");
    }

    #[test]
    fn only_steam_pages_on_the_list() {
        assert_eq!(steam_uri("friends", "").as_deref(), Some("steam://open/friends"));
        assert_eq!(steam_uri("updates", "").as_deref(), Some("steam://open/downloads"));
        assert_eq!(steam_uri("store", "Hades II").as_deref(), Some("steam://openurl/https://store.steampowered.com/search/?term=Hades%20II"));
        assert_eq!(steam_uri("run", "cmd"), None);
        assert_eq!(label_score("search", "Search mail"), 85);
    }
}
