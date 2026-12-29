//! N200: safer contracts. The React side reads these Rust structs as JSON through the TypeScript
//! interfaces in `src/lib/api.ts`. Each test serializes a real value and checks both ways: every field
//! Rust sends is declared in the interface, and every field the interface requires is sent. A renamed
//! or removed field then fails here instead of breaking a screen far away.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::storage::Db;

const API_TS: &str = include_str!("../../src/lib/api.ts");

/// Fields of `export interface <name> { … }` in api.ts: (name, optional). Nested object types are skipped.
fn ts_fields(src: &str, name: &str) -> Vec<(String, bool)> {
    let head = format!("export interface {name} {{");
    let start = src.find(&head).unwrap_or_else(|| panic!("api.ts has no `{head}`")) + head.len();
    let mut depth = 1;
    let mut end = start;
    for (i, ch) in src[start..].char_indices() {
        match ch {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    end = start + i;
                    break;
                }
            }
            _ => {}
        }
    }
    // Drop comments, then read `name?:` / `name:` at the top level (one-line and multi-line interfaces).
    let mut body = String::new();
    let mut rest = &src[start..end];
    while let Some(i) = rest.find("/*") {
        body.push_str(&rest[..i]);
        rest = rest[i..].find("*/").map_or("", |j| &rest[i + j + 2..]);
    }
    body.push_str(rest);
    let body: String = body.lines().map(|l| l.split("//").next().unwrap_or("")).collect::<Vec<_>>().join("\n");
    // At the top level a field is `name:` or `name?:`; everything after the colon up to `;` or a line end is its type.
    let mut out = Vec::new();
    let mut depth = 0i32;
    let mut in_type = false;
    let mut token = String::new();
    let mut prev = ' ';
    for ch in body.chars() {
        match ch {
            '{' | '(' | '<' | '[' => depth += 1,
            '>' if prev == '=' => {}
            '}' | ')' | '>' | ']' => depth -= 1,
            ':' if depth == 0 && !in_type => {
                let t = token.trim();
                let (field, optional) = t.strip_suffix('?').map_or((t, false), |f| (f, true));
                if !field.is_empty() && field.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                    out.push((field.to_string(), optional));
                }
                in_type = true;
            }
            ';' | '\n' if depth == 0 => {
                in_type = false;
                token.clear();
            }
            _ if depth == 0 && !in_type => token.push(ch),
            _ => {}
        }
        prev = ch;
    }
    out
}

/// Keys of a value serialized the way Tauri sends it to the window.
fn json_keys(v: &impl Serialize) -> BTreeSet<String> {
    match serde_json::to_value(v).unwrap() {
        serde_json::Value::Object(m) => m.keys().cloned().collect(),
        other => panic!("expected a JSON object, got {other}"),
    }
}

/// What differs between the Rust value and the TypeScript interface, in plain words (empty = they match).
fn drift(src: &str, name: &str, v: &impl Serialize) -> Vec<String> {
    let ts = ts_fields(src, name);
    let sent = json_keys(v);
    let declared: BTreeSet<&str> = ts.iter().map(|(f, _)| f.as_str()).collect();
    let mut out: Vec<String> = sent.iter().filter(|k| !declared.contains(k.as_str())).map(|k| format!("{name}.{k} is sent by Rust but missing in api.ts")).collect();
    out.extend(ts.iter().filter(|(f, opt)| !opt && !sent.contains(f)).map(|(f, _)| format!("{name}.{f} is required in api.ts but Rust never sends it")));
    out
}

fn assert_matches(name: &str, v: &impl Serialize) {
    let d = drift(API_TS, name, v);
    assert!(d.is_empty(), "{}", d.join("\n"));
}

#[test]
fn reads_interfaces_with_comments_optionals_and_nested_types() {
    let src = "export interface A {\n  id: string;\n  /** a note: with a colon */\n  tags?: string[];\n  ctx: { est: number; window: number } | null;\n}\nexport interface B { x: number; y?: Record<string, number> }";
    assert_eq!(ts_fields(src, "A"), vec![("id".into(), false), ("tags".into(), true), ("ctx".into(), false)]);
    assert_eq!(ts_fields(src, "B"), vec![("x".into(), false), ("y".into(), true)]);
}

#[test]
fn drift_reports_both_directions() {
    #[derive(Serialize)]
    struct S {
        id: u8,
        extra: u8,
    }
    let src = "export interface S { id: number; needed: string; maybe?: string }";
    let d = drift(src, "S", &S { id: 1, extra: 2 });
    assert_eq!(d, vec!["S.extra is sent by Rust but missing in api.ts".to_string(), "S.needed is required in api.ts but Rust never sends it".to_string()]);
}

#[test]
fn chat_rows_match_api_ts() {
    let db = Db::open_in_memory().unwrap();
    let c = db.conversation_create("mock", "mock-claude-style").unwrap();
    assert_matches("Conversation", &c);
    let ex = db.begin_exchange(&c.id, Some("q"), &[], "mock", "mock-claude-style").unwrap();
    db.finish_message(&ex.assistant.id, "answer", "complete", None).unwrap();
    for m in db.messages(&c.id).unwrap() {
        assert_matches("Message", &m);
    }
    db.record_usage(&ex.assistant.id, &c.id, "anthropic", "claude-opus-5-5", "cloud", Some(10), Some(5), Some(0.01), None).unwrap();
    for u in db.usage_by_model(0).unwrap() {
        assert_matches("UsageRow", &u);
    }
    let first = ex.before.last().unwrap().id.clone();
    db.message_edit(&c.id, &first, "q, edited", Some(1)).unwrap();
    let versions = db.message_versions(&c.id).unwrap();
    assert!(!versions.is_empty(), "the edit kept the old answer as a version");
    assert_matches("MessageVersion", &versions[0]);
}

#[test]
fn diagnostics_match_api_ts() {
    let db = Db::open_in_memory().unwrap();
    assert_matches("DbInfo", &db.info().unwrap());
    db.audit("test", "contract check").unwrap();
    assert_matches("AuditEvent", &db.audit_recent(1).unwrap()[0]);
}

#[test]
fn stream_and_preflight_parts_match_api_ts() {
    assert_matches("ContextSummary", &crate::gateway::ContextSummary::default());
    assert_matches("UsageInfo", &crate::gateway::UsageInfo { input_tokens: Some(1), output_tokens: Some(2), cost_usd: None, estimated: false });
    let budget = || crate::pricing::BudgetStatus { limit_usd: Some(5.0), spent_usd: 0.5, unpriced_requests: 0, month_start: 0 };
    let finding = crate::firewall::Finding { kind: "email".into(), label: "E-mail address".into(), count: 1, sample: "j***@example.com".into() };
    assert_matches("BudgetStatus", &budget());
    assert_matches("Finding", &finding);
    let pf = crate::gateway::Preflight {
        provider_label: "Mock".into(),
        kind: crate::providers::Kind::Mock,
        model: "mock-claude-style".into(),
        est_input_tokens: 10,
        est_cost_usd: None,
        price_known: false,
        budget: budget(),
        findings: vec![finding],
        blocked: None,
        needs_consent: false,
        context: crate::gateway::ContextSummary::default(),
        warnings: vec![],
    };
    assert_matches("Preflight", &pf);
    let status = crate::gateway::ProviderStatus {
        id: "mock".into(),
        label: "Mock".into(),
        kind: crate::providers::Kind::Mock,
        endpoint: String::new(),
        default_endpoint: String::new(),
        needs_key: false,
        has_key: false,
        available: true,
        detail: String::new(),
        blocked_by_offline: false,
    };
    assert_matches("ProviderStatus", &status);
}
