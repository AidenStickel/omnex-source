//! Privacy Firewall (backlog 109): scans text that is about to leave the
//! computer for sensitive data. Deterministic pattern checks only — no AI.

use std::sync::OnceLock;

use regex::Regex;
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub kind: String,
    pub label: String,
    pub count: usize,
    /// Masked example, e.g. "j***@example.com".
    pub sample: String,
}

struct Rule {
    kind: &'static str,
    label: &'static str,
    re: Regex,
    check: fn(&str) -> bool,
}

fn always(_: &str) -> bool {
    true
}

fn luhn(s: &str) -> bool {
    let digits: Vec<u32> = s.chars().filter_map(|c| c.to_digit(10)).collect();
    if !(13..=19).contains(&digits.len()) {
        return false;
    }
    let sum: u32 = digits
        .iter()
        .rev()
        .enumerate()
        .map(|(i, &d)| if i % 2 == 1 { let x = d * 2; if x > 9 { x - 9 } else { x } } else { d })
        .sum();
    sum.is_multiple_of(10)
}

fn rules() -> &'static [Rule] {
    static RULES: OnceLock<Vec<Rule>> = OnceLock::new();
    RULES.get_or_init(|| {
        let r = |p: &str| Regex::new(p).expect("valid regex");
        vec![
            Rule { kind: "ssn", label: "US Social Security number", re: r(r"\b\d{3}-\d{2}-\d{4}\b"), check: always },
            Rule { kind: "card", label: "Payment card number", re: r(r"\b(?:\d[ -]?){12,18}\d\b"), check: luhn },
            Rule { kind: "email", label: "Email address", re: r(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), check: always },
            Rule { kind: "phone", label: "Phone number", re: r(r"(?:\+1[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b"), check: always },
            Rule {
                kind: "secret",
                label: "API key or token",
                re: r(r"\b(?:sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})"),
                check: always,
            },
            Rule { kind: "password", label: "Password", re: r(r"(?i)\b(?:password|passwd|pwd)\s*[:=]\s*\S+"), check: always },
            Rule { kind: "mrn", label: "Medical record number", re: r(r"(?i)\b(?:MRN|medical record(?: number)?)\s*[:#]?\s*[A-Z0-9-]{5,}"), check: always },
            Rule { kind: "dob", label: "Date of birth", re: r(r"(?i)\b(?:DOB|date of birth|born on)\s*[:\-]?\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}"), check: always },
        ]
    })
}

fn mask(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= 4 {
        return "*".repeat(chars.len());
    }
    let keep = 2.min(chars.len() / 4).max(1);
    let mut out: String = chars[..keep].iter().collect();
    out.push_str(&"*".repeat(chars.len().saturating_sub(keep * 2).min(12)));
    out.extend(&chars[chars.len() - keep..]);
    out
}

pub fn scan(text: &str) -> Vec<Finding> {
    let mut out = Vec::new();
    // Digits inside a card number can also look like a phone number or SSN.
    let card_spans: Vec<(usize, usize)> = rules()
        .iter()
        .filter(|r| r.kind == "card")
        .flat_map(|r| r.re.find_iter(text).filter(|m| luhn(m.as_str())).map(|m| (m.start(), m.end())).collect::<Vec<_>>())
        .collect();
    for rule in rules() {
        let hits: Vec<&str> = rule
            .re
            .find_iter(text)
            .filter(|m| (rule.check)(m.as_str()))
            .filter(|m| rule.kind == "card" || !card_spans.iter().any(|&(s, e)| m.start() >= s && m.end() <= e))
            .map(|m| m.as_str())
            .collect();
        if let Some(first) = hits.first() {
            out.push(Finding { kind: rule.kind.into(), label: rule.label.into(), count: hits.len(), sample: mask(first) });
        }
    }
    out
}

/// 5.12: where each finding sits in `text` (byte start, end, kind), sorted and never overlapping.
/// Lets a caller swap findings for numbered placeholders and put them back later (browser tasks).
pub fn spans(text: &str) -> Vec<(usize, usize, &'static str)> {
    let mut all: Vec<(usize, usize, &'static str)> = rules()
        .iter()
        .flat_map(|r| r.re.find_iter(text).filter(|m| (r.check)(m.as_str())).map(|m| (m.start(), m.end(), r.kind)).collect::<Vec<_>>())
        .collect();
    // Earliest first, the longest match winning a tie (a card number over the phone number inside it).
    all.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)));
    let mut out: Vec<(usize, usize, &'static str)> = Vec::new();
    for s in all {
        if out.last().is_none_or(|l| s.0 >= l.1) {
            out.push(s);
        }
    }
    out
}

/// Replaces every finding in `text` with a placeholder like [EMAIL].
pub fn redact(text: &str) -> String {
    let mut s = text.to_string();
    for rule in rules() {
        s = rule
            .re
            .replace_all(&s, |c: &regex::Captures| {
                let m = c.get(0).map(|m| m.as_str()).unwrap_or("");
                if (rule.check)(m) { format!("[{}]", rule.kind.to_uppercase()) } else { m.to_string() }
            })
            .into_owned();
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_sensitive_data() {
        let f = scan("Patient MRN: 00123456, DOB: 04/12/1980, email jane.doe@example.com, call 503-555-0182, SSN 123-45-6789, card 4111 1111 1111 1111, key sk-abcdefghijklmnopqrstu");
        let kinds: Vec<&str> = f.iter().map(|x| x.kind.as_str()).collect();
        for k in ["mrn", "dob", "email", "phone", "ssn", "card", "secret"] {
            assert!(kinds.contains(&k), "missing {k} in {kinds:?}");
        }
        assert!(!f.iter().any(|x| x.sample.contains("jane.doe")));
    }

    #[test]
    fn clean_text_and_luhn() {
        assert!(scan("Write a haiku about autumn leaves.").is_empty());
        assert!(scan("order 1234 5678 9012 3456").iter().all(|f| f.kind != "card")); // fails Luhn
    }

    #[test]
    fn redacts() {
        let r = redact("mail me at a.b@c.io or SSN 123-45-6789");
        assert!(r.contains("[EMAIL]") && r.contains("[SSN]") && !r.contains("123-45"));
    }
}
