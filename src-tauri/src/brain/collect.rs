//! Reads the brain's items from where Omnex already keeps them. Nothing is copied: the brain is a view.
//!
//! - Memory and facts: the Memory module (`memories`), never ones set to "off".
//! - Voice commands and fixes: learned, custom and self-made commands (`voice_learned`), custom commands
//!   (`device.voice.macros`) and any fixes Voice control keeps (`device.voice.fixes`, `.corrections`,
//!   `.memory`, or tables named `voice_fixes`, `voice_corrections`, `voice_memory`).
//! - How it behaves: About you, the response style, personas and router rules.
//! - Skills learned: skills and pages Improve proved, the engine settings it found, models the router
//!   proved for a job, and skills brought in from a brain file.

use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;

use super::pack::{everbetter, Item, Part};
use crate::error::AppResult;
use crate::storage::Db;

/// Settings that hold the owner's voice fixes (Voice control 3 writes one of these).
pub const FIX_SETTINGS: &[&str] = &["device.voice.fixes", "device.voice.corrections", "device.voice.memory"];
/// Tables that may hold them instead.
pub const FIX_TABLES: &[&str] = &["voice_fixes", "voice_corrections", "voice_memory"];

pub fn table_exists(c: &Connection, name: &str) -> bool {
    c.query_row("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1", [name], |_| Ok(())).optional().ok().flatten().is_some()
}

fn item(part: Part, kind: &str, key: String, text: String, weight: f64, updated_at: i64) -> Item {
    Item { part, kind: kind.into(), key, text, weight, updated_at, local_only: false, project_id: None }
}

fn cut(s: &str, n: usize) -> String {
    let t = s.trim().replace('\n', " ");
    if t.chars().count() <= n {
        return t;
    }
    let mut out: String = t.chars().take(n).collect();
    out.push('…');
    out
}

fn str_of<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|k| v.get(*k).and_then(Value::as_str)).map(str::trim).filter(|s| !s.is_empty())
}

/// One voice fix in plain words, from whichever field names it uses.
pub fn fix_text(v: &Value) -> Option<String> {
    let heard = str_of(v, &["heard", "from", "wrong", "said", "phrase"]);
    let meant = str_of(v, &["meant", "to", "right", "fixed", "correct", "command"]);
    match (heard, meant) {
        (Some(h), Some(m)) => Some(format!("When the owner says \"{}\", they mean \"{}\".", cut(h, 120), cut(m, 160))),
        _ => str_of(v, &["text", "note", "fact"]).map(|t| cut(t, 240)),
    }
}

fn memories(c: &Connection, out: &mut Vec<Item>) -> AppResult<()> {
    let mut st = c.prepare(
        "SELECT m.id, m.project_id, m.kind, m.content, m.access, m.updated_at, COALESCE(p.name, ''), COALESCE(p.offline_only, 0)
         FROM memories m LEFT JOIN projects p ON p.id = m.project_id WHERE m.access != 'off'",
    )?;
    let rows = st.query_map([], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, i64>(5)?, r.get::<_, String>(6)?, r.get::<_, i64>(7)? != 0))
    })?;
    for row in rows {
        let (id, project, kind, content, access, at, pname, offline) = row?;
        if everbetter(&content) || everbetter(&pname) {
            continue;
        }
        let weight = match kind.as_str() {
            "decision" | "requirement" => 4.0,
            "fact" => 3.5,
            "note" => 2.5,
            _ => 2.0,
        } + if project.is_none() { 0.5 } else { 0.0 };
        let mut i = item(Part::Memory, "memory", format!("memory:{id}"), cut(&content, 400), weight, at);
        i.local_only = access == "local" || offline;
        i.project_id = project;
        out.push(i);
    }
    Ok(())
}

fn learned(c: &Connection, out: &mut Vec<Item>) -> AppResult<()> {
    if !table_exists(c, "voice_learned") {
        return Ok(());
    }
    let mut st = c.prepare("SELECT phrase, kind, steps, targets, extra FROM voice_learned WHERE enabled = 1")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)))?;
    for row in rows {
        let (phrase, kind, steps, targets, extra) = row?;
        if [&phrase, &steps, &targets, &extra].iter().any(|s| everbetter(s)) {
            continue;
        }
        let steps: Vec<Value> = serde_json::from_str(&steps).unwrap_or_default();
        let extra: Value = serde_json::from_str(&extra).unwrap_or(Value::Null);
        // Action names only: app paths and arguments stay on this computer.
        let actions: Vec<&str> = steps.iter().filter_map(|s| s.get("action").and_then(Value::as_str)).collect();
        let uses = extra.get("uses").and_then(Value::as_f64).unwrap_or(0.0);
        let custom = matches!(extra.get("origin").and_then(Value::as_str), Some("mine" | "auto"));
        let at = ["lastRun", "lastUsed", "updatedAt", "at"].iter().find_map(|k| extra.get(*k).and_then(Value::as_i64)).unwrap_or(0);
        let what = if actions.is_empty() { kind.clone() } else { actions.join(", ") };
        let text = format!("Voice command \"{}\" runs: {}.", cut(&phrase, 120), cut(&what, 160));
        out.push(item(Part::Voice, "voice-command", format!("voice:{phrase}"), text, 2.5 + uses.min(20.0) / 10.0 + if custom { 0.5 } else { 0.0 }, at));
    }
    Ok(())
}

fn rows_as_json(c: &Connection, table: &str) -> AppResult<Vec<Value>> {
    let mut st = c.prepare(&format!("SELECT * FROM \"{table}\" LIMIT 2000"))?;
    let names: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
    let rows = st.query_map([], |r| {
        let mut o = serde_json::Map::new();
        for (n, name) in names.iter().enumerate() {
            let v = match r.get_ref(n)? {
                rusqlite::types::ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into()),
                rusqlite::types::ValueRef::Integer(i) => Value::from(i),
                rusqlite::types::ValueRef::Real(f) => Value::from(f),
                _ => Value::Null,
            };
            o.insert(name.clone(), v);
        }
        Ok(Value::Object(o))
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Every voice fix the owner made, wherever Voice control keeps them.
pub fn fixes(c: &Connection) -> AppResult<Vec<Value>> {
    let mut all = Vec::new();
    for key in FIX_SETTINGS {
        if let Some(Value::Array(list)) = setting(c, key).and_then(|s| serde_json::from_str(&s).ok()) {
            all.extend(list);
        }
    }
    for t in FIX_TABLES {
        if table_exists(c, t) {
            all.extend(rows_as_json(c, t)?);
        }
    }
    // Fixes brought in from a brain file.
    if let Some(Value::Array(list)) = super::state_get(c, "imported.fixes").and_then(|s| serde_json::from_str(&s).ok()) {
        all.extend(list);
    }
    Ok(all)
}

/// A setting read on the connection already held (the Db lock is not taken twice).
pub fn setting(c: &Connection, key: &str) -> Option<String> {
    c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional().ok().flatten()
}

fn voice_settings(c: &Connection, out: &mut Vec<Item>) -> AppResult<()> {
    if let Some(Value::Array(list)) = setting(c, "device.voice.macros").and_then(|s| serde_json::from_str(&s).ok()) {
        for m in list {
            let raw = m.to_string();
            let Some(phrase) = str_of(&m, &["phrase", "trigger", "say", "name"]) else { continue };
            if everbetter(&raw) {
                continue;
            }
            let what = str_of(&m, &["action", "does", "description"]).map(str::to_string).unwrap_or_else(|| "a custom command".into());
            out.push(item(Part::Voice, "voice-command", format!("macro:{phrase}"), format!("Voice command \"{}\" runs: {}.", cut(phrase, 120), cut(&what, 160)), 3.0, 0));
        }
    }
    for (n, f) in fixes(c)?.iter().enumerate() {
        if everbetter(&f.to_string()) {
            continue;
        }
        if let Some(text) = fix_text(f) {
            let at = ["at", "updatedAt", "updated_at", "created_at"].iter().find_map(|k| f.get(*k).and_then(Value::as_i64)).unwrap_or(0);
            let id = str_of(f, &["id", "heard", "from", "wrong"]).map(str::to_string).unwrap_or_else(|| n.to_string());
            out.push(item(Part::Voice, "voice-fix", format!("fix:{id}"), text, 4.0, at));
        }
    }
    Ok(())
}

fn behavior(c: &Connection, out: &mut Vec<Item>) -> AppResult<()> {
    if setting(c, "profile.aboutOn").as_deref() != Some("0")
        && let Some(about) = setting(c, "profile.aboutYou").filter(|s| !s.trim().is_empty() && !everbetter(s))
    {
        out.push(item(Part::Behavior, "about", "about".into(), format!("About the owner: {}", cut(&about, 1200)), 5.0, 0));
    }
    let mut st = c.prepare("SELECT id, name, prompt, updated_at FROM personas")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?)))?;
    for row in rows {
        let (id, name, prompt, at) = row?;
        if !everbetter(&name) && !everbetter(&prompt) {
            out.push(item(Part::Behavior, "persona", format!("persona:{id}"), format!("Persona \"{}\": {}", cut(&name, 60), cut(&prompt, 300)), 1.5, at));
        }
    }
    let rules: Vec<Value> = setting(c, "router.rules").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    for r in rules.iter().filter(|r| r.get("enabled").and_then(Value::as_bool) != Some(false)) {
        let (Some(name), Some(target)) = (str_of(r, &["name"]), str_of(r, &["target"])) else { continue };
        let kw: Vec<&str> = r.get("keywords").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        out.push(item(Part::Behavior, "router-rule", format!("rule:{name}"), format!("Router rule \"{}\": requests with {} go to {}.", cut(name, 60), cut(&kw.join(", "), 120), target), 1.5, 0));
    }
    Ok(())
}

fn skills(target: f64, c: &Connection, out: &mut Vec<Item>) -> AppResult<()> {
    let live: Vec<crate::improve::knowledge::Kit> = if table_exists(c, "improve_state") {
        c.query_row("SELECT v FROM improve_state WHERE k = 'knowledge.live'", [], |r| r.get::<_, String>(0)).optional()?.and_then(|raw| crate::improve::knowledge::parse(&raw).ok()).unwrap_or_default()
    } else {
        vec![]
    };
    for k in live {
        if everbetter(&k.name) || everbetter(&k.text) || k.urls.iter().any(|u| everbetter(u)) {
            continue;
        }
        if k.kind == "skill" {
            out.push(item(Part::Skills, "skill", format!("skill:{}", k.name), format!("Skill \"{}\" (proven by Improve): {}", cut(&k.name, 60), cut(&k.text, 400)), 3.0, k.failed_at));
        } else {
            let mut i = item(Part::Skills, "pages", format!("pages:{}", k.name), format!("Learned pages about {}: {}", cut(&k.name, 80), k.urls.iter().take(3).cloned().collect::<Vec<_>>().join(", ")), 2.5, k.failed_at);
            i.local_only = true; // learned pages are never read by cloud AIs (learn.rs)
            out.push(i);
        }
    }
    if table_exists(c, "improve_state")
        && let Some(s) = c.query_row("SELECT v FROM improve_state WHERE k = 'settings.live'", [], |r| r.get::<_, String>(0)).optional()?.filter(|s| s.len() > 2)
    {
        out.push(item(Part::Skills, "settings", "settings:improve".into(), format!("Best home engine settings Improve found: {}", cut(&s, 200)), 2.0, 0));
    }
    {
        let ev = route_evidence(c);
        for s in crate::route_learn::stats(&ev).values().filter(|s| s.trusted() && s.lower >= target) {
            out.push(item(Part::Skills, "proven", format!("proven:{}:{}", s.key, s.job), format!("{} is proven at {} jobs (passes at least {:.0}%).", s.key, s.job, s.lower * 100.0), 2.0, 0));
        }
    }
    let imported: Vec<Value> = super::state_get(c, "imported.skills").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    for (n, v) in imported.iter().enumerate() {
        if let Some(t) = str_of(v, &["text"]).filter(|t| !everbetter(t)) {
            let mut i = item(Part::Skills, "skill", format!("imported:{n}"), cut(t, 400), 2.5, v.get("at").and_then(Value::as_i64).unwrap_or(0));
            i.local_only = v.get("localOnly").and_then(Value::as_bool).unwrap_or(false);
            out.push(i);
        }
    }
    Ok(())
}

/// The skills part alone (for a brain file).
pub fn skill_items(c: &Connection) -> AppResult<Vec<Item>> {
    let mut v = Vec::new();
    skills(crate::route_learn::DEFAULT_TARGET, c, &mut v)?;
    Ok(v)
}

/// Check results only (route_results); the full evidence needs the Db lock, which is held here.
fn route_evidence(c: &Connection) -> Vec<crate::route_learn::Evidence> {
    if !table_exists(c, "route_results") {
        return vec![];
    }
    let Ok(mut st) = c.prepare("SELECT provider_id, model, job, pass, created_at FROM route_results") else { return vec![] };
    st.query_map([], |r| {
        Ok(crate::route_learn::Evidence {
            key: crate::router::key(&r.get::<_, String>(0)?, &r.get::<_, String>(1)?),
            job: r.get(2)?,
            pass: r.get::<_, i64>(3)? != 0,
            weight: crate::route_learn::TEST_WEIGHT,
            strong: true,
            at: r.get(4)?,
        })
    })
    .map(|rows| rows.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

/// Everything the brain knows, unranked.
pub fn collect(db: &Db) -> AppResult<Vec<Item>> {
    let mut out = Vec::new();
    // Read before the connection is held: the Db lock is not re-entrant.
    let target = crate::route_learn::target(db);
    db.with_conn(|c| {
        super::ready(c)?;
        memories(c, &mut out)?;
        learned(c, &mut out)?;
        voice_settings(c, &mut out)?;
        behavior(c, &mut out)?;
        skills(target, c, &mut out)?;
        Ok(())
    })?;
    Ok(out)
}
