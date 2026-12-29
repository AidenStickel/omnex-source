//! Commands for scanned things: plain "open" commands (no AI), and the local AI's suggestions, checked so
//! a suggestion may only open scanned targets.

use std::collections::HashSet;

use serde_json::Value;

use super::names::{lower, spoken_name};
use super::{Candidate, LStep, Target, BATCH, MAX_STEPS, MAX_WORDS};

pub(super) fn step(action: &str, args: &[(&str, &str)]) -> LStep {
    LStep { action: action.into(), args: args.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect() }
}

pub(super) fn editor_kind(app: &Target) -> Option<&str> {
    app.tags.iter().find_map(|t| t.strip_prefix("editor:"))
}

/// Whether `app` can open `target` (a folder or project): an editor with a known program file; Godot
/// only for Godot projects.
pub(super) fn can_open_in(target: &Target, app: &Target) -> bool {
    if !(target.kind == "project" || target.kind == "folder") || app.kind != "app" || app.exe.is_none() {
        return false;
    }
    match editor_kind(app) {
        Some("godot") => target.tags.iter().any(|t| t == "godot"),
        Some(_) => true,
        None => false,
    }
}

/// The step that opens one target (optionally in an editor app).
pub fn open_step(t: &Target, with: Option<&Target>) -> Option<LStep> {
    match t.kind.as_str() {
        "app" if t.shortcut => Some(step("open_app", &[("name", &t.label)])),
        "app" if t.exe.is_some() => Some(step("open_target", &[("target", &t.id), ("label", &t.name)])),
        "project" | "folder" => match with {
            Some(a) if can_open_in(t, a) => Some(step("open_target", &[("target", &t.id), ("app", &a.id), ("label", &format!("{} in {}", t.name, a.name))])),
            Some(_) => None,
            None => Some(step("open_target", &[("target", &t.id), ("label", &t.name)])),
        },
        "omnex_project" => Some(step("open_project", &[("query", &t.name)])),
        "omnex_chat" => Some(step("open_chat", &[("query", &t.name)])),
        _ => None,
    }
}

fn first_editor<'a>(all: &'a [Target], kinds: &[&str]) -> Option<&'a Target> {
    kinds.iter().find_map(|k| all.iter().find(|a| a.kind == "app" && a.exe.is_some() && editor_kind(a) == Some(*k)))
}

pub(super) fn kind_label(kind: &str) -> &str {
    match kind {
        "omnex_project" | "omnex_chat" => "omnex",
        k => k,
    }
}

/// Commands that need no AI: "open <app>", "open <project>" (in VS Code or Godot when found), "open <folder> folder".
/// Omnex projects and chats already open by name with the built-in commands, so they get none here.
pub fn plain_commands(new: &[Target], all: &[Target]) -> Vec<Candidate> {
    let code = first_editor(all, &["code", "cursor", "sublime", "studio"]);
    let godot = first_editor(all, &["godot"]);
    let app_names: HashSet<String> = all.iter().filter(|a| a.kind == "app").map(|a| spoken_name(&a.name)).collect();
    let mut out: Vec<Candidate> = Vec::new();
    let mut used = HashSet::new();
    for t in new {
        let spoken = spoken_name(&t.name);
        let (phrase, st) = match t.kind.as_str() {
            "app" => (format!("open {spoken}"), open_step(t, None)),
            "project" => {
                let with = if t.tags.iter().any(|x| x == "godot") { godot.or(code) } else { code };
                let phrase = if app_names.contains(&spoken) { format!("open {spoken} project") } else { format!("open {spoken}") };
                (phrase, open_step(t, with.filter(|a| can_open_in(t, a))))
            }
            "folder" => (format!("open {spoken} folder"), open_step(t, None)),
            _ => continue,
        };
        let Some(st) = st else { continue };
        if phrase.split_whitespace().count() > MAX_WORDS || !used.insert(phrase.clone()) {
            continue;
        }
        out.push(Candidate { phrase, kind: kind_label(&t.kind).into(), steps: vec![st], targets: vec![t.id.clone()], source: "plain".into() });
    }
    out
}

// ---------- the local AI ----------

/// The system prompt: the AI may only name targets from the list. Built here so the check below matches it.
pub fn suggest_system() -> String {
    "You make voice commands for a computer assistant. You get a numbered list of things on this computer \
(apps, project folders, folders, Omnex projects and chats) and a list of editor apps.\n\
Give 1 or 2 short phrases for every thing in the list: what a person would naturally say to open it, or a \
nickname (a short name, what it is, or what you do with it). Also add up to 3 groups of things often used together.\n\
Rules:\n\
- Answer with JSON only, like: {\"commands\":[{\"phrase\":\"open the garden site\",\"steps\":[{\"do\":\"open_in\",\"target\":\"t1\",\"app\":\"e1\"}]},{\"phrase\":\"music time\",\"steps\":[{\"do\":\"open\",\"target\":\"t2\"}]}]}\n\
- \"do\" is \"open\" (open a listed thing) or \"open_in\" (open a project or folder in an editor app; needs \"app\").\n\
- Use only ids from the lists. Never invent ids, programs, websites or other actions.\n\
- Phrases: 2 to 6 plain lowercase words, no punctuation. Spell names as a person says them.\n\
- At most 5 steps per command."
        .to_string()
}

/// One batch for the AI: short ids so the answer stays small. Names only, never paths.
pub fn suggest_user(batch: &[&Target], editors: &[&Target]) -> String {
    let mut s = String::from("Things:\n");
    for (i, t) in batch.iter().enumerate() {
        let tags: Vec<String> = t.tags.iter().filter(|x| !x.starts_with("editor:")).cloned().collect();
        let tags = if tags.is_empty() { String::new() } else { format!(" ({})", tags.join(", ")) };
        let kind = if kind_label(&t.kind) == "omnex" { "omnex item" } else { kind_label(&t.kind) };
        s.push_str(&format!("t{} | {} | {}{}\n", i + 1, kind, t.name, tags));
    }
    if editors.is_empty() {
        s.push_str("Editor apps: none, so use only \"open\".\n");
    } else {
        s.push_str("Editor apps:\n");
        for (i, e) in editors.iter().enumerate() {
            s.push_str(&format!("e{} | {}\n", i + 1, e.name));
        }
    }
    s
}

/// The JSON in an answer that may have thinking, code fences or sentences around it: the complete top-level
/// objects or arrays in order (small models sometimes answer twice, with a "corrected" version), and every
/// complete object at any depth (to save the finished commands of an answer cut off at the token limit).
fn json_chunks(raw: &str) -> (Vec<String>, Vec<String>) {
    let mut text = raw.to_string();
    while let (Some(a), Some(b)) = (text.find("<think>"), text.find("</think>")) {
        if b < a {
            break;
        }
        text.replace_range(a..b + "</think>".len(), "");
    }
    let (mut top, mut objects) = (Vec::new(), Vec::new());
    let mut stack: Vec<(usize, char)> = Vec::new();
    let (mut in_str, mut esc) = (false, false);
    for (i, c) in text.char_indices() {
        if in_str {
            match (esc, c) {
                (true, _) => esc = false,
                (false, '\\') => esc = true,
                (false, '"') => in_str = false,
                _ => {}
            }
            continue;
        }
        match c {
            '"' if !stack.is_empty() => in_str = true,
            '{' | '[' => stack.push((i, c)),
            '}' | ']' => {
                let Some((start, open)) = stack.pop() else { continue };
                if (open == '{') != (c == '}') {
                    stack.clear();
                    continue;
                }
                let chunk = text[start..=i].to_string();
                if c == '}' {
                    objects.push(chunk.clone());
                }
                if stack.is_empty() {
                    top.push(chunk);
                }
            }
            _ => {}
        }
    }
    (top, objects)
}

/// A spoken phrase as Omnex keeps it: lowercase letters, digits and spaces; 1–6 words.
pub fn clean_phrase(p: &str) -> Option<String> {
    let t: String = lower(p).chars().filter(|c| *c != '\'').map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    let words: Vec<&str> = t.split_whitespace().collect();
    if words.is_empty() || words.len() > MAX_WORDS || t.len() > 60 {
        return None;
    }
    // Words voice control itself uses to stop, confirm or cancel are never a learned command.
    const RESERVED: &[&str] = &["stop", "cancel", "confirm", "yes", "no", "undo", "help", "never mind", "stop listening"];
    let joined = words.join(" ");
    (!RESERVED.contains(&joined.as_str())).then_some(joined)
}

/// Checks the AI's answer for one batch. Every suggestion must use "open"/"open_in" on ids from the batch
/// (and editor ids for open_in); anything else, malformed or unknown, is dropped.
pub fn parse_suggestions(raw: &str, batch: &[&Target], editors: &[&Target]) -> Vec<Candidate> {
    // The last chunk that is a command list wins (a model's "corrected" second answer); an answer cut off
    // at the token limit keeps its finished commands.
    let (top, objects) = json_chunks(raw);
    let salvaged = || -> Option<Vec<Value>> {
        let found: Vec<Value> = objects.iter().filter_map(|o| serde_json::from_str::<Value>(o).ok()).filter(|v| v.get("phrase").is_some() && v.get("steps").is_some()).collect();
        (!found.is_empty()).then_some(found)
    };
    let list = top
        .iter()
        .rev()
        .filter_map(|c| serde_json::from_str::<Value>(c).ok())
        .find_map(|v| match v {
            Value::Array(a) if a.iter().any(|x| x.is_object()) => Some(a),
            Value::Object(mut o) => match o.remove("commands") {
                Some(Value::Array(a)) => Some(a),
                _ => None,
            },
            _ => None,
        })
        .or_else(salvaged);
    let Some(list) = list else { return Vec::new() };
    let target = |id: &str| -> Option<&Target> { id.strip_prefix('t')?.parse::<usize>().ok().filter(|n| *n >= 1).and_then(|n| batch.get(n - 1).copied()) };
    let editor = |id: &str| -> Option<&Target> { id.strip_prefix('e')?.parse::<usize>().ok().filter(|n| *n >= 1).and_then(|n| editors.get(n - 1).copied()) };
    let mut out = Vec::new();
    'items: for item in list.iter().take(batch.len() * 3 + 10) {
        let Some(obj) = item.as_object() else { continue };
        if obj.keys().any(|k| k != "phrase" && k != "steps") {
            continue;
        }
        let Some(phrase) = obj.get("phrase").and_then(|p| p.as_str()).and_then(clean_phrase) else { continue };
        let Some(steps) = obj.get("steps").and_then(|s| s.as_array()) else { continue };
        if steps.is_empty() || steps.len() > MAX_STEPS {
            continue;
        }
        let mut out_steps = Vec::new();
        let mut ids: Vec<String> = Vec::new();
        let mut kinds = HashSet::new();
        for s in steps {
            let Some(so) = s.as_object() else { continue 'items };
            if so.keys().any(|k| !matches!(k.as_str(), "do" | "target" | "app")) {
                continue 'items;
            }
            let Some(t) = so.get("target").and_then(|x| x.as_str()).and_then(target) else { continue 'items };
            let st = match so.get("do").and_then(|x| x.as_str()) {
                Some("open") if so.get("app").is_none() => open_step(t, None),
                Some("open_in") => {
                    let Some(a) = so.get("app").and_then(|x| x.as_str()).and_then(editor) else { continue 'items };
                    if !can_open_in(t, a) {
                        continue 'items;
                    }
                    if !ids.contains(&a.id) {
                        ids.push(a.id.clone());
                    }
                    open_step(t, Some(a))
                }
                _ => None,
            };
            let Some(st) = st else { continue 'items };
            kinds.insert(kind_label(&t.kind).to_string());
            if !ids.contains(&t.id) {
                ids.push(t.id.clone());
            }
            out_steps.push(st);
        }
        let kind = if out_steps.len() > 1 { "group".to_string() } else { kinds.into_iter().next().unwrap_or_default() };
        out.push(Candidate { phrase, kind, steps: out_steps, targets: ids, source: "ai".into() });
    }
    out
}


/// Editors given to the AI for "open_in" (every one with a program file).
pub fn editors(all: &[Target]) -> Vec<&Target> {
    all.iter().filter(|a| a.kind == "app" && a.exe.is_some() && editor_kind(a).is_some()).collect()
}

/// Every new thing in the order the AI sees them: projects, folders and Omnex projects first (the most gain),
/// then apps, then chats (the longest list). Every one is sent; there is no limit.
pub fn ai_order(new: &[Target]) -> Vec<Target> {
    let rank = |t: &Target| match t.kind.as_str() {
        "project" => 0,
        "folder" => 1,
        "omnex_project" => 2,
        "app" => 3,
        _ => 4,
    };
    let mut out = new.to_vec();
    out.sort_by_key(rank); // stable: the scan's own order within a kind
    out
}

/// The AI batches for a list of things: all of them, `BATCH` per request.
pub fn ai_batches(order: &[Target]) -> Vec<Vec<Target>> {
    order.chunks(BATCH).map(<[Target]>::to_vec).collect()
}
