//! 5.11: rules that hold whatever the AI says. Blocked site kinds, risky steps, parsing the AI's step.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One step the AI asked for.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct AiStep {
    pub thought: String,
    pub action: String,
    pub id: Option<u32>,
    pub text: String,
    pub risky: bool,
    /// For "buy": what is bought, the total and the card's last four digits as shown on the page.
    pub item: String,
    pub total: String,
    pub card: String,
}

pub const ACTIONS: &[&str] = &["click", "type", "select", "enter", "scroll", "key", "hover", "check", "go", "back", "newtab", "look", "ask", "buy", "signin", "done"];

/// Pulls the first JSON object out of the AI's reply (models sometimes wrap it in prose or a code fence).
pub fn parse_step(reply: &str) -> Result<AiStep, String> {
    let start = reply.find('{').ok_or("The AI didn't answer with a step.")?;
    let mut depth = 0i32;
    let mut in_str = false;
    let mut esc = false;
    let mut end = None;
    for (i, ch) in reply[start..].char_indices() {
        if in_str {
            match ch {
                _ if esc => esc = false,
                '\\' => esc = true,
                '"' => in_str = false,
                _ => {}
            }
            continue;
        }
        match ch {
            '"' => in_str = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    end = Some(start + i + 1);
                    break;
                }
            }
            _ => {}
        }
    }
    let end = end.ok_or("The AI's step was cut off.")?;
    let mut v: Value = serde_json::from_str(&reply[start..end]).map_err(|e| format!("The AI's step wasn't valid JSON ({e})."))?;
    // Numbers sometimes arrive as strings, and empty fields as null.
    if let Some(o) = v.as_object_mut() {
        if let Some(n) = o.get("id").and_then(|x| x.as_str()).map(|x| x.trim().parse::<u32>().ok()) {
            o.insert("id".into(), n.map(Value::from).unwrap_or(Value::Null));
        }
        if let Some(r) = o.get("risky").and_then(|x| x.as_str()).map(|x| x == "true") {
            o.insert("risky".into(), Value::Bool(r));
        }
        for k in ["thought", "text", "item", "total", "card"] {
            if o.get(k).is_some_and(|x| !x.is_string()) {
                let t = o.get(k).filter(|x| !x.is_null()).map(|x| x.to_string()).unwrap_or_default();
                o.insert(k.into(), Value::String(t));
            }
        }
    }
    let mut s: AiStep = serde_json::from_value(v).map_err(|e| format!("The AI's step had the wrong shape ({e})."))?;
    s.action = s.action.trim().to_lowercase();
    if !ACTIONS.contains(&s.action.as_str()) {
        return Err(format!("The AI asked for an unknown action \"{}\".", s.action));
    }
    if ["click", "type", "select", "enter", "hover", "check"].contains(&s.action.as_str()) && s.id.is_none() {
        return Err(format!("The AI asked to {} without saying which element.", s.action));
    }
    Ok(s)
}

const RISKY_WORDS: &[&str] = &[
    "buy", "purchase", "pay", "checkout", "check out", "place order", "order now", "send", "post", "publish", "submit", "delete", "remove", "sign in", "log in", "login", "sign out", "log out",
    "subscribe", "book", "reserve", "confirm", "accept", "agree", "transfer", "donate", "unsubscribe", "save changes", "share", "tweet", "reply all",
];

/// True when a step needs the owner's OK: the AI said so, the target's label sounds risky, or it submits a form.
pub fn is_risky(step: &AiStep, label: &str) -> bool {
    if step.risky || ["buy", "signin", "enter"].contains(&step.action.as_str()) {
        return true;
    }
    if step.action == "click" || step.action == "check" {
        let l = format!(" {} ", label.to_lowercase().replace(|c: char| !c.is_alphanumeric(), " "));
        return RISKY_WORDS.iter().any(|w| l.contains(&format!(" {w} ")));
    }
    false
}

/// Site kinds that stay blocked until the owner allows a site one by one.
pub const KINDS: &[(&str, &str)] = &[("money", "Banks, payments and crypto"), ("health", "Health portals"), ("government", "Government and ID"), ("adult", "Adult and pirated")];

const MONEY_HOSTS: &[&str] = &[
    "paypal.com", "venmo.com", "chase.com", "bankofamerica.com", "wellsfargo.com", "citi.com", "capitalone.com", "usbank.com", "pnc.com", "schwab.com", "fidelity.com", "vanguard.com",
    "robinhood.com", "etrade.com", "coinbase.com", "binance.com", "kraken.com", "crypto.com", "americanexpress.com", "discover.com", "ally.com", "sofi.com", "chime.com", "wise.com",
    "revolut.com", "stripe.com", "zellepay.com", "cash.app", "metamask.io", "gemini.com", "td.com", "hsbc.com", "barclays.co.uk", "monzo.com",
];
const HEALTH_HOSTS: &[&str] = &["mychart.com", "epic.com", "followmyhealth.com", "patient.portal", "athenahealth.com", "kp.org", "myuhc.com", "anthem.com", "cigna.com", "aetna.com", "healthcare.gov", "zocdoc.com", "labcorp.com", "questdiagnostics.com"];
const GOV_HOSTS: &[&str] = &["irs.gov", "ssa.gov", "login.gov", "id.me", "dmv.org", "usps.com", "travel.state.gov", "uscis.gov", "gov.uk", "canada.ca"];
const ADULT_WORDS: &[&str] = &["porn", "xxx", "xvideos", "xhamster", "onlyfans", "torrent", "thepiratebay", "1337x", "rarbg", "nyaa"];
const MONEY_WORDS: &[&str] = &["bank", "creditunion", "credit-union", "fcu.", "brokerage", "crypto", "wallet"];
const HEALTH_WORDS: &[&str] = &["mychart", "patientportal", "patient-portal", "healthportal", "medicalrecord"];

/// The host of an address, lowercased and without "www.".
pub fn host_of(url: &str) -> String {
    let rest = url.split("://").nth(1).unwrap_or(url);
    let h = rest.split(['/', '?', '#']).next().unwrap_or("").rsplit('@').next().unwrap_or("");
    let h = h.split(':').next().unwrap_or("").to_lowercase();
    h.strip_prefix("www.").unwrap_or(&h).to_string()
}

fn matches(host: &str, list: &[&str]) -> bool {
    list.iter().any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

/// Which blocked kind a site belongs to, if any.
pub fn blocked_kind(url: &str) -> Option<&'static str> {
    let host = host_of(url);
    if host.is_empty() || host == "localhost" || host.starts_with("127.") {
        return None;
    }
    if matches(&host, MONEY_HOSTS) || MONEY_WORDS.iter().any(|w| host.contains(w)) {
        return Some("money");
    }
    if matches(&host, HEALTH_HOSTS) || HEALTH_WORDS.iter().any(|w| host.contains(w)) {
        return Some("health");
    }
    if matches(&host, GOV_HOSTS) || host.ends_with(".gov") || host.contains(".gov.") || host.ends_with(".mil") {
        return Some("government");
    }
    if ADULT_WORDS.iter().any(|w| host.contains(w)) {
        return Some("adult");
    }
    None
}

/// The site's block status for this owner: Some(kind label) when blocked and not allowed.
pub fn check_site(url: &str, allowed: &[String], extra_blocked: &[String]) -> Option<String> {
    let host = host_of(url);
    if allowed.iter().any(|a| host == *a || host.ends_with(&format!(".{a}"))) {
        return None;
    }
    if extra_blocked.iter().any(|b| host == *b || host.ends_with(&format!(".{b}"))) {
        return Some("Blocked by you".into());
    }
    blocked_kind(url).map(|k| KINDS.iter().find(|(id, _)| *id == k).map(|(_, l)| l.to_string()).unwrap_or_default())
}

/// The providers allowed to drive the browser (owner's answer: Claude and ChatGPT only).
pub const PROVIDERS: &[&str] = &["claude-cli", "codex-cli", "anthropic", "openai"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_parse_from_messy_replies() {
        let s = parse_step("Sure! ```json\n{\"thought\":\"open it\",\"action\":\"Click\",\"id\":\"4\",\"text\":\"a {b} \\\"c\\\"\"}\n```").unwrap();
        assert_eq!(s.action, "click");
        assert_eq!(s.id, Some(4));
        assert_eq!(s.text, "a {b} \"c\"");
        assert!(parse_step("no json here").is_err());
        assert!(parse_step("{\"action\":\"rm -rf\"}").is_err());
        assert!(parse_step("{\"action\":\"click\"}").is_err());
        assert!(parse_step("{\"action\":\"done\",\"text\":\"ok\"}").is_ok());
    }

    #[test]
    fn risky_steps_need_an_ok() {
        let click = |risky| AiStep { action: "click".into(), id: Some(1), risky, ..Default::default() };
        assert!(is_risky(&click(false), "Place order"));
        assert!(is_risky(&click(false), "Send"));
        assert!(!is_risky(&click(false), "Next page"));
        assert!(!is_risky(&click(false), "Sender details"));
        assert!(is_risky(&click(true), "Next page"));
        assert!(is_risky(&AiStep { action: "buy".into(), ..Default::default() }, ""));
        assert!(is_risky(&AiStep { action: "enter".into(), id: Some(2), ..Default::default() }, "Search"));
        assert!(!is_risky(&AiStep { action: "scroll".into(), ..Default::default() }, ""));
    }

    #[test]
    fn sensitive_sites_stay_blocked_until_allowed() {
        assert_eq!(host_of("https://www.Chase.com/login?x=1"), "chase.com");
        assert_eq!(host_of("http://user@sub.example.org:8080/a"), "sub.example.org");
        assert_eq!(blocked_kind("https://secure.chase.com/"), Some("money"));
        assert_eq!(blocked_kind("https://mycreditunion.org"), Some("money"));
        assert_eq!(blocked_kind("https://mychart.example-health.org"), Some("health"));
        assert_eq!(blocked_kind("https://www.irs.gov/"), Some("government"));
        assert_eq!(blocked_kind("https://www.gov.uk/"), Some("government"));
        assert_eq!(blocked_kind("https://thepiratebay.org"), Some("adult"));
        assert_eq!(blocked_kind("https://news.ycombinator.com"), None);
        assert_eq!(blocked_kind("http://localhost:1420"), None);
        assert!(check_site("https://chase.com", &[], &[]).is_some());
        assert!(check_site("https://secure.chase.com", &["chase.com".into()], &[]).is_none());
        assert_eq!(check_site("https://example.com", &[], &["example.com".into()]).as_deref(), Some("Blocked by you"));
    }
}
