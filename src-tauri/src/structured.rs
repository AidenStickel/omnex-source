//! Structured Output Mode (4.9, F56): pull JSON out of a model reply and
//! check it against a user-pasted JSON Schema. The validator is a small,
//! deterministic subset of JSON Schema: type (single or list), enum, const,
//! properties, required, additionalProperties (bool or schema), items,
//! minItems/maxItems, minLength/maxLength, minimum/maximum, anyOf.
//! Unknown keywords are ignored.

use serde_json::Value;

/// Finds the JSON value in a reply: the whole text, a ```json fence, or the
/// outermost {...} / [...] span.
pub fn extract_json(text: &str) -> Option<Value> {
    let t = text.trim();
    if let Ok(v) = serde_json::from_str::<Value>(t) {
        return Some(v);
    }
    if let Some(start) = t.find("```") {
        let after = &t[start + 3..];
        let body_start = after.find('\n').map(|i| i + 1).unwrap_or(0);
        let body = &after[body_start..];
        if let Some(end) = body.find("```")
            && let Ok(v) = serde_json::from_str::<Value>(body[..end].trim())
        {
            return Some(v);
        }
    }
    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(a), Some(b)) = (t.find(open), t.rfind(close))
            && b > a
            && let Ok(v) = serde_json::from_str::<Value>(&t[a..=b])
        {
            return Some(v);
        }
    }
    None
}

fn type_name(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(n) if n.is_i64() || n.is_u64() => "integer",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn type_matches(want: &str, v: &Value) -> bool {
    let have = type_name(v);
    want == have || (want == "number" && have == "integer") || (want == "integer" && v.as_f64().is_some_and(|f| f.fract() == 0.0))
}

/// Validates `v` against `schema`. Returns human-readable errors with JSON
/// pointer paths ("" = the root).
pub fn validate(schema: &Value, v: &Value) -> Vec<String> {
    let mut errs = Vec::new();
    check(schema, v, "", &mut errs);
    errs
}

fn check(schema: &Value, v: &Value, path: &str, errs: &mut Vec<String>) {
    let Some(s) = schema.as_object() else {
        return; // `true` / non-object schemas accept anything
    };
    let at = if path.is_empty() { "root".to_string() } else { path.to_string() };
    if let Some(t) = s.get("type") {
        let wants: Vec<&str> = match t {
            Value::String(x) => vec![x.as_str()],
            Value::Array(xs) => xs.iter().filter_map(Value::as_str).collect(),
            _ => vec![],
        };
        if !wants.is_empty() && !wants.iter().any(|w| type_matches(w, v)) {
            errs.push(format!("{at}: expected {}, got {}", wants.join(" or "), type_name(v)));
            return;
        }
    }
    if let Some(Value::Array(options)) = s.get("enum")
        && !options.contains(v)
    {
        errs.push(format!("{at}: value is not one of the allowed values"));
    }
    if let Some(c) = s.get("const")
        && c != v
    {
        errs.push(format!("{at}: value must equal {c}"));
    }
    if let Some(Value::Array(any)) = s.get("anyOf")
        && !any.iter().any(|sub| validate(sub, v).is_empty())
    {
        errs.push(format!("{at}: matches none of the anyOf options"));
    }
    match v {
        Value::Object(obj) => {
            if let Some(Value::Array(req)) = s.get("required") {
                for k in req.iter().filter_map(Value::as_str) {
                    if !obj.contains_key(k) {
                        errs.push(format!("{at}: missing required property \"{k}\""));
                    }
                }
            }
            let props = s.get("properties").and_then(Value::as_object);
            for (k, child) in obj {
                let p = format!("{path}/{k}");
                match props.and_then(|ps| ps.get(k)) {
                    Some(sub) => check(sub, child, &p, errs),
                    None => match s.get("additionalProperties") {
                        Some(Value::Bool(false)) => errs.push(format!("{at}: property \"{k}\" is not allowed")),
                        Some(sub @ Value::Object(_)) => check(sub, child, &p, errs),
                        _ => {}
                    },
                }
            }
        }
        Value::Array(items) => {
            if let Some(n) = s.get("minItems").and_then(Value::as_u64)
                && (items.len() as u64) < n
            {
                errs.push(format!("{at}: needs at least {n} items"));
            }
            if let Some(n) = s.get("maxItems").and_then(Value::as_u64)
                && (items.len() as u64) > n
            {
                errs.push(format!("{at}: allows at most {n} items"));
            }
            if let Some(sub) = s.get("items") {
                for (i, item) in items.iter().enumerate() {
                    check(sub, item, &format!("{path}/{i}"), errs);
                }
            }
        }
        Value::String(text) => {
            let len = text.chars().count() as u64;
            if let Some(n) = s.get("minLength").and_then(Value::as_u64)
                && len < n
            {
                errs.push(format!("{at}: shorter than {n} characters"));
            }
            if let Some(n) = s.get("maxLength").and_then(Value::as_u64)
                && len > n
            {
                errs.push(format!("{at}: longer than {n} characters"));
            }
        }
        Value::Number(n) => {
            let x = n.as_f64().unwrap_or(0.0);
            if let Some(m) = s.get("minimum").and_then(Value::as_f64)
                && x < m
            {
                errs.push(format!("{at}: below the minimum {m}"));
            }
            if let Some(m) = s.get("maximum").and_then(Value::as_f64)
                && x > m
            {
                errs.push(format!("{at}: above the maximum {m}"));
            }
        }
        _ => {}
    }
}

/// System prompt for a structured request.
pub fn system_prompt(schema: &Value) -> String {
    format!(
        "Respond ONLY with a single JSON value that matches this JSON Schema. No prose, no explanations, no code fences.\n\nJSON Schema:\n{}",
        serde_json::to_string_pretty(schema).unwrap_or_default()
    )
}

/// Follow-up prompt after a failed validation (one retry).
pub fn retry_prompt(original: &str, previous: &str, errors: &[String]) -> String {
    format!(
        "{original}\n\nYour previous reply did not pass validation:\n- {}\n\nPrevious reply:\n{}\n\nReturn corrected JSON only.",
        errors.join("\n- "),
        previous.chars().take(8_000).collect::<String>()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn schema() -> Value {
        json!({
            "type": "object",
            "required": ["name", "tags"],
            "additionalProperties": false,
            "properties": {
                "name": {"type": "string", "minLength": 1},
                "age": {"type": "integer", "minimum": 0},
                "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 2},
                "kind": {"enum": ["a", "b"]}
            }
        })
    }

    #[test]
    fn valid_document_passes() {
        assert!(validate(&schema(), &json!({"name": "x", "age": 3, "tags": ["t"], "kind": "a"})).is_empty());
    }

    #[test]
    fn reports_each_problem() {
        let errs = validate(&schema(), &json!({"name": "", "age": -1.5, "tags": ["a", 2, "c"], "kind": "z", "extra": 1}));
        let all = errs.join(" | ");
        assert!(!all.contains("missing"), "{all}");
        assert!(all.contains("/name: shorter than 1"), "{all}");
        assert!(all.contains("/age: expected integer"), "{all}");
        assert!(all.contains("/tags: allows at most 2"), "{all}");
        assert!(all.contains("/tags/1: expected string"), "{all}");
        assert!(all.contains("/kind: value is not one of"), "{all}");
        assert!(all.contains("\"extra\" is not allowed"), "{all}");
        let missing = validate(&schema(), &json!({}));
        assert_eq!(missing.len(), 2);
        assert!(validate(&schema(), &json!([1])).first().unwrap().contains("expected object"));
    }

    #[test]
    fn extracts_json_from_replies() {
        assert_eq!(extract_json(" {\"a\":1} "), Some(json!({"a": 1})));
        assert_eq!(extract_json("Here you go:\n```json\n{\"a\": [1,2]}\n```\nDone."), Some(json!({"a": [1, 2]})));
        assert_eq!(extract_json("Sure! {\"ok\": true} hope that helps"), Some(json!({"ok": true})));
        assert_eq!(extract_json("[1, 2]"), Some(json!([1, 2])));
        assert_eq!(extract_json("no json here"), None);
    }

    #[test]
    fn number_and_integer_types() {
        assert!(validate(&json!({"type": "number"}), &json!(3)).is_empty());
        assert!(validate(&json!({"type": "integer"}), &json!(3.0)).is_empty());
        assert!(!validate(&json!({"type": "integer"}), &json!(3.5)).is_empty());
        assert!(validate(&json!({"type": ["string", "null"]}), &json!(null)).is_empty());
    }
}
