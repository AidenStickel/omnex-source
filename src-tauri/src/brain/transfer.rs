//! What goes in a brain file, and how it comes back. Importing merges: nothing the owner already has is
//! overwritten. EverBetter items never leave or enter. Memories from offline-only projects keep their
//! privacy: one whose project isn't on this computer comes back as a "local models only" memory.

use std::collections::BTreeMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::collect::{setting, table_exists, FIX_SETTINGS};
use super::pack::everbetter;
use crate::error::AppResult;
use crate::storage::{new_id, now_ms};
use crate::voice_scan::store::{self, LearnedStore};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MemoryOut {
    pub kind: String,
    pub content: String,
    pub access: String,
    /// The project's name (None = a global memory).
    pub project: Option<String>,
    pub offline: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BrainFile {
    pub version: u32,
    pub made_at: i64,
    pub memories: Vec<MemoryOut>,
    pub voice: Option<LearnedStore>,
    /// Voice settings (custom commands, Omnex-made commands, fixes).
    pub voice_settings: BTreeMap<String, String>,
    /// Voice fixes kept in tables, as rows.
    pub voice_fixes: Vec<Value>,
    pub about: Option<String>,
    pub style: Option<String>,
    pub styles: Option<String>,
    pub personas: Vec<(String, String)>,
    pub router_rules: Vec<Value>,
    /// Skills in plain text: { text, at, localOnly }.
    pub skills: Vec<Value>,
    /// Brain state: per-model settings ("tune:*").
    pub tunes: BTreeMap<String, String>,
    pub tests: Vec<super::TestRow>,
}

/// Voice settings carried in a brain file.
pub const VOICE_KEYS: &[&str] = &["device.voice.macros", "device.voice.auto", "device.voice.favorites", "device.voice.replies"];

fn eb(v: &impl Serialize) -> bool {
    everbetter(&serde_json::to_string(v).unwrap_or_default())
}

/// Everything important, read in one go.
pub fn gather(c: &mut Connection) -> AppResult<BrainFile> {
    super::ready(c)?;
    let mut f = BrainFile { version: 1, made_at: now_ms(), ..Default::default() };
    {
        let mut st = c.prepare(
            "SELECT m.kind, m.content, m.access, p.name, COALESCE(p.offline_only, 0) FROM memories m LEFT JOIN projects p ON p.id = m.project_id WHERE m.access != 'off'",
        )?;
        let rows = st.query_map([], |r| Ok(MemoryOut { kind: r.get(0)?, content: r.get(1)?, access: r.get(2)?, project: r.get(3)?, offline: r.get::<_, i64>(4)? != 0 }))?;
        f.memories = rows.collect::<Result<Vec<_>, _>>()?.into_iter().filter(|m| !eb(m)).collect();
    }
    if table_exists(c, "voice_learned") {
        let mut s = store::load(c)?;
        s.commands.retain(|x| !eb(x));
        s.targets.retain(|_, t| !eb(t));
        f.voice = Some(s);
    }
    for k in VOICE_KEYS.iter().chain(FIX_SETTINGS) {
        if let Some(v) = setting(c, k).filter(|v| !everbetter(v)) {
            f.voice_settings.insert(k.to_string(), v);
        }
    }
    let mut fixes = super::collect::fixes(c)?;
    fixes.retain(|v| !eb(v));
    // Settings fixes are carried as settings; only table rows and imported ones go here.
    let from_settings: usize = FIX_SETTINGS.iter().filter_map(|k| setting(c, k)).filter_map(|s| serde_json::from_str::<Vec<Value>>(&s).ok()).map(|v| v.len()).sum();
    f.voice_fixes = fixes.into_iter().skip(from_settings).collect();
    f.about = setting(c, "profile.aboutYou").filter(|s| !s.trim().is_empty() && !everbetter(s));
    f.style = setting(c, "chat.style");
    f.styles = setting(c, "chat.styles").filter(|s| !everbetter(s));
    {
        let mut st = c.prepare("SELECT name, prompt FROM personas ORDER BY name")?;
        f.personas = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<(String, String)>, _>>()?.into_iter().filter(|p| !eb(p)).collect();
    }
    f.router_rules = setting(c, "router.rules").and_then(|s| serde_json::from_str::<Vec<Value>>(&s).ok()).unwrap_or_default().into_iter().filter(|r| !eb(r)).collect();
    // Skills: Improve's proven kits and engine settings, as text, plus ones imported before.
    let items = {
        let mut v = Vec::new();
        for i in super::collect::skill_items(c)? {
            v.push(serde_json::json!({"text": i.text, "at": i.updated_at, "localOnly": i.local_only}));
        }
        v
    };
    f.skills = items;
    {
        let mut st = c.prepare("SELECT k, v FROM brain_state WHERE k LIKE 'tune:%'")?;
        f.tunes = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<BTreeMap<String, String>, _>>()?;
    }
    f.tests = super::tests_all(c)?;
    Ok(f)
}

/// What an import did.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    pub memories: usize,
    pub voice_commands: usize,
    /// Commands that open something on the old computer come in switched off.
    pub voice_off: usize,
    pub settings: usize,
    pub personas: usize,
    pub rules: usize,
    pub skills: usize,
    pub tests: usize,
    pub skipped: usize,
}

fn put_if_absent(c: &Connection, key: &str, value: &str) -> AppResult<bool> {
    if setting(c, key).is_some_and(|v| !v.trim().is_empty()) {
        return Ok(false);
    }
    c.execute(
        "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now_ms()],
    )?;
    Ok(true)
}

/// Merges a brain file in, in one transaction.
pub fn restore(c: &mut Connection, f: &BrainFile) -> AppResult<Restored> {
    super::ready(c)?;
    if f.voice.is_some() {
        store::ready(c)?;
    }
    let mut r = Restored::default();
    let tx = c.transaction()?;
    for m in &f.memories {
        if eb(m) || m.content.trim().is_empty() {
            r.skipped += 1;
            continue;
        }
        // A memory whose project isn't here came in as "[Project] text" last time.
        let tagged = m.project.as_ref().map(|p| format!("[{p}] {}", m.content)).unwrap_or_default();
        let exists: bool = tx.query_row("SELECT 1 FROM memories WHERE content = ?1 OR content = ?2", [&m.content, &tagged], |_| Ok(())).optional()?.is_some();
        if exists {
            continue;
        }
        let project: Option<(String, bool)> = match &m.project {
            Some(name) => tx.query_row("SELECT id, offline_only FROM projects WHERE name = ?1", [name], |x| Ok((x.get(0)?, x.get::<_, i64>(1)? != 0))).optional()?,
            None => None,
        };
        let kind = if crate::projects::MEMORY_KINDS.contains(&m.kind.as_str()) { m.kind.as_str() } else { "note" };
        let mut access = if matches!(m.access.as_str(), "all" | "local") { m.access.clone() } else { "local".into() };
        // A memory from an offline-only project that isn't here stays with home models only.
        if m.offline && project.is_none() {
            access = "local".into();
        }
        let content = match (&m.project, &project) {
            (Some(name), None) => format!("[{name}] {}", m.content),
            _ => m.content.clone(),
        };
        let now = now_ms();
        tx.execute(
            "INSERT INTO memories (id, project_id, kind, content, access, source, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'brain file', ?6, ?6)",
            params![new_id(), project.map(|p| p.0), kind, content, access, now],
        )?;
        r.memories += 1;
    }
    if let Some(v) = &f.voice {
        let mut mine = store::load(&tx)?;
        for (id, t) in &v.targets {
            if !eb(t) && !mine.targets.contains_key(id) {
                mine.targets.insert(id.clone(), t.clone());
            }
        }
        for cmd in &v.commands {
            if eb(cmd) || mine.commands.iter().any(|x| x.phrase == cmd.phrase) {
                continue;
            }
            let mut cmd = cmd.clone();
            if !cmd.targets.is_empty() && cmd.on {
                cmd.on = false;
                r.voice_off += 1;
            }
            mine.commands.push(cmd);
            r.voice_commands += 1;
        }
        if r.voice_commands > 0 {
            let s = store::clean(mine);
            store_save(&tx, &s)?;
        }
    }
    for (k, v) in &f.voice_settings {
        if (VOICE_KEYS.contains(&k.as_str()) || FIX_SETTINGS.contains(&k.as_str())) && !everbetter(v) && put_if_absent(&tx, k, v)? {
            r.settings += 1;
        }
    }
    if !f.voice_fixes.is_empty() {
        let mut have: Vec<Value> = super::state_get(&tx, "imported.fixes").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        have.extend(f.voice_fixes.iter().filter(|v| !eb(*v)).cloned());
        super::state_put(&tx, "imported.fixes", &serde_json::to_string(&have).unwrap_or_default())?;
    }
    for (k, v) in [("profile.aboutYou", &f.about), ("chat.style", &f.style), ("chat.styles", &f.styles)] {
        if let Some(v) = v.as_ref().filter(|v| !everbetter(v))
            && put_if_absent(&tx, k, v)?
        {
            r.settings += 1;
        }
    }
    for (name, prompt) in &f.personas {
        let exists = tx.query_row("SELECT 1 FROM personas WHERE name = ?1", [name], |_| Ok(())).optional()?.is_some();
        if !exists && !eb(&(name, prompt)) {
            let now = now_ms();
            tx.execute("INSERT INTO personas (id, name, prompt, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)", params![new_id(), name, prompt, now])?;
            r.personas += 1;
        }
    }
    let mut rules: Vec<Value> = setting(&tx, "router.rules").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    for rule in &f.router_rules {
        if !eb(rule) && !rules.iter().any(|x| x.get("name") == rule.get("name")) {
            rules.push(rule.clone());
            r.rules += 1;
        }
    }
    if r.rules > 0 {
        tx.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES ('router.rules', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![serde_json::to_string(&rules).unwrap_or_default(), now_ms()],
        )?;
    }
    let mut skills: Vec<Value> = super::state_get(&tx, "imported.skills").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    for s in &f.skills {
        if !eb(s) && !skills.iter().any(|x| x.get("text") == s.get("text")) {
            skills.push(s.clone());
            r.skills += 1;
        }
    }
    super::state_put(&tx, "imported.skills", &serde_json::to_string(&skills).unwrap_or_default())?;
    for (k, v) in &f.tunes {
        if k.starts_with("tune:") && super::state_get(&tx, k).is_none() {
            super::state_put(&tx, k, v)?;
        }
    }
    for t in &f.tests {
        if super::test_add(&tx, t)? {
            r.tests += 1;
        }
    }
    tx.commit()?;
    Ok(r)
}

/// `store::save_all` on a connection inside the import's transaction (same rows, same order).
fn store_save(c: &Connection, s: &LearnedStore) -> AppResult<()> {
    c.execute("DELETE FROM voice_learned", [])?;
    c.execute("DELETE FROM voice_learned_targets", [])?;
    for (i, x) in s.commands.iter().enumerate() {
        c.execute(
            "INSERT INTO voice_learned (phrase, pos, kind, steps, targets, source, enabled, extra) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![x.phrase, i as i64, x.kind, store::js(&x.steps)?, store::js(&x.targets)?, x.source, x.on as i64, store::js(&x.extra)?],
        )?;
    }
    for (id, t) in &s.targets {
        c.execute("INSERT INTO voice_learned_targets (id, target) VALUES (?1, ?2)", params![id, store::js(t)?])?;
    }
    Ok(())
}
